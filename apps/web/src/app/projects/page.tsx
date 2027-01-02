import type { Metadata } from "next";
import Link from "next/link";
import * as React from "react";

import { FeedFilters } from "@/components/home/feed-filters";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import {
  fetchJson,
  projectStatusLabel,
  qs,
  type LgaSummaryView,
  type ProjectView,
  type StateSummaryView,
} from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Projects",
  description:
    "Capital projects with funding and implementing institutions kept separate, locations and verification status.",
  alternates: { canonical: "/projects" },
  openGraph: {
    title: "Projects | RepWatch NG",
    description:
      "Capital projects with funding and implementing institutions kept separate, locations and verification status.",
    url: "/projects",
  },
};

type SearchParams = Record<string, string | string[] | undefined>;

function param(params: SearchParams, key: string): string | undefined {
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

async function ProjectsList({ params }: { params: SearchParams }) {
  const query = qs({
    state: param(params, "state"),
    lga: param(params, "lga"),
    q: param(params, "q"),
    category: param(params, "category"),
    status: param(params, "status"),
    year: param(params, "year"),
    limit: 50,
  });
  const result = await fetchJson<{ data: ProjectView[] }>(`/projects${query}`);
  if (!result) {
    return <ErrorState title="Projects unavailable" description="The project list could not be loaded. Reload to try again." />;
  }
  if (result.data.length === 0) {
    return (
      <Card>
        <CardContent className="py-10 text-sm text-muted-foreground" role="status">
          No projects match these filters yet. Symptoms of a gap, not a zero: published
          projects will appear here with their status, locations and funding institution.
        </CardContent>
      </Card>
    );
  }
  return (
    <div>
      <p className="mb-3 text-sm text-muted-foreground" role="status">
        {result.data.length} published project{result.data.length === 1 ? "" : "s"} shown.
      </p>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {result.data.map((project) => (
          <li key={project.slug}>
            <Card className="h-full">
              <CardHeader>
                <CardTitle className="text-base">
                  <Link href={project.href} className="underline-offset-4 hover:underline">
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
                {project.statusNote ? <p role="note">{project.statusNote}</p> : null}
                <p>{project.locationLabel ?? "Location not published"}</p>
                <p>Funding institution: {project.fundingInstitution.name}</p>
                <p className="flex items-center justify-between gap-2">
                  <span>Updated {formatDate(project.updatedAt)}</span>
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

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const [states, lgas, categoriesResult] = await Promise.all([
    fetchJson<StateSummaryView[]>("/states"),
    fetchJson<LgaSummaryView[]>("/lgas"),
    fetchJson<{ categories: string[] }>("/projects?limit=1"),
  ]);

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Projects"
        description="Tracked public projects across the nine lifecycle statuses (proposed, budgeted, procurement, awarded, ongoing, delayed, completed, abandoned, unverified), each with its evidence basis on the project page. Locations, funding institution and implementing agency stay separate roles. A stale update alone never marks a project abandoned. Filter by state, LGA, category, budget year and status; filters live in the URL."
      />
      <div className="mt-6">
        {states ? (
          <FeedFilters
            states={states.map((s) => ({ slug: s.slug, name: s.name }))}
            lgas={(lgas ?? []).map((l) => ({ slug: l.slug, name: l.name, stateSlug: l.state.slug }))}
            categories={categoriesResult?.categories ?? []}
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
          <ErrorState title="Filters unavailable" description="The state list could not be loaded. Reload to try again." />
        )}
      </div>
      <div className="mt-6">
        <React.Suspense fallback={<Skeleton className="h-72 w-full rounded-xl" />}>
          <ProjectsList params={params} />
        </React.Suspense>
      </div>
    </main>
  );
}
