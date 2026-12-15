"use client";

import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import * as React from "react";

import { cn } from "@/lib/utils";

export interface MapMarker {
  lng: number;
  lat: number;
  label?: string;
}

export interface NigeriaMapProps {
  markers?: MapMarker[];
  center?: [number, number];
  zoom?: number;
  className?: string;
  /** Accessible name for the map region. */
  label?: string;
}

/**
 * Baseline Nigeria map on MapLibre GL (Section 7.6 geography group).
 * The inline background style renders a neutral canvas centred on
 * Nigeria with the accent tint, so no external tile service is
 * contacted; the Stage 6 maps task owns boundary layers and tiles.
 * Markers render as primary-coloured pins with a label popup.
 */
function NigeriaMap({
  markers = [],
  center = [8.6753, 9.082],
  zoom = 5,
  className,
  label = "Map of Nigeria",
}: NigeriaMapProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<maplibregl.Map | null>(null);
  const markersRef = React.useRef<maplibregl.Marker[]>([]);

  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {},
        layers: [
          {
            id: "background",
            type: "background",
            paint: { "background-color": "#eef3ef" },
          },
        ],
      },
      center,
      zoom,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    mapRef.current = map;
    return () => {
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // Initialise once; centre and zoom changes re-render via markers effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = markers.map((marker) => {
      const element = document.createElement("div");
      element.className =
        "flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-primary shadow";
      element.setAttribute("role", "img");
      element.setAttribute("aria-label", marker.label ?? "Map marker");
      const plotted = new maplibregl.Marker({ element })
        .setLngLat([marker.lng, marker.lat])
        .addTo(map);
      if (marker.label) {
        plotted.setPopup(
          new maplibregl.Popup({ offset: 14 }).setText(marker.label),
        );
      }
      return plotted;
    });
  }, [markers]);

  return (
    <div
      ref={containerRef}
      data-testid="nigeria-map"
      role="region"
      aria-label={label}
      className={cn("h-72 w-full rounded-xl border border-border", className)}
    />
  );
}

export { NigeriaMap };
