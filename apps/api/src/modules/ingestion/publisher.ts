import type { Prisma } from "@prisma/client";
import type { NormalisedGovernmentRecord } from "@repwatch/shared";
import { slugify } from "./values";

/**
 * Materialises reviewed normalised records into the core tables. This runs
 * only from the review queue approve action, inside the same transaction
 * as the audit row, so nothing reaches the public tables through the
 * import pipeline directly (blueprint 08 section 7).
 *
 * Idempotency: tenders and contracts upsert on OCID, budget lines upsert
 * on their budget plus budget code, so publishing the same natural key
 * twice updates the one row. Money stages stay separate columns and a
 * missing figure stays null, never zero.
 */

type Tx = Prisma.TransactionClient;

async function ensureInstitution(
  tx: Tx,
  input: { name: string; code: string | null; tier: "FEDERAL" | "STATE" | "LOCAL" },
  sourceRecordId: string | null,
): Promise<string> {
  const slug = slugify(input.code ?? input.name);
  const existing = await tx.institution.findUnique({ where: { slug } });
  if (existing) return existing.id;
  const type =
    (await tx.institutionType.findUnique({ where: { code: "MDA" } })) ??
    (await tx.institutionType.create({ data: { code: "MDA", name: "Ministry, department or agency" } }));
  const row = await tx.institution.create({
    data: {
      name: input.name,
      slug,
      code: input.code,
      typeId: type.id,
      tier: input.tier,
      verificationStatus: "OFFICIALLY_PUBLISHED",
      primarySourceRecordId: sourceRecordId,
    },
  });
  return row.id;
}

async function ensureContractor(
  tx: Tx,
  input: { name: string; registrationIdentifier: string | null },
  sourceRecordId: string | null,
): Promise<string> {
  const slug = slugify(input.name);
  const existing = await tx.contractor.findUnique({ where: { slug } });
  if (existing) return existing.id;
  const row = await tx.contractor.create({
    data: {
      slug,
      name: input.name,
      registrationIdentifier: input.registrationIdentifier,
      verificationStatus: "OFFICIALLY_PUBLISHED",
      primarySourceRecordId: sourceRecordId,
    },
  });
  return row.id;
}

export interface PublishResult {
  entityType: string;
  entityId: string;
  naturalKey: string;
}

export async function publishNormalisedRecord(args: {
  tx: Tx;
  normalised: NormalisedGovernmentRecord;
  sourceRecordId: string | null;
}): Promise<PublishResult> {
  const { tx, normalised, sourceRecordId } = args;
  const record = normalised.record;

  if (record.entityType === "CONTRACT") {
    const procuringEntityId = await ensureInstitution(
      tx,
      { name: record.procuringEntityName, code: record.procuringEntityCode, tier: "FEDERAL" },
      sourceRecordId,
    );
    const contractorId = record.contractorName
      ? await ensureContractor(
          tx,
          { name: record.contractorName, registrationIdentifier: record.contractorRegistrationIdentifier },
          sourceRecordId,
        )
      : null;

    const tender = await tx.tender.upsert({
      where: { ocid: record.ocid },
      update: {
        title: record.title,
        procuringEntityId,
        method: record.procurementMethod,
        category: record.category,
        status: record.status,
        estimatedValue: record.tenderEstimatedValue,
        currency: record.currency,
        publishedDate: record.awardDate ? new Date(record.awardDate) : null,
        sourceIdentifier: record.ocid,
        primarySourceRecordId: sourceRecordId ?? undefined,
      },
      create: {
        title: record.title,
        ocid: record.ocid,
        sourceIdentifier: record.ocid,
        procuringEntityId,
        method: record.procurementMethod,
        category: record.category,
        status: record.status,
        estimatedValue: record.tenderEstimatedValue,
        currency: record.currency,
        publishedDate: record.awardDate ? new Date(record.awardDate) : null,
        verificationStatus: "OFFICIALLY_PUBLISHED",
        primarySourceRecordId: sourceRecordId,
      },
    });

    const slug = slugify(record.ocid || record.title);
    const contract = await tx.contract.upsert({
      where: { ocid: record.ocid },
      update: {
        title: record.title,
        tenderId: tender.id,
        procuringEntityId,
        contractorId,
        awardValue: record.awardValue,
        currency: record.currency,
        awardDate: record.awardDate ? new Date(record.awardDate) : null,
        periodStart: record.periodStart ? new Date(record.periodStart) : null,
        periodEnd: record.periodEnd ? new Date(record.periodEnd) : null,
        status: record.status ?? "AWARDED",
        method: record.procurementMethod,
        category: record.category,
        primarySourceRecordId: sourceRecordId ?? undefined,
      },
      create: {
        slug,
        title: record.title,
        ocid: record.ocid,
        sourceIdentifier: record.ocid,
        tenderId: tender.id,
        procuringEntityId,
        contractorId,
        awardValue: record.awardValue,
        currency: record.currency,
        awardDate: record.awardDate ? new Date(record.awardDate) : null,
        periodStart: record.periodStart ? new Date(record.periodStart) : null,
        periodEnd: record.periodEnd ? new Date(record.periodEnd) : null,
        status: record.status ?? "AWARDED",
        method: record.procurementMethod,
        category: record.category,
        verificationStatus: "OFFICIALLY_PUBLISHED",
        primarySourceRecordId: sourceRecordId,
      },
    });
    return { entityType: "CONTRACT", entityId: contract.id, naturalKey: record.naturalKey };
  }

  if (record.entityType === "BUDGET_LINE") {
    const institutionId = await ensureInstitution(
      tx,
      { name: record.institutionName, code: record.institutionCode, tier: "FEDERAL" },
      sourceRecordId,
    );
    const budget = await tx.budget.upsert({
      where: { institutionId_fiscalYear: { institutionId, fiscalYear: record.fiscalYear } },
      update: { primarySourceRecordId: sourceRecordId ?? undefined },
      create: {
        institutionId,
        tier: "FEDERAL",
        fiscalYear: record.fiscalYear,
        title: `Federal budget ${record.fiscalYear}`,
        currency: record.currency,
        verificationStatus: "OFFICIALLY_PUBLISHED",
        primarySourceRecordId: sourceRecordId,
      },
    });
    const line = await tx.budgetLine.upsert({
      where: { budgetId_budgetCode: { budgetId: budget.id, budgetCode: record.budgetCode } },
      update: {
        institutionId,
        description: record.description,
        category: record.category,
        economicClassification: record.economicClassification,
        fundingSource: record.fundingSource,
        proposedAmount: record.proposedAmount,
        approvedAmount: record.approvedAmount,
        revisedAmount: record.revisedAmount,
        currency: record.currency,
        primarySourceRecordId: sourceRecordId ?? undefined,
      },
      create: {
        budgetId: budget.id,
        institutionId,
        budgetCode: record.budgetCode,
        description: record.description,
        category: record.category,
        economicClassification: record.economicClassification,
        fundingSource: record.fundingSource,
        proposedAmount: record.proposedAmount,
        approvedAmount: record.approvedAmount,
        revisedAmount: record.revisedAmount,
        currency: record.currency,
        verificationStatus: "OFFICIALLY_PUBLISHED",
        primarySourceRecordId: sourceRecordId,
      },
    });
    for (const release of record.releases) {
      const duplicate = await tx.budgetRelease.findFirst({
        where: {
          budgetLineId: line.id,
          amount: release.amount,
          periodStart: release.periodStart ? new Date(release.periodStart) : null,
          periodEnd: release.periodEnd ? new Date(release.periodEnd) : null,
        },
      });
      if (!duplicate) {
        await tx.budgetRelease.create({
          data: {
            budgetLineId: line.id,
            amount: release.amount,
            currency: record.currency,
            periodStart: release.periodStart ? new Date(release.periodStart) : null,
            periodEnd: release.periodEnd ? new Date(release.periodEnd) : null,
            verificationStatus: "OFFICIALLY_PUBLISHED",
            primarySourceRecordId: sourceRecordId,
          },
        });
      }
    }
    for (const expenditure of record.expenditures) {
      const duplicate = await tx.expenditure.findFirst({
        where: {
          budgetLineId: line.id,
          amount: expenditure.amount,
          periodStart: expenditure.periodStart ? new Date(expenditure.periodStart) : null,
          periodEnd: expenditure.periodEnd ? new Date(expenditure.periodEnd) : null,
        },
      });
      if (!duplicate) {
        await tx.expenditure.create({
          data: {
            budgetLineId: line.id,
            kind: expenditure.kind ?? undefined,
            amount: expenditure.amount,
            currency: record.currency,
            periodStart: expenditure.periodStart ? new Date(expenditure.periodStart) : null,
            periodEnd: expenditure.periodEnd ? new Date(expenditure.periodEnd) : null,
            verificationStatus: "OFFICIALLY_PUBLISHED",
            primarySourceRecordId: sourceRecordId,
          },
        });
      }
    }
    // Keep the parent Budget stage totals honest: they are recomputed from
    // the lines by readers, so the budget row itself carries no invented sum.
    return { entityType: "BUDGET_LINE", entityId: line.id, naturalKey: record.naturalKey };
  }

  // GENERIC records are staged and reviewable but have no core table in
  // this stage. Approving one records the decision and keeps the payload.
  return { entityType: "GENERIC", entityId: "", naturalKey: record.naturalKey };
}
