import {
  STATE_SOURCE_CONFIGS,
  stateSourceConfigBySlug,
  stateSourceConfigsForState,
} from "@repwatch/shared";
import type { NormalisedProvenance } from "@repwatch/shared";
import { runPipeline } from "../../src/modules/ingestion/pipeline";
import { connectorByKey, listConnectors } from "../../src/modules/ingestion/registry";
import { createStateConnector, mapProjectStatus } from "../../src/modules/ingestion/state-connectors";

function provenance(overrides: Partial<NormalisedProvenance> = {}): NormalisedProvenance {
  return {
    sourceUrl: "https://example.test/source",
    sourceDocumentName: "fixture",
    storageKey: "imports/abc/fixture",
    publisherName: "Fixture publisher",
    publicationDate: "2026-02-15T00:00:00.000Z",
    reportingPeriodStart: "2026-01-01T00:00:00.000Z",
    reportingPeriodEnd: "2026-12-31T00:00:00.000Z",
    extractionMethod: "API",
    originalSourceIdentifier: null,
    ...overrides,
  };
}

describe("state source configuration", () => {
  it("registers the four state dataset connectors without per state code", () => {
    expect(connectorByKey("state-budget").connectorKey).toBe("state-budget");
    expect(connectorByKey("state-contracts").connectorKey).toBe("state-contracts");
    expect(connectorByKey("lga-budget").connectorKey).toBe("lga-budget");
    expect(connectorByKey("ward-projects").connectorKey).toBe("ward-projects");
    const keys = listConnectors().map((c) => c.connectorKey);
    expect(keys).toEqual(expect.arrayContaining(["state-budget", "state-contracts", "lga-budget", "ward-projects"]));
  });

  it("configures Enugu as the named OCDS example with an honest licence note", () => {
    const config = stateSourceConfigBySlug("enugu-state-contracts");
    if (!config) throw new Error("expected Enugu contracts config");
    expect(config.dataset).toBe("state-contracts");
    expect(config.stateSlug).toBe("enugu");
    expect(config.stateCode).toBe("NG014");
    expect(config.sourceName).toMatch(/Enugu e-Procurement/);
    expect(config.licenceNote).toMatch(/not yet verified/i);
    expect(config.liveFetchEnabled).toBe(false);
    expect(stateSourceConfigsForState("enugu")).toHaveLength(4);
    expect(STATE_SOURCE_CONFIGS.every((c) => c.slug.length > 0 && c.publisherName.length > 0)).toBe(true);
  });

  it("onboards a new state from config alone through the factory", async () => {
    const connector = createStateConnector({
      slug: "testland-state-budget",
      dataset: "state-budget",
      connectorKey: "state-budget",
      stateSlug: "testland",
      stateName: "Testland",
      stateCode: "NG999",
      sourceName: "Testland budget office",
      publisherName: "Testland Government",
      baseUrl: null,
      extractionMethod: "CSV_IMPORT",
      licenceNote: "Licence check recorded in this fixture.",
      licenceName: null,
      updateSchedule: "Monthly in this fixture.",
      coverageNote: "Fixture coverage.",
      liveFetchEnabled: false,
    });
    const [normalised] = await connector.normalize(
      {
        mda: "Testland Ministry of Health",
        fiscalYear: 2026,
        budgetCode: "TL-001",
        description: "Clinics",
        approvedAmount: 1000,
      },
      { rowNumber: 1, provenanceBase: provenance(), dataSourceSlug: "testland-state-budget" },
    );
    if (normalised.record.entityType !== "BUDGET_LINE") throw new Error("expected budget line");
    expect(normalised.record.tier).toBe("STATE");
    expect(normalised.record.stateSlug).toBe("testland");
    expect(normalised.record.stateCode).toBe("NG999");
    expect(normalised.record.naturalKey).toContain("testland:");
    const validation = await connector.validate(normalised);
    expect(validation.valid).toBe(true);
  });
});

describe("state contract mapping", () => {
  const ocdsRelease = {
    ocid: "ocds-enugu-001",
    id: "release-1",
    date: "2026-02-01T00:00:00.000Z",
    buyer: { id: "enugu-works", name: "Enugu Ministry of Works" },
    tender: {
      title: "Road rehabilitation in Enugu State",
      procurementMethod: "open",
      value: { amount: 600000000, currency: "NGN" },
      items: [{ category: "works" }],
    },
    awards: [
      {
        title: "Award 1",
        date: "2026-03-05T00:00:00.000Z",
        value: { amount: 500000000, currency: "NGN" },
        suppliers: [{ id: "sup-1", name: "Example Construction Ltd" }],
      },
    ],
    contracts: [{ status: "active", dateSigned: "2026-03-10T00:00:00.000Z" }],
  };

  it("stamps configured state geography onto OCDS contracts", async () => {
    const connector = connectorByKey("state-contracts");
    const result = await runPipeline({
      connector,
      rawRecords: [ocdsRelease],
      provenanceBase: provenance(),
      dataSourceSlug: "enugu-state-contracts",
    });
    expect(result.rows.map((r) => r.status)).toEqual(["PENDING_REVIEW"]);
    const record = result.rows[0].normalised?.record;
    if (!record || record.entityType !== "CONTRACT") throw new Error("expected contract");
    expect(record.ocid).toBe("ocds-enugu-001");
    expect(record.tier).toBe("STATE");
    expect(record.stateSlug).toBe("enugu");
    expect(record.stateCode).toBe("NG014");
    expect(record.stateName).toBe("Enugu");
  });

  it("fails validation when neither config nor row names a state", async () => {
    const connector = connectorByKey("state-contracts");
    const result = await runPipeline({
      connector,
      rawRecords: [ocdsRelease],
      provenanceBase: provenance(),
      dataSourceSlug: null,
    });
    expect(result.rows.map((r) => r.status)).toEqual(["FAILED"]);
    expect(result.rows[0].errors.join(" ")).toMatch(/no state source config/);
  });

  it("accepts row geography when no config is bound", async () => {
    const connector = connectorByKey("state-contracts");
    const [normalised] = await connector.normalize(
      { ...ocdsRelease, stateName: "Anambra" },
      { rowNumber: 1, provenanceBase: provenance(), dataSourceSlug: null },
    );
    if (normalised.record.entityType !== "CONTRACT") throw new Error("expected contract");
    expect(normalised.record.stateSlug).toBe("anambra");
    expect(normalised.record.tier).toBe("STATE");
    expect((await connector.validate(normalised)).valid).toBe(true);
  });
});

describe("state and LGA budget mapping", () => {
  it("stamps STATE tier and state segment on state budget natural keys", async () => {
    const connector = connectorByKey("state-budget");
    const result = await runPipeline({
      connector,
      rawRecords: [
        {
          mda: "Enugu Ministry of Health",
          fiscalYear: 2026,
          budgetCode: "EN-H-001",
          description: "Primary health centres",
          approvedAmount: 120000000,
          revisedAmount: 125000000,
        },
      ],
      provenanceBase: provenance({ extractionMethod: "CSV_IMPORT" }),
      dataSourceSlug: "enugu-state-budget",
    });
    expect(result.rows.map((r) => r.status)).toEqual(["PENDING_REVIEW"]);
    const record = result.rows[0].normalised?.record;
    if (!record || record.entityType !== "BUDGET_LINE") throw new Error("expected budget line");
    expect(record.tier).toBe("STATE");
    expect(record.stateSlug).toBe("enugu");
    expect(record.naturalKey).toBe("enugu:enugu-ministry-of-health:2026:EN-H-001");
  });

  it("requires an LGA on LGA budget rows and stamps LOCAL tier", async () => {
    const connector = connectorByKey("lga-budget");
    const withLga = await runPipeline({
      connector,
      rawRecords: [
        {
          mda: "Enugu North Council",
          fiscalYear: 2026,
          budgetCode: "LG-001",
          description: "Council administration",
          approvedAmount: 5000,
          lgaName: "Enugu North",
        },
      ],
      provenanceBase: provenance(),
      dataSourceSlug: "enugu-lga-budgets",
    });
    expect(withLga.rows.map((r) => r.status)).toEqual(["PENDING_REVIEW"]);
    const record = withLga.rows[0].normalised?.record;
    if (!record || record.entityType !== "BUDGET_LINE") throw new Error("expected budget line");
    expect(record.tier).toBe("LOCAL");
    expect(record.lgaSlug).toBe("enugu-north");

    const withoutLga = await runPipeline({
      connector,
      rawRecords: [
        {
          mda: "Some Council",
          fiscalYear: 2026,
          budgetCode: "LG-002",
          description: "No LGA named",
          approvedAmount: 5000,
        },
      ],
      provenanceBase: provenance(),
      dataSourceSlug: "enugu-lga-budgets",
    });
    expect(withoutLga.rows.map((r) => r.status)).toEqual(["FAILED"]);
    expect(withoutLga.rows[0].errors.join(" ")).toMatch(/no LGA/);
  });
});

describe("ward project mapping", () => {
  it("maps the nine locked statuses from published words", () => {
    expect(mapProjectStatus("Completed")).toBe("COMPLETED");
    expect(mapProjectStatus("Ongoing works")).toBe("ONGOING");
    expect(mapProjectStatus("Under procurement")).toBe("PROCUREMENT");
    expect(mapProjectStatus("Abandoned site")).toBe("ABANDONED");
    expect(mapProjectStatus("something else")).toBe("UNVERIFIED");
    expect(mapProjectStatus(null)).toBe("UNVERIFIED");
  });

  it("maps a ward project row with ward, LGA, funding and dates", async () => {
    const connector = connectorByKey("ward-projects");
    const result = await runPipeline({
      connector,
      rawRecords: [
        {
          title: "Borehole at Ward 3",
          status: "Ongoing",
          fundingInstitution: "Enugu Ministry of Water Resources",
          lgaName: "Enugu North",
          wardName: "Ward 3",
          budgetYear: 2026,
          expectedCompletionDate: "2026-12-01",
        },
        {
          title: "No funding named",
          status: "Proposed",
          lgaName: "Enugu North",
          wardName: "Ward 4",
        },
        {
          title: "LGA only project",
          status: "Budgeted",
          fundingInstitution: "Enugu Ministry of Health",
          lgaName: "Enugu South",
        },
      ],
      provenanceBase: provenance({ extractionMethod: "CSV_IMPORT" }),
      dataSourceSlug: "enugu-ward-projects",
    });
    expect(result.rows.map((r) => r.status)).toEqual(["PENDING_REVIEW", "FAILED", "PENDING_REVIEW"]);

    const first = result.rows[0].normalised?.record;
    if (!first || first.entityType !== "PROJECT") throw new Error("expected project");
    expect(first.title).toBe("Borehole at Ward 3");
    expect(first.status).toBe("ONGOING");
    expect(first.stateSlug).toBe("enugu");
    expect(first.lgaSlug).toBe("enugu-north");
    expect(first.wardSlug).toBe("ward-3");
    expect(first.fundingInstitutionName).toBe("Enugu Ministry of Water Resources");
    expect(first.budgetYear).toBe(2026);
    expect(first.naturalKey).toContain("enugu:");

    expect(result.rows[1].errors.join(" ")).toMatch(/funding institution/);
    expect(result.rows[2].warnings.join(" ")).toMatch(/ward level only|no ward named/i);
    expect(result.coverage.years["2026"]).toBe(1);
  });
});
