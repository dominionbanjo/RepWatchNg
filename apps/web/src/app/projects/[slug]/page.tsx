import Link from "next/link";
import { notFound } from "next/navigation";

import { ProjectMap } from "@/components/geography/project-map";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/shared/error-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import { fetchResult, projectStatusLabel, type ProjectView, type SourceView } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

interface ProjectDetail extends ProjectView {
  description: string | null;
  ward: { name: string; slug: string } | null;
  constituency: { id: string; name: string; slug: string; kind: string } | null;
  implementingInstitution: { id: string; name: string; slug: string };
  startDate: string | null;
  expectedCompletionDate: string | null;
  actualCompletionDate: string | null;
  budgetLine: {
    id: string;
    description: string;
    approvedAmount: string | null;
    revisedAmount: string | null;
    currency: string;
    note: string;
  } | null;
  contracts: Array<{ slug: string; title: string; awardValue: string | null; currency: string; href: string }>;
  locations: Array<{
    id: string;
    label: string;
    isPrimary: boolean;
    lng: number | null;
    lat: number | null;
    coordinateKind: "EXACT" | "LGA_CENTROID" | null;
    state: { name: string; slug: string };
    lga: { name: string; slug: string } | null;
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

export default async function ProjectDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { status, data: project } = await fetchResult<ProjectDetail>(`/projects/${encodeURIComponent(slug)}`);
  if (status === 404) notFound();
  if (!project) {
    return (
      <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
        <ErrorState title="Project unavailable" description="This project could not be loaded. Reload to try again." />
      </main>
    );
  }

  const points = project.locations.flatMap((loc) =>
    loc.lng !== null && loc.lat !== null
      ? [{ id: loc.id, lng: loc.lng, lat: loc.lat, title: loc.label, href: `/projects/${project.slug}`, coordinateKind: loc.coordinateKind ?? undefined }]
      : [],
  );

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title={project.title}
        description={project.description ?? "No description has been published for this project yet."}
      />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Badge variant="outline">{projectStatusLabel(project.status)}</Badge>
        <VerificationIndicator status={project.verificationStatus} />
        <span className="text-sm text-muted-foreground">Last updated {formatDate(project.updatedAt)}</span>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Project facts</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label="Funding institution" value={project.fundingInstitution.name} />
            <Fact label="Implementing agency" value={project.implementingInstitution.name} />
            <Fact label="Tier" value={project.tier} />
            <Fact label="Category" value={project.category ?? "Not published"} />
            <Fact label="Budget year" value={project.budgetYear ?? "Not published"} />
            <Fact label="Location" value={project.locationLabel ?? "Not published"} />
            <Fact label="Ward" value={project.ward?.name ?? "Not published"} />
            <Fact label="Constituency" value={project.constituency?.name ?? "Not published"} />
            <Fact label="Started" value={formatDate(project.startDate)} />
            <Fact label="Expected completion" value={formatDate(project.expectedCompletionDate)} />
            <Fact label="Actual completion" value={formatDate(project.actualCompletionDate)} />
          </dl>
          <p className="mt-5 text-sm text-muted-foreground" role="note">
            Funding institution and implementing agency are different roles. The value of
            associated projects is never presented here as a personal allocation for any
            official.
          </p>
          {project.budgetLine ? (
            <div className="mt-5 border-t border-border pt-4">
              <h3 className="text-sm font-semibold text-foreground">Linked budget line</h3>
              <p className="mt-1 text-sm text-muted-foreground">{project.budgetLine.description}</p>
              <p className="mt-2 text-sm">
                Approved: <Money value={project.budgetLine.approvedAmount} currency={project.budgetLine.currency} /> · Revised:{" "}
                <Money value={project.budgetLine.revisedAmount} currency={project.budgetLine.currency} />
              </p>
              <p className="mt-1 text-xs text-muted-foreground">{project.budgetLine.note}</p>
            </div>
          ) : (
            <p className="mt-5 text-sm text-muted-foreground" role="status">
              No linked budget line has been published for this project yet.
            </p>
          )}
          {project.contracts.length > 0 ? (
            <div className="mt-5 border-t border-border pt-4">
              <h3 className="text-sm font-semibold text-foreground">Linked contracts</h3>
              <ul className="mt-2 space-y-2 text-sm">
                {project.contracts.map((c) => (
                  <li key={c.slug} className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link href={c.href} className="font-medium text-primary underline underline-offset-4">
                      {c.title}
                    </Link>
                    <Money value={c.awardValue} currency={c.currency} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Locations</CardTitle>
        </CardHeader>
        <CardContent>
          <ProjectMap points={points} />
          {project.locations.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground" role="status">
              No locations have been published for this project yet.
            </p>
          ) : (
            <ul className="mt-3 space-y-1 text-sm">
              {project.locations.map((loc) => (
                <li key={loc.id}>
                  {loc.label} · {loc.lga?.name ?? loc.state.name}
                  {loc.isPrimary ? " (primary)" : ""}
                  {loc.coordinateKind === "LGA_CENTROID" ? " · plotted at LGA centre" : ""}
                  {loc.coordinateKind === "EXACT" ? " · exact published point" : ""}
                </li>
              ))}
            </ul>
          )}
          {project.source ? (
            <p className="mt-4 text-sm text-muted-foreground">
              Source: {project.source.name}
              {project.source.documentName ? ` · ${project.source.documentName}` : ""}
            </p>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground" role="status">No source document has been published for this project yet.</p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
