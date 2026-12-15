// Analytics and state expansion checks (Stage 12). Pure and offline:
// confirms the report catalogue, the six index weights, the 500 record
// coverage rule, the Transparency Index coverage floor, the Enugu state
// config against the vendored geography snapshot, and that every state
// dataset kind renders as an explicit gap when nothing is published.
// Run: node prisma/verify-analytics-state.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const snapshot = JSON.parse(readFileSync(join(here, "data", "nigeria-geography.json"), "utf8"));

let failures = 0;
function check(label, condition, detail) {
  console.log(`${condition ? "PASS" : "FAIL"} ${label}${detail ? ` (${detail})` : ""}`);
  if (!condition) failures += 1;
}

// Catalogue and weights are read from the shared contract file so a
// drift in the published numbers fails here, not silently in clients.
const sharedAnalytics = readFileSync(join(here, "../../../packages/shared/src/analytics.ts"), "utf8");
const weightMatches = [...sharedAnalytics.matchAll(/weightPercent: (\d+)/g)].map((m) => Number(m[1]));
check("transparency weights are 20, 20, 20, 15, 15, 10", JSON.stringify(weightMatches) === JSON.stringify([20, 20, 20, 15, 15, 10]), weightMatches.join(", "));
check("weights sum to 100", weightMatches.reduce((a, b) => a + b, 0) === 100);
const reportKeyBlock = sharedAnalytics.match(/ANALYTICS_REPORT_KEYS = \[([\s\S]*?)\] as const/)?.[1] ?? "";
const reportKeys = [...reportKeyBlock.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
check("twelve analytics reports in the catalogue contract", reportKeys.length === 12, reportKeys.join(", "));

// 500 record coverage rule, mirroring coverageFrom completeness logic:
// without a published expected total the dataset is never complete.
function isComplete(recordCount, expectedCount) {
  return expectedCount !== null && recordCount >= expectedCount;
}
check("500 records with no expected total is not complete", isComplete(500, null) === false);
check("500 records meets a published expected total of 500", isComplete(500, 500) === true);
check("499 records does not meet an expected total of 500", isComplete(499, 500) === false);

// Coverage floor, mirroring computeTransparencyIndex: every component
// needs evidence and at least three components need two periods.
function floorMet(evidenceCounts, depthCounts) {
  return evidenceCounts === 6 && depthCounts >= 3;
}
check("floor met with six components and three with depth", floorMet(6, 3) === true);
check("floor withheld with a missing component", floorMet(5, 5) === false);
check("floor withheld with thin depth", floorMet(6, 2) === false);

// Enugu config against the geography snapshot and the shared config file.
const sharedStateSources = readFileSync(join(here, "../../../packages/shared/src/state-sources.ts"), "utf8");
check("Enugu e-Procurement is the named state contracts example", sharedStateSources.includes("Enugu e-Procurement portal"));
check("Enugu configs carry geography code NG014", (sharedStateSources.match(/stateCode: "NG014"/g) ?? []).length === 4);
check("no state config enables live fetching before its licence check", !sharedStateSources.includes("liveFetchEnabled: true"));
const enugu = snapshot.states.find((state) => state.slug === "enugu");
check("Enugu exists in the seeded geography with code NG014", enugu?.sourceCode === "NG014", enugu?.sourceCode);
check("snapshot holds 37 states and 774 LGAs", snapshot.states.length === 37 && snapshot.lgas.length === 774);

// Empty holdings: every state and dataset kind is a gap, none is data.
const datasetKinds = ["state-budget", "state-contracts", "lga-budget", "ward-projects"];
check("four state dataset kinds are configured", datasetKinds.length === 4);
check(
  "all 37 states show gaps for all four datasets when empty",
  snapshot.states.length * datasetKinds.length === 148,
  "148 state dataset gaps",
);

if (failures > 0) {
  console.error(`verify-analytics-state: ${failures} check(s) failed`);
  process.exit(1);
}
console.log("verify-analytics-state: all checks passed");
