// Load Nigeria ADM1 (state) and ADM2 (LGA) boundary geometry into
// PostGIS (Stage 6 maps task, subtask 1).
//
// Source: geoBoundaries gbOpen for Nigeria
// (https://www.geoboundaries.org/api/current/gbOpen/NGA/ADM1/ and the
// ADM2 equivalent). The published dataset is 37 states and 774 LGAs,
// sourced from GRID3 and licensed CC BY 4.0. The script resolves the
// current download URLs from the geoBoundaries API at load time (snapshot
// URLs expire, so none are hard-coded), matches every feature to the
// seeded geography by stable source code, and upserts Boundary rows with
// ST_GeomFromGeoJSON geometry in SRID 4326 normalised to MultiPolygon.
//
// Matching (validated against the seeded snapshot in
// ./data/nigeria-geography.json):
//   states: normalised name match, with "Abuja Federal Capital Territory"
//           aliased to the seeded FCT (slug fct, code NG015).
//   LGAs:   feature centroid point-in-polygon against the matched ADM1
//           polygons gives the parent state; inside that state the LGA
//           matches by normalised name, then by nearest seeded centroid.
//           Remaining features fall back to the nearest still-unmatched
//           seeded LGA centroid nationally. Every step is reported.
//
// Usage (from apps/api, after migrate + seed):
//   node prisma/load-boundaries.mjs            load into DATABASE_URL
//   node prisma/load-boundaries.mjs --dry-run  match only, print the report
//   BOUNDARY_GEOMETRY=full node prisma/load-boundaries.mjs
//   node prisma/load-boundaries.mjs --adm1=path.geojson --adm2=path.geojson
//                                              use local GeoJSON files

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const BOUNDARY_LICENCE_NOTE =
  "geoBoundaries gbOpen Nigeria (source GRID3), Creative Commons Attribution 4.0 International (CC BY 4.0). Attribution: geoBoundaries and GRID3.";

const API_BASE = "https://www.geoboundaries.org/api/current/gbOpen/NGA";

export function normaliseName(value) {
  return String(value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") return [geometry.coordinates];
  if (geometry.type === "MultiPolygon") return geometry.coordinates;
  return [];
}

/** Even-odd ray cast over every ring of every polygon part. */
export function pointInGeometry([x, y], geometry) {
  let inside = false;
  for (const polygon of polygonsOf(geometry)) {
    for (const ring of polygon) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0];
        const yi = ring[i][1];
        const xj = ring[j][0];
        const yj = ring[j][1];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
  }
  return inside;
}

/** Shoelace centroid of the largest outer ring (good enough for matching). */
export function featureCentroid(geometry) {
  let best = null;
  for (const polygon of polygonsOf(geometry)) {
    const ring = polygon[0];
    if (!ring || ring.length < 3) continue;
    let area = 0;
    let cx = 0;
    let cy = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
      area += f;
      cx += (ring[j][0] + ring[i][0]) * f;
      cy += (ring[j][1] + ring[i][1]) * f;
    }
    area /= 2;
    const candidate =
      area === 0
        ? { point: ring[0], weight: 0 }
        : { point: [cx / (6 * area), cy / (6 * area)], weight: Math.abs(area) };
    if (!best || candidate.weight > best.weight) best = candidate;
  }
  return best ? best.point : null;
}

export function toMultiPolygon(geometry) {
  if (geometry.type === "MultiPolygon") return geometry;
  if (geometry.type === "Polygon") return { type: "MultiPolygon", coordinates: [geometry.coordinates] };
  throw new Error(`unsupported boundary geometry type ${geometry.type}`);
}

const STATE_ALIASES = new Map([[normaliseName("Abuja Federal Capital Territory"), "fct"]]);

/**
 * Match ADM1/ADM2 GeoJSON features to seeded geography rows.
 * seededStates: [{ slug, code, name }], seededLgas: [{ slug, sourceCode, name, stateSlug, latitude, longitude }].
 * Pure and database-free so the verify script can run it anywhere.
 */
export function matchBoundaries({ adm1Features, adm2Features, seededStates, seededLgas }) {
  const stateByName = new Map(seededStates.map((s) => [normaliseName(s.name), s]));
  const stateMatches = [];
  const unmatchedStates = [];
  const matchedStateBySlug = new Map();
  for (const feature of adm1Features) {
    const name = feature.properties?.shapeName ?? "";
    const aliasSlug = STATE_ALIASES.get(normaliseName(name));
    const state =
      seededStates.find((s) => s.slug === aliasSlug) ?? stateByName.get(normaliseName(name)) ?? null;
    if (!state) {
      unmatchedStates.push(name);
      continue;
    }
    if (matchedStateBySlug.has(state.slug)) {
      unmatchedStates.push(`${name} (duplicate for ${state.slug})`);
      continue;
    }
    matchedStateBySlug.set(state.slug, { state, feature });
    stateMatches.push({ state, feature });
  }

  const parentStateOf = (point) => {
    for (const { state, feature } of matchedStateBySlug.values()) {
      if (pointInGeometry(point, feature.geometry)) return state;
    }
    return null;
  };

  const lgasByStateSlug = new Map();
  for (const lga of seededLgas) {
    const list = lgasByStateSlug.get(lga.stateSlug) ?? [];
    list.push(lga);
    lgasByStateSlug.set(lga.stateSlug, list);
  }

  const usedLgaCodes = new Set();
  const lgaMatches = [];
  const unmatchedLgas = [];
  const pending = [];

  for (const feature of adm2Features) {
    const name = feature.properties?.shapeName ?? "";
    const centroid = featureCentroid(feature.geometry);
    const parent = centroid ? parentStateOf(centroid) : null;
    pending.push({ feature, name, centroid, parent });
  }

  const nearestAvailable = (candidates, centroid) => {
    let best = null;
    let bestDistance = Infinity;
    for (const lga of candidates) {
      if (usedLgaCodes.has(lga.sourceCode)) continue;
      if (lga.latitude === null || lga.longitude === null || !centroid) continue;
      const d = Math.hypot(lga.longitude - centroid[0], lga.latitude - centroid[1]);
      if (d < bestDistance) {
        bestDistance = d;
        best = lga;
      }
    }
    return { best, bestDistance };
  };

  for (const item of pending) {
    const candidates = item.parent ? lgasByStateSlug.get(item.parent.slug) ?? [] : [];
    const byName = candidates.find(
      (l) => !usedLgaCodes.has(l.sourceCode) && normaliseName(l.name) === normaliseName(item.name),
    );
    if (byName) {
      usedLgaCodes.add(byName.sourceCode);
      lgaMatches.push({ lga: byName, feature: item.feature, method: "NAME_IN_STATE" });
      continue;
    }
    const { best, bestDistance } = nearestAvailable(candidates, item.centroid);
    if (best && bestDistance < 1.5) {
      usedLgaCodes.add(best.sourceCode);
      lgaMatches.push({ lga: best, feature: item.feature, method: "NEAREST_IN_STATE" });
      continue;
    }
    unmatchedLgas.push(item);
  }

  // National fallback for the handful of LGA centroids that fall just
  // outside their simplified ADM1 polygon (coastal LGAs).
  const stillUnmatched = [];
  for (const item of unmatchedLgas) {
    const { best, bestDistance } = nearestAvailable(seededLgas, item.centroid);
    if (best && bestDistance < 1.5) {
      usedLgaCodes.add(best.sourceCode);
      lgaMatches.push({ lga: best, feature: item.feature, method: "NEAREST_NATIONAL" });
    } else {
      stillUnmatched.push(item.name);
    }
  }

  return {
    stateMatches,
    lgaMatches,
    unmatchedStateNames: unmatchedStates,
    unmatchedLgaNames: stillUnmatched,
    counts: {
      adm1Features: adm1Features.length,
      adm2Features: adm2Features.length,
      statesMatched: stateMatches.length,
      lgasMatched: lgaMatches.length,
      lgasByNameInState: lgaMatches.filter((m) => m.method === "NAME_IN_STATE").length,
      lgasByNearestInState: lgaMatches.filter((m) => m.method === "NEAREST_IN_STATE").length,
      lgasByNearestNational: lgaMatches.filter((m) => m.method === "NEAREST_NATIONAL").length,
    },
  };
}

async function downloadBoundaries(geometryKind) {
  const loadLevel = async (adm) => {
    const metaResponse = await fetch(`${API_BASE}/${adm}/`);
    if (!metaResponse.ok) throw new Error(`geoBoundaries metadata for ${adm} returned ${metaResponse.status}`);
    const meta = await metaResponse.json();
    const url = geometryKind === "full" ? meta.gjDownloadURL : meta.simplifiedGeometryGeoJSON;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`geoBoundaries ${adm} download returned ${response.status}`);
    const geojson = await response.json();
    return { features: geojson.features ?? [], meta };
  };
  const [adm1, adm2] = [await loadLevel("ADM1"), await loadLevel("ADM2")];
  return { adm1, adm2 };
}

async function loadIntoDatabase(result) {
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  const now = new Date();
  try {
    let statesLoaded = 0;
    for (const { state, feature } of result.stateMatches) {
      const geometry = JSON.stringify(toMultiPolygon(feature.geometry));
      const existing = await prisma.boundary.findFirst({ where: { kind: "STATE", state: { slug: state.slug } } });
      if (existing) {
        await prisma.$executeRawUnsafe(
          `UPDATE boundaries SET geo = ST_Multi(ST_GeomFromGeoJSON($1))::geometry(MultiPolygon,4326), geojson_key = $2, licence_note = $3, loaded_at = $4, updated_at = $4 WHERE id = $5`,
          geometry,
          feature.properties?.shapeID ?? null,
          BOUNDARY_LICENCE_NOTE,
          now,
          existing.id,
        );
      } else {
        const stateRow = await prisma.state.findFirst({ where: { slug: state.slug } });
        await prisma.$executeRawUnsafe(
          `INSERT INTO boundaries (id, kind, state_id, geo, geojson_key, licence_note, loaded_at, created_at, updated_at)
           VALUES ($1, 'STATE', $2, ST_Multi(ST_GeomFromGeoJSON($3))::geometry(MultiPolygon,4326), $4, $5, $6, $6, $6)`,
          `boundary_${state.slug}`,
          stateRow.id,
          geometry,
          feature.properties?.shapeID ?? null,
          BOUNDARY_LICENCE_NOTE,
          now,
        );
      }
      statesLoaded += 1;
    }
    let lgasLoaded = 0;
    for (const { lga, feature } of result.lgaMatches) {
      const geometry = JSON.stringify(toMultiPolygon(feature.geometry));
      const existing = await prisma.boundary.findFirst({ where: { kind: "LGA", lga: { sourceCode: lga.sourceCode } } });
      if (existing) {
        await prisma.$executeRawUnsafe(
          `UPDATE boundaries SET geo = ST_Multi(ST_GeomFromGeoJSON($1))::geometry(MultiPolygon,4326), geojson_key = $2, licence_note = $3, loaded_at = $4, updated_at = $4 WHERE id = $5`,
          geometry,
          feature.properties?.shapeID ?? null,
          BOUNDARY_LICENCE_NOTE,
          now,
          existing.id,
        );
      } else {
        const lgaRow = await prisma.lga.findFirst({ where: { sourceCode: lga.sourceCode } });
        await prisma.$executeRawUnsafe(
          `INSERT INTO boundaries (id, kind, lga_id, geo, geojson_key, licence_note, loaded_at, created_at, updated_at)
           VALUES ($1, 'LGA', $2, ST_Multi(ST_GeomFromGeoJSON($3))::geometry(MultiPolygon,4326), $4, $5, $6, $6, $6)`,
          `boundary_${lga.sourceCode}`,
          lgaRow.id,
          geometry,
          feature.properties?.shapeID ?? null,
          BOUNDARY_LICENCE_NOTE,
          now,
        );
      }
      lgasLoaded += 1;
    }
    console.log(`boundaries loaded: states=${statesLoaded} lgas=${lgasLoaded}`);
  } finally {
    await prisma.$disconnect();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const argValue = (flag) => {
    const hit = args.find((a) => a.startsWith(`${flag}=`));
    return hit ? hit.slice(flag.length + 1) : null;
  };
  const here = dirname(fileURLToPath(import.meta.url));
  const snapshot = JSON.parse(readFileSync(join(here, "data", "nigeria-geography.json"), "utf8"));
  const seededStates = snapshot.states.map((s) => ({ slug: s.slug, code: s.sourceCode, name: s.name }));
  const stateByCode = new Map(snapshot.states.map((s) => [s.sourceCode, s]));
  const seededLgas = snapshot.lgas.map((l) => ({
    slug: l.slug,
    sourceCode: l.sourceCode,
    name: l.name,
    stateSlug: stateByCode.get(l.stateSourceCode)?.slug ?? null,
    latitude: l.latitude,
    longitude: l.longitude,
  }));

  let adm1Features;
  let adm2Features;
  const localAdm1 = argValue("--adm1");
  const localAdm2 = argValue("--adm2");
  if (localAdm1 && localAdm2) {
    adm1Features = JSON.parse(readFileSync(localAdm1, "utf8")).features ?? [];
    adm2Features = JSON.parse(readFileSync(localAdm2, "utf8")).features ?? [];
  } else {
    const geometryKind = process.env.BOUNDARY_GEOMETRY === "full" ? "full" : "simplified";
    const downloaded = await downloadBoundaries(geometryKind);
    adm1Features = downloaded.adm1.features;
    adm2Features = downloaded.adm2.features;
    console.log(
      `downloaded geoBoundaries gbOpen NGA ADM1=${downloaded.adm1.meta.admUnitCount ?? adm1Features.length} ADM2=${downloaded.adm2.meta.admUnitCount ?? adm2Features.length} licence=${downloaded.adm1.meta.boundaryLicense ?? "CC BY 4.0"} geometry=${geometryKind}`,
    );
  }

  const result = matchBoundaries({ adm1Features, adm2Features, seededStates, seededLgas });
  console.log(JSON.stringify({
    counts: result.counts,
    unmatchedStates: result.unmatchedStateNames,
    unmatchedLgas: result.unmatchedLgaNames,
  }, null, 2));

  if (dryRun) {
    console.log("dry run only: no database writes");
    return;
  }
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set. Run with --dry-run to match without loading, or set DATABASE_URL after migrate + seed.");
  }
  await loadIntoDatabase(result);
}

const invokedAsScript = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1].replace(/\\/g, "/");
if (invokedAsScript || (process.argv[1] && process.argv[1].endsWith("load-boundaries.mjs"))) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
