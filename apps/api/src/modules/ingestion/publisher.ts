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
  input: {
    name: string;
    code: string | null;
    tier: "FEDERAL" | "STATE" | "LOCAL";
    stateId?: string | null;
    lgaId?: string | null;
  },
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
      stateId: input.stateId ?? null,
      lgaId: input.lgaId ?? null,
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

type VerificationStatusValue = "OFFICIALLY_PUBLISHED" | "INDEPENDENTLY_VERIFIED" | "COMMUNITY_REPORTED";
type TierValue = "FEDERAL" | "STATE" | "LOCAL";

interface GeoRefLike {
  stateName: string | null;
  stateCode: string | null;
  stateSlug: string | null;
  lgaName: string | null;
  lgaCode: string | null;
  lgaSlug: string | null;
}

async function ensureInstitutionType(tx: Tx, code: string, name: string): Promise<string> {
  const row = await tx.institutionType.upsert({
    where: { code },
    update: { name },
    create: { code, name },
  });
  return row.id;
}

/**
 * Geography resolution against the seeded rows only. Code first, then
 * slug, then slugified name inside the resolved state. Returns null when
 * nothing matches; callers that require geography turn that into a loud
 * publish error so the mismatch stays in the review queue instead of a
 * fuzzy write landing on the wrong LGA.
 */
async function resolveState(tx: Tx, geo: GeoRefLike) {
  if (geo.stateCode) {
    const byCode = await tx.state.findUnique({ where: { code: geo.stateCode } });
    if (byCode) return byCode;
  }
  if (geo.stateSlug) {
    const bySlug = await tx.state.findUnique({ where: { slug: geo.stateSlug } });
    if (bySlug) return bySlug;
  }
  if (geo.stateName) {
    const byNameSlug = await tx.state.findUnique({ where: { slug: slugify(geo.stateName) } });
    if (byNameSlug) return byNameSlug;
    return tx.state.findFirst({ where: { name: geo.stateName } });
  }
  return null;
}

async function resolveLga(tx: Tx, geo: GeoRefLike, stateId: string | null) {
  if (geo.lgaCode) {
    const byCode = stateId
      ? await tx.lga.findUnique({ where: { stateId_sourceCode: { stateId, sourceCode: geo.lgaCode } } })
      : await tx.lga.findFirst({ where: { sourceCode: geo.lgaCode } });
    if (byCode) return byCode;
  }
  if (!stateId) return null;
  if (geo.lgaSlug) {
    const bySlug = await tx.lga.findUnique({ where: { stateId_slug: { stateId, slug: geo.lgaSlug } } });
    if (bySlug) return bySlug;
  }
  if (geo.lgaName) {
    return tx.lga.findUnique({ where: { stateId_slug: { stateId, slug: slugify(geo.lgaName) } } });
  }
  return null;
}

function hasGeoRef(geo: GeoRefLike): boolean {
  return Boolean(geo.stateName || geo.stateCode || geo.stateSlug || geo.lgaName || geo.lgaCode || geo.lgaSlug);
}

interface WardGeoLike {
  wardName?: string | null;
  wardCode?: string | null;
  wardSlug?: string | null;
}

/**
 * Ward resolution inside its LGA (then state), by source code first, then
 * slug, then slugified name. Returns null when nothing matches; callers
 * that require a ward turn that into a loud publish error.
 */
async function resolveWard(tx: Tx, geo: WardGeoLike, stateId: string | null, lgaId: string | null) {
  if (geo.wardCode) {
    const byCode = lgaId
      ? await tx.ward.findUnique({ where: { lgaId_sourceCode: { lgaId, sourceCode: geo.wardCode } } })
      : await tx.ward.findFirst({ where: { sourceCode: geo.wardCode } });
    if (byCode) return byCode;
  }
  const wardSlug = geo.wardSlug ?? (geo.wardName ? slugify(geo.wardName) : null);
  if (!wardSlug) return null;
  if (lgaId) {
    return tx.ward.findUnique({ where: { lgaId_slug: { lgaId, slug: wardSlug } } });
  }
  if (stateId) {
    return tx.ward.findFirst({ where: { stateId, slug: wardSlug } });
  }
  return tx.ward.findFirst({ where: { slug: wardSlug } });
}

function stateRefOf(geo: GeoRefLike): boolean {
  return Boolean(geo.stateName || geo.stateCode || geo.stateSlug);
}

function lgaRefOf(geo: GeoRefLike): boolean {
  return Boolean(geo.lgaName || geo.lgaCode || geo.lgaSlug);
}

function wardRefOf(geo: WardGeoLike): boolean {
  return Boolean(geo.wardName || geo.wardCode || geo.wardSlug);
}

/** Normalise the optional geo fields on contract and budget line records. */
function geoOf(record: {
  stateName?: string | null;
  stateCode?: string | null;
  stateSlug?: string | null;
  lgaName?: string | null;
  lgaCode?: string | null;
  lgaSlug?: string | null;
  wardName?: string | null;
  wardCode?: string | null;
  wardSlug?: string | null;
}): GeoRefLike & WardGeoLike {
  return {
    stateName: record.stateName ?? null,
    stateCode: record.stateCode ?? null,
    stateSlug: record.stateSlug ?? null,
    lgaName: record.lgaName ?? null,
    lgaCode: record.lgaCode ?? null,
    lgaSlug: record.lgaSlug ?? null,
    wardName: record.wardName ?? null,
    wardCode: record.wardCode ?? null,
    wardSlug: record.wardSlug ?? null,
  };
}

async function ensureInstitutionEx(
  tx: Tx,
  input: {
    name: string;
    code: string | null;
    acronym?: string | null;
    tier: TierValue;
    typeCode?: string | null;
    typeName?: string | null;
    parentName?: string | null;
    parentCode?: string | null;
    parentSlug?: string | null;
    stateId?: string | null;
    lgaId?: string | null;
    formerNames?: string[];
    status?: string;
    verificationStatus: VerificationStatusValue;
    verifiedAt: string | null;
  },
  sourceRecordId: string | null,
): Promise<string> {
  const slug = slugify(input.code ?? input.name);
  let parentId: string | null = null;
  const parentKey = input.parentSlug ?? (input.parentCode || input.parentName ? slugify(input.parentCode ?? input.parentName ?? "") : null);
  if (parentKey && parentKey !== slug) {
    const parent = await tx.institution.findUnique({ where: { slug: parentKey } });
    if (parent) {
      parentId = parent.id;
    } else {
      // Parent ministry named by the source but not imported yet: create
      // the stub now so the hierarchy link is never silently dropped.
      const parentTypeId = await ensureInstitutionType(tx, "MINISTRY", "Ministry");
      const stub = await tx.institution.create({
        data: {
          name: input.parentName ?? input.parentCode ?? parentKey,
          slug: parentKey,
          code: input.parentCode ?? null,
          typeId: parentTypeId,
          tier: input.tier,
          stateId: input.stateId ?? null,
          verificationStatus: input.verificationStatus,
          verifiedAt: input.verifiedAt ? new Date(input.verifiedAt) : null,
          primarySourceRecordId: sourceRecordId,
        },
      });
      parentId = stub.id;
    }
  }
  const typeId = await ensureInstitutionType(tx, input.typeCode ?? "MDA", input.typeName ?? "Ministry, department or agency");
  const verifiedAt = input.verifiedAt ? new Date(input.verifiedAt) : null;
  const existing = await tx.institution.findUnique({ where: { slug } });
  if (existing) {
    // Slug is permanent: a rename appends the old name to formerNames
    // instead of minting a new institution row.
    const formerNames = [...new Set([...(existing.formerNames ?? []), ...(input.formerNames ?? []), ...(existing.name !== input.name ? [existing.name] : [])])];
    await tx.institution.update({
      where: { id: existing.id },
      data: {
        name: input.name,
        acronym: input.acronym ?? existing.acronym,
        code: input.code ?? existing.code,
        tier: input.tier,
        typeId,
        parentId: parentId ?? existing.parentId,
        stateId: input.stateId ?? existing.stateId,
        lgaId: input.lgaId ?? existing.lgaId,
        formerNames,
        status: input.status ?? existing.status,
        verificationStatus: input.verificationStatus,
        verifiedAt: verifiedAt ?? existing.verifiedAt,
        primarySourceRecordId: sourceRecordId ?? existing.primarySourceRecordId,
      },
    });
    return existing.id;
  }
  const row = await tx.institution.create({
    data: {
      name: input.name,
      slug,
      code: input.code,
      acronym: input.acronym ?? null,
      typeId,
      tier: input.tier,
      parentId,
      stateId: input.stateId ?? null,
      lgaId: input.lgaId ?? null,
      formerNames: input.formerNames ?? [],
      status: input.status ?? "ACTIVE",
      verificationStatus: input.verificationStatus,
      verifiedAt,
      primarySourceRecordId: sourceRecordId,
    },
  });
  return row.id;
}

export async function publishNormalisedRecord(args: {
  tx: Tx;
  normalised: NormalisedGovernmentRecord;
  sourceRecordId: string | null;
}): Promise<PublishResult> {
  const { tx, normalised, sourceRecordId } = args;
  const record = normalised.record;

  if (record.entityType === "CONTRACT") {
    const geo = geoOf(record);
    const state = stateRefOf(geo) ? await resolveState(tx, geo) : null;
    if (stateRefOf(geo) && !state) {
      throw new Error(`contract ${record.naturalKey} names a state that is not in the seeded geography; flagged for review instead of guessing`);
    }
    const lga = lgaRefOf(geo) ? await resolveLga(tx, geo, state?.id ?? null) : null;
    if (lgaRefOf(geo) && !lga) {
      throw new Error(`contract ${record.naturalKey} names an LGA that does not match the seeded geography for its state; flagged for review`);
    }
    const ward = wardRefOf(geo) ? await resolveWard(tx, geo, state?.id ?? null, lga?.id ?? null) : null;
    if (wardRefOf(geo) && !ward) {
      throw new Error(`contract ${record.naturalKey} names a ward that does not match the seeded geography for its LGA; flagged for review`);
    }
    const tier = record.tier ?? (lga ? "LOCAL" : state ? "STATE" : "FEDERAL");
    const procuringEntityId = await ensureInstitution(
      tx,
      { name: record.procuringEntityName, code: record.procuringEntityCode, tier, stateId: state?.id ?? null, lgaId: lga?.id ?? null },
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
        stateId: state?.id ?? null,
        lgaId: lga?.id ?? null,
        wardId: ward?.id ?? null,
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
        stateId: state?.id ?? null,
        lgaId: lga?.id ?? null,
        wardId: ward?.id ?? null,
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
        stateId: state?.id ?? null,
        lgaId: lga?.id ?? null,
        wardId: ward?.id ?? null,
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
        stateId: state?.id ?? null,
        lgaId: lga?.id ?? null,
        wardId: ward?.id ?? null,
        verificationStatus: "OFFICIALLY_PUBLISHED",
        primarySourceRecordId: sourceRecordId,
      },
    });
    return { entityType: "CONTRACT", entityId: contract.id, naturalKey: record.naturalKey };
  }

  if (record.entityType === "BUDGET_LINE") {
    const geo = geoOf(record);
    const state = stateRefOf(geo) ? await resolveState(tx, geo) : null;
    if (stateRefOf(geo) && !state) {
      throw new Error(`budget line ${record.naturalKey} names a state that is not in the seeded geography; flagged for review instead of guessing`);
    }
    const lga = lgaRefOf(geo) ? await resolveLga(tx, geo, state?.id ?? null) : null;
    if (lgaRefOf(geo) && !lga) {
      throw new Error(`budget line ${record.naturalKey} names an LGA that does not match the seeded geography for its state; flagged for review`);
    }
    const ward = wardRefOf(geo) ? await resolveWard(tx, geo, state?.id ?? null, lga?.id ?? null) : null;
    if (wardRefOf(geo) && !ward) {
      throw new Error(`budget line ${record.naturalKey} names a ward that does not match the seeded geography for its LGA; flagged for review`);
    }
    const tier = record.tier ?? (lga ? "LOCAL" : state ? "STATE" : "FEDERAL");
    const institutionId = await ensureInstitution(
      tx,
      { name: record.institutionName, code: record.institutionCode, tier, stateId: state?.id ?? null, lgaId: lga?.id ?? null },
      sourceRecordId,
    );
    const budget = await tx.budget.upsert({
      where: { institutionId_fiscalYear: { institutionId, fiscalYear: record.fiscalYear } },
      update: { tier, primarySourceRecordId: sourceRecordId ?? undefined },
      create: {
        institutionId,
        tier,
        fiscalYear: record.fiscalYear,
        title: `${tier === "FEDERAL" ? "Federal" : state?.name ?? tier} budget ${record.fiscalYear}`,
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
        stateId: state?.id ?? null,
        lgaId: lga?.id ?? null,
        wardId: ward?.id ?? null,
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
        stateId: state?.id ?? null,
        lgaId: lga?.id ?? null,
        wardId: ward?.id ?? null,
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

  if (record.entityType === "ALLOCATION") {
    const state = record.tier === "FEDERAL" ? null : await resolveState(tx, record);
    const lga = record.tier === "LOCAL" ? await resolveLga(tx, record, state?.id ?? null) : null;
    if (record.tier === "LOCAL" && (!state || !lga)) {
      throw new Error(`allocation ${record.naturalKey} does not match the seeded geography (state ${record.stateCode ?? record.stateSlug ?? record.stateName ?? "missing"}, LGA ${record.lgaCode ?? record.lgaSlug ?? record.lgaName ?? "missing"}); flagged for review instead of guessing`);
    }
    if (record.tier === "STATE" && !state) {
      throw new Error(`allocation ${record.naturalKey} names a state that is not in the seeded geography; flagged for review instead of guessing`);
    }
    const institutionId = record.institutionName || record.institutionCode
      ? await ensureInstitutionEx(tx, {
          name: record.institutionName ?? record.institutionCode ?? "FAAC recipient",
          code: record.institutionCode,
          tier: record.tier,
          stateId: state?.id ?? null,
          lgaId: lga?.id ?? null,
          verificationStatus: "OFFICIALLY_PUBLISHED",
          verifiedAt: null,
        }, sourceRecordId)
      : null;
    const periodStart = new Date(record.periodStart);
    const periodEnd = new Date(record.periodEnd);
    const existing = await tx.allocation.findFirst({
      where: { tier: record.tier, stateId: state?.id ?? null, lgaId: lga?.id ?? null, institutionId, periodStart, periodEnd },
    });
    // An allocation is a transfer for its tier and period. It is labelled
    // as such on every public read and never merged into a project budget.
    const allocation = existing
      ? await tx.allocation.update({
          where: { id: existing.id },
          data: { amount: record.amount, currency: record.currency, verificationStatus: "OFFICIALLY_PUBLISHED", primarySourceRecordId: sourceRecordId ?? existing.primarySourceRecordId },
        })
      : await tx.allocation.create({
          data: {
            tier: record.tier,
            stateId: state?.id ?? null,
            lgaId: lga?.id ?? null,
            institutionId,
            amount: record.amount,
            currency: record.currency,
            periodStart,
            periodEnd,
            verificationStatus: "OFFICIALLY_PUBLISHED",
            primarySourceRecordId: sourceRecordId,
          },
        });
    return { entityType: "ALLOCATION", entityId: allocation.id, naturalKey: record.naturalKey };
  }

  if (record.entityType === "LGA_PROFILE") {
    const state = await resolveState(tx, record);
    const lga = await resolveLga(tx, record, state?.id ?? null);
    if (!state || !lga) {
      throw new Error(`LGA profile ${record.naturalKey} does not match the seeded geography; profiles are matched by state plus LGA slug or source code, never created ad hoc`);
    }
    // Canonical geography stays as seeded. The portal import verifies the
    // row, fills coordinates only where they are missing, and attaches
    // the council institution named by the source.
    if ((lga.latitude === null || lga.longitude === null) && record.latitude !== null && record.longitude !== null) {
      await tx.lga.update({ where: { id: lga.id }, data: { latitude: record.latitude, longitude: record.longitude } });
    }
    if (record.councilName || record.councilCode) {
      await ensureInstitutionEx(tx, {
        name: record.councilName ?? record.councilCode ?? `${lga.name} Council`,
        code: record.councilCode,
        acronym: record.councilAcronym,
        tier: "LOCAL",
        typeCode: "COUNCIL",
        typeName: "Local government council",
        stateId: state.id,
        lgaId: lga.id,
        verificationStatus: record.verificationStatus,
        verifiedAt: record.lastVerifiedAt,
      }, sourceRecordId);
    }
    return { entityType: "LGA_PROFILE", entityId: lga.id, naturalKey: record.naturalKey };
  }

  if (record.entityType === "INSTITUTION") {
    const state = hasGeoRef(record) ? await resolveState(tx, record) : null;
    const lga = state ? await resolveLga(tx, record, state.id) : null;
    if ((record.stateCode || record.stateSlug || record.stateName) && !state) {
      throw new Error(`institution ${record.naturalKey} names a state that is not in the seeded geography; flagged for review`);
    }
    if ((record.lgaCode || record.lgaSlug || record.lgaName) && !lga) {
      throw new Error(`institution ${record.naturalKey} names an LGA that does not match the seeded geography for its state; flagged for review`);
    }
    const id = await ensureInstitutionEx(tx, {
      name: record.name,
      code: record.code,
      acronym: record.acronym,
      tier: record.tier,
      typeCode: record.typeCode,
      typeName: record.typeName,
      parentName: record.parentName,
      parentCode: record.parentCode,
      parentSlug: record.parentSlug,
      stateId: state?.id ?? null,
      lgaId: lga?.id ?? null,
      formerNames: record.formerNames,
      status: record.status,
      verificationStatus: record.verificationStatus,
      verifiedAt: record.lastVerifiedAt,
    }, sourceRecordId);
    return { entityType: "INSTITUTION", entityId: id, naturalKey: record.naturalKey };
  }

  if (record.entityType === "OFFICIAL") {
    const state = hasGeoRef(record) ? await resolveState(tx, record) : null;
    const lga = state ? await resolveLga(tx, record, state.id) : null;
    if ((record.stateCode || record.stateSlug || record.stateName) && !state) {
      throw new Error(`official ${record.naturalKey} names a state that is not in the seeded geography; flagged for review`);
    }
    if ((record.lgaCode || record.lgaSlug || record.lgaName) && !lga) {
      throw new Error(`official ${record.naturalKey} names an LGA that does not match the seeded geography for its state; flagged for review`);
    }
    const officialSlug = slugify(record.naturalKey.replace(/^official:/, ""));
    const verifiedAt = record.lastVerifiedAt ? new Date(record.lastVerifiedAt) : null;
    const official = await tx.official.upsert({
      where: { slug: officialSlug },
      update: {
        fullName: record.fullName,
        verificationStatus: record.verificationStatus,
        verifiedAt: verifiedAt ?? undefined,
        primarySourceRecordId: sourceRecordId ?? undefined,
      },
      create: {
        slug: officialSlug,
        fullName: record.fullName,
        verificationStatus: record.verificationStatus,
        verifiedAt,
        primarySourceRecordId: sourceRecordId,
      },
    });

    let partyId: string | null = null;
    if (record.partyName || record.partyAbbreviation) {
      const partySlug = slugify(record.partyAbbreviation ?? record.partyName ?? "party");
      const party = await tx.politicalParty.upsert({
        where: { slug: partySlug },
        update: { name: record.partyName ?? record.partyAbbreviation ?? partySlug },
        create: {
          slug: partySlug,
          name: record.partyName ?? record.partyAbbreviation ?? partySlug,
          abbreviation: record.partyAbbreviation,
          verificationStatus: record.verificationStatus,
          verifiedAt,
          primarySourceRecordId: sourceRecordId,
        },
      });
      partyId = party.id;
    }

    const institutionId = await ensureInstitutionEx(tx, {
      name: record.institutionName || record.institutionCode || record.officeTitle,
      code: record.institutionCode,
      tier: record.officeTier,
      typeCode: record.officeLevel === "LEGISLATURE" ? "LEGISLATURE" : "MDA",
      typeName: record.officeLevel === "LEGISLATURE" ? "Legislature" : "Ministry, department or agency",
      stateId: state?.id ?? null,
      lgaId: lga?.id ?? null,
      verificationStatus: record.verificationStatus,
      verifiedAt: record.lastVerifiedAt,
    }, sourceRecordId);
    const institution = await tx.institution.findUnique({ where: { id: institutionId }, select: { slug: true } });

    let constituencyId: string | null = null;
    if (record.constituencyName && state) {
      const constituencySlug = slugify(record.constituencyName);
      constituencyId = (await tx.constituency.upsert({
        where: { slug: constituencySlug },
        update: { name: record.constituencyName },
        create: {
          slug: constituencySlug,
          name: record.constituencyName,
          kind: record.constituencyKind ?? "FEDERAL",
          stateId: state.id,
          verificationStatus: record.verificationStatus,
          verifiedAt,
          primarySourceRecordId: sourceRecordId,
        },
      })).id;
    }

    const officeSlug = slugify(`${institution?.slug ?? "institution"}-${record.officeTitle}-${record.constituencyName ?? state?.slug ?? lga?.slug ?? record.officeTier}`);
    const office = await tx.office.upsert({
      where: { slug: officeSlug },
      update: {
        title: record.officeTitle,
        institutionId,
        constituencyId: constituencyId ?? undefined,
        stateId: state?.id ?? null,
        lgaId: lga?.id ?? null,
        verificationStatus: record.verificationStatus,
        verifiedAt: verifiedAt ?? undefined,
        primarySourceRecordId: sourceRecordId ?? undefined,
      },
      create: {
        slug: officeSlug,
        title: record.officeTitle,
        tier: record.officeTier,
        level: record.officeLevel,
        institutionId,
        constituencyId,
        stateId: state?.id ?? null,
        lgaId: lga?.id ?? null,
        verificationStatus: record.verificationStatus,
        verifiedAt,
        primarySourceRecordId: sourceRecordId,
      },
    });

    // History is never overwritten: re-importing the same tenure updates
    // only its closing date on that same row, a new tenure is a new row.
    const tenureStart = new Date(record.tenureStart);
    const existingTenure = await tx.officeTenure.findFirst({
      where: { officialId: official.id, officeId: office.id, startDate: tenureStart },
    });
    if (existingTenure) {
      await tx.officeTenure.update({
        where: { id: existingTenure.id },
        data: { endDate: record.tenureEnd ? new Date(record.tenureEnd) : null, verificationStatus: record.verificationStatus, verifiedAt: verifiedAt ?? existingTenure.verifiedAt, primarySourceRecordId: sourceRecordId ?? existingTenure.primarySourceRecordId },
      });
    } else {
      await tx.officeTenure.create({
        data: {
          officialId: official.id,
          officeId: office.id,
          startDate: tenureStart,
          endDate: record.tenureEnd ? new Date(record.tenureEnd) : null,
          verificationStatus: record.verificationStatus,
          verifiedAt,
          primarySourceRecordId: sourceRecordId,
        },
      });
    }

    if (partyId) {
      const affiliationStart = new Date(record.affiliationStart ?? record.tenureStart);
      const existingAffiliation = await tx.politicalAffiliation.findFirst({
        where: { officialId: official.id, partyId, startDate: affiliationStart },
      });
      if (!existingAffiliation) {
        await tx.politicalAffiliation.create({
          data: {
            officialId: official.id,
            partyId,
            startDate: affiliationStart,
            endDate: record.affiliationEnd ? new Date(record.affiliationEnd) : null,
            verificationStatus: record.verificationStatus,
            verifiedAt,
            primarySourceRecordId: sourceRecordId,
          },
        });
      }
    }
    return { entityType: "OFFICIAL", entityId: official.id, naturalKey: record.naturalKey };
  }

  if (record.entityType === "PROJECT") {
    const geo = geoOf(record);
    const state = await resolveState(tx, geo);
    if (stateRefOf(geo) && !state) {
      throw new Error(`project ${record.naturalKey} names a state that is not in the seeded geography; flagged for review instead of guessing`);
    }
    const lga = lgaRefOf(geo) ? await resolveLga(tx, geo, state?.id ?? null) : null;
    if (lgaRefOf(geo) && !lga) {
      throw new Error(`project ${record.naturalKey} names an LGA that does not match the seeded geography for its state; flagged for review`);
    }
    const ward = wardRefOf(geo) ? await resolveWard(tx, geo, state?.id ?? null, lga?.id ?? null) : null;
    if (wardRefOf(geo) && !ward) {
      throw new Error(`project ${record.naturalKey} names a ward that does not match the seeded geography for its LGA; flagged for review, never a fuzzy write`);
    }
    const tier = record.tier;
    const fundingInstitutionId = await ensureInstitutionEx(
      tx,
      {
        name: record.fundingInstitutionName,
        code: record.fundingInstitutionCode,
        tier,
        stateId: state?.id ?? null,
        lgaId: lga?.id ?? null,
        verificationStatus: record.verificationStatus,
        verifiedAt: null,
      },
      sourceRecordId,
    );
    const implementingInstitutionId =
      record.implementingInstitutionName || record.implementingInstitutionCode
        ? await ensureInstitutionEx(
            tx,
            {
              name: record.implementingInstitutionName ?? record.implementingInstitutionCode ?? record.fundingInstitutionName,
              code: record.implementingInstitutionCode,
              tier,
              stateId: state?.id ?? null,
              lgaId: lga?.id ?? null,
              verificationStatus: record.verificationStatus,
              verifiedAt: null,
            },
            sourceRecordId,
          )
        : fundingInstitutionId;

    let constituencyId: string | null = null;
    if (record.constituencyName && state) {
      const constituencySlug = slugify(record.constituencyName);
      constituencyId = (
        await tx.constituency.upsert({
          where: { slug: constituencySlug },
          update: { name: record.constituencyName },
          create: {
            slug: constituencySlug,
            name: record.constituencyName,
            kind: tier === "FEDERAL" ? "FEDERAL" : "STATE",
            stateId: state.id,
            verificationStatus: record.verificationStatus,
            primarySourceRecordId: sourceRecordId,
          },
        })
      ).id;
    }

    const status = (
      ["PROPOSED", "BUDGETED", "PROCUREMENT", "AWARDED", "ONGOING", "DELAYED", "COMPLETED", "ABANDONED", "UNVERIFIED"].includes(
        record.status,
      )
        ? record.status
        : "UNVERIFIED"
    ) as "PROPOSED" | "BUDGETED" | "PROCUREMENT" | "AWARDED" | "ONGOING" | "DELAYED" | "COMPLETED" | "ABANDONED" | "UNVERIFIED";
    const projectSlug = slugify(record.naturalKey);
    const common = {
      title: record.title,
      description: record.description,
      category: record.category,
      tier,
      status,
      fundingInstitutionId,
      implementingInstitutionId,
      stateId: state?.id ?? null,
      lgaId: lga?.id ?? null,
      wardId: ward?.id ?? null,
      constituencyId: constituencyId ?? undefined,
      budgetYear: record.budgetYear,
      startDate: record.startDate ? new Date(record.startDate) : null,
      expectedCompletionDate: record.expectedCompletionDate ? new Date(record.expectedCompletionDate) : null,
      actualCompletionDate: record.actualCompletionDate ? new Date(record.actualCompletionDate) : null,
      verificationStatus: record.verificationStatus,
    };
    const project = await tx.project.upsert({
      where: { slug: projectSlug },
      update: { ...common, primarySourceRecordId: sourceRecordId ?? undefined },
      create: { slug: projectSlug, ...common, primarySourceRecordId: sourceRecordId },
    });

    // One primary location per published row: the ward when named, else
    // the LGA or state label. Location rows need a state, so a project
    // with no resolved state keeps its project row only.
    if (state) {
      const existingLocation = await tx.projectLocation.findFirst({
        where: { projectId: project.id, isPrimary: true },
      });
      if (!existingLocation) {
        await tx.projectLocation.create({
          data: {
            projectId: project.id,
            stateId: state.id,
            lgaId: lga?.id ?? null,
            wardId: ward?.id ?? null,
            constituencyId: constituencyId ?? null,
            locationLabel: ward?.name ?? lga?.name ?? state.name,
            isPrimary: true,
            verificationStatus: record.verificationStatus,
            primarySourceRecordId: sourceRecordId,
          },
        });
      }
    }
    return { entityType: "PROJECT", entityId: project.id, naturalKey: record.naturalKey };
  }

  // GENERIC records are staged and reviewable but have no core table in
  // this stage. Approving one records the decision and keeps the payload.
  return { entityType: "GENERIC", entityId: "", naturalKey: record.naturalKey };
}
