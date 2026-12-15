import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import { fetchResult } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

interface OfficialProfile {
  fullName: string;
  slug: string;
  verificationStatus: string;
  lastVerifiedAt: string | null;
  hasSourceRecord: boolean;
  tenures: Array<{
    officeTitle: string;
    officeKind: string;
    tier: string;
    level: string;
    institution: { id: string; name: string; slug: string } | null;
    constituency: { id: string; name: string; slug: string; kind: string } | null;
    state: { name: string; slug: string; code: string } | null;
    lga: { name: string; slug: string; sourceCode: string } | null;
    startDate: string;
    endDate: string | null;
    isCurrent: boolean;
  }>;
  affiliations: Array<{
    party: { name: string; abbreviation: string | null };
    startDate: string;
    endDate: string | null;
  }>;
}

export default async function OfficialProfilePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { status, data: official } = await fetchResult<OfficialProfile>(`/officials/${encodeURIComponent(slug)}`);
  if (status === 404) notFound();
  if (!official) {
    return (
      <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
        <ErrorState title="Profile unavailable" description="This official profile could not be loaded. Reload to try again." />
      </main>
    );
  }

  const current = official.tenures.find((t) => t.isCurrent);
  const party = official.affiliations[0]?.party;

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title={official.fullName}
        description={
          current
            ? `${current.officeTitle}${party ? ` · ${party.name}` : ""}. ${current.isCurrent ? "Currently in post." : ""}`
            : "Former officeholder. Tenures below keep current and former service separate."
        }
      />
      <p className="mt-3 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <VerificationIndicator status={official.verificationStatus} />
        <span>Last verified {formatDate(official.lastVerifiedAt)}</span>
        <span>· Source record {official.hasSourceRecord ? "published" : "not published"}</span>
      </p>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Offices and terms</CardTitle>
        </CardHeader>
        <CardContent>
          {official.tenures.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No tenure records have been published for this person yet.
            </p>
          ) : (
            <ul className="space-y-4">
              {official.tenures.map((tenure) => (
                <li key={`${tenure.officeTitle}-${tenure.startDate}`} className="flex flex-wrap items-start justify-between gap-2 border-b border-border pb-3 last:border-0 last:pb-0">
                  <div>
                    <p className="font-medium text-foreground">{tenure.officeTitle}</p>
                    <p className="text-sm text-muted-foreground">
                      {tenure.institution?.name ?? "Institution not published"}
                      {tenure.constituency ? ` · ${tenure.constituency.name}` : ""}
                      {tenure.lga ? ` · ${tenure.lga.name} LGA` : tenure.state ? ` · ${tenure.state.name}` : ""}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {formatDate(tenure.startDate)} to {tenure.endDate ? formatDate(tenure.endDate) : "present"}
                    </p>
                  </div>
                  <Badge variant={tenure.isCurrent ? "success" : "outline"}>{tenure.isCurrent ? "Current" : "Former"}</Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Party affiliations</CardTitle>
        </CardHeader>
        <CardContent>
          {official.affiliations.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">No party affiliation has been published for this person.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {official.affiliations.map((a) => (
                <li key={`${a.party.name}-${a.startDate}`}>
                  {a.party.name}
                  {a.party.abbreviation ? ` (${a.party.abbreviation})` : ""} · {formatDate(a.startDate)} to{" "}
                  {a.endDate ? formatDate(a.endDate) : "present"}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-sm">
            <Link href="/find-representatives" className="font-medium text-primary underline underline-offset-4">
              Find who represents you by state and LGA
            </Link>
          </p>
        </CardContent>
      </Card>
    </main>
  );
}
