import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export interface LoadingStateProps {
  /** Number of skeleton rows to render. Defaults to 5. */
  rows?: number;
  className?: string;
  label?: string;
}

/** Skeleton placeholder block for loading tables and cards. */
function LoadingState({ rows = 5, className, label = "Loading records" }: LoadingStateProps) {
  return (
    <div className={cn("space-y-2", className)} role="status" aria-label={label}>
      <span className="sr-only">{label}…</span>
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-3" aria-hidden="true">
          <Skeleton className="h-9 flex-1" />
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-24" />
        </div>
      ))}
    </div>
  );
}

export { LoadingState };
