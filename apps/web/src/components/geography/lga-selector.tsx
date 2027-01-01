"use client";

import * as React from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { LgaOption } from "@/components/shared/location-selector";

export interface LgaSelectorProps {
  lgas: LgaOption[];
  /** When set, only LGAs inside this state are offered. */
  stateId?: string;
  value?: string;
  onValueChange?: (lgaId: string) => void;
  placeholder?: string;
  allowAll?: boolean;
  allValue?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

/** LGA dropdown, filtered to one state when a state is chosen. */
function LgaSelector({
  lgas,
  stateId,
  value,
  onValueChange,
  placeholder = "Select an LGA",
  allowAll = false,
  allValue = "__all_lgas__",
  id,
  disabled,
  className,
}: LgaSelectorProps) {
  const filtered = React.useMemo(
    () => (stateId ? lgas.filter((lga) => lga.stateId === stateId) : lgas),
    [lgas, stateId],
  );
  const isDisabled = disabled || (!stateId && filtered.length === 0);
  return (
    <Select value={value} onValueChange={onValueChange} disabled={isDisabled}>
      <SelectTrigger id={id} className={className} aria-label="Local Government Area">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allowAll && stateId ? <SelectItem value={allValue}>All LGAs</SelectItem> : null}
        {filtered.map((lga) => (
          <SelectItem key={lga.id} value={lga.id}>
            {lga.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export { LgaSelector };
