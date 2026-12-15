import Link from "next/link";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import { fetchJson, fetchResult, type StateSummaryView } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

interface OfficialListRow {
  fullName: string;
  slug: string;
  officeTitle: string;
  officeKind: string;
  tier: string;
  institution: { id: string; name: string; slug: string } | null;
  constituency: { id: string; name: string; slug: string; kind: string } | null;
  state: { name: string; slug: string; code: string } | null;
  lga: { name: string; slug: string; sourceCode: string } | null;
  party: { name: string; abbreviation: string | null } | null;
  tenureStart: string;
  isCurrent: boolean;
  verificationStatus: string;
}

type SearchParams = Record<string, string | string[] | undefined>;

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

export default async function OfficialsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const stateSlug = param(params, "state");
  const query = stateSlug ? `?state=${encodeURIComponent(stateSlug)}` : "";
  const [officialsResult, states] = await Promise.all([
    fetchResult<OfficialListRow[]>(`/officials${query}`),
    fetchJson<StateSummaryView[]>("/states"),
  ]);

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Elected officials"
        description="Public officeholders with verified source records, from the federal executive to LGA councils. Each entry links to the full profile with terms, party and constituency."
      />

      {states ? (
        <nav aria-label="Filter officials by state" className="mt-6 flex flex-wrap gap-2">
          <Link href="/officials">
            <Badge variant={!stateSlug ? "default" : "outline"}>All states</Badge>
          </Link>
          {states.map((s) => (
            <Link key={s.slug} href={`/officials?state=${s.slug}`}>
              <Badge variant={stateSlug === s.slug ? "default" : "outline"}>{s.name}</Badge>
            </Link>
          ))}
        </nav>
      ) : null}

      <div className="mt-6">
        {officialsResult.status === 0 || !officialsResult.data ? (
          <ErrorState title="Officials unavailable" description="The officials directory could not be loaded. Reload to try again." />
        ) : officialsResult.data.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-sm text-muted-foreground" role="status">
              No verified officials match this filter yet. Former officeholders stay listed with
              their former status once records are published.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <ul className="divide-y divide-border">
                {officialsResult.data.map((official) => (
                  <li key={`${official.slug}-${official.officeTitle}`}>
                    <Link
                      href={`/officials/${official.slug}`}
                      className="flex flex-col gap-1 px-5 py-4 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:items-start sm:justify-between"
                    >
                      <span>
                        <span className="font-medium text-foreground">{official.fullName}</span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          {official.officeTitle}
                          {official.party ? ` · ${official.party.name}` : ""}
                          {official.constituency ? ` · ${official.constituency.name}` : ""}
                          {official.lga ? ` · ${official.lga.name} LGA` : official.state ? ` · ${official.state.name}` : ""}
                        </span>
                        <span className="text-sm text-muted-foreground">
                          Since {formatDate(official.tenureStart)}
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2">
                        {official.isCurrent ? <Badge variant="success">Current</Badge> : <Badge variant="outline">Former</Badge>}
                        <VerificationIndicator status={official.verificationStatus} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </div>
    </main>
  );
}
