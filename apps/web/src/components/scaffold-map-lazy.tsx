"use client";

import dynamic from "next/dynamic";

// MapLibre touches window at import time, so it is loaded client-side only.
// The ssr:false option must live in a Client Component (Next.js 15 rule).
const ScaffoldMap = dynamic(
  () => import("./scaffold-map").then((mod) => mod.ScaffoldMap),
  { ssr: false },
);

export function ScaffoldMapLazy() {
  return <ScaffoldMap />;
}
