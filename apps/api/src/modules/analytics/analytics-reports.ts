import type { ReportCoverage, ReportSourceCoverage } from "@repwatch/shared";
import { sumDecimalStrings } from "../finance/money-stages.service";

/**
 * Pure report builders for the Section 11 analytics reports (Stage 12).
 * Each builder turns plain published rows into the report data shape and
 * sums money only within its own stage: proposed, approved, revised,
 * released, expenditure and awarded are never added together. A stage
 * with no published amount in a group stays null (unknown), never zero.
 * The service layer owns database reads and coverage assembly; builders
 * stay deterministic so the acceptance rules are unit testable offline.
 */

export type MoneyString = string | null;

export interface BudgetTrendRow {
  fiscalYear: number;
  tier: string;
  stateName: string | null;
  stateSlug: string | null;
  institutionName: string;
  proposedAmount: MoneyString;
  approvedAmount: MoneyString;
  revisedAmount: MoneyString;
}

export interface BudgetTrendPoint {
  fiscalYear: number;
  proposedAmount: MoneyString;
  approvedAmount: MoneyString;
  revisedAmount: MoneyString;
  lineCount: number;
}

export function buildBudgetTrends(rows: BudgetTrendRow[]): BudgetTrendPoint[] {
  const byYear = new Map<number, BudgetTrendRow[]>();
  for (const row of rows) {
    const list = byYear.get(row.fiscalYear) ?? [];
    list.push(row);
    byYear.set(row.fiscalYear, list);
  }
  return [...byYear.entries()]
    .sort(([a], [b]) => a - b)
    .map(([fiscalYear, group]) => ({
      fiscalYear,
      proposedAmount: sumDecimalStrings(group.map((r) => r.proposedAmount)),
      approvedAmount: sumDecimalStrings(group.map((r) => r.approvedAmount)),
      revisedAmount: sumDecimalStrings(group.map((r) => r.revisedAmount)),
      lineCount: group.length,
    }));
}

export interface StateBudgetTrendRow extends BudgetTrendPoint {
  stateName: string | null;
  stateSlug: string | null;
}

export function buildStateBudgetTrends(
  rows: BudgetTrendRow[],
  knownStates: Array<{ name: string; slug: string }>,
): { states: Array<{ stateName: string; stateSlug: string; series: BudgetTrendPoint[]; hasPublishedBudget: boolean; gapNote: string | null }> } {
  const states = knownStates.map((state) => {
    const series = buildBudgetTrends(rows.filter((r) => r.stateSlug === state.slug || r.stateName === state.name));
    return {
      stateName: state.name,
      stateSlug: state.slug,
      series,
      hasPublishedBudget: series.length > 0,
      gapNote:
        series.length > 0
          ? null
          : `No published state budget for ${state.name} is held in RepWatch yet. This state stays listed so the gap is explicit; later imports will appear here with their years and amounts.`,
    };
  });
  return { states };
}

export interface FaacRow {
  tier: string;
  stateName: string | null;
  lgaName: string | null;
  amount: MoneyString;
  periodStart: string;
  periodEnd: string;
}

export function monthKeyOf(periodStart: string): string {
  return periodStart.slice(0, 7);
}

export function buildMonthlyFaacDistribution(rows: FaacRow[]) {
  const byMonthTier = new Map<string, FaacRow[]>();
  for (const row of rows) {
    const key = `${monthKeyOf(row.periodStart)}|${row.tier}`;
    const list = byMonthTier.get(key) ?? [];
    list.push(row);
    byMonthTier.set(key, list);
  }
  const points = [...byMonthTier.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, group]) => {
      const [month, tier] = key.split("|");
      return {
        month,
        tier,
        amount: sumDecimalStrings(group.map((r) => r.amount)),
        currency: "NGN",
        recordCount: group.length,
        periodStart: group.reduce((min, r) => (r.periodStart < min ? r.periodStart : min), group[0].periodStart),
        periodEnd: group.reduce((max, r) => (r.periodEnd > max ? r.periodEnd : max), group[0].periodEnd),
      };
    });
  return {
    label: "FAAC allocation (intergovernmental transfer for the tier and period shown), not a project budget",
    points,
    months: [...new Set(points.map((p) => p.month))].sort(),
  };
}

export function buildLgaComparisons(
  rows: FaacRow[],
  knownLgas: Array<{ stateName: string; stateSlug: string; lgaName: string; lgaSlug: string }>,
) {
  const local = rows.filter((r) => r.tier === "LOCAL");
  const byKey = new Map<string, FaacRow[]>();
  for (const row of local) {
    const key = `${row.stateName ?? ""}|${row.lgaName ?? ""}`;
    const list = byKey.get(key) ?? [];
    list.push(row);
    byKey.set(key, list);
  }
  const comparisons = knownLgas.map((lga) => {
    const group = byKey.get(`${lga.stateName}|${lga.lgaName}`) ?? [];
    return {
      stateName: lga.stateName,
      stateSlug: lga.stateSlug,
      lgaName: lga.lgaName,
      lgaSlug: lga.lgaSlug,
      allocationRecordCount: group.length,
      allocationTotal: sumDecimalStrings(group.map((r) => r.amount)),
      hasFaacHistory: group.length > 0,
      gapNote:
        group.length > 0
          ? null
          : `No FAAC allocation history has been published for ${lga.lgaName} yet. Nothing is shown as zero.`,
    };
  });
  const covered = comparisons.filter((c) => c.hasFaacHistory).length;
  return {
    comparisons,
    summary: {
      totalLgas: comparisons.length,
      coveredLgas: covered,
      gapLgas: comparisons.length - covered,
      coverageNote: `FAAC history is published for ${covered} of ${comparisons.length} LGAs in RepWatch. LGAs without published history are listed as gaps.`,
    },
  };
}

export interface CapitalRow {
  fiscalYear: number;
  kind: "CAPITAL" | "RECURRENT" | null;
  amount: MoneyString;
  periodStart: string | null;
}

export function buildCapitalExpenditureTrends(rows: CapitalRow[]) {
  const byYear = new Map<number, CapitalRow[]>();
  for (const row of rows) {
    const list = byYear.get(row.fiscalYear) ?? [];
    list.push(row);
    byYear.set(row.fiscalYear, list);
  }
  return [...byYear.entries()]
    .sort(([a], [b]) => a - b)
    .map(([fiscalYear, group]) => ({
      fiscalYear,
      capitalAmount: sumDecimalStrings(group.filter((r) => r.kind === "CAPITAL").map((r) => r.amount)),
      recurrentAmount: sumDecimalStrings(group.filter((r) => r.kind === "RECURRENT").map((r) => r.amount)),
      unknownKindAmount: sumDecimalStrings(group.filter((r) => r.kind === null).map((r) => r.amount)),
      recordCount: group.length,
      capitalRecordCount: group.filter((r) => r.kind === "CAPITAL").length,
      recurrentRecordCount: group.filter((r) => r.kind === "RECURRENT").length,
      unknownKindRecordCount: group.filter((r) => r.kind === null).length,
    }));
}

export interface ContractRow {
  awardDate: string | null;
  awardValue: MoneyString;
  procuringEntityName: string;
  contractorName: string | null;
  category: string | null;
}

function groupSum(
  rows: ContractRow[],
  keyOf: (row: ContractRow) => string,
): Array<{ key: string; awardCount: number; awardsWithValue: number; awardsWithoutValue: number; totalAwardValue: MoneyString }> {
  const groups = new Map<string, ContractRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([key, group]) => ({
      key,
      awardCount: group.length,
      awardsWithValue: group.filter((r) => r.awardValue !== null).length,
      awardsWithoutValue: group.filter((r) => r.awardValue === null).length,
      totalAwardValue: sumDecimalStrings(group.map((r) => r.awardValue)),
    }))
    .sort((a, b) => {
      const av = a.totalAwardValue ? Number(a.totalAwardValue) : -1;
      const bv = b.totalAwardValue ? Number(b.totalAwardValue) : -1;
      return bv - av || b.awardCount - a.awardCount || a.key.localeCompare(b.key);
    });
}

export function buildContractAwardDistributions(rows: ContractRow[], nowIso?: string) {
  void nowIso;
  const byYear = groupSum(rows, (r) => (r.awardDate ? String(new Date(r.awardDate).getUTCFullYear()) : "No award date published"));
  const byProcuringEntity = groupSum(rows, (r) => r.procuringEntityName || "No procuring entity named");
  const byCategory = groupSum(rows, (r) => r.category ?? "No category published");
  return {
    byYear,
    byProcuringEntity,
    byCategory,
    totals: {
      awardCount: rows.length,
      awardsWithValue: rows.filter((r) => r.awardValue !== null).length,
      awardsWithoutValue: rows.filter((r) => r.awardValue === null).length,
      totalAwardValue: sumDecimalStrings(rows.map((r) => r.awardValue)),
      note: "Award values are documented awards only. Awards with no published value stay counted and are never treated as zero value.",
    },
  };
}

export const CONTRACTOR_CONCENTRATION_NOTE =
  "This report counts documented awards only. Having several awards, or a large share of documented award value, is not evidence of wrongdoing, favouritism or poor value. Awards with no published value are counted separately and never treated as zero.";

export function buildContractorConcentration(rows: ContractRow[]) {
  const total = sumDecimalStrings(rows.map((r) => r.awardValue));
  const totalNumber = total ? Number(total) : null;
  const contractors = groupSum(rows.filter((r) => r.contractorName), (r) => r.contractorName as string).map((group) => ({
    contractorName: group.key,
    awardCount: group.awardCount,
    awardsWithValue: group.awardsWithValue,
    awardsWithoutValue: group.awardsWithoutValue,
    totalAwardValue: group.totalAwardValue,
    sharePercent:
      totalNumber && group.totalAwardValue ? Math.round((Number(group.totalAwardValue) / totalNumber) * 10000) / 100 : null,
  }));
  return {
    contractors,
    unnamedAwardCount: rows.filter((r) => !r.contractorName).length,
    totalDocumentedAwardValue: total,
    note: CONTRACTOR_CONCENTRATION_NOTE,
  };
}

export interface ProjectRow {
  status: string;
  tier: string;
  budgetYear: number | null;
  expectedCompletionDate: string | null;
  actualCompletionDate: string | null;
  constituencyName: string | null;
  stateName: string | null;
}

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

export function buildProjectDeliveryPerformance(rows: ProjectRow[], nowIso: string) {
  const byStatus = PROJECT_STATUSES.map((status) => ({
    status,
    count: rows.filter((r) => r.status === status).length,
  }));
  const other = rows.filter((r) => !PROJECT_STATUSES.includes(r.status as never)).length;
  const completed = rows.filter((r) => r.status === "COMPLETED").length;
  const overdueExpected = rows.filter(
    (r) =>
      r.expectedCompletionDate &&
      r.expectedCompletionDate < nowIso &&
      r.status !== "COMPLETED" &&
      r.status !== "ABANDONED",
  ).length;
  return {
    trackedProjects: rows.length,
    byStatus,
    unrecognisedStatusCount: other,
    completedProjects: completed,
    projectsAwaitingVerification: rows.filter((r) => r.status === "UNVERIFIED").length,
    overdueExpectedCompletions: overdueExpected,
    notes: [
      "Overdue counts only projects with a published expected completion date in the past that are not recorded completed or abandoned. A stale update alone never marks a project abandoned.",
      rows.length > 0
        ? `Completed share of tracked projects in these records: ${Math.round((completed / rows.length) * 1000) / 10} percent (${completed} of ${rows.length}).`
        : "No projects are held in RepWatch yet, so no delivery figures can be shown.",
    ],
  };
}

export interface InstitutionSpendingRow {
  institutionName: string;
  tier: string;
  fiscalYear: number;
  approvedAmount: MoneyString;
  releasedAmount: MoneyString;
  expenditureAmount: MoneyString;
}

export function buildInstitutionSpending(rows: InstitutionSpendingRow[]) {
  const groups = new Map<string, InstitutionSpendingRow[]>();
  for (const row of rows) {
    const key = `${row.institutionName}|${row.tier}|${row.fiscalYear}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return [...groups.values()]
    .map((group) => ({
      institutionName: group[0].institutionName,
      tier: group[0].tier,
      fiscalYear: group[0].fiscalYear,
      approvedAmount: sumDecimalStrings(group.map((r) => r.approvedAmount)),
      releasedAmount: sumDecimalStrings(group.map((r) => r.releasedAmount)),
      expenditureAmount: sumDecimalStrings(group.map((r) => r.expenditureAmount)),
      lineCount: group.length,
      note: "Approved, released and expenditure are separate stages. A null stage means nothing was published for that stage, not that spending was zero.",
    }))
    .sort((a, b) => a.institutionName.localeCompare(b.institutionName) || a.fiscalYear - b.fiscalYear);
}

export function buildConstituencyTracking(rows: ProjectRow[]) {
  const groups = new Map<string, ProjectRow[]>();
  for (const row of rows) {
    const key = row.constituencyName ?? "No constituency named";
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([constituencyName, group]) => ({
      constituencyName,
      projectCount: group.length,
      byStatus: PROJECT_STATUSES.map((status) => ({
        status,
        count: group.filter((r) => r.status === status).length,
      })).filter((entry) => entry.count > 0),
      states: [...new Set(group.map((r) => r.stateName).filter((v): v is string => Boolean(v)))].sort(),
      note:
        constituencyName === "No constituency named"
          ? "These projects name no constituency in the published records. They are counted here so they are not hidden or assigned by guesswork."
          : null,
    }))
    .sort((a, b) => b.projectCount - a.projectCount || a.constituencyName.localeCompare(b.constituencyName));
}

export interface HistoricalYearRow {
  fiscalYear: number;
  stateName: string | null;
  approvedAmount: MoneyString;
  awardValue: MoneyString;
  projectCount: number;
}

export interface AdministrationTenureRow {
  stateName: string;
  officeHolderName: string;
  startDate: string;
  endDate: string | null;
}

export function buildHistoricalAdministrationComparisons(
  rows: HistoricalYearRow[],
  tenures: AdministrationTenureRow[],
) {
  return [...rows]
    .sort((a, b) => a.fiscalYear - b.fiscalYear || (a.stateName ?? "").localeCompare(b.stateName ?? ""))
    .map((row) => {
      const yearStart = `${row.fiscalYear}-01-01T00:00:00.000Z`;
      const yearEnd = `${row.fiscalYear}-12-31T23:59:59.999Z`;
      const holders = tenures
        .filter(
          (t) =>
            t.stateName === (row.stateName ?? "") &&
            t.startDate <= yearEnd &&
            (t.endDate === null || t.endDate >= yearStart),
        )
        .map((t) => t.officeHolderName);
      return {
        fiscalYear: row.fiscalYear,
        stateName: row.stateName,
        approvedAmount: row.approvedAmount,
        awardValue: row.awardValue,
        projectCount: row.projectCount,
        administrationsInOffice: holders.length > 0 ? holders : null,
        administrationNote:
          holders.length > 0
            ? null
            : "No published tenure for this state and year is held in RepWatch, so no administration is named for this year. Nothing is guessed from the year alone.",
      };
    });
}

export interface StateAvailabilityInput {
  stateName: string;
  stateSlug: string;
  budgets: { recordCount: number; years: number[] };
  allocations: { recordCount: number; months: string[] };
  contracts: { recordCount: number; years: number[] };
  projects: { recordCount: number; years: number[] };
}

export function buildDataAvailabilityScorecards(inputs: StateAvailabilityInput[]) {
  const scorecards = inputs.map((input) => {
    const gaps: string[] = [];
    if (input.budgets.recordCount === 0) gaps.push("No published budgets");
    if (input.allocations.recordCount === 0) gaps.push("No FAAC allocation information");
    if (input.contracts.recordCount === 0) gaps.push("No procurement records");
    if (input.projects.recordCount === 0) gaps.push("No project data");
    return {
      ...input,
      hasAnyData: gaps.length < 4,
      gaps,
      coverageNote:
        gaps.length === 4
          ? `No budget, allocation, contract or project records for ${input.stateName} are held in RepWatch yet. This scorecard shows the gap explicitly.`
          : `Counts cover records RepWatch holds only. They do not claim the full published record of ${input.stateName}.`,
    };
  });
  return {
    scorecards,
    summary: {
      states: scorecards.length,
      statesWithAnyData: scorecards.filter((s) => s.hasAnyData).length,
      statesWithNoData: scorecards.filter((s) => !s.hasAnyData).length,
    },
  };
}

/**
 * Coverage assembly shared by every report. The acceptance rule lives
 * here in one place: a dataset of 500 records shows 500, its true period
 * and its institutions, with completeness following the expected-count
 * rule, so partial data never implies full coverage.
 */
export function coverageFrom(args: {
  recordCount: number;
  periodStart: string | null;
  periodEnd: string | null;
  institutions: string[];
  states: string[];
  sources: ReportSourceCoverage[];
  expectedCount?: number | null;
  capped?: boolean;
}): ReportCoverage {
  const expectedCount = args.expectedCount ?? null;
  const isComplete = expectedCount !== null && args.recordCount >= expectedCount;
  const institutions = [...new Set(args.institutions)].sort();
  const states = [...new Set(args.states)].sort();
  const base = `Coverage counts the ${args.recordCount} RepWatch record${args.recordCount === 1 ? "" : "s"} behind this report${
    args.periodStart || args.periodEnd
      ? `, covering ${args.periodStart ?? "unknown start"} to ${args.periodEnd ?? "unknown end"}`
      : ", with no reporting period published on the underlying records"
  }, across ${institutions.length} institution${institutions.length === 1 ? "" : "s"} and ${states.length} state${states.length === 1 ? "" : "s"}.`;
  const completeness = isComplete
    ? `A published expected total of ${expectedCount} was met, so this dataset is complete against that total.`
    : expectedCount !== null
      ? `A published expected total of ${expectedCount} has not been met by ${args.recordCount} records, so coverage is partial.`
      : "No published expected total is held for this dataset, so completeness cannot be claimed from these records alone. Treat the counts as what RepWatch holds, not as the full published record.";
  return {
    recordCount: args.recordCount,
    periodStart: args.periodStart,
    periodEnd: args.periodEnd,
    institutionCount: institutions.length,
    institutions,
    stateCount: states.length,
    states,
    sources: args.sources,
    expectedCount,
    isComplete,
    completenessBasis: expectedCount !== null ? "PUBLISHED_EXPECTED_COUNT" : "FETCHED_ONLY",
    note: `${base} ${completeness}${args.capped ? " Reads are capped, so counts may be lower than the full RepWatch holdings; the cap is stated here rather than hidden." : ""}`,
  };
}

export function periodLabel(start: string | null, end: string | null): string {
  if (start && end) return `${start.slice(0, 10)} to ${end.slice(0, 10)}`;
  if (start) return `from ${start.slice(0, 10)}`;
  if (end) return `to ${end.slice(0, 10)}`;
  return "No reporting period published on the underlying records";
}
