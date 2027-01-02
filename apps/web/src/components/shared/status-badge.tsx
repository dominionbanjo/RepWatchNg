import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type BadgeVariant = "default" | "secondary" | "destructive" | "outline" | "success" | "warning" | "info";

interface StatusMeta {
  label: string;
  variant: BadgeVariant;
}

/**
 * Display tones for the status vocabularies used across the platform:
 * moderation queue states (Section 6.3), project statuses, import job
 * states and evidence scan states. Unknown statuses fall back to an
 * outline badge with a humanised label, so a new backend status never
 * renders as a raw enum.
 */
const STATUS_META: Record<string, StatusMeta> = {
  // Moderation and submissions
  PENDING_REVIEW: { label: "Pending review", variant: "warning" },
  IN_REVIEW: { label: "In review", variant: "info" },
  APPROVED_AND_PUBLISHED: { label: "Approved and published", variant: "success" },
  APPROVED: { label: "Approved", variant: "success" },
  REJECTED: { label: "Rejected", variant: "destructive" },
  MORE_INFO_REQUESTED: { label: "More info requested", variant: "warning" },
  MARKED_DUPLICATE: { label: "Marked duplicate", variant: "secondary" },
  ESCALATED: { label: "Escalated", variant: "warning" },
  ASSIGNED: { label: "Assigned", variant: "info" },
  // Projects
  PROPOSED: { label: "Proposed", variant: "secondary" },
  BUDGETED: { label: "Budgeted", variant: "info" },
  PROCUREMENT: { label: "In procurement", variant: "info" },
  AWARDED: { label: "Awarded", variant: "default" },
  ONGOING: { label: "Ongoing", variant: "default" },
  DELAYED: { label: "Delayed", variant: "warning" },
  COMPLETED: { label: "Completed", variant: "success" },
  ABANDONED: { label: "Abandoned", variant: "destructive" },
  UNVERIFIED: { label: "Unverified", variant: "warning" },
  // Imports and evidence
  QUEUED: { label: "Queued", variant: "secondary" },
  RUNNING: { label: "Running", variant: "info" },
  FAILED: { label: "Failed", variant: "destructive" },
  CLEAN: { label: "Clean", variant: "success" },
  FLAGGED: { label: "Flagged", variant: "warning" },
  ACTIVE: { label: "Active", variant: "success" },
  INACTIVE: { label: "Inactive", variant: "secondary" },
  PROMISED: { label: "Promised", variant: "info" },
  IN_PROGRESS: { label: "In progress", variant: "info" },
  FULFILLED: { label: "Fulfilled", variant: "success" },
  BROKEN: { label: "Broken", variant: "destructive" },
};

function humanise(status: string): string {
  return status
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export interface StatusBadgeProps {
  status: string;
  className?: string;
}

function StatusBadge({ status, className }: StatusBadgeProps) {
  const meta = STATUS_META[status];
  return (
    <Badge variant={meta?.variant ?? "outline"} className={cn(className)}>
      {meta?.label ?? humanise(status)}
    </Badge>
  );
}

export { StatusBadge, STATUS_META };
