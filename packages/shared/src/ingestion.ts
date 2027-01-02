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
  "nbs-faac",
  "oagf-faac",
  "lga-portal",
  "inec-nass-officials",
  "institutions",
  "state-budget",
  "state-contracts",
  "lga-budget",
  "ward-projects",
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

export type GovernmentTierValue = "FEDERAL" | "STATE" | "LOCAL";
export type VerificationStatusValue =
  | "OFFICIALLY_PUBLISHED"
  | "INDEPENDENTLY_VERIFIED"
  | "COMMUNITY_REPORTED";
export type OfficeLevelValue = "EXECUTIVE" | "LEGISLATURE";
export type ConstituencyKindValue = "SENATORIAL_DISTRICT" | "FEDERAL" | "STATE";

export type NormalisedEntityType =
  | "CONTRACT"
  | "BUDGET_LINE"
  | "ALLOCATION"
  | "LGA_PROFILE"
  | "INSTITUTION"
  | "OFFICIAL"
  | "PROJECT"
  | "GENERIC";

/**
 * Geography identifiers as published. Any of code, slug or name may be
 * present; the publisher resolves code first, then slug, then slugified
 * name, and never matches an LGA by name alone without its state
 * (blueprint 07 section 1.4).
 */
export interface GeographyRef {
  stateName: string | null;
  stateCode: string | null;
  stateSlug: string | null;
  lgaName: string | null;
  lgaCode: string | null;
  lgaSlug: string | null;
  /** Ward level references (state expansion). Optional so pre-existing records stay valid. */
  wardName?: string | null;
  wardCode?: string | null;
  wardSlug?: string | null;
}

/**
 * FAAC allocation: an intergovernmental transfer for one tier and months
 * period. It is never a project budget, a budget line amount or money
 * personally allocated to an official. Natural key is tier, recipient geo
 * segment, institution segment and the first day of the period month.
 */
export interface NormalisedAllocationRecord extends GeographyRef {
  entityType: "ALLOCATION";
  naturalKey: string;
  tier: GovernmentTierValue;
  institutionName: string | null;
  institutionCode: string | null;
  amount: string;
  currency: string;
  periodStart: string;
  periodEnd: string;
}

/**
 * LGA profile enrichment from the Local Governance Accountability Portal.
 * Geography rows themselves are canonical (seeded from Open Admin Data);
 * this record updates the LGA name and coordinates when it matches a
 * seeded row and may name the council that sits in the LGA.
 */
export interface NormalisedLgaProfileRecord extends GeographyRef {
  entityType: "LGA_PROFILE";
  naturalKey: string;
  latitude: number | null;
  longitude: number | null;
  headquarters: string | null;
  councilName: string | null;
  councilCode: string | null;
  councilAcronym: string | null;
  lastVerifiedAt: string | null;
  verificationStatus: VerificationStatusValue;
}

/**
 * Institution (ministry, department, agency, council or legislature).
 * Natural key: tier, geo segment and slugified code or name, so a rename
 * with a stable code keeps one row and the former name is kept as an
 * alias. Every profile carries a source reference (provenance) and a
 * last verified date; rows without either fail validation.
 */
export interface NormalisedInstitutionRecord extends GeographyRef {
  entityType: "INSTITUTION";
  naturalKey: string;
  name: string;
  code: string | null;
  acronym: string | null;
  typeCode: string | null;
  typeName: string | null;
  tier: GovernmentTierValue;
  parentName: string | null;
  parentCode: string | null;
  parentSlug: string | null;
  formerNames: string[];
  status: string;
  lastVerifiedAt: string | null;
  sourceReference: string | null;
  verificationStatus: VerificationStatusValue;
}

/**
 * Elected official plus the office tenure that makes the profile public.
 * One import row publishes the official, its institution and office, an
 * effective-dated tenure (end date is the inclusive last day in post,
 * null means currently serving) and, where published, the party
 * affiliation. Natural key is the source official identifier where
 * published (INEC or NASS id), otherwise the slugified full name.
 */
export interface NormalisedOfficialRecord extends GeographyRef {
  entityType: "OFFICIAL";
  naturalKey: string;
  fullName: string;
  sourceOfficialId: string | null;
  sourceSystem: string | null;
  /** Derived display kind: SENATOR, HOUSE_MEMBER, GOVERNOR, STATE_ASSEMBLY_MEMBER, DEPUTY_GOVERNOR, LGA_OFFICIAL, EXECUTIVE, LEGISLATURE or OTHER. */
  officeKind: string;
  officeTitle: string;
  officeTier: GovernmentTierValue;
  officeLevel: OfficeLevelValue;
  institutionName: string;
  institutionCode: string | null;
  constituencyName: string | null;
  constituencyKind: ConstituencyKindValue | null;
  partyName: string | null;
  partyAbbreviation: string | null;
  tenureStart: string;
  tenureEnd: string | null;
  affiliationStart: string | null;
  affiliationEnd: string | null;
  lastVerifiedAt: string | null;
  sourceReference: string | null;
  verificationStatus: VerificationStatusValue;
}

export interface NormalisedContractRecord {
  entityType: "CONTRACT";
  /**
   * Tier and geography for state and LGA contracts (Stage 12). Federal
   * records omit these and publish as FEDERAL with no geo links, exactly as
   * before. When present, the publisher resolves them against the seeded
   * geography and fails loudly on a mismatch.
   */
  tier?: GovernmentTierValue;
  stateName?: string | null;
  stateCode?: string | null;
  stateSlug?: string | null;
  lgaName?: string | null;
  lgaCode?: string | null;
  lgaSlug?: string | null;
  wardName?: string | null;
  wardCode?: string | null;
  wardSlug?: string | null;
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
  /**
   * Tier and geography for state and LGA budget lines (Stage 12). Federal
   * lines omit them and publish as FEDERAL exactly as before. The
   * publisher resolves whatever is present and rejects a present but
   * unresolvable reference instead of guessing.
   */
  tier?: GovernmentTierValue;
  stateName?: string | null;
  stateCode?: string | null;
  stateSlug?: string | null;
  lgaName?: string | null;
  lgaCode?: string | null;
  lgaSlug?: string | null;
  wardName?: string | null;
  wardCode?: string | null;
  wardSlug?: string | null;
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

/**
 * Project with publication geography (Stage 12 ward level coverage).
 * Status uses the nine locked project statuses; the connector maps the
 * published words onto them and anything unmapped becomes UNVERIFIED with
 * the raw words kept in transformations, never a guessed status. Funding
 * and implementing institutions are separate roles and may differ.
 * Natural key: the source project identifier where published, otherwise
 * the slugified title with its state segment.
 */
export interface NormalisedProjectRecord extends GeographyRef {
  entityType: "PROJECT";
  naturalKey: string;
  title: string;
  description: string | null;
  category: string | null;
  status: string;
  tier: GovernmentTierValue;
  fundingInstitutionName: string;
  fundingInstitutionCode: string | null;
  implementingInstitutionName: string | null;
  implementingInstitutionCode: string | null;
  constituencyName: string | null;
  budgetYear: number | null;
  startDate: string | null;
  expectedCompletionDate: string | null;
  actualCompletionDate: string | null;
  verificationStatus: VerificationStatusValue;
}

export interface NormalisedGenericRecord {
  entityType: "GENERIC";
  naturalKey: string;
  fields: Record<string, string | number | boolean | null>;
}

export type NormalisedRecord =
  | NormalisedContractRecord
  | NormalisedBudgetLineRecord
  | NormalisedAllocationRecord
  | NormalisedLgaProfileRecord
  | NormalisedInstitutionRecord
  | NormalisedOfficialRecord
  | NormalisedProjectRecord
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
  /**
   * Slug of the DataSource this job belongs to (Stage 12). Config driven
   * state connectors look their StateSourceConfig up by this slug, so
   * onboarding a state is a config entry plus a seeded DataSource, not a
   * code change. Null for direct connector use in tests and seeds.
   */
  dataSourceSlug?: string | null;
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
  /**
   * When true the API only fetches, normalises and validates: it stores
   * nothing and enqueues no job (Section 8.1 dry-run flag). See
   * POST /admin/imports/dry-run in the admin module.
   */
  dryRun: z.boolean().optional(),
});
export type CreateImportBody = z.infer<typeof createImportSchema>;

export const reviewDecisionSchema = z.object({
  reason: z.string().min(1).max(1000).optional(),
});
export type ReviewDecisionBody = z.infer<typeof reviewDecisionSchema>;
