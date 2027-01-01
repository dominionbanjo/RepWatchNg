import Link from "next/link";
import { notFound } from "next/navigation";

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
import { fetchResult, type ContractorProfileView } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm text-foreground">{value}</dd>
    </div>
  );
}

export default async function ContractorProfilePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { status, data: contractor } = await fetchResult<ContractorProfileView>(
    `/contractors/${encodeURIComponent(slug)}`,
  );
  if (status === 404) notFound();
  if (!contractor) {
    return (
      <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
        <ErrorState title="Contractor unavailable" description="This contractor profile could not be loaded. Reload to try again." />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title={contractor.name}
        description="Contractor profile: every published award for this contractor, the total documented award value, and each contracting institution. Award values are shown only where a reviewed record publishes them."
      />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <VerificationIndicator status={contractor.verificationStatus} />
        <Link href="/contracts" className="text-sm font-medium text-primary underline underline-offset-4">
          Back to the contract explorer
        </Link>
      </div>

      <p className="mt-4 text-sm text-muted-foreground" role="note">
        {contractor.note}
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Published awards</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums" role="status">{contractor.awardCount}</p>
            <p className="text-xs text-muted-foreground">Awards dated {contractor.period}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Total documented value</p>
            <Money
              value={contractor.totalDocumentedValue}
              currency={contractor.currency}
              className="mt-1 block text-2xl font-semibold"
            />
            <p className="text-xs text-muted-foreground">
              {contractor.currencyTotals.length > 1
                ? "Awards span more than one currency, so no single-currency total is shown. Per-currency totals are listed below."
                : "Sum of published award values only"}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Awards with a published value</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums" role="status">{contractor.documentedAwardCount}</p>
            <p className="text-xs text-muted-foreground">
              The other {contractor.awardCount - contractor.documentedAwardCount} awards have no published value and stay out of the total.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Contracting institutions</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums" role="status">{contractor.institutions.length}</p>
            <p className="text-xs text-muted-foreground">Institutions that awarded work to this contractor</p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Contractor facts</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label="Name" value={contractor.name} />
            <Fact label="Registered name" value={contractor.registeredName ?? "Not published"} />
            <Fact label="Registration identifier" value={contractor.registrationIdentifier ?? "Not published"} />
            {contractor.currencyTotals.map((total) => (
              <Fact
                key={total.currency}
                label={`Documented value (${total.currency})`}
                value={
                  <>
                    <Money value={total.amount} currency={total.currency} />{" "}
                    <span className="text-muted-foreground">
                      from {total.documentedAwardCount} award{total.documentedAwardCount === 1 ? "" : "s"}
                    </span>
                  </>
                }
              />
            ))}
            <Fact
              label="Source"
              value={
                contractor.source ? (
                  <>
                    {contractor.source.name}
                    {contractor.source.documentName ? ` · ${contractor.source.documentName}` : ""}
                    {contractor.source.sourceUrl ? (
                      <>
                        {" · "}
                        <a href={contractor.source.sourceUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">
                          Open source
                        </a>
                      </>
                    ) : null}
                  </>
                ) : (
                  "No source document published yet"
                )
              }
            />
          </dl>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Contracting institutions</CardTitle>
        </CardHeader>
        <CardContent>
          {contractor.institutions.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No published awards for this contractor yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Contracting institution</TableHead>
                  <TableHead>Awards</TableHead>
                  <TableHead>Awards with a published value</TableHead>
                  <TableHead>Documented value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contractor.institutions.map((summary) => (
                  <TableRow key={summary.institution.id}>
                    <TableCell className="font-medium">{summary.institution.name}</TableCell>
                    <TableCell>{summary.awardCount}</TableCell>
                    <TableCell>{summary.documentedAwardCount}</TableCell>
                    <TableCell>
                      <Money value={summary.documentedValue} currency={summary.currency} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Award history</CardTitle>
          {contractor.awardsTruncated ? (
            <p className="text-sm text-muted-foreground" role="note">
              This contractor has more published awards than the {contractor.awardsListed ?? contractor.awards.length} listed here. Totals above cover the listed awards.
            </p>
          ) : null}
        </CardHeader>
        <CardContent>
          {contractor.awards.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No published awards for this contractor yet. Awards will appear here with institution, value and date as reviewed records are published.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {contractor.awards.map((award) => (
                <li key={award.slug} className="flex flex-col gap-2 px-1 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <Link href={award.href} className="font-medium text-foreground underline-offset-4 hover:underline">
                      {award.title}
                    </Link>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {award.institution.name}
                      {award.locationLabel ? ` · ${award.locationLabel}` : ""}
                      {award.ocid ? ` · Ref ${award.ocid}` : ""}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Awarded {formatDate(award.awardDate)}
                      {award.status ? ` · ${award.status}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
                    <Money value={award.awardValue} currency={award.currency} className="text-base font-semibold" />
                    <VerificationIndicator status={award.verificationStatus} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
