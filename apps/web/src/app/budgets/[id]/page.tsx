import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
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
import { RecordTimelineCard } from "@/components/shared/record-timeline";
import { fetchResult, type BudgetLineView, type SourceView } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

interface BudgetLineDetail extends Omit<BudgetLineView, "source"> {
  budget: BudgetLineView["budget"] & { title: string | null; status: string | null };
  expenditureBreakdown: {
    capitalAmount: string | null;
    recurrentAmount: string | null;
    unclassifiedAmount: string | null;
    capitalRecordCount: number;
    recurrentRecordCount: number;
    unclassifiedRecordCount: number;
    note: string;
  };
  sourceDocument: {
    name: string | null;
    sourceUrl: string | null;
    publisherName: string | null;
    publicationDate: string | null;
    reportingPeriod: { start: string | null; end: string | null };
    extractionMethod: string | null;
  } | null;
  source: SourceView | { name: string; slug: string } | null;
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm text-foreground">{value}</dd>
    </div>
  );
}

function stagePeriodLabel(stage: BudgetLineView["stages"][number]): string {
  const period = stage.reportingPeriod;
  if (typeof period === "string") return period;
  if (period.type === "FISCAL_YEAR") {
    return period.fiscalYear ? `Fiscal year ${period.fiscalYear}` : "Fiscal year not published";
  }
  if (period.type === "PERIOD") {
    if (period.start || period.end) {
      return `${formatDate(period.start)} to ${formatDate(period.end)}`;
    }
    return "Period not published";
  }
  return formatDate(period.date ?? null);
}

export default async function BudgetLinePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { status, data: line } = await fetchResult<BudgetLineDetail>(`/budget-lines/${encodeURIComponent(id)}`);
  if (status === 404) notFound();
  if (!line) {
    return (
      <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
        <ErrorState title="Budget line unavailable" description="This budget line could not be loaded. Reload to try again." />
      </main>
    );
  }

  const sourceName = line.sourceDocument?.name ?? line.source?.name ?? null;

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title={line.description}
        description="Budget line detail. Proposed, approved, revised, released and actual expenditure are separate money stages and are never summed together."
      />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Badge variant="outline">Fiscal year {line.fiscalYear}</Badge>
        <Badge variant="outline">{line.tier}</Badge>
        <VerificationIndicator status={line.verificationStatus} />
        <Link href="/budgets" className="text-sm font-medium text-primary underline underline-offset-4">
          Back to the budget explorer
        </Link>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Budget line facts</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label="Item" value={line.item} />
            <Fact label="MDA" value={line.institution.name} />
            <Fact label="Budget year" value={String(line.fiscalYear)} />
            <Fact label="Budget" value={line.budget.title ?? `Budget for fiscal year ${line.fiscalYear}`} />
            <Fact label="Category" value={line.categoryLabel ?? line.category ?? "Not published"} />
            <Fact label="Economic classification" value={line.economicClassification ?? "Not published"} />
            <Fact label="Budget code" value={line.budgetCode ?? "Not published"} />
            <Fact label="Project code" value={line.projectCode ?? "Not published"} />
            <Fact label="Funding source" value={line.fundingSource ?? "Not published"} />
            <Fact label="Project description" value={line.projectDescription ?? "Not published"} />
            <Fact
              label="Location"
              value={
                line.lga && line.state ? (
                  <Link
                    href={`/explore/states/${line.state.slug}/lgas/${line.lga.slug}`}
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    {line.locationLabel}
                  </Link>
                ) : (
                  (line.locationLabel ?? "Not published")
                )
              }
            />
            <Fact label="Ward" value={line.ward?.name ?? "Not published"} />
          </dl>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Money stages</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Stage</TableHead>
                <TableHead>Amount</TableHead>
                <TableHead>Reporting period</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {line.stages.map((stage) => (
                <TableRow key={stage.stage}>
                  <TableCell>{stage.stage === "APPROVED" ? "Original budget (approved)" : stage.label}</TableCell>
                  <TableCell>
                    <Money value={stage.amount} currency={stage.currency} className="font-medium" />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{stagePeriodLabel(stage)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-4 text-sm text-muted-foreground" role="note">
            Capital expenditure published for this line:{" "}
            <Money value={line.expenditureBreakdown.capitalAmount} currency={line.currency} /> (
            {line.expenditureBreakdown.capitalRecordCount} record{line.expenditureBreakdown.capitalRecordCount === 1 ? "" : "s"}).
            Recurrent expenditure: <Money value={line.expenditureBreakdown.recurrentAmount} currency={line.currency} /> (
            {line.expenditureBreakdown.recurrentRecordCount} record{line.expenditureBreakdown.recurrentRecordCount === 1 ? "" : "s"}).
            {line.expenditureBreakdown.note}
          </p>
        </CardContent>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Releases</CardTitle>
          </CardHeader>
          <CardContent>
            {line.releases.length === 0 ? (
              <p className="text-sm text-muted-foreground" role="status">
                No releases have been published for this line yet. Released money is its own stage, separate from the budget and from expenditure.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Period</TableHead>
                    <TableHead>Amount</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {line.releases.map((release, index) => (
                    <TableRow key={`${release.amount}-${index}`}>
                      <TableCell>
                        {formatDate(release.periodStart ?? release.releaseDate)} to {formatDate(release.periodEnd)}
                      </TableCell>
                      <TableCell>
                        <Money value={release.amount} currency={release.currency} />
                      </TableCell>
                      <TableCell>
                        <VerificationIndicator status={line.verificationStatus} iconOnly />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Actual expenditure</CardTitle>
          </CardHeader>
          <CardContent>
            {line.expenditures.length === 0 ? (
              <p className="text-sm text-muted-foreground" role="status">
                No actual expenditure has been published for this line yet. Nothing is shown as zero spend.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Period</TableHead>
                    <TableHead>Kind</TableHead>
                    <TableHead>Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {line.expenditures.map((expenditure, index) => (
                    <TableRow key={`${expenditure.amount}-${index}`}>
                      <TableCell>
                        {formatDate(expenditure.periodStart)} to {formatDate(expenditure.periodEnd)}
                      </TableCell>
                      <TableCell>
                        {expenditure.kind === "CAPITAL"
                          ? "Capital"
                          : expenditure.kind === "RECURRENT"
                            ? "Recurrent"
                            : "Kind not published"}
                      </TableCell>
                      <TableCell>
                        <Money value={expenditure.amount} currency={expenditure.currency} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Linked contracts and projects</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {line.contracts.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No published contract is linked to this budget line yet. Contract award values are a separate money stage and are never added to budget figures.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {line.contracts.map((contract) => (
                <li key={contract.slug} className="flex flex-wrap items-baseline justify-between gap-3 py-2">
                  <Link href={contract.href} className="font-medium text-primary underline underline-offset-4">
                    {contract.title}
                  </Link>
                  <span className="text-sm text-muted-foreground">
                    Award value <Money value={contract.awardValue} currency={contract.currency} /> · awarded {formatDate(contract.awardDate)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {line.projects.length > 0 ? (
            <ul className="divide-y divide-border">
              {line.projects.map((project) => (
                <li key={project.slug} className="flex flex-wrap items-baseline justify-between gap-3 py-2">
                  <Link href={project.href} className="font-medium text-primary underline underline-offset-4">
                    {project.title}
                  </Link>
                  <span className="text-sm text-muted-foreground">{project.status}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground" role="status">
              No published project is linked to this budget line yet.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Source document</CardTitle>
        </CardHeader>
        <CardContent>
          {line.sourceDocument || line.source ? (
            <dl className="grid gap-4 sm:grid-cols-2">
              <Fact label="Source" value={sourceName ?? "Not published"} />
              <Fact label="Publisher" value={line.sourceDocument?.publisherName ?? "Not published"} />
              <Fact label="Publication date" value={formatDate(line.sourceDocument?.publicationDate ?? null)} />
              <Fact
                label="Reporting period"
                value={
                  line.sourceDocument?.reportingPeriod.start || line.sourceDocument?.reportingPeriod.end
                    ? `${formatDate(line.sourceDocument.reportingPeriod.start)} to ${formatDate(line.sourceDocument.reportingPeriod.end)}`
                    : "Not published"
                }
              />
              <Fact label="Extraction method" value={line.sourceDocument?.extractionMethod ?? "Not published"} />
              <Fact
                label="Open source"
                value={
                  line.sourceDocument?.sourceUrl ? (
                    <a href={line.sourceDocument.sourceUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">
                      Open source document
                    </a>
                  ) : (
                    "No source link published"
                  )
                }
              />
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground" role="status">
              No source document has been published for this line yet.
            </p>
          )}
        </CardContent>
      </Card>
      <RecordTimelineCard recordType="BUDGET_LINE" recordRef={line.id} title="Change history" />
    </main>
  );
}
