"use client";

import { useQueryState } from "nuqs";
import * as React from "react";

import { LgaSelector } from "@/components/geography/lga-selector";
import { StateSelector } from "@/components/geography/state-selector";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export interface LocationOption {
  id: string;
  name: string;
}

export interface LgaOption extends LocationOption {
  stateId: string;
}

export interface LocationSelectorProps {
  states: LocationOption[];
  lgas: LgaOption[];
  /** Controlled state id. When omitted and syncUrl is on, the URL holds it. */
  stateId?: string;
  lgaId?: string;
  onStateChange?: (stateId: string | undefined) => void;
  onLgaChange?: (lgaId: string | undefined) => void;
  /** Sync selections to the stateId and lgaId URL parameters via nuqs. */
  syncUrl?: boolean;
  className?: string;
}

const ALL_STATES = "__all_states__";
const ALL_LGAS = "__all_lgas__";

interface SelectorFieldsProps {
  states: LocationOption[];
  lgas: LgaOption[];
  stateId?: string;
  lgaId?: string;
  onStateChange: (stateId: string | undefined) => void;
  onLgaChange: (lgaId: string | undefined) => void;
  className?: string;
}

/** Hook-free controlled fields, safe to render anywhere including fallbacks. */
function SelectorFields({
  states,
  lgas,
  stateId,
  lgaId,
  onStateChange,
  onLgaChange,
  className,
}: SelectorFieldsProps) {
  return (
    <div className={cn("flex flex-wrap items-end gap-3", className)}>
      <div className="flex min-w-44 flex-col gap-1.5">
        <Label htmlFor="location-state" className="text-xs font-medium text-muted-foreground">
          State
        </Label>
        <StateSelector
          id="location-state"
          states={states}
          value={stateId}
          onValueChange={(next) => onStateChange(next === ALL_STATES ? undefined : next)}
          placeholder="All states"
          allowAll
        />
      </div>
      <div className="flex min-w-44 flex-col gap-1.5">
        <Label htmlFor="location-lga" className="text-xs font-medium text-muted-foreground">
          LGA
        </Label>
        <LgaSelector
          id="location-lga"
          lgas={lgas}
          stateId={stateId}
          value={lgaId}
          onValueChange={(next) => onLgaChange(next === ALL_LGAS ? undefined : next)}
          placeholder={stateId ? "All LGAs" : "Select a state first"}
          allowAll
        />
      </div>
    </div>
  );
}

/**
 * URL-synced variant. The nuqs hooks live here so this component can sit
 * inside its own Suspense boundary (useSearchParams needs one during
 * static prerendering).
 */
function UrlSyncedLocationSelector({ states, lgas, className }: Omit<LocationSelectorProps, "syncUrl">) {
  const [urlStateId, setUrlStateId] = useQueryState("stateId", { defaultValue: "" });
  const [urlLgaId, setUrlLgaId] = useQueryState("lgaId", { defaultValue: "" });

  return (
    <SelectorFields
      states={states}
      lgas={lgas}
      stateId={urlStateId || undefined}
      lgaId={urlLgaId || undefined}
      className={className}
      onStateChange={(next) => {
        void setUrlStateId(next ?? "");
        void setUrlLgaId("");
      }}
      onLgaChange={(next) => void setUrlLgaId(next ?? "")}
    />
  );
}

/**
 * State and LGA filter pair (Section 7.6 location-selector). Controlled
 * by props by default; with syncUrl it reads and writes the URL so a
 * filtered view stays shareable (Section 7.7 rule 2).
 */
function LocationSelector(props: LocationSelectorProps) {
  const { states, lgas, stateId, lgaId, onStateChange, onLgaChange, syncUrl = false, className } = props;

  if (syncUrl && stateId === undefined && lgaId === undefined) {
    return (
      <React.Suspense
        fallback={
          <SelectorFields
            states={states}
            lgas={lgas}
            className={className}
            onStateChange={() => undefined}
            onLgaChange={() => undefined}
          />
        }
      >
        <UrlSyncedLocationSelector states={states} lgas={lgas} className={className} />
      </React.Suspense>
    );
  }

  return (
    <SelectorFields
      states={states}
      lgas={lgas}
      stateId={stateId}
      lgaId={lgaId}
      className={className}
      onStateChange={(next) => {
        onStateChange?.(next);
        if (!next) onLgaChange?.(undefined);
      }}
      onLgaChange={(next) => onLgaChange?.(next)}
    />
  );
}

export { LocationSelector };
