import Link from "next/link";
import { notFound } from "next/navigation";

import type { ContractLifecycleStage } from "@repwatch/shared";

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
import { fetchResult, type ContractView, type SourceView } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

interface ContractDetail extends ContractView {
  periodStart: string | null;
  periodEnd: string | null;
  awardYear: number | null;
  duration: { periodStart: string | null; periodEnd: string | null; label: string } | null;
  lifecycle: ContractLifecycleStage[];
  relatedProjects: Array<{
    slug: string;
    title: string;
    status: string;
    category: string | null;
    href: string;
    locationLabel: string | null;
  }>;
  sourceIdentifier: string | null;
  project: { slug: string; title: string } | null;
  tender: {
    title: string;
    ocid: string | null;
    method: string | null;
    status: string | null;
    estimatedValue: string | null;
    currency: string;
    publishedDate: string | null;
    closeDate: string | null;
    source: SourceView | null;
  } | null;
  amendments: Array<{
    id: string;
    valueDelta: string;
    resultingValue: string | null;
    currency: string;
    reason: string | null;
    amendmentDate: string | null;
    verificationStatus: string;
  }>;
  payments: Array<{
    id: string;
    amount: string;
    currency: string;
    paymentDate: string | null;
    verificationStatus: string;
  }>;
  correctionHistory?: Array<{
    reference: string;
    fieldName: string;
    fieldLabel: string;
    previousValue: unknown;
    newValue: unknown;
    explanation: string;
    appliedAt: string | null;
  }>;
  source: SourceView | null;
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm text-foreground">{value}</dd>
    </div>
  );
}

export default async function ContractDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { status, data: contract } = await fetchResult<ContractDetail>(`/contracts/${encodeURIComponent(slug)}`);
  if (status === 404) notFound();
  if (!contract) {
    return (
      <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
        <ErrorState title="Contract unavailable" description="This contract could not be loaded. Reload to try again." />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title={contract.title} description="Documented contract award. Award value, tender estimate and payments are separate, labelled figures." />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Money value={contract.awardValue} currency={contract.currency} className="text-2xl font-semibold" />
        <VerificationIndicator status={contract.verificationStatus} />
        <Badge variant="outline">{contract.status}</Badge>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Award facts</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label="Procuring entity" value={contract.institution.name} />
            <Fact
              label="Contractor"
              value={
                contract.contractor ? (
                  <Link
                    href={`/contractors/${contract.contractor.slug}`}
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    {contract.contractor.name}
                  </Link>
                ) : (
                  "Not published"
                )
              }
            />
            <Fact label="Award date" value={formatDate(contract.awardDate)} />
            <Fact
              label="Award year"
              value={contract.awardYear ? String(contract.awardYear) : "Not published"}
            />
            <Fact label="Location" value={contract.locationLabel ?? "Not published"} />
            <Fact label="Method" value={contract.method ?? "Not published"} />
            <Fact label="Category" value={contract.category ?? "Not published"} />
            <Fact label="Reference (OCID)" value={contract.ocid ?? contract.sourceIdentifier ?? "Not published"} />
            <Fact
              label="Duration (contract period)"
              value={
                contract.duration?.label ??
                (contract.periodStart || contract.periodEnd
                  ? `${formatDate(contract.periodStart)} to ${formatDate(contract.periodEnd)}`
                  : "Not published")
              }
            />
            <Fact
              label="Related project"
              value={
                contract.project ? (
                  <Link href={`/projects/${contract.project.slug}`} className="font-medium text-primary underline underline-offset-4">
                    {contract.project.title}
                  </Link>
                ) : (
                  "No linked project published"
                )
              }
            />
          </dl>
          {contract.tender ? (
            <p className="mt-5 text-sm text-muted-foreground" role="note">
              Tender estimate for the linked tender:{" "}
              <Money value={contract.tender.estimatedValue} currency={contract.tender.currency} />.
              {contract.tender.publishedDate
                ? ` Tender published ${formatDate(contract.tender.publishedDate)}.`
                : ""}
              {contract.tender.closeDate ? ` Tender closed ${formatDate(contract.tender.closeDate)}.` : ""}{" "}
              Estimates are not award values and are never added to them.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Procurement lifecycle</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground" role="note">
            The five procurement stages from planning to implementation. A stage marked
            unavailable has no published record in the source data for this contract. Unavailable
            means undocumented, not that the stage failed or is incomplete.
          </p>
          <ol className="mt-4 divide-y divide-border">
            {(contract.lifecycle ?? []).map((stage, index) => (
              <li key={stage.key} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="font-medium">
                    {index + 1}. {stage.label}
                    {stage.date ? (
                      <span className="ml-2 text-sm font-normal text-muted-foreground">{formatDate(stage.date)}</span>
                    ) : null}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">{stage.detail}</p>
                  {stage.amount !== null ? (
                    <p className="mt-1 text-sm">
                      <Money value={stage.amount} currency={stage.currency} />{" "}
                      <span className="text-muted-foreground">
                        ({stage.key === "AWARD" ? "award value" : "documented payments"})
                      </span>
                    </p>
                  ) : null}
                </div>
                <Badge variant={stage.status === "DOCUMENTED" ? "default" : "outline"} className="shrink-0">
                  {stage.status === "DOCUMENTED" ? "Documented" : "Unavailable"}
                </Badge>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Amendments</CardTitle>
        </CardHeader>
        <CardContent>
          {contract.amendments.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No amendments have been published for this contract. An amendment never overwrites the original award value.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Value change</TableHead>
                  <TableHead>Resulting value</TableHead>
                  <TableHead>Reason</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contract.amendments.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell>{formatDate(a.amendmentDate)}</TableCell>
                    <TableCell><Money value={a.valueDelta} currency={a.currency} /></TableCell>
                    <TableCell><Money value={a.resultingValue} currency={a.currency} /></TableCell>
                    <TableCell>{a.reason ?? "Not published"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Correction history</CardTitle>
        </CardHeader>
        <CardContent>
          {(contract.correctionHistory ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No approved corrections have been applied to this contract. The award value above is the published
              source value.{" "}
              <Link
                href={`/report-correction?recordType=CONTRACT&reference=${encodeURIComponent(contract.slug)}`}
                className="text-primary underline underline-offset-4"
              >
                Request a correction
              </Link>
            </p>
          ) : (
            <div className="space-y-3">
              <ul className="space-y-2 text-sm">
                {(contract.correctionHistory ?? []).map((entry) => (
                  <li key={entry.reference} className="border-b border-border pb-2 last:border-0">
                    <span className="font-medium">{entry.fieldLabel}</span> changed from{" "}
                    {entry.fieldName === "awardValue" ? (
                      <Money value={typeof entry.previousValue === "string" ? entry.previousValue : null} currency={contract.currency} />
                    ) : (
                      <span className="font-medium">{entry.previousValue === null || entry.previousValue === undefined ? "Not published" : String(entry.previousValue)}</span>
                    )}{" "}
                    to{" "}
                    {entry.fieldName === "awardValue" ? (
                      <Money value={typeof entry.newValue === "string" ? entry.newValue : null} currency={contract.currency} />
                    ) : (
                      <span className="font-medium">{entry.newValue === null || entry.newValue === undefined ? "Not published" : String(entry.newValue)}</span>
                    )}
                    {entry.appliedAt ? ` on ${formatDate(entry.appliedAt)}` : ""}. The earlier published value stays
                    in this history and in the audit log, never overwritten silently.{" "}
                    <Link href={`/submission/${entry.reference}`} className="text-primary underline underline-offset-4">
                      Correction {entry.reference}
                    </Link>
                    <span className="block text-muted-foreground">{entry.explanation}</span>
                  </li>
                ))}
              </ul>
              <p className="text-sm">
                <Link
                  href={`/report-correction?recordType=CONTRACT&reference=${encodeURIComponent(contract.slug)}`}
                  className="text-primary underline underline-offset-4"
                >
                  Request another correction
                </Link>
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <RecordTimelineCard recordType="CONTRACT" recordRef={contract.slug} title="Change history" />

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Payments</CardTitle>
        </CardHeader>
        <CardContent>
          {contract.payments.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No payments have been published for this contract yet. Payments are a separate money stage from the award value.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {contract.payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{formatDate(p.paymentDate)}</TableCell>
                    <TableCell><Money value={p.amount} currency={p.currency} /></TableCell>
                    <TableCell><VerificationIndicator status={p.verificationStatus} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Related projects</CardTitle>
        </CardHeader>
        <CardContent>
          {(contract.relatedProjects ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No related project has been published for this contract yet.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {(contract.relatedProjects ?? []).map((project) => (
                <li key={project.slug} className="flex flex-wrap items-baseline justify-between gap-3 py-2">
                  <Link href={project.href} className="font-medium text-primary underline underline-offset-4">
                    {project.title}
                  </Link>
                  <span className="text-sm text-muted-foreground">
                    {project.status}
                    {project.locationLabel ? ` · ${project.locationLabel}` : ""}
                    {project.category ? ` · ${project.category}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Original documents</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2">
            <Fact
              label="Contract source"
              value={
                contract.source ? (
                  <>
                    {contract.source.name}
                    {contract.source.documentName ? ` · ${contract.source.documentName}` : ""}
                    {contract.source.sourceUrl ? (
                      <>
                        {" · "}
                        <a href={contract.source.sourceUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">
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
            <Fact
              label="Tender source"
              value={
                contract.tender?.source ? (
                  <>
                    {contract.tender.source.name}
                    {contract.tender.source.documentName ? ` · ${contract.tender.source.documentName}` : ""}
                    {contract.tender.source.sourceUrl ? (
                      <>
                        {" · "}
                        <a href={contract.tender.source.sourceUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">
                          Open source
                        </a>
                      </>
                    ) : null}
                  </>
                ) : contract.tender ? (
                  "No source document published for the tender yet"
                ) : (
                  "No linked tender published"
                )
              }
            />
          </dl>
        </CardContent>
      </Card>
    </main>
  );
}
