// Identity model verification for RepWatch NG (Stage 3).
//
// Run after migrate + seed on a DEV database only:
//   node apps/api/prisma/verify-identity-model.mjs
//
// Checks the seeded catalogue counts against packages/shared, proves the
// audit log rejects UPDATE/DELETE at the database level, and proves the
// geographic scope CHECK and hierarchy triggers hold. Probe rows are
// cleaned up by disabling the audit trigger as table owner between
// checks (same pattern as verify-core-model.mjs); never run this
// against a production database.

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`);
  if (!ok) failures += 1;
}

async function expectRejected(name, fn, pattern) {
  try {
    await fn();
    check(name, false, "statement unexpectedly succeeded");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    check(name, pattern.test(message), message.split("\n")[0].slice(0, 160));
  }
}

async function main() {
  const [roleCount, permissionCount, grantCount, scopedGrantCount] = await Promise.all([
    prisma.role.count(),
    prisma.permission.count(),
    prisma.rolePermission.count(),
    prisma.rolePermission.count({ where: { requiresScope: true } }),
  ]);
  check("nine roles seeded", roleCount === 9, `roles=${roleCount}`);
  check("thirty permissions seeded", permissionCount === 30, `permissions=${permissionCount}`);
  check("matrix grants seeded", grantCount === 100, `grants=${grantCount}`);
  // Regional Moderator scoped rows (9) plus Verification Moderator evidence
  // rows (3) carry requires_scope.
  check("scoped grants flagged", scopedGrantCount === 12, `scoped=${scopedGrantCount}`);

  const regional = await prisma.role.findUniqueOrThrow({ where: { key: "REGIONAL_MODERATOR" } });
  const regionalGrants = await prisma.rolePermission.findMany({
    where: { roleId: regional.id },
    include: { permission: true },
  });
  const unscopedKeys = regionalGrants
    .filter((g) => !g.requiresScope)
    .map((g) => g.permission.key)
    .sort();
  check(
    "regional moderator holds only participation grants unscoped",
    JSON.stringify(unscopedKeys) ===
      JSON.stringify(["audit:view_own", "public:read", "submissions:create", "submissions:track"]),
    unscopedKeys.join(","),
  );

  const abia = await prisma.state.findUniqueOrThrow({ where: { slug: "abia" } });
  const abaNorth = await prisma.lga.findFirstOrThrow({
    where: { stateId: abia.id, slug: "aba-north" },
  });
  const lagos = await prisma.state.findUniqueOrThrow({ where: { slug: "lagos" } });

  const probeEmail = "identity-verify-probe@repwatch.local";
  await prisma.user.deleteMany({ where: { email: probeEmail } }).catch(() => undefined);
  const probe = await prisma.user.create({
    data: { email: probeEmail, name: "Identity Verify Probe", passwordHash: "probe-only" },
  });

  // Append-only audit log: insert works, update and delete are rejected.
  const audit = await prisma.auditLog.create({
    data: {
      actorId: probe.id,
      action: "verify.probe",
      resourceType: "User",
      resourceId: probe.id,
      previousValue: { roleKeys: [] },
      newValue: { roleKeys: ["REGIONAL_MODERATOR"] },
    },
  });
  check("audit row inserts with previous and new values", Boolean(audit.id));
  await expectRejected(
    "audit UPDATE rejected",
    () => prisma.$executeRaw`UPDATE audit_logs SET action = 'tampered' WHERE id = ${audit.id}`,
    /append-only/,
  );
  await expectRejected(
    "audit DELETE rejected",
    () => prisma.$executeRaw`DELETE FROM audit_logs WHERE id = ${audit.id}`,
    /append-only/,
  );

  // Scope field pairing: a STATE scope without state_id must fail.
  await expectRejected(
    "STATE scope without state_id rejected by CHECK",
    () =>
      prisma.$executeRaw`INSERT INTO geographic_scopes (id, user_id, type, created_at) VALUES ('probe-scope-bad', ${probe.id}, 'STATE', NOW())`,
    /geographic_scopes_type_fields/,
  );

  // Hierarchy: an LGA scope naming another state's LGA must fail.
  await expectRejected(
    "LGA scope in the wrong state rejected by trigger",
    () =>
      prisma.$executeRaw`INSERT INTO geographic_scopes (id, user_id, type, state_id, lga_id, created_at) VALUES ('probe-scope-wrong', ${probe.id}, 'LGA', ${lagos.id}, ${abaNorth.id}, NOW())`,
    /not in state/,
  );

  // The acceptance shape: Abia state scope with Aba North LGA inserts cleanly.
  const scope = await prisma.geographicScope.create({
    data: { userId: probe.id, type: "STATE", stateId: abia.id },
  });
  check("Abia STATE scope inserts", Boolean(scope.id));
  const lgaScope = await prisma.geographicScope.create({
    data: { userId: probe.id, type: "LGA", stateId: abia.id, lgaId: abaNorth.id },
  });
  check("Aba North LGA scope inserts", Boolean(lgaScope.id));

  // Cleanup: scopes and audit rows first (audit delete needs the trigger
  // disabled as owner, dev databases only), then the probe user.
  await prisma.geographicScope.deleteMany({ where: { userId: probe.id } });
  await prisma.$executeRaw`ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_append_only`;
  await prisma.auditLog.deleteMany({ where: { actorId: probe.id } });
  await prisma.$executeRaw`ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_append_only`;
  await prisma.user.delete({ where: { id: probe.id } });
  check("probe rows cleaned up", true);

  console.log(failures === 0 ? "identity verification: all checks passed" : `identity verification: ${failures} FAILURES`);
  if (failures > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
