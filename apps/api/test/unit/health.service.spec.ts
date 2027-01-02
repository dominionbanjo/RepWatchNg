import { healthResponseSchema } from "@repwatch/shared";
import { HealthService } from "../../src/health/health.service";
import type { HealthCheckers } from "../../src/health/health-checkers";

const ok: HealthCheckers = {
  db: async () => "ok",
  redis: async () => "ok",
  meilisearch: async () => "ok",
  s3: async () => "ok",
};

describe("HealthService", () => {
  it("reports ok when every infrastructure check passes", async () => {
    const service = new HealthService(ok);
    const result = await service.getHealth();
    expect(result.status).toBe("ok");
    expect(result.checks).toEqual({ db: "ok", redis: "ok", meilisearch: "ok", s3: "ok" });
    expect(() => healthResponseSchema.parse(result)).not.toThrow();
  });

  it("degrades but still responds when a dependency fails", async () => {
    const service = new HealthService({
      ...ok,
      redis: async () => "error",
    });
    const result = await service.getHealth();
    expect(result.status).toBe("degraded");
    expect(result.checks.redis).toBe("error");
    expect(result.checks.db).toBe("ok");
  });
});
