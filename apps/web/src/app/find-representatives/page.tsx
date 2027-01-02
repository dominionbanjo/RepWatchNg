import type { Metadata } from "next";
import type { RepresentativesResponse } from "@repwatch/shared";
import Link from "next/link";

import { RepresentativesFinderEntry } from "@/components/home/representatives-finder-entry";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import {
  fetchJson,
  fetchResult,
  type LgaProfileView,
  type StateSummaryView,
} from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Who represents you",
  description:
    "Find the people who represent your state, constituency and local government area.",
  alternates: { canonical: "/find-representatives" },
  openGraph: {
    title: "Who represents you | RepWatch NG",
    description:
      "Find the people who represent your state, constituency and local government area.",
    url: "/find-representatives",
  },
};

type SearchParams = Record<string, string | string[] | undefined>;

/** The eight finder levels (Section 19.5). President and Vice President form one level, as do Governor and Deputy Governor, so the ten slots group into eight levels. The API returns this grouping as `levels`; the local copy is only a fallback for an older payload. */
const LEVEL_GROUPS: Array<{ key: string; label: string; slots: string[] }> = [
  { key: "FEDERAL_EXECUTIVE", label: "President and Vice President", slots: ["PRESIDENT", "VICE_PRESIDENT"] },
  { key: "STATE_EXECUTIVE", label: "Governor and Deputy Governor", slots: ["GOVERNOR", "DEPUTY_GOVERNOR"] },
  { key: "SENATOR", label: "Senator", slots: ["SENATOR"] },
  { key: "HOUSE_MEMBER", label: "House of Representatives member", slots: ["HOUSE_MEMBER"] },
  { key: "STATE_ASSEMBLY_MEMBER", label: "State assembly member", slots: ["STATE_ASSEMBLY_MEMBER"] },
  { key: "LGA_CHAIRMAN", label: "LGA chairman", slots: ["LGA_CHAIRMAN"] },
  { key: "WARD_COUNCILLOR", label: "Ward councillor", slots: ["WARD_COUNCILLOR"] },
  { key: "ADMINISTRATOR", label: "Appointed administrators", slots: ["ADMINISTRATOR"] },
];

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

export default async function FindRepresentativesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await searchParams;
  const stateSlug = param(params, "state");
  const lgaSlug = param(params, "lga");
  const wardSlug = param(params, "ward");

  const [states, lgas, representatives, lgaDetail] = await Promise.all([
    fetchJson<StateSummaryView[]>("/states"),
    fetchJson<Array<{ slug: string; name: string; state: { slug: string } }>>("/lgas"),
    stateSlug
      ? fetchResult<RepresentativesResponse>(
          `/representatives?state=${encodeURIComponent(stateSlug)}${lgaSlug ? `&lga=${encodeURIComponent(lgaSlug)}` : ""}${wardSlug ? `&ward=${encodeURIComponent(wardSlug)}` : ""}`,
        )
      : Promise.resolve(null),
    stateSlug && lgaSlug
      ? fetchJson<LgaProfileView>(`/lgas/${encodeURIComponent(stateSlug)}/${encodeURIComponent(lgaSlug)}`)
      : Promise.resolve(null),
  ]);

  const wards = lgaDetail?.wards ?? [];
  const stateName = states?.find((s) => s.slug === stateSlug)?.name;
  const lgaName = lgas?.find((l) => l.slug === lgaSlug && l.state.slug === stateSlug)?.name;

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Who represents you?"
        description="Select your state and local government area, optionally your ward, to see the president down to your ward councillor. Every result links to the full profile; a slot with no verified record yet says so instead of disappearing."
      />

      <div className="mt-6 grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Your location</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {states ? (
              <RepresentativesFinderEntry
                states={states.map((s) => ({ slug: s.slug, name: s.name }))}
                lgas={(lgas ?? []).map((l) => ({ slug: l.slug, name: l.name, stateSlug: l.state.slug }))}
                initialState={stateSlug}
                initialLga={lgaSlug}
              />
            ) : (
              <ErrorState title="Location lists unavailable" description="The state and LGA lists could not be loaded. Reload to try again." />
            )}
            {stateSlug && lgaSlug ? (
              <form method="get" action="/find-representatives" className="space-y-2 border-t border-border pt-4">
                <input type="hidden" name="state" value={stateSlug} />
                <input type="hidden" name="lga" value={lgaSlug} />
                <label htmlFor="ward-select" className="text-xs font-medium text-muted-foreground">
                  Ward (optional)
                </label>
                <select
                  id="ward-select"
                  name="ward"
                  defaultValue={wardSlug ?? ""}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">All wards</option>
                  {wards.map((ward) => (
                    <option key={ward.slug} value={ward.slug}>
                      {ward.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
                >
                  Apply ward
                </button>
                {wards.length === 0 ? (
                  <p className="text-xs text-muted-foreground" role="status">
                    No ward list has been published for this LGA yet.
                  </p>
                ) : null}
              </form>
            ) : null}
          </CardContent>
        </Card>

        <div>
          {!stateSlug ? (
            <Card>
              <CardContent className="py-10 text-sm text-muted-foreground" role="status">
                Choose your state first. Results are grouped from president to ward councillor,
                and each person links to a full profile with their terms, party and
                constituency or district.
              </CardContent>
            </Card>
          ) : !representatives || representatives.status === 0 ? (
            <ErrorState
              title="Representatives unavailable"
              description="The representatives list could not be loaded. Reload to try again."
            />
          ) : representatives.status === 404 ? (
            <Card>
              <CardContent className="py-10 text-sm text-muted-foreground" role="status">
                That state was not found. Pick a state from the list.
              </CardContent>
            </Card>
          ) : (
            <>
              <p className="mb-4 text-sm text-muted-foreground" role="status">
                Showing representatives for {stateName ?? stateSlug}
                {lgaName ? `, ${lgaName} LGA` : ""}
                {wardSlug ? `, ward ${wardSlug}` : ""}. Searched {formatDate(representatives.data?.searchedAt)}.
              </p>
              <p className="mb-4 text-sm text-muted-foreground" role="note">
                Results are grouped into the eight levels: federal executive (president and
                vice president), state executive (governor and deputy governor), senator,
                House of Representatives member, state assembly member, LGA chairman, ward
                councillor and appointed administrators. Every person links to a full profile.
              </p>
              <div className="space-y-6">
                {(representatives.data?.levels ??
                  LEVEL_GROUPS.map((group) => ({
                    key: group.key,
                    label: group.label,
                    slots: group.slots
                      .map((slotKey) => representatives.data?.slots.find((s) => s.slot === slotKey))
                      .filter((s): s is NonNullable<typeof s> => Boolean(s)),
                  }))
                ).map((level) => (
                  <section key={level.key} aria-label={level.label}>
                    <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                      {level.label}
                    </h2>
                    <div className="space-y-4">
                      {level.slots.map((slot) => (
                        <Card key={slot.slot}>
                          <CardHeader>
                            <CardTitle className="text-base">{slot.label}</CardTitle>
                          </CardHeader>
                          <CardContent>
                            {slot.results.length === 0 ? (
                              <p className="text-sm text-muted-foreground" role="status">
                                {slot.emptyNotice}
                              </p>
                            ) : (
                              <ul className="space-y-3">
                                {slot.results.map((person) => (
                                  <li key={`${person.slug}-${person.officeTitle}`} className="flex flex-wrap items-start justify-between gap-2">
                                    <div>
                                      <Link href={person.href} className="font-medium text-foreground underline-offset-4 hover:underline">
                                        {person.fullName}
                                      </Link>
                                      <p className="text-sm text-muted-foreground">
                                        {person.officeTitle}
                                        {person.party ? ` · ${person.party.name}` : ""}
                                        {person.constituency ? ` · ${person.constituency.name}` : ""}
                                      </p>
                                      <p className="text-sm text-muted-foreground">In post since {formatDate(person.tenureStart)}</p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <Badge variant="success">Current</Badge>
                                      <VerificationIndicator status={person.verificationStatus} />
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
