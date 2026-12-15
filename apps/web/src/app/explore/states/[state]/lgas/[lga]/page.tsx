import type { BoundaryCollection, ProjectPin } from "@repwatch/shared";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AllocationTrendChart } from "@/components/charts/allocation-trend-chart";
import { TabsShell, type ExplorerTab } from "@/components/explorer/tabs-shell";
import { ProfileMap } from "@/components/geography/profile-map";
import { Badge } from "@/components/ui/badge";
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
import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import {
  apiUrl,
  fetchJson,
  fetchResult,
  projectStatusLabel,
  type LgaProfileView,
} from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

function Gap({ title, body }: { title: string; body: string }) {
  return <EmptyState title={title} description={body} />;
}

function monthlySeries(lga: LgaProfileView): { points: Array<{ period: string; amount: number }>; period: string; source: string } {
  const byMonth = new Map<string, number>();
  for (const row of lga.faacHistory) {
    const date = new Date(row.periodStart);
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    byMonth.set(key, (byMonth.get(key) ?? 0) + Number(row.amount));
  }
  const points = [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, amount]) => {
    const [year, m] = month.split("-");
    const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return { period: `${names[Number(m) - 1]} ${year}`, amount };
  });
  const sources = [...new Set(lga.faacHistory.map((r) => r.source?.name).filter(Boolean) as string[])];
  const first = lga.faacHistory[0]?.periodStart;
  const last = lga.faacHistory[lga.faacHistory.length - 1]?.periodStart;
  return {
    points,
    period: first && last ? `${formatDate(first)} to ${formatDate(last)}` : "Period not published",
    source: sources.length ? sources.slice(0, 3).join(", ") : "Published FAAC records for this LGA",
  };
}

export default async function LgaPage({
  params,
}: {
  params: Promise<{ state: string; lga: string }>;
}) {
  const { state: stateSlug, lga: lgaSlug } = await params;
  const { status, data: lga } = await fetchResult<LgaProfileView>(
    `/lgas/${encodeURIComponent(stateSlug)}/${encodeURIComponent(lgaSlug)}`,
  );
  if (status === 404) notFound();
  if (!lga) {
    return (
      <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
        <ErrorState title="LGA page unavailable" description="This LGA profile could not be loaded from the API. Reload to try again." />
      </main>
    );
  }

  const [stateBoundaries, lgaBoundaries, pins] = await Promise.all([
    fetchJson<BoundaryCollection>("/boundaries?kind=STATE"),
    fetchJson<BoundaryCollection>(`/boundaries?kind=LGA&state=${encodeURIComponent(lga.state.slug)}`),
    fetchJson<ProjectPin[]>(`/project-locations?state=${encodeURIComponent(lga.state.slug)}&lga=${encodeURIComponent(lga.slug)}&limit=100`),
  ]);

  const series = monthlySeries(lga);
  const csvHref = apiUrl(`/allocations.csv?state=${encodeURIComponent(lga.state.slug)}&lga=${encodeURIComponent(lga.slug)}`);

  const overviewTab = (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Profile</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
          <p>
            <span className="text-muted-foreground">State: </span>
            <Link href={`/explore/states/${lga.state.slug}`} className="font-medium text-primary underline underline-offset-4">
              {lga.state.name}
            </Link>
          </p>
          <p>
            <span className="text-muted-foreground">Source code: </span>
            <span className="font-mono tabular-nums">{lga.sourceCode}</span>
          </p>
          <p>
            <span className="text-muted-foreground">Council: </span>
            {lga.council ? lga.council.name : "Not published yet"}
          </p>
          <p>
            <span className="text-muted-foreground">Boundary: </span>
            {lga.boundaryLoaded ? "Loaded into PostGIS (geoBoundaries, GRID3, CC BY 4.0)" : "Not loaded yet; the map shows the LGA centroid marker"}
          </p>
          <p>
            <span className="text-muted-foreground">Centre: </span>
            {lga.latitude !== null && lga.longitude !== null
              ? `${lga.latitude.toFixed(3)}, ${lga.longitude.toFixed(3)}`
              : "Not published"}
          </p>
          <p>
            <span className="text-muted-foreground">Wards: </span>
            {lga.wards.length} listed below
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Current leadership</CardTitle>
        </CardHeader>
        <CardContent>
          {lga.currentOfficials.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No verified current leadership records have been published for {lga.name} yet. See the Leadership tab for the full history once records land.
            </p>
          ) : (
            <ul className="space-y-2 text-sm">
              {lga.currentOfficials.map((o) => (
                <li key={`${o.slug}-${o.officeTitle}`} className="flex items-baseline justify-between gap-3">
                  <span>
                    <Link href={`/officials/${o.slug}`} className="font-medium underline-offset-4 hover:underline">
                      {o.fullName}
                    </Link>{" "}
                    <span className="text-muted-foreground">· {o.officeTitle}</span>
                  </span>
                  <VerificationIndicator status={o.verificationStatus} iconOnly />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Wards</CardTitle>
        </CardHeader>
        <CardContent>
          {lga.wards.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">No ward list has been published for {lga.name} yet.</p>
          ) : (
            <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {lga.wards.map((ward) => (
                <li key={ward.slug} className="rounded-md border border-border px-3 py-2">
                  {ward.name}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {lga.coverageGaps.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">What is not published yet</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {lga.coverageGaps.map((gap) => (
                <li key={gap}>{gap}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );

  const allocationsTab =
    lga.faacHistory.length === 0 ? (
      <Gap title="No allocation history published yet" body={lga.faacGapNotice ?? `No FAAC allocation history has been published for ${lga.name} yet. Nothing is shown as zero.`} />
    ) : (
      <div className="space-y-6">
        <AllocationTrendChart
          title={`Monthly FAAC allocations for ${lga.name}`}
          data={series.points}
          period={series.period}
          source={series.source}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild>
            <a href={csvHref}>Download allocations table (CSV)</a>
          </Button>
          <p className="text-xs text-muted-foreground">{lga.allocationLabel}</p>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Period</TableHead>
              <TableHead>Tier</TableHead>
              <TableHead>Amount</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Source</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lga.faacHistory.map((row) => (
              <TableRow key={row.id}>
                <TableCell>
                  {formatDate(row.periodStart)} to {formatDate(row.periodEnd)}
                </TableCell>
                <TableCell>{row.tier}</TableCell>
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
      </div>
    );

  const budgetsTab =
    lga.budgetsByYear.length === 0 ? (
      <Gap title="No annual budgets published yet" body={`No annual budget lines have been published for ${lga.name} yet. Proposed, approved, revised, released and expenditure figures will appear here by fiscal year, each labelled separately.`} />
    ) : (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Year</TableHead>
            <TableHead>Proposed</TableHead>
            <TableHead>Approved</TableHead>
            <TableHead>Revised</TableHead>
            <TableHead>Released</TableHead>
            <TableHead>Expenditure</TableHead>
            <TableHead>Lines</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lga.budgetsByYear.map((row) => (
            <TableRow key={row.fiscalYear}>
              <TableCell>{row.fiscalYear}</TableCell>
              <TableCell><Money value={row.proposedAmount} currency={row.currency} /></TableCell>
              <TableCell><Money value={row.approvedAmount} currency={row.currency} /></TableCell>
              <TableCell><Money value={row.revisedAmount} currency={row.currency} /></TableCell>
              <TableCell><Money value={row.releasedAmount} currency={row.currency} /></TableCell>
              <TableCell><Money value={row.expenditureAmount} currency={row.currency} /></TableCell>
              <TableCell>{row.lineCount}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );

  const contractsTab =
    lga.contracts.length === 0 ? (
      <Gap title="No procurement records published yet" body={`No contracts naming ${lga.name} have been published yet. Documented awards will appear here with institution, contractor, award value, date and verification status.`} />
    ) : (
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface px-5">
        {lga.contracts.map((c) => (
          <li key={c.slug} className="flex flex-col gap-1 py-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <Link href={c.href} className="font-medium underline-offset-4 hover:underline">
                {c.title}
              </Link>
              <p className="text-sm text-muted-foreground">
                {c.institution.name}
                {c.contractor ? ` · ${c.contractor.name}` : ""}
              </p>
              <p className="text-sm text-muted-foreground">{formatDate(c.awardDate)}</p>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
              <Money value={c.awardValue} currency={c.currency} className="font-semibold" />
              <VerificationIndicator status={c.verificationStatus} />
            </div>
          </li>
        ))}
      </ul>
    );

  const projectsTab =
    lga.projects.length === 0 ? (
      <Gap title="No tracked projects published yet" body={`No projects have been published for ${lga.name} yet. Tracked projects and their locations will appear here once reviewed records land.`} />
    ) : (
      <ul className="grid gap-4 sm:grid-cols-2">
        {lga.projects.map((p) => (
          <li key={p.slug}>
            <Card className="h-full">
              <CardHeader>
                <CardTitle className="text-base">
                  <Link href={p.href} className="underline-offset-4 hover:underline">
                    {p.title}
                  </Link>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <p>
                  <Badge variant="outline">{projectStatusLabel(p.status)}</Badge>
                  {p.budgetYear ? ` · Budget year ${p.budgetYear}` : ""}
                  {p.category ? ` · ${p.category}` : ""}
                </p>
                <p>Funding institution: {p.fundingInstitution.name}</p>
                {p.locations.length > 0 ? <p>{p.locations.join("; ")}</p> : null}
                <VerificationIndicator status={p.verificationStatus} />
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    );

  const leadershipTab =
    lga.leadership.length === 0 ? (
      <Gap title="No leadership records published yet" body={`No council leadership records have been published for ${lga.name} yet. Current and former officeholders will appear here with their terms.`} />
    ) : (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>Office</TableHead>
            <TableHead>Term</TableHead>
            <TableHead>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lga.leadership.map((person) => (
            <TableRow key={`${person.slug}-${person.officeTitle}-${person.tenureStart}`}>
              <TableCell>
                <Link href={person.href} className="font-medium underline-offset-4 hover:underline">
                  {person.fullName}
                </Link>
              </TableCell>
              <TableCell>{person.officeTitle}</TableCell>
              <TableCell>
                {formatDate(person.tenureStart)} to {person.tenureEnd ? formatDate(person.tenureEnd) : "present"}
              </TableCell>
              <TableCell>
                <Badge variant={person.isCurrent ? "success" : "outline"}>{person.isCurrent ? "Current" : "Former"}</Badge>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );

  const documentsTab =
    lga.documents.length === 0 ? (
      <Gap title="No source documents published yet" body={`No source documents are attached to published records for ${lga.name} yet. Budget documents, award notices and gazettes will be listed here with their publisher and licence note.`} />
    ) : (
      <ul className="space-y-3">
        {lga.documents.map((doc, index) => (
          <li key={`${doc.name}-${doc.documentName ?? ""}-${index}`} className="rounded-xl border border-border bg-surface px-5 py-4">
            <p className="font-medium text-foreground">{doc.documentName ?? doc.name}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Publisher: {doc.publisherName ?? doc.name}
            </p>
            {doc.sourceUrl ? (
              <p className="mt-1 text-sm">
                <a href={doc.sourceUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">
                  Open source document
                </a>
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">No public link published for this document yet.</p>
            )}
          </li>
        ))}
      </ul>
    );

  const publicReportsTab = (
    <Gap
      title="No public reports published for this LGA yet"
      body="Citizen observations are published here after moderation, so unverified claims never stand as fact. Report a project or send a correction through the reporting pages; accepted reports will appear under this tab with their moderation outcome."
    />
  );

  const tabs: ExplorerTab[] = [
    { value: "overview", label: "Overview", content: overviewTab },
    { value: "allocations", label: "Allocations", content: allocationsTab },
    { value: "budgets", label: "Budgets", content: budgetsTab },
    { value: "contracts", label: "Contracts", content: contractsTab },
    { value: "projects", label: "Projects", content: projectsTab },
    { value: "leadership", label: "Leadership", content: leadershipTab },
    { value: "documents", label: "Documents", content: documentsTab },
    { value: "public-reports", label: "Public reports", content: publicReportsTab },
  ];

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title={`${lga.name} LGA`}
        description={`${lga.name} local government area, ${lga.state.name}. ${lga.hasFaacHistory ? "Published FAAC history is charted in the Allocations tab." : "Allocation history has not been published yet; the tab says so plainly instead of showing zeros."}`}
      />

      <div className="mt-6">
        <ProfileMap
          stateBoundaries={stateBoundaries}
          lgaBoundaries={lgaBoundaries}
          selectedStateSlug={lga.state.slug}
          selectedLgaId={`${lga.state.slug}/${lga.slug}`}
          pins={pins ?? []}
          label={`Map of ${lga.state.name} with ${lga.name} highlighted`}
        />
      </div>

      <TabsShell tabs={tabs} />
    </main>
  );
}
