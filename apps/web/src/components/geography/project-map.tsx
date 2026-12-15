"use client";

import { NigeriaMap } from "@/components/geography/nigeria-map";
import { cn } from "@/lib/utils";

export interface ProjectMapPoint {
  id: string;
  lng: number;
  lat: number;
  title: string;
}

export interface ProjectMapProps {
  points: ProjectMapPoint[];
  className?: string;
}

/**
 * Project locations map. Points come from project locations with real
 * coordinates; records without coordinates stay in the accompanying
 * table, so no location information is lost on small screens
 * (Section 7.7 rule 10).
 */
function ProjectMap({ points, className }: ProjectMapProps) {
  return (
    <div className={className}>
      <NigeriaMap
        label={`Map showing ${points.length} project locations`}
        markers={points.map((point) => ({
          lng: point.lng,
          lat: point.lat,
          label: point.title,
        }))}
        className={cn(points.length === 0 && "opacity-60")}
      />
      <p className="mt-2 text-xs text-muted-foreground" role="status">
        {points.length} project location{points.length === 1 ? "" : "s"} plotted
        {points.length === 0 ? ". Locations without coordinates are listed in the table below." : "."}
      </p>
    </div>
  );
}

export { ProjectMap };
