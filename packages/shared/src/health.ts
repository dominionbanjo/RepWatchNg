import { z } from "zod";

/** Single dependency check result used by the API health endpoint. */
export const healthCheckSchema = z.enum(["ok", "error"]);
export type HealthCheckStatus = z.infer<typeof healthCheckSchema>;

/** Shared health response contract for GET /health on the API (consumed by web and api). */
export const healthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  checks: z.object({
    db: healthCheckSchema,
    redis: healthCheckSchema,
    meilisearch: healthCheckSchema,
    s3: healthCheckSchema,
  }),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** Web scaffold health route response (apps/web GET /api/health). */
export const webHealthResponseSchema = z.object({
  status: z.literal("ok"),
});
export type WebHealthResponse = z.infer<typeof webHealthResponseSchema>;
