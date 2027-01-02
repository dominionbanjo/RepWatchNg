import { HeadBucketCommand, S3Client } from "@aws-sdk/client-s3";
import type { HealthCheckStatus } from "@repwatch/shared";
import Redis from "ioredis";
import type { ApiEnv } from "@repwatch/shared";
import { PrismaService } from "../infrastructure/prisma.service";

/** Infrastructure check functions. Stubbed in tests so the suite runs without Docker. */
export interface HealthCheckers {
  db: () => Promise<HealthCheckStatus>;
  redis: () => Promise<HealthCheckStatus>;
  meilisearch: () => Promise<HealthCheckStatus>;
  s3: () => Promise<HealthCheckStatus>;
}

export const HEALTH_CHECKERS = "HEALTH_CHECKERS";

function okOrError(run: () => Promise<unknown>): Promise<HealthCheckStatus> {
  return run().then(
    () => "ok" as const,
    () => "error" as const,
  );
}

/** Real checkers against the Compose services (db, redis, meilisearch, s3). */
export function createHealthCheckers(prisma: PrismaService, env: ApiEnv): HealthCheckers {
  const redis = new Redis(env.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
  const s3 = new S3Client({
    region: env.S3_REGION,
    endpoint: env.S3_ENDPOINT,
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    },
    forcePathStyle: true,
  });

  return {
    db: () =>
      okOrError(async () => {
        await prisma.$queryRaw`SELECT 1`;
      }),
    redis: () =>
      okOrError(async () => {
        const pong = await redis.ping();
        if (pong !== "PONG") throw new Error(`Unexpected Redis ping reply: ${pong}`);
      }),
    meilisearch: () =>
      okOrError(async () => {
        const res = await fetch(`${env.MEILISEARCH_URL}/health`, {
          headers: { Authorization: `Bearer ${env.MEILI_MASTER_KEY}` },
        });
        if (!res.ok) throw new Error(`Meilisearch health returned ${res.status}`);
      }),
    s3: () =>
      okOrError(async () => {
        await s3.send(new HeadBucketCommand({ Bucket: env.S3_SOURCE_DOCUMENTS_BUCKET }));
      }),
  };
}
