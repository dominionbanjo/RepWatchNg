import type { Metadata } from "next";
import Link from "next/link";

import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import { fetchJson, fetchResult, qs, type StateSummaryView } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Officials",
  description:
    "Elected and appointed officials with offices, tenures and public contacts from public sources.",
  alternates: { canonical: "/officials" },
  openGraph: {
    title: "Officials | RepWatch NG",
    description:
      "Elected and appointed officials with offices, tenures and public contacts from public sources.",
    url: "/officials",
  },
};

interface OfficialListRow {
  fullName: string;
  slug: string;
  officeTitle: string;
  officeKind: string;
  appointmentKind: "ELECTED" | "APPOINTED";
  tier: string;
  level: string;
  institution: { id: string; name: string; slug: string } | null;
  constituency: { id: string; name: string; slug: string; kind: string } | null;
  state: { name: string; slug: string; code: string } | null;
  lga: { name: string; slug: string; sourceCode: string } | null;
  party: { name: string; slug?: string; abbreviation: string | null } | null;
  portraitUrl: string | null;
  tenureStart: string;
  tenureEnd: string | null;
  isCurrent: boolean;
  status: string;
  verificationStatus: string;
}

type SearchParams = Record<string, string | string[] | undefined>;

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

const selectClass =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

export default async function OfficialsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const query = qs({
    state: param(params, "state"),
    tier: param(params, "tier"),
    level: param(params, "level"),
    constituency: param(params, "constituency"),
    status: param(params, "status"),
    party: param(params, "party"),
    appointment: param(params, "appointment"),
    kind: param(params, "kind"),
    q: param(params, "q"),
  });
  const [officialsResult, states] = await Promise.all([
    fetchResult<OfficialListRow[]>(`/officials${query}`),
    fetchJson<StateSummaryView[]>("/states"),
  ]);

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Officials directory"
        description="Elected and appointed officeholders with verified source records, from the federal executive and legislature to LGA councils. Former officeholders stay listed with their terms. Each entry links to the full profile with terms, party, constituency, accountability records and sources."
      />

      <Card className="mt-6">
        <CardContent className="p-5">
          <form method="get" action="/officials" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Search name">
              <input
                name="q"
                type="search"
                defaultValue={param(params, "q") ?? ""}
                placeholder="Name contains"
                className={selectClass}
              />
            </Field>
            <Field label="State">
              <select name="state" defaultValue={param(params, "state") ?? ""} className={selectClass}>
                <option value="">All states</option>
                {(states ?? []).map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Government tier">
              <select name="tier" defaultValue={param(params, "tier") ?? ""} className={selectClass}>
                <option value="">All tiers</option>
                <option value="FEDERAL">Federal</option>
                <option value="STATE">State</option>
                <option value="LOCAL">Local (LGA)</option>
              </select>
            </Field>
            <Field label="Branch level">
              <select name="level" defaultValue={param(params, "level") ?? ""} className={selectClass}>
                <option value="">Executive and legislature</option>
                <option value="EXECUTIVE">Executive</option>
                <option value="LEGISLATURE">Legislature</option>
              </select>
            </Field>
            <Field label="Constituency (slug)">
              <input
                name="constituency"
                type="text"
                defaultValue={param(params, "constituency") ?? ""}
                placeholder="e.g. lagos-west"
                className={selectClass}
              />
            </Field>
            <Field label="Status">
              <select name="status" defaultValue={param(params, "status") ?? "current"} className={selectClass}>
                <option value="current">Current only</option>
                <option value="former">Former only</option>
                <option value="all">Current and former</option>
              </select>
            </Field>
            <Field label="Party (name, slug or abbreviation)">
              <input
                name="party"
                type="text"
                defaultValue={param(params, "party") ?? ""}
                placeholder="e.g. APC"
                className={selectClass}
              />
            </Field>
            <Field label="Appointment">
              <select name="appointment" defaultValue={param(params, "appointment") ?? ""} className={selectClass}>
                <option value="">Elected and appointed</option>
                <option value="ELECTED">Elected</option>
                <option value="APPOINTED">Appointed</option>
              </select>
            </Field>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
              >
                Apply filters
              </button>
              <Link
                href="/officials"
                className="inline-flex h-9 items-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent"
              >
                Reset
              </Link>
            </div>
          </form>
          <p className="mt-3 text-xs text-muted-foreground" role="note">
            Filters live in the URL. Appointed covers ministers, permanent secretaries,
            agency heads and council administrators. Former officeholders keep their
            terms under the Former or Current and former status.
          </p>
        </CardContent>
      </Card>

      <div className="mt-6">
        {officialsResult.status === 0 || !officialsResult.data ? (
          <ErrorState title="Officials unavailable" description="The officials directory could not be loaded. Reload to try again." />
        ) : officialsResult.data.length === 0 ? (
          <Card>
            <CardContent className="py-10 text-sm text-muted-foreground" role="status">
              No verified officials match these filters yet. Former officeholders stay listed with
              their former status once records are published.
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-0">
              <p className="border-b border-border px-5 py-3 text-sm text-muted-foreground" role="status">
                {officialsResult.data.length} tenure record{officialsResult.data.length === 1 ? "" : "s"} shown.
              </p>
              <ul className="divide-y divide-border">
                {officialsResult.data.map((official) => (
                  <li key={`${official.slug}-${official.officeTitle}-${official.tenureStart}`}>
                    <Link
                      href={`/officials/${official.slug}`}
                      className="flex flex-col gap-1 px-5 py-4 hover:bg-accent/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:items-start sm:justify-between"
                    >
                      <span className="flex items-start gap-3">
                        {official.portraitUrl ? (
                          // Portrait comes from a published source record; alt text names the person.
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={official.portraitUrl}
                            alt={`Portrait of ${official.fullName}`}
                            className="h-12 w-10 shrink-0 rounded border border-border object-cover"
                          />
                        ) : null}
                        <span>
                        <span className="font-medium text-foreground">{official.fullName}</span>
                        <span className="mt-1 block text-sm text-muted-foreground">
                          {official.officeTitle}
                          {official.party ? ` · ${official.party.name}` : ""}
                          {official.constituency ? ` · ${official.constituency.name}` : ""}
                          {official.lga ? ` · ${official.lga.name} LGA` : official.state ? ` · ${official.state.name}` : ""}
                        </span>
                        <span className="text-sm text-muted-foreground">
                          {formatDate(official.tenureStart)} to{" "}
                          {official.tenureEnd ? formatDate(official.tenureEnd) : "present"}
                        </span>
                        </span>
                      </span>
                      <span className="flex shrink-0 flex-wrap items-center gap-2">
                        <Badge variant={official.appointmentKind === "APPOINTED" ? "outline" : "secondary"}>
                          {official.appointmentKind === "APPOINTED" ? "Appointed" : "Elected"}
                        </Badge>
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
