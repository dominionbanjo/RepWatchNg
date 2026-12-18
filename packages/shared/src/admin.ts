import { z } from "zod";
import { CONNECTOR_SOURCE_TYPES, INGESTION_CONNECTOR_KEYS } from "./ingestion";
import { PROJECT_STATUSES } from "./people";

/**
 * Shared contracts for Stage 10 admin data entry, the moderator dashboard
 * and the audit trail (blueprint Sections 6.3, 6.4, 8.1 to 8.4 and 8.6,
 * docs/blueprint/09-forms-moderation.md).
 *
 * The same schemas validate in the browser (React Hook Form) and on the
 * server, so a failed validation explains every field and the entered
 * values stay in the form. Money never merges stages: a project budget
 * amount (budget stage) and a contract amount (award stage) are separate
 * fields and may not be entered as one figure twice. Slugs are generated
 * on the server when omitted and never change after first publish.
 */

export const ADMIN_TIERS = ["FEDERAL", "STATE", "LOCAL"] as const;
export type AdminTier = (typeof ADMIN_TIERS)[number];

export const VERIFICATION_STATUSES = [
  "OFFICIALLY_PUBLISHED",
  "INDEPENDENTLY_VERIFIED",
  "COMMUNITY_REPORTED",
] as const;
export type AdminVerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const COLLECTION_FREQUENCIES = [
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "QUARTERLY",
  "ANNUALLY",
  "ON_DEMAND",
  "MANUAL",
] as const;
export type CollectionFrequency = (typeof COLLECTION_FREQUENCIES)[number];

export const DATA_CATEGORIES = [
  "BUDGETS",
  "CONTRACTS",
  "ALLOCATIONS",
  "OFFICIALS",
  "PROJECTS",
  "GEOGRAPHY",
  "OTHER",
] as const;
export type DataCategory = (typeof DATA_CATEGORIES)[number];

const slugSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "slug must use lower case letters, numbers and single hyphens")
  .min(2)
  .max(140)
  .optional();

const dateOnly = (label: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `${label} must be a YYYY-MM-DD date`)
    .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`)), `${label} is not a real date`);

export const moneyString = (label: string) =>
  z
    .union([z.string().trim(), z.number()])
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value === null || value === "") return undefined;
      const text = String(value).replace(/,/g, "").replace(/^NGN\s*/i, "").trim();
      if (!/^\d+(?:\.\d{1,2})?$/.test(text)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${label} must be a non-negative amount with at most two decimals` });
        return z.NEVER;
      }
      const [whole, fraction = ""] = text.split(".");
      return `${whole}.${fraction.padEnd(2, "0")}`;
    });

const reasonSchema = z
  .string()
  .trim()
  .min(10, "a reason of at least 10 characters is required: every admin change lands in the audit log with its reason")
  .max(2000);

// ---------------------------------------------------------------------------
// Institutions (Section 8.1 / 8.2 family). Conditional validation: a STATE
// institution names its state, a LOCAL institution names state and LGA,
// and a FEDERAL institution carries neither.
// ---------------------------------------------------------------------------

export const createInstitutionSchema = z
  .object({
    name: z.string().trim().min(2, "institution name is required").max(300),
    slug: slugSchema,
    acronym: z.string().trim().max(40).optional(),
    code: z.string().trim().max(80).optional(),
    typeId: z.string().trim().min(1, "institution type is required").max(80),
    tier: z.enum(ADMIN_TIERS, { required_error: "government tier is required" }),
    parentId: z.string().trim().max(80).optional(),
    stateId: z.string().trim().max(80).optional(),
    lgaId: z.string().trim().max(80).optional(),
    primarySourceRecordId: z.string().trim().max(120).optional(),
    verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.tier === "STATE" && !value.stateId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stateId"], message: "a STATE institution must name its state" });
    }
    if (value.tier === "LOCAL" && !value.stateId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stateId"], message: "a LOCAL institution must name its state" });
    }
    if (value.tier === "LOCAL" && !value.lgaId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lgaId"], message: "a LOCAL institution must name its LGA" });
    }
    if (value.tier === "FEDERAL" && (value.stateId || value.lgaId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stateId"], message: "a FEDERAL institution must not name a state or LGA" });
    }
  });
export type CreateInstitutionBody = z.infer<typeof createInstitutionSchema>;

// ---------------------------------------------------------------------------
// Officials and tenures (Section 8.4). The form edits tenures, not one
// current-office field: each tenure is its own effective-dated row, so a
// second tenure never edits the first. Representation detail (senatorial
// district, constituencies, LGA, ward) lives on the Office the tenure
// points at, which keeps those distinct inputs distinct.
// ---------------------------------------------------------------------------

export const tenureInputSchema = z
  .object({
    officeId: z.string().trim().min(1, "office is required for each tenure").max(80),
    startDate: dateOnly("tenure start date"),
    // Inclusive last day in post. Null or omitted means currently serving.
    endDate: z.union([dateOnly("tenure end date"), z.null()]).optional(),
    partyId: z.string().trim().max(80).optional(),
    electionYear: z.number().int().min(1900).max(2100).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.endDate && value.endDate < value.startDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["endDate"],
        message: "tenure end date must be on or after the start date (the end date is the inclusive last day in post)",
      });
    }
  });
export type TenureInput = z.infer<typeof tenureInputSchema>;

export const createOfficialSchema = z
  .object({
    fullName: z.string().trim().min(2, "full name is required").max(200),
    slug: slugSchema,
    biography: z.string().trim().max(5000).optional(),
    officialWebsiteUrl: z.string().trim().url("official website must be a valid URL").max(500).optional(),
    photographUrl: z.string().trim().url("photograph URL must be a valid URL").max(1000).optional(),
    // Storage key returned by POST /admin/evidence for an uploaded,
    // scanned photograph file. Either photo route needs a source record.
    photographStorageKey: z.string().trim().max(500).optional(),
    photographSourceRecordId: z.string().trim().max(120).optional(),
    primarySourceRecordId: z.string().trim().max(120).optional(),
    verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
    tenures: z.array(tenureInputSchema).min(1, "at least one tenure is required: officials are entered through their office tenures").max(20),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if ((value.photographUrl || value.photographStorageKey) && !value.photographSourceRecordId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["photographSourceRecordId"],
        message: "a photograph needs a source record reference until photograph rights are decided (decision D-07)",
      });
    }
    // Tenures for one person may not overlap each other.
    const sorted = [...value.tenures].sort((a, b) => a.startDate.localeCompare(b.startDate));
    for (let i = 1; i < sorted.length; i += 1) {
      const previous = sorted[i - 1];
      if (previous.endDate === null || previous.endDate === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tenures", i, "startDate"],
          message: "an earlier tenure has no end date, so this tenure overlaps it: close the earlier tenure first (its row stays unchanged)",
        });
      } else if (sorted[i].startDate <= previous.endDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tenures", i, "startDate"],
          message: "this tenure starts on or before the previous tenure ends: tenures for one person must not overlap",
        });
      }
    }
  });
export type CreateOfficialBody = z.infer<typeof createOfficialSchema>;

/** Append one tenure to an existing official. The earlier rows are untouched. */
export const addTenureSchema = z
  .object({
    tenure: tenureInputSchema,
    reason: reasonSchema,
  })
  .strict();
export type AddTenureBody = z.infer<typeof addTenureSchema>;

// ---------------------------------------------------------------------------
// Contracts: manual creation and editing (Section 8.1). The award amount
// is the award stage figure only, never a tender estimate or a payment.
// ---------------------------------------------------------------------------

function geoPairRefine(value: { stateId?: string; lgaId?: string; wardId?: string }, ctx: z.RefinementCtx) {
  if (value.lgaId && !value.stateId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["stateId"], message: "an LGA needs its parent state" });
  }
  if (value.wardId && !value.lgaId) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lgaId"], message: "a ward needs its parent LGA" });
  }
}

const contractGeo = {
  stateId: z.string().trim().max(80).optional(),
  lgaId: z.string().trim().max(80).optional(),
  wardId: z.string().trim().max(80).optional(),
};

export const createContractSchema = z
  .object({
    title: z.string().trim().min(3, "contract title is required").max(1000),
    slug: slugSchema,
    ocid: z.string().trim().max(300).optional(),
    sourceIdentifier: z.string().trim().max(300).optional(),
    procuringEntityId: z.string().trim().min(1, "procuring entity is required").max(80),
    contractorId: z.string().trim().max(80).optional(),
    contractorName: z.string().trim().max(300).optional(),
    contractorRegistrationIdentifier: z.string().trim().max(120).optional(),
    tenderId: z.string().trim().max(80).optional(),
    tenderUrl: z.string().trim().url("tender link must be a valid URL").max(1000).optional(),
    budgetLineId: z.string().trim().max(80).optional(),
    projectId: z.string().trim().max(80).optional(),
    // Award stage figure, stored separately from any tender estimate.
    awardValue: moneyString("award amount"),
    currency: z.string().trim().length(3).transform((value) => value.toUpperCase()).optional(),
    awardDate: z.union([dateOnly("award date"), z.null()]).optional(),
    method: z.string().trim().max(200).optional(),
    category: z.string().trim().max(200).optional(),
    status: z.string().trim().max(80).optional(),
    ...contractGeo,
    primarySourceRecordId: z.string().trim().max(120).optional(),
    verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    geoPairRefine(value, ctx);
    if (!value.contractorId && !value.contractorName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["contractorName"],
        message: "name the contractor, or pick the existing contractor record",
      });
    }
  });
export type CreateContractBody = z.infer<typeof createContractSchema>;

export const updateContractSchema = z
  .object({
    title: z.string().trim().min(3).max(1000).optional(),
    awardValue: moneyString("award amount"),
    currency: z.string().trim().length(3).transform((value) => value.toUpperCase()).optional(),
    awardDate: z.union([dateOnly("award date"), z.null()]).optional(),
    method: z.string().trim().max(200).optional(),
    category: z.string().trim().max(200).optional(),
    status: z.string().trim().max(80).optional(),
    contractorId: z.string().trim().max(80).optional(),
    procuringEntityId: z.string().trim().max(80).optional(),
    budgetLineId: z.string().trim().max(80).optional(),
    projectId: z.string().trim().max(80).optional(),
    tenderUrl: z.string().trim().url("tender link must be a valid URL").max(1000).optional(),
    ...contractGeo,
    verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine(geoPairRefine);
export type UpdateContractBody = z.infer<typeof updateContractSchema>;

// ---------------------------------------------------------------------------
// Projects (Section 8.3): repeatable locations, many rows with one primary.
// Budget amount and contract amount are two labelled inputs bound to two
// different money stages. Entering the same figure for both is rejected
// with an explanation instead of quietly merging the stages.
// ---------------------------------------------------------------------------

export const projectLocationInputSchema = z
  .object({
    stateId: z.string().trim().min(1, "each project location needs a state").max(80),
    lgaId: z.string().trim().max(80).optional(),
    wardId: z.string().trim().max(80).optional(),
    constituencyId: z.string().trim().max(80).optional(),
    locationLabel: z.string().trim().min(2, "a location label is required").max(300),
    isPrimary: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.wardId && !value.lgaId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lgaId"], message: "a ward needs its parent LGA" });
    }
  });
export type ProjectLocationInput = z.infer<typeof projectLocationInputSchema>;

export const createProjectSchema = z
  .object({
    title: z.string().trim().min(3, "project title is required").max(500),
    slug: slugSchema,
    description: z.string().trim().max(5000).optional(),
    category: z.string().trim().max(200).optional(),
    tier: z.enum(ADMIN_TIERS, { required_error: "government tier is required" }),
    status: z.enum(PROJECT_STATUSES).optional(),
    fundingInstitutionId: z.string().trim().min(1, "funding institution is required").max(80),
    implementingInstitutionId: z.string().trim().min(1, "implementing institution is required").max(80),
    sponsoringOfficialId: z.string().trim().max(80).optional(),
    sponsoringEvidenceSourceRecordId: z.string().trim().max(120).optional(),
    budgetLineId: z.string().trim().max(80).optional(),
    budgetYear: z.number().int().min(1900).max(2100).optional(),
    budgetAmount: moneyString("budget amount (budget stage)"),
    contractAmount: moneyString("contract amount (award stage)"),
    contractId: z.string().trim().max(80).optional(),
    startDate: z.union([dateOnly("start date"), z.null()]).optional(),
    expectedCompletionDate: z.union([dateOnly("expected completion date"), z.null()]).optional(),
    actualCompletionDate: z.union([dateOnly("actual completion date"), z.null()]).optional(),
    primarySourceRecordId: z.string().trim().max(120).optional(),
    verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
    locations: z.array(projectLocationInputSchema).min(1, "at least one project location is required: a project is never located by state alone").max(20),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.sponsoringOfficialId && !value.sponsoringEvidenceSourceRecordId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["sponsoringEvidenceSourceRecordId"],
        message: "a sponsoring official needs an evidence source record before the project can be saved",
      });
    }
    if (
      value.budgetAmount !== undefined &&
      value.contractAmount !== undefined &&
      value.budgetAmount === value.contractAmount
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["contractAmount"],
        message:
          "budget amount and contract amount are different money stages (budget stage and award stage). The same figure was entered for both: check which stage each figure belongs to and enter them separately.",
      });
    }
    const primaryCount = value.locations.filter((location) => location.isPrimary).length;
    if (primaryCount > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["locations"],
        message: "only one project location can be marked primary",
      });
    }
    if (value.startDate && value.expectedCompletionDate && value.expectedCompletionDate < value.startDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["expectedCompletionDate"], message: "expected completion must be on or after the start date" });
    }
    if (value.startDate && value.actualCompletionDate && value.actualCompletionDate < value.startDate) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["actualCompletionDate"], message: "actual completion must be on or after the start date" });
    }
  });
export type CreateProjectBody = z.infer<typeof createProjectSchema>;

// ---------------------------------------------------------------------------
// Data sources and connector configuration (Section 8.2). Credential
// fields are write-only: the form sends the NAME of the environment
// variable or encrypted config entry that holds the secret. The secret
// value itself is never sent by this form, never stored here and never
// rendered back.
// ---------------------------------------------------------------------------

export const createDataSourceSchema = z
  .object({
    sourceName: z.string().trim().min(2, "source name is required").max(300),
    slug: slugSchema,
    sourceType: z.enum(CONNECTOR_SOURCE_TYPES, { required_error: "source type is required" }),
    sourceUrl: z.string().trim().url("source URL must be a valid URL").max(2000),
    governmentTier: z.enum(ADMIN_TIERS, { required_error: "government tier is required" }),
    dataCategory: z.enum(DATA_CATEGORIES, { required_error: "data category is required" }),
    collectionFrequency: z.enum(COLLECTION_FREQUENCIES, { required_error: "collection frequency is required" }),
    connectorKey: z.enum(INGESTION_CONNECTOR_KEYS).optional(),
    publisherInstitutionId: z.string().trim().max(80).optional(),
    publisherName: z.string().trim().max(300).optional(),
    licenceName: z.string().trim().max(200).optional(),
    licenceUrl: z.string().trim().url("licence URL must be a valid URL").max(1000).optional(),
    licenceNote: z.string().trim().max(2000).optional(),
    notes: z.string().trim().max(5000).optional(),
    credentialEnvRef: z
      .string()
      .trim()
      .regex(/^[A-Z][A-Z0-9_]{2,79}$/, "credential reference must be an environment variable name in UPPER_SNAKE_CASE, never the secret itself")
      .optional(),
    isActive: z.boolean().optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    const wantsActive = value.isActive ?? true;
    if (wantsActive && !value.licenceNote && !value.licenceName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["licenceNote"],
        message: "a licence note (or licence name) is required before a source can be active",
      });
    }
    if (value.sourceType === "api" && !value.connectorKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["connectorKey"],
        message: "an API source needs a registered connector key",
      });
    }
  });
export type CreateDataSourceBody = z.infer<typeof createDataSourceSchema>;

export const updateDataSourceSchema = z
  .object({
    sourceName: z.string().trim().min(2).max(300).optional(),
    sourceType: z.enum(CONNECTOR_SOURCE_TYPES).optional(),
    sourceUrl: z.string().trim().url("source URL must be a valid URL").max(2000).optional(),
    governmentTier: z.enum(ADMIN_TIERS).optional(),
    dataCategory: z.enum(DATA_CATEGORIES).optional(),
    collectionFrequency: z.enum(COLLECTION_FREQUENCIES).optional(),
    connectorKey: z.enum(INGESTION_CONNECTOR_KEYS).optional(),
    publisherInstitutionId: z.string().trim().max(80).optional(),
    publisherName: z.string().trim().max(300).optional(),
    licenceName: z.string().trim().max(200).optional(),
    licenceUrl: z.string().trim().url("licence URL must be a valid URL").max(1000).optional(),
    licenceNote: z.string().trim().max(2000).optional(),
    notes: z.string().trim().max(5000).optional(),
    // null clears the stored reference. Only the reference is ever stored.
    credentialEnvRef: z
      .union([
        z.string().trim().regex(/^[A-Z][A-Z0-9_]{2,79}$/, "credential reference must be an UPPER_SNAKE_CASE environment variable name"),
        z.null(),
      ])
      .optional(),
    isActive: z.boolean().optional(),
    reason: reasonSchema,
  })
  .strict();
export type UpdateDataSourceBody = z.infer<typeof updateDataSourceSchema>;

// ---------------------------------------------------------------------------
// Categories, verification requests and published analytical reports.
// ---------------------------------------------------------------------------

export const CATEGORY_FAMILIES = [
  "PROJECT_CATEGORY",
  "BUDGET_CATEGORY",
  "INSTITUTION_TYPE",
  "CONTRACT_CATEGORY",
  "DATA_CATEGORY",
] as const;
export type CategoryFamily = (typeof CATEGORY_FAMILIES)[number];

export const createCategorySchema = z
  .object({
    name: z.string().trim().min(2, "category name is required").max(200),
    slug: slugSchema,
    family: z.enum(CATEGORY_FAMILIES, { required_error: "category family is required" }),
    reason: reasonSchema,
  })
  .strict();
export type CreateCategoryBody = z.infer<typeof createCategorySchema>;

export const VERIFICATION_SUBJECT_TYPES = [
  "CONTRACT",
  "PROJECT",
  "BUDGET_LINE",
  "OFFICIAL",
  "INSTITUTION",
  "PUBLIC_REPORT",
] as const;
export type VerificationSubjectType = (typeof VERIFICATION_SUBJECT_TYPES)[number];

export const createVerificationRequestSchema = z
  .object({
    subjectType: z.enum(VERIFICATION_SUBJECT_TYPES, { required_error: "subject type is required" }),
    subjectId: z.string().trim().min(1, "subject record is required").max(120),
    subjectLabel: z.string().trim().max(300).optional(),
    assigneeId: z.string().trim().max(80).optional(),
    reason: reasonSchema,
    dueAt: z.string().trim().datetime("due date must be a date and time").optional(),
  })
  .strict();
export type CreateVerificationRequestBody = z.infer<typeof createVerificationRequestSchema>;

export const closeVerificationRequestSchema = z
  .object({
    note: z.string().trim().max(2000).optional(),
    reason: reasonSchema,
  })
  .strict();
export type CloseVerificationRequestBody = z.infer<typeof closeVerificationRequestSchema>;

export const REPORT_PUBLISH_STATUSES = ["DRAFT", "PUBLISHED"] as const;
export type ReportPublishStatus = (typeof REPORT_PUBLISH_STATUSES)[number];

export const createPublishedReportSchema = z
  .object({
    title: z.string().trim().min(3, "report title is required").max(300),
    slug: slugSchema,
    summary: z.string().trim().min(20, "summary must be at least 20 characters").max(2000),
    body: z.string().trim().min(50, "body must be at least 50 characters").max(100000),
    methodologyNote: z.string().trim().max(5000).optional(),
    coverageStatement: z.string().trim().max(5000).optional(),
    relatedRecordRefs: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
    status: z.enum(REPORT_PUBLISH_STATUSES).optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.status === "PUBLISHED" && !value.methodologyNote) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["methodologyNote"],
        message: "a methodology note is required before a report can publish",
      });
    }
    if (value.status === "PUBLISHED" && !value.coverageStatement) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["coverageStatement"],
        message: "a coverage statement is required before a report can publish",
      });
    }
  });
export type CreatePublishedReportBody = z.infer<typeof createPublishedReportSchema>;

export const publishReportSchema = z.object({ reason: reasonSchema }).strict();
export type PublishReportBody = z.infer<typeof publishReportSchema>;

// ---------------------------------------------------------------------------
// Moderator dashboard queue tabs (Section 6.3) and decision notes.
// ---------------------------------------------------------------------------

export const QUEUE_TABS = [
  "PROJECT_REPORTS",
  "CONTRACT_CORRECTIONS",
  "BUDGET_CORRECTIONS",
  "OFFICIAL_CORRECTIONS",
  "EVIDENCE_UPLOADS",
  "IMPORT_REVIEWS",
  "FLAGGED_CONTENT",
] as const;
export type QueueTab = (typeof QUEUE_TABS)[number];

export const QUEUE_TAB_LABELS: Record<QueueTab, string> = {
  PROJECT_REPORTS: "Project reports",
  CONTRACT_CORRECTIONS: "Contract corrections",
  BUDGET_CORRECTIONS: "Budget corrections",
  OFFICIAL_CORRECTIONS: "Official corrections",
  EVIDENCE_UPLOADS: "Evidence uploads",
  IMPORT_REVIEWS: "Import reviews",
  FLAGGED_CONTENT: "Flagged content",
};
