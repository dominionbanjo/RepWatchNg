import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import { AppModule } from "../../src/app.module";
import { HEALTH_CHECKERS, type HealthCheckers } from "../../src/health/health-checkers";
import { PrismaService } from "../../src/infrastructure/prisma.service";

/**
 * Stage 13 Supertest API contract suite for public API v1 and the
 * moderation surface. Prisma is stubbed at the service boundary (same
 * pattern as health/analytics e2e): list endpoints answer from empty
 * published sets, detail endpoints 404, and the auth cases run the
 * real AuthGuard/PermissionsGuard chain with a crafted low-privilege
 * session. Envelope, pagination validation, error codes and 401/403
 * behaviour are the contract under test; shaping of real rows is
 * covered by the unit suites.
 */

const stubCheckers: HealthCheckers = {
  db: async () => "ok",
  redis: async () => "ok",
  meilisearch: async () => "ok",
  s3: async () => "ok",
};

function emptyDelegate() {
  return {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    findUniqueOrThrow: async () => null,
    count: async () => 0,
    groupBy: async () => [],
    aggregate: async () => ({ _sum: {}, _count: {}, _avg: {}, _min: {}, _max: {} }),
    create: async (args: { data: Record<string, unknown> }) => ({ id: "created-1", ...args.data }),
    createMany: async () => ({ count: 0 }),
    update: async (args: { data: Record<string, unknown> }) => ({ id: "updated-1", ...args.data }),
    updateMany: async () => ({ count: 0 }),
    upsert: async (args: { create: Record<string, unknown> }) => ({ id: "upserted-1", ...args.create }),
    delete: async () => ({ id: "deleted-1" }),
    deleteMany: async () => ({ count: 0 }),
  };
}

const lowPrivUser = {
  id: "user-low-priv",
  email: "viewer@example.ng",
  name: "Low Privilege Viewer",
  isActive: true,
  mfaEnabled: false,
  userRoles: [
    {
      role: {
        key: "PUBLIC_VISITOR",
        permissions: [],
      },
    },
  ],
  geographicScopes: [],
};

const prismaStub: Record<string, unknown> = {
  $connect: async () => undefined,
  $disconnect: async () => undefined,
  $queryRaw: async () => [{ "?column?": 1 }],
  $transaction: async (callback: (client: unknown) => Promise<unknown>) => callback(prismaStub),
  session: {
    findUnique: async (args: { where: { tokenHash?: string } }) =>
      args.where.tokenHash
        ? {
            id: "session-low-priv",
            userId: "user-low-priv",
            revokedAt: null,
            expiresAt: new Date(Date.now() + 3600_000),
            mfaVerifiedAt: new Date(),
            user: lowPrivUser,
          }
        : null,
    findMany: async () => [],
    update: async () => ({}),
    updateMany: async () => ({ count: 0 }),
    create: async () => ({ id: "session-new" }),
  },
  user: {
    ...emptyDelegate(),
    findUnique: async () => null,
    findUniqueOrThrow: async () => lowPrivUser,
    findFirst: async () => null,
  },
  auditLog: {
    findMany: async () => [],
    create: async () => ({ id: "audit-1" }),
  },
};

// Every other model delegate answers empty published sets.
const modelNames = [
  "state", "lga", "ward", "official", "office", "institution", "party", "tenure",
  "budget", "budgetLine", "allocation", "contract", "contractor", "project",
  "projectEvidence", "dataSource", "sourceSnapshot", "sourceRecord", "importJob",
  "importRow", "reviewQueueItem", "publicReport", "reportAttachment", "correction",
  "correctionAttachment", "moderationAction", "verification", "transparencyChallenge",
  "publishedReport", "verificationRequest", "category", "country", "transformationHistory",
  "role", "permission", "userRole", "geographicScope", "officialAffiliation",
  "officialLocation", "contactPoint",
];
for (const name of modelNames) {
  if (!(name in prismaStub)) prismaStub[name] = emptyDelegate();
}

const LIST_ENDPOINTS = [
  "/api/v1/states",
  "/api/v1/lgas",
  "/api/v1/officials",
  "/api/v1/budgets",
  "/api/v1/budget-lines",
  "/api/v1/allocations",
  "/api/v1/contracts",
  "/api/v1/contractors",
  "/api/v1/projects",
  "/api/v1/institutions",
  "/api/v1/sources",
];

describe("public API v1 contract (e2e, infra stubbed)", () => {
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

  it("meta endpoints return the documented licence, changelog and openapi", async () => {
    const licence = await request(app.getHttpServer()).get("/api/v1/licence").expect(200);
    expect(licence.body.data.name).toBeTruthy();
    expect(licence.body.meta.apiVersion).toBeTruthy();

    const changelog = await request(app.getHttpServer()).get("/api/v1/changelog").expect(200);
    expect(Array.isArray(changelog.body.data.changes)).toBe(true);

    const openapi = await request(app.getHttpServer()).get("/api/v1/openapi.json").expect(200);
    expect(openapi.body.openapi).toBeTruthy();
    expect(Object.keys(openapi.body.paths).length).toBeGreaterThan(10);
  });

  it.each(LIST_ENDPOINTS)("list endpoint %s returns the data/meta envelope", async (path) => {
    const response = await request(app.getHttpServer()).get(path).expect(200);
    expect(Array.isArray(response.body.data)).toBe(true);
    expect(response.body.meta).toMatchObject({
      page: expect.any(Number),
      limit: expect.any(Number),
      total: expect.any(Number),
      apiVersion: expect.any(String),
    });
    expect(response.headers["x-ratelimit-limit"]).toBeTruthy();
  });

  it("pagination parameters page through the envelope and invalid values are a 400", async () => {
    const page = await request(app.getHttpServer()).get("/api/v1/states?page=3&limit=20").expect(200);
    expect(page.body.meta.page).toBe(3);
    expect(page.body.meta.limit).toBe(20);
    expect(page.body.meta.offset).toBe(40);

    await request(app.getHttpServer()).get("/api/v1/states?page=0").expect(400);
    await request(app.getHttpServer()).get("/api/v1/states?limit=100000").expect(400);
    await request(app.getHttpServer()).get("/api/v1/contracts?order=sideways").expect(400);
  });

  it("unknown detail ids are a 404 with the error envelope, not an empty success", async () => {
    for (const path of [
      "/api/v1/states/no-such-state",
      "/api/v1/lgas/no-such-lga",
      "/api/v1/officials/no-such-official",
      "/api/v1/budget-lines/no-such-line",
      "/api/v1/contracts/no-such-contract",
      "/api/v1/projects/no-such-project",
      "/api/v1/institutions/no-such-institution",
    ]) {
      const response = await request(app.getHttpServer()).get(path).expect(404);
      expect(response.body).toHaveProperty("message");
    }
  });

  it("statistics and exports answer with empty published sets", async () => {
    const statistics = await request(app.getHttpServer()).get("/api/v1/statistics").expect(200);
    expect(statistics.body.data.trackedProjects).toBe(0);
    expect(statistics.body.data.coverage.contracts).toBe(0);
    expect(statistics.body.data.approvedBudgetTotal.value).toBeNull();

    const manifest = await request(app.getHttpServer()).get("/api/v1/exports").expect(200);
    expect(manifest.body.data).toBeTruthy();

    const csv = await request(app.getHttpServer()).get("/api/v1/exports/contracts.csv").expect(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("contract_amount");
  });

  it("search with no query returns empty groups, and submission validation rejects bad bodies", async () => {
    const search = await request(app.getHttpServer()).get("/api/v1/search").expect(200);
    expect(search.body.total).toBe(0);
    expect(search.body.groups).toEqual([]);

    await request(app.getHttpServer()).post("/api/v1/reports").send({ nonsense: true }).expect(400);
    await request(app.getHttpServer()).post("/api/v1/corrections").send({ nonsense: true }).expect(400);
  });

  it("moderation surface refuses anonymous callers with 401", async () => {
    await request(app.getHttpServer()).get("/admin/dashboard/queue?tab=PROJECT_REPORTS").expect(401);
    await request(app.getHttpServer()).post("/api/v1/search/reindex").send({}).expect(401);
    await request(app.getHttpServer()).get("/admin/audit-logs").expect(401);
    await request(app.getHttpServer()).get("/auth/sessions").expect(401);
  });

  it("moderation surface refuses under-privileged staff with 403", async () => {
    const headers = { Authorization: "Bearer low-priv-token" };
    await request(app.getHttpServer()).get("/admin/dashboard/queue?tab=PROJECT_REPORTS").set(headers).expect(403);
    await request(app.getHttpServer()).post("/api/v1/search/reindex").set(headers).send({}).expect(403);
    await request(app.getHttpServer()).get("/admin/audit-logs").set(headers).expect(403);
  });
});
