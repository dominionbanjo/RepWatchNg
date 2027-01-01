"use client";

import { useRouter } from "next/navigation";
import * as React from "react";

import { LgaSelector } from "@/components/geography/lga-selector";
import { StateSelector } from "@/components/geography/state-selector";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export interface FinderEntryProps {
  states: Array<{ slug: string; name: string }>;
  lgas: Array<{ slug: string; name: string; stateSlug: string }>;
  initialState?: string;
  initialLga?: string;
}

/**
 * Prominent "Who represents you?" entry point (Section 19.5). The
 * choices go into the URL of /find-representatives, where the grouped
 * results link to full profiles. Works without an account.
 */
function RepresentativesFinderEntry({ states, lgas, initialState, initialLga }: FinderEntryProps) {
  const router = useRouter();
  const [stateSlug, setStateSlug] = React.useState<string | undefined>(initialState || undefined);
  const [lgaSlug, setLgaSlug] = React.useState<string | undefined>(initialLga || undefined);

  const stateOptions = states.map((s) => ({ id: s.slug, name: s.name }));
  const lgaOptions = lgas.map((l) => ({ id: l.slug, name: l.name, stateId: l.stateSlug }));

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const params = new URLSearchParams();
        if (stateSlug) params.set("state", stateSlug);
        if (lgaSlug) params.set("lga", lgaSlug);
        router.push(`/find-representatives?${params.toString()}`);
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="finder-state" className="text-xs font-medium text-foreground">
          Your state
        </Label>
        <StateSelector
          id="finder-state"
          states={stateOptions}
          value={stateSlug}
          onValueChange={(next) => {
            setStateSlug(next || undefined);
            setLgaSlug(undefined);
          }}
          placeholder="Select your state"
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="finder-lga" className="text-xs font-medium text-foreground">
          Your LGA
        </Label>
        <LgaSelector
          id="finder-lga"
          lgas={lgaOptions}
          stateId={stateSlug}
          value={lgaSlug}
          onValueChange={(next) => setLgaSlug(next || undefined)}
          placeholder={stateSlug ? "Select your LGA" : "Select a state first"}
          disabled={!stateSlug}
        />
      </div>
      <Button type="submit" disabled={!stateSlug} className="w-full sm:w-auto">
        Find my representatives
      </Button>
      <p className="text-xs text-muted-foreground">
        President to ward councillor, each linking to a full profile. Slots without a verified
        record say so plainly instead of disappearing.
      </p>
    </form>
  );
}

export { RepresentativesFinderEntry };
