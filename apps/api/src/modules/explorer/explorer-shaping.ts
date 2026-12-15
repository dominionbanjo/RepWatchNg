import type {
  AccountabilityInsight,
  BoundaryCollectionMeta,
  CoverageStat,
  MonthlyAllocationPoint,
  RepresentativeResult,
  RepresentativeSlot,
  RepresentativeSlotKey,
} from "@repwatch/shared";

/**
 * Pure shaping for the Stage 6 explorer reads. Nothing here touches the
 * database: the controller aggregates with Prisma and these helpers turn
 * rows into the labelled figures the homepage, explorer pages and map
 * render. Every money figure keeps its own stage label (approved,
 * award, allocation) and a null means "not published yet", never zero.
 */

export const PUBLIC_VERIFICATION_STATUSES = [
  "OFFICIALLY_PUBLISHED",
  "INDEPENDENTLY_VERIFIED",
] as const;

export function coverageStat(input: {
  key: string;
  label: string;
  value: string | number | null;
  currency?: string;
  year: number | null;
  periodStart: Date | string | null;
  periodEnd: Date | string | null;
  recordCount: number;
  sourceName: string | null;
  coverageNote: string;
  href: string;
}): CoverageStat {
  const iso = (v: Date | string | null) =>
    v === null ? null : v instanceof Date ? v.toISOString() : v;
  return {
    key: input.key,
    label: input.label,
    value: input.value,
    currency: input.currency ?? "NGN",
    year: input.year,
    periodStart: iso(input.periodStart),
    periodEnd: iso(input.periodEnd),
    recordCount: input.recordCount,
    sourceName: input.sourceName,
    coverageNote: input.coverageNote,
    href: input.href,
  };
}

export function periodLabel(start: Date | string | null, end: Date | string | null): string {
  if (!start && !end) return "Period not published yet";
  const fmt = (v: Date | string) => {
    const d = v instanceof Date ? v : new Date(v);
    return Number.isNaN(d.getTime()) ? "unknown date" : d.toISOString().slice(0, 10);
  };
  if (start && end) return `${fmt(start)} to ${fmt(end)}`;
  return fmt((start ?? end) as Date | string);
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Sum allocation rows into a monthly series (the LGA chart shape). */
export function monthlyAllocationSeries(
  rows: Array<{ periodStart: Date | string; amount: string | number; currency?: string }>,
): MonthlyAllocationPoint[] {
  const byMonth = new Map<string, { total: bigint; frac: string; count: number; currency: string }>();
  for (const row of rows) {
    const date = row.periodStart instanceof Date ? row.periodStart : new Date(row.periodStart);
    if (Number.isNaN(date.getTime())) continue;
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    const amount = String(row.amount);
    const negative = amount.startsWith("-");
    const [intPart = "0", fracPart = ""] = amount.replace("-", "").split(".");
    const cents = BigInt(intPart || "0") * 100n + BigInt((fracPart + "00").slice(0, 2) || "0");
    const signed = negative ? -cents : cents;
    const existing = byMonth.get(key);
    if (existing) {
      existing.total += signed;
      existing.count += 1;
    } else {
      byMonth.set(key, { total: signed, frac: "", count: 1, currency: row.currency ?? "NGN" });
    }
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, agg]) => {
      const negative = agg.total < 0n;
      const abs = negative ? -agg.total : agg.total;
      const intPart = (abs / 100n).toString();
      const frac = (abs % 100n).toString().padStart(2, "0");
      const [year, m] = month.split("-");
      return {
        month,
        label: `${MONTH_NAMES[Number(m) - 1]} ${year}`,
        amount: `${negative ? "-" : ""}${intPart}.${frac}`,
        currency: agg.currency,
        recordCount: agg.count,
      };
    });
}

/** Group dated money rows by calendar year, keeping each stage separate. */
export function yearlyMoneyTotals(
  rows: Array<{ date: Date | string; amount: string | number | null }>,
): Array<{ year: number; total: string | null; recordCount: number }> {
  const byYear = new Map<number, { cents: bigint; count: number }>();
  for (const row of rows) {
    if (row.amount === null || row.amount === undefined) continue;
    const date = row.date instanceof Date ? row.date : new Date(row.date);
    if (Number.isNaN(date.getTime())) continue;
    const year = date.getUTCFullYear();
    const amount = String(row.amount);
    const negative = amount.startsWith("-");
    const [intPart = "0", fracPart = ""] = amount.replace("-", "").split(".");
    const cents = BigInt(intPart || "0") * 100n + BigInt((fracPart + "00").slice(0, 2) || "0");
    const signed = negative ? -cents : cents;
    const existing = byYear.get(year);
    if (existing) {
      existing.cents += signed;
      existing.count += 1;
    } else {
      byYear.set(year, { cents: signed, count: 1 });
    }
  }
  return [...byYear.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, agg]) => {
      const negative = agg.cents < 0n;
      const abs = negative ? -agg.cents : agg.cents;
      return {
        year,
        total: `${negative ? "-" : ""}${(abs / 100n).toString()}.${(abs % 100n).toString().padStart(2, "0")}`,
        recordCount: agg.count,
      };
    });
}

export interface AllocationCsvRow {
  tier: string;
  stateName: string | null;
  lgaName: string | null;
  periodStart: string;
  periodEnd: string;
  amount: string;
  currency: string;
  verificationStatus: string;
  sourceName: string | null;
}

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Downloadable FAAC table (the LGA allocations tab download). */
export function allocationsToCsv(rows: AllocationCsvRow[]): string {
  const header = "tier,state,lga,period_start,period_end,amount,currency,verification_status,source,label";
  const lines = rows.map((row) =>
    [
      row.tier,
      row.stateName,
      row.lgaName,
      row.periodStart,
      row.periodEnd,
      row.amount,
      row.currency,
      row.verificationStatus,
      row.sourceName,
      "FAAC allocation (intergovernmental transfer for the tier and period shown), not a project budget",
    ]
      .map(csvCell)
      .join(","),
  );
  return [header, ...lines].join("\n") + "\n";
}

export const REPRESENTATIVE_SLOTS: Array<{ slot: RepresentativeSlotKey; label: string }> = [
  { slot: "PRESIDENT", label: "President" },
  { slot: "VICE_PRESIDENT", label: "Vice President" },
  { slot: "GOVERNOR", label: "Governor" },
  { slot: "DEPUTY_GOVERNOR", label: "Deputy Governor" },
  { slot: "SENATOR", label: "Senator" },
  { slot: "HOUSE_MEMBER", label: "House of Representatives member" },
  { slot: "STATE_ASSEMBLY_MEMBER", label: "State assembly member" },
  { slot: "LGA_CHAIRMAN", label: "LGA chairman" },
  { slot: "WARD_COUNCILLOR", label: "Ward councillor" },
  { slot: "ADMINISTRATOR", label: "Appointed administrator" },
];

/** Assign an office to its finder slot. More specific titles win first. */
export function representativeSlotFor(title: string | null): RepresentativeSlotKey | null {
  const text = (title ?? "").toUpperCase();
  if (text.includes("VICE PRESIDENT") || text.includes("VICE-PRESIDENT")) return "VICE_PRESIDENT";
  if (text.includes("PRESIDENT")) return "PRESIDENT";
  if (text.includes("DEPUTY GOVERNOR")) return "DEPUTY_GOVERNOR";
  if (text.includes("GOVERNOR")) return "GOVERNOR";
  if (text.includes("SENATOR")) return "SENATOR";
  if (text.includes("STATE ASSEMBLY") || text.includes("HOUSE OF ASSEMBLY") || text.includes("ASSEMBLY MEMBER")) {
    return "STATE_ASSEMBLY_MEMBER";
  }
  if (text.includes("HOUSE OF REPRESENTATIVES") || text.includes("REPRESENTATIVE")) return "HOUSE_MEMBER";
  if (text.includes("COUNCILLOR")) return "WARD_COUNCILLOR";
  if (text.includes("VICE CHAIRMAN") || text.includes("CHAIRMAN") || text.includes("CHAIRPERSON")) {
    return "LGA_CHAIRMAN";
  }
  if (text.includes("ADMINISTRATOR")) return "ADMINISTRATOR";
  return null;
}

/** Group finder results into the fixed slot order with explicit empty slots. */
export function groupRepresentatives(
  results: Array<RepresentativeResult & { officeTitle: string }>,
): RepresentativeSlot[] {
  const bySlot = new Map<RepresentativeSlotKey, RepresentativeResult[]>();
  for (const result of results) {
    const slot = representativeSlotFor(result.officeTitle);
    if (!slot) continue;
    const list = bySlot.get(slot) ?? [];
    list.push(result);
    bySlot.set(slot, list);
  }
  return REPRESENTATIVE_SLOTS.map(({ slot, label }) => {
    const slotResults = bySlot.get(slot) ?? [];
    return {
      slot,
      label,
      results: slotResults,
      emptyNotice:
        slotResults.length > 0
          ? null
          : `No verified record has been published yet for this ${label.toLowerCase()} slot. It will appear here with its source as soon as a reviewed record is published.`,
    };
  });
}

export const BOUNDARY_LICENCE_NOTE =
  "Boundaries: geoBoundaries gbOpen Nigeria (source GRID3), Creative Commons Attribution 4.0 International. Geometry is loaded into PostGIS by prisma/load-boundaries.mjs; attribution: geoBoundaries and GRID3.";

export function boundaryMeta(
  kind: BoundaryCollectionMeta["kind"],
  total: number,
  loaded: number,
): BoundaryCollectionMeta {
  return {
    kind,
    total,
    loaded,
    missingNotice:
      loaded >= total
        ? null
        : `${total - loaded} of ${total} ${kind === "STATE" ? "state" : "LGA"} boundaries have not been loaded yet. The map falls back to centroid markers for those units and spells the gap out instead of drawing an invented outline.`,
    licenceNote: BOUNDARY_LICENCE_NOTE,
    source: "geoBoundaries gbOpen (GRID3), loaded into PostGIS",
  };
}

export function insight(input: AccountabilityInsight): AccountabilityInsight {
  return input;
}

/** Decimal string sum helper for small in-memory groups. */
export function sumDecimalStrings(values: Array<string | null | undefined>): string | null {
  let cents = 0n;
  let seen = false;
  for (const value of values) {
    if (value === null || value === undefined) continue;
    seen = true;
    const amount = String(value);
    const negative = amount.startsWith("-");
    const [intPart = "0", fracPart = ""] = amount.replace("-", "").split(".");
    const part = BigInt(intPart || "0") * 100n + BigInt((fracPart + "00").slice(0, 2) || "0");
    cents += negative ? -part : part;
  }
  if (!seen) return null;
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  return `${negative ? "-" : ""}${(abs / 100n).toString()}.${(abs % 100n).toString().padStart(2, "0")}`;
}
