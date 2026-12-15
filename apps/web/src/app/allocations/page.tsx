import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ErrorState } from "@/components/shared/error-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import { apiUrl, fetchJson, fetchResult, qs, type SourceView, type StateSummaryView } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

interface AllocationRow {
  id: string;
  tier: string;
  amount: string;
  currency: string;
  periodStart: string;
  periodEnd: string;
  label: string;
  state: { name: string; slug: string; code: string } | null;
  lga: { name: string; slug: string; sourceCode: string } | null;
  institution: { id: string; name: string; slug: string } | null;
  verificationStatus: string;
  source: SourceView | null;
}

type SearchParams = Record<string, string | string[] | undefined>;

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

const inputClass = "flex h-9 rounded-md border border-input bg-background px-3 text-sm";

export default async function AllocationsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const tier = param(params, "tier");
  const year = param(params, "year");
  const stateSlug = param(params, "state");
  const [allocationsResult, states] = await Promise.all([
    fetchResult<AllocationRow[]>(`/allocations${qs({ tier, state: stateSlug })}`),
    fetchJson<StateSummaryView[]>("/states"),
  ]);
  const allRows = allocationsResult.data ?? [];
  const rows = year ? allRows.filter((r) => r.periodStart.startsWith(year)) : allRows;
  const csvHref = apiUrl(`/allocations.csv${qs({ tier, state: stateSlug, year })}`);

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="FAAC allocations"
        description="Intergovernmental transfers by tier and period. FAAC is not a project budget: every amount here is labelled with the tier and period it belongs to."
      />

      <form method="get" action="/allocations" className="mt-6 flex flex-wrap items-end gap-3" role="search" aria-label="Filter allocations">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="alloc-tier" className="text-xs font-medium text-muted-foreground">Tier</label>
          <select id="alloc-tier" name="tier" defaultValue={tier ?? ""} className={inputClass}>
            <option value="">All tiers</option>
            <option value="FEDERAL">Federal</option>
            <option value="STATE">State</option>
            <option value="LOCAL">Local (LGA)</option>
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="alloc-state" className="text-xs font-medium text-muted-foreground">State</label>
          <select id="alloc-state" name="state" defaultValue={stateSlug ?? ""} className={inputClass}>
            <option value="">All states</option>
            {(states ?? []).map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="alloc-year" className="text-xs font-medium text-muted-foreground">Year</label>
          <input id="alloc-year" name="year" defaultValue={year ?? ""} inputMode="numeric" placeholder="2026" className={`${inputClass} w-28`} />
        </div>
        <Button type="submit">Apply filters</Button>
        <Button asChild variant="outline">
          <a href={csvHref}>Download CSV</a>
        </Button>
      </form>

      <div className="mt-6">
        {allocationsResult.status === 0 || !allocationsResult.data ? (
          <ErrorState title="Allocations unavailable" description="The allocations list could not be loaded. Reload to try again." />
        ) : rows.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-sm text-muted-foreground" role="status">
              No published FAAC records match these filters yet. Nothing is shown as zero;
              coverage grows as reviewed imports land.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <p className="border-b border-border px-5 py-3 text-sm text-muted-foreground" role="status">
                {rows.length} published record{rows.length === 1 ? "" : "s"} shown (newest 500 maximum).
              </p>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Period</TableHead>
                    <TableHead>Tier</TableHead>
                    <TableHead>State / LGA</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Source</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell>
                        {formatDate(row.periodStart)} to {formatDate(row.periodEnd)}
                      </TableCell>
                      <TableCell>{row.tier}</TableCell>
                      <TableCell>
                        {row.lga ? (
                          <>
                            <Link
                              href={`/explore/states/${row.state?.slug ?? ""}/lgas/${row.lga.slug}`}
                              className="font-medium underline-offset-4 hover:underline"
                            >
                              {row.lga.name}
                            </Link>
                            <span className="block text-xs text-muted-foreground">{row.state?.name}</span>
                          </>
                        ) : row.state ? (
                          <Link href={`/explore/states/${row.state.slug}`} className="font-medium underline-offset-4 hover:underline">
                            {row.state.name}
                          </Link>
                        ) : (
                          "Federal"
                        )}
                      </TableCell>
                      <TableCell>
                        <Money value={row.amount} currency={row.currency} />
                      </TableCell>
                      <TableCell>
                        <VerificationIndicator status={row.verificationStatus} />
                      </TableCell>
                      <TableCell>{row.source?.name ?? "Not published"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
