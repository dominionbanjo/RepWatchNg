// Ingestion engine verification (Stage 4). Runs the real services
// against a migrated and seeded database: a BPP OCDS batch with a valid
// contract, a repeated contract and a failed row; review approval that
// publishes exactly one contract; a re-run that creates no duplicates; a
// Budget Office batch whose approved lines publish with releases and
// expenditure and reconcile to the fixture appropriation.
//
// Run after migrate and seed, with the API built:
//   pnpm --filter @repwatch/api build
//   node apps/api/prisma/verify-ingestion.mjs
//
// Fixture rows carry a unique suffix per run. Cleanup deletes the
// published contract and budget lines it created. Import jobs, source
// snapshots, source records, transformation history and audit rows stay:
// the Stage 2 immutability triggers and the append-only audit log reject
// deletes on those tables by design, and the two fixture users stay with
// their audit rows.

import { PrismaClient } from "@prisma/client";
import { seedIngestion } from "./seed-ingestion.mjs";

const prisma = new PrismaClient();
const suffix = Date.now().toString(36);
const ocid = `ocds-verify-${suffix}`;
const contractTitle = `Verification federal contract ${suffix}`;
const budgetPrefix = `NG-VERIFY-${suffix.toUpperCase()}`;

let checks = 0;
function check(label, condition) {
  checks += 1;
  if (!condition) throw new Error(`check failed: ${label}`);
  console.log(`ok ${checks} - ${label}`);
}

function principal(id, overrides = {}) {
  const grants = [
    { key: "imports:run", requiresScope: false },
    { key: "moderation:approve", requiresScope: false },
    { key: "moderation:review", requiresScope: false },
  ];
  return {
    kind: "user",
    id,
    email: "verify@example.test",
    name: "Verification Actor",
    roleKeys: ["VERIFICATION_MODERATOR"],
    permissionGrants: grants,
    scopes: [],
    sessionId: null,
    mfaVerified: true,
    ...overrides,
  };
}

async function main() {
  const { ImportService } = await import("../dist/modules/ingestion/import.service.js");
  const { ReviewService } = await import("../dist/modules/ingestion/review.service.js");
  const { AuditService } = await import("../dist/modules/identity/audit.service.js");
  const { AuthorizationService } = await import("../dist/modules/identity/authorization.service.js");
  const { MemoryRawStorage } = await import("../dist/modules/ingestion/storage.js");
  const { MemoryIngestionQueue } = await import("../dist/modules/ingestion/queue.js");

  await seedIngestion(prisma);

  const [importer, approver] = await Promise.all([
    prisma.user.upsert({
      where: { email: `verify-importer-${suffix}@example.test` },
      update: {},
      create: { email: `verify-importer-${suffix}@example.test`, name: "Verification Importer", passwordHash: "verification-only-not-a-login" },
    }),
    prisma.user.upsert({
      where: { email: `verify-approver-${suffix}@example.test` },
      update: {},
      create: { email: `verify-approver-${suffix}@example.test`, name: "Verification Approver", passwordHash: "verification-only-not-a-login" },
    }),
  ]);

  const audit = new AuditService(prisma, new AuthorizationService());
  const storage = new MemoryRawStorage();
  const queue = new MemoryIngestionQueue();
  const imports = new ImportService(prisma, audit, storage, queue);
  const review = new ReviewService(prisma, audit, new AuthorizationService());
  const meta = { ipAddress: "127.0.0.1" };
  const importerPrincipal = principal(importer.id);
  const approverPrincipal = principal(approver.id);

  const release = {
    ocid,
    date: "2026-02-01T00:00:00.000Z",
    buyer: { id: "buyer-verify", name: "Federal Ministry of Works" },
    tender: { title: contractTitle, procurementMethod: "open", value: { amount: 600000000, currency: "NGN" } },
    awards: [{ date: "2026-03-05T00:00:00.000Z", value: { amount: 500000000, currency: "NGN" }, suppliers: [{ name: "Example Construction Ltd" }] }],
    contracts: [{ status: "active", dateSigned: "2026-03-10T00:00:00.000Z" }],
  };
  const badRelease = {
    ocid: `${ocid}-bad`,
    buyer: { name: "Federal Ministry of Works" },
    tender: { title: "Bad award" },
    awards: [{ value: { amount: -10, currency: "NGN" }, suppliers: [{ name: "Bad Co" }] }],
  };

  const created = await imports.createImport(
    importerPrincipal,
    { connectorKey: "bpp-nocopo", documentTitle: "verify ocids", records: [release, release, badRelease], expectedCount: 3 },
    meta,
  );
  const executed = await imports.executeImport(created.id);
  check("OCDS job is PARTIAL with the failed row visible", executed.status === "PARTIAL");
  check("coverage counts fetched, valid, failed and duplicates", executed.counts.coverage.fetched === 3 && executed.counts.coverage.failed === 1 && executed.counts.coverage.duplicates === 1);
  check("partial import never claims completeness", executed.counts.coverage.isComplete === false);
  check("coverage groups by award year and institution", executed.counts.coverage.years["2026"] === 1 && executed.counts.coverage.byInstitution["Federal Ministry of Works"] === 1);

  const rows = await imports.listRows(created.id, {});
  check("row statuses stage valid, duplicate and failed rows distinctly", rows.map((row) => row.status).join(",") === "PENDING_REVIEW,DUPLICATE_IN_BATCH,FAILED");
  check("failed row keeps its validation errors", String(rows[2].errors?.[0] ?? "").includes("negative"));
  check("raw snapshot landed in storage with a content hash", storage.objects.size >= 1 && rows[0].sourceRecordId !== null);

  const pending = await review.listQueue({ status: "PENDING", limit: 200 });
  const validItem = pending.find((item) => item.naturalKey === ocid);
  check("valid contract is waiting in the review queue before publication", Boolean(validItem));
  check("nothing published before approval", (await prisma.contract.count({ where: { ocid } })) === 0);

  let selfApprovalBlocked = false;
  try {
    await review.approve(importerPrincipal, validItem.id, "self approval probe", meta);
  } catch {
    selfApprovalBlocked = true;
  }
  check("the importer cannot approve their own import", selfApprovalBlocked);

  const approved = await review.approve(approverPrincipal, validItem.id, "verified against the fixture release", meta);
  check("approval publishes the contract", approved.published.entityType === "CONTRACT");
  const contract = await prisma.contract.findUnique({
    where: { ocid },
    include: { procuringEntity: true, contractor: true },
  });
  check("published contract carries entity, contractor, amount, date and OCID", Boolean(contract)
    && contract.procuringEntity.name === "Federal Ministry of Works"
    && contract.contractor?.name === "Example Construction Ltd"
    && contract.awardValue?.toString() === "500000000"
    && contract.awardDate?.toISOString() === "2026-03-05T00:00:00.000Z");

  const rerun = await imports.createImport(
    importerPrincipal,
    { connectorKey: "bpp-nocopo", documentTitle: "verify ocids rerun", records: [release] },
    meta,
  );
  await imports.executeImport(rerun.id);
  const rerunRows = await imports.listRows(rerun.id, {});
  check("re-running the import flags the published contract as a skipped duplicate", rerunRows[0].status === "SKIPPED_DUPLICATE");
  check("re-running the import creates no duplicate contract", (await prisma.contract.count({ where: { ocid } })) === 1);

  // Budget Office batch.
  const budgetRecords = [
    {
      mda: "Federal Ministry of Health",
      fiscalYear: 2026,
      budgetCode: `${budgetPrefix}-1`,
      description: "Routine immunisation services",
      approvedAmount: "120000000",
      revisedAmount: "125000000",
      releaseAmount: "40000000",
      actualExpenditure: "39000000",
      expenditureKind: "CAPITAL",
      quarter: "Q1",
    },
    {
      mda: "Federal Ministry of Health",
      fiscalYear: 2026,
      budgetCode: `${budgetPrefix}-2`,
      description: "Hospital equipment upgrade",
      approvedAmount: "80000000",
      revisedAmount: "80000000",
    },
  ];
  const budgetJob = await imports.createImport(
    importerPrincipal,
    { connectorKey: "budget-office", documentTitle: "verify budget", records: budgetRecords, expectedCount: 2 },
    meta,
  );
  const budgetExecuted = await imports.executeImport(budgetJob.id);
  check("budget job completes with both lines staged", budgetExecuted.status === "COMPLETED" && budgetExecuted.counts.coverage.valid === 2);
  check("complete budget import meets its published expected count", budgetExecuted.counts.coverage.isComplete === true);

  const budgetPending = await review.listQueue({ status: "PENDING", entityType: "BUDGET_LINE", limit: 200 });
  for (const item of budgetPending.filter((entry) => entry.naturalKey?.includes(budgetPrefix))) {
    await review.approve(approverPrincipal, item.id, "verified against the fixture appropriation", meta);
  }
  const lines = await prisma.budgetLine.findMany({
    where: { budgetCode: { startsWith: budgetPrefix } },
    include: { institution: true, budget: true, releases: true, expenditures: true, primarySourceRecord: { include: { sourceSnapshot: true } } },
  });
  check("both budget lines published and independently loadable by id", lines.length === 2 && lines.every((line) => line.institution.name === "Federal Ministry of Health" && line.budget.fiscalYear === 2026));
  const approvedTotal = lines.reduce((sum, line) => sum + BigInt(line.approvedAmount?.toString() ?? "0"), 0n);
  check("approved totals reconcile to the fixture appropriation", approvedTotal === 200000000n);
  const firstLine = lines.find((line) => line.budgetCode.endsWith("-1"));
  check("first line carries revised amount, release, expenditure and source document",
    firstLine?.revisedAmount?.toString() === "125000000"
    && firstLine.releases.length === 1
    && firstLine.expenditures.length === 1
    && firstLine.primarySourceRecord?.sourceSnapshot?.documentName === "verify-budget");

  // Cleanup fixture rows (audit rows and fixture users stay by design).
  const cleanup = async (label, fn) => {
    try { await fn(); } catch (error) { console.log(`cleanup ${label} skipped: ${error.message}`); }
  };
  await cleanup("review items", () => prisma.reviewQueueItem.deleteMany({ where: { importJobId: { in: [created.id, rerun.id, budgetJob.id] } } }));
  await cleanup("import rows", () => prisma.importRow.deleteMany({ where: { importJobId: { in: [created.id, rerun.id, budgetJob.id] } } }));
  await cleanup("expenditures", () => prisma.expenditure.deleteMany({ where: { budgetLineId: { in: lines.map((line) => line.id) } } }));
  await cleanup("releases", () => prisma.budgetRelease.deleteMany({ where: { budgetLineId: { in: lines.map((line) => line.id) } } }));
  await cleanup("budget lines", () => prisma.budgetLine.deleteMany({ where: { id: { in: lines.map((line) => line.id) } } }));
  await cleanup("budgets", () => prisma.budget.deleteMany({ where: { institution: { name: "Federal Ministry of Health" }, fiscalYear: 2026, lines: { none: {} } } }));
  await cleanup("contract", () => prisma.contract.deleteMany({ where: { ocid } }));
  await cleanup("tender", () => prisma.tender.deleteMany({ where: { ocid } }));

  console.log(`verify-ingestion: ${checks} checks passed`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
