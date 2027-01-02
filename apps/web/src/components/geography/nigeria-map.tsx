"use client";

import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import * as React from "react";

import { cn } from "@/lib/utils";

export interface MapMarker {
  lng: number;
  lat: number;
  label?: string;
  /** When set, the pin popup links to this record page. */
  href?: string;
  /** EXACT point vs centroid fallback, spelled out in the popup. */
  coordinateKind?: "EXACT" | "LGA_CENTROID" | "STATE_CENTROID";
}

export interface BoundaryFeatureLike {
  type: "Feature";
  id: string;
  properties: {
    kind: "STATE" | "LGA";
    slug: string;
    name: string;
    stateSlug: string | null;
    stateName: string | null;
    sourceCode: string;
    boundaryLoaded: boolean;
    centroid: { lng: number; lat: number } | null;
  };
  geometry: { type: string; coordinates: unknown } | null;
}

export interface BoundaryCollectionLike {
  id: string;
  role: "state" | "lga";
  features: BoundaryFeatureLike[];
}

export interface NigeriaMapProps {
  markers?: MapMarker[];
  /** Boundary/centroid GeoJSON collections (state polygons, LGA polygons). */
  boundaryCollections?: BoundaryCollectionLike[];
  /** Selected feature in "role:id" form, for example "state:lagos". */
  selectedFeatureId?: string | null;
  onFeatureClick?: (feature: { role: "state" | "lga"; id: string; properties: BoundaryFeatureLike["properties"] }) => void;
  center?: [number, number];
  zoom?: number;
  /** Fly to the bounds of the collections and markers when they change. */
  fitToData?: boolean;
  className?: string;
  /** Accessible name for the map region. */
  label?: string;
}

function collectBounds(geometry: { type: string; coordinates: any } | null, bounds: maplibregl.LngLatBounds) {
  if (!geometry) return;
  const walk = (coords: any): void => {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      bounds.extend([coords[0], coords[1]] as [number, number]);
      return;
    }
    coords.forEach(walk);
  };
  walk(geometry.coordinates);
}

/**
 * Nigeria map on MapLibre GL (Section 7.6 geography group, FR-22).
 * Boundary outlines come from PostGIS via GET /boundaries; units whose
 * geometry has not been loaded yet arrive as centroid points and render
 * in the point layer, with boundaryLoaded=false in their properties, so
 * the map never invents an outline. The canvas is keyboard pannable
 * when focused, and every selection the map offers is mirrored by the
 * state/LGA lists beside it for full keyboard and mobile access.
 */
function NigeriaMap({
  markers = [],
  boundaryCollections = [],
  selectedFeatureId,
  onFeatureClick,
  center = [8.6753, 9.082],
  zoom = 5,
  fitToData = false,
  className,
  label = "Map of Nigeria",
}: NigeriaMapProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<maplibregl.Map | null>(null);
  const markersRef = React.useRef<maplibregl.Marker[]>([]);
  const featureIndexRef = React.useRef(new Map<string, BoundaryFeatureLike>());
  const onFeatureClickRef = React.useRef(onFeatureClick);
  onFeatureClickRef.current = onFeatureClick;

  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {},
        layers: [{ id: "background", type: "background", paint: { "background-color": "#eef3ef" } }],
      },
      center,
      zoom,
      keyboard: true,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    mapRef.current = map;
    return () => {
      markersRef.current.forEach((marker) => marker.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // Initialise once; data layers reconcile in their own effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Boundary collections: one source per collection with fill, line,
  // point and highlight layers. Rebuilt when the collections change.
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const created: string[] = [];
      for (const collection of boundaryCollections) {
        const sourceId = `collection-${collection.id}`;
        created.push(sourceId);
        const data = {
          type: "FeatureCollection" as const,
          features: collection.features.map((feature) => {
            featureIndexRef.current.set(`${collection.role}:${feature.id}`, feature);
            return {
              ...feature,
              properties: { ...feature.properties, _fid: `${collection.role}:${feature.id}` },
            };
          }),
        };
        const existing = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
        if (existing) {
          existing.setData(data as never);
          continue;
        }
        const isState = collection.role === "state";
        map.addSource(sourceId, { type: "geojson", data: data as never });
        map.addLayer({
          id: `${sourceId}-fill`,
          type: "fill",
          source: sourceId,
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "fill-color": isState ? "#174c3a" : "#2e7d5b",
            "fill-opacity": isState ? 0.08 : 0.05,
          },
        });
        map.addLayer({
          id: `${sourceId}-line`,
          type: "line",
          source: sourceId,
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "line-color": "#174c3a",
            "line-width": isState ? 1.4 : 0.8,
            "line-opacity": isState ? 0.75 : 0.55,
            ...(isState ? {} : { "line-dasharray": [3, 2] }),
          },
        });
        map.addLayer({
          id: `${sourceId}-highlight`,
          type: "line",
          source: sourceId,
          filter: ["==", ["get", "_fid"], "__none__"],
          paint: { "line-color": "#b45309", "line-width": 3, "line-opacity": 0.95 },
        });
        map.addLayer({
          id: `${sourceId}-point`,
          type: "circle",
          source: sourceId,
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-radius": 6,
            "circle-color": "#174c3a",
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2,
          },
        });
        const handleClick = (event: maplibregl.MapLayerMouseEvent) => {
          const hit = event.features?.[0];
          if (!hit) return;
          const fid = String((hit.properties as Record<string, string>)?._fid ?? "");
          const feature = featureIndexRef.current.get(fid);
          if (!feature || !onFeatureClickRef.current) return;
          const role = fid.startsWith("lga:") ? "lga" : "state";
          onFeatureClickRef.current({ role, id: feature.id, properties: feature.properties });
        };
        map.on("click", `${sourceId}-fill`, handleClick);
        map.on("click", `${sourceId}-point`, handleClick);
        map.on("mouseenter", `${sourceId}-fill`, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", `${sourceId}-fill`, () => {
          map.getCanvas().style.cursor = "";
        });
      }
      if (fitToData && boundaryCollections.length > 0) {
        const bounds = new maplibregl.LngLatBounds();
        let seen = false;
        for (const collection of boundaryCollections) {
          for (const feature of collection.features) {
            if (feature.geometry) {
              collectBounds(feature.geometry as never, bounds);
              seen = true;
            }
          }
        }
        if (seen) map.fitBounds(bounds, { padding: 32, maxZoom: 9, duration: 600 });
      }
    };
    if (map.loaded()) apply();
    else map.once("load", apply);
    // Layers are reconciled by collection id; cleanup happens on unmount.
  }, [boundaryCollections, fitToData]);

  // Selection highlight follows the selected feature id.
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getStyle()) return;
    for (const collection of boundaryCollections) {
      const layerId = `collection-${collection.id}-highlight`;
      if (!map.getLayer(layerId)) continue;
      map.setFilter(layerId, [
        "==",
        ["get", "_fid"],
        selectedFeatureId ?? "__none__",
      ] as never);
    }
  }, [selectedFeatureId, boundaryCollections]);

  // Project and place markers, with linked popups.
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
      const plotted = new maplibregl.Marker({ element }).setLngLat([marker.lng, marker.lat]).addTo(map);
      if (marker.label || marker.href) {
        const popupBody = document.createElement("div");
        popupBody.className = "max-w-56";
        const title = document.createElement("p");
        title.className = "font-medium";
        title.textContent = marker.label ?? "Project location";
        popupBody.appendChild(title);
        if (marker.coordinateKind && marker.coordinateKind !== "EXACT") {
          const note = document.createElement("p");
          note.className = "text-xs text-neutral-500";
          note.textContent =
            marker.coordinateKind === "LGA_CENTROID"
              ? "LGA centre (no exact project coordinates published)"
              : "State centre (no exact project coordinates published)";
          popupBody.appendChild(note);
        }
        if (marker.href) {
          const link = document.createElement("a");
          link.href = marker.href;
          link.className = "text-sm font-medium underline underline-offset-2";
          link.textContent = "View project";
          popupBody.appendChild(link);
        }
        plotted.setPopup(new maplibregl.Popup({ offset: 14 }).setDOMContent(popupBody));
      }
      return plotted;
    });
  }, [markers]);

  return (
    <div className={cn("w-full", className)}>
      <div
        ref={containerRef}
        data-testid="nigeria-map"
        role="region"
        aria-label={`${label}. Interactive map: when focused, arrow keys pan and plus/minus zoom. The state and LGA lists beside the map offer the same choices by keyboard.`}
        tabIndex={0}
        className="h-full min-h-64 w-full rounded-xl border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </div>
  );
}

export { NigeriaMap };
