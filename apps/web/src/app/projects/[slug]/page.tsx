import Link from "next/link";
import { notFound } from "next/navigation";

import { ProjectMap } from "@/components/geography/project-map";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/shared/error-state";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { VerificationIndicator } from "@/components/shared/verification-indicator";
import { RecordTimelineCard } from "@/components/shared/record-timeline";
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
  budgetAmount?: string | null;
  budgetAmountStage?: string;
  contractAmount?: string | null;
  contractAmountStage?: string;
  contracts: Array<{
    slug: string;
    title: string;
    awardValue: string | null;
    currency: string;
    href: string;
    contractor: { slug: string; name: string } | null;
  }>;
  contractors: Array<{ slug: string; name: string; href: string }>;
  statusEvidence: {
    status: string;
    label: string;
    meaning: string;
    basis: string[];
    evidence: Array<{
      evidenceType: string;
      title: string | null;
      detail: string | null;
      capturedAt: string | null;
      source: SourceView | null;
    }>;
    missingEvidence: string[];
    schedule: { expectedCompletionDate: string | null; documented: boolean; citation: string } | null;
    staleUpdateNote: string | null;
    abandonedBasis: string | null;
  };
  evidence: Array<{
    id: string;
    evidenceType: string;
    title: string | null;
    description: string | null;
    sourceUrl: string | null;
    capturedAt: string | null;
    verificationStatus: string;
    source: SourceView | null;
  }>;
  attributions: Array<{
    role: string;
    official: { fullName: string; slug: string; href: string } | null;
    institution: { id: string; name: string; slug: string } | null;
    officeTitle: string | null;
    evidenceNote: string | null;
    verificationStatus: string;
    source: SourceView | null;
  }>;
  commitments: Array<{
    commitmentText: string;
    commitmentDate: string | null;
    dueDate: string | null;
    status: string;
    official: { fullName: string; slug: string; href: string } | null;
    source: SourceView | null;
  }>;
  locations: Array<{
    id: string;
    label: string;
    isPrimary: boolean;
    lng: number | null;
    lat: number | null;
    coordinateKind: "EXACT" | "LGA_CENTROID" | null;
    state: { name: string; slug: string };
    lga: { name: string; slug: string } | null;
    ward: { name: string; slug: string } | null;
  }>;
  citizenReports?: Array<{
    reference: string;
    observationKind: string;
    observationLabel: string;
    description: string;
    publishedAt: string;
    evidenceFileCount: number;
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
        <Link
          href={`/report-project?project=${encodeURIComponent(project.title)}&projectSlug=${encodeURIComponent(project.slug)}`}
          className="text-sm font-medium text-primary underline underline-offset-4"
        >
          Report an observation on this project
        </Link>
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
            {project.budgetAmount ? (
              <Fact
                label={`Budget amount (${project.budgetAmountStage ?? "budget stage"})`}
                value={<Money value={project.budgetAmount} currency="NGN" />}
              />
            ) : null}
            {project.contractAmount ? (
              <Fact
                label={`Contract amount (${project.contractAmountStage ?? "award stage"})`}
                value={<Money value={project.contractAmount} currency="NGN" />}
              />
            ) : null}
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
                    <span>
                      <Link href={c.href} className="font-medium text-primary underline underline-offset-4">
                        {c.title}
                      </Link>
                      {c.contractor ? (
                        <span className="block text-xs text-muted-foreground">
                          Contractor:{" "}
                          <Link href={`/contractors/${c.contractor.slug}`} className="underline underline-offset-4">
                            {c.contractor.name}
                          </Link>
                        </span>
                      ) : null}
                    </span>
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
          <CardTitle className="text-base">Status evidence</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p>
            <span className="font-medium">{project.statusEvidence.label}.</span>{" "}
            <span className="text-muted-foreground">{project.statusEvidence.meaning}</span>
          </p>
          {project.statusEvidence.basis.length > 0 ? (
            <div>
              <h3 className="font-medium">Evidence behind this status</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
                {project.statusEvidence.basis.map((line, index) => (
                  <li key={`basis-${index}`}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {project.statusEvidence.schedule ? (
            <p role="note">
              <span className="font-medium">Documented schedule:</span>{" "}
              <span className="text-muted-foreground">{project.statusEvidence.schedule.citation}</span>
            </p>
          ) : null}
          {project.statusEvidence.missingEvidence.length > 0 ? (
            <div>
              <h3 className="font-medium">Missing evidence</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
                {project.statusEvidence.missingEvidence.map((line, index) => (
                  <li key={`missing-${index}`}>{line}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {project.statusEvidence.staleUpdateNote ? (
            <p className="text-muted-foreground" role="note">
              {project.statusEvidence.staleUpdateNote}
            </p>
          ) : null}
          {project.statusEvidence.abandonedBasis ? (
            <p className="text-muted-foreground" role="note">
              {project.statusEvidence.abandonedBasis}
            </p>
          ) : null}
          {project.evidence.length > 0 ? (
            <div>
              <h3 className="font-medium">Evidence timeline</h3>
              <ul className="mt-2 space-y-2">
                {project.evidence.map((item) => (
                  <li key={item.id} className="border-b border-border pb-2 last:border-0">
                    <span className="font-medium">{item.evidenceType.replace(/_/g, " ").toLowerCase()}</span>
                    {item.title ? ` · ${item.title}` : ""}
                    {item.capturedAt ? ` · ${formatDate(item.capturedAt)}` : ""}
                    {item.description ? <span className="block text-muted-foreground">{item.description}</span> : null}
                    <span className="block text-xs text-muted-foreground">
                      <VerificationIndicator status={item.verificationStatus} />
                      {item.source ? ` · Source: ${item.source.name}` : ""}
                      {item.sourceUrl ? (
                        <>
                          {" · "}
                          <a href={item.sourceUrl} className="underline underline-offset-4" rel="noreferrer">
                            evidence link
                          </a>
                        </>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-muted-foreground" role="status">
              No progress evidence records have been published for this project yet.
            </p>
          )}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Responsible officials and institutions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground" role="note">
            Funding institution and implementing agency are institution roles. An attributed official
            (sponsor, nominator or oversight) is shown with the evidence note behind the attribution.
            Associated project value is never a personal allocation to an official.
          </p>
          {project.attributions.length === 0 ? (
            <p className="text-muted-foreground" role="status">
              No attribution evidence has been published for this project yet.
            </p>
          ) : (
            <ul className="space-y-2">
              {project.attributions.map((attribution, index) => (
                <li key={`attribution-${index}`} className="border-b border-border pb-2 last:border-0">
                  <span className="font-medium capitalize">{attribution.role.toLowerCase().replace(/_/g, " ")}:</span>{" "}
                  {attribution.official ? (
                    <Link href={attribution.official.href} className="font-medium text-primary underline underline-offset-4">
                      {attribution.official.fullName}
                    </Link>
                  ) : attribution.institution ? (
                    attribution.institution.name
                  ) : (
                    "Institution not published"
                  )}
                  {attribution.officeTitle ? ` · ${attribution.officeTitle}` : ""}
                  {attribution.evidenceNote ? (
                    <span className="block text-muted-foreground">{attribution.evidenceNote}</span>
                  ) : null}
                  {attribution.source ? (
                    <span className="block text-xs text-muted-foreground">Source: {attribution.source.name}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {project.commitments.length > 0 ? (
            <div>
              <h3 className="font-medium">Commitments linked to this project</h3>
              <ul className="mt-2 space-y-2">
                {project.commitments.map((commitment, index) => (
                  <li key={`commitment-${index}`}>
                    {commitment.commitmentText}
                    <span className="block text-xs text-muted-foreground">
                      {commitment.official ? (
                        <>
                          <Link href={commitment.official.href} className="underline underline-offset-4">
                            {commitment.official.fullName}
                          </Link>
                          {" · "}
                        </>
                      ) : null}
                      Status: {commitment.status.toLowerCase().replace(/_/g, " ")}
                      {commitment.dueDate ? ` · Due ${formatDate(commitment.dueDate)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {project.contractors.length > 0 ? (
            <div>
              <h3 className="font-medium">Contractors</h3>
              <ul className="mt-1 space-y-1">
                {project.contractors.map((contractor) => (
                  <li key={contractor.slug}>
                    <Link href={contractor.href} className="text-primary underline underline-offset-4">
                      {contractor.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Citizen observations</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-muted-foreground" role="note">
            Observations below were sent in by members of the public and approved by a moderator before appearing
            here. Pending reports never appear on this page. Approved observations stay labelled community
            reported until independently verified, and the original submission is kept on file.
          </p>
          {(project.citizenReports ?? []).length === 0 ? (
            <p role="status">No approved citizen observations for this project yet.</p>
          ) : (
            <ul className="space-y-2">
              {(project.citizenReports ?? []).map((report) => (
                <li key={report.reference} className="border-b border-border pb-2 last:border-0">
                  <span className="font-medium">{report.observationLabel}</span>{" "}
                  <span className="text-muted-foreground">published {formatDate(report.publishedAt)}</span>
                  <span className="block text-muted-foreground">{report.description}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <VerificationIndicator status={report.verificationStatus} />
                    {report.evidenceFileCount > 0
                      ? `${report.evidenceFileCount} evidence file${report.evidenceFileCount === 1 ? "" : "s"} in the evidence timeline above`
                      : "No evidence files"}
                    {" · "}
                    <Link href={`/submission/${report.reference}`} className="underline underline-offset-4">
                      Submission {report.reference}
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p>
            <Link
              href={`/report-project?project=${encodeURIComponent(project.title)}&projectSlug=${encodeURIComponent(project.slug)}`}
              className="font-medium text-primary underline underline-offset-4"
            >
              Report what you observed at this project
            </Link>
          </p>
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
                  {loc.label} · {[loc.ward?.name, loc.lga?.name ?? loc.state.name, loc.state.name].filter(Boolean).join(", ")}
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
      <RecordTimelineCard recordType="PROJECT" recordRef={project.slug} title="Change history" />
    </main>
  );
}
