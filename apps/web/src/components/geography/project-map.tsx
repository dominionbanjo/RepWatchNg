"use client";

import * as React from "react";

import { NigeriaMap } from "@/components/geography/nigeria-map";
import { cn } from "@/lib/utils";

export interface ProjectMapPoint {
  id: string;
  lng: number;
  lat: number;
  title: string;
  href?: string;
  coordinateKind?: "EXACT" | "LGA_CENTROID" | "STATE_CENTROID";
}

export interface ProjectMapProps {
  points: ProjectMapPoint[];
  className?: string;
}

/**
 * Project locations map. Pins link to their project pages and spell out
 * whether the pin is the stored project point or an LGA/state centroid
 * fallback. Records without any coordinates stay in the accompanying
 * table, so no location information is lost on small screens
 * (Section 7.7 rule 10).
 */
function ProjectMap({ points, className }: ProjectMapProps) {
  const markers = React.useMemo(
    () =>
      points.map((point) => ({
        lng: point.lng,
        lat: point.lat,
        label: point.title,
        href: point.href,
        coordinateKind: point.coordinateKind,
      })),
    [points],
  );
  return (
    <div className={className}>
      <NigeriaMap
        label={`Map showing ${points.length} project locations`}
        markers={markers}
        fitToData={points.length > 0}
        className={cn("h-80", points.length === 0 && "opacity-60")}
      />
      <p className="mt-2 text-xs text-muted-foreground" role="status">
        {points.length} project location{points.length === 1 ? "" : "s"} plotted
        {points.length === 0 ? ". Locations without coordinates are listed in the table below." : "."}
      </p>
    </div>
  );
}

export { ProjectMap };
