import { publishNormalisedRecord } from "../../src/modules/ingestion/publisher";
import type { NormalisedGovernmentRecord, NormalisedProvenance } from "@repwatch/shared";

function provenance(): NormalisedProvenance {
  return {
    sourceUrl: "https://example.test/source",
    sourceDocumentName: "fixture",
    storageKey: "imports/abc/fixture",
    publisherName: "Fixture publisher",
    publicationDate: "2026-02-15T00:00:00.000Z",
    reportingPeriodStart: "2026-01-01T00:00:00.000Z",
    reportingPeriodEnd: "2026-01-31T00:00:00.000Z",
    extractionMethod: "CSV_IMPORT",
    originalSourceIdentifier: "LOCAL:nowhere:nowhere:none:2026-01",
  };
}

/** Transaction stub where nothing resolves in the seeded geography. */
function emptyTx() {
  const missing = async () => null;
  return {
    state: { findUnique: missing, findFirst: missing },
    lga: { findUnique: missing, findFirst: missing },
    institution: { findUnique: missing, findFirst: missing, create: missing, update: missing },
    institutionType: { findUnique: missing, upsert: missing, create: missing },
    allocation: { findFirst: missing, create: missing, update: missing },
  } as never;
}

describe("publisher geography guard", () => {
  it("refuses to publish a LOCAL allocation that does not match the seeded geography", async () => {
    const normalised: NormalisedGovernmentRecord = {
      record: {
        entityType: "ALLOCATION",
        naturalKey: "LOCAL:nowhere:nowhere:none:2026-01",
        tier: "LOCAL",
        stateName: "Nowhere State",
        stateCode: "NG999",
        stateSlug: "nowhere",
        lgaName: "Nowhere",
        lgaCode: "NG999001",
        lgaSlug: "nowhere",
        institutionName: null,
        institutionCode: null,
        amount: "1000",
        currency: "NGN",
        periodStart: "2026-01-01T00:00:00.000Z",
        periodEnd: "2026-01-31T00:00:00.000Z",
      },
      provenance: provenance(),
      transformations: [],
    };
    await expect(
      publishNormalisedRecord({ tx: emptyTx(), normalised, sourceRecordId: null }),
    ).rejects.toThrow(/does not match the seeded geography/);
  });

  it("refuses an LGA profile with no seeded LGA row instead of creating geography ad hoc", async () => {
    const normalised: NormalisedGovernmentRecord = {
      record: {
        entityType: "LGA_PROFILE",
        naturalKey: "nowhere/nowhere",
        stateName: "Nowhere State",
        stateCode: "NG999",
        stateSlug: "nowhere",
        lgaName: "Nowhere",
        lgaCode: "NG999001",
        lgaSlug: "nowhere",
        latitude: null,
        longitude: null,
        headquarters: null,
        councilName: "Nowhere Council",
        councilCode: null,
        councilAcronym: null,
        lastVerifiedAt: "2026-01-01T00:00:00.000Z",
        verificationStatus: "COMMUNITY_REPORTED",
      },
      provenance: provenance(),
      transformations: [],
    };
    await expect(
      publishNormalisedRecord({ tx: emptyTx(), normalised, sourceRecordId: null }),
    ).rejects.toThrow(/does not match the seeded geography/);
  });
});
