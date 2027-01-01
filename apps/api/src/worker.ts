import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Queue, Worker } from "bullmq";
import Redis from "ioredis";
import {
  HEALTH_PING_JOB,
  IMPORT_RUN_JOB,
  IMPORT_VALIDATE_JOB,
  QUEUE_NAMES,
  parseApiEnv,
} from "@repwatch/shared";
import { AppModule } from "./app.module";
import { ImportService } from "./modules/ingestion/import.service";

/**
 * Worker entrypoint (same image as the API, different command).
 *
 * Hosts the BullMQ processors: the scaffold health ping proof, plus the
 * Stage 4 ingestion stages. The imports queue job snapshots and parses,
 * then enqueues validation on the data-validation queue, which
 * normalises, validates, deduplicates and stages rows for review.
 * Scheduled collection and PDF-heavy extraction keep their queue names
 * for the processors that follow; PDF text extraction for the current
 * connectors runs inside the imports job.
 */
async function bootstrap(): Promise<void> {
  const logger = new Logger("Worker");
  let env;
  try {
    env = parseApiEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  const imports = app.get(ImportService);

  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const healthQueue = new Queue(QUEUE_NAMES.health, { connection });

  const healthWorker = new Worker(
    QUEUE_NAMES.health,
    async (job) => {
      if (job.name === HEALTH_PING_JOB) {
        const at = new Date().toISOString();
        logger.log(`${HEALTH_PING_JOB} processing job ${job.id} at ${at}`);
        return { ok: true, at };
      }
      logger.log(`ignoring unknown job ${job.name} (${job.id}) on health queue`);
      return { ok: false };
    },
    { connection },
  );

  const importsWorker = new Worker(
    QUEUE_NAMES.imports,
    async (job) => {
      if (job.name !== IMPORT_RUN_JOB) {
        logger.warn(`ignoring unknown job ${job.name} (${job.id}) on imports queue`);
        return { ok: false };
      }
      const importJobId = String((job.data as { importJobId?: unknown })?.importJobId ?? "");
      if (!importJobId) throw new Error("imports job is missing importJobId");
      logger.log(`ingestion stage 1 (snapshot and parse) for import ${importJobId}`);
      return imports.processImportJob(importJobId);
    },
    { connection },
  );

  const validationWorker = new Worker(
    QUEUE_NAMES.dataValidation,
    async (job) => {
      if (job.name !== IMPORT_VALIDATE_JOB) {
        logger.warn(`ignoring unknown job ${job.name} (${job.id}) on data-validation queue`);
        return { ok: false };
      }
      const importJobId = String((job.data as { importJobId?: unknown })?.importJobId ?? "");
      if (!importJobId) throw new Error("validation job is missing importJobId");
      logger.log(`ingestion stage 2 (normalise, validate, review staging) for import ${importJobId}`);
      return imports.processValidationJob(importJobId);
    },
    { connection },
  );

  for (const worker of [healthWorker, importsWorker, validationWorker]) {
    worker.on("completed", (job) => logger.log(`job ${job?.name} (${job?.id}) completed`));
    worker.on("failed", (job, error) => logger.error(`job ${job?.name} (${job?.id}) failed: ${error.message}`));
  }

  const ping = await healthQueue.add(
    HEALTH_PING_JOB,
    { enqueuedAt: new Date().toISOString() },
    { jobId: `boot-ping-${Date.now()}` },
  );
  logger.log(`enqueued ${HEALTH_PING_JOB} job ${ping.id} on queue ${QUEUE_NAMES.health}`);

  const shutdown = async (signal: string): Promise<void> => {
    logger.log(`received ${signal}, shutting down`);
    await Promise.all([healthWorker.close(), importsWorker.close(), validationWorker.close()]);
    await healthQueue.close();
    await app.close();
    connection.disconnect();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

void bootstrap();
