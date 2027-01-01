import { z } from "zod";

/**
 * Shared contracts for Stage 9 (guest citizen project reporting with
 * evidence uploads, and public correction requests for wrong records).
 *
 * Blueprint sources: Section 5.2 (citizen reporting), Section 8.5
 * (correction requests), Section 6.3 and 6.4 (moderation and audit),
 * docs/blueprint/09-forms-moderation.md sections 1, 2.1, 2.2 and 5.
 *
 * Locked rules carried here:
 * - A guest submission is stored as pending and publishes nothing until a
 *   moderator approves it. The original submission is never edited.
 * - Upload rules follow blueprint 09 section 1 (decision D-10 defaults):
 *   images (jpg, png, webp) up to 10 MB each, video up to 50 MB, documents
 *   (pdf) up to 25 MB, maximum 10 files per submission.
 * - Contact email is optional, stored privately and never published.
 * - A correction names a correctable field for its record type. The
 *   existing value is filled by the server from the published record, so a
 *   submitter cannot rewrite history by claiming a different old value.
 * - Consent is required on both public forms before anything is stored.
 */

export const OBSERVATION_KINDS = [
  "CONSTRUCTION_ONGOING",
  "APPEARS_COMPLETED",
  "WORK_STOPPED",
  "NO_EVIDENCE_AT_LOCATION",
  "OTHER",
] as const;
export type ObservationKind = (typeof OBSERVATION_KINDS)[number];

export const OBSERVATION_KIND_LABELS: Record<ObservationKind, string> = {
  CONSTRUCTION_ONGOING: "Construction ongoing",
  APPEARS_COMPLETED: "Project appears completed",
  WORK_STOPPED: "Work appears to have stopped",
  NO_EVIDENCE_AT_LOCATION: "No evidence at the stated location",
  OTHER: "Other observation",
};

export const SUBMISSION_STATUSES = [
  "PENDING_REVIEW",
  "IN_REVIEW",
  "APPROVED_AND_PUBLISHED",
  "REJECTED",
  "MORE_INFO_REQUESTED",
  "MARKED_DUPLICATE",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  PENDING_REVIEW: "Pending review",
  IN_REVIEW: "In review",
  APPROVED_AND_PUBLISHED: "Approved and published",
  REJECTED: "Rejected",
  MORE_INFO_REQUESTED: "More information requested",
  MARKED_DUPLICATE: "Marked as duplicate",
};

export const SUBMISSION_STATUS_MEANINGS: Record<SubmissionStatus, string> = {
  PENDING_REVIEW: "Your submission is saved and waiting for a moderator. Nothing from it is public yet.",
  IN_REVIEW: "A moderator is looking at this submission. Nothing from it is public yet.",
  APPROVED_AND_PUBLISHED: "A moderator approved this submission. Approved citizen observations appear on the project page as community reported, and approved corrections change the record with the original value kept in history.",
  REJECTED: "A moderator rejected this submission. The reason they recorded is shown on the status page, and the original record is unchanged.",
  MORE_INFO_REQUESTED: "A moderator needs more evidence. Add files against this same reference and the submission goes back into the queue.",
  MARKED_DUPLICATE: "A moderator marked this as a duplicate of an earlier submission. The original submission is kept on file and linked to the surviving one.",
};

export const MODERATION_ACTIONS = [
  "APPROVE",
  "REJECT",
  "REQUEST_MORE_INFO",
  "MARK_DUPLICATE",
  "ESCALATE",
  "ASSIGN",
] as const;
export type ModerationAction = (typeof MODERATION_ACTIONS)[number];

/** History-only action written when a submitter adds evidence. */
export const SUBMIT_MORE_EVIDENCE_ACTION = "SUBMIT_MORE_EVIDENCE" as const;

export const RECORD_TYPES = ["CONTRACT", "PROJECT", "BUDGET_LINE", "OFFICIAL"] as const;
export type CorrectionRecordType = (typeof RECORD_TYPES)[number];

export const RECORD_TYPE_LABELS: Record<CorrectionRecordType, string> = {
  CONTRACT: "Contract",
  PROJECT: "Project",
  BUDGET_LINE: "Budget line",
  OFFICIAL: "Official",
};

export type CorrectableFieldKind = "money" | "text" | "date" | "integer" | "projectStatus";

export interface CorrectableField {
  fieldName: string;
  label: string;
  kind: CorrectableFieldKind;
  /** Stage label shown next to money fields so stages are never merged. */
  hint?: string;
}

/**
 * The fields a member of the public may ask to correct, per record type.
 * Slugs are absent on purpose: published URLs never change. Money fields
 * name the exact stage column (award value is the award stage figure).
 */
export const CORRECTABLE_FIELDS: Record<CorrectionRecordType, CorrectableField[]> = {
  CONTRACT: [
    { fieldName: "awardValue", label: "Award amount (contract award value)", kind: "money", hint: "Award stage figure in naira, separate from tender estimates and payments." },
    { fieldName: "title", label: "Contract title", kind: "text" },
    { fieldName: "status", label: "Contract status", kind: "text" },
    { fieldName: "awardDate", label: "Award date", kind: "date" },
    { fieldName: "method", label: "Procurement method", kind: "text" },
    { fieldName: "category", label: "Category", kind: "text" },
  ],
  PROJECT: [
    { fieldName: "title", label: "Project title", kind: "text" },
    { fieldName: "description", label: "Project description", kind: "text" },
    { fieldName: "category", label: "Category", kind: "text" },
    { fieldName: "status", label: "Project status", kind: "projectStatus" },
    { fieldName: "budgetYear", label: "Budget year", kind: "integer" },
  ],
  BUDGET_LINE: [
    { fieldName: "description", label: "Budget line description", kind: "text" },
    { fieldName: "approvedAmount", label: "Approved amount", kind: "money", hint: "Approved stage figure for this budget line." },
    { fieldName: "proposedAmount", label: "Proposed amount", kind: "money", hint: "Proposed stage figure for this budget line." },
    { fieldName: "revisedAmount", label: "Revised amount", kind: "money", hint: "Revised stage figure for this budget line." },
  ],
  OFFICIAL: [{ fieldName: "fullName", label: "Full name", kind: "text" }],
};

export function correctableField(
  recordType: CorrectionRecordType,
  fieldName: string,
): CorrectableField | undefined {
  return CORRECTABLE_FIELDS[recordType].find((field) => field.fieldName === fieldName);
}

export const UPLOAD_LIMITS = {
  maxFilesPerSubmission: 10,
  imageMaxBytes: 10 * 1024 * 1024,
  videoMaxBytes: 50 * 1024 * 1024,
  documentMaxBytes: 25 * 1024 * 1024,
} as const;

export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const VIDEO_MIME_TYPES = ["video/mp4", "video/webm", "video/quicktime"] as const;
export const DOCUMENT_MIME_TYPES = ["application/pdf"] as const;

export type EvidenceUploadKind = "PHOTO" | "VIDEO" | "DOCUMENT";

export interface EvidenceFileMeta {
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export interface EvidenceFileVerdict {
  ok: boolean;
  kind?: EvidenceUploadKind;
  reason?: string;
}

/**
 * Type and size check for one evidence file (blueprint 09 section 1).
 * The declared mime type is checked here; the API additionally sniffs the
 * file magic bytes before the file may publish (scan seam in the API).
 */
export function validateEvidenceFile(file: EvidenceFileMeta): EvidenceFileVerdict {
  const mime = file.mimeType.toLowerCase();
  if ((IMAGE_MIME_TYPES as readonly string[]).includes(mime)) {
    if (file.sizeBytes > UPLOAD_LIMITS.imageMaxBytes) {
      return { ok: false, reason: `Image "${file.name}" is larger than 10 MB.` };
    }
    if (file.sizeBytes <= 0) return { ok: false, reason: `Image "${file.name}" is empty.` };
    return { ok: true, kind: "PHOTO" };
  }
  if ((VIDEO_MIME_TYPES as readonly string[]).includes(mime)) {
    if (file.sizeBytes > UPLOAD_LIMITS.videoMaxBytes) {
      return { ok: false, reason: `Video "${file.name}" is larger than 50 MB.` };
    }
    if (file.sizeBytes <= 0) return { ok: false, reason: `Video "${file.name}" is empty.` };
    return { ok: true, kind: "VIDEO" };
  }
  if ((DOCUMENT_MIME_TYPES as readonly string[]).includes(mime)) {
    if (file.sizeBytes > UPLOAD_LIMITS.documentMaxBytes) {
      return { ok: false, reason: `Document "${file.name}" is larger than 25 MB.` };
    }
    if (file.sizeBytes <= 0) return { ok: false, reason: `Document "${file.name}" is empty.` };
    return { ok: true, kind: "DOCUMENT" };
  }
  return {
    ok: false,
    reason: `File "${file.name}" has an unsupported type (${file.mimeType || "unknown"}). Use a jpg, png or webp image, an mp4, webm or mov video, or a pdf document.`,
  };
}

export function validateEvidenceFileList(files: EvidenceFileMeta[]): EvidenceFileVerdict {
  if (files.length > UPLOAD_LIMITS.maxFilesPerSubmission) {
    return {
      ok: false,
      reason: `A submission may carry at most ${UPLOAD_LIMITS.maxFilesPerSubmission} files. ${files.length} were sent.`,
    };
  }
  for (const file of files) {
    const verdict = validateEvidenceFile(file);
    if (!verdict.ok) return verdict;
  }
  return { ok: true };
}

const optionalEmail = z
  .union([z.string().trim().email("contact email must be a valid email address"), z.literal(""), z.null(), z.undefined()])
  .transform((value) => (value ? value.toLowerCase() : undefined));

/**
 * Citizen project report body (blueprint 09 section 2.1). Files travel as
 * multipart uploads alongside this body and are checked separately.
 * `website` is a honeypot: real people never see or fill it, so a filled
 * value marks the submission as likely spam on the server.
 */
export const createPublicReportSchema = z
  .object({
    projectName: z.string().trim().min(1, "project name is required").max(200, "project name must be at most 200 characters"),
    projectSlug: z.string().trim().max(200).optional(),
    stateId: z.string().trim().min(1, "state is required"),
    lgaId: z.string().trim().min(1, "LGA is required"),
    observationKind: z.enum(OBSERVATION_KINDS, { required_error: "observation type is required" }),
    description: z
      .string()
      .trim()
      .min(20, "description must be at least 20 characters so a moderator can act on it")
      .max(5000, "description must be at most 5000 characters"),
    contactEmail: optionalEmail,
    // Multipart forms send "true" as a string; JSON clients send boolean true.
    consent: z
      .union([z.literal(true), z.literal("true")], { errorMap: () => ({ message: "consent is required before a report can be stored" }) })
      .transform(() => true as const),
    website: z.string().max(500).optional(),
  })
  .strict();
export type CreatePublicReportBody = z.infer<typeof createPublicReportSchema>;

/**
 * Correction request body (blueprint 09 section 2.2 and Section 8.5).
 * There is deliberately no existingValue field: the server fills it from
 * the published record when the submission is stored.
 */
export const createCorrectionSchema = z
  .object({
    recordType: z.enum(RECORD_TYPES, { required_error: "record type is required" }),
    recordReference: z.string().trim().min(1, "record reference is required").max(200),
    fieldName: z.string().trim().min(1, "field in error is required").max(80),
    suggestedCorrection: z
      .string()
      .trim()
      .min(1, "a suggested correction is required")
      .max(5000, "suggested correction must be at most 5000 characters"),
    explanation: z
      .string()
      .trim()
      .min(20, "explanation must be at least 20 characters so a moderator can check it")
      .max(5000, "explanation must be at most 5000 characters"),
    supportingSourceUrl: z
      .union([z.string().trim().url("supporting source must be a valid URL"), z.literal(""), z.null(), z.undefined()])
      .transform((value) => (value ? value : undefined))
      .optional(),
    contactEmail: optionalEmail,
    consent: z
      .union([z.literal(true), z.literal("true")], { errorMap: () => ({ message: "consent is required before a correction can be stored" }) })
      .transform(() => true as const),
    website: z.string().max(500).optional(),
  })
  .strict();
export type CreateCorrectionBody = z.infer<typeof createCorrectionSchema>;

export const moderationDecisionSchema = z
  .object({
    action: z.enum(MODERATION_ACTIONS),
    reason: z.string().trim().max(2000).optional(),
    duplicateOfReference: z.string().trim().max(60).optional(),
    assigneeId: z.string().trim().max(80).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.action === "REJECT" && (!value.reason || value.reason.length < 10)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reason"], message: "a rejection reason of at least 10 characters is required so the submitter can see why, and the reason stays on file" });
    }
    if (value.action === "REQUEST_MORE_INFO" && (!value.reason || value.reason.length < 10)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reason"], message: "say what evidence is needed, at least 10 characters, so the submitter knows what to add" });
    }
    if (value.action === "MARK_DUPLICATE" && !value.duplicateOfReference) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["duplicateOfReference"], message: "the reference of the surviving submission is required" });
    }
    if (value.action === "ASSIGN" && !value.assigneeId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["assigneeId"], message: "the moderator to assign is required" });
    }
  });
export type ModerationDecisionBody = z.infer<typeof moderationDecisionSchema>;

/** Reference shape: RW-REP-20261218-AB12CD for reports, RW-COR-... for corrections. */
export const REFERENCE_PATTERN = /^RW-(REP|COR)-\d{8}-[A-Z0-9]{6}$/;

export function makeSubmissionReference(
  kind: "REP" | "COR",
  now: Date,
  randomSix: string,
): string {
  const stamp = now.toISOString().slice(0, 10).replace(/-/g, "");
  const tail = randomSix.toUpperCase().replace(/[^A-Z0-9]/g, "").padEnd(6, "X").slice(0, 6);
  return `RW-${kind}-${stamp}-${tail}`;
}

export function normaliseForComparison(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

function tokenSet(text: string): Set<string> {
  return new Set(normaliseForComparison(text).split(" ").filter((token) => token.length > 2));
}

/** Jaccard similarity over word tokens, used for duplicate candidates. */
export function textSimilarity(a: string, b: string): number {
  const left = tokenSet(a);
  const right = tokenSet(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  const union = left.size + right.size - shared;
  return union === 0 ? 0 : shared / union;
}

export interface SpamSignalInput {
  honeypot?: string | null;
  description: string;
  explanation?: string | null;
}

export interface SpamVerdict {
  flagged: boolean;
  reasons: string[];
}

/**
 * Cheap, explainable spam signals (blueprint 09 section 2.1: spam checks
 * run on submission). A flag never deletes anything: the submission is
 * stored, marked, and a moderator decides.
 */
export function assessSpam(input: SpamSignalInput): SpamVerdict {
  const reasons: string[] = [];
  if (input.honeypot && input.honeypot.trim().length > 0) {
    reasons.push("honeypot field was filled");
  }
  const text = `${input.description} ${input.explanation ?? ""}`;
  const urlMatches = text.match(/https?:\/\/|www\./gi) ?? [];
  if (urlMatches.length > 3) {
    reasons.push(`${urlMatches.length} links in the text (more than 3)`);
  }
  const shouting = text.replace(/[^A-Za-z]/g, "");
  if (shouting.length >= 40) {
    const upper = text.replace(/[^A-Z]/g, "").length;
    if (upper / shouting.length > 0.8) reasons.push("text is almost all capital letters");
  }
  return { flagged: reasons.length > 0, reasons };
}

/** Submissions allowed per IP hash per hour before the API throttles (blueprint: rate limit by IP). */
export const SUBMISSION_RATE_LIMIT_PER_HOUR = 5;
