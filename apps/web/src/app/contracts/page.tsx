import type { Metadata } from "next";
import Link from "next/link";
import * as React from "react";

import { ContractsFilters } from "@/components/home/contracts-filters";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/shared/error-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import {
  fetchJson,
  fetchResult,
  qs,
  type ContractListView,
  type ContractorSummaryView,
  type InstitutionSummaryView,
  type LgaSummaryView,
  type StateSummaryView,
} from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Contracts",
  description:
    "Public contracts with contractor, value stage, location, verification status and source.",
  alternates: { canonical: "/contracts" },
  openGraph: {
    title: "Contracts | RepWatch NG",
    description:
      "Public contracts with contractor, value stage, location, verification status and source.",
    url: "/contracts",
  },
};

type SearchParams = Record<string, string | string[] | undefined>;

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

const FILTER_KEYS = [
  "state",
  "lga",
  "q",
  "contractor",
  "government",
  "institution",
  "category",
  "method",
  "status",
  "year",
  "minAmount",
  "maxAmount",
  "awardFrom",
  "awardTo",
] as const;

function pageHref(params: SearchParams, offset: number): string {
  const search = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = param(params, key);
    if (value) search.set(key, value);
  }
  search.set("limit", "50");
  if (offset > 0) search.set("offset", String(offset));
  return `/contracts?${search.toString()}`;
}

const PAGE_SIZE = 50;

async function ContractsList({ params }: { params: SearchParams }) {
  const offsetRaw = Number.parseInt(param(params, "offset") ?? "0", 10);
  const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;
  const query = qs({
    state: param(params, "state"),
    lga: param(params, "lga"),
    q: param(params, "q"),
    institution: param(params, "institution"),
    contractor: param(params, "contractor"),
    government: param(params, "government"),
    category: param(params, "category"),
    method: param(params, "method"),
    status: param(params, "status"),
    year: param(params, "year"),
    awardFrom: param(params, "awardFrom"),
    awardTo: param(params, "awardTo"),
    minAmount: param(params, "minAmount"),
    maxAmount: param(params, "maxAmount"),
    limit: PAGE_SIZE,
    offset,
  });
  const result = await fetchResult<ContractListView>(`/contracts${query}`);
  if (result.status === 0 || !result.data) {
    return <ErrorState title="Contracts unavailable" description="The contracts list could not be loaded. Reload to try again." />;
  }
  const contracts = result.data.data;
  const meta = result.data.meta;
  const total = meta.total ?? contracts.length;
  if (contracts.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-sm text-muted-foreground" role="status">
          No documented contract awards match these filters yet. Award values are shown only
          where a reviewed record publishes them.{" "}
          <Link href="/contracts" className="font-medium text-primary underline underline-offset-4">
            Clear filters
          </Link>
        </CardContent>
      </Card>
    );
  }
  return (
    <div>
      <Card>
        <CardContent className="p-0">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 border-b border-border px-5 py-3 text-sm" role="status">
            <span>
              {total} matching award{total === 1 ? "" : "s"}, showing {offset + 1} to {offset + contracts.length}, newest first.
            </span>
            <span>
              Total documented award value for the matching awards:{" "}
              <Money value={meta.documentedAwardTotal ?? null} className="font-semibold" />{" "}
              <span className="text-muted-foreground">
                ({meta.documentedAwardCount ?? 0} awards publish a value
                {meta.awardPeriodStart || meta.awardPeriodEnd
                  ? `; awards dated ${formatDate(meta.awardPeriodStart)} to ${formatDate(meta.awardPeriodEnd)}`
                  : ""}
                ). Award values only; tender estimates and payments are separate stages.
              </span>
            </span>
          </div>
          <ul className="divide-y divide-border">
            {contracts.map((contract) => (
              <li key={contract.slug} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <Link href={contract.href} className="font-medium text-foreground underline-offset-4 hover:underline">
                    {contract.title}
                  </Link>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {contract.institution.name}
                    {contract.contractor ? (
                      <>
                        {" · "}
                        <Link href={`/contractors/${contract.contractor.slug}`} className="underline-offset-4 hover:underline">
                          {contract.contractor.name}
                        </Link>
                      </>
                    ) : (
                      " · Contractor not published"
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Awarded {formatDate(contract.awardDate)}
                    {contract.locationLabel ? ` · ${contract.locationLabel}` : " · Location not published"}
                    {contract.method ? ` · ${contract.method}` : ""}
                    {categoryLabel(contract)}
                    {contract.status ? ` · ${contract.status}` : ""}
                    {contract.ocid ? ` · Ref ${contract.ocid}` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
                  <Money value={contract.awardValue} currency={contract.currency} className="text-base font-semibold" />
                  <VerificationIndicator status={contract.verificationStatus} />
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <nav aria-label="Contract pages" className="mt-4 flex items-center gap-3">
        {offset > 0 ? (
          <Button asChild variant="outline" size="sm">
            <Link href={pageHref(params, Math.max(0, offset - PAGE_SIZE))}>Previous awards</Link>
          </Button>
        ) : null}
        {offset + contracts.length < total ? (
          <Button asChild variant="outline" size="sm">
            <Link href={pageHref(params, offset + contracts.length)}>Next awards</Link>
          </Button>
        ) : null}
        <span className="text-xs text-muted-foreground">
          Filtered views are shareable: every filter lives in the URL.
        </span>
      </nav>
    </div>
  );
}

function categoryLabel(contract: ContractListView["data"][number]): string {
  return contract.category ? ` · ${contract.category}` : "";
}

export default async function ContractsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const [states, lgas, contractors, institutions, facetsResult] = await Promise.all([
    fetchJson<StateSummaryView[]>("/states"),
    fetchJson<LgaSummaryView[]>("/lgas"),
    fetchJson<ContractorSummaryView[]>("/contractors?limit=100"),
    fetchJson<InstitutionSummaryView[]>("/institutions"),
    fetchResult<ContractListView>(`/contracts${qs({ limit: 1 })}`),
  ]);

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Contracts"
        description="Documented contract awards searchable by contractor, contracting government, state, LGA, ministry or agency, award amount range, award date range, category, method, status and award year. Award value is its own money stage, separate from tender estimates and payments."
      />
      <div className="mt-6">
        {states ? (
          <ContractsFilters
            states={states.map((s) => ({ slug: s.slug, name: s.name }))}
            lgas={(lgas ?? []).map((l) => ({ slug: l.slug, name: l.name, stateSlug: l.state.slug }))}
            contractors={(contractors ?? []).map((c) => ({ slug: c.slug, name: c.name }))}
            institutions={(institutions ?? []).map((i) => ({ slug: i.slug, name: i.name }))}
            facets={facetsResult.data?.facets ?? { categories: [], methods: [], statuses: [] }}
            initial={{
              state: param(params, "state"),
              lga: param(params, "lga"),
              q: param(params, "q"),
              contractor: param(params, "contractor"),
              government: param(params, "government"),
              institution: param(params, "institution"),
              category: param(params, "category"),
              method: param(params, "method"),
              status: param(params, "status"),
              year: param(params, "year"),
              minAmount: param(params, "minAmount"),
              maxAmount: param(params, "maxAmount"),
              awardFrom: param(params, "awardFrom"),
              awardTo: param(params, "awardTo"),
            }}
          />
        ) : (
          <ErrorState title="Filters unavailable" description="The state list could not be loaded. Reload to try again." />
        )}
      </div>
      <div className="mt-6">
        <React.Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
          <ContractsList params={params} />
        </React.Suspense>
      </div>
    </main>
  );
}
