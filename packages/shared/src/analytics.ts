import { z } from "zod";

/**
 * Analytics and Public Information Transparency Index contracts (Stage 12,
 * blueprint Section 11 and FR-21). Every report is an envelope that states
 * its period, its source coverage and its method, so a figure can never be
 * read without the limits of the data behind it. Coverage counts describe
 * the records RepWatch actually holds. They never claim the publisher's
 * full dataset unless a published expected count was met (the same rule the
 * ingestion coverage block already uses).
 */

export const ANALYTICS_REPORT_KEYS = [
  "federal-budget-trends",
  "state-budget-trends",
  "monthly-faac-distribution",
  "lga-comparisons",
  "capital-expenditure-trends",
  "contract-award-distributions",
  "contractor-concentration",
  "project-delivery-performance",
  "institution-spending",
  "constituency-tracking",
  "historical-administration-comparisons",
  "data-availability-scorecards",
] as const;
export type AnalyticsReportKey = (typeof ANALYTICS_REPORT_KEYS)[number];

export interface AnalyticsReportDefinition {
  key: AnalyticsReportKey;
  title: string;
  description: string;
  /** Money stages or record kinds the report reads, kept separate by stage. */
  sourceStages: string[];
}

export const ANALYTICS_REPORTS: AnalyticsReportDefinition[] = [
  {
    key: "federal-budget-trends",
    title: "Federal budget trends",
    description: "Approved and revised federal budget amounts by fiscal year, with proposed amounts where published.",
    sourceStages: ["budget proposed", "budget approved", "budget revised"],
  },
  {
    key: "state-budget-trends",
    title: "State budget trends",
    description: "Approved and revised state budget amounts by state and fiscal year. States with no published budget in RepWatch are listed as gaps, not zeros.",
    sourceStages: ["budget proposed", "budget approved", "budget revised"],
  },
  {
    key: "monthly-faac-distribution",
    title: "Monthly FAAC distribution",
    description: "FAAC allocations by month and tier. Allocations are intergovernmental transfers for the tier and period shown, not project budgets.",
    sourceStages: ["allocation"],
  },
  {
    key: "lga-comparisons",
    title: "LGA comparisons",
    description: "LGA record counts and FAAC allocation totals side by side, with the count of LGAs that have no published history.",
    sourceStages: ["allocation"],
  },
  {
    key: "capital-expenditure-trends",
    title: "Capital expenditure trends",
    description: "Capital expenditure amounts by fiscal year and quarter where published. Recurrent expenditure is reported separately and never added to capital.",
    sourceStages: ["expenditure capital", "expenditure recurrent"],
  },
  {
    key: "contract-award-distributions",
    title: "Contract award distributions",
    description: "Documented contract award values by year, procuring entity and category. Award values are their own stage, separate from tender estimates and payments.",
    sourceStages: ["contract award"],
  },
  {
    key: "contractor-concentration",
    title: "Contractor concentration",
    description: "How documented award value and award counts are distributed across contractors. Holding several awards is not evidence of wrongdoing, and the report says so.",
    sourceStages: ["contract award"],
  },
  {
    key: "project-delivery-performance",
    title: "Project delivery performance",
    description: "Tracked projects by status, with overdue expected completions counted only where an expected completion date was published.",
    sourceStages: ["project status"],
  },
  {
    key: "institution-spending",
    title: "Institution spending",
    description: "Approved amounts, releases and expenditure by institution, each stage kept in its own column. A missing stage stays unknown, never zero.",
    sourceStages: ["budget approved", "release", "expenditure"],
  },
  {
    key: "constituency-tracking",
    title: "Constituency tracking",
    description: "Project counts and statuses by constituency where a project names one. Projects without a constituency are counted in an unassigned group, not hidden.",
    sourceStages: ["project status"],
  },
  {
    key: "historical-administration-comparisons",
    title: "Historical administration comparisons",
    description: "Fiscal year series for budgets, awards and projects, labelled with the governor or administration in office for that state and year only where tenures were published. Years without a published tenure carry no administration label, never a guessed one.",
    sourceStages: ["budget approved", "contract award", "project status"],
  },
  {
    key: "data-availability-scorecards",
    title: "Data availability scorecards",
    description: "Record counts, periods and source coverage per state and per dataset, from day one, so partial data never implies full coverage.",
    sourceStages: ["all published records"],
  },
];

export function analyticsReportByKey(key: string): AnalyticsReportDefinition | null {
  return ANALYTICS_REPORTS.find((report) => report.key === key) ?? null;
}

/** One published source behind a report, with its licence note made visible. */
export interface ReportSourceCoverage {
  slug: string;
  name: string;
  publisherName: string;
  licenceNote: string | null;
  updateSchedule: string | null;
  /** Last import job finish or snapshot date RepWatch holds for this source. */
  lastCollectedAt: string | null;
  recordCount: number;
}

/**
 * Coverage for one report run. recordCount is the number of RepWatch
 * records that fed the report. isComplete follows the ingestion rule: true
 * only when a publisher gave an expected total and it was met. For
 * analytics over published records there is normally no publisher expected
 * total, so isComplete stays false and the note says the figure covers
 * RepWatch records only.
 */
export interface ReportCoverage {
  recordCount: number;
  periodStart: string | null;
  periodEnd: string | null;
  institutionCount: number;
  institutions: string[];
  stateCount: number;
  states: string[];
  sources: ReportSourceCoverage[];
  expectedCount: number | null;
  isComplete: boolean;
  completenessBasis: "PUBLISHED_EXPECTED_COUNT" | "FETCHED_ONLY";
  note: string;
}

export interface AnalyticsReportEnvelope<T> {
  reportKey: AnalyticsReportKey;
  title: string;
  description: string;
  period: { start: string | null; end: string | null; label: string };
  method: string;
  coverage: ReportCoverage;
  generatedAt: string;
  data: T;
}

/*
 * Public Information Transparency Index (Section 11 closing note).
 * The index measures published information only. It never measures
 * corruption, effectiveness or service quality, and a low score means
 * "little was published in the sources RepWatch holds", nothing more.
 */
export const TRANSPARENCY_INDEX_WEIGHTS = [
  { key: "publishedBudgets", label: "Published budgets", weightPercent: 20 },
  { key: "implementationReports", label: "Implementation reports", weightPercent: 20 },
  { key: "procurementRecords", label: "Procurement records", weightPercent: 20 },
  { key: "allocationInformation", label: "Allocation information", weightPercent: 15 },
  { key: "projectData", label: "Project data", weightPercent: 15 },
  { key: "timeliness", label: "Timeliness", weightPercent: 10 },
] as const;
export type TransparencyComponentKey = (typeof TRANSPARENCY_INDEX_WEIGHTS)[number]["key"];

export const TRANSPARENCY_INDEX_DISCLAIMER =
  "This index measures published information only: whether budgets, implementation reports, procurement records, allocation information and project data were published, and how recent they are. It does not measure corruption, effectiveness, value for money or service quality, and a low score only means little was published in the sources RepWatch holds.";

export const TRANSPARENCY_INDEX_METHOD = [
  "Six components carry fixed weights: published budgets 20 percent, implementation reports 20 percent, procurement records 20 percent, allocation information 15 percent, project data 15 percent and timeliness 10 percent.",
  "Each component is scored from evidence RepWatch holds for the jurisdiction: budgets from published budget years, implementation reports from releases and expenditures with periods, procurement records from documented contract awards, allocation information from FAAC allocations, project data from tracked projects, and timeliness from how far behind its reporting period the newest evidence is.",
  "Component scores follow the published rubric in the API response: a budget, implementation, procurement or project component scores 100 with records in three or more reporting years, 65 with two years and 35 with one year; allocation information scores 100 with twelve or more published months, 75 with six or more, 50 with three or more and 25 with fewer; timeliness scores 100 within 90 days of the reporting period and steps down to 10 beyond two years. A component with no evidence scores 0 and is listed with its count of zero records, so the gap stays visible.",
  "No overall score is published when coverage is too poor to score fairly. The floor is: every one of the six components has at least one evidence record, and at least three components have evidence in two or more distinct periods. Below that floor the components and counts are shown and the overall score stays null with the reason stated.",
  "The index is recomputed from published records on every read. A challenge route on the index page lets any reader dispute a component, and challenges are stored for review without changing any score until a moderator publishes a correction.",
].join(" ");

export const transparencyChallengeSchema = z.object({
  jurisdictionType: z.enum(["FEDERAL", "STATE", "LGA"]),
  jurisdictionSlug: z.string().min(1).max(120),
  componentKey: z.enum([
    "publishedBudgets",
    "implementationReports",
    "procurementRecords",
    "allocationInformation",
    "projectData",
    "timeliness",
  ]).optional(),
  message: z.string().min(20).max(4000),
  contactEmail: z.string().email().max(254).optional(),
  supportingUrl: z.string().url().max(2000).optional(),
});
export type TransparencyChallengeBody = z.infer<typeof transparencyChallengeSchema>;

export const analyticsQuerySchema = z.object({
  year: z.coerce.number().int().min(1990).max(2200).optional(),
  state: z.string().min(1).max(120).optional(),
  tier: z.enum(["FEDERAL", "STATE", "LOCAL"]).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});
export type AnalyticsQuery = z.infer<typeof analyticsQuerySchema>;
