"use client";

import * as React from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { QUEUE_TAB_LABELS, QUEUE_TABS, type QueueTab } from "@repwatch/shared";
import { adminFetch, adminPost, adminErrorMessage } from "@/lib/admin-api";
import { formatDateTime } from "@/lib/format";

interface DashboardView {
  scope: { roleKeys: string[]; scoped: boolean; scopes: unknown[]; note: string };
  counts: Record<string, number>;
  tabs: Record<string, { label: string; count: number }>;
  sourcesNeedingAttention: Array<{ id: string; name: string; slug: string; isActive: boolean; reason: string }>;
  recentlyApproved: Array<{ kind: string; reference: string; title: string; at: string | null }>;
  moderatorActivity: Array<{ action: string; actorName: string | null; reason: string | null; createdAt: string }>;
}

interface QueueItem {
  tab: string;
  kind: string;
  reference?: string;
  id?: string;
  status: string;
  title: string;
  detail?: string | null;
  state?: string | null;
  lga?: string | null;
  spamFlagged?: boolean;
  escalated?: boolean;
  duplicateCandidate?: boolean;
  attachmentCount?: number;
  flaggedAttachmentCount?: number;
  connectorKey?: string | null;
  createdAt: string;
  href: string;
}

interface QueueResponse {
  tab: string;
  tabLabel: string;
  data: QueueItem[];
  meta: { limit: number; offset: number; total: number };
}

const COUNT_LABELS: Record<string, string> = {
  pendingSubmissions: "Pending submissions",
  reportsAwaitingVerification: "Reports awaiting verification",
  correctionsAwaitingReview: "Corrections awaiting review",
  contractsAwaitingReview: "Contracts awaiting review",
  failedImports: "Failed import rows",
  failedImportJobs: "Failed or partial import jobs",
  sourcesNeedingAttention: "Sources needing attention",
  unresolvedDuplicates: "Unresolved duplicates",
  escalated: "Escalated",
  spamFlagged: "Spam flagged",
  importReviewsPending: "Import reviews pending",
};

/**
 * Moderator dashboard (Section 6.3). Summary widgets and every queue
 * tab come from the scoped dashboard API, and decisions go through the
 * existing Stage 9 submission decide endpoint or the Stage 4 import
 * review endpoints, so approvals publish with the same audit rows.
 */
function ModeratorDashboard() {
  const [dashboard, setDashboard] = React.useState<DashboardView | null>(null);
  const [loadError, setLoadError] = React.useState("");
  const [tab, setTab] = React.useState<QueueTab>("PROJECT_REPORTS");
  const [items, setItems] = React.useState<QueueItem[]>([]);
  const [total, setTotal] = React.useState(0);
  const [queueError, setQueueError] = React.useState("");
  const [loading, setLoading] = React.useState(true);

  const loadDashboard = React.useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const data = await adminFetch<DashboardView>("/admin/dashboard");
      setDashboard(data);
    } catch (error) {
      setLoadError(adminErrorMessage(error));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadQueue = React.useCallback(async (nextTab: QueueTab) => {
    setQueueError("");
    try {
      const data = await adminFetch<QueueResponse>(`/admin/dashboard/queue?tab=${nextTab}&limit=50`);
      setItems(data.data);
      setTotal(data.meta.total);
    } catch (error) {
      setQueueError(adminErrorMessage(error));
      setItems([]);
      setTotal(0);
    }
  }, []);

  React.useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  React.useEffect(() => {
    void loadQueue(tab);
  }, [tab, loadQueue]);

  if (loading && !dashboard) {
    return <p className="text-sm text-muted-foreground">Loading the moderator dashboard.</p>;
  }
  if (loadError) {
    return (
      <div className="rounded-md border border-destructive bg-background p-4" role="alert">
        <p className="text-sm text-destructive">{loadError}</p>
        <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => void loadDashboard()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!dashboard) return null;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground" role="status">
        {dashboard.scope.note} Roles: {dashboard.scope.roleKeys.join(", ").toLowerCase().replace(/_/g, " ")}.
      </p>

      <section aria-label="Queue counts" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Object.entries(dashboard.counts).map(([key, value]) => (
          <Card key={key}>
            <CardContent className="pt-4">
              <p className="text-2xl font-semibold tabular-nums text-foreground">{value}</p>
              <p className="text-sm text-muted-foreground">{COUNT_LABELS[key] ?? key}</p>
            </CardContent>
          </Card>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Verification queue</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Queue tabs">
              {QUEUE_TABS.map((queueTab) => (
                <Button
                  key={queueTab}
                  type="button"
                  role="tab"
                  aria-selected={tab === queueTab}
                  variant={tab === queueTab ? "default" : "outline"}
                  size="sm"
                  onClick={() => setTab(queueTab)}
                >
                  {QUEUE_TAB_LABELS[queueTab]} ({dashboard.tabs[queueTab]?.count ?? 0})
                </Button>
              ))}
            </div>
            {queueError ? (
              <p className="mt-4 text-sm text-destructive" role="alert">{queueError}</p>
            ) : items.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground" role="status">
                Nothing in {QUEUE_TAB_LABELS[tab].toLowerCase()} for your scope right now.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-border">
                {items.map((item) => (
                  <li key={`${item.kind}-${item.reference ?? item.id}`} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
                    <div className="min-w-0">
                      <Link href={item.href} className="font-medium text-primary underline underline-offset-4">
                        {item.title}
                      </Link>
                      <p className="text-sm text-muted-foreground">
                        {(item.detail ?? item.connectorKey ?? "")}
                        {item.state ? ` · ${item.state}` : ""}
                        {item.lga ? `, ${item.lga}` : ""}
                        {item.reference ? ` · ${item.reference}` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {item.spamFlagged ? <Badge variant="outline">spam flagged</Badge> : null}
                      {item.escalated ? <Badge variant="outline">escalated</Badge> : null}
                      {item.duplicateCandidate ? <Badge variant="outline">duplicate candidate</Badge> : null}
                      {item.flaggedAttachmentCount ? <Badge variant="outline">{item.flaggedAttachmentCount} flagged file(s)</Badge> : null}
                      <span>{formatDateTime(item.createdAt)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              Showing {items.length} of {total} in this tab, oldest first. Open an item for the side-by-side review.
            </p>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle className="text-base">Sources needing attention</CardTitle></CardHeader>
            <CardContent>
              {dashboard.sourcesNeedingAttention.length === 0 ? (
                <p className="text-sm text-muted-foreground">No source needs attention right now.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {dashboard.sourcesNeedingAttention.map((source) => (
                    <li key={source.id}>
                      <span className="font-medium">{source.name}</span>{" "}
                      <span className="text-muted-foreground">({source.reason})</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Recently approved updates</CardTitle></CardHeader>
            <CardContent>
              {dashboard.recentlyApproved.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nothing approved in the last 7 days in your scope.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {dashboard.recentlyApproved.map((row) => (
                    <li key={`${row.kind}-${row.reference}`}>
                      <Link href={`/admin/moderation/${row.reference}`} className="text-primary underline underline-offset-4">
                        {row.title}
                      </Link>{" "}
                      <span className="text-muted-foreground">{row.at ? formatDateTime(row.at) : ""}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Moderator activity</CardTitle></CardHeader>
            <CardContent>
              {dashboard.moderatorActivity.length === 0 ? (
                <p className="text-sm text-muted-foreground">No moderator actions recorded yet.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {dashboard.moderatorActivity.map((row, index) => (
                    <li key={`${row.action}-${row.createdAt}-${index}`}>
                      <span className="font-mono text-xs">{row.action}</span>{" "}
                      <span className="text-muted-foreground">
                        {row.actorName ? `by ${row.actorName} · ` : ""}
                        {formatDateTime(row.createdAt)}
                        {row.reason ? ` · ${row.reason}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------- review detail

interface AdminDetailView {
  kind: string;
  reference: string;
  status: string;
  statusLabel: string;
  moderationReason?: string | null;
  admin?: {
    contactEmail?: string | null;
    submitterId?: string | null;
    spamFlagged?: boolean;
    spamReasons?: unknown;
    currentRecordValue?: unknown;
    moderationActions?: Array<{ action: string; reason: string | null; actorName: string | null; assigneeName: string | null; createdAt: string }>;
    verificationRows?: Array<{ previousStatus: string | null; newStatus: string | null; reason: string | null; createdAt: string }>;
  };
  reviewContext?: {
    publishedRecord: Record<string, unknown> | null;
    publishedRecordNote?: string;
    proposedChange: Record<string, unknown> | null;
    sources?: Array<Record<string, unknown>>;
    conflict?: { hasConflict: boolean; reasons: string[]; isOwnSubmission: boolean; canApproveByYou: boolean; submitterName: string | null };
  };
  report?: Record<string, unknown>;
  correction?: Record<string, unknown>;
  attachments?: Array<{ fileName: string; fileKey?: string; scanStatus: string; sizeBytes?: number }>;
  history?: Array<{ action: string; reason: string | null; createdAt: string }>;
}

function prettyValue(value: unknown): string {
  if (value === null || value === undefined) return "Not published";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function ModerationDetail({ reference }: { reference: string }) {
  const [detail, setDetail] = React.useState<AdminDetailView | null>(null);
  const [error, setError] = React.useState("");
  const [action, setAction] = React.useState("APPROVE");
  const [reason, setReason] = React.useState("");
  const [duplicateOfReference, setDuplicateOfReference] = React.useState("");
  const [assigneeId, setAssigneeId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [outcome, setOutcome] = React.useState("");

  const load = React.useCallback(async () => {
    setError("");
    try {
      const data = await adminFetch<AdminDetailView>(`/admin/submissions/${encodeURIComponent(reference)}`);
      setDetail(data);
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  }, [reference]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const decide = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setOutcome("");
    setError("");
    try {
      const body: Record<string, unknown> = { action };
      if (reason.trim()) body.reason = reason.trim();
      if (action === "MARK_DUPLICATE") body.duplicateOfReference = duplicateOfReference.trim();
      if (action === "ASSIGN") body.assigneeId = assigneeId.trim();
      const result = await adminPost<{ statusLabel: string }>(`/admin/submissions/${encodeURIComponent(reference)}/decide`, body);
      setOutcome(`Decision saved: ${result.statusLabel}. The audit log carries the action, your reason and your IP address.`);
      await load();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (error && !detail) {
    return <p className="rounded-md border border-destructive p-4 text-sm text-destructive" role="alert">{error}</p>;
  }
  if (!detail) {
    return <p className="text-sm text-muted-foreground">Loading the review item.</p>;
  }

  const conflict = detail.reviewContext?.conflict;
  const proposed = detail.reviewContext?.proposedChange ?? null;
  const published = detail.reviewContext?.publishedRecord ?? null;
  const decided = ["APPROVED_AND_PUBLISHED", "REJECTED", "MARKED_DUPLICATE"].includes(detail.status);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">
          {detail.kind === "REPORT" ? "Citizen project report" : "Correction request"} {detail.reference}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Status: <span className="font-medium text-foreground">{detail.statusLabel}</span>
          {detail.moderationReason ? ` · Moderator reason: ${detail.moderationReason}` : ""}
        </p>
      </div>

      {conflict?.hasConflict ? (
        <div className="rounded-md border border-amber-600 bg-background p-4" role="alert">
          <p className="text-sm font-medium text-foreground">Conflict of interest warning</p>
          <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
            {conflict.reasons.map((reasonText) => (
              <li key={reasonText}>{reasonText}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Submitted information</CardTitle></CardHeader>
          <CardContent>
            <dl className="space-y-2 text-sm">
              {detail.report ? (
                <>
                  <div><dt className="font-medium">Project</dt><dd>{prettyValue(detail.report.projectName)}</dd></div>
                  <div><dt className="font-medium">Observation</dt><dd>{prettyValue(detail.report.observationLabel ?? detail.report.observationKind)}</dd></div>
                  <div><dt className="font-medium">Description</dt><dd>{prettyValue(detail.report.description)}</dd></div>
                </>
              ) : null}
              {detail.correction ? (
                <>
                  <div><dt className="font-medium">Record</dt><dd>{prettyValue(detail.correction.recordLabel)} ({prettyValue(detail.correction.recordReference)})</dd></div>
                  <div><dt className="font-medium">Field</dt><dd>{prettyValue(detail.correction.fieldLabel)}</dd></div>
                  <div><dt className="font-medium">Explanation</dt><dd>{prettyValue(detail.correction.explanation)}</dd></div>
                </>
              ) : null}
              <div><dt className="font-medium">Submitter</dt><dd>{conflict?.submitterName ?? (detail.admin?.submitterId ? "Signed-in contributor" : "Guest submission")}{detail.admin?.contactEmail ? ` · ${detail.admin.contactEmail}` : ""}</dd></div>
              {detail.admin?.spamFlagged ? <div><dt className="font-medium">Spam flags</dt><dd>{prettyValue(detail.admin.spamReasons)}</dd></div> : null}
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Published record and proposed change</CardTitle></CardHeader>
          <CardContent>
            {published ? (
              <dl className="space-y-2 text-sm">
                <div><dt className="font-medium">Published record</dt><dd>{prettyValue(published.label ?? published.title)}</dd></div>
                <div><dt className="font-medium">Verification status</dt><dd>{prettyValue(published.verificationStatus)}</dd></div>
                {detail.reviewContext?.publishedRecordNote ? <p className="text-muted-foreground">{detail.reviewContext.publishedRecordNote}</p> : null}
              </dl>
            ) : (
              <p className="text-sm text-muted-foreground">{detail.reviewContext?.publishedRecordNote ?? "No published record is linked."}</p>
            )}
            {proposed ? (
              <dl className="mt-4 space-y-2 text-sm">
                <div className="grid grid-cols-3 gap-2 font-medium"><span>Field</span><span>Published value</span><span>Proposed value</span></div>
                <div className="grid grid-cols-3 gap-2">
                  <span>{prettyValue(proposed.fieldLabel)}</span>
                  <span>{prettyValue(proposed.currentPublishedValue)}</span>
                  <span className="font-medium">{prettyValue(proposed.suggestedValue)}</span>
                </div>
                <p className="text-muted-foreground">
                  Value at submission: {prettyValue(proposed.valueAtSubmission)}. {prettyValue(proposed.note)}
                </p>
              </dl>
            ) : detail.kind === "REPORT" ? (
              <p className="mt-3 text-sm text-muted-foreground">
                Approval publishes only clean evidence files on the linked project as community reported. The project status itself is not changed by a citizen observation.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Sources and evidence</CardTitle></CardHeader>
        <CardContent>
          <ul className="space-y-1 text-sm">
            {(detail.reviewContext?.sources ?? []).map((source, index) => (
              <li key={index}>
                {prettyValue(source.kind)}: {prettyValue(source.url ?? source.fileName ?? source.sourceRecordId)}
                {source.scanStatus ? ` (${prettyValue(source.scanStatus)})` : ""}
              </li>
            ))}
            {(detail.attachments ?? []).map((file) => (
              <li key={file.fileName} className="flex flex-wrap items-center gap-2">
                <span>
                  Evidence file: {file.fileName} ({file.scanStatus}
                  {file.sizeBytes ? `, ${Math.round(file.sizeBytes / 1024)} KB` : ""})
                </span>
                {file.fileKey ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={async () => {
                      try {
                        const minted = await adminPost<{ signedUrl: string }>("/admin/evidence/signed-url", {
                          storageKey: file.fileKey,
                        });
                        window.open(minted.signedUrl, "_blank", "noopener,noreferrer");
                      } catch {
                        // The mint failure stays in the admin API error surface on next action; the file itself is never linked unsigned.
                      }
                    }}
                  >
                    Open signed download
                  </Button>
                ) : null}
              </li>
            ))}
            {(detail.reviewContext?.sources ?? []).length === 0 && (detail.attachments ?? []).length === 0 ? (
              <li className="text-muted-foreground">No sources or evidence files attached.</li>
            ) : null}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Moderation history</CardTitle></CardHeader>
        <CardContent>
          {(detail.admin?.moderationActions ?? detail.history ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No moderation actions yet.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {(detail.admin?.moderationActions ?? detail.history ?? []).map((row, index) => (
                <li key={index}>
                  <span className="font-mono text-xs">{row.action}</span>{" "}
                  <span className="text-muted-foreground">
                    {"actorName" in row && row.actorName ? `by ${row.actorName} · ` : ""}
                    {formatDateTime(row.createdAt)}
                    {"reason" in row && row.reason ? ` · ${row.reason}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {(detail.admin?.verificationRows ?? []).length > 0 ? (
            <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
              {detail.admin?.verificationRows?.map((row, index) => (
                <li key={index}>
                  Verification: {prettyValue(row.previousStatus)} to {prettyValue(row.newStatus)}
                  {row.reason ? ` · ${row.reason}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      {decided ? (
        <p className="text-sm text-muted-foreground" role="status">
          This item is already decided ({detail.statusLabel}). Its history above stays on file.
        </p>
      ) : (
        <Card>
          <CardHeader><CardTitle className="text-base">Decide</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={decide} className="space-y-4" noValidate>
              {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
              {outcome ? <p className="text-sm" role="status">{outcome}</p> : null}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="decision-action" className="text-sm font-medium text-foreground">Action</label>
                <select id="decision-action" className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={action} onChange={(e) => setAction(e.target.value)}>
                  <option value="APPROVE">Approve and publish</option>
                  <option value="REJECT">Reject (reason required)</option>
                  <option value="REQUEST_MORE_INFO">Request more information (reason required)</option>
                  <option value="MARK_DUPLICATE">Mark as duplicate</option>
                  <option value="ESCALATE">Escalate</option>
                  <option value="ASSIGN">Assign</option>
                </select>
              </div>
              {action === "MARK_DUPLICATE" ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="decision-duplicate" className="text-sm font-medium text-foreground">Surviving submission reference</label>
                  <Input id="decision-duplicate" value={duplicateOfReference} onChange={(e) => setDuplicateOfReference(e.target.value)} placeholder="RW-REP-20261218-AB12CD" />
                </div>
              ) : null}
              {action === "ASSIGN" ? (
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="decision-assignee" className="text-sm font-medium text-foreground">Assignee user id</label>
                  <Input id="decision-assignee" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} />
                </div>
              ) : null}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="decision-reason" className="text-sm font-medium text-foreground">Reason</label>
                <textarea
                  id="decision-reason"
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  placeholder="Saved in the moderation history and the audit log with your name and IP address. Required for reject and more-information requests."
                />
              </div>
              {conflict?.isOwnSubmission && action === "APPROVE" ? (
                <p className="text-sm text-destructive" role="alert">
                  You submitted this item, so approval will be refused. Ask another moderator to decide it.
                </p>
              ) : null}
              <Button type="submit" disabled={busy}>
                {busy ? "Saving decision..." : "Save decision"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export { ModeratorDashboard, ModerationDetail };
