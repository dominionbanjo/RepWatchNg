import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AuditTimeline } from "@/components/shared/audit-timeline";
import { fetchJson } from "@/lib/api";

export interface PublicTimelineEntry {
  id: string;
  source: string;
  action: string;
  fieldName?: string | null;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
  createdAt: string | null;
}

export interface PublicTimeline {
  recordType: string;
  recordId: string;
  entries: PublicTimelineEntry[];
}

/**
 * Public-safe change timeline for a published record (Stage 10):
 * approved corrections with their previous published values and
 * verification status changes. Actor identities, IP addresses and
 * pending submissions are never selected by the API for this view.
 */
async function RecordTimelineCard({
  recordType,
  recordRef,
  title = "Change history",
}: {
  recordType: string;
  recordRef: string;
  title?: string;
}) {
  const timeline = await fetchJson<PublicTimeline>(
    `/public/records/${encodeURIComponent(recordType)}/${encodeURIComponent(recordRef)}/timeline`,
  );
  const entries = (timeline?.entries ?? []).filter((entry) => entry.createdAt !== null);
  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground" role="status">
            No corrections or verification changes have been published for this record yet. Its current values above
            are the published source values.
          </p>
        ) : (
          <>
            <AuditTimeline
              entries={entries.map((entry) => ({
                id: entry.id,
                action: entry.fieldName ? `${entry.action}: ${entry.fieldName}` : entry.action,
                createdAt: entry.createdAt as string,
                previousValue: entry.previousValue,
                newValue: entry.newValue,
                reason: entry.reason,
              }))}
            />
            <p className="mt-3 text-sm text-muted-foreground">
              Earlier values stay visible here. Corrections never overwrite history silently.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export { RecordTimelineCard };
