import {
  PROJECT_STATUS_MEANINGS,
  PROJECT_STATUSES,
  type ProjectStatusEvidenceView,
  type ProjectStatusKey,
} from "@repwatch/shared";
import type { RepresentativeSlot, RepresentativeSlotKey } from "@repwatch/shared";

/**
 * Pure shaping for Stage 8 reads (officials directory and profiles,
 * appointed officials, representatives finder levels, official activities
 * and project tracker status evidence). Nothing here touches the database.
 * The load-bearing rules live here so they can be unit tested without one:
 *
 * - Associated project value is never a personal allocation.
 * - Sponsor, budget owner and implementing agency are separate roles.
 * - A stale project update never proves abandonment.
 * - Delayed needs a documented schedule. Unverified names what is missing.
 */

export const ASSOCIATED_PROJECT_VALUE_NOTE =
  "Associated project values belong to the project, its funding institution and its implementing agency. They are never presented as a personal allocation to an official.";

export const PROJECT_STALE_DAYS = 180;

// ---------------------------------------------------------------------------
// Appointed versus elected (from office title, the only signal the source
// data publishes today). Elected offices are the executive and legislature
// offices won at election; ministers, permanent secretaries, agency heads
// and council administrators are appointed.
// ---------------------------------------------------------------------------

const APPOINTED_TITLE_MARKERS = [
  "MINISTER",
  "PERMANENT SECRETARY",
  "DIRECTOR GENERAL",
  "DIRECTOR-GENERAL",
  "MANAGING DIRECTOR",
  "EXECUTIVE SECRETARY",
  "CHIEF EXECUTIVE",
  "ADMINISTRATOR",
  "SPECIAL ADVISER",
  "SPECIAL ADVISOR",
  "COMMISSIONER",
  "HEAD OF AGENCY",
  "AGENCY HEAD",
  "SECRETARY TO THE",
];

export function isAppointedOfficeTitle(title: string | null | undefined): boolean {
  const text = (title ?? "").toUpperCase();
  if (!text) return false;
  // An elected deputy is not appointed even though the title is similar.
  if (text.includes("DEPUTY") && (text.includes("GOVERNOR") || text.includes("CHAIRMAN") || text.includes("CHAIRPERSON"))) {
    return false;
  }
  return APPOINTED_TITLE_MARKERS.some((marker) => text.includes(marker));
}

export function appointmentKindForTitle(title: string | null | undefined): "ELECTED" | "APPOINTED" {
  return isAppointedOfficeTitle(title) ? "APPOINTED" : "ELECTED";
}

// ---------------------------------------------------------------------------
// Representation areas derived from tenures
// ---------------------------------------------------------------------------

export interface TenureLikeForRepresentation {
  constituency: { name: string; slug: string; kind: string } | null;
  lga: { name: string; slug: string } | null;
  state: { name: string; slug: string; code?: string } | null;
  isCurrent: boolean;
}

export function representationFromTenures(tenures: TenureLikeForRepresentation[]) {
  const current = tenures.filter((t) => t.isCurrent);
  const source = current.length > 0 ? current : tenures;
  const byKind = (kind: string) =>
    [
      ...new Map(
        source
          .filter((t) => t.constituency?.kind === kind)
          .map((t) => [t.constituency!.slug, t.constituency!]),
      ).values(),
    ];
  const lgaCoverage = [
    ...new Map(
      source
        .filter((t) => t.lga)
        .map((t) => [t.lga!.slug, t.lga!]),
    ).values(),
  ];
  return {
    senatorialDistricts: byKind("SENATORIAL_DISTRICT"),
    federalConstituencies: byKind("FEDERAL"),
    stateConstituencies: byKind("STATE"),
    lgaCoverage,
  };
}

// ---------------------------------------------------------------------------
// Legislator role, budget owner and implementing agency stay separate
// ---------------------------------------------------------------------------

export interface AttributionLike {
  role: string;
  evidenceNote: string | null;
  institution: { id: string; name: string; slug: string } | null;
  project: {
    title: string;
    slug: string;
    fundingInstitution: { id: string; name: string; slug: string } | null;
    implementingInstitution: { id: string; name: string; slug: string } | null;
  };
}

function uniqueInstitutions(
  institutions: Array<{ id: string; name: string; slug: string } | null>,
) {
  return [...new Map(institutions.filter(Boolean).map((i) => [i!.id, i!])).values()];
}

export function roleSeparationFromAttributions(attributions: AttributionLike[]) {
  const projectsOfRole = (role: string) =>
    attributions
      .filter((a) => a.role === role)
      .map((a) => ({
        title: a.project.title,
        slug: a.project.slug,
        href: `/projects/${a.project.slug}`,
        evidenceNote: a.evidenceNote,
        institution: a.institution,
      }));

  const budgetOwnerInstitutions = uniqueInstitutions([
    ...attributions.filter((a) => a.role === "BUDGET_OWNER").map((a) => a.institution),
    ...attributions.map((a) => a.project.fundingInstitution),
  ]);
  const implementingAgencies = uniqueInstitutions([
    ...attributions.filter((a) => a.role === "IMPLEMENTING_AGENCY").map((a) => a.institution),
    ...attributions.map((a) => a.project.implementingInstitution),
  ]);

  return {
    // Roles attributed to the official personally, each with its evidence note.
    sponsor: projectsOfRole("SPONSOR"),
    nominator: projectsOfRole("NOMINATOR"),
    oversight: projectsOfRole("OVERSIGHT"),
    /**
     * Budget ownership belongs to an institution (the funding institution),
     * never to the legislator personally. Listed separately so a senator
     * profile cannot merge the three roles into one.
     */
    budgetOwnerInstitutions,
    implementingAgencies,
    note: ASSOCIATED_PROJECT_VALUE_NOTE,
  };
}

// ---------------------------------------------------------------------------
// Representatives finder: eight levels (Section 19.5), ten fixed slots
// ---------------------------------------------------------------------------

export const REPRESENTATIVE_LEVELS: Array<{
  key: string;
  label: string;
  slots: RepresentativeSlotKey[];
}> = [
  { key: "FEDERAL_EXECUTIVE", label: "President and Vice President", slots: ["PRESIDENT", "VICE_PRESIDENT"] },
  { key: "STATE_EXECUTIVE", label: "Governor and Deputy Governor", slots: ["GOVERNOR", "DEPUTY_GOVERNOR"] },
  { key: "SENATOR", label: "Senator", slots: ["SENATOR"] },
  { key: "HOUSE_MEMBER", label: "House of Representatives member", slots: ["HOUSE_MEMBER"] },
  { key: "STATE_ASSEMBLY_MEMBER", label: "State assembly member", slots: ["STATE_ASSEMBLY_MEMBER"] },
  { key: "LGA_CHAIRMAN", label: "LGA chairman", slots: ["LGA_CHAIRMAN"] },
  { key: "WARD_COUNCILLOR", label: "Ward councillor", slots: ["WARD_COUNCILLOR"] },
  { key: "ADMINISTRATOR", label: "Appointed administrators", slots: ["ADMINISTRATOR"] },
];

export function representativeLevels(slots: RepresentativeSlot[]) {
  const bySlot = new Map(slots.map((s) => [s.slot, s]));
  return REPRESENTATIVE_LEVELS.map((level) => ({
    key: level.key,
    label: level.label,
    slots: level.slots
      .map((slot) => bySlot.get(slot))
      .filter((s): s is RepresentativeSlot => Boolean(s)),
  }));
}

// ---------------------------------------------------------------------------
// Official activities: publicly documented engagements only
// ---------------------------------------------------------------------------

export function isPublicActivity(activity: {
  publiclyAnnouncedDate: Date | string | null;
  hasSourceRecord: boolean;
  verificationStatus: string;
}): boolean {
  if (!activity.publiclyAnnouncedDate) return false;
  if (!activity.hasSourceRecord) return false;
  if (activity.verificationStatus === "COMMUNITY_REPORTED") return false;
  return true;
}

// ---------------------------------------------------------------------------
// Project tracker status evidence
// ---------------------------------------------------------------------------

export interface ProjectEvidenceLike {
  evidenceType: string;
  title: string | null;
  description: string | null;
  capturedAt: Date | string | null;
  sourceUrl: string | null;
  source?: { name: string; slug: string; documentName: string | null; sourceUrl: string | null; publisherName: string | null } | null;
}

export interface ProjectForStatusEvidence {
  status: string;
  updatedAt: Date | string;
  expectedCompletionDate: Date | string | null;
  actualCompletionDate: Date | string | null;
  budgetYear: number | null;
  hasBudgetLine: boolean;
  contractCount: number;
  evidence: ProjectEvidenceLike[];
  locationCount: number;
  hasPrimarySource: boolean;
  attributionCount: number;
}

const STOPPING_EVIDENCE_TYPES = ["INSPECTION_REPORT", "PUBLISHED_REPORT", "DOCUMENT"];

function isoDate(value: Date | string | null): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function daysBetween(from: Date | string, to: Date | string): number {
  const a = from instanceof Date ? from : new Date(from);
  const b = to instanceof Date ? to : new Date(to);
  return Math.floor((b.getTime() - a.getTime()) / 86_400_000);
}

/**
 * Guard for recording ABANDONED: published stopping evidence is required.
 * A stale last update on its own is never enough.
 */
export function canRecordAbandoned(input: {
  evidenceTypes: string[];
  updatedAt: Date | string;
  now?: Date | string;
}): { allowed: boolean; reason: string } {
  const stopping = input.evidenceTypes.filter((t) => STOPPING_EVIDENCE_TYPES.includes(t));
  if (stopping.length > 0) {
    return {
      allowed: true,
      reason: `Published ${stopping.join(", ").toLowerCase().replace(/_/g, " ")} evidence documents that work stopped.`,
    };
  }
  const days = daysBetween(input.updatedAt, input.now ?? new Date());
  return {
    allowed: false,
    reason:
      days > PROJECT_STALE_DAYS
        ? `The last update is ${days} days old, but a stale update alone never marks a project abandoned. Published stopping evidence (an inspection report, published report or document stating work stopped) is required.`
        : "No published stopping evidence is recorded for this project. A stale update alone never marks a project abandoned.",
  };
}

export function missingEvidenceForProject(project: ProjectForStatusEvidence): string[] {
  const missing: string[] = [];
  if (!project.hasPrimarySource) missing.push("A source document for the project record");
  if (!project.hasBudgetLine) missing.push("A linked budget line showing the funded amount for a stated budget year");
  if (project.contractCount === 0) missing.push("A linked contract or tender record");
  if (project.evidence.length === 0) missing.push("Progress evidence (a photo, inspection report or published report)");
  if (project.locationCount === 0) missing.push("A published project location (state, and LGA or ward where known)");
  if (project.attributionCount === 0) missing.push("Attribution evidence naming the responsible official or institution");
  return missing;
}

export function projectStatusEvidence(
  project: ProjectForStatusEvidence,
  now: Date | string = new Date(),
): ProjectStatusEvidenceView {
  const status = (PROJECT_STATUSES as readonly string[]).includes(project.status)
    ? (project.status as ProjectStatusKey)
    : "UNVERIFIED";
  const basis: string[] = [];
  const missing: string[] = [];
  const expected = isoDate(project.expectedCompletionDate);
  const actual = isoDate(project.actualCompletionDate);
  const evidenceTypes = project.evidence.map((e) => e.evidenceType);

  switch (status) {
    case "PROPOSED":
      basis.push("The project record is published with a proposal basis and no funded stage documented yet.");
      if (project.hasBudgetLine) basis.push("A linked budget line is published (see budget line below).");
      break;
    case "BUDGETED":
      if (project.hasBudgetLine) {
        basis.push(
          `A linked budget line${project.budgetYear ? ` for budget year ${project.budgetYear}` : ""} is published for this project.`,
        );
      } else {
        missing.push("A linked budget line showing the funded amount for a stated budget year");
      }
      break;
    case "PROCUREMENT":
      if (project.contractCount > 0) basis.push("A linked tender or contract record is published.");
      else missing.push("A published tender or procurement record for this project");
      break;
    case "AWARDED":
      if (project.contractCount > 0) basis.push("A linked contract award is published for this project.");
      else missing.push("A published contract award record for this project");
      break;
    case "ONGOING":
      if (project.evidence.length > 0) basis.push("Published progress evidence is recorded for this project.");
      else missing.push("Current progress evidence (a photo, inspection report or published report)");
      if (project.expectedCompletionDate) basis.push(`Expected completion date published: ${expected}.`);
      break;
    case "DELAYED":
      if (expected) {
        basis.push(`Documented schedule: expected completion ${expected} is published on the project record.`);
      } else {
        missing.push("A documented schedule (a published expected completion date) to cite for the delay");
      }
      if (project.evidence.length > 0) basis.push("Published progress records are listed as evidence below.");
      break;
    case "COMPLETED":
      if (actual) basis.push(`Actual completion date published: ${actual}.`);
      if (project.evidence.length > 0) basis.push("Published completion or progress evidence is recorded.");
      if (!actual && project.evidence.length === 0) {
        missing.push("Completion evidence (an actual completion date, inspection report or published report)");
      }
      break;
    case "ABANDONED": {
      const guard = canRecordAbandoned({ evidenceTypes, updatedAt: project.updatedAt, now });
      if (guard.allowed) basis.push(guard.reason);
      else missing.push("Published evidence that work stopped (an inspection report, published report or document)");
      break;
    }
    case "UNVERIFIED":
      missing.push(...missingEvidenceForProject(project));
      if (missing.length === 0) {
        missing.push("Official or independent confirmation of the lifecycle stage");
      }
      basis.push("The published record does not yet confirm a lifecycle stage. What is missing is listed below.");
      break;
  }

  const daysStale = daysBetween(project.updatedAt, now);
  const staleUpdateNote =
    daysStale > PROJECT_STALE_DAYS && status !== "ABANDONED"
      ? `Last update ${isoDate(project.updatedAt) ?? ""} is ${daysStale} days old. A stale update alone never marks a project abandoned, so the status stays ${status.toLowerCase().replace(/_/g, " ")}.`
      : null;

  const abandonedBasis =
    status === "ABANDONED"
      ? canRecordAbandoned({ evidenceTypes, updatedAt: project.updatedAt, now }).reason
      : staleUpdateNote
        ? "Not recorded as abandoned: a stale update alone is not evidence that work stopped."
        : null;

  const schedule =
    status === "DELAYED" || project.expectedCompletionDate
      ? {
          expectedCompletionDate: expected,
          documented: Boolean(expected),
          citation: expected
            ? `Expected completion ${expected}, as published on the project record${project.budgetYear ? ` (budget year ${project.budgetYear})` : ""}.`
            : "No documented schedule has been published for this project yet, so the delay cannot be cited against a date.",
        }
      : null;

  return {
    status,
    label: status.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    meaning: PROJECT_STATUS_MEANINGS[status],
    basis,
    evidence: project.evidence.map((e) => ({
      evidenceType: e.evidenceType,
      title: e.title,
      detail: e.description ?? e.sourceUrl,
      capturedAt: e.capturedAt ? (e.capturedAt instanceof Date ? e.capturedAt.toISOString() : String(e.capturedAt)) : null,
      source: e.source ?? null,
    })),
    missingEvidence: missing,
    schedule,
    staleUpdateNote,
    abandonedBasis,
  };
}
