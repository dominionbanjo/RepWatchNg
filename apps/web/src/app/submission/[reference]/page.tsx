import Link from "next/link";
import { notFound } from "next/navigation";

import { AddEvidenceForm } from "@/components/forms/add-evidence-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { fetchResult } from "@/lib/api";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

interface AttachmentView {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: string;
  scanStatus: string;
  createdAt: string;
}

interface SubmissionView {
  kind: "REPORT" | "CORRECTION";
  reference: string;
  status: string;
  statusLabel: string;
  statusMeaning: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  escalated: boolean;
  moderationReason: string | null;
  canAddEvidence: boolean;
  report?: {
    projectName: string;
    project: { slug: string; title: string; href: string } | null;
    state: { id: string; name: string; slug: string };
    lga: { id: string; name: string; slug: string };
    observationKind: string;
    observationLabel: string;
    description: string;
  } | null;
  correction?: {
    recordType: string;
    recordId: string;
    recordReference: string;
    recordLabel: string | null;
    fieldName: string;
    fieldLabel: string;
    existingValue: unknown;
    suggestedValue: unknown;
    explanation: string;
    supportingSourceUrl: string | null;
  } | null;
  appliedChange?: {
    fieldName: string;
    fieldLabel: string;
    previousValue: unknown;
    newValue: unknown;
    appliedAt: string | null;
  } | null;
  attachments: AttachmentView[];
  history: Array<{ action: string; reason: string | null; createdAt: string }>;
  duplicateOfReference: string | null;
  duplicateCandidateOfReference: string | null;
}

function valueText(value: unknown): string {
  if (value === null || value === undefined) return "Not published";
  return String(value);
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm text-foreground">{value}</dd>
    </div>
  );
}

export default async function SubmissionStatusPage({
  params,
}: {
  params: Promise<{ reference: string }>;
}) {
  const { reference } = await params;
  const { status, data } = await fetchResult<SubmissionView>(`/submissions/${encodeURIComponent(reference)}`);
  if (status === 404) notFound();
  if (!data) {
    return (
      <main className="mx-auto w-full max-w-3xl px-6 pb-16 pt-8">
        <ErrorState
          title="Submission unavailable"
          description="This submission could not be loaded. Reload to try again, or check the reference number."
        />
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-6 pb-16 pt-8">
      <PageHeader
        title={`Submission ${data.reference}`}
        description={data.statusMeaning}
      />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Badge variant="outline">{data.statusLabel}</Badge>
        <Badge variant="secondary">{data.kind === "REPORT" ? "Citizen project report" : "Correction request"}</Badge>
        <span className="text-sm text-muted-foreground">Submitted {formatDate(data.createdAt)}</span>
        {data.escalated ? <Badge variant="outline">Escalated for senior review</Badge> : null}
      </div>

      {data.moderationReason ? (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">
              {data.status === "REJECTED" ? "Reason recorded by the moderator" : "Evidence requested by the moderator"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-foreground">{data.moderationReason}</p>
          </CardContent>
        </Card>
      ) : null}

      {data.canAddEvidence ? (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle className="text-base">Add the requested evidence</CardTitle>
          </CardHeader>
          <CardContent>
            <AddEvidenceForm reference={data.reference} />
          </CardContent>
        </Card>
      ) : null}

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">What was submitted</CardTitle>
        </CardHeader>
        <CardContent>
          {data.kind === "REPORT" && data.report ? (
            <dl className="grid gap-4 sm:grid-cols-2">
              <Fact label="Project name" value={data.report.projectName} />
              <Fact
                label="Linked published project"
                value={
                  data.report.project ? (
                    <Link href={data.report.project.href} className="text-primary underline underline-offset-4">
                      {data.report.project.title}
                    </Link>
                  ) : (
                    "No matching published project linked yet"
                  )
                }
              />
              <Fact label="State" value={data.report.state.name} />
              <Fact label="LGA" value={data.report.lga.name} />
              <Fact label="Observation" value={data.report.observationLabel} />
              <Fact label="Submitted" value={formatDate(data.createdAt)} />
              <div className="sm:col-span-2">
                <Fact label="Description" value={data.report.description} />
              </div>
            </dl>
          ) : data.kind === "CORRECTION" && data.correction ? (
            <dl className="grid gap-4 sm:grid-cols-2">
              <Fact label="Record" value={data.correction.recordLabel ?? data.correction.recordReference} />
              <Fact label="Record type" value={data.correction.recordType.toLowerCase().replace(/_/g, " ")} />
              <Fact label="Field in error" value={data.correction.fieldLabel} />
              <Fact label="Published value at submission" value={valueText(data.correction.existingValue)} />
              <Fact label="Suggested correction" value={valueText(data.correction.suggestedValue)} />
              <Fact label="Submitted" value={formatDate(data.createdAt)} />
              <div className="sm:col-span-2">
                <Fact label="Explanation" value={data.correction.explanation} />
              </div>
              {data.correction.supportingSourceUrl ? (
                <div className="sm:col-span-2">
                  <Fact
                    label="Supporting source"
                    value={
                      <a href={data.correction.supportingSourceUrl} className="text-primary underline underline-offset-4" rel="noreferrer">
                        {data.correction.supportingSourceUrl}
                      </a>
                    }
                  />
                </div>
              ) : null}
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">Submission details could not be shown.</p>
          )}

          {data.appliedChange ? (
            <div className="mt-5 border-t border-border pt-4" role="note">
              <h3 className="text-sm font-semibold text-foreground">Applied correction</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {data.appliedChange.fieldLabel} changed from{" "}
                <span className="font-medium text-foreground">{valueText(data.appliedChange.previousValue)}</span> (the
                value published when this correction was submitted) to{" "}
                <span className="font-medium text-foreground">{valueText(data.appliedChange.newValue)}</span>
                {data.appliedChange.appliedAt ? ` on ${formatDate(data.appliedChange.appliedAt)}` : ""}. The earlier
                value stays in the record history and in the audit log.
              </p>
            </div>
          ) : null}

          {data.duplicateOfReference ? (
            <p className="mt-4 text-sm text-muted-foreground" role="status">
              Marked as a duplicate of{" "}
              <Link href={`/submission/${data.duplicateOfReference}`} className="text-primary underline underline-offset-4">
                {data.duplicateOfReference}
              </Link>
              . This original submission is kept on file.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Files attached</CardTitle>
        </CardHeader>
        <CardContent>
          {data.attachments.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No files were attached to this submission.
            </p>
          ) : (
            <ul className="space-y-1 text-sm">
              {data.attachments.map((file, index) => (
                <li key={`${file.fileName}-${index}`}>
                  {file.fileName} ({Math.round(file.sizeBytes / 1024)} KB, {file.kind.toLowerCase()} files check:{" "}
                  {file.scanStatus.toLowerCase()})
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            File contents stay private. Approved citizen evidence files appear on the project page only after
            moderator approval.
          </p>
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle className="text-base">Moderation history</CardTitle>
        </CardHeader>
        <CardContent>
          {data.history.length === 0 ? (
            <p className="text-sm text-muted-foreground" role="status">
              No moderator action has been recorded yet. The submission is waiting in the queue.
            </p>
          ) : (
            <ol className="space-y-2 text-sm">
              {data.history.map((entry, index) => (
                <li key={`${entry.createdAt}-${index}`} className="border-b border-border pb-2 last:border-0">
                  <span className="font-medium">{entry.action.toLowerCase().replace(/_/g, " ")}</span>{" "}
                  <span className="text-muted-foreground">on {formatDate(entry.createdAt)}</span>
                  {entry.reason ? <span className="block text-muted-foreground">{entry.reason}</span> : null}
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
