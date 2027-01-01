import { z } from "zod";

/**
 * Stage 11 shared contracts for the versioned public API (blueprint
 * Section 10) and grouped global search (Sections 11 and 7.6). These
 * shapes are consumed by both the API and the web app, so the envelope
 * the OpenAPI document describes is the envelope the code builds.
 */

export const PUBLIC_API_VERSION = "1.0.0";
export const PUBLIC_API_BASE_PATH = "/api/v1";

export const PUBLIC_API_LICENCE = {
  name: "Creative Commons Attribution 4.0 International (CC BY 4.0)",
  url: "https://creativecommons.org/licenses/by/4.0/",
  attribution:
    "Credit RepWatch NG and name the original publisher and source document for every figure you reuse. " +
    "Underlying government source documents keep the licence terms recorded on their source record.",
  note:
    "RepWatch compilations of published government data are shared for reuse with attribution. " +
    "A record whose source licence note restricts reuse carries that note on its source attribution.",
} as const;

export interface PublicApiChangelogEntry {
  version: string;
  date: string;
  changes: string[];
}

export const PUBLIC_API_CHANGELOG: PublicApiChangelogEntry[] = [
  {
    version: "1.0.0",
    date: "2027-01-01",
    changes: [
      "First published versioned public API under /api/v1 covering states, LGAs, officials, budgets, budget lines, allocations, contracts, contractors, projects, institutions, sources and statistics.",
      "Every list response uses the shared data and meta envelope with pagination, filtering and sorting.",
      "CSV and JSON exports and bulk download manifest under /api/v1/exports.",
      "Grouped global search under /api/v1/search.",
      "POST /api/v1/reports and POST /api/v1/corrections delegate to the moderated public submissions flow.",
    ],
  },
];

export const publicPaginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.string().min(1).max(60).optional(),
  order: z.enum(["asc", "desc"]).default("asc"),
});
export type PublicPaginationInput = z.infer<typeof publicPaginationSchema>;
export interface PublicPagination extends PublicPaginationInput {
  offset: number;
}

/** Parse and validate list query params. Throws a readable Error on bad input. */
export function parsePublicPagination(
  query: Record<string, string | string[] | undefined>,
): PublicPagination {
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const result = publicPaginationSchema.safeParse({
    page: first(query.page),
    limit: first(query.limit),
    sort: first(query.sort),
    order: first(query.order),
  });
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid pagination parameters: ${issues}`);
  }
  return { ...result.data, offset: (result.data.page - 1) * result.data.limit };
}

export interface PublicListMeta {
  page: number;
  limit: number;
  offset: number;
  total: number;
  totalPages: number;
  licence: string;
  apiVersion: string;
  generatedAt: string;
  [key: string]: unknown;
}

export interface PublicListEnvelope<T> {
  data: T[];
  meta: PublicListMeta;
}

export function publicListEnvelope<T>(
  data: T[],
  pagination: PublicPagination,
  total: number,
  extraMeta: Record<string, unknown> = {},
): PublicListEnvelope<T> {
  return {
    data,
    meta: {
      page: pagination.page,
      limit: pagination.limit,
      offset: pagination.offset,
      total,
      totalPages: pagination.limit > 0 ? Math.ceil(total / pagination.limit) : 0,
      licence: PUBLIC_API_LICENCE.name,
      apiVersion: PUBLIC_API_VERSION,
      generatedAt: new Date().toISOString(),
      ...extraMeta,
    },
  };
}

export interface PublicDetailEnvelope<T> {
  data: T;
  meta: {
    licence: string;
    apiVersion: string;
    generatedAt: string;
    [key: string]: unknown;
  };
}

export function publicDetailEnvelope<T>(
  data: T,
  extraMeta: Record<string, unknown> = {},
): PublicDetailEnvelope<T> {
  return {
    data,
    meta: {
      licence: PUBLIC_API_LICENCE.name,
      apiVersion: PUBLIC_API_VERSION,
      generatedAt: new Date().toISOString(),
      ...extraMeta,
    },
  };
}

export interface PublicMoney {
  value: number | null;
  currency: string;
}

export function publicMoney(value: string | number | null | undefined, currency = "NGN"): PublicMoney {
  if (value === null || value === undefined) return { value: null, currency };
  const numeric = typeof value === "number" ? value : Number(value);
  return { value: Number.isFinite(numeric) ? numeric : null, currency };
}

export interface PublicSourceAttribution {
  name: string;
  url: string | null;
  publisher: string | null;
  documentName: string | null;
  reportingPeriod: string | null;
}

/** Sensible defaults for key-less public access (Section 10). */
export const PUBLIC_API_RATE_LIMITS = {
  getPerMinute: 120,
  postPerMinute: 20,
  exportPerMinute: 30,
  searchPerMinute: 120,
} as const;

// ------------------------------------------------------------------ search

export const SEARCH_GROUP_KEYS = [
  "locations",
  "officials",
  "institutions",
  "budgets",
  "contracts",
  "contractors",
  "projects",
  "documents",
] as const;
export type SearchGroupKey = (typeof SEARCH_GROUP_KEYS)[number];

export const SEARCH_GROUP_LABELS: Record<SearchGroupKey, string> = {
  locations: "Locations",
  officials: "Officials",
  institutions: "Institutions",
  budgets: "Budgets",
  contracts: "Contracts",
  contractors: "Contractors",
  projects: "Projects",
  documents: "Documents",
};

export type SearchMatchQuality = "exact_code" | "exact" | "prefix" | "contains" | "token";

export interface SearchHit {
  id: string;
  kind: string;
  group: SearchGroupKey;
  title: string;
  subtitle: string | null;
  /** Web detail page for this hit type. */
  href: string;
  score: number;
  matchQuality: SearchMatchQuality;
  verificationStatus: string | null;
  sourceName: string | null;
}

export interface GroupedSearchResponse {
  query: string;
  groups: Array<{ key: SearchGroupKey; label: string; hits: SearchHit[] }>;
  total: number;
  engine: "meilisearch" | "database";
  generatedAt: string;
}

export interface SearchHitRefs {
  slug?: string | null;
  id?: string | null;
  stateSlug?: string | null;
  tier?: string | null;
  fiscalYear?: number | null;
}

/**
 * The one place that maps a search hit kind to its web detail page, so
 * every group links to the right page type (Stage 11 acceptance).
 */
export function searchHitHref(kind: string, refs: SearchHitRefs): string {
  const slug = refs.slug ?? refs.id ?? "";
  switch (kind) {
    case "state":
      return `/explore/states/${slug}`;
    case "lga":
      return refs.stateSlug ? `/explore/states/${refs.stateSlug}/lgas/${slug}` : "/explore";
    case "official":
      return `/officials/${slug}`;
    case "institution":
      return `/institutions/${slug}`;
    case "budget-line":
      return `/budgets/${refs.id ?? slug}`;
    case "budget": {
      const parts: string[] = [];
      if (refs.tier) parts.push(`tier=${encodeURIComponent(refs.tier)}`);
      if (refs.fiscalYear) parts.push(`year=${refs.fiscalYear}`);
      return parts.length ? `/budgets?${parts.join("&")}` : "/budgets";
    }
    case "contract":
      return `/contracts/${slug}`;
    case "contractor":
      return `/contractors/${slug}`;
    case "project":
      return `/projects/${slug}`;
    case "published-report":
      return `/published-reports/${slug}`;
    case "source":
      return "/sources";
    default:
      return "/explore";
  }
}

/** Normalise text for ranking: lower case, collapsed whitespace, no punctuation. */
export function normaliseSearchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

const GROUP_WEIGHT: Record<SearchGroupKey, number> = {
  locations: 12,
  budgets: 10,
  officials: 8,
  institutions: 6,
  contracts: 6,
  contractors: 5,
  projects: 5,
  documents: 2,
};

/**
 * Score one candidate against a query. Exact code matches (a budget
 * code, a contract OCID) outrank everything, an exact name match such
 * as the LGA "Aba North" outranks weaker text matches that merely
 * contain the words, and a location exact match outranks a document
 * that mentions the same words.
 */
export function scoreSearchCandidate(input: {
  query: string;
  title: string;
  codes?: Array<string | null | undefined>;
  subtitle?: string | null;
  group: SearchGroupKey;
}): { score: number; matchQuality: SearchMatchQuality } {
  const query = normaliseSearchText(input.query);
  const title = normaliseSearchText(input.title);
  const subtitle = normaliseSearchText(input.subtitle ?? "");
  const codes = (input.codes ?? []).filter(Boolean).map((c) => normaliseSearchText(String(c)));
  const weight = GROUP_WEIGHT[input.group] ?? 0;

  if (query && codes.some((code) => code === query)) {
    return { score: 1000 + weight, matchQuality: "exact_code" };
  }
  if (query && title === query) return { score: 800 + weight, matchQuality: "exact" };
  if (query && subtitle === query) return { score: 700 + weight, matchQuality: "exact" };
  if (query && title.startsWith(query)) return { score: 500 + weight, matchQuality: "prefix" };
  if (query && title.includes(query)) return { score: 300 + weight, matchQuality: "contains" };
  if (query && subtitle.includes(query)) return { score: 200 + weight, matchQuality: "contains" };
  const queryTokens = query.split(" ").filter(Boolean);
  const haystack = `${title} ${subtitle}`;
  if (queryTokens.length > 1 && queryTokens.every((token) => haystack.includes(token))) {
    return { score: 100 + weight, matchQuality: "token" };
  }
  if (queryTokens.some((token) => title.includes(token))) {
    return { score: 40 + weight, matchQuality: "token" };
  }
  return { score: weight, matchQuality: "token" };
}

export function groupSearchHits(
  query: string,
  hits: SearchHit[],
  perGroupLimit = 5,
): GroupedSearchResponse["groups"] {
  const sorted = [...hits].sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return SEARCH_GROUP_KEYS.map((key) => ({
    key,
    label: SEARCH_GROUP_LABELS[key],
    hits: sorted.filter((hit) => hit.group === key).slice(0, perGroupLimit),
  })).filter((group) => group.hits.length > 0);
}
