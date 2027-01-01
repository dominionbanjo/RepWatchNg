import { z } from "zod";

/**
 * Shared contracts for Stage 8 (officials directory and profiles, appointed
 * officials and representation, official activities, and the project
 * tracker). Money is never labelled a personal allocation: associated
 * project values stay with the project, its funding institution and its
 * implementing agency.
 */

export const PROJECT_STATUSES = [
  "PROPOSED",
  "BUDGETED",
  "PROCUREMENT",
  "AWARDED",
  "ONGOING",
  "DELAYED",
  "COMPLETED",
  "ABANDONED",
  "UNVERIFIED",
] as const;
export type ProjectStatusKey = (typeof PROJECT_STATUSES)[number];

export const PROJECT_STATUS_MEANINGS: Record<ProjectStatusKey, string> = {
  PROPOSED: "The project has been named in a proposal or plan. It is not shown as funded until a budget record publishes it.",
  BUDGETED: "A published budget line funds the project. The linked budget line is the evidence basis.",
  PROCUREMENT: "Procurement for the project is under way. A tender or procurement record is the evidence basis.",
  AWARDED: "A contract award for the project has been published. The award record is the evidence basis.",
  ONGOING: "Published records show work under way. Current progress evidence is the basis, not the age of the last update.",
  DELAYED: "A documented schedule (expected completion date) is published and the work is past it, or a published record states the delay.",
  COMPLETED: "Published completion evidence exists, such as a completion date or an inspection or published report.",
  ABANDONED: "Published evidence states that work stopped and will not resume. An old last-updated date alone never marks a project abandoned.",
  UNVERIFIED: "The published record is not enough to confirm the lifecycle stage. The missing evidence is listed on the project page.",
};

/**
 * Public location categories for an official (Section 19.3 and 19.4).
 * Hometown, constituency, place of work and official office address are
 * separate fields and are never merged. There is deliberately no private
 * category: residential addresses, home coordinates, private phone numbers
 * and real-time whereabouts cannot be entered through these schemas.
 */
export const PUBLIC_LOCATION_KINDS = [
  "HOMETOWN",
  "CONSTITUENCY",
  "REPRESENTED_AREA",
  "PLACE_OF_WORK",
  "OFFICIAL_OFFICE_ADDRESS",
  "CONSTITUENCY_OFFICE",
  "GOVERNMENT_OFFICE",
  "PUBLIC_VENUE",
] as const;
export type PublicLocationKind = (typeof PUBLIC_LOCATION_KINDS)[number];

/** Key names (normalised: lower case, non letters removed) that are private. */
export const PRIVATE_OFFICIAL_FIELD_KEYS = [
  "residentialaddress",
  "homeaddress",
  "home coordinates",
  "homecoordinates",
  "exacthomecoordinates",
  "privatephonenumber",
  "privatemobile",
  "personalphone",
  "realtimewhereabouts",
  "currentwhereabouts",
  "familydetails",
  "dateofbirth",
  "latitude",
  "longitude",
] as const;

export function isPrivateOfficialFieldKey(key: string): boolean {
  const normalised = key.toLowerCase().replace(/[^a-z0-9]/g, "");
  return (PRIVATE_OFFICIAL_FIELD_KEYS as readonly string[]).some(
    (candidate) => candidate.replace(/[^a-z0-9]/g, "") === normalised,
  );
}

const verificationStatusSchema = z.enum([
  "OFFICIALLY_PUBLISHED",
  "INDEPENDENTLY_VERIFIED",
  "COMMUNITY_REPORTED",
]);

/**
 * Admin write for one public location association. Strict on purpose: any
 * extra key, including private field names, is rejected, so private data
 * cannot be entered through the API or through forms built on this schema.
 */
export const createPublicLocationSchema = z
  .object({
    kind: z.enum(PUBLIC_LOCATION_KINDS),
    label: z.string().min(1).max(300).optional(),
    publicAddress: z.string().min(1).max(500).optional(),
    stateSlug: z.string().min(1).max(120).optional(),
    lgaSlug: z.string().min(1).max(120).optional(),
    wardSlug: z.string().min(1).max(120).optional(),
    primarySourceRecordId: z.string().min(1).max(120),
    verificationStatus: verificationStatusSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.kind === "OFFICIAL_OFFICE_ADDRESS" && !value.publicAddress) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["publicAddress"],
        message: "An official office address needs the public address text.",
      });
    }
    if (
      !value.label &&
      !value.publicAddress &&
      !value.stateSlug &&
      !value.lgaSlug &&
      !value.wardSlug
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A public location needs a label, a public address, or a state, LGA or ward reference.",
      });
    }
  });
export type CreatePublicLocationBody = z.infer<typeof createPublicLocationSchema>;

/**
 * Admin write for one publicly documented official activity (Section 19.6).
 * Activities are limited to publicly announced engagements with a source
 * record; live tracking fields do not exist here.
 */
export const createOfficialActivitySchema = z
  .object({
    activityType: z.string().min(1).max(120),
    publiclyAnnouncedDate: z.string().datetime(),
    venueLocality: z.string().min(1).max(300).optional(),
    description: z.string().min(1).max(2000),
    projectSlug: z.string().min(1).max(200).optional(),
    institutionSlug: z.string().min(1).max(200).optional(),
    primarySourceRecordId: z.string().min(1).max(120),
    verificationStatus: verificationStatusSchema.optional(),
  })
  .strict();
export type CreateOfficialActivityBody = z.infer<typeof createOfficialActivitySchema>;

// ---------------------------------------------------------------------------
// Read shapes shared by the API and the web pages
// ---------------------------------------------------------------------------

export interface OfficialSourceView {
  name: string;
  slug: string;
  documentName: string | null;
  sourceUrl: string | null;
  publisherName: string | null;
}

export interface OfficialTenureView {
  officeTitle: string;
  officeKind: string;
  /** ELECTED or APPOINTED, derived from the office title (see glossary in docs/officials-profiles-projects.md). */
  appointmentKind: "ELECTED" | "APPOINTED";
  tier: string;
  level: string;
  institution: { id: string; name: string; slug: string } | null;
  constituency: { id: string; name: string; slug: string; kind: string } | null;
  state: { name: string; slug: string; code: string } | null;
  lga: { name: string; slug: string; sourceCode: string } | null;
  ward: { name: string; slug: string } | null;
  startDate: string;
  endDate: string | null;
  isCurrent: boolean;
  verificationStatus: string;
  source: OfficialSourceView | null;
}

export interface OfficialPublicLocationView {
  kind: PublicLocationKind;
  label: string | null;
  publicAddress: string | null;
  state: { name: string; slug: string; code: string } | null;
  lga: { name: string; slug: string; sourceCode: string } | null;
  ward: { name: string; slug: string } | null;
  verificationStatus: string;
  source: OfficialSourceView | null;
}

export interface ProjectStatusEvidenceView {
  status: ProjectStatusKey;
  label: string;
  meaning: string;
  /** Facts from the published record that support this status, in plain language. */
  basis: string[];
  /** Published evidence records behind the status (may be empty when the status rests on the project record itself). */
  evidence: Array<{
    evidenceType: string;
    title: string | null;
    detail: string | null;
    capturedAt: string | null;
    source: OfficialSourceView | null;
  }>;
  /** Evidence that is still missing. For UNVERIFIED projects this is the headline list. */
  missingEvidence: string[];
  /** Documented schedule citation. Required reading for DELAYED projects. */
  schedule: {
    expectedCompletionDate: string | null;
    documented: boolean;
    citation: string;
  } | null;
  /** Set only when a stale last update exists. Staleness never implies ABANDONED. */
  staleUpdateNote: string | null;
  /** Why ABANDONED is or is not supported, when the status is ABANDONED or the update is stale. */
  abandonedBasis: string | null;
}
