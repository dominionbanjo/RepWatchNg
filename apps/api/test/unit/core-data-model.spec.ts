import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  getBudgetLineStageFigures,
  getContractStageFigures,
  sumDecimalStrings,
} from "../../src/modules/finance/money-stages.service";
import {
  effectiveOn,
  effectiveForYear,
  currentEffective,
  rangesOverlap,
} from "../../src/modules/people/tenure.service";
import {
  assertVerificationActor,
  buildCorrectionHistory,
  canonicalJson,
  contentHashForPayload,
  serializePublicProvenance,
  VERIFICATION_LABELS,
} from "../../src/modules/provenance/provenance";

/**
 * Stage 2 core data model proofs that need no database: labelled money
 * stages stay separate, provenance never loses its verification state,
 * corrections require a reason, tenures stay effective-dated, and the
 * vendored geography snapshot reconciles exactly. Database level proofs
 * (constraints, triggers, counts) run in the Docker verification script
 * described in the run report.
 */
describe("money stages stay separate and labelled", () => {
  it("returns proposed, approved, revised, released and spent as distinct labelled figures", () => {
    const figures = getBudgetLineStageFigures({
      proposedAmount: "100.00",
      approvedAmount: "200.00",
      revisedAmount: "250.00",
      currency: "NGN",
      fiscalYear: 2026,
      releases: [
        { amount: "30.00", periodStart: "2026-01-01", periodEnd: "2026-03-31" },
        { amount: "20.00", periodStart: "2026-04-01", periodEnd: "2026-06-30" },
      ],
      expenditures: [{ amount: "40.00", periodStart: "2026-01-01", periodEnd: "2026-12-31" }],
    });

    expect(figures.map((figure) => [figure.stage, figure.label, figure.amount])).toEqual([
      ["PROPOSED", "Proposed budget", "100.00"],
      ["APPROVED", "Approved budget", "200.00"],
      ["REVISED", "Revised budget", "250.00"],
      ["RELEASED", "Released", "50.00"],
      ["EXPENDITURE", "Actual expenditure", "40.00"],
    ]);
    expect(figures[0].reportingPeriod).toEqual({ type: "FISCAL_YEAR", fiscalYear: 2026 });
    expect(figures[3].reportingPeriod).toEqual({
      type: "PERIOD",
      start: "2026-01-01",
      end: "2026-06-30",
    });
  });

  it("keeps unknown stages null instead of reporting zero", () => {
    const figures = getBudgetLineStageFigures({
      proposedAmount: null,
      approvedAmount: "200.00",
      revisedAmount: null,
      fiscalYear: 2026,
      releases: [],
      expenditures: [],
    });
    expect(figures.find((figure) => figure.stage === "PROPOSED")?.amount).toBeNull();
    expect(figures.find((figure) => figure.stage === "REVISED")?.amount).toBeNull();
    expect(figures.find((figure) => figure.stage === "RELEASED")?.amount).toBeNull();
    expect(figures.find((figure) => figure.stage === "EXPENDITURE")?.amount).toBeNull();
  });

  it("keeps contract award separate from payments", () => {
    const figures = getContractStageFigures({
      awardValue: "500000000.00",
      awardDate: "2026-02-01",
      currency: "NGN",
      payments: [
        { amount: "100.00", date: "2026-03-01" },
        { amount: "50.00", date: "2026-05-01" },
      ],
    });
    expect(figures).toEqual([
      {
        stage: "AWARDED",
        label: "Awarded",
        amount: "500000000.00",
        currency: "NGN",
        reportingPeriod: { type: "DATE", date: "2026-02-01" },
      },
      {
        stage: "PAYMENT",
        label: "Paid",
        amount: "150.00",
        currency: "NGN",
        reportingPeriod: { type: "PERIOD", start: "2026-03-01", end: "2026-05-01" },
      },
    ]);
  });

  it("sums decimals exactly without float drift", () => {
    expect(sumDecimalStrings(["0.10", "0.20"])).toBe("0.30");
    expect(sumDecimalStrings(["500000000.00", "700000000.00"])).toBe("1200000000.00");
    expect(sumDecimalStrings([null, undefined])).toBeNull();
  });
});

describe("provenance serializer and corrections", () => {
  const source = {
    sourceUrl: "https://example.gov.ng/budget/2026.pdf",
    sourceDocumentName: "2026 approved budget.pdf",
    publisherName: "Budget Office of the Federation",
    publicationDate: "2026-01-15",
    reportingPeriodStart: "2026-01-01",
    reportingPeriodEnd: "2026-12-31",
    importedAt: "2026-02-01T09:00:00.000Z",
    extractionMethod: "pdf_extraction",
    originalSourceIdentifier: "NG-BUD-2026-001",
  };

  it("labels all three verification states with full source attribution", () => {
    for (const status of Object.keys(VERIFICATION_LABELS) as Array<
      keyof typeof VERIFICATION_LABELS
    >) {
      const provenance = serializePublicProvenance(
        {
          verificationStatus: status,
          verifiedById: status === "INDEPENDENTLY_VERIFIED" ? "user-1" : null,
          verifiedAt: status === "INDEPENDENTLY_VERIFIED" ? "2026-03-01T00:00:00.000Z" : null,
          updatedAt: "2026-03-15T00:00:00.000Z",
        },
        source,
      );
      expect(provenance.verificationStatus).toBe(status);
      expect(provenance.verificationLabel).toBe(VERIFICATION_LABELS[status]);
      expect(provenance.source?.sourceUrl).toBe(source.sourceUrl);
      expect(provenance.source?.publisherName).toBe(source.publisherName);
      expect(provenance.source?.reportingPeriod).toEqual({
        start: "2026-01-01",
        end: "2026-12-31",
      });
      expect(provenance.source?.originalSourceIdentifier).toBe("NG-BUD-2026-001");
    }
    expect(VERIFICATION_LABELS).toEqual({
      OFFICIALLY_PUBLISHED: "Officially published",
      INDEPENDENTLY_VERIFIED: "Independently verified",
      COMMUNITY_REPORTED: "Community reported",
    });
  });

  it("rejects a record with no verification status", () => {
    expect(() =>
      serializePublicProvenance({ verificationStatus: undefined as never }),
    ).toThrow(/verificationStatus is required/);
  });

  it("requires a verifier and time for independently verified records", () => {
    expect(() => assertVerificationActor("INDEPENDENTLY_VERIFIED", null, null)).toThrow(
      /requires verifiedById and verifiedAt/,
    );
    expect(() =>
      assertVerificationActor("INDEPENDENTLY_VERIFIED", "user-1", new Date("2026-03-01")),
    ).not.toThrow();
    expect(() => assertVerificationActor("OFFICIALLY_PUBLISHED", null, null)).not.toThrow();
  });

  it("records the 500m to 700m correction with previous value, new value and reason", () => {
    const history = buildCorrectionHistory({
      entityType: "contract",
      entityId: "contract-1",
      fieldName: "awardValue",
      previousValue: "500000000.00",
      newValue: "700000000.00",
      reason: "CORRECTION_NOTICE: published award corrigendum",
      actorType: "user",
      actorId: "moderator-1",
      actorLabel: "Verification Moderator",
    });
    expect(history).toMatchObject({
      eventType: "CORRECTED",
      fieldName: "awardValue",
      previousValue: "500000000.00",
      newValue: "700000000.00",
      reason: "CORRECTION_NOTICE: published award corrigendum",
      actorId: "moderator-1",
    });
  });

  it("rejects a correction without a reason", () => {
    expect(() =>
      buildCorrectionHistory({
        entityType: "contract",
        entityId: "contract-1",
        fieldName: "awardValue",
        previousValue: "500000000.00",
        newValue: "700000000.00",
        reason: "   ",
        actorType: "user",
      }),
    ).toThrow(/requires a non-empty reason/);
  });

  it("hashes payloads canonically independent of key order", () => {
    expect(canonicalJson({ b: 1, a: { d: 4, c: 3 } })).toBe('{"a":{"c":3,"d":4},"b":1}');
    expect(contentHashForPayload({ a: 1, b: 2 })).toBe(contentHashForPayload({ b: 2, a: 1 }));
  });
});

describe("effective-dated tenures and affiliations", () => {
  const tenures = [
    { officialId: "official-a", startDate: "2020-01-01", endDate: "2023-12-31" },
    { officialId: "official-b", startDate: "2024-01-01", endDate: null },
  ];

  it("returns the former holder for a past year and the current holder distinctly", () => {
    expect(effectiveForYear(tenures, 2022)?.officialId).toBe("official-a");
    expect(effectiveForYear(tenures, 2026)?.officialId).toBe("official-b");
    expect(currentEffective(tenures)?.officialId).toBe("official-b");
  });

  it("treats endDate as the inclusive last day in post", () => {
    expect(effectiveOn(tenures, "2023-12-31")?.officialId).toBe("official-a");
    expect(effectiveOn(tenures, "2024-01-01")?.officialId).toBe("official-b");
  });

  it("keeps both tenures coexisting and detects overlap", () => {
    expect(tenures).toHaveLength(2);
    expect(rangesOverlap(tenures[0], tenures[1])).toBe(false);
    expect(
      rangesOverlap(tenures[0], { startDate: "2023-06-01", endDate: "2025-01-01" }),
    ).toBe(true);
    expect(
      rangesOverlap(tenures[0], { startDate: "2028-01-01", endDate: "2029-01-01" }),
    ).toBe(false);
  });

  it("resolves party by year from effective-dated affiliations", () => {
    const affiliations = [
      { partyId: "party-x", startDate: "2019-01-01", endDate: "2022-12-31" },
      { partyId: "party-y", startDate: "2023-01-01", endDate: null },
    ];
    expect(effectiveForYear(affiliations, 2021)?.partyId).toBe("party-x");
    expect(effectiveForYear(affiliations, 2025)?.partyId).toBe("party-y");
  });
});

describe("vendored geography snapshot", () => {
  interface SnapshotState {
    sourceCode: string;
    name: string;
    slug: string;
    isFederalCapital: boolean;
  }
  interface SnapshotLga {
    sourceCode: string;
    name: string;
    slug: string;
    stateSourceCode: string;
  }
  interface SnapshotWard {
    sourceCode: string;
    name: string;
    slug: string;
    lgaSourceCode: string;
  }

  const snapshot = JSON.parse(
    readFileSync(join(__dirname, "../../prisma/data/nigeria-geography.json"), "utf8"),
  ) as {
    counts: { states: number; lgas: number; wards: number };
    states: SnapshotState[];
    lgas: SnapshotLga[];
    wards: SnapshotWard[];
  };

  it("reconciles to 37 states, 774 LGAs and 8,799 wards", () => {
    expect(snapshot.counts).toEqual({ states: 37, lgas: 774, wards: 8799 });
    expect(snapshot.states).toHaveLength(37);
    expect(snapshot.lgas).toHaveLength(774);
    expect(snapshot.wards).toHaveLength(8799);
  });

  it("flags exactly one FCT row with slug fct", () => {
    const fct = snapshot.states.filter((state) => state.isFederalCapital);
    expect(fct).toHaveLength(1);
    expect(fct[0]).toMatchObject({ name: "Federal Capital Territory", slug: "fct", sourceCode: "NG015" });
  });

  it("links every LGA to a state and every ward to an LGA with no orphans", () => {
    const stateCodes = new Set(snapshot.states.map((state) => state.sourceCode));
    const lgaCodes = new Set(snapshot.lgas.map((lga) => lga.sourceCode));
    expect(snapshot.lgas.every((lga) => stateCodes.has(lga.stateSourceCode))).toBe(true);
    expect(snapshot.wards.every((ward) => lgaCodes.has(ward.lgaSourceCode))).toBe(true);
  });

  it("has unique source codes and duplicate-free scoped slugs", () => {
    const unique = (values: string[]) => new Set(values).size === values.length;
    expect(unique(snapshot.states.map((state) => state.sourceCode))).toBe(true);
    expect(unique(snapshot.states.map((state) => state.slug))).toBe(true);
    expect(unique(snapshot.lgas.map((lga) => lga.sourceCode))).toBe(true);
    expect(unique(snapshot.lgas.map((lga) => `${lga.stateSourceCode}|${lga.slug}`))).toBe(true);
    expect(unique(snapshot.wards.map((ward) => ward.sourceCode))).toBe(true);
    expect(unique(snapshot.wards.map((ward) => `${ward.lgaSourceCode}|${ward.slug}`))).toBe(true);
  });
});
