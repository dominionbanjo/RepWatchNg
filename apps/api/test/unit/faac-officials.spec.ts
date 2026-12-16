import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NormalisedProvenance } from "@repwatch/shared";
import {
  InecNassOfficialsConnector,
  InstitutionsConnector,
  LgaPortalConnector,
  NbsFaacConnector,
  OagfFaacConnector,
} from "../../src/modules/ingestion/faac-officials-connectors";
import {
  ALLOCATION_NOT_PROJECT_BUDGET_LABEL,
  assessLgaCoverage,
  classifyOfficeKind,
  faacGapNotice,
  isPubliclyVisible,
  monthPeriodOf,
  type GeographyLgaRow,
} from "../../src/modules/ingestion/geography-coverage";
import { fingerprintForRecord, runPipeline } from "../../src/modules/ingestion/pipeline";
import { connectorByKey } from "../../src/modules/ingestion/registry";

function provenance(overrides: Partial<NormalisedProvenance> = {}): NormalisedProvenance {
  return {
    sourceUrl: "https://example.test/source",
    sourceDocumentName: "fixture",
    storageKey: "imports/abc/fixture",
    publisherName: "Fixture publisher",
    publicationDate: "2026-02-15T00:00:00.000Z",
    reportingPeriodStart: "2026-01-01T00:00:00.000Z",
    reportingPeriodEnd: "2026-01-31T00:00:00.000Z",
    extractionMethod: "CSV_IMPORT",
    originalSourceIdentifier: null,
    ...overrides,
  };
}

const faacCsv = [
  "tier,stateName,stateCode,lgaName,lgaCode,period,amount,currency",
  "LOCAL,Abia,NG001,Aba North,NG001001,January 2026,15200000,NGN",
  "STATE,Abia,NG001,,,2026-01,980000000,NGN",
  "FEDERAL,,,,,2026-01,540000000000,NGN",
  "LOCAL,Abia,NG001,Aba North,NG001001,January 2026,15200000,NGN",
  "LOCAL,Abia,NG001,,,2026-01,1000,NGN",
  "LOCAL,Abia,NG001,Aba South,NG001002,2026-01,,NGN",
  "STATE,Abia,NG001,,,2026-01,-500,NGN",
].join("\n");

function geographyRows(): GeographyLgaRow[] {
  const snapshot = JSON.parse(
    readFileSync(join(__dirname, "../../prisma/data/nigeria-geography.json"), "utf8"),
  ) as {
    states: Array<{ sourceCode: string; slug: string; name: string }>;
    lgas: Array<{ sourceCode: string; slug: string; name: string; stateSourceCode: string }>;
  };
  const stateByCode = new Map(snapshot.states.map((state) => [state.sourceCode, state]));
  return snapshot.lgas.map((lga) => {
    const state = stateByCode.get(lga.stateSourceCode);
    if (!state) throw new Error(`missing state ${lga.stateSourceCode}`);
    return {
      stateCode: state.sourceCode,
      stateSlug: state.slug,
      stateName: state.name,
      lgaCode: lga.sourceCode,
      lgaSlug: lga.slug,
      lgaName: lga.name,
    };
  });
}

describe("Stage 5 connector catalogue", () => {
  it("registers the FAAC, LGA portal, officials and institutions connectors", () => {
    expect(connectorByKey("nbs-faac").connectorKey).toBe("nbs-faac");
    expect(connectorByKey("oagf-faac").connectorKey).toBe("oagf-faac");
    expect(connectorByKey("lga-portal").connectorKey).toBe("lga-portal");
    expect(connectorByKey("inec-nass-officials").connectorKey).toBe("inec-nass-officials");
    expect(connectorByKey("institutions").connectorKey).toBe("institutions");
  });
});

describe("FAAC allocation mapping", () => {
  it("maps CSV rows to tiered allocations with period, amount and natural keys", async () => {
    const connector = new NbsFaacConnector();
    const raw = await connector.fetch({ sourceUrl: null, content: Buffer.from(faacCsv, "utf8"), payload: null });
    const result = await runPipeline({ connector, rawRecords: raw, provenanceBase: provenance() });

    expect(result.rows).toHaveLength(7);
    expect(result.rows.map((row) => row.status)).toEqual([
      "PENDING_REVIEW",
      "PENDING_REVIEW",
      "PENDING_REVIEW",
      "DUPLICATE_IN_BATCH",
      "FAILED",
      "FAILED",
      "FAILED",
    ]);

    const local = result.rows[0].normalised?.record;
    if (!local || local.entityType !== "ALLOCATION") throw new Error("expected allocation");
    expect(local.tier).toBe("LOCAL");
    expect(local.stateCode).toBe("NG001");
    expect(local.lgaCode).toBe("NG001001");
    expect(local.amount).toBe("15200000");
    expect(local.currency).toBe("NGN");
    expect(local.periodStart).toBe("2026-01-01T00:00:00.000Z");
    expect(local.periodEnd).toBe("2026-01-31T00:00:00.000Z");
    expect(local.naturalKey).toBe("LOCAL:abia:aba-north:none:2026-01");

    const state = result.rows[1].normalised?.record;
    if (!state || state.entityType !== "ALLOCATION") throw new Error("expected state allocation");
    expect(state.tier).toBe("STATE");
    expect(state.naturalKey).toContain("STATE:abia:abia:");

    const federal = result.rows[2].normalised?.record;
    if (!federal || federal.entityType !== "ALLOCATION") throw new Error("expected federal allocation");
    expect(federal.tier).toBe("FEDERAL");
    expect(federal.naturalKey).toContain("FEDERAL:federal:federal:");

    expect(result.rows[4].errors.join(" ")).toMatch(/no LGA identifier/);
    expect(result.rows[5].errors.join(" ")).toMatch(/missing allocation amount/);
    expect(result.rows[6].errors.join(" ")).toMatch(/negative/);
    expect(ALLOCATION_NOT_PROJECT_BUDGET_LABEL).toMatch(/not a project budget/);
  });

  it("skips an identical re-import and flags a changed amount as a conflict", async () => {
    const connector = new OagfFaacConnector();
    const changedCsv = [
      "tier,stateName,stateCode,lgaName,lgaCode,period,amount,currency",
      "LOCAL,Abia,NG001,Aba North,NG001001,January 2026,999,NGN",
    ].join("\n");
    const first = await connector.fetch({ sourceUrl: null, content: Buffer.from(faacCsv.split("\n").slice(0, 2).join("\n"), "utf8"), payload: null });
    const [firstNormalised] = await connector.normalize(first[0], { rowNumber: 1, provenanceBase: provenance() });
    const changed = await connector.fetch({ sourceUrl: null, content: Buffer.from(changedCsv, "utf8"), payload: null });
    const result = await runPipeline({
      connector,
      rawRecords: [first[0], changed[0]],
      provenanceBase: provenance(),
      existingPublished: [
        { entityType: "ALLOCATION", naturalKey: firstNormalised.record.naturalKey, entityId: "allocation-1", fingerprint: fingerprintForRecord(firstNormalised) },
      ],
    });
    expect(result.rows[0].status).toBe("SKIPPED_DUPLICATE");
    expect(result.rows[1].status).toBe("CONFLICT");
    expect(result.rows[1].duplicateOf).toBe("allocation-1");
  });

  it("parses the monthly period shapes publishers use", () => {
    expect(monthPeriodOf("2026-01")?.monthKey).toBe("2026-01");
    expect(monthPeriodOf("January 2026")?.end).toBe("2026-01-31T00:00:00.000Z");
    expect(monthPeriodOf("2026/02")?.start).toBe("2026-02-01T00:00:00.000Z");
    expect(monthPeriodOf("not a period")).toBeNull();
  });
});

describe("774 LGA coverage", () => {
  it("covers every seeded LGA in the gap set when nothing is published", () => {
    const assessment = assessLgaCoverage(geographyRows(), []);
    expect(assessment.totalLgas).toBe(774);
    expect(assessment.coveredCount).toBe(0);
    expect(assessment.gapCount).toBe(774);
    expect(assessment.mismatches).toEqual([]);
    expect(assessment.gapLgaKeys).toContain("abia/aba-north");
  });

  it("marks LGAs with published allocations covered and flags mismatches", () => {
    const rows = geographyRows();
    const assessment = assessLgaCoverage(rows, [
      {
        naturalKey: "LOCAL:abia:aba-north:none:2026-01",
        tier: "LOCAL",
        stateCode: "NG001",
        stateSlug: "abia",
        stateName: "Abia",
        lgaCode: "NG001001",
        lgaSlug: "aba-north",
        lgaName: "Aba North",
        periodStart: "2026-01-01T00:00:00.000Z",
      },
      {
        naturalKey: "LOCAL:lagos:aba-north:none:2026-01",
        tier: "LOCAL",
        stateCode: "NG999",
        stateSlug: "lagos",
        stateName: "Lagos",
        lgaCode: "NG001001",
        lgaSlug: "aba-north",
        lgaName: "Aba North",
        periodStart: "2026-01-01T00:00:00.000Z",
      },
      {
        naturalKey: "LOCAL:abia:nowhere:none:2026-01",
        tier: "LOCAL",
        stateCode: "NG001",
        stateSlug: "abia",
        stateName: "Abia",
        lgaCode: "NG001999",
        lgaSlug: "nowhere",
        lgaName: "Nowhere",
        periodStart: "2026-01-01T00:00:00.000Z",
      },
    ]);
    expect(assessment.coveredLgaKeys).toEqual(["abia/aba-north"]);
    expect(assessment.gapCount).toBe(773);
    expect(assessment.mismatches).toHaveLength(2);
    expect(assessment.mismatches[0].reason).toMatch(/belongs to state NG001/);
    expect(assessment.mismatches[1].reason).toMatch(/unknown LGA source code/);
  });

  it("writes an explicit gap notice naming the LGA", () => {
    const notice = faacGapNotice("Aba North");
    expect(notice).toContain("Aba North");
    expect(notice).toContain("No FAAC allocation history has been published");
    expect(notice).toContain("Nothing is shown as zero");
  });
});

describe("LGA portal connector", () => {
  it("maps profile rows, allocation rows and officials, keeping officials community reported", async () => {
    const connector = new LgaPortalConnector();
    const profile = await connector.normalize(
      { stateName: "Abia", stateCode: "NG001", lgaName: "Aba North", lgaCode: "NG001001", councilName: "Aba North Local Government Council", latitude: 5.108, longitude: 7.342, lastVerifiedAt: "2026-02-01" },
      { rowNumber: 1, provenanceBase: provenance() },
    );
    expect(profile[0].record.entityType).toBe("LGA_PROFILE");
    if (profile[0].record.entityType !== "LGA_PROFILE") throw new Error("expected profile");
    expect(profile[0].record.naturalKey).toBe("abia/aba-north");
    expect(profile[0].record.councilName).toBe("Aba North Local Government Council");
    expect(await connector.validate(profile[0])).toMatchObject({ valid: true });

    const official = await connector.normalize(
      { officialName: "Local Chair Person", officeTitle: "Executive Chairman", lgaName: "Aba North", stateName: "Abia", startDate: "2024-06-01", lastVerifiedAt: "2026-02-01", sourceReference: "https://example.test/portal/chair" },
      { rowNumber: 2, provenanceBase: provenance() },
    );
    expect(official[0].record.entityType).toBe("OFFICIAL");
    if (official[0].record.entityType !== "OFFICIAL") throw new Error("expected official");
    expect(official[0].record.verificationStatus).toBe("COMMUNITY_REPORTED");
    expect(official[0].record.officeKind).toBe("LGA_OFFICIAL");
    expect(official[0].record.tenureEnd).toBeNull();
    const validation = await connector.validate(official[0]);
    expect(validation.valid).toBe(true);
    expect(validation.warnings.join(" ")).toMatch(/community reported/i);
  });
});

describe("institutions and elected officials", () => {
  it("maps a senator with party, constituency and an open tenure from INEC/NASS shaped rows", async () => {
    const connector = new InecNassOfficialsConnector();
    const raw = await connector.fetch({
      sourceUrl: null,
      content: null,
      payload: [{
        fullName: "Adaeze Example",
        officeTitle: "Senator",
        sourceSystem: "NASS",
        sourceOfficialId: "NASS-SEN-001",
        stateName: "Abia",
        stateCode: "NG001",
        constituencyName: "Abia South Senatorial District",
        institutionName: "National Assembly",
        partyName: "Example People's Party",
        partyAbbreviation: "EPP",
        startDate: "2023-06-13",
        lastVerifiedAt: "2026-01-20",
        sourceReference: "https://example.test/nass/sen-001",
      }],
    });
    const result = await runPipeline({ connector, rawRecords: raw, provenanceBase: provenance({ sourceUrl: null }) });
    expect(result.rows[0].status).toBe("PENDING_REVIEW");
    const record = result.rows[0].normalised?.record;
    if (!record || record.entityType !== "OFFICIAL") throw new Error("expected official");
    expect(record.fullName).toBe("Adaeze Example");
    expect(record.officeKind).toBe("SENATOR");
    expect(record.officeLevel).toBe("LEGISLATURE");
    expect(record.constituencyKind).toBe("SENATORIAL_DISTRICT");
    expect(record.partyAbbreviation).toBe("EPP");
    expect(record.tenureStart).toBe("2023-06-13T00:00:00.000Z");
    expect(record.tenureEnd).toBeNull();
    expect(record.lastVerifiedAt).toBe("2026-01-20T00:00:00.000Z");
    expect(record.sourceReference).toBe("https://example.test/nass/sen-001");
    expect(record.naturalKey).toBe("official:nass:nass-sen-001");
  });

  it("fails an official row with no source reference or last verified date", async () => {
    const connector = new InecNassOfficialsConnector();
    const [normalised] = await connector.normalize(
      { fullName: "Unverified Person", officeTitle: "Governor", institutionName: "Abia State Government", startDate: "2023-05-29" },
      { rowNumber: 1, provenanceBase: provenance({ sourceUrl: null, publicationDate: null, originalSourceIdentifier: null }) },
    );
    const validation = await connector.validate(normalised);
    expect(validation.valid).toBe(false);
    expect(validation.errors.join(" ")).toMatch(/source reference/);
    expect(validation.errors.join(" ")).toMatch(/last verified date/);
  });

  it("maps institutions with tier, type and parent ministry, and fails unsourced rows", async () => {
    const connector = new InstitutionsConnector();
    const csv = [
      "name,code,tier,type,stateName,lastVerifiedAt,sourceReference",
      "Abia State Ministry of Health,AB-MOH,STATE,Ministry,Abia,2026-01-15,https://example.test/abia/moh",
      "Abia State Hospitals Management Board,AB-HMB,STATE,Agency,Abia,2026-01-15,https://example.test/abia/hmb",
    ].join("\n");
    const raw = await connector.fetch({ sourceUrl: null, content: Buffer.from(csv, "utf8"), payload: null });
    const department = await connector.normalize(
      { name: "Abia State Hospitals Department", code: "AB-HD", tier: "STATE", type: "Department", stateName: "Abia", parentMinistry: "Abia State Ministry of Health", parentCode: "AB-MOH", lastVerifiedAt: "2026-01-15", sourceReference: "https://example.test/abia/dept" },
      { rowNumber: 3, provenanceBase: provenance() },
    );
    expect(department[0].record.entityType).toBe("INSTITUTION");
    if (department[0].record.entityType !== "INSTITUTION") throw new Error("expected institution");
    expect(department[0].record.typeCode).toBe("DEPARTMENT");
    expect(department[0].record.parentName).toBe("Abia State Ministry of Health");
    expect(department[0].record.tier).toBe("STATE");
    expect(await connector.validate(department[0])).toMatchObject({ valid: true });
    expect(raw).toHaveLength(2);

    const [unsourced] = await connector.normalize(
      { name: "Mystery Agency", tier: "FEDERAL" },
      { rowNumber: 9, provenanceBase: provenance({ sourceUrl: null, publicationDate: null, originalSourceIdentifier: null }) },
    );
    const validation = await connector.validate(unsourced);
    expect(validation.valid).toBe(false);
    expect(validation.errors.join(" ")).toMatch(/source reference/);
  });

  it("classifies office kinds across federal, state and local offices", () => {
    expect(classifyOfficeKind("Senator")).toBe("SENATOR");
    expect(classifyOfficeKind("Member, House of Representatives")).toBe("HOUSE_MEMBER");
    expect(classifyOfficeKind("Governor of Abia State")).toBe("GOVERNOR");
    expect(classifyOfficeKind("Deputy Governor")).toBe("DEPUTY_GOVERNOR");
    expect(classifyOfficeKind("Member, Abia State House of Assembly")).toBe("STATE_ASSEMBLY_MEMBER");
    expect(classifyOfficeKind("Executive Chairman")).toBe("LGA_OFFICIAL");
  });

  it("keeps unverified entries out of the public directory", () => {
    expect(isPubliclyVisible({ verificationStatus: "OFFICIALLY_PUBLISHED", hasSourceRecord: true, verifiedAt: "2026-01-01" })).toBe(true);
    expect(isPubliclyVisible({ verificationStatus: "INDEPENDENTLY_VERIFIED", hasSourceRecord: true, verifiedAt: new Date() })).toBe(true);
    expect(isPubliclyVisible({ verificationStatus: "COMMUNITY_REPORTED", hasSourceRecord: true, verifiedAt: "2026-01-01" })).toBe(false);
    expect(isPubliclyVisible({ verificationStatus: "OFFICIALLY_PUBLISHED", hasSourceRecord: false, verifiedAt: "2026-01-01" })).toBe(false);
    expect(isPubliclyVisible({ verificationStatus: "OFFICIALLY_PUBLISHED", hasSourceRecord: true, verifiedAt: null })).toBe(false);
  });
});
