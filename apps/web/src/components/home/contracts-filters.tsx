"use client";

import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { LgaSelector } from "@/components/geography/lga-selector";
import { StateSelector } from "@/components/geography/state-selector";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface ContractsFiltersProps {
  states: Array<{ slug: string; name: string }>;
  lgas: Array<{ slug: string; name: string; stateSlug: string }>;
  initial: { state?: string; lga?: string; q?: string };
}

/** URL-synced state, LGA and text filters for the contracts list. */
function ContractsFilters({ states, lgas, initial }: ContractsFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [stateSlug, setStateSlug] = React.useState(initial.state);
  const [lgaSlug, setLgaSlug] = React.useState(initial.lga);
  const [q, setQ] = React.useState(initial.q ?? "");

  const apply = (next: { state?: string; lga?: string; q?: string }) => {
    const params = new URLSearchParams();
    const state = next.state !== undefined ? next.state : stateSlug;
    const lga = next.lga !== undefined ? next.lga : lgaSlug;
    const text = next.q !== undefined ? next.q : q;
    if (state) params.set("state", state);
    if (lga) params.set("lga", lga);
    if (text) params.set("q", text);
    const suffix = params.toString();
    router.push(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
  };

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      role="search"
      aria-label="Filter contracts"
      onSubmit={(event) => {
        event.preventDefault();
        apply({});
      }}
    >
      <div className="flex min-w-52 flex-1 flex-col gap-1.5 sm:max-w-72">
        <label htmlFor="contracts-q" className="text-xs font-medium text-muted-foreground">
          Search title or reference
        </label>
        <Input id="contracts-q" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search contracts" />
      </div>
      <div className="flex min-w-44 flex-col gap-1.5">
        <label htmlFor="contracts-state" className="text-xs font-medium text-muted-foreground">
          State
        </label>
        <StateSelector
          id="contracts-state"
          states={states.map((s) => ({ id: s.slug, name: s.name }))}
          value={stateSlug}
          placeholder="All states"
          allowAll
          onValueChange={(next) => {
            const value = !next || next === "__all_states__" ? undefined : next;
            setStateSlug(value);
            setLgaSlug(undefined);
            apply({ state: value, lga: undefined });
          }}
        />
      </div>
      <div className="flex min-w-44 flex-col gap-1.5">
        <label htmlFor="contracts-lga" className="text-xs font-medium text-muted-foreground">
          LGA
        </label>
        <LgaSelector
          id="contracts-lga"
          lgas={lgas.map((l) => ({ id: l.slug, name: l.name, stateId: l.stateSlug }))}
          stateId={stateSlug}
          value={lgaSlug}
          placeholder={stateSlug ? "All LGAs" : "Select a state first"}
          allowAll
          disabled={!stateSlug}
          onValueChange={(next) => {
            const value = !next || next === "__all_lgas__" ? undefined : next;
            setLgaSlug(value);
            apply({ lga: value });
          }}
        />
      </div>
      <div className="flex gap-2">
        <Button type="submit">Search</Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setStateSlug(undefined);
            setLgaSlug(undefined);
            setQ("");
            router.push(pathname, { scroll: false });
          }}
        >
          Clear filters
        </Button>
      </div>
    </form>
  );
}

export { ContractsFilters };
