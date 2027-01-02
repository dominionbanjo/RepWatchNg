import type { Metadata } from "next";
import Link from "next/link";

import { BUDGET_CATEGORY_OPTIONS } from "@repwatch/shared";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  fetchJson,
  fetchResult,
  qs,
  type BudgetExplorerView,
  type InstitutionSummaryView,
  type LgaSummaryView,
  type MoneyIndicatorView,
  type StateSummaryView,
} from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Budgets",
  description:
    "Federal and state budgets with proposed, approved and revised amounts kept separate, each figure with its source and period.",
  alternates: { canonical: "/budgets" },
  openGraph: {
    title: "Budgets | RepWatch NG",
    description:
      "Federal and state budgets with proposed, approved and revised amounts kept separate, each figure with its source and period.",
    url: "/budgets",
  },
};

type SearchParams = Record<string, string | string[] | undefined>;

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

const inputClass = "flex h-9 rounded-md border border-input bg-background px-3 text-sm";

const FILTER_KEYS = [
  "tier",
  "year",
  "state",
  "lga",
  "institution",
  "category",
  "economicClassification",
  "projectCode",
  "fundingSource",
  "q",
] as const;

function pageHref(params: SearchParams, offset: number): string {
  const search = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = param(params, key);
    if (value) search.set(key, value);
  }
  if (offset > 0) search.set("offset", String(offset));
  const text = search.toString();
  return text ? `/budgets?${text}` : "/budgets";
}

const RATIO_LABELS: Record<string, { numerator: string; denominator: string }> = {
  budgetUtilisation: {
    numerator: "Actual expenditure",
    denominator: "Revised budget (approved where no revised figure is published)",
  },
  releaseRate: {
    numerator: "Amount released",
    denominator: "Revised budget (approved where no revised figure is published)",
  },
  contractAwardVsApprovedBudget: {
    numerator: "Linked contract award values",
    denominator: "Approved budgets for the same lines",
  },
};

function IndicatorCard({ indicator }: { indicator: MoneyIndicatorView }) {
  const ratio = RATIO_LABELS[indicator.key];
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">{indicator.label}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-2xl font-semibold tabular-nums" role="status">
          {indicator.percent !== null ? `${indicator.percent}%` : "Not calculable yet"}
        </p>
        {ratio && indicator.numeratorAmount !== null ? (
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">{ratio.numerator}</dt>
              <dd>
                <Money value={indicator.numeratorAmount} currency={indicator.currency} />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{ratio.denominator}</dt>
              <dd>
                <Money value={indicator.denominatorAmount} currency={indicator.currency} />
              </dd>
            </div>
          </dl>
        ) : null}
        {indicator.breakdown.length > 0 ? (
          <ul className="divide-y divide-border text-sm">
            {indicator.breakdown.map((row) => (
              <li key={row.label} className="flex items-baseline justify-between gap-3 py-1.5">
                <span>
                  {row.label}
                  <span className="block text-xs text-muted-foreground">
                    {row.recordCount} record{row.recordCount === 1 ? "" : "s"}
                    {row.recordCount === 0 ? " published" : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <Money value={row.amount} currency={row.currency} className="font-medium" />
                  {row.percent !== null ? (
                    <span className="block text-xs tabular-nums text-muted-foreground">{row.percent}%</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <dl className="space-y-1 text-xs text-muted-foreground">
          <div>
            <dt className="font-medium text-foreground">Period: </dt>
            <dd className="inline">{indicator.period}</dd>
          </div>
          <div>
            <dt className="font-medium text-foreground">Method: </dt>
            <dd className="inline">{indicator.method}</dd>
          </div>
          <div>
            <dt className="font-medium text-foreground">Source: </dt>
            <dd className="inline">{indicator.source}</dd>
          </div>
          <p role="note">{indicator.coverageNote}</p>
        </dl>
      </CardContent>
    </Card>
  );
}

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const tier = param(params, "tier");
  const year = param(params, "year");
  const stateSlug = param(params, "state");
  const lgaSlug = param(params, "lga");
  const institutionSlug = param(params, "institution") ?? param(params, "mda");
  const category = param(params, "category");
  const economicClassification = param(params, "economicClassification");
  const projectCode = param(params, "projectCode");
  const fundingSource = param(params, "fundingSource");
  const q = param(params, "q");
  const offset = Number.parseInt(param(params, "offset") ?? "0", 10);
  const safeOffset = Number.isFinite(offset) && offset > 0 ? offset : 0;

  const [explorerResult, states, allLgas, institutions] = await Promise.all([
    fetchResult<BudgetExplorerView>(
      `/budget-lines${qs({
        tier,
        year,
        state: stateSlug,
        lga: lgaSlug,
        institution: institutionSlug,
        category,
        economicClassification,
        projectCode,
        fundingSource,
        q,
        limit: 50,
        offset: safeOffset,
      })}`,
    ),
    fetchJson<StateSummaryView[]>("/states"),
    fetchJson<LgaSummaryView[]>("/lgas"),
    fetchJson<InstitutionSummaryView[]>("/institutions"),
  ]);
  const explorer = explorerResult.data;
  const visibleLgas = stateSlug
    ? (allLgas ?? []).filter((l) => l.state.slug === stateSlug)
    : (allLgas ?? []);
  const categories = [
    ...BUDGET_CATEGORY_OPTIONS.map((c) => ({ value: c.slug, label: c.label })),
    ...(explorer?.facets.categories ?? []).filter(
      (facet) => !BUDGET_CATEGORY_OPTIONS.some((c) => c.slug === facet.value),
    ),
  ];
  const facetValues = (options: string[], current?: string) => {
    const values = [...options];
    if (current && !values.includes(current)) values.unshift(current);
    return values;
  };
  const hasActiveFilters = FILTER_KEYS.some((key) => param(params, key));
  const total = explorer?.meta.total ?? 0;
  const from = explorer && explorer.data.length > 0 ? safeOffset + 1 : 0;
  const to = safeOffset + (explorer?.data.length ?? 0);

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Budgets and allocations"
        description="Budget lines with line level filtering. Proposed, approved, revised, released and actual expenditure are separate money stages, shown in their own columns and never summed together. FAAC allocations are a separate intergovernmental transfer and live on the allocations page."
      />
      <div className="mt-4">
        <Button asChild variant="outline" size="sm">
          <Link href="/allocations">FAAC allocations by tier and period</Link>
        </Button>
      </div>

      <form method="get" action="/budgets" className="mt-6 flex flex-wrap items-end gap-3" role="search" aria-label="Filter budget lines">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="budget-q" className="text-xs font-medium text-muted-foreground">Search item or code</label>
          <input id="budget-q" name="q" defaultValue={q ?? ""} placeholder="Item, project or budget code" className={`${inputClass} w-52`} />
        </div>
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
              <option key={s.slug} value={s.slug}>{s.name}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="budget-lga" className="text-xs font-medium text-muted-foreground">LGA</label>
          <select id="budget-lga" name="lga" defaultValue={lgaSlug ?? ""} className={inputClass}>
            <option value="">{stateSlug ? "All LGAs in this state" : "All LGAs"}</option>
            {visibleLgas.map((l) => (
              <option key={`${l.state.slug}-${l.slug}`} value={l.slug}>
                {stateSlug ? l.name : `${l.name}, ${l.state.name}`}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="budget-institution" className="text-xs font-medium text-muted-foreground">MDA</label>
          <select id="budget-institution" name="institution" defaultValue={institutionSlug ?? ""} className={inputClass}>
            <option value="">All MDAs</option>
            {institutionSlug && !(institutions ?? []).some((i) => i.slug === institutionSlug) ? (
              <option value={institutionSlug}>{institutionSlug}</option>
            ) : null}
            {(institutions ?? []).map((i) => (
              <option key={i.slug} value={i.slug}>{i.name}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="budget-category" className="text-xs font-medium text-muted-foreground">Category</label>
          <select id="budget-category" name="category" defaultValue={category ?? ""} className={inputClass}>
            <option value="">All eleven categories</option>
            {categories.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="budget-economic" className="text-xs font-medium text-muted-foreground">Economic classification</label>
          <input id="budget-economic" name="economicClassification" defaultValue={economicClassification ?? ""} placeholder="Code contains" list="budget-economic-options" className={`${inputClass} w-40`} />
          <datalist id="budget-economic-options">
            {(explorer?.facets.economicClassifications ?? []).map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="budget-project-code" className="text-xs font-medium text-muted-foreground">Project code</label>
          <input id="budget-project-code" name="projectCode" defaultValue={projectCode ?? ""} placeholder="Project code" className={`${inputClass} w-36`} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="budget-funding" className="text-xs font-medium text-muted-foreground">Funding source</label>
          <select id="budget-funding" name="fundingSource" defaultValue={fundingSource ?? ""} className={inputClass}>
            <option value="">All funding sources</option>
            {facetValues(explorer?.facets.fundingSources ?? [], fundingSource).map((value) => (
              <option key={value} value={value}>{value}</option>
            ))}
          </select>
        </div>
        <Button type="submit">Apply filters</Button>
        {hasActiveFilters ? (
          <Button asChild variant="outline">
            <Link href="/budgets">Clear filters</Link>
          </Button>
        ) : null}
      </form>

      {explorerResult.status === 0 || !explorer ? (
        <div className="mt-6">
          <ErrorState title="Budget lines unavailable" description="The budget explorer could not be loaded. Reload to try again." />
        </div>
      ) : (
        <>
          <section aria-label="Money stage totals" className="mt-8">
            <h2 className="text-lg font-semibold">Totals for these filters</h2>
            <p className="mt-1 text-sm text-muted-foreground" role="status">{explorer.totalsNote}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {explorer.totals.map((totalRow) => (
                <Card key={totalRow.stage}>
                  <CardContent className="pt-4">
                    <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{totalRow.label}</p>
                    <Money value={totalRow.amount} currency={totalRow.currency} className="mt-1 block text-lg font-semibold" />
                    <p className="mt-1 text-xs text-muted-foreground">
                      Published on {totalRow.publishedLineCount} of {explorer.meta.totalsBasedOnCount} totalled lines
                    </p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>

          <section aria-label="Section 3.2 indicators" className="mt-8">
            <h2 className="text-lg font-semibold">Indicators for these lines (Section 3.2)</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Each indicator states its period, method and source beside the figure. A figure that the published records cannot support stays blank instead of showing a zero.
            </p>
            <div className="mt-3 grid gap-4 lg:grid-cols-2">
              {explorer.indicators.map((indicator) => (
                <IndicatorCard key={indicator.key} indicator={indicator} />
              ))}
            </div>
          </section>

          <section aria-label="Budget lines" className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Budget lines</h2>
              <p className="text-sm text-muted-foreground" role="status">
                {total === 0
                  ? "No lines match these filters yet."
                  : `Showing ${from} to ${to} of ${total} matching lines.`}
              </p>
            </div>
            {explorer.data.length === 0 ? (
              <Card className="mt-3">
                <CardContent className="py-10 text-sm text-muted-foreground" role="status">
                  No published budget lines match these filters yet. Try another year, category or tier, or clear the filters to see every published line.
                  {hasActiveFilters ? (
                    <>
                      {" "}
                      <Link href="/budgets" className="font-medium text-primary underline underline-offset-4">Clear filters</Link>
                    </>
                  ) : null}
                </CardContent>
              </Card>
            ) : (
              <Card className="mt-3">
                <CardContent className="overflow-x-auto p-0">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Item</TableHead>
                        <TableHead>MDA</TableHead>
                        <TableHead>Year</TableHead>
                        <TableHead>Proposed</TableHead>
                        <TableHead>Approved (original)</TableHead>
                        <TableHead>Revised</TableHead>
                        <TableHead>Released</TableHead>
                        <TableHead>Actual expenditure</TableHead>
                        <TableHead>Location</TableHead>
                        <TableHead>Source</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {explorer.data.map((line) => (
                        <TableRow key={line.id}>
                          <TableCell className="min-w-56">
                            <Link href={line.href} className="font-medium text-foreground underline-offset-4 hover:underline">
                              {line.item}
                            </Link>
                            {line.projectDescription ? (
                              <span className="block text-xs text-muted-foreground">{line.projectDescription}</span>
                            ) : null}
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                              {line.categoryLabel ?? "Category not published"}
                              {line.budgetCode ? ` · ${line.budgetCode}` : ""}
                              {line.economicClassification ? ` · Economic ${line.economicClassification}` : ""}
                              {line.projectCode ? ` · Project ${line.projectCode}` : ""}
                              {line.fundingSource ? ` · ${line.fundingSource}` : ""}
                            </span>
                          </TableCell>
                          <TableCell>
                            <span className="font-medium">{line.institution.name}</span>
                            <span className="block text-xs text-muted-foreground">{line.tier}</span>
                          </TableCell>
                          <TableCell>{line.fiscalYear}</TableCell>
                          <TableCell><Money value={line.proposedAmount} currency={line.currency} /></TableCell>
                          <TableCell><Money value={line.approvedAmount} currency={line.currency} /></TableCell>
                          <TableCell><Money value={line.revisedAmount} currency={line.currency} /></TableCell>
                          <TableCell><Money value={line.releasedAmount} currency={line.currency} /></TableCell>
                          <TableCell><Money value={line.expenditureAmount} currency={line.currency} /></TableCell>
                          <TableCell>{line.locationLabel ?? "Not published"}</TableCell>
                          <TableCell>
                            <span className="flex items-center gap-2">
                              {line.source?.documentName ?? line.source?.name ?? "Not published"}
                              <VerificationIndicator status={line.verificationStatus} iconOnly />
                            </span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            )}
            <nav aria-label="Budget line pages" className="mt-4 flex items-center gap-3">
              {safeOffset > 0 ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={pageHref(params, Math.max(0, safeOffset - 50))}>Previous lines</Link>
                </Button>
              ) : null}
              {safeOffset + explorer.data.length < total ? (
                <Button asChild variant="outline" size="sm">
                  <Link href={pageHref(params, safeOffset + explorer.data.length)}>Next lines</Link>
                </Button>
              ) : null}
              <span className="text-xs text-muted-foreground">
                Filtered views are shareable: every filter above lives in the URL.
              </span>
            </nav>
          </section>
        </>
      )}
    </main>
  );
}
