/**
 * Shared contracts for the Stage 6 public discovery shell: the national
 * statistics behind the homepage, accountability insights, boundary
 * GeoJSON metadata, project map pins and the representatives finder.
 *
 * Every figure carries its year, reporting period, record count and
 * source coverage next to the number (blueprint Section 4.2). A null
 * amount means nothing has been published for that measure yet, never
 * zero. The API serialises Decimal values as strings.
 */

export interface CoverageStat {
  key: string;
  label: string;
  /** Money amount as a decimal string, or a count formatted by key. */
  value: string | number | null;
  currency: string;
  /** Fiscal or calendar year the figure describes, when known. */
  year: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  recordCount: number;
  sourceName: string | null;
  /** Plain-language coverage line shown next to the number. */
  coverageNote: string;
  /** Filtered records behind the statistic (Section 7.7 rule 1). */
  href: string;
}

export interface NationalStatistics {
  generatedAt: string;
  items: CoverageStat[];
  approvedFederalBudget: CoverageStat;
  documentedContractAwards: CoverageStat;
  faacAllocations: CoverageStat;
  trackedProjects: CoverageStat;
  completedProjects: CoverageStat;
  projectsAwaitingVerification: CoverageStat;
}

export interface InsightItem {
  label: string;
  /** Decimal string for money values, count for plain numbers. */
  value: string | number;
  currency?: string;
  href?: string;
  note?: string;
}

export interface AccountabilityInsight {
  key: string;
  title: string;
  description: string;
  period: string;
  source: string;
  coverageNote: string;
  items: InsightItem[];
  href: string;
}

export interface BoundaryFeatureProperties {
  kind: "STATE" | "LGA";
  /** State slug, or LGA slug unique within its state. */
  slug: string;
  name: string;
  stateSlug: string | null;
  stateName: string | null;
  sourceCode: string;
  /** True when a real PostGIS polygon is loaded for this unit. */
  boundaryLoaded: boolean;
  centroid: { lng: number; lat: number } | null;
}

export interface BoundaryCollectionMeta {
  kind: "STATE" | "LGA";
  total: number;
  loaded: number;
  missingNotice: string | null;
  licenceNote: string;
  source: string;
}

export type BoundaryFeature = {
  type: "Feature";
  id: string;
  properties: BoundaryFeatureProperties;
  geometry: { type: string; coordinates: unknown } | null;
};

export interface BoundaryCollection {
  type: "FeatureCollection";
  features: BoundaryFeature[];
  meta: BoundaryCollectionMeta;
}

export interface ProjectPin {
  projectSlug: string;
  title: string;
  lng: number;
  lat: number;
  /** EXACT uses the stored point; LGA_CENTROID falls back to the LGA centre. */
  coordinateKind: "EXACT" | "LGA_CENTROID" | "STATE_CENTROID";
  stateName: string | null;
  lgaName: string | null;
  href: string;
}

export type RepresentativeSlotKey =
  | "PRESIDENT"
  | "VICE_PRESIDENT"
  | "GOVERNOR"
  | "DEPUTY_GOVERNOR"
  | "SENATOR"
  | "HOUSE_MEMBER"
  | "STATE_ASSEMBLY_MEMBER"
  | "LGA_CHAIRMAN"
  | "WARD_COUNCILLOR"
  | "ADMINISTRATOR";

export interface RepresentativeResult {
  fullName: string;
  slug: string;
  officeTitle: string;
  institution: { id: string; name: string; slug: string } | null;
  constituency: { id: string; name: string; slug: string; kind: string } | null;
  party: { name: string; abbreviation: string | null } | null;
  tier: string;
  isCurrent: boolean;
  tenureStart: string;
  verificationStatus: string;
  /** Full profile route for this official. */
  href: string;
}

export interface RepresentativeSlot {
  slot: RepresentativeSlotKey;
  label: string;
  results: RepresentativeResult[];
  /** Shown when the slot has no verified record yet. */
  emptyNotice: string | null;
}

/** One of the eight finder levels (Section 19.5), grouping one or two slots. */
export interface RepresentativeLevel {
  key: string;
  label: string;
  slots: RepresentativeSlot[];
}

export interface RepresentativesResponse {
  state: { name: string; slug: string; code: string } | null;
  lga: { name: string; slug: string; sourceCode: string } | null;
  ward: { name: string; slug: string } | null;
  slots: RepresentativeSlot[];
  /** The eight Section 19.5 levels grouping the ten slots (president and vice president share the federal executive level, governor and deputy governor share the state executive level). */
  levels: RepresentativeLevel[];
  searchedAt: string;
}

/** Monthly FAAC series point used by the LGA allocations chart. */
export interface MonthlyAllocationPoint {
  /** YYYY-MM period key. */
  month: string;
  label: string;
  amount: string;
  currency: string;
  recordCount: number;
}
