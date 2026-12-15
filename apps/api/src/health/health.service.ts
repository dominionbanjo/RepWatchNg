import { Inject, Injectable } from "@nestjs/common";
import { healthResponseSchema, type HealthResponse } from "@repwatch/shared";
import { HEALTH_CHECKERS, type HealthCheckers } from "./health-checkers";

/** Runs the four infrastructure checks and shapes the shared HealthResponse. */
@Injectable()
export class HealthService {
  constructor(@Inject(HEALTH_CHECKERS) private readonly checkers: HealthCheckers) {}

  async getHealth(): Promise<HealthResponse> {
    const [db, redis, meilisearch, s3] = await Promise.all([
      this.checkers.db(),
      this.checkers.redis(),
      this.checkers.meilisearch(),
      this.checkers.s3(),
    ]);
    const checks = { db, redis, meilisearch, s3 };
    const status = Object.values(checks).every((value) => value === "ok") ? "ok" : "degraded";
    // Parse guarantees the body matches the shared contract exactly.
    return healthResponseSchema.parse({ status, checks });
  }
}
