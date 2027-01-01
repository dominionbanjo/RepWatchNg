/**
 * Server-side reads for the Stage 6 public pages. The API base comes
 * from NEXT_PUBLIC_API_URL (the only env family the browser may receive).
 * A failed read returns null and pages render an explicit unavailable
 * state instead of pretending figures exist; an empty dataset returns
 * its real empty shape so pages can say "nothing published yet".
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

export function apiUrl(path: string): string {
  return `${apiBase()}${path}`;
}

/** Status-aware variant: lets profile pages render a real 404 for an unknown slug. */
export async function fetchResult<T>(path: string): Promise<{ status: number; data: T | null }> {
  try {
    const response = await fetch(`${apiBase()}${path}`, { cache: "no-store" });
    if (!response.ok) return { status: response.status, data: null };
    return { status: response.status, data: (await response.json()) as T };
  } catch {
    return { status: 0, data: null };
  }
}

export interface StateSummaryView {
  id: string;
  name: string;
  slug: string;
  code: string;
  isFederalCapital: boolean;
  latitude: number | null;
  longitude: number | null;
  lgaCount: number;
  faacRecordCount: number;
  boundaryLoaded: boolean;
  href: string;
}

export interface LgaSummaryView {
  id: string;
  name: string;
  slug: string;
  sourceCode: string;
  state: { id: string; name: string; slug: string; code: string };
  latitude?: number | null;
  longitude?: number | null;
  hasFaacHistory: boolean;
  faacRecordCount: number;
  faacGapNotice?: string | null;
  boundaryLoaded?: boolean;
  href?: string;
}

export interface SourceView {
  name: string;
  slug: string;
  documentName: string | null;
  sourceUrl: string | null;
  publisherName: string | null;
}

export interface ContractView {
  slug: string;
  title: string;
  ocid: string | null;
  institution: { id: string; name: string; slug: string };
  contractor: { id: string; name: string; slug: string } | null;
  awardValue: string | null;
  currency: string;
  awardDate: string | null;
  status: string;
  method: string | null;
  category: string | null;
  state: { name: string; slug: string; code: string } | null;
  lga: { name: string; slug: string; sourceCode: string } | null;
  locationLabel: string | null;
  verificationStatus: string;
  href: string;
  source?: SourceView | null;
}

export interface ProjectView {
  slug: string;
  title: string;
  category: string | null;
  status: string;
  tier: string;
  budgetYear: number | null;
  state: { name: string; slug: string; code: string } | null;
  lga: { name: string; slug: string; sourceCode: string } | null;
  locationLabel: string | null;
  fundingInstitution: { id: string; name: string; slug: string };
  verificationStatus: string;
  updatedAt: string;
  href: string;
  /** Missing-evidence or stale-update note computed server side (Stage 8). */
  statusNote?: string | null;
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

export function projectStatusLabel(status: string): string {
  return status
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export interface TenureView {
  fullName: string;
  slug: string;
  href: string;
  officeTitle: string;
  party: { name: string; abbreviation: string | null } | null;
  institution?: { id: string; name: string; slug: string } | null;
  startDate?: string;
  endDate?: string | null;
  tenureStart?: string;
  tenureEnd?: string | null;
  isCurrent: boolean;
  verificationStatus: string;
}

export interface StateProfileView {
  id: string;
  name: string;
  slug: string;
  code: string;
  isFederalCapital: boolean;
  latitude: number | null;
  longitude: number | null;
  boundaryLoaded: boolean;
  boundaryLicenceNote: string | null;
  lgaCount: number;
  lgasWithFaacHistory: number;
  governorAndAdministration: TenureView[];
  historicalAdministrations: TenureView[];
  assemblyRepresentatives: TenureView[];
  budgetsByYear: Array<{
    id: string;
    fiscalYear: number;
    title: string | null;
    status: string | null;
    institution: { id: string; name: string; slug: string };
    proposedAmount: string | null;
    approvedAmount: string | null;
    revisedAmount: string | null;
    currency: string;
    verificationStatus: string;
    source: SourceView | null;
  }>;
  budgetImplementationByYear: Array<{
    fiscalYear: number;
    releasedAmount: string | null;
    expenditureAmount: string | null;
    coverageNote: string;
  }>;
  faacHistory: {
    yearlyTotals: Array<{ year: number; total: string | null; recordCount: number }>;
    recordCount: number;
    period: string | null;
    coverageNote: string;
    monthlySeries: Array<{ month: string; label: string; amount: string; currency: string; recordCount: number }>;
  };
  procurement: {
    documentedContractCount: number;
    documentedAwardTotal: string | null;
    period: string;
    recentContracts: ContractView[];
    href: string;
  };
  projects: {
    byStatus: Array<{ status: string; count: number }>;
    recentProjects: ProjectView[];
    href: string;
  };
  ministriesAndAgencies: Array<{ id: string; name: string; slug: string; acronym: string | null; type: string; href: string }>;
  lgas: Array<{
    id: string;
    name: string;
    slug: string;
    sourceCode: string;
    latitude: number | null;
    longitude: number | null;
    hasFaacHistory: boolean;
    faacRecordCount: number;
    boundaryLoaded: boolean;
    href: string;
  }>;
  coverageGaps: string[];
}

export interface LgaProfileView {
  id: string;
  name: string;
  slug: string;
  sourceCode: string;
  latitude: number | null;
  longitude: number | null;
  boundaryLoaded: boolean;
  boundaryLicenceNote: string | null;
  wards: Array<{ id: string; name: string; slug: string; sourceCode: string }>;
  state: { id: string; name: string; slug: string; code: string };
  council: { id: string; name: string; slug: string; acronym: string | null; verificationStatus: string; lastVerifiedAt: string | null } | null;
  currentOfficials: Array<{
    fullName: string;
    slug: string;
    officeTitle: string;
    officeKind: string;
    tier: string;
    tenureStart: string;
    tenureEnd: string | null;
    verificationStatus: string;
    lastVerifiedAt: string | null;
  }>;
  leadership: Array<{
    fullName: string;
    slug: string;
    href: string;
    officeTitle: string;
    officeKind: string;
    tier: string;
    tenureStart: string;
    tenureEnd: string | null;
    isCurrent: boolean;
    verificationStatus: string;
  }>;
  hasFaacHistory: boolean;
  faacHistory: Array<{
    id: string;
    tier: string;
    amount: string;
    currency: string;
    periodStart: string;
    periodEnd: string;
    label: string;
    verificationStatus: string;
    institution: { id: string; name: string; slug: string } | null;
    source: SourceView | null;
  }>;
  faacGapNotice: string | null;
  allocationLabel: string;
  budgetsByYear: Array<{
    fiscalYear: number;
    lineCount: number;
    currency: string;
    proposedAmount: string | null;
    approvedAmount: string | null;
    revisedAmount: string | null;
    releasedAmount: string | null;
    expenditureAmount: string | null;
    note: string;
  }>;
  contracts: Array<{
    slug: string;
    title: string;
    href: string;
    institution: { id: string; name: string; slug: string };
    contractor: { id: string; name: string; slug: string } | null;
    awardValue: string | null;
    currency: string;
    awardDate: string | null;
    verificationStatus: string;
  }>;
  projects: Array<{
    slug: string;
    title: string;
    href: string;
    status: string;
    category: string | null;
    budgetYear: number | null;
    fundingInstitution: { id: string; name: string; slug: string };
    verificationStatus: string;
    locations: string[];
  }>;
  documents: Array<{ name: string; documentName: string | null; sourceUrl: string | null; publisherName: string | null; sourceName: string }>;
  publicReports: Array<{ id: string; title: string }>;
  coverageGaps: string[];
}

export interface BudgetStageFigureView {
  stage: string;
  label: string;
  amount: string | null;
  currency: string;
  reportingPeriod:
    | { type: string; fiscalYear?: number | null; start?: string | null; end?: string | null; date?: string | null }
    | string;
}

export interface BudgetLineView {
  id: string;
  href: string;
  item: string;
  description: string;
  budgetCode: string | null;
  category: string | null;
  categoryLabel: string | null;
  economicClassification: string | null;
  projectCode: string | null;
  projectDescription: string | null;
  fundingSource: string | null;
  fiscalYear: number;
  tier: string;
  budget: { id: string; title: string | null; status: string | null; fiscalYear: number; tier: string };
  institution: { id: string; name: string; slug: string; tier: string };
  state: { name: string; slug: string; code: string } | null;
  lga: { name: string; slug: string; sourceCode: string } | null;
  ward: { name: string; slug: string } | null;
  locationLabel: string | null;
  proposedAmount: string | null;
  approvedAmount: string | null;
  revisedAmount: string | null;
  releasedAmount: string | null;
  expenditureAmount: string | null;
  currency: string;
  verificationStatus: string;
  releases: Array<{
    amount: string;
    currency: string;
    releaseDate: string | null;
    periodStart: string | null;
    periodEnd: string | null;
  }>;
  expenditures: Array<{
    amount: string;
    currency: string;
    kind: string | null;
    periodStart: string | null;
    periodEnd: string | null;
  }>;
  contracts: Array<{
    slug: string;
    title: string;
    awardValue: string | null;
    currency: string;
    awardDate: string | null;
    href: string;
  }>;
  projects: Array<{ slug: string; title: string; status: string; href: string }>;
  stages: BudgetStageFigureView[];
  source: SourceView | null;
}

export interface BudgetStageTotalView {
  stage: string;
  label: string;
  amount: string | null;
  currency: string;
  publishedLineCount: number;
}

export interface MoneyIndicatorView {
  key: string;
  label: string;
  amount: string | null;
  currency: string;
  percent: string | null;
  numeratorAmount: string | null;
  denominatorAmount: string | null;
  breakdown: Array<{
    label: string;
    amount: string | null;
    currency: string;
    percent: string | null;
    recordCount: number;
  }>;
  period: string;
  method: string;
  source: string;
  coverageNote: string;
}

export interface BudgetExplorerView {
  data: BudgetLineView[];
  meta: {
    limit: number;
    offset: number;
    total: number;
    returnedCount: number;
    totalsBasedOnCount: number;
    totalsTruncated: boolean;
    currencies: string[];
  };
  totals: BudgetStageTotalView[];
  totalsNote: string;
  indicators: MoneyIndicatorView[];
  facets: {
    categories: Array<{ value: string; label: string }>;
    economicClassifications: string[];
    fundingSources: string[];
  };
}

export interface ContractListView {
  data: ContractView[];
  meta: {
    limit: number;
    offset: number;
    total?: number;
    documentedAwardTotal?: string | null;
    documentedAwardCount?: number;
    awardPeriodStart?: string | null;
    awardPeriodEnd?: string | null;
  };
  facets?: {
    categories: string[];
    methods: string[];
    statuses: string[];
  };
}

export interface ContractorSummaryView {
  id: string;
  slug: string;
  name: string;
  registeredName: string | null;
  verificationStatus: string;
  awardCount: number;
  documentedAwardCount: number;
  totalDocumentedValue: string | null;
  currency: string;
  href: string;
}

export interface ContractorProfileView {
  id: string;
  slug: string;
  name: string;
  registeredName: string | null;
  registrationIdentifier: string | null;
  verificationStatus: string;
  href: string;
  awardCount: number;
  awardsListed?: number;
  awardsTruncated?: boolean;
  documentedAwardCount: number;
  totalDocumentedValue: string | null;
  currency: string;
  currencyTotals: Array<{ currency: string; amount: string | null; documentedAwardCount: number }>;
  period: string;
  institutions: Array<{
    institution: { id: string; name: string; slug: string };
    awardCount: number;
    documentedAwardCount: number;
    documentedValue: string | null;
    currency: string;
  }>;
  awards: ContractView[];
  source: SourceView | null;
  note: string;
}

export interface InstitutionSummaryView {
  id: string;
  name: string;
  slug: string;
  acronym: string | null;
  tier: string;
}

export interface GroupedSearchView {
  query: string;
  total: number;
  engine: "meilisearch" | "database";
  groups: Array<{
    key: string;
    label: string;
    hits: Array<{
      id: string;
      kind: string;
      group: string;
      title: string;
      subtitle: string | null;
      href: string;
      score: number;
      matchQuality: string;
      verificationStatus: string | null;
      sourceName: string | null;
    }>;
  }>;
}

export async function fetchGroupedSearch(query: string): Promise<GroupedSearchView | null> {
  if (!query.trim()) return null;
  return fetchJson<GroupedSearchView>(`/api/v1/search?q=${encodeURIComponent(query.trim())}`);
}

export interface InstitutionProfileView {
  id: string;
  name: string;
  slug: string;
  acronym: string | null;
  type: string | null;
  tier: string;
  state: string | null;
  lga: string | null;
  formerNames: string[];
  counts: { budgets: number; contracts: number; projectsFunded: number; offices: number };
  recentBudgets: Array<{ id: string; budgetYear: number; tier: string; approvedAmount: { value: number | null; currency: string }; href: string }>;
  recentContracts: Array<{ slug: string; title: string; contractAmount: { value: number | null; currency: string }; href: string }>;
  recentProjects: Array<{ slug: string; title: string; status: string; href: string }>;
  verificationStatus: string;
  source: SourceView | null;
  href: string;
}

export function qs(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}
