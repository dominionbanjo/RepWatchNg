"use client";

import type { BoundaryCollection, ProjectPin } from "@repwatch/shared";
import { useRouter } from "next/navigation";

import { ExploreMapLazy } from "@/components/geography/explore-map-lazy";

export interface ProfileMapProps {
  stateBoundaries: BoundaryCollection | null;
  lgaBoundaries: BoundaryCollection | null;
  selectedStateSlug?: string | null;
  selectedLgaId?: string | null;
  pins?: ProjectPin[];
  label?: string;
}

/**
 * Map block for state and LGA profile pages. Clicking an LGA opens its
 * profile; clicking a state heads to that state page (the LGA list on
 * the page remains the keyboard path).
 */
function ProfileMap({ stateBoundaries, lgaBoundaries, selectedStateSlug, selectedLgaId, pins = [], label }: ProfileMapProps) {
  const router = useRouter();
  return (
    <ExploreMapLazy
      stateBoundaries={stateBoundaries}
      lgaBoundaries={lgaBoundaries}
      selectedStateSlug={selectedStateSlug}
      selectedLgaId={selectedLgaId}
      pins={pins}
      label={label}
      onSelectState={(slug) => {
        if (slug !== selectedStateSlug) router.push(`/explore/states/${slug}`);
      }}
      onSelectLga={(stateSlug, lgaSlug) => {
        router.push(`/explore/states/${stateSlug}/lgas/${lgaSlug}`);
      }}
    />
  );
}

export { ProfileMap };
