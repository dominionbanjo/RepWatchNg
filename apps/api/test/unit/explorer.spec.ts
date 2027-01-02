import {
  allocationsToCsv,
  boundaryMeta,
  coverageStat,
  groupRepresentatives,
  monthlyAllocationSeries,
  representativeSlotFor,
  sumDecimalStrings,
  yearlyMoneyTotals,
} from "../../src/modules/explorer/explorer-shaping";

describe("monthlyAllocationSeries", () => {
  it("sums rows per UTC month and keeps records chronological", () => {
    const series = monthlyAllocationSeries([
      { periodStart: "2026-02-01T00:00:00.000Z", amount: "100.25" },
      { periodStart: "2026-01-01T00:00:00.000Z", amount: "50" },
      { periodStart: "2026-02-15T00:00:00.000Z", amount: "0.75" },
    ]);
    expect(series).toEqual([
      { month: "2026-01", label: "Jan 2026", amount: "50.00", currency: "NGN", recordCount: 1 },
      { month: "2026-02", label: "Feb 2026", amount: "101.00", currency: "NGN", recordCount: 2 },
    ]);
  });

  it("returns an empty series for no rows (a gap, never a zero point)", () => {
    expect(monthlyAllocationSeries([])).toEqual([]);
  });
});

describe("yearlyMoneyTotals", () => {
  it("skips null amounts so unpublished stages stay unknown", () => {
    const totals = yearlyMoneyTotals([
      { date: "2025-03-01T00:00:00.000Z", amount: "10" },
      { date: "2025-06-01T00:00:00.000Z", amount: null },
      { date: "2026-01-01T00:00:00.000Z", amount: "2.5" },
    ]);
    expect(totals).toEqual([
      { year: 2025, total: "10.00", recordCount: 1 },
      { year: 2026, total: "2.50", recordCount: 1 },
    ]);
  });
});

describe("allocationsToCsv", () => {
  it("writes the labelled header, escapes cells and keeps the not-a-project-budget label", () => {
    const csv = allocationsToCsv([
      {
        tier: "LOCAL",
        stateName: "Abia",
        lgaName: 'Aba "North", extra',
        periodStart: "2026-01-01T00:00:00.000Z",
        periodEnd: "2026-01-31T00:00:00.000Z",
        amount: "15200000.00",
        currency: "NGN",
        verificationStatus: "OFFICIALLY_PUBLISHED",
        sourceName: "NBS, FAAC",
      },
    ]);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toContain("tier,state,lga,period_start");
    expect(lines[1]).toContain('"Aba ""North"", extra"');
    expect(lines[1]).toContain("not a project budget");
    expect(lines[1]).toContain("15200000.00");
  });
});

describe("representative slots", () => {
  it("prefers the more specific title when one contains another", () => {
    expect(representativeSlotFor("Vice President of Nigeria")).toBe("VICE_PRESIDENT");
    expect(representativeSlotFor("President of the Federal Republic")).toBe("PRESIDENT");
    expect(representativeSlotFor("Deputy Governor")).toBe("DEPUTY_GOVERNOR");
    expect(representativeSlotFor("Governor of Lagos State")).toBe("GOVERNOR");
    expect(representativeSlotFor("Ward Councillor")).toBe("WARD_COUNCILLOR");
    expect(representativeSlotFor("Local Government Chairman")).toBe("LGA_CHAIRMAN");
    expect(representativeSlotFor("Member, House of Assembly")).toBe("STATE_ASSEMBLY_MEMBER");
    expect(representativeSlotFor("Permanent Secretary")).toBeNull();
  });

  it("keeps every slot in order with an explicit notice for empty ones", () => {
    const slots = groupRepresentatives([
      {
        fullName: "Ada Example",
        slug: "ada-example",
        officeTitle: "Governor",
        institution: null,
        constituency: null,
        party: null,
        tier: "STATE",
        isCurrent: true,
        tenureStart: "2023-05-29T00:00:00.000Z",
        verificationStatus: "INDEPENDENTLY_VERIFIED",
        href: "/officials/ada-example",
      },
    ]);
    expect(slots.map((s) => s.slot)).toEqual([
      "PRESIDENT",
      "VICE_PRESIDENT",
      "GOVERNOR",
      "DEPUTY_GOVERNOR",
      "SENATOR",
      "HOUSE_MEMBER",
      "STATE_ASSEMBLY_MEMBER",
      "LGA_CHAIRMAN",
      "WARD_COUNCILLOR",
      "ADMINISTRATOR",
    ]);
    const governor = slots.find((s) => s.slot === "GOVERNOR");
    expect(governor?.results).toHaveLength(1);
    expect(governor?.emptyNotice).toBeNull();
    const president = slots.find((s) => s.slot === "PRESIDENT");
    expect(president?.results).toHaveLength(0);
    expect(president?.emptyNotice).toContain("No verified record");
  });
});

describe("coverageStat and boundaryMeta", () => {
  it("serialises dates and keeps null values null", () => {
    const stat = coverageStat({
      key: "faacAllocations",
      label: "FAAC allocations",
      value: null,
      year: 2026,
      periodStart: new Date("2026-01-01T00:00:00.000Z"),
      periodEnd: null,
      recordCount: 0,
      sourceName: null,
      coverageNote: "nothing published",
      href: "/allocations",
    });
    expect(stat.value).toBeNull();
    expect(stat.periodStart).toBe("2026-01-01T00:00:00.000Z");
    expect(stat.periodEnd).toBeNull();
  });

  it("spells out the boundary gap with the licence note", () => {
    const meta = boundaryMeta("LGA", 774, 700);
    expect(meta.loaded).toBe(700);
    expect(meta.missingNotice).toContain("74 of 774");
    expect(meta.licenceNote).toContain("Creative Commons Attribution 4.0");
    expect(boundaryMeta("STATE", 37, 37).missingNotice).toBeNull();
  });
});

describe("sumDecimalStrings", () => {
  it("returns null when every value is missing and exact sums otherwise", () => {
    expect(sumDecimalStrings([null, undefined])).toBeNull();
    expect(sumDecimalStrings(["0.10", "0.20", null])).toBe("0.30");
    expect(sumDecimalStrings(["-5", "5.05"])).toBe("0.05");
  });
});
