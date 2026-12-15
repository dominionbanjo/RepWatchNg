import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../../src/app.module";
import { HEALTH_CHECKERS, type HealthCheckers } from "../../src/health/health-checkers";
import { PrismaService } from "../../src/infrastructure/prisma.service";

/**
 * E2E for the Stage 12 analytics surface with Prisma stubbed at the
 * service boundary, same pattern as health.e2e-spec.ts. The 500 record
 * case is the acceptance rule: coverage shows 500 records over its true
 * period and is never complete without a published expected total.
 */

const stubCheckers: HealthCheckers = {
  db: async () => "ok",
  redis: async () => "ok",
  meilisearch: async () => "ok",
  s3: async () => "ok",
};

const budgetLines500 = Array.from({ length: 500 }, (_, i) => ({
  proposedAmount: "100",
  approvedAmount: "120",
  revisedAmount: i % 2 === 0 ? "125" : null,
  budget: { fiscalYear: 2024 + (i % 3), tier: "FEDERAL" },
  institution: { name: i % 2 === 0 ? "Health" : "Works" },
  state: null,
  primarySourceRecord: { dataSource: { slug: "budget-office" } },
}));

const prismaStub = {
  $connect: async () => undefined,
  $disconnect: async () => undefined,
  $queryRaw: async () => [{ "?column?": 1 }],
  budgetLine: { findMany: async () => budgetLines500 },
  dataSource: {
    findMany: async () => [
      {
        id: "ds-budget-office",
        slug: "budget-office",
        name: "Budget Office of the Federation",
        publisherName: "Budget Office of the Federation",
        termsNotes: "Licence check pending in this fixture.",
        licenceName: null,
        updateSchedule: null,
      },
    ],
  },
  sourceSnapshot: {
    groupBy: async () => [{ dataSourceId: "ds-budget-office", _max: { importedAt: new Date("2026-02-01T00:00:00.000Z") } }],
  },
  importJob: { groupBy: async () => [] },
  transparencyChallenge: {
    create: async (args: { data: Record<string, unknown> }) => ({
      id: "challenge-1",
      createdAt: new Date("2026-06-01T00:00:00.000Z"),
      jurisdictionType: args.data.jurisdictionType,
      jurisdictionSlug: args.data.jurisdictionSlug,
      componentKey: args.data.componentKey ?? null,
      message: args.data.message,
      supportingUrl: args.data.supportingUrl ?? null,
      status: "OPEN",
    }),
  },
};

describe("analytics endpoints (e2e, infra stubbed)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaStub)
      .overrideProvider(HEALTH_CHECKERS)
      .useValue(stubCheckers)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("catalogue lists twelve reports and the six index weights", async () => {
    const response = await request(app.getHttpServer()).get("/analytics").expect(200);
    expect(response.body.reports).toHaveLength(12);
    expect(response.body.transparencyIndex.weights.map((w: { weightPercent: number }) => w.weightPercent)).toEqual([
      20, 20, 20, 15, 15, 10,
    ]);
    expect(response.body.transparencyIndex.challengeRoute).toBe("/analytics/transparency-index/challenges");
  });

  it("a 500 record dataset shows true coverage, never completeness", async () => {
    const response = await request(app.getHttpServer()).get("/analytics/federal-budget-trends").expect(200);
    expect(response.body.reportKey).toBe("federal-budget-trends");
    expect(response.body.coverage.recordCount).toBe(500);
    expect(response.body.coverage.isComplete).toBe(false);
    expect(response.body.coverage.completenessBasis).toBe("FETCHED_ONLY");
    expect(response.body.coverage.expectedCount).toBeNull();
    expect(response.body.coverage.institutionCount).toBe(2);
    expect(response.body.coverage.periodStart).toBe("2024-01-01T00:00:00.000Z");
    expect(response.body.coverage.periodEnd).toBe("2026-12-31T00:00:00.000Z");
    expect(response.body.coverage.note).toContain("500 RepWatch records");
    expect(response.body.coverage.sources[0]).toMatchObject({ slug: "budget-office", recordCount: 500 });
    expect(response.body.method).toMatch(/separately/);
    expect(response.body.data).toHaveLength(3);
  });

  it("unknown report keys are a 404, not an empty envelope", async () => {
    await request(app.getHttpServer()).get("/analytics/not-a-report").expect(404);
  });

  it("accepts a valid challenge and rejects a short message", async () => {
    const accepted = await request(app.getHttpServer())
      .post("/analytics/transparency-index/challenges")
      .send({
        jurisdictionType: "STATE",
        jurisdictionSlug: "enugu",
        componentKey: "publishedBudgets",
        message: "The published 2026 state budget document is missing from these counts.",
      })
      .expect(201);
    expect(accepted.body.status).toBe("OPEN");
    expect(accepted.body.reference).toBe("challenge-1");

    await request(app.getHttpServer())
      .post("/analytics/transparency-index/challenges")
      .send({ jurisdictionType: "STATE", jurisdictionSlug: "enugu", message: "short" })
      .expect(400);
  });
});
