// State expansion source seed (Stage 12). Idempotent: upserts one
// DataSource row per configured state dataset in
// packages/shared/src/state-sources.ts. The seed mirrors the config
// values that the API also reads from the shared package, because seed
// scripts are plain .mjs and cannot import the TypeScript build.
// Onboarding a new state means adding its config entries in the shared
// package and mirroring them here, then this seed creates the rows with
// licence note, update schedule and coverage note already recorded, so
// each state dataset shows its source, licence note and last collection
// date (last collection comes from its import jobs and snapshots).
//
// Licence facts are never invented here: entries without a recorded
// licence check keep liveFetchEnabled false in the shared config and the
// termsNotes below say exactly that.

export const STATE_SOURCE_SEED_ROWS = [
  {
    slug: "enugu-state-contracts",
    name: "Enugu e-Procurement portal",
    publisherName: "Enugu State Government",
    sourceType: "downloads",
    baseUrl: null,
    licenceName: null,
    termsNotes:
      "Named in the source document as the state level OCDS procurement example. Licence and redistribution terms not yet verified for this state portal. Operator supplied downloads only until the check is recorded; no live scheduled fetching.",
    updateSchedule: null,
    coverageNotes:
      "State contract records in OCDS form where published (JSON, CSV or Excel downloads). Each download is snapshot first, parsed second, and published only after moderator review. Licence and redistribution terms not yet verified for this state portal. Operator supplied downloads only until the check is recorded; no live scheduled fetching.",
  },
  {
    slug: "enugu-state-budget",
    name: "Enugu State budget publications",
    publisherName: "Enugu State Government",
    sourceType: "documents",
    baseUrl: null,
    licenceName: null,
    termsNotes:
      "Licence and redistribution terms not yet verified for this state portal. Operator supplied downloads only until the check is recorded; no live scheduled fetching.",
    updateSchedule: null,
    coverageNotes:
      "State budget lines from the individual state portal (PDF, Excel or CSV as published). Formats vary by state; the field aliases in the connector factory absorb the usual header spellings without per state code. Licence and redistribution terms not yet verified for this state portal. Operator supplied downloads only until the check is recorded; no live scheduled fetching.",
  },
  {
    slug: "enugu-lga-budgets",
    name: "Enugu LGA council financial documents",
    publisherName: "Enugu State local government councils",
    sourceType: "documents",
    baseUrl: null,
    licenceName: null,
    termsNotes:
      "Licence and redistribution terms not yet verified for this state portal. Operator supplied downloads only until the check is recorded; no live scheduled fetching.",
    updateSchedule: null,
    coverageNotes:
      "LGA budget lines from council financial documents. A row must name its LGA (code, slug or name inside the configured state). Rows without an LGA fail validation and stay visible for review. Licence and redistribution terms not yet verified for this state portal. Operator supplied downloads only until the check is recorded; no live scheduled fetching.",
  },
  {
    slug: "enugu-ward-projects",
    name: "Enugu ward level project publications",
    publisherName: "Enugu State Government",
    sourceType: "documents",
    baseUrl: null,
    licenceName: null,
    termsNotes:
      "Licence and redistribution terms not yet verified for this state portal. Operator supplied downloads only until the check is recorded; no live scheduled fetching.",
    updateSchedule: null,
    coverageNotes:
      "Project records with ward level coverage where published. A row should name its ward inside its LGA; ward names that do not match the seeded geography fail at publication and stay in the review queue instead of a fuzzy write. Licence and redistribution terms not yet verified for this state portal. Operator supplied downloads only until the check is recorded; no live scheduled fetching.",
  },
];

export async function seedStateSources(prisma) {
  for (const source of STATE_SOURCE_SEED_ROWS) {
    await prisma.dataSource.upsert({
      where: { slug: source.slug },
      update: {
        name: source.name,
        publisherName: source.publisherName,
        sourceType: source.sourceType,
        baseUrl: source.baseUrl,
        licenceName: source.licenceName,
        termsNotes: source.termsNotes,
        updateSchedule: source.updateSchedule,
        coverageNotes: source.coverageNotes,
      },
      create: source,
    });
  }
  const [sourceCount] = await Promise.all([
    prisma.dataSource.count({ where: { slug: { in: STATE_SOURCE_SEED_ROWS.map((source) => source.slug) } } }),
  ]);
  if (sourceCount !== STATE_SOURCE_SEED_ROWS.length) {
    throw new Error(`state source seed counts mismatch: expected ${STATE_SOURCE_SEED_ROWS.length} state sources, found ${sourceCount}`);
  }
  return { dataSources: sourceCount };
}
