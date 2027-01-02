import type {
  AnalyticsReportDefinition,
  AnalyticsReportEnvelope,
  ReportCoverage,
} from "@repwatch/shared";

/**
 * Server side reads for the Stage 12 analytics pages. The API base comes
 * from NEXT_PUBLIC_API_URL (the only env family the browser may receive).
 * A failed read returns null and pages render an explicit unavailable
 * state instead of pretending figures exist.
 */

export function apiBase(): string {
  return (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001").replace(/\/$/, "");
}

export async function fetchJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`${apiBase()}${path}`, { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export type ReportEnvelope = AnalyticsReportEnvelope<unknown>;

export interface AnalyticsCatalogue {
  reports: AnalyticsReportDefinition[];
  transparencyIndex: {
    weights: Array<{ key: string; label: string; weightPercent: number }>;
    challengeRoute: string;
  };
}

export interface TransparencyComponentView {
  componentKey: string;
  label: string;
  weightPercent: number;
  scorePercent: number;
  recordCount: number;
  periodStart: string | null;
  periodEnd: string | null;
  distinctPeriods: number;
  latestEvidenceAt: string | null;
  sourceCount: number;
  scoringNote: string;
}

export interface TransparencyJurisdictionView {
  jurisdictionType: string;
  jurisdictionSlug: string;
  jurisdictionName: string;
  measures: string;
  disclaimer: string;
  method: string;
  weights: Array<{ key: string; label: string; weightPercent: number }>;
  components: TransparencyComponentView[];
  scorePercent: number | null;
  scoreWithheldReason: string | null;
  coverageFloor: {
    met: boolean;
    componentsWithEvidence: string[];
    componentsWithDepth: string[];
    rule: string;
  };
  generatedAt: string;
}

export interface TransparencyIndexView {
  measures: string;
  disclaimer: string;
  jurisdictions: TransparencyJurisdictionView[];
  challengeRoute: string;
  generatedAt: string;
}

export interface StateDatasetView {
  dataset: string;
  label: string;
  recordCount: number;
  period: { start: string | null; end: string | null; years: number[] };
  configured: boolean;
  source: {
    slug: string;
    name: string;
    publisherName: string;
    baseUrl: string | null;
    licenceNote: string | null;
    licenceName: string | null;
    updateSchedule: string | null;
    extractionMethod: string;
    connectorKey: string;
    liveFetchEnabled: boolean;
    lastCollectedAt: string | null;
  } | null;
  hasPublishedData: boolean;
  gapNote: string | null;
  wardLevelRecordCount?: number;
}

export interface StateExpansionStateView {
  state: { name: string; slug: string; code: string };
  configured: boolean;
  datasets: StateDatasetView[];
  hasAnyPublishedData: boolean;
}

export interface StateExpansionView {
  configuredStates: string[];
  onboardingNote: string;
  states: StateExpansionStateView[];
  generatedAt: string;
}

export type { ReportCoverage };
