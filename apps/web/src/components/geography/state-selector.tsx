"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { LocationOption } from "@/components/shared/location-selector";

export interface StateSelectorProps {
  states: LocationOption[];
  value?: string;
  onValueChange?: (stateId: string) => void;
  placeholder?: string;
  /** Include an "All states" sentinel option above the list. */
  allowAll?: boolean;
  allValue?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
}

/** State dropdown for filters and forms (Section 7.6 geography group). */
function StateSelector({
  states,
  value,
  onValueChange,
  placeholder = "Select a state",
  allowAll = false,
  allValue = "__all_states__",
  id,
  disabled,
  className,
}: StateSelectorProps) {
  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger id={id} className={className} aria-label="State">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allowAll ? <SelectItem value={allValue}>All states</SelectItem> : null}
        {states.map((state) => (
          <SelectItem key={state.id} value={state.id}>
            {state.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export { StateSelector };
