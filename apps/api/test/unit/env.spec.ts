import { parseApiEnv } from "@repwatch/shared";

const validEnv = {
  DATABASE_URL: "postgresql://repwatch:secret@db:5432/repwatch",
  REDIS_URL: "redis://redis:6379",
  MEILISEARCH_URL: "http://meilisearch:7700",
  MEILI_MASTER_KEY: "test-master-key",
  S3_ENDPOINT: "http://minio:9000",
  S3_ACCESS_KEY_ID: "test-access",
  S3_SECRET_ACCESS_KEY: "test-secret",
} as NodeJS.ProcessEnv;

describe("parseApiEnv (fail-fast boot validation)", () => {
  it("accepts a complete valid environment", () => {
    const env = parseApiEnv(validEnv);
    expect(env.PORT).toBe(3001);
    expect(env.S3_SOURCE_DOCUMENTS_BUCKET).toBe("repwatch-source-documents");
  });

  it("fails with a clear error when a required variable is missing", () => {
    const incomplete = { ...validEnv };
    delete incomplete.DATABASE_URL;
    expect(() => parseApiEnv(incomplete)).toThrow(/DATABASE_URL is required/);
  });

  it("fails when a URL variable is invalid", () => {
    expect(() => parseApiEnv({ ...validEnv, MEILISEARCH_URL: "not-a-url" })).toThrow(
      /MEILISEARCH_URL must be a valid URL/,
    );
  });
});
