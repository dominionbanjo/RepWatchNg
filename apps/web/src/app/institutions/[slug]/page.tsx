import Link from "next/link";
import { notFound } from "next/navigation";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import { fetchResult, type InstitutionProfileView } from "@/lib/api";

export const dynamic = "force-dynamic";

function formatMoney(value: number | null, currency: string): string {
  if (value === null) return "Not published";
  return `${currency} ${value.toLocaleString("en-NG", { maximumFractionDigits: 0 })}`;
}

export default async function InstitutionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { status, data } = await fetchResult<{ data: InstitutionProfileView }>(
    `/api/v1/institutions/${encodeURIComponent(slug)}`,
  );
  if (status === 404) notFound();
  if (!data) {
    return (
      <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
        <ErrorState title="Institution unavailable" description="This institution could not be loaded. Reload to try again." />
      </main>
    );
  }
  const institution = data.data;
  const subtitle = [institution.type, institution.tier, institution.state, institution.lga, institution.acronym]
    .filter(Boolean)
    .join(" · ");

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader title={institution.name} description={subtitle || "Public institution"} />
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <VerificationIndicator status={institution.verificationStatus} />
        {institution.source ? <span>Source: {institution.source.name}</span> : null}
        {institution.formerNames.length ? <span>Formerly: {institution.formerNames.join(", ")}</span> : null}
      </div>

      <div className="mt-8 grid gap-6 md:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Budgets</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>{institution.counts.budgets} published budget{institution.counts.budgets === 1 ? "" : "s"}</p>
            {institution.recentBudgets.map((b) => (
              <Link key={b.id} href={b.href} className="block underline-offset-2 hover:underline">
                {b.budgetYear} budget, approved {formatMoney(b.approvedAmount.value, b.approvedAmount.currency)}
              </Link>
            ))}
            {institution.recentBudgets.length === 0 ? <p className="text-muted-foreground">No published budget yet.</p> : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Contracts awarded</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>{institution.counts.contracts} documented contract{institution.counts.contracts === 1 ? "" : "s"}</p>
            {institution.recentContracts.map((c) => (
              <Link key={c.slug} href={c.href} className="block underline-offset-2 hover:underline">
                {c.title} ({formatMoney(c.contractAmount.value, c.contractAmount.currency)})
              </Link>
            ))}
            {institution.recentContracts.length === 0 ? <p className="text-muted-foreground">No documented contract yet.</p> : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Projects funded</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>{institution.counts.projectsFunded} funded project{institution.counts.projectsFunded === 1 ? "" : "s"}</p>
            {institution.recentProjects.map((p) => (
              <Link key={p.slug} href={p.href} className="block underline-offset-2 hover:underline">
                {p.title} ({p.status.replace(/_/g, " ").toLowerCase()})
              </Link>
            ))}
            {institution.recentProjects.length === 0 ? <p className="text-muted-foreground">No funded project published yet.</p> : null}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
