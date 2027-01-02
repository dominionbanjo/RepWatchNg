"use client";

import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef } from "react";

/**
 * Scaffold-only MapLibre placeholder (client component, SSR disabled by the
 * parent page via next/dynamic). No boundary data, no tile style choice:
 * Stage 6 owns maps. The inline background-only style renders a neutral
 * canvas centred on Nigeria so no external tile service is contacted.
 */
export function ScaffoldMap() {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {},
        layers: [
          {
            id: "background",
            type: "background",
            paint: { "background-color": "#DDF2E3" },
          },
        ],
      },
      center: [8.6753, 9.082],
      zoom: 4,
    });
    return () => map.remove();
  }, []);

  return (
    <div
      ref={containerRef}
      data-testid="scaffold-map"
      className="h-64 w-full rounded-xl border border-border"
      aria-label="Placeholder map of Nigeria (scaffold only, no boundary data yet)"
    />
  );
}
