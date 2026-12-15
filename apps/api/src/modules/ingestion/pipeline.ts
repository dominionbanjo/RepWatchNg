import { createHash } from "node:crypto";
import type {
  GovernmentDataConnector,
  ImportCoverageSummary,
  NormalisedGovernmentRecord,
  NormalisedProvenance,
} from "@repwatch/shared";
import { canonicalJson } from "../provenance/provenance";
import { yearOfIso } from "./values";

/**
 * Pure import pipeline core (blueprint 08 section 7 order): normalise,
 * validate, duplicate detection against the batch and against already
 * published records, then stage for the moderator review queue. Nothing
 * here writes to the database, so every stage is unit testable and the
 * Nest service only persists what this core decides.
 */

export type PipelineRowStatus =
  | "PENDING_REVIEW"
  | "FAILED"
  | "DUPLICATE_IN_BATCH"
  | "SKIPPED_DUPLICATE"
  | "CONFLICT";

export interface ExistingPublishedRecord {
  entityType: string;
  naturalKey: string;
  entityId: string;
  /** Fingerprint of the published money and date fields, same recipe as below. */
  fingerprint: string;
}

export interface PipelineRow {
  rowNumber: number;
  sourceIdentifier: string | null;
  naturalKey: string | null;
  entityType: string;
  status: PipelineRowStatus;
  raw: unknown;
  normalised: NormalisedGovernmentRecord | null;
  errors: string[];
  warnings: string[];
  contentHash: string;
  duplicateOf: string | null;
}

export interface PipelineResult {
  rows: PipelineRow[];
  counts: {
    fetched: number;
    valid: number;
    failed: number;
    duplicates: number;
    conflicts: number;
    skippedDuplicates: number;
  };
  coverage: ImportCoverageSummary;
}

export function fingerprintForRecord(record: NormalisedGovernmentRecord): string {
  const value = record.record;
  let core: unknown;
  if (value.entityType === "CONTRACT") {
    core = { ocid: value.ocid, awardValue: value.awardValue, awardDate: value.awardDate, contractor: value.contractorName, currency: value.currency };
  } else if (value.entityType === "BUDGET_LINE") {
    core = {
      naturalKey: value.naturalKey,
      approved: value.approvedAmount,
      revised: value.revisedAmount,
      proposed: value.proposedAmount,
      releases: value.releases.map((release) => release.amount),
      expenditures: value.expenditures.map((expenditure) => expenditure.amount),
    };
  } else if (value.entityType === "ALLOCATION") {
    core = { naturalKey: value.naturalKey, amount: value.amount, currency: value.currency, periodStart: value.periodStart, periodEnd: value.periodEnd, tier: value.tier };
  } else if (value.entityType === "LGA_PROFILE") {
    core = { naturalKey: value.naturalKey, latitude: value.latitude, longitude: value.longitude, councilName: value.councilName, headquarters: value.headquarters };
  } else if (value.entityType === "INSTITUTION") {
    core = { naturalKey: value.naturalKey, name: value.name, tier: value.tier, typeCode: value.typeCode, parent: value.parentCode ?? value.parentName, status: value.status, lastVerifiedAt: value.lastVerifiedAt };
  } else if (value.entityType === "OFFICIAL") {
    core = {
      naturalKey: value.naturalKey,
      fullName: value.fullName,
      officeTitle: value.officeTitle,
      officeKind: value.officeKind,
      tenureStart: value.tenureStart,
      tenureEnd: value.tenureEnd,
      party: value.partyAbbreviation ?? value.partyName,
      lastVerifiedAt: value.lastVerifiedAt,
    };
  } else if (value.entityType === "PROJECT") {
    core = {
      naturalKey: value.naturalKey,
      title: value.title,
      status: value.status,
      funding: value.fundingInstitutionName,
      budgetYear: value.budgetYear,
      expectedCompletionDate: value.expectedCompletionDate,
      actualCompletionDate: value.actualCompletionDate,
    };
  } else {
    core = value.fields;
  }
  return createHash("sha256").update(canonicalJson(core)).digest("hex");
}

function institutionLabel(record: NormalisedGovernmentRecord): string | null {
  if (record.record.entityType === "CONTRACT") return record.record.procuringEntityName || null;
  if (record.record.entityType === "BUDGET_LINE") return record.record.institutionName || null;
  if (record.record.entityType === "ALLOCATION") return record.record.institutionName ?? record.record.lgaName ?? record.record.stateName ?? record.record.tier;
  if (record.record.entityType === "LGA_PROFILE") return record.record.councilName ?? record.record.lgaName;
  if (record.record.entityType === "INSTITUTION") return record.record.name || null;
  if (record.record.entityType === "OFFICIAL") return record.record.institutionName || null;
  if (record.record.entityType === "PROJECT") return record.record.fundingInstitutionName || null;
  return null;
}

function recordDate(record: NormalisedGovernmentRecord): string | null {
  if (record.record.entityType === "CONTRACT") return record.record.awardDate;
  if (record.record.entityType === "BUDGET_LINE") {
    return `${record.record.fiscalYear}-01-01T00:00:00.000Z`;
  }
  if (record.record.entityType === "ALLOCATION") return record.record.periodStart || null;
  if (record.record.entityType === "OFFICIAL") return record.record.tenureStart || record.record.lastVerifiedAt;
  if (record.record.entityType === "INSTITUTION") return record.record.lastVerifiedAt;
  if (record.record.entityType === "LGA_PROFILE") return record.record.lastVerifiedAt;
  if (record.record.entityType === "PROJECT") {
    return (
      record.record.startDate ??
      record.record.expectedCompletionDate ??
      (record.record.budgetYear ? `${record.record.budgetYear}-01-01T00:00:00.000Z` : null)
    );
  }
  return null;
}

function recordYear(record: NormalisedGovernmentRecord): number | null {
  if (record.record.entityType === "BUDGET_LINE") return record.record.fiscalYear;
  if (record.record.entityType === "PROJECT") return record.record.budgetYear ?? yearOfIso(recordDate(record));
  return yearOfIso(recordDate(record));
}

export async function runPipeline(args: {
  connector: GovernmentDataConnector;
  rawRecords: unknown[];
  provenanceBase: NormalisedProvenance;
  existingPublished?: ExistingPublishedRecord[];
  expectedCount?: number | null;
  /** DataSource slug of the job, for config driven connectors (Stage 12). */
  dataSourceSlug?: string | null;
}): Promise<PipelineResult> {
  const { connector, rawRecords, provenanceBase } = args;
  const existingByKey = new Map(
    (args.existingPublished ?? []).map((entry) => [`${entry.entityType}:${entry.naturalKey}`, entry]),
  );
  const seenInBatch = new Map<string, number>();
  const rows: PipelineRow[] = [];

  for (let index = 0; index < rawRecords.length; index += 1) {
    const raw = rawRecords[index];
    const rowNumber = index + 1;
    const contentHash = createHash("sha256").update(canonicalJson(raw ?? null)).digest("hex");
    let normalisedList: NormalisedGovernmentRecord[];
    try {
      normalisedList = await connector.normalize(raw, {
        rowNumber,
        provenanceBase,
        dataSourceSlug: args.dataSourceSlug ?? null,
      });
    } catch (error) {
      rows.push({
        rowNumber,
        sourceIdentifier: null,
        naturalKey: null,
        entityType: "GENERIC",
        status: "FAILED",
        raw,
        normalised: null,
        errors: [`normalisation failed: ${error instanceof Error ? error.message : String(error)}`],
        warnings: [],
        contentHash,
        duplicateOf: null,
      });
      continue;
    }

    if (normalisedList.length === 0) {
      rows.push({
        rowNumber,
        sourceIdentifier: null,
        naturalKey: null,
        entityType: "GENERIC",
        status: "FAILED",
        raw,
        normalised: null,
        errors: ["normalisation produced no records for this row"],
        warnings: [],
        contentHash,
        duplicateOf: null,
      });
      continue;
    }

    for (const [subIndex, normalised] of normalisedList.entries()) {
      const effectiveRowNumber = normalisedList.length === 1 ? rowNumber : rowNumber;
      void subIndex;
      const entityType = normalised.record.entityType;
      const naturalKey = normalised.record.naturalKey || null;
      const sourceIdentifier = normalised.provenance.originalSourceIdentifier;
      const builtHash = createHash("sha256").update(canonicalJson(raw ?? null)).digest("hex");

      const validation = await connector.validate(normalised);
      if (!validation.valid) {
        rows.push({
          rowNumber: effectiveRowNumber,
          sourceIdentifier,
          naturalKey,
          entityType,
          status: "FAILED",
          raw,
          normalised,
          errors: validation.errors,
          warnings: validation.warnings,
          contentHash: builtHash,
          duplicateOf: null,
        });
        continue;
      }

      const batchKey = naturalKey ? `${entityType}:${naturalKey}` : null;

      // Published records are checked first: a second row in the same
      // batch can still be a conflict with what is already public, even
      // when an earlier row in this batch was skipped as identical.
      const existing = batchKey ? existingByKey.get(batchKey) : undefined;
      if (existing) {
        const fingerprint = fingerprintForRecord(normalised);
        if (fingerprint === existing.fingerprint) {
          rows.push({
            rowNumber: effectiveRowNumber,
            sourceIdentifier,
            naturalKey,
            entityType,
            status: "SKIPPED_DUPLICATE",
            raw,
            normalised,
            errors: [],
            warnings: [...validation.warnings, "identical record already published, skipped so re-running the import creates no duplicate"],
            contentHash: builtHash,
            duplicateOf: existing.entityId,
          });
          continue;
        }
        rows.push({
          rowNumber: effectiveRowNumber,
          sourceIdentifier,
          naturalKey,
          entityType,
          status: "CONFLICT",
          raw,
          normalised,
          errors: [],
          warnings: [...validation.warnings, "same natural key as a published record but different money or date values, queued for a moderator to resolve without overwriting"],
          contentHash: builtHash,
          duplicateOf: existing.entityId,
        });
        continue;
      }

      if (batchKey && seenInBatch.has(batchKey)) {
        rows.push({
          rowNumber: effectiveRowNumber,
          sourceIdentifier,
          naturalKey,
          entityType,
          status: "DUPLICATE_IN_BATCH",
          raw,
          normalised,
          errors: [],
          warnings: validation.warnings,
          contentHash: builtHash,
          duplicateOf: `row ${seenInBatch.get(batchKey)} in this batch`,
        });
        continue;
      }
      if (batchKey) seenInBatch.set(batchKey, effectiveRowNumber);

      rows.push({
        rowNumber: effectiveRowNumber,
        sourceIdentifier,
        naturalKey,
        entityType,
        status: "PENDING_REVIEW",
        raw,
        normalised,
        errors: [],
        warnings: validation.warnings,
        contentHash: builtHash,
        duplicateOf: null,
      });
    }
  }

  const counts = {
    fetched: rawRecords.length,
    valid: rows.filter((row) => row.status === "PENDING_REVIEW" || row.status === "CONFLICT").length,
    failed: rows.filter((row) => row.status === "FAILED").length,
    duplicates: rows.filter((row) => row.status === "DUPLICATE_IN_BATCH").length,
    conflicts: rows.filter((row) => row.status === "CONFLICT").length,
    skippedDuplicates: rows.filter((row) => row.status === "SKIPPED_DUPLICATE").length,
  };

  const years: Record<string, number> = {};
  const byInstitution: Record<string, number> = {};
  let periodStart: string | null = null;
  let periodEnd: string | null = null;
  for (const row of rows) {
    // Coverage counts distinct staged records only. Duplicates, skipped
    // re-imports and failures stay in the fetched and failed counts.
    if (!row.normalised || (row.status !== "PENDING_REVIEW" && row.status !== "CONFLICT")) continue;
    const year = recordYear(row.normalised);
    if (year) years[String(year)] = (years[String(year)] ?? 0) + 1;
    const institution = institutionLabel(row.normalised);
    if (institution) byInstitution[institution] = (byInstitution[institution] ?? 0) + 1;
    const date = recordDate(row.normalised);
    if (date) {
      if (periodStart === null || date < periodStart) periodStart = date;
      if (periodEnd === null || date > periodEnd) periodEnd = date;
    }
  }

  const expectedCount = args.expectedCount ?? null;
  const isComplete =
    expectedCount !== null &&
    counts.fetched >= expectedCount &&
    counts.failed === 0 &&
    counts.duplicates === 0;

  return {
    rows,
    counts,
    coverage: {
      fetched: counts.fetched,
      valid: counts.valid,
      failed: counts.failed,
      duplicates: counts.duplicates,
      conflicts: counts.conflicts,
      skippedDuplicates: counts.skippedDuplicates,
      periodStart,
      periodEnd,
      years,
      byInstitution,
      expectedCount,
      isComplete,
      completenessBasis: expectedCount !== null ? "PUBLISHED_EXPECTED_COUNT" : "FETCHED_ONLY",
    },
  };
}
