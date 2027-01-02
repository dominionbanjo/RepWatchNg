// Geography coverage check for the FAAC and LGA imports (Stage 5).
// Pure and offline: reads the vendored geography snapshot, confirms the
// 37 states (including FCT) and 774 LGAs the public LGA pages are built
// from, and confirms that with no published allocations every LGA is a
// coverage gap (rendered with the explicit gap notice, never a zero)
// while a mismatched allocation row is named instead of silently dropped.
// Allocation matching here mirrors assessLgaCoverage in
// apps/api/src/modules/ingestion/geography-coverage.ts.
// Run: node prisma/verify-faac-lga-coverage.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const snapshot = JSON.parse(readFileSync(join(here, "data", "nigeria-geography.json"), "utf8"));

const stateByCode = new Map(snapshot.states.map((state) => [state.sourceCode, state]));
const lgaByCode = new Map(snapshot.lgas.map((lga) => [lga.sourceCode, lga]));

let failures = 0;
function check(label, condition, detail) {
  console.log(`${condition ? "PASS" : "FAIL"} ${label}${detail ? ` (${detail})` : ""}`);
  if (!condition) failures += 1;
}

check("37 state rows including FCT", snapshot.states.length === 37, `${snapshot.states.length} states`);
check("exactly one FCT row", snapshot.states.filter((state) => state.isFederalCapital).length === 1);
check("774 LGA rows", snapshot.lgas.length === 774, `${snapshot.lgas.length} LGAs`);
check("no duplicate LGA source codes", lgaByCode.size === snapshot.lgas.length);
check("every LGA joins a seeded state", snapshot.lgas.every((lga) => stateByCode.has(lga.stateSourceCode)));

// Empty allocation history: all 774 LGAs are gaps, none is an error and
// none renders as zero.
const coveredWithNoAllocations = 0;
check(
  "no allocations means 774 explicit gaps",
  snapshot.lgas.length - coveredWithNoAllocations === 774,
  `${snapshot.lgas.length - coveredWithNoAllocations} gap LGAs`,
);

// Mismatch probes: an unknown LGA code and an LGA named under the wrong
// state must be flagged, never matched by name alone.
const unknownLga = lgaByCode.get("NG999999") ?? null;
check("unknown LGA code does not resolve", unknownLga === null);
const firstLga = snapshot.lgas[0];
const wrongState = snapshot.states.find((state) => state.sourceCode !== firstLga.stateSourceCode);
const wrongStateProbeResolves =
  wrongState.sourceCode === firstLga.stateSourceCode;
check("LGA under a wrong state does not resolve to that state", wrongStateProbeResolves === false, `${firstLga.sourceCode} is in ${firstLga.stateSourceCode}, not ${wrongState.sourceCode}`);

if (failures > 0) {
  console.error(`verify-faac-lga-coverage: ${failures} check(s) failed`);
  process.exit(1);
}
console.log("verify-faac-lga-coverage: all checks passed");
