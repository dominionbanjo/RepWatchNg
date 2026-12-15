import { slugify, textOf } from "./values";

/**
 * Pure helpers for the FAAC, LGA and officials imports (Stage 5). Nothing
 * here touches the database: coverage assessment runs against the seeded
 * geography snapshot (37 states including FCT, 774 LGAs) and against
 * normalised allocation records, and the same helpers shape the public
 * LGA gap notice so a page with no published history says so plainly.
 */

export const ALLOCATION_NOT_PROJECT_BUDGET_LABEL =
  "FAAC allocation (intergovernmental transfer for the tier and period shown), not a project budget";

export function faacGapNotice(lgaName: string): string {
  return `No FAAC allocation history has been published for ${lgaName} yet. This page stays visible so the gap is explicit: allocations will appear here with their tier, period, amount and source as soon as a reviewed import publishes them. Nothing is shown as zero and no figure is estimated.`;
}

export interface GeographyLgaRow {
  stateCode: string;
  stateSlug: string;
  stateName: string;
  lgaCode: string;
  lgaSlug: string;
  lgaName: string;
}

export interface AllocationLike {
  naturalKey: string;
  tier: string;
  stateCode: string | null;
  stateSlug: string | null;
  stateName: string | null;
  lgaCode: string | null;
  lgaSlug: string | null;
  lgaName: string | null;
  periodStart: string;
}

export interface LgaCoverageAssessment {
  totalLgas: number;
  coveredLgaKeys: string[];
  coveredCount: number;
  gapCount: number;
  gapLgaKeys: string[];
  mismatches: Array<{ naturalKey: string; reason: string }>;
}

export function lgaKey(row: Pick<GeographyLgaRow, "stateSlug" | "lgaSlug">): string {
  return `${row.stateSlug}/${row.lgaSlug}`;
}

function geoRefKey(ref: {
  stateCode: string | null;
  stateSlug: string | null;
  stateName: string | null;
  lgaCode: string | null;
  lgaSlug: string | null;
  lgaName: string | null;
}): { stateSegment: string | null; lgaSegment: string | null } {
  const stateSegment = ref.stateSlug || (ref.stateName ? slugify(ref.stateName) : null);
  const lgaSegment = ref.lgaSlug || (ref.lgaName ? slugify(ref.lgaName) : null);
  return { stateSegment, lgaSegment };
}

/**
 * Assess which seeded LGAs have at least one allocation and which import
 * rows do not resolve against the seeded geography. An LGA with no
 * allocation is a coverage gap, never an error: its page renders with the
 * explicit gap notice. A row that names an LGA code or state that does
 * not exist, or an LGA outside its named state, is a mismatch to flag
 * for review, never a silent fuzzy write.
 */
export function assessLgaCoverage(
  geography: GeographyLgaRow[],
  allocations: AllocationLike[],
): LgaCoverageAssessment {
  const byLgaCode = new Map(geography.map((row) => [row.lgaCode, row]));
  const byKey = new Map(geography.map((row) => [lgaKey(row), row]));
  const byStateCode = new Map(geography.map((row) => [row.stateCode, row]));
  const covered = new Set<string>();
  const mismatches: LgaCoverageAssessment["mismatches"] = [];

  for (const allocation of allocations) {
    if (allocation.tier !== "LOCAL") continue;
    const { stateSegment, lgaSegment } = geoRefKey(allocation);
    if (!allocation.lgaCode && !lgaSegment) {
      mismatches.push({ naturalKey: allocation.naturalKey, reason: "LOCAL allocation carries no LGA identifier" });
      continue;
    }
    if (allocation.lgaCode) {
      const row = byLgaCode.get(allocation.lgaCode);
      if (!row) {
        mismatches.push({ naturalKey: allocation.naturalKey, reason: `unknown LGA source code ${allocation.lgaCode}` });
        continue;
      }
      if (allocation.stateCode && allocation.stateCode !== row.stateCode) {
        mismatches.push({
          naturalKey: allocation.naturalKey,
          reason: `LGA ${allocation.lgaCode} belongs to state ${row.stateCode}, not ${allocation.stateCode}`,
        });
        continue;
      }
      if (stateSegment && stateSegment !== row.stateSlug) {
        mismatches.push({
          naturalKey: allocation.naturalKey,
          reason: `LGA ${allocation.lgaCode} is in ${row.stateSlug}, not ${stateSegment}`,
        });
        continue;
      }
      covered.add(lgaKey(row));
      continue;
    }
    if (!stateSegment) {
      mismatches.push({ naturalKey: allocation.naturalKey, reason: "LOCAL allocation carries an LGA but no state identifier" });
      continue;
    }
    const row = byKey.get(`${stateSegment}/${lgaSegment}`);
    if (!row) {
      mismatches.push({ naturalKey: allocation.naturalKey, reason: `no seeded LGA ${lgaSegment} in state ${stateSegment}` });
      continue;
    }
    covered.add(lgaKey(row));
  }

  const knownStates = new Set(geography.map((row) => row.stateCode));
  for (const allocation of allocations) {
    if (allocation.tier === "STATE" && allocation.stateCode && !knownStates.has(allocation.stateCode)) {
      mismatches.push({ naturalKey: allocation.naturalKey, reason: `unknown state source code ${allocation.stateCode}` });
    }
    if (allocation.tier === "STATE" && allocation.stateCode && byStateCode.get(allocation.stateCode)) {
      // State rows validate against the state list above; nothing to add.
    }
  }

  const coveredLgaKeys = [...covered].sort();
  return {
    totalLgas: geography.length,
    coveredLgaKeys,
    coveredCount: coveredLgaKeys.length,
    gapCount: geography.length - coveredLgaKeys.length,
    gapLgaKeys: geography.map((row) => lgaKey(row)).filter((key) => !covered.has(key)),
    mismatches,
  };
}

/** Parse a monthly FAAC period from the shapes publishers actually use. */
export function monthPeriodOf(value: unknown): { start: string; end: string; monthKey: string } | null {
  const text = textOf(value);
  if (!text) return null;
  const months: Record<string, number> = {
    january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
    july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
    jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  };
  let year: number | null = null;
  let month: number | null = null;
  const isoMonth = text.match(/^(\d{4})[-/](0?[1-9]|1[0-2])(?:[-/]\d{1,2})?/);
  if (isoMonth) {
    year = Number(isoMonth[1]);
    month = Number(isoMonth[2]);
  } else {
    const nameFirst = text.match(/([A-Za-z]+)\s+(\d{4})/);
    const yearFirst = text.match(/(\d{4})\s+([A-Za-z]+)/);
    if (nameFirst && months[nameFirst[1].toLowerCase()]) {
      month = months[nameFirst[1].toLowerCase()];
      year = Number(nameFirst[2]);
    } else if (yearFirst && months[yearFirst[2].toLowerCase()]) {
      month = months[yearFirst[2].toLowerCase()];
      year = Number(yearFirst[1]);
    }
  }
  if (!year || !month || month < 1 || month > 12) return null;
  const startIso = new Date(Date.UTC(year, month - 1, 1)).toISOString();
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const endIso = new Date(Date.UTC(year, month - 1, lastDay)).toISOString();
  const monthKey = `${year}-${String(month).padStart(2, "0")}`;
  return { start: startIso, end: endIso, monthKey };
}

export function resolveTier(value: unknown): "FEDERAL" | "STATE" | "LOCAL" | null {
  const text = textOf(value)?.toUpperCase().replace(/[^A-Z]/g, "");
  if (!text) return null;
  if (text === "FEDERAL" || text === "FG" || text === "FED") return "FEDERAL";
  if (text === "STATE" || text === "ST") return "STATE";
  if (text === "LOCAL" || text === "LGA" || text === "LOCALGOVERNMENT" || text === "LG") return "LOCAL";
  return null;
}

/** State segment for natural keys. The seeded FCT slug is fct, not the slugified long name. */
export function stateSegmentOf(geo: { stateSlug: string | null; stateName: string | null; stateCode: string | null }): string | null {
  if (geo.stateSlug) return geo.stateSlug;
  if (geo.stateName) {
    if (/federal capital/i.test(geo.stateName)) return "fct";
    return slugify(geo.stateName);
  }
  return geo.stateCode;
}

export function classifyOfficeKind(title: string | null): string {
  const text = (title ?? "").toUpperCase();
  if (text.includes("SENATOR")) return "SENATOR";
  if (text.includes("STATE ASSEMBLY") || text.includes("HOUSE OF ASSEMBLY") || text.includes("ASSEMBLY MEMBER")) return "STATE_ASSEMBLY_MEMBER";
  if (text.includes("HOUSE OF REPRESENTATIVES") || /\bMEMBER.*HOUSE\b/.test(text) || text.includes("REPRESENTATIVE")) return "HOUSE_MEMBER";
  if (text.includes("DEPUTY GOVERNOR")) return "DEPUTY_GOVERNOR";
  if (text.includes("GOVERNOR")) return "GOVERNOR";
  if (text.includes("CHAIRMAN") || text.includes("VICE CHAIRMAN") || text.includes("COUNCILLOR") || text.includes("LGA")) return "LGA_OFFICIAL";
  if (text.includes("PRESIDENT") || text.includes("VICE PRESIDENT") || text.includes("MINISTER")) return "EXECUTIVE";
  if (text.includes("SENATE") || text.includes("ASSEMBLY")) return "LEGISLATURE";
  return "OTHER";
}

/**
 * Public directory rule: an entry is visible only when it was officially
 * published or independently verified, carries a source record, and has
 * a last verified date. Community-reported portal rows stay staged for
 * cross-checking and never appear in the public directory.
 */
export function isPubliclyVisible(entry: {
  verificationStatus: string;
  hasSourceRecord: boolean;
  verifiedAt: Date | string | null;
}): boolean {
  if (entry.verificationStatus === "COMMUNITY_REPORTED") return false;
  if (!entry.hasSourceRecord) return false;
  if (!entry.verifiedAt) return false;
  return true;
}

export function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(String(value).replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}
