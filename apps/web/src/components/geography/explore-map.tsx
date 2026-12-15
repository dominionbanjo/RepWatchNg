"use client";

import type { BoundaryCollection, ProjectPin } from "@repwatch/shared";
import * as React from "react";

import { NigeriaMap, type BoundaryCollectionLike } from "@/components/geography/nigeria-map";
import { cn } from "@/lib/utils";

export interface ExploreMapProps {
  /** State boundary collection from GET /boundaries?kind=STATE. */
  stateBoundaries: BoundaryCollection | null;
  /** LGA boundary collection for the selected state, when one is selected. */
  lgaBoundaries?: BoundaryCollection | null;
  selectedStateSlug?: string | null;
  selectedLgaHref?: string | null;
  /** Stable id in "lgas collection" terms: `${stateSlug}/${lgaSlug}`. */
  selectedLgaId?: string | null;
  pins?: ProjectPin[];
  onSelectState?: (stateSlug: string) => void;
  onSelectLga?: (stateSlug: string, lgaSlug: string) => void;
  className?: string;
  label?: string;
}

function toCollection(collection: BoundaryCollection, role: "state" | "lga"): BoundaryCollectionLike {
  return {
    id: `${role}-collection`,
    role,
    features: collection.features.map((f) => ({
      type: "Feature" as const,
      id: f.id,
      properties: f.properties,
      geometry: f.geometry as BoundaryFeatureGeometry,
    })),
  };
}

type BoundaryFeatureGeometry = { type: string; coordinates: unknown } | null;

/**
 * Explore Nigeria map: state polygons first, LGA polygons for the
 * selected state on top of them. Clicking a state selects it (its LGAs
 * then load), clicking an LGA opens its profile route through the
 * parent handler. Units without loaded geometry render as centroid
 * points, and the boundary metadata note under the map spells out any
 * gap. The lists beside the map are the keyboard and mobile path.
 */
function ExploreMap({
  stateBoundaries,
  lgaBoundaries,
  selectedStateSlug,
  selectedLgaId,
  pins = [],
  onSelectState,
  onSelectLga,
  className,
  label = "Explore Nigeria map",
}: ExploreMapProps) {
  const collections = React.useMemo<BoundaryCollectionLike[]>(() => {
    const list: BoundaryCollectionLike[] = [];
    if (stateBoundaries && stateBoundaries.features.length > 0) list.push(toCollection(stateBoundaries, "state"));
    if (lgaBoundaries && lgaBoundaries.features.length > 0) list.push(toCollection(lgaBoundaries, "lga"));
    return list;
  }, [stateBoundaries, lgaBoundaries]);

  const selectedFeatureId = selectedLgaId
    ? `lga:${selectedLgaId}`
    : selectedStateSlug
      ? `state:${selectedStateSlug}`
      : null;

  const markers = React.useMemo(
    () =>
      pins.map((pin) => ({
        lng: pin.lng,
        lat: pin.lat,
        label: pin.title,
        href: pin.href,
        coordinateKind: pin.coordinateKind,
      })),
    [pins],
  );

  const meta = lgaBoundaries?.meta ?? stateBoundaries?.meta ?? null;

  return (
    <div className={className}>
      <NigeriaMap
        label={label}
        boundaryCollections={collections}
        selectedFeatureId={selectedFeatureId}
        fitToData
        markers={markers}
        className={cn("h-[380px] w-full sm:h-[440px]")}
        onFeatureClick={(feature) => {
          if (feature.role === "state") {
            onSelectState?.(feature.properties.slug);
          } else {
            const stateSlug = feature.properties.stateSlug ?? selectedStateSlug ?? "";
            if (stateSlug) onSelectLga?.(stateSlug, feature.properties.slug);
          }
        }}
      />
      {meta?.missingNotice ? (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          {meta.missingNotice}
        </p>
      ) : null}
      <p className="mt-1 text-xs text-muted-foreground">{meta?.licenceNote}</p>
    </div>
  );
}

export { ExploreMap };
