// Verification for the Stage 6 discovery shell (maps, homepage and
// Nigeria explorer). Two parts:
//
// 1. Boundary matching (always runs, no database): downloads the
//    geoBoundaries gbOpen Nigeria ADM1/ADM2 simplified GeoJSON (or reads
//    --adm1/--adm2 local files), matches every feature to the seeded
//    geography with the same pure matcher the loader uses, and asserts
//    37/37 states and 774/774 LGAs resolve. This is the check that the
//    PostGIS load will cover every unit, with no invented outlines.
//
// 2. Database checks (only when DATABASE_URL is set): seeded counts,
//    boundary rows loaded per kind, and the aggregates behind the
//    homepage statistics resolve without error.
//
// Run: node prisma/verify-explorer.mjs [--adm1=path --adm2=path]

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { matchBoundaries } from "./load-boundaries.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const snapshot = JSON.parse(readFileSync(join(here, "data", "nigeria-geography.json"), "utf8"));

let failures = 0;
function check(label, condition, detail) {
  console.log(`${condition ? "PASS" : "FAIL"} ${label}${detail ? ` (${detail})` : ""}`);
  if (!condition) failures += 1;
}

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

async function loadFeatures() {
  const args = process.argv.slice(2);
  const argValue = (flag) => {
    const hit = args.find((a) => a.startsWith(`${flag}=`));
    return hit ? hit.slice(flag.length + 1) : null;
  };
  const localAdm1 = argValue("--adm1");
  const localAdm2 = argValue("--adm2");
  if (localAdm1 && localAdm2) {
    return {
      adm1Features: JSON.parse(readFileSync(localAdm1, "utf8")).features ?? [],
      adm2Features: JSON.parse(readFileSync(localAdm2, "utf8")).features ?? [],
    };
  }
  const loadLevel = async (adm) => {
    const meta = await (await fetch(`https://www.geoboundaries.org/api/current/gbOpen/NGA/${adm}/`)).json();
    const geojson = await (await fetch(meta.simplifiedGeometryGeoJSON)).json();
    return geojson.features ?? [];
  };
  return { adm1Features: await loadLevel("ADM1"), adm2Features: await loadLevel("ADM2") };
}

const { adm1Features, adm2Features } = await loadFeatures();
const result = matchBoundaries({ adm1Features, adm2Features, seededStates, seededLgas });
check("ADM1 features present", adm1Features.length === 37, `${adm1Features.length} features`);
check("ADM2 features present", adm2Features.length === 774, `${adm2Features.length} features`);
check("all 37 states match seeded geography", result.counts.statesMatched === 37, `${result.counts.statesMatched}/37`);
check("all 774 LGAs match seeded geography", result.counts.lgasMatched === 774, `${result.counts.lgasMatched}/774`);
check("no unmatched state names", result.unmatchedStateNames.length === 0, result.unmatchedStateNames.join(", "));
check("no unmatched LGA names", result.unmatchedLgaNames.length === 0, result.unmatchedLgaNames.join(", "));
const seenLgaCodes = new Set(result.lgaMatches.map((m) => m.lga.sourceCode));
check("LGA matches are one-to-one", seenLgaCodes.size === result.lgaMatches.length);

if (!process.env.DATABASE_URL) {
  console.log("SKIP database checks (DATABASE_URL not set): counts, loaded boundaries and statistics aggregates need a migrated, seeded database");
} else {
  const { PrismaClient } = await import("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const [stateCount, lgaCount] = await Promise.all([prisma.state.count(), prisma.lga.count()]);
    check("database has 37 states", stateCount === 37, `${stateCount}`);
    check("database has 774 LGAs", lgaCount === 774, `${lgaCount}`);
    const stateBoundaries = await prisma.$queryRawUnsafe(
      "SELECT count(*)::int AS n FROM boundaries WHERE kind = 'STATE' AND geo IS NOT NULL",
    );
    const lgaBoundaries = await prisma.$queryRawUnsafe(
      "SELECT count(*)::int AS n FROM boundaries WHERE kind = 'LGA' AND geo IS NOT NULL",
    );
    check("state boundaries loaded in PostGIS", Number(stateBoundaries[0].n) === 37, `${stateBoundaries[0].n}/37`);
    check("LGA boundaries loaded in PostGIS", Number(lgaBoundaries[0].n) === 774, `${lgaBoundaries[0].n}/774`);
    const [contracts, projects, allocations] = await Promise.all([
      prisma.contract.count(),
      prisma.project.count(),
      prisma.allocation.count(),
    ]);
    check("statistics aggregates resolve", contracts >= 0 && projects >= 0 && allocations >= 0, `contracts=${contracts} projects=${projects} allocations=${allocations}`);
  } finally {
    await prisma.$disconnect();
  }
}

console.log(failures === 0 ? "verify-explorer: all checks passed" : `verify-explorer: ${failures} check(s) failed`);
process.exit(failures === 0 ? 0 : 1);
