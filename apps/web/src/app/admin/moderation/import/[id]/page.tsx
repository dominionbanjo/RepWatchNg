"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TokenGate } from "@/components/admin/token-gate";
import { adminFetch, adminPost, adminErrorMessage } from "@/lib/admin-api";
import { formatDateTime } from "@/lib/format";

interface ImportReviewDetail {
  id: string;
  status: string;
  title: string;
  detail?: string | null;
  reason?: string;
  connectorKey?: string | null;
  importJobId?: string;
  rowStatus?: string | null;
  errors?: unknown;
  importRow?: Record<string, unknown> | null;
  createdAt: string;
}

function ImportReviewDetailView({ id }: { id: string }) {
  const [item, setItem] = React.useState<ImportReviewDetail | null>(null);
  const [error, setError] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [outcome, setOutcome] = React.useState("");

  const load = React.useCallback(async () => {
    setError("");
    try {
      const data = await adminFetch<ImportReviewDetail>(`/admin/dashboard/import-reviews/${encodeURIComponent(id)}`);
      setItem(data);
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  }, [id]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const decide = async (decision: "approve" | "reject") => {
    setBusy(true);
    setOutcome("");
    setError("");
    try {
      await adminPost(`/admin/review-queue/${encodeURIComponent(id)}/${decision}`, {
        reason: reason.trim() || undefined,
      });
      setOutcome(
        decision === "approve"
          ? "Approved and published through the ingestion review path. The audit log carries the decision, reason and IP address."
          : "Rejected. The staged row stays visible with its errors and is never published.",
      );
      await load();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (error && !item) {
    return <p className="rounded-md border border-destructive p-4 text-sm text-destructive" role="alert">{error}</p>;
  }
  if (!item) return <p className="text-sm text-muted-foreground">Loading the import review item.</p>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Import review: {item.title}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Status {item.status} · connector {item.connectorKey ?? "not recorded"} · staged row {item.rowStatus ?? "pending"} ·{" "}
          {formatDateTime(item.createdAt)}
        </p>
        {item.reason ? <p className="mt-1 text-sm text-muted-foreground">Queue reason: {item.reason}</p> : null}
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Staged row</CardTitle></CardHeader>
        <CardContent>
          <pre className="max-h-96 overflow-auto rounded-md border border-border bg-background p-3 text-xs">
            {JSON.stringify(item.importRow ?? item.errors ?? {}, null, 2)}
          </pre>
          <p className="mt-3 text-sm text-muted-foreground">
            Approving publishes the normalised record inside one transaction with its audit row. A row that failed
            validation cannot be approved: fix the source data and re-import. No one approves their own import, and
            regional moderators only decide items inside their scope.
          </p>
        </CardContent>
      </Card>

      {item.status !== "PENDING" ? (
        <p className="text-sm text-muted-foreground" role="status">This item is already decided ({item.status}).</p>
      ) : (
        <Card>
          <CardHeader><CardTitle className="text-base">Decide this import review</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-4">
              {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
              {outcome ? <p className="text-sm" role="status">{outcome}</p> : null}
              <div className="flex flex-col gap-1.5">
                <label htmlFor="import-reason" className="text-sm font-medium text-foreground">Reason</label>
                <textarea
                  id="import-reason"
                  rows={3}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  placeholder="Saved in the audit log with your name and IP address."
                />
              </div>
              <div className="flex gap-3">
                <Button type="button" disabled={busy} onClick={() => void decide("approve")}>Approve and publish</Button>
                <Button type="button" variant="outline" disabled={busy} onClick={() => void decide("reject")}>Reject</Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function ImportReviewPage() {
  const params = useParams();
  const id = String(params.id ?? "");
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <p className="text-sm">
        <Link href="/admin" className="font-medium text-primary underline underline-offset-4">
          Back to the verification queue
        </Link>
      </p>
      <div className="mt-6">
        <TokenGate>{() => <ImportReviewDetailView id={id} />}</TokenGate>
      </div>
    </main>
  );
}
