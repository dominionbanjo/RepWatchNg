import { z } from "zod";

/**
 * Ingestion contracts shared by the API, the worker and the web admin
 * surface (Stage 4). Shapes follow docs/blueprint/08-normalisation-verification.md
 * section 1 (the locked GovernmentDataConnector contract) and section 2
 * (the mandatory provenance list). Queue job names and payloads live here
 * so the API enqueues and the worker processes one agreed shape.
 */

export const CONNECTOR_SOURCE_TYPES = ["api", "csv", "excel", "pdf", "website"] as const;
export type ConnectorSourceType = (typeof CONNECTOR_SOURCE_TYPES)[number];

export const EXTRACTION_METHODS = [
  "API",
  "CSV_IMPORT",
  "EXCEL_IMPORT",
  "PDF_EXTRACTION",
  "WEBSITE_COLLECTION",
  "MANUAL_UPLOAD",
] as const;
export type ExtractionMethod = (typeof EXTRACTION_METHODS)[number];

export const INGESTION_CONNECTOR_KEYS = [
  "bpp-nocopo",
  "budget-office",
  "generic-csv",
  "generic-excel",
  "generic-pdf",
  "generic-api",
  "generic-website",
] as const;
export type IngestionConnectorKey = (typeof INGESTION_CONNECTOR_KEYS)[number];

/** BullMQ job names on the imports and data-validation queues. */
export const IMPORT_RUN_JOB = "ingestion.run" as const;
export const IMPORT_VALIDATE_JOB = "ingestion.validate" as const;

export const importJobPayloadSchema = z.object({
  importJobId: z.string().min(1),
});
export type ImportJobPayload = z.infer<typeof importJobPayloadSchema>;

/** Provenance carried by every normalised record (blueprint section 2). */
export interface NormalisedProvenance {
  sourceUrl: string | null;
  sourceDocumentName: string | null;
  storageKey: string | null;
  publisherName: string | null;
  publicationDate: string | null;
  reportingPeriodStart: string | null;
  reportingPeriodEnd: string | null;
  extractionMethod: string;
  originalSourceIdentifier: string | null;
}

export type NormalisedEntityType = "CONTRACT" | "BUDGET_LINE" | "GENERIC";

export interface NormalisedContractRecord {
  entityType: "CONTRACT";
  /** Natural key: the OCID, kept as the source identifier. */
  naturalKey: string;
  ocid: string;
  title: string;
  procurementMethod: string | null;
  category: string | null;
  status: string | null;
  tenderEstimatedValue: string | null;
  procuringEntityName: string;
  procuringEntityCode: string | null;
  contractorName: string | null;
  contractorRegistrationIdentifier: string | null;
  awardValue: string | null;
  awardDate: string | null;
  currency: string;
  periodStart: string | null;
  periodEnd: string | null;
}

export interface NormalisedBudgetLineRecord {
  entityType: "BUDGET_LINE";
  /** Natural key: MDA slug or code, fiscal year and budget code. */
  naturalKey: string;
  institutionName: string;
  institutionCode: string | null;
  fiscalYear: number;
  budgetCode: string;
  description: string;
  category: string | null;
  economicClassification: string | null;
  fundingSource: string | null;
  proposedAmount: string | null;
  approvedAmount: string | null;
  revisedAmount: string | null;
  currency: string;
  releases: Array<{
    amount: string;
    periodStart: string | null;
    periodEnd: string | null;
    kind: "CAPITAL" | "RECURRENT" | null;
  }>;
  expenditures: Array<{
    amount: string;
    periodStart: string | null;
    periodEnd: string | null;
    kind: "CAPITAL" | "RECURRENT" | null;
  }>;
}

export interface NormalisedGenericRecord {
  entityType: "GENERIC";
  naturalKey: string;
  fields: Record<string, string | number | boolean | null>;
}

export type NormalisedRecord =
  | NormalisedContractRecord
  | NormalisedBudgetLineRecord
  | NormalisedGenericRecord;

export interface NormalisedGovernmentRecord {
  record: NormalisedRecord;
  provenance: NormalisedProvenance;
  /** Field level trace: target field, source field, raw value. */
  transformations: Array<{ targetField: string; sourceField: string; rawValue: unknown }>;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/**
 * The locked connector contract (blueprint 08 section 1). fetch returns raw
 * records only. normalize maps one raw record. validate checks one
 * normalised record. No connector writes normalised rows directly.
 */
export interface GovernmentDataConnector {
  connectorKey: string;
  sourceName: string;
  sourceType: ConnectorSourceType;
  extractionMethod: ExtractionMethod;
  fetch(input: ConnectorFetchInput): Promise<unknown[]>;
  normalize(
    raw: unknown,
    context: ConnectorRecordContext,
  ): Promise<NormalisedGovernmentRecord[]>;
  validate(record: NormalisedGovernmentRecord): Promise<ValidationResult>;
}

export interface ConnectorFetchInput {
  sourceUrl: string | null;
  /** Raw document bytes when the operator supplied a download or upload. */
  content: Uint8Array | null;
  /** Already parsed payload for API and inline imports (tests, seeds). */
  payload: unknown | null;
}

export interface ConnectorRecordContext {
  rowNumber: number;
  provenanceBase: NormalisedProvenance;
}

/** Coverage block stored on every import job so partial imports stay visible. */
export interface ImportCoverageSummary {
  fetched: number;
  valid: number;
  failed: number;
  duplicates: number;
  conflicts: number;
  skippedDuplicates: number;
  periodStart: string | null;
  periodEnd: string | null;
  years: Record<string, number>;
  byInstitution: Record<string, number>;
  expectedCount: number | null;
  /** True only when an expected count was published and was met with no failures. */
  isComplete: boolean;
  completenessBasis: "PUBLISHED_EXPECTED_COUNT" | "FETCHED_ONLY";
}

export const createImportSchema = z.object({
  connectorKey: z.enum(INGESTION_CONNECTOR_KEYS),
  dataSourceSlug: z.string().min(1).max(120).optional(),
  sourceUrl: z.string().url().max(2000).optional(),
  documentTitle: z.string().min(1).max(300).optional(),
  publicationDate: z.string().datetime().optional(),
  reportingPeriodStart: z.string().datetime().optional(),
  reportingPeriodEnd: z.string().datetime().optional(),
  /** Total the publisher says the dataset holds, when published. */
  expectedCount: z.number().int().nonnegative().optional(),
  /** Base64 document bytes for CSV, Excel and PDF imports. */
  contentBase64: z.string().min(1).optional(),
  /** Already parsed records for API and inline imports. */
  records: z.array(z.record(z.unknown())).optional(),
});
export type CreateImportBody = z.infer<typeof createImportSchema>;

export const reviewDecisionSchema = z.object({
  reason: z.string().min(1).max(1000).optional(),
});
export type ReviewDecisionBody = z.infer<typeof reviewDecisionSchema>;
