import type { BoundaryCollection, ProjectPin } from "@repwatch/shared";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AllocationTrendChart } from "@/components/charts/allocation-trend-chart";
import { ProfileMap } from "@/components/geography/profile-map";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import {
  fetchJson,
  fetchResult,
  projectStatusLabel,
  type ContractView,
  type StateProfileView,
  type TenureView,
} from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

function SectionCard({
  title,
  description,
  children,
  id,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  id: string;
}) {
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle id={id} className="text-lg">
          {title}
        </CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function TenureList({ tenures, emptyText }: { tenures: TenureView[]; emptyText: string }) {
  if (tenures.length === 0) {
    return <p className="text-sm text-muted-foreground" role="status">{emptyText}</p>;
  }
  return (
    <ul className="space-y-3">
      {tenures.map((t) => (
        <li key={`${t.slug}-${t.officeTitle}-${t.startDate ?? t.tenureStart}`} className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <Link href={t.href} className="font-medium text-foreground underline-offset-4 hover:underline">
              {t.fullName}
            </Link>
            <p className="text-sm text-muted-foreground">
              {t.officeTitle}
              {t.party ? ` · ${t.party.name}` : ""}
            </p>
            <p className="text-sm text-muted-foreground">
              {formatDate(t.startDate ?? t.tenureStart)} to {t.endDate || t.tenureEnd ? formatDate((t.endDate ?? t.tenureEnd) as string) : "present"}
            </p>
          </div>
          <Badge variant={t.isCurrent ? "success" : "outline"}>{t.isCurrent ? "Current" : "Former"}</Badge>
        </li>
      ))}
    </ul>
  );
}

function ContractRows({ contracts }: { contracts: ContractView[] }) {
  if (contracts.length === 0) {
    return <p className="text-sm text-muted-foreground" role="status">No procurement records have been published for this state yet.</p>;
  }
  return (
    <ul className="divide-y divide-border">
      {contracts.map((c) => (
        <li key={c.slug} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <Link href={c.href} className="font-medium underline-offset-4 hover:underline">
              {c.title}
            </Link>
            <p className="text-sm text-muted-foreground">
              {c.institution.name}
              {c.contractor ? ` · ${c.contractor.name}` : ""}
            </p>
            <p className="text-sm text-muted-foreground">
              {formatDate(c.awardDate)}
              {c.locationLabel ? ` · ${c.locationLabel}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
            <Money value={c.awardValue} currency={c.currency} className="font-semibold" />
            <VerificationIndicator status={c.verificationStatus} />
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function StatePage({
  params,
}: {
  params: Promise<{ state: string }>;
}) {
  const { state: stateSlug } = await params;
  const { status, data: profile } = await fetchResult<StateProfileView>(`/states/${encodeURIComponent(stateSlug)}`);
  if (status === 404) notFound();
  if (!profile) {
    return (
      <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
        <ErrorState
          title="State page unavailable"
          description="This state profile could not be loaded from the API. Reload to try again."
        />
      </main>
    );
  }

  const [stateBoundaries, lgaBoundaries, pins] = await Promise.all([
    fetchJson<BoundaryCollection>("/boundaries?kind=STATE"),
    fetchJson<BoundaryCollection>(`/boundaries?kind=LGA&state=${encodeURIComponent(profile.slug)}`),
    fetchJson<ProjectPin[]>(`/project-locations?state=${encodeURIComponent(profile.slug)}&limit=200`),
  ]);

  const faacSources = "Published FAAC records for this state (see allocations list)";
  const monthlyPoints = profile.faacHistory.monthlySeries.map((p) => ({
    period: p.label,
    amount: Number(p.amount),
  }));

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title={profile.isFederalCapital ? `${profile.name} (FCT)` : profile.name}
        description={`State profile: governor and administration, budgets by year, budget implementation, FAAC history, procurement, projects, ministries and agencies, assembly representatives, all ${profile.lgaCount} LGAs and historical administrations. Boundary geometry is ${profile.boundaryLoaded ? "loaded from PostGIS" : "not loaded yet; the map uses centroid markers and says so"}.`}
      />

      {profile.coverageGaps.length > 0 ? (
        <div className="mt-6 rounded-xl border border-border bg-surface p-5" role="status">
          <h2 className="text-sm font-semibold text-foreground">Coverage gaps on this page</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {profile.coverageGaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-6">
        <ProfileMap
          stateBoundaries={stateBoundaries}
          lgaBoundaries={lgaBoundaries}
          selectedStateSlug={profile.slug}
          pins={pins ?? []}
          label={`Map of ${profile.name} and its LGAs`}
        />
      </div>

      <SectionCard id="governor-heading" title="Governor and administration" description="Current governor and deputy with their terms. Former administrations are listed further down.">
        <TenureList tenures={profile.governorAndAdministration} emptyText="No verified governor or deputy governor record has been published for this state yet." />
      </SectionCard>

      <SectionCard id="budgets-heading" title="Budgets by year" description="Proposed, approved and revised amounts are separate money stages and are never summed together.">
        {profile.budgetsByYear.length === 0 ? (
          <p className="text-sm text-muted-foreground" role="status">
            No state budget has been published yet. Budget figures will appear here by fiscal year.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Year</TableHead>
                <TableHead>Proposed</TableHead>
                <TableHead>Approved</TableHead>
                <TableHead>Revised</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Source</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {profile.budgetsByYear.map((b) => (
                <TableRow key={b.id}>
                  <TableCell>{b.fiscalYear}</TableCell>
                  <TableCell><Money value={b.proposedAmount} currency={b.currency} /></TableCell>
                  <TableCell><Money value={b.approvedAmount} currency={b.currency} /></TableCell>
                  <TableCell><Money value={b.revisedAmount} currency={b.currency} /></TableCell>
                  <TableCell>{b.status ?? "Not published"}</TableCell>
                  <TableCell>{b.source?.name ?? "Not published"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {profile.budgetImplementationByYear.length > 0 ? (
          <div className="mt-6">
            <h3 className="text-base font-semibold text-foreground">Budget implementation</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Released and expenditure amounts are their own stages, summed only where published records exist.
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Year</TableHead>
                  <TableHead>Released</TableHead>
                  <TableHead>Expenditure</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {profile.budgetImplementationByYear.map((row) => (
                  <TableRow key={row.fiscalYear}>
                    <TableCell>{row.fiscalYear}</TableCell>
                    <TableCell><Money value={row.releasedAmount} /></TableCell>
                    <TableCell><Money value={row.expenditureAmount} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </SectionCard>

      <SectionCard id="faac-heading" title="FAAC history" description={profile.faacHistory.coverageNote}>
        {profile.faacHistory.recordCount === 0 ? (
          <EmptyState title="No FAAC history published yet" description={profile.faacHistory.coverageNote} />
        ) : (
          <>
            {monthlyPoints.length > 0 ? (
              <AllocationTrendChart
                title="FAAC allocations by month"
                data={monthlyPoints}
                period={profile.faacHistory.period ?? "Period not published"}
                source={faacSources}
              />
            ) : null}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Year</TableHead>
                  <TableHead>Total FAAC</TableHead>
                  <TableHead>Records</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {profile.faacHistory.yearlyTotals.map((row) => (
                  <TableRow key={row.year}>
                    <TableCell>{row.year}</TableCell>
                    <TableCell><Money value={row.total} /></TableCell>
                    <TableCell>{row.recordCount}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="mt-3 text-sm">
              <Link href={`/allocations?state=${profile.slug}`} className="font-medium text-primary underline underline-offset-4">
                Browse the underlying allocation records
              </Link>
            </p>
          </>
        )}
      </SectionCard>

      <SectionCard id="procurement-heading" title="Procurement records" description={`${profile.procurement.documentedContractCount} documented awards (${profile.procurement.period}). Award values only; tender estimates and payments are separate figures.`}>
        <ContractRows contracts={profile.procurement.recentContracts} />
        <p className="mt-3 text-sm">
          <Link href={profile.procurement.href} className="font-medium text-primary underline underline-offset-4">
            Browse contracts in this state
          </Link>
        </p>
      </SectionCard>

      <SectionCard id="projects-heading" title="Projects" description="Tracked projects by status, with the latest records first.">
        {profile.projects.byStatus.length === 0 ? (
          <p className="text-sm text-muted-foreground" role="status">No tracked projects have been published for this state yet.</p>
        ) : (
          <>
            <ul className="flex flex-wrap gap-2" aria-label="Projects by status">
              {profile.projects.byStatus.map((row) => (
                <li key={row.status}>
                  <Link href={`/projects?state=${profile.slug}&status=${row.status}`}>
                    <Badge variant="outline" className="text-sm">
                      {projectStatusLabel(row.status)}: {row.count}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
            <ul className="mt-4 divide-y divide-border">
              {profile.projects.recentProjects.map((p) => (
                <li key={p.slug} className="py-3">
                  <Link href={p.href} className="font-medium underline-offset-4 hover:underline">
                    {p.title}
                  </Link>
                  <p className="text-sm text-muted-foreground">
                    {projectStatusLabel(p.status)}
                    {p.locationLabel ? ` · ${p.locationLabel}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </SectionCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard id="mdas-heading" title="Ministries and agencies" description="Institutions published for this state.">
          {profile.ministriesAndAgencies.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">No ministries or agencies have been published for this state yet.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {profile.ministriesAndAgencies.map((inst) => (
                <li key={inst.id} className="flex items-baseline justify-between gap-3">
                  <span>{inst.name}</span>
                  <span className="text-muted-foreground">{inst.type.replace(/_/g, " ").toLowerCase()}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard id="assembly-heading" title="State assembly representatives" description="Current assembly members with verified records.">
          <TenureList tenures={profile.assemblyRepresentatives} emptyText="No verified state assembly records have been published for this state yet." />
        </SectionCard>
      </div>

      <SectionCard id="lgas-heading" title={`All ${profile.lgaCount} LGAs`} description={`${profile.lgasWithFaacHistory} of ${profile.lgaCount} LGAs have published FAAC history. Every LGA links to its profile, including those with gaps.`}>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {profile.lgas.map((lga) => (
            <li key={lga.slug}>
              <Link
                href={lga.href}
                className="block rounded-lg border border-border bg-background px-4 py-3 hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-medium text-foreground">{lga.name}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {lga.hasFaacHistory ? `${lga.faacRecordCount} FAAC records` : "FAAC history not published yet"}
                  {lga.boundaryLoaded ? "" : " · Boundary not loaded"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </SectionCard>

      <SectionCard id="history-heading" title="Historical administrations" description="Former governors with completed terms, newest first.">
        <TenureList tenures={profile.historicalAdministrations} emptyText="No former governor records have been published for this state yet." />
      </SectionCard>
    </main>
  );
}
