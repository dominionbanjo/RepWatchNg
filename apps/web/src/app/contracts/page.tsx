import Link from "next/link";
import * as React from "react";

import { ContractsFilters } from "@/components/home/contracts-filters";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/shared/error-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import {
  fetchJson,
  qs,
  type ContractView,
  type LgaSummaryView,
  type StateSummaryView,
} from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

async function ContractsList({ params }: { params: SearchParams }) {
  const query = qs({
    state: param(params, "state"),
    lga: param(params, "lga"),
    q: param(params, "q"),
    institution: param(params, "institution"),
    contractor: param(params, "contractor"),
    limit: 50,
  });
  const result = await fetchJson<{ data: ContractView[] }>(`/contracts${query}`);
  if (!result) {
    return <ErrorState title="Contracts unavailable" description="The contracts list could not be loaded. Reload to try again." />;
  }
  if (result.data.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-sm text-muted-foreground" role="status">
          No documented contract awards match these filters yet. Award values are shown only
          where a reviewed record publishes them.
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardContent className="p-0">
        <p className="border-b border-border px-5 py-3 text-sm text-muted-foreground" role="status">
          {result.data.length} documented award{result.data.length === 1 ? "" : "s"} shown, newest first.
        </p>
        <ul className="divide-y divide-border">
          {result.data.map((contract) => (
            <li key={contract.slug} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <Link href={contract.href} className="font-medium text-foreground underline-offset-4 hover:underline">
                  {contract.title}
                </Link>
                <p className="mt-1 text-sm text-muted-foreground">
                  {contract.institution.name}
                  {contract.contractor ? ` · ${contract.contractor.name}` : " · Contractor not published"}
                </p>
                <p className="text-sm text-muted-foreground">
                  Awarded {formatDate(contract.awardDate)}
                  {contract.locationLabel ? ` · ${contract.locationLabel}` : " · Location not published"}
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
  );
}

export default async function ContractsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const [states, lgas] = await Promise.all([
    fetchJson<StateSummaryView[]>("/states"),
    fetchJson<LgaSummaryView[]>("/lgas"),
  ]);

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Contracts"
        description="Documented contract awards with institution, contractor, award value, award date, location and verification status. Award value is its own money stage, separate from tender estimates and payments."
      />
      <div className="mt-6">
        {states ? (
          <ContractsFilters
            states={states.map((s) => ({ slug: s.slug, name: s.name }))}
            lgas={(lgas ?? []).map((l) => ({ slug: l.slug, name: l.name, stateSlug: l.state.slug }))}
            initial={{ state: param(params, "state"), lga: param(params, "lga"), q: param(params, "q") }}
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
