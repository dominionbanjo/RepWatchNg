import {
  groupSearchHits,
  parsePublicPagination,
  publicListEnvelope,
  scoreSearchCandidate,
  searchHitHref,
  type SearchHit,
} from "@repwatch/shared";
import {
  FixedWindowRateLimiter,
  contractSummary,
  rowsToCsv,
} from "../../src/modules/public-api/public-api-shaping";
import { buildPublicApiOpenApiDocument } from "../../src/modules/public-api/public-api-openapi";

describe("parsePublicPagination", () => {
  it("defaults to page 1 and limit 20 with a computed offset", () => {
    expect(parsePublicPagination({})).toMatchObject({ page: 1, limit: 20, offset: 0 });
    expect(parsePublicPagination({ page: "3", limit: "10" })).toMatchObject({ page: 3, limit: 10, offset: 20 });
  });

  it("rejects out of range values instead of silently clamping", () => {
    expect(() => parsePublicPagination({ page: "0" })).toThrow(/page/);
    expect(() => parsePublicPagination({ limit: "101" })).toThrow(/limit/);
    expect(() => parsePublicPagination({ order: "sideways" })).toThrow(/order/);
  });
});

describe("publicListEnvelope", () => {
  it("carries pagination meta, total pages, licence and version", () => {
    const envelope = publicListEnvelope([{ id: "1" }], parsePublicPagination({ page: "2", limit: "1" }), 3);
    expect(envelope.data).toEqual([{ id: "1" }]);
    expect(envelope.meta).toMatchObject({ page: 2, limit: 1, offset: 1, total: 3, totalPages: 3, apiVersion: "1.0.0" });
    expect(envelope.meta.licence).toMatch(/Creative Commons/);
  });
});

describe("contractSummary (Section 10 example shape)", () => {
  it("returns contractor, location, verification status and source", () => {
    const summary = contractSummary({
      id: "contract_001",
      slug: "community-health-centre",
      title: "Community Health Centre",
      awardValue: "185000000",
      currency: "NGN",
      awardDate: new Date("2026-03-01T00:00:00.000Z"),
      status: "AWARDED",
      ocid: "ocid-example-1",
      category: "Works",
      method: "Open tender",
      verificationStatus: "OFFICIALLY_PUBLISHED",
      contractor: { id: "c1", name: "Example Construction Ltd", slug: "example-construction-ltd" },
      procuringEntity: { id: "i1", name: "Abia State", slug: "abia-state" },
      state: { name: "Abia", slug: "abia", code: "NG001" },
      lga: { name: "Aba North", slug: "aba-north", sourceCode: "NG001001" },
      source: {
        dataSource: { name: "Official Procurement Portal", baseUrl: "https://example.gov.ng" },
        sourceSnapshot: { documentName: "2026 awards", sourceUrl: "https://example.gov.ng", publishingInstitutionName: "BPP" },
      },
    });
    expect(summary.contractAmount).toEqual({ value: 185000000, currency: "NGN" });
    expect(summary.contractor).toMatchObject({ name: "Example Construction Ltd" });
    expect(summary.location).toMatchObject({ state: "Abia", lga: "Aba North" });
    expect(summary.verificationStatus).toBe("OFFICIALLY_PUBLISHED");
    expect(summary.source).toMatchObject({ name: "Official Procurement Portal", url: "https://example.gov.ng" });
  });

  it("keeps an unpublished award value null, never zero", () => {
    const summary = contractSummary({
      id: "c2", slug: "x", title: "X", awardValue: null, currency: "NGN", awardDate: null,
      status: "AWARDED", ocid: null, category: null, method: null,
      verificationStatus: "OFFICIALLY_PUBLISHED", contractor: null,
      procuringEntity: { id: "i1", name: "Entity", slug: "entity" },
      state: null, lga: null,
    });
    expect(summary.contractAmount).toEqual({ value: null, currency: "NGN" });
    expect(summary.source).toBeNull();
  });
});

describe("rowsToCsv", () => {
  it("writes attribution header rows and escapes quoted cells", () => {
    const csv = rowsToCsv(["id", "title"], [{ id: "1", title: 'Hall, "main" wing' }]);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toMatch(/RepWatch NG public API export/);
    expect(lines[1]).toMatch(/CC BY 4.0|Creative Commons/);
    expect(lines[4]).toBe("id,title");
    expect(lines[5]).toBe('1,"Hall, ""main"" wing"');
  });
});

describe("FixedWindowRateLimiter", () => {
  it("allows up to the limit then reports the retry window", () => {
    const limiter = new FixedWindowRateLimiter(60_000);
    const t0 = 60_000 * 10;
    const first = limiter.check("ip", 2, t0);
    expect(first.allowed).toBe(true);
    expect(first.remaining).toBe(1);
    expect(limiter.check("ip", 2, t0).allowed).toBe(true);
    const blocked = limiter.check("ip", 2, t0 + 1000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(limiter.check("ip", 2, t0 + 60_000).allowed).toBe(true);
    expect(limiter.check("other-ip", 2, t0).allowed).toBe(true);
  });
});

describe("search ranking (Stage 11 acceptance)", () => {
  it("surfaces the Aba North LGA ahead of weaker text matches", () => {
    const lga = scoreSearchCandidate({ query: "Aba North", title: "Aba North", subtitle: "LGA in Abia", group: "locations" });
    const weaker = scoreSearchCandidate({
      query: "Aba North",
      title: "Roads across the north of Aba metropolis",
      subtitle: "Project mentioning Aba in passing",
      group: "projects",
    });
    expect(lga.matchQuality).toBe("exact");
    expect(lga.score).toBeGreaterThan(weaker.score);
  });

  it("lands an exact budget code search on the budget line", () => {
    const line = scoreSearchCandidate({
      query: "NG-2026-0451",
      title: "Construction of classrooms",
      codes: ["ng 2026 0451", null],
      group: "budgets",
    });
    const other = scoreSearchCandidate({
      query: "NG-2026-0451",
      title: "Budget office circular NG 2026 mentioning 0451",
      group: "documents",
    });
    expect(line.matchQuality).toBe("exact_code");
    expect(line.score).toBeGreaterThan(other.score);
  });

  it("groups hits in the fixed group order with the best hit first", () => {
    const hit = (overrides: Partial<SearchHit>): SearchHit => ({
      id: "x", kind: "lga", group: "locations", title: "Aba North", subtitle: null,
      href: "/explore/states/abia/lgas/aba-north", score: 0, matchQuality: "exact",
      verificationStatus: null, sourceName: null, ...overrides,
    });
    const groups = groupSearchHits("Aba North", [
      hit({ id: "doc", kind: "source", group: "documents", title: "Aba North gazette mention", score: 10 }),
      hit({ id: "lga", score: 812 }),
      hit({ id: "proj", kind: "project", group: "projects", title: "Aba North roads", score: 300 }),
    ]);
    expect(groups.map((g) => g.key)).toEqual(["locations", "projects", "documents"]);
    expect(groups[0].hits[0].id).toBe("lga");
  });
});

describe("searchHitHref", () => {
  it("maps every search kind to its detail page type", () => {
    expect(searchHitHref("state", { slug: "abia" })).toBe("/explore/states/abia");
    expect(searchHitHref("lga", { slug: "aba-north", stateSlug: "abia" })).toBe("/explore/states/abia/lgas/aba-north");
    expect(searchHitHref("official", { slug: "jane-doe" })).toBe("/officials/jane-doe");
    expect(searchHitHref("institution", { slug: "ministry-of-works" })).toBe("/institutions/ministry-of-works");
    expect(searchHitHref("budget-line", { id: "line1" })).toBe("/budgets/line1");
    expect(searchHitHref("contract", { slug: "road-1" })).toBe("/contracts/road-1");
    expect(searchHitHref("contractor", { slug: "acme" })).toBe("/contractors/acme");
    expect(searchHitHref("project", { slug: "school-1" })).toBe("/projects/school-1");
    expect(searchHitHref("published-report", { slug: "report-1" })).toBe("/published-reports/report-1");
  });
});

describe("live OpenAPI document", () => {
  it("covers every Section 10 path plus search, exports, licence and changelog", () => {
    const doc = buildPublicApiOpenApiDocument() as { paths: Record<string, unknown>; info: { version: string } };
    for (const path of [
      "/states", "/states/{id}", "/lgas", "/lgas/{id}", "/officials", "/officials/{id}",
      "/budgets", "/budget-lines", "/allocations", "/contracts", "/contracts/{id}",
      "/contractors", "/projects", "/projects/{id}", "/institutions", "/sources",
      "/statistics", "/search", "/exports", "/exports/{dataset}.csv", "/exports/{dataset}.json",
      "/licence", "/changelog", "/openapi.json", "/reports", "/corrections",
    ]) {
      expect(doc.paths[path]).toBeDefined();
    }
    expect(doc.info.version).toBe("1.0.0");
  });

  it("marks every operation with its owner module", () => {
    const doc = buildPublicApiOpenApiDocument() as { paths: Record<string, Record<string, { "x-owner-module"?: string }>> };
    for (const path of Object.values(doc.paths)) {
      for (const operation of Object.values(path)) {
        expect(operation["x-owner-module"]).toBeTruthy();
      }
    }
  });
});
