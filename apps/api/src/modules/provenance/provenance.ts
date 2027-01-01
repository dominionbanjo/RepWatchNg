import { createHash } from "node:crypto";

/**
 * Public provenance contract (Stage 2 provenance task).
 *
 * Every public figure on RepWatch carries one of exactly three verification
 * states, shown to readers with a plain label, plus the source attribution
 * block joined from the immutable source record and snapshot. The status is
 * never nullable in this contract: a normalised record without a status
 * cannot be serialised for publication.
 */

export type VerificationStatusValue =
  | "OFFICIALLY_PUBLISHED"
  | "INDEPENDENTLY_VERIFIED"
  | "COMMUNITY_REPORTED";

export const VERIFICATION_LABELS: Record<VerificationStatusValue, string> = {
  OFFICIALLY_PUBLISHED: "Officially published",
  INDEPENDENTLY_VERIFIED: "Independently verified",
  COMMUNITY_REPORTED: "Community reported",
};

export interface ProvenanceRecordLike {
  verificationStatus: VerificationStatusValue;
  verifiedById?: string | null;
  verifiedAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

export interface ProvenanceSourceAttribution {
  sourceUrl?: string | null;
  sourceDocumentName?: string | null;
  publisherName?: string | null;
  publicationDate?: Date | string | null;
  reportingPeriodStart?: Date | string | null;
  reportingPeriodEnd?: Date | string | null;
  importedAt?: Date | string | null;
  extractionMethod?: string | null;
  originalSourceIdentifier?: string | null;
}

export interface PublicProvenance {
  verificationStatus: VerificationStatusValue;
  verificationLabel: string;
  verifiedById: string | null;
  verifiedAt: string | null;
  lastUpdatedAt: string | null;
  source: {
    sourceUrl: string | null;
    sourceDocumentName: string | null;
    publisherName: string | null;
    publicationDate: string | null;
    reportingPeriod: { start: string | null; end: string | null };
    importedAt: string | null;
    extractionMethod: string | null;
    originalSourceIdentifier: string | null;
  } | null;
}

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : value;
}

export function serializePublicProvenance(
  record: ProvenanceRecordLike,
  source?: ProvenanceSourceAttribution | null,
): PublicProvenance {
  if (!record || !record.verificationStatus) {
    throw new Error("verificationStatus is required: public records always carry one of the three verification states");
  }
  const label = VERIFICATION_LABELS[record.verificationStatus];
  if (!label) {
    throw new Error(`unknown verification status: ${record.verificationStatus}`);
  }
  return {
    verificationStatus: record.verificationStatus,
    verificationLabel: label,
    verifiedById: record.verifiedById ?? null,
    verifiedAt: isoOrNull(record.verifiedAt),
    lastUpdatedAt: isoOrNull(record.updatedAt),
    source: source
      ? {
          sourceUrl: source.sourceUrl ?? null,
          sourceDocumentName: source.sourceDocumentName ?? null,
          publisherName: source.publisherName ?? null,
          publicationDate: isoOrNull(source.publicationDate),
          reportingPeriod: {
            start: isoOrNull(source.reportingPeriodStart),
            end: isoOrNull(source.reportingPeriodEnd),
          },
          importedAt: isoOrNull(source.importedAt),
          extractionMethod: source.extractionMethod ?? null,
          originalSourceIdentifier: source.originalSourceIdentifier ?? null,
        }
      : null,
  };
}

/**
 * INDEPENDENTLY_VERIFIED is a claim that someone checked the record. The
 * database CHECK constraint enforces the same rule; this guard fails fast
 * with a clear message in service code before any write is attempted.
 */
export function assertVerificationActor(
  status: VerificationStatusValue,
  verifiedById?: string | null,
  verifiedAt?: Date | string | null,
): void {
  if (status === "INDEPENDENTLY_VERIFIED" && (!verifiedById || !verifiedAt)) {
    throw new Error("INDEPENDENTLY_VERIFIED requires verifiedById and verifiedAt");
  }
}

export interface CorrectionInput {
  entityType: string;
  entityId: string;
  fieldName: string;
  previousValue: unknown;
  newValue: unknown;
  reason: string;
  actorType: string;
  actorId?: string | null;
  actorLabel?: string | null;
  transformVersion?: string | null;
  sourceRecordId?: string | null;
  importJobId?: string | null;
}

export interface TransformationHistoryData {
  normalisedEntityType: string;
  normalisedEntityId: string;
  sourceRecordId: string | null;
  importJobId: string | null;
  eventType: string;
  fieldName: string | null;
  previousValue: unknown;
  newValue: unknown;
  reason: string | null;
  actorType: string;
  actorId: string | null;
  actorLabel: string | null;
  transformVersion: string | null;
}

function requireReason(reason: string | null | undefined, eventType: string): string {
  if (!reason || !reason.trim()) {
    throw new Error(`${eventType} requires a non-empty reason`);
  }
  return reason.trim();
}

/**
 * Builds the append-only history row for a field correction. Editing a
 * normalised value goes through this builder and never touches the stored
 * source record: the original payload and its hash stay byte-identical,
 * and the correction is recorded here with field, previous value, new
 * value, actor and reason (the Section 2.3 rule, for example a contract
 * amount corrected from 500,000,000 to 700,000,000 with a stated reason).
 */
export function buildCorrectionHistory(input: CorrectionInput): TransformationHistoryData {
  return {
    normalisedEntityType: input.entityType,
    normalisedEntityId: input.entityId,
    sourceRecordId: input.sourceRecordId ?? null,
    importJobId: input.importJobId ?? null,
    eventType: "CORRECTED",
    fieldName: input.fieldName,
    previousValue: input.previousValue ?? null,
    newValue: input.newValue ?? null,
    reason: requireReason(input.reason, "CORRECTED"),
    actorType: input.actorType,
    actorId: input.actorId ?? null,
    actorLabel: input.actorLabel ?? null,
    transformVersion: input.transformVersion ?? null,
  };
}

export function buildVerificationChangeHistory(
  input: Omit<CorrectionInput, "fieldName" | "newValue"> & { newStatus: VerificationStatusValue },
): TransformationHistoryData {
  return {
    normalisedEntityType: input.entityType,
    normalisedEntityId: input.entityId,
    sourceRecordId: input.sourceRecordId ?? null,
    importJobId: input.importJobId ?? null,
    eventType: "VERIFICATION_CHANGED",
    fieldName: "verificationStatus",
    previousValue: input.previousValue ?? null,
    newValue: input.newStatus,
    reason: requireReason(input.reason, "VERIFICATION_CHANGED"),
    actorType: input.actorType,
    actorId: input.actorId ?? null,
    actorLabel: input.actorLabel ?? null,
    transformVersion: input.transformVersion ?? null,
  };
}

/** Deterministic JSON with recursively sorted object keys, for hashing. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return `{${entries.map(([key, val]) => `${JSON.stringify(key)}:${canonicalJson(val)}`).join(",")}}`;
}

export function sha256Hex(data: string | Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

export function contentHashForPayload(payload: unknown): string {
  return sha256Hex(canonicalJson(payload));
}
