"use client";

import type { BoundaryCollection, ProjectPin } from "@repwatch/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { ExploreMapLazy } from "@/components/geography/explore-map-lazy";
import { LgaSelector } from "@/components/geography/lga-selector";
import { StateSelector } from "@/components/geography/state-selector";
import { Label } from "@/components/ui/label";

export interface ExploreSectionStateOption {
  slug: string;
  name: string;
}

export interface ExploreSectionLgaOption {
  slug: string;
  name: string;
  stateSlug: string;
  href: string;
}

export interface ExploreSectionProps {
  states: ExploreSectionStateOption[];
  /** All LGAs (for the selector pairing); the list shows the selected state's. */
  allLgas: ExploreSectionLgaOption[];
  selectedStateSlug: string | null;
  selectedStateName: string | null;
  stateBoundaries: BoundaryCollection | null;
  lgaBoundaries: BoundaryCollection | null;
  pins: ProjectPin[];
  /** Route whose query string carries the selection ("/" or "/explore"). */
  basePath: string;
  /** Extra query params preserved when the selection changes. */
  extraParams?: Record<string, string>;
}

/**
 * Explore Nigeria selection block shared by the homepage (Section 4.2 B)
 * and /explore (Section 4.3). State and LGA choices live in the URL, the
 * map clicks and the dropdowns write the same params, and the LGA list
 * beside the map is the full keyboard and mobile path to each profile.
 */
function ExploreSection({
  states,
  allLgas,
  selectedStateSlug,
  selectedStateName,
  stateBoundaries,
  lgaBoundaries,
  pins,
  basePath,
  extraParams = {},
}: ExploreSectionProps) {
  const router = useRouter();

  const navigate = React.useCallback(
    (params: Record<string, string | null>) => {
      const search = new URLSearchParams(extraParams);
      for (const [key, value] of Object.entries(params)) {
        if (value) search.set(key, value);
        else search.delete(key);
      }
      const suffix = search.toString();
      router.push(suffix ? `${basePath}?${suffix}` : basePath, { scroll: false });
    },
    [basePath, extraParams, router],
  );

  const stateOptions = states.map((s) => ({ id: s.slug, name: s.name }));
  const lgaOptions = allLgas.map((l) => ({ id: l.slug, name: l.name, stateId: l.stateSlug }));
  const selectedLgas = selectedStateSlug
    ? allLgas.filter((l) => l.stateSlug === selectedStateSlug)
    : [];

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <ExploreMapLazy
        stateBoundaries={stateBoundaries}
        lgaBoundaries={lgaBoundaries}
        selectedStateSlug={selectedStateSlug}
        pins={pins}
        onSelectState={(slug) => navigate({ state: slug, lga: null })}
        onSelectLga={(stateSlug, lgaSlug) => {
          router.push(`/explore/states/${stateSlug}/lgas/${lgaSlug}`);
        }}
        label="Explore Nigeria map. Select a state to see its LGAs."
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="explore-state" className="text-xs font-medium text-muted-foreground">
            State
          </Label>
          <StateSelector
            id="explore-state"
            states={stateOptions}
            value={selectedStateSlug ?? undefined}
            onValueChange={(slug) => navigate({ state: slug || null, lga: null })}
            placeholder="Select a state on the map or list"
            allowAll
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="explore-lga" className="text-xs font-medium text-muted-foreground">
            Local Government Area
          </Label>
          <LgaSelector
            id="explore-lga"
            lgas={lgaOptions}
            stateId={selectedStateSlug ?? undefined}
            disabled={!selectedStateSlug}
            placeholder={selectedStateSlug ? "Select an LGA" : "Select a state first"}
            onValueChange={(slug) => {
              if (!slug || !selectedStateSlug) return;
              router.push(`/explore/states/${selectedStateSlug}/lgas/${slug}`);
            }}
          />
        </div>
        {selectedStateSlug ? (
          <nav aria-label={`LGAs in ${selectedStateName ?? selectedStateSlug}`} className="min-h-0">
            <p className="mb-2 text-sm font-medium text-foreground">
              LGAs in {selectedStateName ?? selectedStateSlug} ({selectedLgas.length})
            </p>
            {selectedLgas.length === 0 ? (
              <p className="text-sm text-muted-foreground" role="status">
                No LGAs are listed for this state yet.
              </p>
            ) : (
              <ul className="max-h-80 space-y-1 overflow-y-auto pr-1">
                {selectedLgas.map((lga) => (
                  <li key={lga.slug}>
                    <Link
                      href={lga.href}
                      className="block rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {lga.name}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link
              href={`/explore/states/${selectedStateSlug}`}
              className="mt-3 inline-block text-sm font-medium text-primary underline underline-offset-4"
            >
              Open the {selectedStateName ?? selectedStateSlug} state page
            </Link>
          </nav>
        ) : (
          <p className="text-sm text-muted-foreground" role="status">
            Select a state on the map or from the list to see its LGAs. Keyboard users can tab
            through the same choices here without touching the map.
          </p>
        )}
      </div>
    </div>
  );
}

export { ExploreSection };
