import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface AuditTimelineEntry {
  id: string;
  action: string;
  actorLabel?: string | null;
  createdAt: Date | string;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function shortValue(value: unknown): string {
  if (value === undefined || value === null) return "not set";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

/** Shallow field-by-field diff lines for an audit entry. */
function diffLines(entry: AuditTimelineEntry): string[] {
  if (isRecord(entry.previousValue) || isRecord(entry.newValue)) {
    const before = isRecord(entry.previousValue) ? entry.previousValue : {};
    const after = isRecord(entry.newValue) ? entry.newValue : {};
    const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));
    return keys
      .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      .map((key) => `${key}: ${shortValue(before[key])} -> ${shortValue(after[key])}`);
  }
  if (entry.previousValue !== undefined || entry.newValue !== undefined) {
    return [`${shortValue(entry.previousValue)} -> ${shortValue(entry.newValue)}`];
  }
  return [];
}

export interface AuditTimelineProps {
  entries: AuditTimelineEntry[];
  className?: string;
}

/**
 * Append-only audit history display (Section 6.4): actor, action,
 * timestamp, reason and the previous-to-new change per entry. The
 * underlying rows are immutable; this component only renders them.
 */
function AuditTimeline({ entries, className }: AuditTimelineProps) {
  if (entries.length === 0) {
    return (
      <p className={cn("text-sm text-muted-foreground", className)}>
        No audit history for this record yet.
      </p>
    );
  }
  return (
    <ol className={cn("relative space-y-4 border-l border-border pl-6", className)}>
      {entries.map((entry) => {
        const lines = diffLines(entry);
        return (
          <li key={entry.id} className="relative">
            <span
              className="absolute -left-[27px] top-1.5 h-2.5 w-2.5 rounded-full border border-primary/30 bg-accent"
              aria-hidden="true"
            />
            <p className="text-sm">
              <span className="font-mono text-xs tabular-nums">{entry.action}</span>
              {entry.actorLabel ? (
                <span className="text-muted-foreground"> by {entry.actorLabel}</span>
              ) : null}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatDateTime(entry.createdAt)}
              {entry.reason ? ` · ${entry.reason}` : ""}
            </p>
            {lines.length > 0 ? (
              <ul className="mt-1 space-y-0.5 font-mono text-xs tabular-nums text-foreground">
                {lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export { AuditTimeline };
