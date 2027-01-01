"use client";

import dynamic from "next/dynamic";
import type { ComponentProps } from "react";

import type { ExploreMap } from "./explore-map";

type ExploreMapProps = ComponentProps<typeof ExploreMap>;

// MapLibre touches window at import time, so the map loads client-side
// only (same pattern as scaffold-map-lazy).
const ExploreMapClient = dynamic(
  () => import("./explore-map").then((mod) => mod.ExploreMap),
  { ssr: false },
);

export function ExploreMapLazy(props: ExploreMapProps) {
  return <ExploreMapClient {...props} />;
}
