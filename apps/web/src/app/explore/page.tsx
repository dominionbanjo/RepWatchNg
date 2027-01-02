import type { Metadata } from "next";
import type { BoundaryCollection, ProjectPin } from "@repwatch/shared";
import { Landmark } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { ExploreSection } from "@/components/geography/explore-section";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { fetchJson, type LgaSummaryView, type StateSummaryView } from "@/lib/api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Explore Nigeria",
  description:
    "All 37 states and 774 local government areas with FAAC history, budgets and coverage gaps stated plainly.",
  alternates: { canonical: "/explore" },
  openGraph: {
    title: "Explore Nigeria | RepWatch NG",
    description:
      "All 37 states and 774 local government areas with FAAC history, budgets and coverage gaps stated plainly.",
    url: "/explore",
  },
};

type SearchParams = Record<string, string | string[] | undefined>;

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

async function ExploreBody({ params }: { params: SearchParams }) {
  const selectedStateSlug = param(params, "state") ?? null;
  const [states, allLgas, stateBoundaries, lgaBoundaries, pins] = await Promise.all([
    fetchJson<StateSummaryView[]>("/states"),
    fetchJson<LgaSummaryView[]>("/lgas"),
    fetchJson<BoundaryCollection>("/boundaries?kind=STATE"),
    selectedStateSlug
      ? fetchJson<BoundaryCollection>(`/boundaries?kind=LGA&state=${encodeURIComponent(selectedStateSlug)}`)
      : Promise.resolve(null),
    fetchJson<ProjectPin[]>(`/project-locations?limit=200${selectedStateSlug ? `&state=${encodeURIComponent(selectedStateSlug)}` : ""}`),
  ]);

  if (!states) {
    return (
      <ErrorState
        title="Nigeria explorer unavailable"
        description="The state list could not be loaded from the API. Reload to try again."
      />
    );
  }
  const selectedStateName = states.find((s) => s.slug === selectedStateSlug)?.name ?? null;
  const lgaOptions = (allLgas ?? []).map((l) => ({
    slug: l.slug,
    name: l.name,
    stateSlug: l.state.slug,
    href: `/explore/states/${l.state.slug}/lgas/${l.slug}`,
  }));

  return (
    <>
      <div className="mt-6">
        <ExploreSection
          states={states.map((s) => ({ slug: s.slug, name: s.name }))}
          allLgas={lgaOptions}
          selectedStateSlug={selectedStateSlug}
          selectedStateName={selectedStateName}
          stateBoundaries={stateBoundaries}
          lgaBoundaries={lgaBoundaries}
          pins={pins ?? []}
          basePath="/explore"
        />
      </div>

      <section aria-labelledby="federal-heading" className="mt-10">
        <h2 id="federal-heading" className="text-xl font-semibold text-foreground">
          Federal government
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          National budgets, federal contract awards and FAAC allocations to every tier. Each
          figure keeps its own money stage label.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Landmark className="h-4 w-4" aria-hidden="true" /> Approved federal budgets
              </CardTitle>
              <CardDescription>Approved amounts by fiscal year, with proposed and revised figures labelled separately.</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/budgets?tier=FEDERAL" className="text-sm font-medium text-primary underline underline-offset-4">
                Browse federal budgets
              </Link>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Documented federal awards</CardTitle>
              <CardDescription>Contract awards with institution, contractor, value and verification status.</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/contracts" className="text-sm font-medium text-primary underline underline-offset-4">
                Browse contracts
              </Link>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">FAAC allocations</CardTitle>
              <CardDescription>Intergovernmental transfers by tier and period, never presented as project budgets.</CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/allocations" className="text-sm font-medium text-primary underline underline-offset-4">
                Browse allocations
              </Link>
            </CardContent>
          </Card>
        </div>
      </section>

      <section aria-labelledby="states-heading" className="mt-10">
        <h2 id="states-heading" className="text-xl font-semibold text-foreground">
          States and the Federal Capital Territory
        </h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground" role="status">
          {states.length} states listed. Open a state to see its governor, budgets, FAAC history,
          procurement, projects, ministries, assembly representatives and every LGA.
        </p>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {states.map((state) => (
            <li key={state.slug}>
              <Card className="h-full">
                <CardHeader>
                  <CardTitle className="text-base">
                    <Link href={state.href} className="underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {state.name}
                      {state.isFederalCapital ? " (FCT)" : ""}
                    </Link>
                  </CardTitle>
                  <CardDescription>
                    {state.lgaCount} LGAs · {state.boundaryLoaded ? "Boundary loaded" : "Boundary not loaded yet (centroid shown)"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="text-sm text-muted-foreground">
                  {state.faacRecordCount > 0
                    ? `${state.faacRecordCount} published FAAC records name this state.`
                    : "No FAAC records published for this state yet."}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

export default async function ExplorePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Explore Nigeria"
        description="Hierarchy: Nigeria, the federal government, 36 states plus the Federal Capital Territory, 774 LGAs and their wards. Select a state, then an LGA. Every LGA has a profile page from the start, with explicit gaps where data is not published yet."
      />
      <React.Suspense fallback={<Skeleton className="mt-6 h-[440px] w-full rounded-xl" />}>
        <ExploreBody params={params} />
      </React.Suspense>
    </main>
  );
}
