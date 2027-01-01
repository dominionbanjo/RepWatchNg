import {
  BUDGET_CATEGORY_OPTIONS,
  budgetCategoryLabel,
  budgetCategoryMatches,
  budgetCategorySlug,
} from "@repwatch/shared";
import {
  budgetLineIndicators,
  budgetStageTotals,
  buildContractLifecycle,
  contractorCurrencyTotals,
  groupContractorAwardsByInstitution,
  percentOfAmounts,
  type BudgetLineIndicatorInput,
} from "../../src/modules/explorer/explorer-shaping";

function line(overrides: Partial<BudgetLineIndicatorInput>): BudgetLineIndicatorInput {
  return {
    fiscalYear: 2026,
    proposedAmount: null,
    approvedAmount: null,
    revisedAmount: null,
    releasedAmounts: [],
    expenditures: [],
    contractAwardValues: [],
    ...overrides,
  };
}

describe("budget categories (Section 4.5)", () => {
  it("lists the eleven categories from health to social development", () => {
    expect(BUDGET_CATEGORY_OPTIONS).toHaveLength(11);
    expect(BUDGET_CATEGORY_OPTIONS[0].slug).toBe("health");
    expect(BUDGET_CATEGORY_OPTIONS[BUDGET_CATEGORY_OPTIONS.length - 1].slug).toBe(
      "social-development",
    );
  });

  it("slugifies the spellings sources use and matches across them", () => {
    expect(budgetCategorySlug("Roads & Transportation")).toBe("roads-and-transportation");
    expect(budgetCategorySlug("HEALTH")).toBe("health");
    expect(budgetCategoryLabel("water-and-sanitation")).toBe("Water and sanitation");
    expect(budgetCategoryMatches("Health", "health")).toBe(true);
    expect(budgetCategoryMatches("health", "Education")).toBe(false);
    expect(budgetCategoryMatches(null, "health")).toBe(false);
    expect(budgetCategoryMatches("Custom Sector", "custom-sector")).toBe(true);
    expect(budgetCategoryLabel("Custom Sector")).toBe("Custom Sector");
  });
});

describe("percentOfAmounts", () => {
  it("returns a two-decimal percentage with exact decimal arithmetic", () => {
    expect(percentOfAmounts("50", "200")).toBe("25.00");
    expect(percentOfAmounts("1", "3")).toBe("33.33");
    expect(percentOfAmounts("2", "3")).toBe("66.67");
    expect(percentOfAmounts("0.10", "0.40")).toBe("25.00");
  });

  it("returns null instead of a fake percentage for missing or zero denominators", () => {
    expect(percentOfAmounts(null, "100")).toBeNull();
    expect(percentOfAmounts("10", null)).toBeNull();
    expect(percentOfAmounts("10", "0")).toBeNull();
    expect(percentOfAmounts("10", "-5")).toBeNull();
  });
});

describe("budgetStageTotals", () => {
  it("sums each money stage separately and never mixes stages", () => {
    const totals = budgetStageTotals([
      line({
        proposedAmount: "100",
        approvedAmount: "90",
        revisedAmount: "95",
        releasedAmounts: ["40"],
        expenditures: [{ amount: "30", kind: "CAPITAL", periodStart: "2026-01-01T00:00:00.000Z", periodEnd: null }],
      }),
      line({
        approvedAmount: "10",
        expenditures: [{ amount: "5.50", kind: "RECURRENT", periodStart: "2026-02-01T00:00:00.000Z", periodEnd: null }],
      }),
    ]);
    expect(totals.map((t) => [t.stage, t.amount, t.publishedLineCount])).toEqual([
      ["PROPOSED", "100.00", 1],
      ["APPROVED", "100.00", 2],
      ["REVISED", "95.00", 1],
      ["RELEASED", "40.00", 1],
      ["EXPENDITURE", "35.50", 2],
    ]);
  });

  it("keeps a stage null when no line publishes it", () => {
    const totals = budgetStageTotals([line({})]);
    expect(totals.every((t) => t.amount === null)).toBe(true);
  });
});

describe("budgetLineIndicators (Section 3.2)", () => {
  const lines: BudgetLineIndicatorInput[] = [
    line({
      proposedAmount: "999",
      approvedAmount: "200",
      revisedAmount: "100",
      releasedAmounts: ["80"],
      expenditures: [
        { amount: "30", kind: "CAPITAL", periodStart: "2026-01-01T00:00:00.000Z", periodEnd: "2026-03-31T00:00:00.000Z" },
        { amount: "10", kind: "RECURRENT", periodStart: "2026-01-01T00:00:00.000Z", periodEnd: null },
        { amount: "10", kind: null, periodStart: "2026-02-01T00:00:00.000Z", periodEnd: null },
      ],
      contractAwardValues: ["60"],
    }),
    line({
      fiscalYear: 2025,
      approvedAmount: "1000",
      // No published expenditure: excluded from utilisation, not zero spend.
    }),
  ];
  const indicators = budgetLineIndicators(lines, "Published budget records: Budget Office");

  it("states budget utilisation against revised budget over lines publishing both", () => {
    const utilisation = indicators.find((i) => i.key === "budgetUtilisation");
    expect(utilisation?.percent).toBe("50.00"); // 50 expenditure / 100 revised
    expect(utilisation?.numeratorAmount).toBe("50.00");
    expect(utilisation?.denominatorAmount).toBe("100.00");
    expect(utilisation?.period).toContain("2026");
    expect(utilisation?.method).toContain("revised budget");
    expect(utilisation?.source).toContain("Budget Office");
    expect(utilisation?.coverageNote).toContain("not counted as zero");
  });

  it("states the release rate over the same kind of paired lines", () => {
    const releaseRate = indicators.find((i) => i.key === "releaseRate");
    expect(releaseRate?.percent).toBe("80.00");
  });

  it("splits capital and recurrent expenditure and keeps unclassified separate", () => {
    const split = indicators.find((i) => i.key === "capitalVsRecurrent");
    expect(split?.breakdown).toEqual([
      { label: "Capital expenditure", amount: "30.00", currency: "NGN", percent: "75.00", recordCount: 1 },
      { label: "Recurrent expenditure", amount: "10.00", currency: "NGN", percent: "25.00", recordCount: 1 },
      { label: "Expenditure with kind not published", amount: "10.00", currency: "NGN", percent: "20.00", recordCount: 1 },
    ]);
    expect(split?.coverageNote).toContain("never assigned");
  });

  it("compares linked contract awards with approved budgets without adding stages", () => {
    const award = indicators.find((i) => i.key === "contractAwardVsApprovedBudget");
    expect(award?.percent).toBe("30.00"); // 60 award / 200 approved on the same line
    expect(award?.method).toContain("never adds them together");
  });

  it("returns null percentages (never zero) when nothing is published", () => {
    const empty = budgetLineIndicators([line({})], "No sources yet");
    for (const indicator of empty) {
      expect(indicator.percent).toBeNull();
      expect(indicator.period.length).toBeGreaterThan(0);
      expect(indicator.method.length).toBeGreaterThan(0);
    }
  });
});

describe("buildContractLifecycle (Section 4.6)", () => {
  it("marks undocumented stages unavailable, not incomplete", () => {
    const lifecycle = buildContractLifecycle({
      tender: null,
      awardDate: "2026-01-15T00:00:00.000Z",
      awardValue: "100",
      currency: "NGN",
      periodStart: null,
      periodEnd: null,
      amendmentCount: 0,
      earliestAmendmentDate: null,
      payments: [],
      hasRelatedProject: false,
    });
    expect(lifecycle.map((s) => [s.key, s.status])).toEqual([
      ["PLANNING", "UNAVAILABLE"],
      ["TENDERING", "UNAVAILABLE"],
      ["AWARD", "DOCUMENTED"],
      ["CONTRACTING", "UNAVAILABLE"],
      ["IMPLEMENTATION", "UNAVAILABLE"],
    ]);
    for (const stage of lifecycle) {
      expect(stage.detail).not.toContain("ncomplete");
    }
  });

  it("documents tendering, contracting and implementation only from published records", () => {
    const lifecycle = buildContractLifecycle({
      tender: {
        publishedDate: "2025-11-01T00:00:00.000Z",
        closeDate: "2025-12-01T00:00:00.000Z",
        method: "Open bidding",
        status: "closed",
      },
      awardDate: "2026-01-15T00:00:00.000Z",
      awardValue: "100",
      currency: "NGN",
      periodStart: "2026-02-01T00:00:00.000Z",
      periodEnd: "2026-08-01T00:00:00.000Z",
      amendmentCount: 1,
      earliestAmendmentDate: "2026-03-01T00:00:00.000Z",
      payments: [{ amount: "40", paymentDate: "2026-04-01T00:00:00.000Z" }],
      hasRelatedProject: true,
    });
    const byKey = new Map(lifecycle.map((s) => [s.key, s]));
    expect(byKey.get("PLANNING")?.status).toBe("UNAVAILABLE");
    expect(byKey.get("TENDERING")?.status).toBe("DOCUMENTED");
    expect(byKey.get("TENDERING")?.date).toBe("2025-11-01T00:00:00.000Z");
    expect(byKey.get("CONTRACTING")?.detail).toContain("1 published amendment");
    expect(byKey.get("IMPLEMENTATION")?.status).toBe("DOCUMENTED");
    expect(byKey.get("IMPLEMENTATION")?.amount).toBe("40.00");
    expect(byKey.get("IMPLEMENTATION")?.detail).toContain("related project");
  });
});

describe("contractor profile shaping", () => {
  const awards = [
    { procuringEntity: { id: "a", name: "Ministry of Health", slug: "moh" }, awardValue: "100", currency: "NGN" },
    { procuringEntity: { id: "a", name: "Ministry of Health", slug: "moh" }, awardValue: null, currency: "NGN" },
    { procuringEntity: { id: "b", name: "Works Dept", slug: "works" }, awardValue: "50.25", currency: "NGN" },
  ];

  it("groups awards by contracting institution with documented totals", () => {
    expect(groupContractorAwardsByInstitution(awards)).toEqual([
      {
        institution: { id: "a", name: "Ministry of Health", slug: "moh" },
        awardCount: 2,
        documentedAwardCount: 1,
        documentedValue: "100.00",
        currency: "NGN",
      },
      {
        institution: { id: "b", name: "Works Dept", slug: "works" },
        awardCount: 1,
        documentedAwardCount: 1,
        documentedValue: "50.25",
        currency: "NGN",
      },
    ]);
  });

  it("totals documented value per currency and keeps unpublished values out", () => {
    expect(contractorCurrencyTotals(awards)).toEqual([
      { currency: "NGN", amount: "150.25", documentedAwardCount: 2 },
    ]);
    expect(
      contractorCurrencyTotals([
        { awardValue: "10", currency: "NGN" },
        { awardValue: "5", currency: "USD" },
      ]),
    ).toEqual([
      { currency: "NGN", amount: "10.00", documentedAwardCount: 1 },
      { currency: "USD", amount: "5.00", documentedAwardCount: 1 },
    ]);
  });
});
