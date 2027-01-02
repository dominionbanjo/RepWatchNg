// Geography seed for RepWatch NG.
//
// Offline and idempotent: reads the vendored Open Admin Data Nigeria
// snapshot in ./data/nigeria-geography.json (see ./data/README.md for
// provenance), upserts country, states, LGAs and wards by stable source
// code in dependency order, then verifies counts. Re-running the seed
// changes no counts and creates no duplicates.
//
// Run after migrations: node prisma/seed.mjs (from apps/api, or via the
// db:seed package script). DATABASE_URL must point at a migrated database.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import { seedIdentity } from "./seed-identity.mjs";
import { seedIngestion } from "./seed-ingestion.mjs";
import { seedFaacOfficials } from "./seed-faac-officials.mjs";
import { seedStateSources } from "./seed-state-sources.mjs";

const prisma = new PrismaClient();
const here = dirname(fileURLToPath(import.meta.url));
const snapshot = JSON.parse(readFileSync(join(here, "data", "nigeria-geography.json"), "utf8"));

async function main() {
  const { country, states, lgas, wards } = snapshot;

  const countryRow = await prisma.country.upsert({
    where: { code: country.code },
    update: { name: country.name },
    create: { code: country.code, name: country.name },
  });
  console.log(`country ${countryRow.code} seeded`);

  const stateIdByCode = new Map();
  for (const state of states) {
    const row = await prisma.state.upsert({
      where: { code: state.sourceCode },
      update: {
        name: state.name,
        slug: state.slug,
        isFederalCapital: state.isFederalCapital,
        latitude: state.latitude,
        longitude: state.longitude,
      },
      create: {
        countryId: countryRow.id,
        name: state.name,
        slug: state.slug,
        code: state.sourceCode,
        isFederalCapital: state.isFederalCapital,
        latitude: state.latitude,
        longitude: state.longitude,
      },
    });
    stateIdByCode.set(state.sourceCode, row.id);
  }
  console.log(`states upserted: ${states.length}`);

  const lgaIdByCode = new Map();
  const lgaStateByCode = new Map();
  for (const lga of lgas) {
    const stateId = stateIdByCode.get(lga.stateSourceCode);
    if (!stateId) throw new Error(`LGA ${lga.sourceCode} (${lga.name}) has no parent state ${lga.stateSourceCode} in snapshot`);
    const row = await prisma.lga.upsert({
      where: { stateId_sourceCode: { stateId, sourceCode: lga.sourceCode } },
      update: { name: lga.name, slug: lga.slug, latitude: lga.latitude, longitude: lga.longitude },
      create: {
        stateId,
        name: lga.name,
        slug: lga.slug,
        sourceCode: lga.sourceCode,
        latitude: lga.latitude,
        longitude: lga.longitude,
      },
    });
    lgaIdByCode.set(lga.sourceCode, row.id);
    lgaStateByCode.set(lga.sourceCode, stateId);
  }
  console.log(`lgas upserted: ${lgas.length}`);

  let seededWards = 0;
  for (const ward of wards) {
    const lgaId = lgaIdByCode.get(ward.lgaSourceCode);
    const stateId = lgaStateByCode.get(ward.lgaSourceCode);
    if (!lgaId || !stateId) throw new Error(`Ward ${ward.sourceCode} (${ward.name}) has no parent LGA ${ward.lgaSourceCode} in snapshot`);
    await prisma.ward.upsert({
      where: { lgaId_sourceCode: { lgaId, sourceCode: ward.sourceCode } },
      update: { name: ward.name, slug: ward.slug, latitude: ward.latitude, longitude: ward.longitude },
      create: {
        lgaId,
        stateId,
        name: ward.name,
        slug: ward.slug,
        sourceCode: ward.sourceCode,
        latitude: ward.latitude,
        longitude: ward.longitude,
      },
    });
    seededWards += 1;
    if (seededWards % 2000 === 0) console.log(`wards upserted so far: ${seededWards}`);
  }
  console.log(`wards upserted: ${seededWards}`);

  // Stage 3 identity catalogue: nine roles, permissions and grants.
  const identity = await seedIdentity(prisma);
  console.log(`identity seed verification: ${JSON.stringify(identity)}`);

  // Stage 4 ingestion sources and the MDA institution type.
  const ingestion = await seedIngestion(prisma);
  console.log(`ingestion seed verification: ${JSON.stringify(ingestion)}`);

  // Stage 5 FAAC, LGA portal and officials sources and institution types.
  const faacOfficials = await seedFaacOfficials(prisma);
  console.log(`faac and officials seed verification: ${JSON.stringify(faacOfficials)}`);

  // Stage 12 state expansion sources (config driven, licence notes recorded).
  const stateSources = await seedStateSources(prisma);
  console.log(`state sources seed verification: ${JSON.stringify(stateSources)}`);

  // Verification output: totals, FCT flag, orphan and duplicate checks.
  const [countryCount, stateCount, fctCount, lgaCount, wardCount] = await Promise.all([
    prisma.country.count(),
    prisma.state.count(),
    prisma.state.count({ where: { isFederalCapital: true } }),
    prisma.lga.count(),
    prisma.ward.count(),
  ]);
  const orphanLgas = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS n FROM lgas l LEFT JOIN states s ON s.id = l.state_id WHERE s.id IS NULL`;
  const orphanWards = await prisma.$queryRaw`
    SELECT COUNT(*)::int AS n FROM wards w LEFT JOIN lgas l ON l.id = w.lga_id WHERE l.id IS NULL`;
  const lgaPerState = await prisma.$queryRaw`
    SELECT s.code AS code, s.slug AS slug, COUNT(l.id)::int AS lgas
    FROM states s LEFT JOIN lgas l ON l.state_id = s.id
    GROUP BY s.code, s.slug ORDER BY s.code`;
  const summary = {
    countries: countryCount,
    states: stateCount,
    federalCapitalTerritoryRows: fctCount,
    lgas: lgaCount,
    wards: wardCount,
    orphanLgas: orphanLgas[0].n,
    orphanWards: orphanWards[0].n,
    lgasPerState: lgaPerState,
  };
  console.log("seed verification:", JSON.stringify(summary));

  const expected = snapshot.counts;
  if (countryCount !== 1 || stateCount !== expected.states || fctCount !== 1 || lgaCount !== expected.lgas || wardCount !== expected.wards) {
    throw new Error(`seed counts do not match snapshot: ${JSON.stringify(summary)} expected ${JSON.stringify(expected)}`);
  }
  if (summary.orphanLgas !== 0 || summary.orphanWards !== 0) {
    throw new Error(`seed left orphans: ${JSON.stringify(summary)}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
