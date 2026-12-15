import type { ExtractionMethod } from "./ingestion";

/**
 * State expansion source configuration (Stage 12, blueprint Section 2.2
 * state budgets, state contracts and LGA budgets rows, and Section 14
 * Phases 2 and 5). State sources are not one unified API. Each state
 * dataset is its own entry here with its own licence note, update schedule
 * and extraction method, and the configured connector factory in the API
 * builds the connector from the entry. Onboarding a new state means adding
 * config entries and seeding its DataSource rows, not changing core
 * connector, pipeline or publisher code.
 *
 * Licence gate (blueprint 07-connectors.md line 5): no licence fact is
 * asserted here for any live portal. Entries whose licence check has not
 * been recorded say so, and live scheduled fetching stays off
 * (liveFetchEnabled false) until the check is recorded in the DataSource
 * row. Operator supplied downloads run through the same review gated
 * pipeline in the meantime. No base URL is guessed where it has not been
 * verified from the publisher.
 */

export const STATE_DATASET_KINDS = [
  "state-budget",
  "state-contracts",
  "lga-budget",
  "ward-projects",
] as const;
export type StateDatasetKind = (typeof STATE_DATASET_KINDS)[number];

export interface StateSourceConfig {
  /** DataSource slug seeded for this dataset, for example enugu-state-contracts. */
  slug: string;
  dataset: StateDatasetKind;
  connectorKey: "state-budget" | "state-contracts" | "lga-budget" | "ward-projects";
  stateSlug: string;
  stateName: string;
  /** Seeded geography source code for the state, for example NG015. Null until confirmed against the geography seed. */
  stateCode: string | null;
  sourceName: string;
  publisherName: string;
  baseUrl: string | null;
  extractionMethod: ExtractionMethod;
  /** What was checked about the licence, in plain words. Never a guessed licence name. */
  licenceNote: string;
  licenceName: string | null;
  updateSchedule: string | null;
  coverageNote: string;
  /** Stays false until the licence and redistribution check is recorded. */
  liveFetchEnabled: boolean;
}

const LICENCE_PENDING =
  "Licence and redistribution terms not yet verified for this state portal. Operator supplied downloads only until the check is recorded; no live scheduled fetching.";

export const STATE_SOURCE_CONFIGS: StateSourceConfig[] = [
  {
    slug: "enugu-state-contracts",
    dataset: "state-contracts",
    connectorKey: "state-contracts",
    stateSlug: "enugu",
    stateName: "Enugu",
    stateCode: "NG014",
    sourceName: "Enugu e-Procurement portal",
    publisherName: "Enugu State Government",
    baseUrl: null,
    extractionMethod: "API",
    licenceNote:
      "Named in the source document as the state level OCDS procurement example. " +
      LICENCE_PENDING,
    licenceName: null,
    updateSchedule: null,
    coverageNote:
      "State contract records in OCDS form where published (JSON, CSV or Excel downloads). Each download is snapshot first, parsed second, and published only after moderator review.",
    liveFetchEnabled: false,
  },
  {
    slug: "enugu-state-budget",
    dataset: "state-budget",
    connectorKey: "state-budget",
    stateSlug: "enugu",
    stateName: "Enugu",
    stateCode: "NG014",
    sourceName: "Enugu State budget publications",
    publisherName: "Enugu State Government",
    baseUrl: null,
    extractionMethod: "EXCEL_IMPORT",
    licenceNote: LICENCE_PENDING,
    licenceName: null,
    updateSchedule: null,
    coverageNote:
      "State budget lines from the individual state portal (PDF, Excel or CSV as published). Formats vary by state; the field aliases in the connector factory absorb the usual header spellings without per state code.",
    liveFetchEnabled: false,
  },
  {
    slug: "enugu-lga-budgets",
    dataset: "lga-budget",
    connectorKey: "lga-budget",
    stateSlug: "enugu",
    stateName: "Enugu",
    stateCode: "NG014",
    sourceName: "Enugu LGA council financial documents",
    publisherName: "Enugu State local government councils",
    baseUrl: null,
    extractionMethod: "EXCEL_IMPORT",
    licenceNote: LICENCE_PENDING,
    licenceName: null,
    updateSchedule: null,
    coverageNote:
      "LGA budget lines from council financial documents. A row must name its LGA (code, slug or name inside the configured state). Rows without an LGA fail validation and stay visible for review.",
    liveFetchEnabled: false,
  },
  {
    slug: "enugu-ward-projects",
    dataset: "ward-projects",
    connectorKey: "ward-projects",
    stateSlug: "enugu",
    stateName: "Enugu",
    stateCode: "NG014",
    sourceName: "Enugu ward level project publications",
    publisherName: "Enugu State Government",
    baseUrl: null,
    extractionMethod: "CSV_IMPORT",
    licenceNote: LICENCE_PENDING,
    licenceName: null,
    updateSchedule: null,
    coverageNote:
      "Project records with ward level coverage where published. A row should name its ward inside its LGA; ward names that do not match the seeded geography fail at publication and stay in the review queue instead of a fuzzy write.",
    liveFetchEnabled: false,
  },
];

/**
 * Add a state by adding entries here, then seeding. The factory picks the
 * entry up by DataSource slug, so a data source created for a new state
 * needs no core code change. A test pins this: an unseen slug with row
 * geography still normalises, and a configured slug supplies the default
 * state when rows omit it.
 */
export function stateSourceConfigBySlug(slug: string | null | undefined): StateSourceConfig | null {
  if (!slug) return null;
  return STATE_SOURCE_CONFIGS.find((config) => config.slug === slug) ?? null;
}

export function stateSourceConfigsForState(stateSlug: string): StateSourceConfig[] {
  return STATE_SOURCE_CONFIGS.filter((config) => config.stateSlug === stateSlug);
}

export function configuredStateSlugs(): string[] {
  return [...new Set(STATE_SOURCE_CONFIGS.map((config) => config.stateSlug))].sort();
}
