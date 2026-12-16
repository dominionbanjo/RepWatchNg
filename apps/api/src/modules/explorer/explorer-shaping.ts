import type {
  AccountabilityInsight,
  BoundaryCollectionMeta,
  BudgetStageTotal,
  ContractLifecycleStage,
  ContractorCurrencyTotal,
  ContractorInstitutionSummary,
  CoverageStat,
  MoneyIndicator,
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

const STAGE_2 =
  "Proposed, approved, revised, released and expenditure are separate money stages (Section 3.2). Each total below sums one stage only; stages are never added together.";

/**
 * Percentage (two decimals, as a string) of a numerator amount over a
 * denominator amount, using exact decimal integer arithmetic. Returns
 * null when either amount is missing or the denominator is not positive,
 * so an unpublished figure never renders as a fake percentage.
 */
export function percentOfAmounts(
  numerator: string | null | undefined,
  denominator: string | null | undefined,
): string | null {
  if (!numerator || !denominator) return null;
  const parse = (text: string): { scaled: bigint; scale: number } | null => {
    const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text.trim());
    if (!match) return null;
    const [, sign, whole, fraction = ""] = match;
    const digits = `${whole}${fraction}`.replace(/^0+(?=\d)/, "");
    return {
      scaled: BigInt(digits || "0") * (sign === "-" ? -1n : 1n),
      scale: fraction.length,
    };
  };
  const num = parse(numerator);
  const den = parse(denominator);
  if (!num || !den || den.scaled <= 0n) return null;
  const scale = Math.max(num.scale, den.scale);
  const numScaled = num.scaled * 10n ** BigInt(scale - num.scale);
  const denScaled = den.scaled * 10n ** BigInt(scale - den.scale);
  if (denScaled <= 0n) return null;
  const negative = numScaled < 0n;
  const absNum = negative ? -numScaled : numScaled;
  // Hundredths of a percent, rounded half up.
  const hundredths = (absNum * 10000n * 2n + denScaled) / (2n * denScaled);
  const whole = (hundredths / 100n).toString();
  const fraction = (hundredths % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

/** Plain row shape the budget indicator helpers work over. */
export interface BudgetLineIndicatorInput {
  fiscalYear: number;
  proposedAmount: string | null;
  approvedAmount: string | null;
  revisedAmount: string | null;
  releasedAmounts: string[];
  expenditures: Array<{
    amount: string;
    kind: string | null;
    periodStart: string | null;
    periodEnd: string | null;
  }>;
  /** Award values of published contracts linked to this line. */
  contractAwardValues: Array<string | null>;
}

export function fiscalYearsLabel(lines: BudgetLineIndicatorInput[]): string {
  const years = [...new Set(lines.map((l) => l.fiscalYear))].sort((a, b) => a - b);
  if (years.length === 0) return "Fiscal year not published";
  if (years.length === 1) return `Fiscal year ${years[0]}`;
  return `Fiscal years ${years[0]} to ${years[years.length - 1]}`;
}

export function expenditurePeriodLabel(lines: BudgetLineIndicatorInput[]): string | null {
  const starts: string[] = [];
  const ends: string[] = [];
  for (const line of lines) {
    for (const exp of line.expenditures) {
      if (exp.periodStart) starts.push(exp.periodStart);
      if (exp.periodEnd) ends.push(exp.periodEnd);
    }
  }
  if (starts.length === 0 && ends.length === 0) return null;
  starts.sort();
  ends.sort();
  return periodLabel(starts[0] ?? null, ends[ends.length - 1] ?? null);
}

function lineExpenditureTotal(line: BudgetLineIndicatorInput): string | null {
  return sumDecimalStrings(line.expenditures.map((e) => e.amount));
}

function lineReleasedTotal(line: BudgetLineIndicatorInput): string | null {
  return sumDecimalStrings(line.releasedAmounts);
}

/** Denominator for utilisation style ratios: revised, else approved. */
function lineBudgetDenominator(line: BudgetLineIndicatorInput): string | null {
  return line.revisedAmount ?? line.approvedAmount;
}

/**
 * Per-stage totals over a filtered set of budget lines. Each stage is
 * summed on its own. A stage no line publishes stays null.
 */
export function budgetStageTotals(lines: BudgetLineIndicatorInput[]): BudgetStageTotal[] {
  const stage = (
    key: BudgetStageTotal["stage"],
    label: string,
    amounts: Array<string | null>,
    published: number,
  ): BudgetStageTotal => ({
    stage: key,
    label,
    amount: sumDecimalStrings(amounts),
    currency: "NGN",
    publishedLineCount: published,
  });
  return [
    stage(
      "PROPOSED",
      "Proposed budget",
      lines.map((l) => l.proposedAmount),
      lines.filter((l) => l.proposedAmount !== null).length,
    ),
    stage(
      "APPROVED",
      "Approved budget (original budget)",
      lines.map((l) => l.approvedAmount),
      lines.filter((l) => l.approvedAmount !== null).length,
    ),
    stage(
      "REVISED",
      "Revised budget",
      lines.map((l) => l.revisedAmount),
      lines.filter((l) => l.revisedAmount !== null).length,
    ),
    stage(
      "RELEASED",
      "Amount released",
      lines.map((l) => lineReleasedTotal(l)),
      lines.filter((l) => l.releasedAmounts.length > 0).length,
    ),
    stage(
      "EXPENDITURE",
      "Actual expenditure",
      lines.map((l) => lineExpenditureTotal(l)),
      lines.filter((l) => l.expenditures.length > 0).length,
    ),
  ];
}

export function budgetStageTotalsNote(lines: BudgetLineIndicatorInput[]): string {
  return `${STAGE_2} Totals cover ${lines.length} line${lines.length === 1 ? "" : "s"} matching the filters.`;
}

interface RatioParts {
  numerator: string | null;
  denominator: string | null;
  eligibleCount: number;
  awardPublishedCount?: number;
}

function ratioIndicator(
  base: Omit<MoneyIndicator, "amount" | "percent" | "numeratorAmount" | "denominatorAmount" | "breakdown">,
  parts: RatioParts,
): MoneyIndicator {
  return {
    ...base,
    amount: parts.numerator,
    percent: percentOfAmounts(parts.numerator, parts.denominator),
    numeratorAmount: parts.numerator,
    denominatorAmount: parts.denominator,
    breakdown: [],
  };
}

/**
 * The Section 3.2 indicators for a filtered set of budget lines: budget
 * utilisation, release rate, capital versus recurrent expenditure, and
 * contract award value versus approved budget. Every indicator carries
 * its period, method and source, and stays null when the published
 * records cannot support it.
 */
export function budgetLineIndicators(
  lines: BudgetLineIndicatorInput[],
  source: string,
): MoneyIndicator[] {
  const fiscalPeriod = fiscalYearsLabel(lines);
  const expPeriod = expenditurePeriodLabel(lines);
  const utilisationPeriod = expPeriod
    ? `Expenditure ${expPeriod}; ${fiscalPeriod.toLowerCase()}`
    : fiscalPeriod;

  const utilisationLines = lines.filter(
    (l) => lineExpenditureTotal(l) !== null && lineBudgetDenominator(l) !== null,
  );
  const utilisation = ratioIndicator(
    {
      key: "budgetUtilisation",
      label: "Budget utilisation",
      currency: "NGN",
      period: utilisationPeriod,
      method:
        "Actual expenditure divided by the revised budget (approved budget where no revised figure is published), each stage summed separately over the same lines. Proposed budgets are never the denominator.",
      source,
      coverageNote:
        utilisationLines.length === 0
          ? "No visible line publishes both actual expenditure and a revised or approved budget yet, so no utilisation figure is shown. Nothing is treated as zero spend."
          : `Calculated over ${utilisationLines.length} of ${lines.length} visible lines that publish both actual expenditure and a budget figure. Lines without published expenditure are excluded, not counted as zero.`,
    },
    {
      numerator: sumDecimalStrings(utilisationLines.map((l) => lineExpenditureTotal(l))),
      denominator: sumDecimalStrings(utilisationLines.map((l) => lineBudgetDenominator(l))),
      eligibleCount: utilisationLines.length,
    },
  );

  const releaseLines = lines.filter(
    (l) => lineReleasedTotal(l) !== null && lineBudgetDenominator(l) !== null,
  );
  const releaseRate = ratioIndicator(
    {
      key: "releaseRate",
      label: "Budget release rate",
      currency: "NGN",
      period: fiscalPeriod,
      method:
        "Amount released divided by the revised budget (approved budget where no revised figure is published), each stage summed separately over the same lines.",
      source,
      coverageNote:
        releaseLines.length === 0
          ? "No visible line publishes both a release and a revised or approved budget yet, so no release rate is shown."
          : `Calculated over ${releaseLines.length} of ${lines.length} visible lines that publish both a release and a budget figure.`,
    },
    {
      numerator: sumDecimalStrings(releaseLines.map((l) => lineReleasedTotal(l))),
      denominator: sumDecimalStrings(releaseLines.map((l) => lineBudgetDenominator(l))),
      eligibleCount: releaseLines.length,
    },
  );

  const capitalAmounts: string[] = [];
  const recurrentAmounts: string[] = [];
  const unclassifiedAmounts: string[] = [];
  let capitalRecords = 0;
  let recurrentRecords = 0;
  let unclassifiedRecords = 0;
  for (const line of lines) {
    for (const exp of line.expenditures) {
      if (exp.kind === "CAPITAL") {
        capitalAmounts.push(exp.amount);
        capitalRecords += 1;
      } else if (exp.kind === "RECURRENT") {
        recurrentAmounts.push(exp.amount);
        recurrentRecords += 1;
      } else {
        unclassifiedAmounts.push(exp.amount);
        unclassifiedRecords += 1;
      }
    }
  }
  const capitalTotal = sumDecimalStrings(capitalAmounts);
  const recurrentTotal = sumDecimalStrings(recurrentAmounts);
  const classifiedTotal = sumDecimalStrings([capitalTotal, recurrentTotal]);
  const unclassifiedTotal = sumDecimalStrings(unclassifiedAmounts);
  const allExpenditureTotal = sumDecimalStrings([classifiedTotal, unclassifiedTotal]);
  const capitalVsRecurrent: MoneyIndicator = {
    key: "capitalVsRecurrent",
    label: "Capital versus recurrent expenditure",
    amount: capitalTotal,
    currency: "NGN",
    percent: percentOfAmounts(capitalTotal, classifiedTotal),
    numeratorAmount: capitalTotal,
    denominatorAmount: classifiedTotal,
    breakdown: [
      {
        label: "Capital expenditure",
        amount: capitalTotal,
        currency: "NGN",
        percent: percentOfAmounts(capitalTotal, classifiedTotal),
        recordCount: capitalRecords,
      },
      {
        label: "Recurrent expenditure",
        amount: recurrentTotal,
        currency: "NGN",
        percent: percentOfAmounts(recurrentTotal, classifiedTotal),
        recordCount: recurrentRecords,
      },
      {
        label: "Expenditure with kind not published",
        amount: unclassifiedTotal,
        currency: "NGN",
        percent: percentOfAmounts(unclassifiedTotal, allExpenditureTotal),
        recordCount: unclassifiedRecords,
      },
    ],
    period: utilisationPeriod,
    method:
      "Published expenditure records split by their recorded kind. Capital and recurrent shares use classified expenditure (capital plus recurrent) as the denominator. Expenditure whose kind the source does not publish is shown separately and never assigned a kind.",
    source,
    coverageNote:
      classifiedTotal === null
        ? "No visible line publishes expenditure with a capital or recurrent kind yet."
        : `${capitalRecords + recurrentRecords} classified expenditure record${capitalRecords + recurrentRecords === 1 ? "" : "s"}${unclassifiedRecords > 0 ? `, plus ${unclassifiedRecords} record${unclassifiedRecords === 1 ? "" : "s"} whose kind is not published` : ""}. Unclassified amounts stay out of the capital and recurrent shares and are never assigned a kind.`,
  };

  const awardLines = lines.filter(
    (l) =>
      l.approvedAmount !== null &&
      l.contractAwardValues.some((v) => v !== null && v !== undefined),
  );
  const awardNumerator = sumDecimalStrings(
    awardLines.flatMap((l) => l.contractAwardValues.map((v) => v ?? null)),
  );
  const awardIndicator = ratioIndicator(
    {
      key: "contractAwardVsApprovedBudget",
      label: "Contract awards versus approved budget",
      currency: "NGN",
      period: fiscalPeriod,
      method:
        "Sum of published contract award values linked to these budget lines, divided by the sum of approved budgets for the same lines. Award value and approved budget are different money stages; this ratio compares them and never adds them together.",
      source,
      coverageNote:
        awardLines.length === 0
          ? "No visible line has both a published approved budget and a linked published contract award yet."
          : `Calculated over ${awardLines.length} of ${lines.length} visible lines with both an approved budget and a linked contract award. Award values without a linked budget line are not in this figure.`,
    },
    {
      numerator: awardNumerator,
      denominator: sumDecimalStrings(awardLines.map((l) => l.approvedAmount)),
      eligibleCount: awardLines.length,
    },
  );

  return [utilisation, releaseRate, capitalVsRecurrent, awardIndicator];
}

/** Input for the five stage procurement lifecycle builder. */
export interface ContractLifecycleInput {
  tender: {
    publishedDate: string | null;
    closeDate: string | null;
    method: string | null;
    status: string | null;
  } | null;
  awardDate: string | null;
  awardValue: string | null;
  currency: string;
  periodStart: string | null;
  periodEnd: string | null;
  amendmentCount: number;
  earliestAmendmentDate: string | null;
  payments: Array<{ amount: string; paymentDate: string | null }>;
  hasRelatedProject: boolean;
}

/**
 * Build the five stage procurement lifecycle (planning, tendering,
 * award, contracting, implementation) from published fields only. A
 * stage with no published record is UNAVAILABLE: the record set does
 * not document it, which is not the same as the stage being incomplete.
 */
export function buildContractLifecycle(input: ContractLifecycleInput): ContractLifecycleStage[] {
  const unavailableDetail =
    "No record for this stage has been published for this contract. Unavailable means undocumented in the published records, not that the stage did not happen.";
  const paymentDates = input.payments
    .map((p) => p.paymentDate)
    .filter((d): d is string => Boolean(d))
    .sort();
  const tenderingDetail = input.tender
    ? [
        "Tender record published",
        input.tender.method ? `method ${input.tender.method}` : null,
        input.tender.status ? `status ${input.tender.status}` : null,
        input.tender.closeDate ? `closed ${input.tender.closeDate.slice(0, 10)}` : null,
      ]
        .filter(Boolean)
        .join(", ")
    : unavailableDetail;
  const contractingDocumented =
    Boolean(input.periodStart || input.periodEnd) || input.amendmentCount > 0;
  const contractingDetail = contractingDocumented
    ? [
        input.periodStart || input.periodEnd
          ? `Contract period ${periodLabel(input.periodStart, input.periodEnd)}`
          : null,
        input.amendmentCount > 0
          ? `${input.amendmentCount} published amendment${input.amendmentCount === 1 ? "" : "s"}`
          : null,
      ]
        .filter(Boolean)
        .join("; ")
    : unavailableDetail;
  const implementationDetails: string[] = [];
  if (input.payments.length > 0) {
    implementationDetails.push(
      `${input.payments.length} published payment${input.payments.length === 1 ? "" : "s"}`,
    );
  }
  if (input.hasRelatedProject) {
    implementationDetails.push("related project published");
  }
  return [
    {
      key: "PLANNING",
      label: "Planning",
      status: "UNAVAILABLE",
      detail:
        "No planning-stage record (such as a procurement plan entry) has been published for this contract in the source data.",
      date: null,
      amount: null,
      currency: input.currency,
    },
    {
      key: "TENDERING",
      label: "Tendering",
      status: input.tender ? "DOCUMENTED" : "UNAVAILABLE",
      detail: tenderingDetail,
      date: input.tender?.publishedDate ?? null,
      amount: null,
      currency: input.currency,
    },
    {
      key: "AWARD",
      label: "Award",
      status: input.awardDate || input.awardValue ? "DOCUMENTED" : "UNAVAILABLE",
      detail:
        input.awardDate || input.awardValue
          ? "Award documented in the contract record"
          : unavailableDetail,
      date: input.awardDate,
      amount: input.awardValue,
      currency: input.currency,
    },
    {
      key: "CONTRACTING",
      label: "Contracting",
      status: contractingDocumented ? "DOCUMENTED" : "UNAVAILABLE",
      detail: contractingDetail,
      date: input.periodStart ?? input.earliestAmendmentDate,
      amount: null,
      currency: input.currency,
    },
    {
      key: "IMPLEMENTATION",
      label: "Implementation",
      status: implementationDetails.length > 0 ? "DOCUMENTED" : "UNAVAILABLE",
      detail:
        implementationDetails.length > 0
          ? `Implementation evidence published: ${implementationDetails.join("; ")}`
          : unavailableDetail,
      date: paymentDates[paymentDates.length - 1] ?? null,
      amount: sumDecimalStrings(input.payments.map((p) => p.amount)),
      currency: input.currency,
    },
  ];
}

/** Group a contractor's awards by procuring (contracting) institution. */
export function groupContractorAwardsByInstitution(
  awards: Array<{
    procuringEntity: { id: string; name: string; slug: string };
    awardValue: string | null;
    currency: string;
  }>,
): ContractorInstitutionSummary[] {
  const byInstitution = new Map<string, ContractorInstitutionSummary & { values: string[] }>();
  for (const award of awards) {
    const existing = byInstitution.get(award.procuringEntity.id) ?? {
      institution: award.procuringEntity,
      awardCount: 0,
      documentedAwardCount: 0,
      documentedValue: null,
      currency: award.currency,
      values: [] as string[],
    };
    existing.awardCount += 1;
    if (award.awardValue !== null) {
      existing.documentedAwardCount += 1;
      existing.values.push(award.awardValue);
    }
    byInstitution.set(award.procuringEntity.id, existing);
  }
  return [...byInstitution.values()]
    .map(({ values, ...summary }) => ({
      ...summary,
      documentedValue: sumDecimalStrings(values),
    }))
    .sort((a, b) => {
      const aValue = a.documentedValue ? Number(a.documentedValue) : -1;
      const bValue = b.documentedValue ? Number(b.documentedValue) : -1;
      if (bValue !== aValue) return bValue - aValue;
      return a.institution.name.localeCompare(b.institution.name);
    });
}

/** Documented award totals per currency for a contractor. */
export function contractorCurrencyTotals(
  awards: Array<{ awardValue: string | null; currency: string }>,
): ContractorCurrencyTotal[] {
  const currencies = [...new Set(awards.map((a) => a.currency))].sort();
  return currencies.map((currency) => {
    const inCurrency = awards.filter((a) => a.currency === currency);
    return {
      currency,
      amount: sumDecimalStrings(inCurrency.map((a) => a.awardValue)),
      documentedAwardCount: inCurrency.filter((a) => a.awardValue !== null).length,
    };
  });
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
