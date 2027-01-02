import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { healthResponseSchema } from "@repwatch/shared";
import request from "supertest";
import { AppModule } from "../../src/app.module";
import { HEALTH_CHECKERS, type HealthCheckers } from "../../src/health/health-checkers";
import { PrismaService } from "../../src/infrastructure/prisma.service";

/**
 * E2E boots the real Nest app and asserts GET /health without Docker:
 * Prisma and the infrastructure checkers are stubbed.
 */
const stubCheckers: HealthCheckers = {
  db: async () => "ok",
  redis: async () => "ok",
  meilisearch: async () => "ok",
  s3: async () => "ok",
};

describe("GET /health (e2e, infra stubbed)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        $connect: async () => undefined,
        $disconnect: async () => undefined,
        $queryRaw: async () => [{ "?column?": 1 }],
      })
      .overrideProvider(HEALTH_CHECKERS)
      .useValue(stubCheckers)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("returns 200 matching the shared HealthResponseSchema", async () => {
    const response = await request(app.getHttpServer()).get("/health").expect(200);
    const parsed = healthResponseSchema.parse(response.body);
    expect(parsed.status).toBe("ok");
    expect(parsed.checks).toEqual({ db: "ok", redis: "ok", meilisearch: "ok", s3: "ok" });
  });
});
