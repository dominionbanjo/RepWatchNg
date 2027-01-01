import type { AccountabilityInsight, BoundaryCollection, CoverageStat, NationalStatistics, ProjectPin } from "@repwatch/shared";
import { ArrowRight, CheckCircle2, Clock3, FileSearch, FolderKanban, Landmark, Users } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { ExploreSection } from "@/components/geography/explore-section";
import { FeedFilters } from "@/components/home/feed-filters";
import { RepresentativesFinderEntry } from "@/components/home/representatives-finder-entry";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/shared/error-state";
import { Money } from "@/components/shared/money";
import { StatCard } from "@/components/shared/stat-card";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import {
  fetchJson,
  projectStatusLabel,
  qs,
  type ContractView,
  type LgaSummaryView,
  type ProjectView,
  type StateSummaryView,
} from "@/lib/api";
import { formatDate as formatDateDisplay } from "@/lib/format";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

function Section({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-heading`} className="mt-10">
      <h2 id={`${id}-heading`} className="text-xl font-semibold text-foreground">
        {title}
      </h2>
      {description ? <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function CardsSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading national overview">
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} className="h-32 w-full rounded-xl" />
      ))}
    </div>
  );
}

const STAT_ICONS: Record<string, typeof Landmark> = {
  approvedFederalBudget: Landmark,
  documentedContractAwards: FileSearch,
  faacAllocations: Users,
  trackedProjects: FolderKanban,
  completedProjects: CheckCircle2,
  projectsAwaitingVerification: Clock3,
};

function statValue(stat: CoverageStat): React.ReactNode {
  if (stat.key === "approvedFederalBudget" || stat.key === "documentedContractAwards" || stat.key === "faacAllocations") {
    return <Money value={stat.value} currency={stat.currency} />;
  }
  return stat.value === null ? "Not published" : String(stat.value);
}

function statDescription(stat: CoverageStat): string {
  const yearText = stat.year ? `${stat.year}. ` : "";
  const sourceText = stat.sourceName ? ` Source: ${stat.sourceName}.` : "";
  return `${yearText}${stat.coverageNote}${sourceText}`;
}

async function StatsSection() {
  const stats = await fetchJson<NationalStatistics>("/statistics");
  if (!stats) {
    return (
      <ErrorState
        title="National overview unavailable"
        description="The headline figures could not be loaded from the API. The rest of this page still works; reload to try the figures again."
      />
    );
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {stats.items.map((stat) => (
        <StatCard
          key={stat.key}
          title={stat.label}
          value={statValue(stat)}
          icon={STAT_ICONS[stat.key]}
          description={statDescription(stat)}
          href={stat.href}
        />
      ))}
    </div>
  );
}

async function ExploreMapSection({ params }: { params: SearchParams }) {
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
        title="Explore Nigeria map unavailable"
        description="The state list and map boundaries could not be loaded. Reload to try again; state pages remain reachable from the links below."
      />
    );
  }
  const selectedStateName = states.find((s) => s.slug === selectedStateSlug)?.name ?? null;
  return (
    <ExploreSection
      states={states.map((s) => ({ slug: s.slug, name: s.name }))}
      allLgas={(allLgas ?? []).map((l) => ({
        slug: l.slug,
        name: l.name,
        stateSlug: l.state.slug,
        href: `/explore/states/${l.state.slug}/lgas/${l.slug}`,
      }))}
      selectedStateSlug={selectedStateSlug}
      selectedStateName={selectedStateName}
      stateBoundaries={stateBoundaries}
      lgaBoundaries={lgaBoundaries}
      pins={pins ?? []}
      basePath="/"
    />
  );
}

async function RecentContractsSection() {
  const result = await fetchJson<{ data: ContractView[] }>("/contracts?limit=8");
  if (!result) {
    return (
      <ErrorState
        title="Recently awarded contracts unavailable"
        description="The contracts list could not be loaded. Reload to try again."
      />
    );
  }
  if (result.data.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-muted-foreground" role="status">
          No documented contract awards have been published yet. Awards will appear here with
          their institution, contractor, value, date, location and verification status as soon
          as reviewed records are published.
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardContent className="p-0">
        <ul className="divide-y divide-border">
          {result.data.map((contract) => (
            <li key={contract.slug} className="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <Link
                  href={contract.href}
                  className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {contract.title}
                </Link>
                <p className="mt-1 text-sm text-muted-foreground">
                  {contract.institution.name}
                  {contract.contractor ? ` · ${contract.contractor.name}` : " · Contractor not published"}
                </p>
                <p className="text-sm text-muted-foreground">
                  {formatDateDisplay(contract.awardDate)}
                  {contract.locationLabel ? ` · ${contract.locationLabel}` : " · Location not published"}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-start gap-1 sm:items-end">
                <Money value={contract.awardValue} currency={contract.currency} className="text-base font-semibold" />
                <VerificationIndicator status={contract.verificationStatus} />
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
      <div className="border-t border-border px-5 py-3">
        <Link href="/contracts" className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
          Browse all contracts <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    </Card>
  );
}

async function ProjectFeedList({ params }: { params: SearchParams }) {
  const query = qs({
    state: param(params, "state"),
    lga: param(params, "lga"),
    q: param(params, "q"),
    category: param(params, "category"),
    status: param(params, "status"),
    year: param(params, "year"),
    limit: 12,
  });
  const result = await fetchJson<{ data: ProjectView[]; categories: string[] }>(`/projects${query}`);
  if (!result) {
    return (
      <ErrorState
        title="Project feed unavailable"
        description="The project list could not be loaded. Reload to try again."
      />
    );
  }
  if (result.data.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-muted-foreground" role="status">
          No projects match these filters yet. Try clearing a filter, or check back once
          reviewed project records are published.
        </CardContent>
      </Card>
    );
  }
  return (
    <div>
      <p className="mb-3 text-sm text-muted-foreground" role="status">
        Showing {result.data.length} published project{result.data.length === 1 ? "" : "s"}.
        Community-reported observations stay out of this feed until verified.
      </p>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {result.data.map((project) => (
          <li key={project.slug}>
            <Card className="h-full">
              <CardHeader>
                <CardTitle className="text-base">
                  <Link href={project.href} className="underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {project.title}
                  </Link>
                </CardTitle>
                <CardDescription>
                  {projectStatusLabel(project.status)}
                  {project.budgetYear ? ` · Budget year ${project.budgetYear}` : ""}
                  {project.category ? ` · ${project.category}` : ""}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                <p>{project.locationLabel ?? "Location not published"}</p>
                <p>Funding institution: {project.fundingInstitution.name}</p>
                <p className="flex items-center justify-between gap-2">
                  <span>Updated {formatDateDisplay(project.updatedAt)}</span>
                  <VerificationIndicator status={project.verificationStatus} />
                </p>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function insightsData(): Promise<AccountabilityInsight[] | null> {
  const result = await fetchJson<{ insights: AccountabilityInsight[] }>("/insights");
  return result?.insights ?? null;
}

async function InsightsSection() {
  const insights = await insightsData();
  if (!insights) {
    return (
      <ErrorState
        title="Accountability insights unavailable"
        description="The insights could not be loaded. Reload to try again."
      />
    );
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {insights.map((insight) => (
        <Card key={insight.key} className="h-full">
          <CardHeader>
            <CardTitle className="text-base">{insight.title}</CardTitle>
            <CardDescription>{insight.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Period: {insight.period}. Source: {insight.source}.
            </p>
            {insight.items.length === 0 ? (
              <p className="text-sm text-muted-foreground" role="status">
                {insight.coverageNote}
              </p>
            ) : (
              <>
                <ul className="space-y-2">
                  {insight.items.map((item, index) => (
                    <li key={`${item.label}-${index}`} className="flex items-baseline justify-between gap-3 text-sm">
                      {item.href ? (
                        <Link href={item.href} className="min-w-0 font-medium text-foreground underline-offset-4 hover:underline">
                          {item.label}
                        </Link>
                      ) : (
                        <span className="min-w-0">{item.label}</span>
                      )}
                      <span className="shrink-0 text-right">
                        {item.currency ? (
                          <Money value={item.value} currency={item.currency} />
                        ) : (
                          <span className="font-mono tabular-nums">{String(item.value)}</span>
                        )}
                        {item.note ? <span className="block text-xs text-muted-foreground">{item.note}</span> : null}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">{insight.coverageNote}</p>
              </>
            )}
            <Link href={insight.href} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
              View the underlying records <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

async function FinderEntrySection({ params }: { params: SearchParams }) {
  const [states, lgas] = await Promise.all([
    fetchJson<StateSummaryView[]>("/states"),
    fetchJson<LgaSummaryView[]>("/lgas"),
  ]);
  if (!states) {
    return (
      <ErrorState
        title="Representatives finder unavailable"
        description="The state and LGA lists could not be loaded. Reload to try again."
      />
    );
  }
  return (
    <RepresentativesFinderEntry
      states={states.map((s) => ({ slug: s.slug, name: s.name }))}
      lgas={(lgas ?? []).map((l) => ({ slug: l.slug, name: l.name, stateSlug: l.state.slug }))}
      initialState={param(params, "state")}
      initialLga={param(params, "lga")}
    />
  );
}

export default async function HomePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const [statesForFilters, lgasForFilters, projectCategoriesResult] = await Promise.all([
    fetchJson<StateSummaryView[]>("/states"),
    fetchJson<LgaSummaryView[]>("/lgas"),
    fetchJson<{ categories: string[] }>("/projects?limit=1"),
  ]);

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16">
      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <header className="rounded-xl border border-border bg-surface p-6 sm:p-8">
          <p className="font-mono text-sm text-muted-foreground">RepWatch NG</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            What is happening with public money in Nigeria?
          </h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Approved budgets, FAAC allocations, contract awards and tracked projects, from
            federal ministries to your local government area. Every figure shows its year,
            source coverage and verification status, and links to the records behind it. No
            account is needed.
          </p>
        </header>
        <section
          aria-labelledby="finder-heading"
          className="rounded-xl border border-border bg-surface p-6"
        >
          <h2 id="finder-heading" className="text-lg font-semibold text-foreground">
            Who represents you?
          </h2>
          <p className="mb-4 mt-1 text-sm text-muted-foreground">
            Pick your state and LGA to see the president to your ward councillor, each with a
            link to the full profile.
          </p>
          <React.Suspense fallback={<Skeleton className="h-40 w-full rounded-lg" />}>
            <FinderEntrySection params={params} />
          </React.Suspense>
        </section>
      </div>

      <Section
        id="overview"
        title="National overview"
        description="Each headline figure carries its year and source coverage next to the number. Clicking a figure opens the filtered records behind it."
      >
        <React.Suspense fallback={<CardsSkeleton />}>
          <StatsSection />
        </React.Suspense>
      </Section>

      <Section
        id="explore"
        title="Explore Nigeria"
        description="Select a state on the map or from the list to see its LGAs, then open any LGA profile. Map selections write the same state and LGA filters the tables use."
      >
        <React.Suspense fallback={<Skeleton className="h-[440px] w-full rounded-xl" />}>
          <ExploreMapSection params={params} />
        </React.Suspense>
      </Section>

      <Section
        id="recent-contracts"
        title="Recently awarded contracts"
        description="The latest documented awards, each with its institution, contractor, value, award date, location and verification status."
      >
        <React.Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
          <RecentContractsSection />
        </React.Suspense>
      </Section>

      <Section
        id="project-feed"
        title="Project feed near communities"
        description="Published projects you can filter by state, LGA, category, budget year and status. The filters live in the URL, so a filtered feed can be shared."
      >
        <div className="mb-4">
          <React.Suspense fallback={<Skeleton className="h-20 w-full rounded-lg" />}>
            {statesForFilters ? (
              <FeedFilters
                states={statesForFilters.map((s) => ({ slug: s.slug, name: s.name }))}
                lgas={(lgasForFilters ?? []).map((l) => ({ slug: l.slug, name: l.name, stateSlug: l.state.slug }))}
                categories={projectCategoriesResult?.categories ?? []}
                initial={{
                  state: param(params, "state"),
                  lga: param(params, "lga"),
                  q: param(params, "q"),
                  category: param(params, "category"),
                  status: param(params, "status"),
                  year: param(params, "year"),
                }}
              />
            ) : (
              <ErrorState title="Filters unavailable" description="The state list could not be loaded, so filters are paused. Reload to try again." />
            )}
          </React.Suspense>
        </div>
        <React.Suspense fallback={<CardsSkeleton count={3} />}>
          <ProjectFeedList params={params} />
        </React.Suspense>
      </Section>

      <Section
        id="insights"
        title="Public accountability insights"
        description="Comparisons drawn from the published records, each stating its period, source and coverage limits. Rankings describe published data only; absence usually means unpublished, not zero."
      >
        <React.Suspense fallback={<CardsSkeleton count={4} />}>
          <InsightsSection />
        </React.Suspense>
      </Section>
    </main>
  );
}
