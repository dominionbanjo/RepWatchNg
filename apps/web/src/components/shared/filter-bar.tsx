import { X } from "lucide-react";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface FilterBarProps {
  /** Filter controls, usually FilterField elements. */
  children: React.ReactNode;
  /** Number of filters currently applied; shows the clear button when above zero. */
  activeFilterCount?: number;
  onClear?: () => void;
  className?: string;
}

/**
 * Filter bar container (Section 7.7 rule 2: filters update the URL so
 * views are shareable; pages wire that with nuqs useQueryState and pass
 * the active count plus a clear handler here).
 */
function FilterBar({ children, activeFilterCount = 0, onClear, className }: FilterBarProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-3",
        className,
      )}
      role="search"
      aria-label="Filters"
    >
      {children}
      {onClear && activeFilterCount > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClear}
          className="ml-auto text-muted-foreground"
        >
          <X aria-hidden="true" />
          Clear filters ({activeFilterCount})
        </Button>
      ) : null}
    </div>
  );
}

export interface FilterFieldProps {
  label: string;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}

/** Labelled wrapper for one filter control inside a FilterBar. */
function FilterField({ label, htmlFor, children, className }: FilterFieldProps) {
  return (
    <div className={cn("flex min-w-40 flex-col gap-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-xs font-medium text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

export { FilterBar, FilterField };
