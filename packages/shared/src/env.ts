import { z } from "zod";

/**
 * Server environment schema for apps/api. Boot fails fast with a readable
 * Zod error when a required variable is missing or invalid (scaffold plan).
 * Shared here so web and api consume one definition; web code only ever
 * receives the NEXT_PUBLIC_* fragment at runtime.
 */
export const apiEnvSchema = z.object({
  DATABASE_URL: z
    .string({ required_error: "DATABASE_URL is required (see .env.example)" })
    .min(1, "DATABASE_URL is required (see .env.example)"),
  REDIS_URL: z
    .string({ required_error: "REDIS_URL is required (see .env.example)" })
    .min(1, "REDIS_URL is required (see .env.example)"),
  MEILISEARCH_URL: z.string().url("MEILISEARCH_URL must be a valid URL"),
  MEILI_MASTER_KEY: z
    .string({ required_error: "MEILI_MASTER_KEY is required" })
    .min(1, "MEILI_MASTER_KEY is required"),
  S3_ENDPOINT: z.string().url("S3_ENDPOINT must be a valid URL"),
  S3_REGION: z.string().min(1).default("us-east-1"),
  S3_ACCESS_KEY_ID: z
    .string({ required_error: "S3_ACCESS_KEY_ID is required" })
    .min(1, "S3_ACCESS_KEY_ID is required"),
  S3_SECRET_ACCESS_KEY: z
    .string({ required_error: "S3_SECRET_ACCESS_KEY is required" })
    .min(1, "S3_SECRET_ACCESS_KEY is required"),
  S3_SOURCE_DOCUMENTS_BUCKET: z.string().min(1).default("repwatch-source-documents"),
  S3_EVIDENCE_BUCKET: z.string().min(1).default("repwatch-evidence"),
  // Stage 3 identity: base64 or hex 32-byte key used to encrypt MFA TOTP
  // secrets at rest (AES-256-GCM). Optional here so older env files boot;
  // MFA enrolment fails with a readable error until it is set. Generate
  // with: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  AUTH_MFA_ENCRYPTION_KEY: z.string().min(1).optional(),
  AUTH_SESSION_TTL_HOURS: z.coerce.number().int().positive().default(12),
  PORT: z.coerce.number().int().positive().default(3001),
});
export type ApiEnv = z.infer<typeof apiEnvSchema>;

/** Parse and validate server env; throws a readable ZodError on failure. */
export function parseApiEnv(env: Record<string, string | undefined>): ApiEnv {
  const result = apiEnvSchema.safeParse(env);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid API environment configuration: ${issues}`);
  }
  return result.data;
}

/** Public web env fragment. Only NEXT_PUBLIC_* variables may reach the browser. */
export const webEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.string().url().default("http://localhost:3001"),
  NEXT_PUBLIC_MEILISEARCH_URL: z.string().url().optional(),
});
export type WebEnv = z.infer<typeof webEnvSchema>;
