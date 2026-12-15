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
import { fetchJson, fetchResult, qs, type SourceView, type StateSummaryView } from "@/lib/api";

export const dynamic = "force-dynamic";

interface BudgetRow {
  id: string;
  fiscalYear: number;
  title: string | null;
  status: string | null;
  tier: string;
  institution: { id: string; name: string; slug: string };
  proposedAmount: string | null;
  approvedAmount: string | null;
  revisedAmount: string | null;
  currency: string;
  verificationStatus: string;
  source: SourceView | null;
}

type SearchParams = Record<string, string | string[] | undefined>;

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

const inputClass = "flex h-9 rounded-md border border-input bg-background px-3 text-sm";

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const tier = param(params, "tier");
  const year = param(params, "year");
  const stateSlug = param(params, "state");
  const [budgetsResult, states] = await Promise.all([
    fetchResult<BudgetRow[]>(`/budgets${qs({ tier, year, state: stateSlug, limit: 100 })}`),
    fetchJson<StateSummaryView[]>("/states"),
  ]);
  const budgets = budgetsResult.data;

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Budgets"
        description="Approved budgets by tier, state and fiscal year. Proposed, approved and revised amounts are separate money stages, shown in their own columns and never summed together."
      />

      <form method="get" action="/budgets" className="mt-6 flex flex-wrap items-end gap-3" role="search" aria-label="Filter budgets">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="budget-tier" className="text-xs font-medium text-muted-foreground">Tier</label>
          <select id="budget-tier" name="tier" defaultValue={tier ?? ""} className={inputClass}>
            <option value="">All tiers</option>
            <option value="FEDERAL">Federal</option>
            <option value="STATE">State</option>
            <option value="LOCAL">Local</option>
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="budget-year" className="text-xs font-medium text-muted-foreground">Fiscal year</label>
          <input id="budget-year" name="year" defaultValue={year ?? ""} inputMode="numeric" placeholder="2026" className={`${inputClass} w-28`} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="budget-state" className="text-xs font-medium text-muted-foreground">State</label>
          <select id="budget-state" name="state" defaultValue={stateSlug ?? ""} className={inputClass}>
            <option value="">All states</option>
            {(states ?? []).map((s) => (
              <option key={s.slug} value={s.slug}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <Button type="submit">Apply filters</Button>
      </form>

      <div className="mt-6">
        {budgetsResult.status === 0 || !budgets ? (
          <ErrorState title="Budgets unavailable" description="The budgets list could not be loaded. Reload to try again." />
        ) : budgets.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-sm text-muted-foreground" role="status">
              No published budgets match these filters yet. Try another year or tier.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Year</TableHead>
                    <TableHead>Institution</TableHead>
                    <TableHead>Proposed</TableHead>
                    <TableHead>Approved</TableHead>
                    <TableHead>Revised</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Source</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {budgets.map((budget) => (
                    <TableRow key={budget.id}>
                      <TableCell>{budget.fiscalYear}</TableCell>
                      <TableCell>
                        <span className="font-medium">{budget.institution.name}</span>
                        <span className="block text-xs text-muted-foreground">{budget.tier}</span>
                      </TableCell>
                      <TableCell><Money value={budget.proposedAmount} currency={budget.currency} /></TableCell>
                      <TableCell><Money value={budget.approvedAmount} currency={budget.currency} /></TableCell>
                      <TableCell><Money value={budget.revisedAmount} currency={budget.currency} /></TableCell>
                      <TableCell>
                        <span className="flex items-center gap-2">
                          {budget.status ?? "Not published"}
                          <VerificationIndicator status={budget.verificationStatus} iconOnly />
                        </span>
                      </TableCell>
                      <TableCell>{budget.source?.name ?? "Not published"}</TableCell>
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
