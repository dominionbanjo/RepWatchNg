import {
  TRANSPARENCY_INDEX_DISCLAIMER,
  TRANSPARENCY_INDEX_METHOD,
  TRANSPARENCY_INDEX_WEIGHTS,
  type TransparencyComponentKey,
} from "@repwatch/shared";

/**
 * Pure Transparency Index scoring (Stage 12, Section 11 closing note).
 * The index measures published information only. It never measures
 * corruption or effectiveness, and below the coverage floor it publishes
 * no overall score at all, only the component counts so the gap is
 * visible. Service code gathers evidence per jurisdiction; everything
 * below is deterministic and unit tested without a database.
 */

export interface TransparencyEvidence {
  componentKey: TransparencyComponentKey;
  recordCount: number;
  periodStart: string | null;
  periodEnd: string | null;
  /** Distinct fiscal years, or distinct months for allocation information. */
  distinctPeriods: number;
  /** Newest evidence date RepWatch holds for this component. */
  latestEvidenceAt: string | null;
  sourceCount: number;
}

export interface TransparencyComponentScore extends TransparencyEvidence {
  label: string;
  weightPercent: number;
  scorePercent: number;
  scoringNote: string;
}

export interface TransparencyIndexResult {
  jurisdictionType: string;
  jurisdictionSlug: string;
  jurisdictionName: string;
  measures: string;
  disclaimer: string;
  method: string;
  weights: Array<{ key: TransparencyComponentKey; label: string; weightPercent: number }>;
  components: TransparencyComponentScore[];
  /** Null when coverage is too poor to score fairly. */
  scorePercent: number | null;
  scoreWithheldReason: string | null;
  coverageFloor: {
    met: boolean;
    /** Components with at least one evidence record. */
    componentsWithEvidence: string[];
    /** Components with evidence in at least two distinct periods. */
    componentsWithDepth: string[];
    rule: string;
  };
  generatedAt: string;
}

const COVERAGE_FLOOR_RULE =
  "An overall score is published only when every one of the six components has at least one evidence record and at least three components have evidence in two or more distinct periods. Below that floor the component scores and counts are shown and the overall score stays null.";

function depthScore(componentKey: TransparencyComponentKey, recordCount: number, distinctPeriods: number): number {
  if (recordCount <= 0) return 0;
  if (componentKey === "allocationInformation") {
    if (distinctPeriods >= 12) return 100;
    if (distinctPeriods >= 6) return 75;
    if (distinctPeriods >= 3) return 50;
    return 25;
  }
  if (distinctPeriods >= 3) return 100;
  if (distinctPeriods === 2) return 65;
  return 35;
}

function timelinessScore(evidence: TransparencyEvidence, nowIso: string): { score: number; note: string } {
  if (evidence.recordCount <= 0) return { score: 0, note: "No evidence records, so timeliness scores 0." };
  const periodEnd = evidence.periodEnd ? Date.parse(evidence.periodEnd) : NaN;
  const latest = evidence.latestEvidenceAt ? Date.parse(evidence.latestEvidenceAt) : NaN;
  const now = Date.parse(nowIso);
  // Lag is how long after its reporting period the newest evidence
  // arrived in RepWatch, and how stale that period is at read time.
  // The larger of the two gaps is the honest timeliness signal available
  // from published records alone.
  const lagDays = Number.isFinite(periodEnd) && Number.isFinite(latest) ? Math.max(0, (latest - periodEnd) / 86_400_000) : null;
  const stalenessDays = Number.isFinite(periodEnd) && Number.isFinite(now) ? Math.max(0, (now - periodEnd) / 86_400_000) : null;
  const worst = Math.max(lagDays ?? 0, stalenessDays ?? 0);
  if (worst <= 90) return { score: 100, note: "Newest evidence is within 90 days of its reporting period." };
  if (worst <= 180) return { score: 80, note: "Newest evidence is within 180 days of its reporting period." };
  if (worst <= 365) return { score: 55, note: "Newest evidence is within a year of its reporting period." };
  if (worst <= 730) return { score: 30, note: "Newest evidence is more than a year behind its reporting period." };
  return { score: 10, note: "Newest evidence is more than two years behind its reporting period." };
}

export function scoreTransparencyComponent(evidence: TransparencyEvidence, nowIso: string): TransparencyComponentScore {
  const weight = TRANSPARENCY_INDEX_WEIGHTS.find((item) => item.key === evidence.componentKey);
  if (!weight) throw new Error(`unknown transparency component: ${evidence.componentKey}`);
  if (evidence.componentKey === "timeliness") {
    const { score, note } = timelinessScore(evidence, nowIso);
    return { ...evidence, label: weight.label, weightPercent: weight.weightPercent, scorePercent: score, scoringNote: note };
  }
  const score = depthScore(evidence.componentKey, evidence.recordCount, evidence.distinctPeriods);
  const note =
    evidence.recordCount <= 0
      ? "No records published in RepWatch for this component."
      : evidence.componentKey === "allocationInformation"
        ? `Allocation months published: ${evidence.distinctPeriods}. Twelve or more months score 100, six or more 75, three or more 50, fewer 25.`
        : `Reporting years with published records: ${evidence.distinctPeriods}. Three or more years score 100, two years 65, one year 35.`;
  return { ...evidence, label: weight.label, weightPercent: weight.weightPercent, scorePercent: score, scoringNote: note };
}

export function computeTransparencyIndex(args: {
  jurisdictionType: string;
  jurisdictionSlug: string;
  jurisdictionName: string;
  evidence: TransparencyEvidence[];
  nowIso: string;
}): TransparencyIndexResult {
  const byKey = new Map(args.evidence.map((item) => [item.componentKey, item]));
  const components = TRANSPARENCY_INDEX_WEIGHTS.map((weight) => {
    const evidence =
      byKey.get(weight.key) ??
      ({
        componentKey: weight.key,
        recordCount: 0,
        periodStart: null,
        periodEnd: null,
        distinctPeriods: 0,
        latestEvidenceAt: null,
        sourceCount: 0,
      } satisfies TransparencyEvidence);
    return scoreTransparencyComponent(evidence, args.nowIso);
  });

  const componentsWithEvidence = components.filter((c) => c.recordCount > 0).map((c) => c.componentKey);
  const componentsWithDepth = components
    .filter((c) => c.componentKey !== "timeliness" && c.recordCount > 0 && c.distinctPeriods >= 2)
    .map((c) => c.componentKey);
  const met = componentsWithEvidence.length === TRANSPARENCY_INDEX_WEIGHTS.length && componentsWithDepth.length >= 3;

  let scorePercent: number | null = null;
  let scoreWithheldReason: string | null = null;
  if (met) {
    const total = components.reduce((sum, c) => sum + (c.scorePercent * c.weightPercent) / 100, 0);
    scorePercent = Math.round(total * 10) / 10;
  } else {
    const missing = TRANSPARENCY_INDEX_WEIGHTS.map((w) => w.key).filter((key) => !componentsWithEvidence.includes(key));
    scoreWithheldReason =
      missing.length > 0
        ? `No overall score: no published evidence for ${missing.join(", ")}. Component counts are shown so the gap is explicit.`
        : `No overall score: fewer than three components have evidence in two or more distinct periods (${componentsWithDepth.join(", ") || "none"}). Coverage is too thin to score fairly.`;
  }

  return {
    jurisdictionType: args.jurisdictionType,
    jurisdictionSlug: args.jurisdictionSlug,
    jurisdictionName: args.jurisdictionName,
    measures: "published information only",
    disclaimer: TRANSPARENCY_INDEX_DISCLAIMER,
    method: TRANSPARENCY_INDEX_METHOD,
    weights: TRANSPARENCY_INDEX_WEIGHTS.map((w) => ({ key: w.key, label: w.label, weightPercent: w.weightPercent })),
    components,
    scorePercent,
    scoreWithheldReason,
    coverageFloor: {
      met,
      componentsWithEvidence,
      componentsWithDepth,
      rule: COVERAGE_FLOOR_RULE,
    },
    generatedAt: args.nowIso,
  };
}

/** Evidence summary from plain dated rows, used by the service layer. */
export function evidenceFromRows(args: {
  componentKey: TransparencyComponentKey;
  rows: Array<{ periodKey: string | null; periodStart: string | null; periodEnd: string | null; latestAt: string | null; sourceSlug: string | null }>;
}): TransparencyEvidence {
  const periods = new Set<string>();
  const sources = new Set<string>();
  let periodStart: string | null = null;
  let periodEnd: string | null = null;
  let latestEvidenceAt: string | null = null;
  for (const row of args.rows) {
    if (row.periodKey) periods.add(row.periodKey);
    if (row.sourceSlug) sources.add(row.sourceSlug);
    if (row.periodStart && (!periodStart || row.periodStart < periodStart)) periodStart = row.periodStart;
    if (row.periodEnd && (!periodEnd || row.periodEnd > periodEnd)) periodEnd = row.periodEnd;
    if (row.latestAt && (!latestEvidenceAt || row.latestAt > latestEvidenceAt)) latestEvidenceAt = row.latestAt;
  }
  return {
    componentKey: args.componentKey,
    recordCount: args.rows.length,
    periodStart,
    periodEnd,
    distinctPeriods: periods.size,
    latestEvidenceAt,
    sourceCount: sources.size,
  };
}
