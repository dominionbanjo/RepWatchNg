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
import { fetchResult, type ContractView, type SourceView } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

interface ContractDetail extends ContractView {
  periodStart: string | null;
  periodEnd: string | null;
  sourceIdentifier: string | null;
  project: { slug: string; title: string } | null;
  tender: {
    title: string;
    ocid: string | null;
    method: string | null;
    status: string | null;
    estimatedValue: string | null;
    currency: string;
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
            <Fact label="Contracting institution" value={contract.institution.name} />
            <Fact label="Contractor" value={contract.contractor?.name ?? "Not published"} />
            <Fact label="Award date" value={formatDate(contract.awardDate)} />
            <Fact label="Location" value={contract.locationLabel ?? "Not published"} />
            <Fact label="Method" value={contract.method ?? "Not published"} />
            <Fact label="Category" value={contract.category ?? "Not published"} />
            <Fact label="Reference (OCID)" value={contract.ocid ?? contract.sourceIdentifier ?? "Not published"} />
            <Fact
              label="Period"
              value={
                contract.periodStart || contract.periodEnd
                  ? `${formatDate(contract.periodStart)} to ${formatDate(contract.periodEnd)}`
                  : "Not published"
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
              <Money value={contract.tender.estimatedValue} currency={contract.tender.currency} />. Estimates
              are not award values and are never added to them.
            </p>
          ) : null}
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
          {contract.source ? (
            <p className="mt-5 text-sm text-muted-foreground">
              Source: {contract.source.name}
              {contract.source.documentName ? ` · ${contract.source.documentName}` : ""}
              {contract.source.sourceUrl ? (
                <>
                  {" · "}
                  <a href={contract.source.sourceUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline underline-offset-4">
                    Open source
                  </a>
                </>
              ) : null}
            </p>
          ) : (
            <p className="mt-5 text-sm text-muted-foreground" role="status">No source document has been published for this contract yet.</p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
