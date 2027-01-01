import {
  PUBLIC_API_LICENCE,
  PUBLIC_API_VERSION,
  publicMoney,
  type PublicSourceAttribution,
} from "@repwatch/shared";

/**
 * Pure shaping for the Stage 11 public API (blueprint Section 10).
 * Nothing here touches the database, so envelope, CSV export and
 * rate-limit behaviour are unit tested without a database.
 */

export const EXPORT_DATASETS = [
  "contracts",
  "allocations",
  "budget-lines",
  "projects",
  "officials",
  "institutions",
  "states",
  "lgas",
  "contractors",
  "sources",
  "budgets",
] as const;
export type ExportDataset = (typeof EXPORT_DATASETS)[number];

export function isExportDataset(value: string): value is ExportDataset {
  return (EXPORT_DATASETS as readonly string[]).includes(value);
}

type SourceRecordLike =
  | {
      dataSource?: { name: string; slug?: string; baseUrl?: string | null } | null;
      sourceSnapshot?: {
        documentName?: string | null;
        sourceUrl?: string | null;
        publishingInstitutionName?: string | null;
      } | null;
    }
  | null
  | undefined;

export function sourceAttribution(record: SourceRecordLike, period?: string | null): PublicSourceAttribution | null {
  if (!record?.dataSource) return null;
  return {
    name: record.dataSource.name,
    url: record.sourceSnapshot?.sourceUrl ?? record.dataSource.baseUrl ?? null,
    publisher: record.sourceSnapshot?.publishingInstitutionName ?? null,
    documentName: record.sourceSnapshot?.documentName ?? null,
    reportingPeriod: period ?? null,
  };
}

/** The Section 10 example contract shape: documented fields, no invented ones. */
export function contractSummary(input: {
  id: string;
  slug: string;
  title: string;
  awardValue: string | number | null;
  currency: string;
  awardDate: Date | string | null;
  status: string;
  ocid: string | null;
  category: string | null;
  method: string | null;
  verificationStatus: string;
  contractor: { id: string; name: string; slug: string } | null;
  procuringEntity: { id: string; name: string; slug: string };
  state: { name: string; slug: string; code: string } | null;
  lga: { name: string; slug: string; sourceCode: string } | null;
  source?: SourceRecordLike;
  period?: string | null;
}) {
  return {
    id: input.id,
    slug: input.slug,
    title: input.title,
    contractAmount: publicMoney(input.awardValue, input.currency),
    contractor: input.contractor ? { id: input.contractor.id, name: input.contractor.name, slug: input.contractor.slug } : null,
    procuringEntity: { id: input.procuringEntity.id, name: input.procuringEntity.name, slug: input.procuringEntity.slug },
    location: {
      state: input.state?.name ?? null,
      stateSlug: input.state?.slug ?? null,
      lga: input.lga?.name ?? null,
      lgaSlug: input.lga?.slug ?? null,
    },
    awardDate: input.awardDate ? new Date(input.awardDate).toISOString().slice(0, 10) : null,
    status: input.status,
    category: input.category,
    method: input.method,
    ocid: input.ocid,
    verificationStatus: input.verificationStatus,
    source: sourceAttribution(input.source, input.period),
    href: `/contracts/${input.slug}`,
  };
}

function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * CSV export with attribution header rows first, so a downloaded file
 * still credits RepWatch and its licence after it leaves the site.
 */
export function rowsToCsv(
  columns: string[],
  rows: Array<Record<string, string | number | boolean | null | undefined>>,
): string {
  const header = [
    `# RepWatch NG public API export (${PUBLIC_API_VERSION})`,
    `# Licence: ${PUBLIC_API_LICENCE.name} (${PUBLIC_API_LICENCE.url})`,
    `# Attribution: ${PUBLIC_API_LICENCE.attribution}`,
    `# Generated: ${new Date().toISOString()}`,
    columns.join(","),
  ];
  const body = rows.map((row) => columns.map((column) => csvCell(row[column])).join(","));
  return [...header, ...body].join("\n") + "\n";
}

export function bulkDownloadManifest(counts: Record<string, number>) {
  return {
    licence: PUBLIC_API_LICENCE,
    apiVersion: PUBLIC_API_VERSION,
    datasets: EXPORT_DATASETS.map((dataset) => ({
      dataset,
      recordCount: counts[dataset] ?? 0,
      csv: `/api/v1/exports/${dataset}.csv`,
      json: `/api/v1/exports/${dataset}.json`,
      format: dataset === "allocations" ? "csv and json" : "csv and json",
    })),
    note: "Exports contain published records only and never exceed 10,000 rows per download; use the list endpoints with filters for larger slices.",
  };
}

// ------------------------------------------------------------ rate limiting

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

/** Fixed-window limiter keyed by caller. Pure apart from its own counters. */
export class FixedWindowRateLimiter {
  private readonly windows = new Map<string, { windowStart: number; count: number }>();

  constructor(private readonly windowMs = 60_000) {}

  check(key: string, limit: number, now = Date.now()): RateLimitDecision {
    const windowStart = Math.floor(now / this.windowMs) * this.windowMs;
    const current = this.windows.get(key);
    if (!current || current.windowStart !== windowStart) {
      this.windows.set(key, { windowStart, count: 1 });
      return { allowed: true, limit, remaining: Math.max(limit - 1, 0), retryAfterSeconds: 0 };
    }
    current.count += 1;
    const allowed = current.count <= limit;
    return {
      allowed,
      limit,
      remaining: Math.max(limit - current.count, 0),
      retryAfterSeconds: allowed ? 0 : Math.max(Math.ceil((windowStart + this.windowMs - now) / 1000), 1),
    };
  }

  reset(): void {
    this.windows.clear();
  }
}
