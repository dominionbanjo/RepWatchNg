import {
  ANALYTICS_REPORT_KEYS,
  ANALYTICS_REPORTS,
  TRANSPARENCY_INDEX_WEIGHTS,
  transparencyChallengeSchema,
} from "@repwatch/shared";
import {
  buildBudgetTrends,
  buildCapitalExpenditureTrends,
  buildConstituencyTracking,
  buildContractAwardDistributions,
  buildContractorConcentration,
  buildDataAvailabilityScorecards,
  buildHistoricalAdministrationComparisons,
  buildInstitutionSpending,
  buildLgaComparisons,
  buildMonthlyFaacDistribution,
  buildProjectDeliveryPerformance,
  buildStateBudgetTrends,
  coverageFrom,
} from "../../src/modules/analytics/analytics-reports";
import { computeTransparencyIndex, type TransparencyEvidence } from "../../src/modules/analytics/transparency-index";

describe("analytics catalogue", () => {
  it("lists the twelve Section 11 reports exactly once", () => {
    expect(ANALYTICS_REPORTS).toHaveLength(12);
    expect(ANALYTICS_REPORTS.map((r) => r.key)).toEqual([...ANALYTICS_REPORT_KEYS]);
    expect(ANALYTICS_REPORT_KEYS).toEqual([
      "federal-budget-trends",
      "state-budget-trends",
      "monthly-faac-distribution",
      "lga-comparisons",
      "capital-expenditure-trends",
      "contract-award-distributions",
      "contractor-concentration",
      "project-delivery-performance",
      "institution-spending",
      "constituency-tracking",
      "historical-administration-comparisons",
      "data-availability-scorecards",
    ]);
    for (const report of ANALYTICS_REPORTS) {
      expect(report.title.length).toBeGreaterThan(0);
      expect(report.description.length).toBeGreaterThan(20);
      expect(report.sourceStages.length).toBeGreaterThan(0);
    }
  });
});

describe("coverage honesty", () => {
  it("shows a 500 record dataset at its true coverage without claiming completeness", () => {
    const coverage = coverageFrom({
      recordCount: 500,
      periodStart: "2024-01-01T00:00:00.000Z",
      periodEnd: "2026-12-31T00:00:00.000Z",
      institutions: ["Ministry A", "Ministry B", "Ministry A"],
      states: ["Enugu", "Abia", "Enugu"],
      sources: [
        {
          slug: "budget-office",
          name: "Budget Office of the Federation",
          publisherName: "Budget Office of the Federation",
          licenceNote: "Licence check pending in this fixture.",
          updateSchedule: null,
          lastCollectedAt: "2026-02-01T00:00:00.000Z",
          recordCount: 500,
        },
      ],
    });
    expect(coverage.recordCount).toBe(500);
    expect(coverage.isComplete).toBe(false);
    expect(coverage.completenessBasis).toBe("FETCHED_ONLY");
    expect(coverage.expectedCount).toBeNull();
    expect(coverage.institutionCount).toBe(2);
    expect(coverage.stateCount).toBe(2);
    expect(coverage.note).toContain("500 RepWatch records");
    expect(coverage.note).toContain("completeness cannot be claimed");
    expect(coverage.sources[0].licenceNote).toMatch(/pending/);
  });

  it("marks completeness only when a published expected total is met", () => {
    const coverage = coverageFrom({
      recordCount: 500,
      periodStart: null,
      periodEnd: null,
      institutions: [],
      states: [],
      sources: [],
      expectedCount: 500,
    });
    expect(coverage.isComplete).toBe(true);
    expect(coverage.completenessBasis).toBe("PUBLISHED_EXPECTED_COUNT");
  });
});

describe("budget trend reports", () => {
  const rows = [
    { fiscalYear: 2025, tier: "FEDERAL", stateName: null, stateSlug: null, institutionName: "Health", proposedAmount: "90", approvedAmount: "100", revisedAmount: null },
    { fiscalYear: 2025, tier: "FEDERAL", stateName: null, stateSlug: null, institutionName: "Works", proposedAmount: null, approvedAmount: "50", revisedAmount: "60" },
    { fiscalYear: 2026, tier: "FEDERAL", stateName: null, stateSlug: null, institutionName: "Health", proposedAmount: "80", approvedAmount: null, revisedAmount: null },
  ];

  it("sums each money stage separately and keeps unpublished stages null", () => {
    const series = buildBudgetTrends(rows);
    expect(series).toEqual([
      { fiscalYear: 2025, proposedAmount: "90", approvedAmount: "150", revisedAmount: "60", lineCount: 2 },
      { fiscalYear: 2026, proposedAmount: "80", approvedAmount: null, revisedAmount: null, lineCount: 1 },
    ]);
  });

  it("lists states with no published budget as explicit gaps", () => {
    const data = buildStateBudgetTrends(
      [
        { fiscalYear: 2026, tier: "STATE", stateName: "Enugu", stateSlug: "enugu", institutionName: "Enugu Health", proposedAmount: null, approvedAmount: "10", revisedAmount: null },
      ],
      [
        { name: "Enugu", slug: "enugu" },
        { name: "Abia", slug: "abia" },
      ],
    );
    expect(data.states[0].hasPublishedBudget).toBe(true);
    expect(data.states[0].gapNote).toBeNull();
    expect(data.states[1].hasPublishedBudget).toBe(false);
    expect(data.states[1].series).toEqual([]);
    expect(data.states[1].gapNote).toMatch(/No published state budget for Abia/);
  });
});

describe("FAAC and LGA reports", () => {
  const rows = [
    { tier: "STATE", stateName: "Enugu", lgaName: null, amount: "1000", periodStart: "2026-01-01T00:00:00.000Z", periodEnd: "2026-01-31T00:00:00.000Z" },
    { tier: "LOCAL", stateName: "Enugu", lgaName: "Enugu North", amount: "100", periodStart: "2026-01-01T00:00:00.000Z", periodEnd: "2026-01-31T00:00:00.000Z" },
    { tier: "LOCAL", stateName: "Enugu", lgaName: "Enugu North", amount: "150", periodStart: "2026-02-01T00:00:00.000Z", periodEnd: "2026-02-28T00:00:00.000Z" },
  ];

  it("groups monthly FAAC by month and tier with the transfer label", () => {
    const data = buildMonthlyFaacDistribution(rows);
    expect(data.label).toMatch(/not a project budget/);
    expect(data.months).toEqual(["2026-01", "2026-02"]);
    expect(data.points).toHaveLength(3);
    expect(data.points.find((p) => p.month === "2026-01" && p.tier === "STATE")?.amount).toBe("1000");
    expect(data.points.find((p) => p.month === "2026-02")?.amount).toBe("150");
  });

  it("shows uncovered LGAs as gaps with a denominator", () => {
    const data = buildLgaComparisons(rows, [
      { stateName: "Enugu", stateSlug: "enugu", lgaName: "Enugu North", lgaSlug: "enugu-north" },
      { stateName: "Enugu", stateSlug: "enugu", lgaName: "Enugu South", lgaSlug: "enugu-south" },
    ]);
    expect(data.summary).toMatchObject({ totalLgas: 2, coveredLgas: 1, gapLgas: 1 });
    expect(data.comparisons[0].allocationTotal).toBe("250");
    expect(data.comparisons[1].hasFaacHistory).toBe(false);
    expect(data.comparisons[1].allocationTotal).toBeNull();
    expect(data.comparisons[1].gapNote).toMatch(/No FAAC allocation history/);
  });
});

describe("capital, contract and contractor reports", () => {
  it("keeps capital, recurrent and unknown kind expenditure apart", () => {
    const data = buildCapitalExpenditureTrends([
      { fiscalYear: 2026, kind: "CAPITAL", amount: "10", periodStart: "2026-01-01T00:00:00.000Z" },
      { fiscalYear: 2026, kind: "RECURRENT", amount: "4", periodStart: "2026-01-01T00:00:00.000Z" },
      { fiscalYear: 2026, kind: null, amount: "7", periodStart: null },
    ]);
    expect(data).toEqual([
      {
        fiscalYear: 2026,
        capitalAmount: "10",
        recurrentAmount: "4",
        unknownKindAmount: "7",
        recordCount: 3,
        capitalRecordCount: 1,
        recurrentRecordCount: 1,
        unknownKindRecordCount: 1,
      },
    ]);
  });

  const contracts = [
    { awardDate: "2026-02-01T00:00:00.000Z", awardValue: "100", procuringEntityName: "Works", contractorName: "Alpha Ltd", category: "Works" },
    { awardDate: "2026-03-01T00:00:00.000Z", awardValue: null, procuringEntityName: "Works", contractorName: "Alpha Ltd", category: "Works" },
    { awardDate: null, awardValue: "300", procuringEntityName: "Health", contractorName: null, category: null },
  ];

  it("counts awards without published values instead of treating them as zero", () => {
    const data = buildContractAwardDistributions(contracts);
    expect(data.totals).toMatchObject({ awardCount: 3, awardsWithValue: 2, awardsWithoutValue: 1, totalAwardValue: "400" });
    expect(data.byYear.find((y) => y.key === "No award date published")?.awardCount).toBe(1);
    expect(data.byCategory.find((c) => c.key === "No category published")?.totalAwardValue).toBe("300");
  });

  it("concentrates documented value with a share and the no wrongdoing note", () => {
    const data = buildContractorConcentration(contracts);
    expect(data.unnamedAwardCount).toBe(1);
    expect(data.totalDocumentedAwardValue).toBe("400");
    expect(data.contractors).toHaveLength(1);
    expect(data.contractors[0]).toMatchObject({ contractorName: "Alpha Ltd", awardCount: 2, totalAwardValue: "100", sharePercent: 25 });
    expect(data.note).toMatch(/not evidence of wrongdoing/);
  });
});

describe("project, institution, constituency and history reports", () => {
  const projects = [
    { status: "COMPLETED", tier: "STATE", budgetYear: 2025, expectedCompletionDate: "2025-06-01T00:00:00.000Z", actualCompletionDate: "2025-05-01T00:00:00.000Z", constituencyName: "Enugu North", stateName: "Enugu" },
    { status: "ONGOING", tier: "STATE", budgetYear: 2026, expectedCompletionDate: "2025-01-01T00:00:00.000Z", actualCompletionDate: null, constituencyName: "Enugu North", stateName: "Enugu" },
    { status: "UNVERIFIED", tier: "STATE", budgetYear: null, expectedCompletionDate: null, actualCompletionDate: null, constituencyName: null, stateName: "Enugu" },
  ];

  it("counts delivery by status and overdue only from published expected dates", () => {
    const data = buildProjectDeliveryPerformance(projects, "2026-06-01T00:00:00.000Z");
    expect(data.trackedProjects).toBe(3);
    expect(data.completedProjects).toBe(1);
    expect(data.projectsAwaitingVerification).toBe(1);
    expect(data.overdueExpectedCompletions).toBe(1);
    expect(data.byStatus.find((s) => s.status === "COMPLETED")?.count).toBe(1);
  });

  it("keeps institution stages separate with null released where unpublished", () => {
    const data = buildInstitutionSpending([
      { institutionName: "Health", tier: "FEDERAL", fiscalYear: 2026, approvedAmount: "100", releasedAmount: null, expenditureAmount: "40" },
      { institutionName: "Health", tier: "FEDERAL", fiscalYear: 2026, approvedAmount: "50", releasedAmount: "20", expenditureAmount: null },
    ]);
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ approvedAmount: "150", releasedAmount: "20", expenditureAmount: "40", lineCount: 2 });
  });

  it("groups unassigned projects instead of hiding or guessing them", () => {
    const data = buildConstituencyTracking(projects);
    const unassigned = data.find((c) => c.constituencyName === "No constituency named");
    expect(unassigned?.projectCount).toBe(1);
    expect(unassigned?.note).toMatch(/never assigned by guesswork|not hidden/i);
    expect(data.find((c) => c.constituencyName === "Enugu North")?.projectCount).toBe(2);
  });

  it("labels administrations only from published tenures", () => {
    const data = buildHistoricalAdministrationComparisons(
      [
        { fiscalYear: 2024, stateName: "Enugu", approvedAmount: "10", awardValue: "5", projectCount: 2 },
        { fiscalYear: 2020, stateName: "Enugu", approvedAmount: "8", awardValue: null, projectCount: 1 },
      ],
      [
        {
          stateName: "Enugu",
          officeHolderName: "Fixture Governor",
          startDate: "2023-05-29T00:00:00.000Z",
          endDate: null,
        },
      ],
    );
    const y2024 = data.find((d) => d.fiscalYear === 2024);
    const y2020 = data.find((d) => d.fiscalYear === 2020);
    expect(y2024?.administrationsInOffice).toEqual(["Fixture Governor"]);
    expect(y2020?.administrationsInOffice).toBeNull();
    expect(y2020?.administrationNote).toMatch(/no administration is named|Nothing is guessed/);
  });

  it("scorecards list every gap for a state with no data", () => {
    const data = buildDataAvailabilityScorecards([
      {
        stateName: "Abia",
        stateSlug: "abia",
        budgets: { recordCount: 0, years: [] },
        allocations: { recordCount: 0, months: [] },
        contracts: { recordCount: 0, years: [] },
        projects: { recordCount: 0, years: [] },
      },
      {
        stateName: "Enugu",
        stateSlug: "enugu",
        budgets: { recordCount: 3, years: [2026] },
        allocations: { recordCount: 0, months: [] },
        contracts: { recordCount: 0, years: [] },
        projects: { recordCount: 1, years: [2026] },
      },
    ]);
    expect(data.summary).toMatchObject({ states: 2, statesWithAnyData: 1, statesWithNoData: 1 });
    expect(data.scorecards[0].gaps).toHaveLength(4);
    expect(data.scorecards[1].gaps).toEqual(["No FAAC allocation information", "No procurement records"]);
  });
});

describe("Transparency Index", () => {
  const now = "2026-06-01T00:00:00.000Z";
  const fullEvidence: TransparencyEvidence[] = [
    { componentKey: "publishedBudgets", recordCount: 30, periodStart: "2024-01-01T00:00:00.000Z", periodEnd: "2026-12-31T00:00:00.000Z", distinctPeriods: 3, latestEvidenceAt: "2026-03-01T00:00:00.000Z", sourceCount: 1 },
    { componentKey: "implementationReports", recordCount: 12, periodStart: "2025-01-01T00:00:00.000Z", periodEnd: "2026-03-31T00:00:00.000Z", distinctPeriods: 2, latestEvidenceAt: "2026-04-15T00:00:00.000Z", sourceCount: 1 },
    { componentKey: "procurementRecords", recordCount: 40, periodStart: "2024-01-01T00:00:00.000Z", periodEnd: "2026-02-01T00:00:00.000Z", distinctPeriods: 3, latestEvidenceAt: "2026-03-01T00:00:00.000Z", sourceCount: 1 },
    { componentKey: "allocationInformation", recordCount: 24, periodStart: "2025-01-01T00:00:00.000Z", periodEnd: "2026-12-01T00:00:00.000Z", distinctPeriods: 12, latestEvidenceAt: "2026-02-01T00:00:00.000Z", sourceCount: 1 },
    { componentKey: "projectData", recordCount: 9, periodStart: "2025-01-01T00:00:00.000Z", periodEnd: "2026-12-31T00:00:00.000Z", distinctPeriods: 2, latestEvidenceAt: "2026-03-01T00:00:00.000Z", sourceCount: 1 },
    { componentKey: "timeliness", recordCount: 97, periodStart: "2024-01-01T00:00:00.000Z", periodEnd: "2026-03-31T00:00:00.000Z", distinctPeriods: 3, latestEvidenceAt: "2026-04-15T00:00:00.000Z", sourceCount: 5 },
  ];

  it("publishes the six weights at 20, 20, 20, 15, 15 and 10 percent", () => {
    expect(TRANSPARENCY_INDEX_WEIGHTS.map((w) => w.weightPercent)).toEqual([20, 20, 20, 15, 15, 10]);
    expect(TRANSPARENCY_INDEX_WEIGHTS.reduce((sum, w) => sum + w.weightPercent, 0)).toBe(100);
    expect(TRANSPARENCY_INDEX_WEIGHTS.map((w) => w.label)).toEqual([
      "Published budgets",
      "Implementation reports",
      "Procurement records",
      "Allocation information",
      "Project data",
      "Timeliness",
    ]);
  });

  it("scores a fully evidenced jurisdiction and states what it measures", () => {
    const result = computeTransparencyIndex({
      jurisdictionType: "STATE",
      jurisdictionSlug: "enugu",
      jurisdictionName: "Enugu",
      evidence: fullEvidence,
      nowIso: now,
    });
    expect(result.measures).toBe("published information only");
    expect(result.disclaimer).toMatch(/does not measure corruption/);
    expect(result.coverageFloor.met).toBe(true);
    expect(result.scorePercent).not.toBeNull();
    // budgets 100*20 + implementation 65*20 + procurement 100*20 + allocations 100*15 + projects 65*15 + timeliness 100*10 = 8775, over 100 is 87.75, published rounded to one decimal.
    expect(result.scorePercent).toBe(87.8);
    expect(result.components).toHaveLength(6);
    expect(result.method).toMatch(/20 percent/);
  });

  it("withholds the overall score when a component has no evidence", () => {
    const thin = fullEvidence.filter((e) => e.componentKey !== "projectData");
    const result = computeTransparencyIndex({
      jurisdictionType: "STATE",
      jurisdictionSlug: "abia",
      jurisdictionName: "Abia",
      evidence: thin,
      nowIso: now,
    });
    expect(result.coverageFloor.met).toBe(false);
    expect(result.scorePercent).toBeNull();
    expect(result.scoreWithheldReason).toMatch(/projectData/);
    expect(result.components.find((c) => c.componentKey === "projectData")?.scorePercent).toBe(0);
    expect(result.components.find((c) => c.componentKey === "projectData")?.recordCount).toBe(0);
  });

  it("validates challenge intake against the shared schema", () => {
    expect(
      transparencyChallengeSchema.safeParse({
        jurisdictionType: "STATE",
        jurisdictionSlug: "enugu",
        componentKey: "publishedBudgets",
        message: "This count misses the published 2026 supplementary budget document.",
      }).success,
    ).toBe(true);
    expect(
      transparencyChallengeSchema.safeParse({
        jurisdictionType: "STATE",
        jurisdictionSlug: "enugu",
        message: "too short",
      }).success,
    ).toBe(false);
  });
});
