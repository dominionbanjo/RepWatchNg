import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Queue, Worker } from "bullmq";
import Redis from "ioredis";
import {
  HEALTH_PING_JOB,
  IMPORT_RUN_JOB,
  IMPORT_SCHEDULED_JOB,
  IMPORT_VALIDATE_JOB,
  QUEUE_NAMES,
  parseApiEnv,
} from "@repwatch/shared";
import { AppModule } from "./app.module";
import { PrismaService } from "./infrastructure/prisma.service";
import { ImportService } from "./modules/ingestion/import.service";
import {
  buildAlertPayload,
  resolveSchedule,
  schedulerIdFor,
  sendAlertWebhook,
} from "./modules/ingestion/schedule";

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
  const scheduledQueue = new Queue(QUEUE_NAMES.scheduledCollection, { connection });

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

  /**
   * Stage 13 scheduled collection: repeatable jobs per schedulable
   * DataSource (licence-recorded, active, with connector and base URL;
   * see schedule.ts). upsertJobScheduler makes restarts idempotent:
   * one scheduler per source slug, updated in place when its cron
   * changes. Each firing creates at most one import job (the service
   * applies the in-flight lock) and enqueues the normal run stage.
   */
  const scheduledWorker = new Worker(
    QUEUE_NAMES.scheduledCollection,
    async (job) => {
      if (job.name !== IMPORT_SCHEDULED_JOB) {
        logger.warn(`ignoring unknown job ${job.name} (${job.id}) on scheduled-collection queue`);
        return { ok: false };
      }
      const dataSourceSlug = String((job.data as { dataSourceSlug?: unknown })?.dataSourceSlug ?? "");
      if (!dataSourceSlug) throw new Error("scheduled job is missing dataSourceSlug");
      logger.log(`scheduled collection firing for source ${dataSourceSlug}`);
      return imports.createScheduledImportForSource(dataSourceSlug);
    },
    { connection },
  );

  for (const worker of [healthWorker, importsWorker, validationWorker, scheduledWorker]) {
    worker.on("completed", (job) => logger.log(`job ${job?.name} (${job?.id}) completed`));
    worker.on("failed", (job, error) => logger.error(`job ${job?.name} (${job?.id}) failed: ${error.message}`));
  }

  // Source-health alerting: a failed import stage posts to
  // ALERT_WEBHOOK_URL when configured. Fire-and-forget: alert delivery
  // problems log a warning and never fail the job a second time.
  importsWorker.on("failed", (job, error) => {
    const importJobId = String((job?.data as { importJobId?: unknown })?.importJobId ?? job?.id ?? "unknown");
    void sendAlertWebhook(
      buildAlertPayload({
        kind: "job_failed",
        sourceSlug: "imports-queue",
        message: `import job ${importJobId} failed: ${error.message}`,
        at: new Date(),
      }),
      env.ALERT_WEBHOOK_URL,
    ).then((sent) => {
      if (sent) logger.warn(`alert webhook notified for failed import ${importJobId}`);
    });
  });

  try {
    const prisma = app.get(PrismaService);
    const sources = await prisma.dataSource.findMany({
      where: { isActive: true },
      select: {
        slug: true,
        connectorKey: true,
        updateSchedule: true,
        collectionFrequency: true,
        licenceName: true,
        baseUrl: true,
        isActive: true,
      },
    });
    let registered = 0;
    for (const source of sources) {
      const schedule = resolveSchedule(source, env.INGESTION_SCHEDULE_TZ);
      if (!schedule) continue;
      await scheduledQueue.upsertJobScheduler(
        schedulerIdFor(source.slug),
        { pattern: schedule.cron, tz: schedule.timezone },
        { name: IMPORT_SCHEDULED_JOB, data: { dataSourceSlug: source.slug } },
      );
      registered += 1;
      logger.log(
        `scheduled collection: ${source.slug} on cron "${schedule.cron}" (${schedule.timezone}, ${schedule.basis})`,
      );
    }
    logger.log(`registered ${registered} scheduled collection job(s) from ${sources.length} active source(s)`);
  } catch (error) {
    logger.error(
      `scheduled collection registration failed (scheduled runs stay off until the next restart): ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const ping = await healthQueue.add(
    HEALTH_PING_JOB,
    { enqueuedAt: new Date().toISOString() },
    { jobId: `boot-ping-${Date.now()}` },
  );
  logger.log(`enqueued ${HEALTH_PING_JOB} job ${ping.id} on queue ${QUEUE_NAMES.health}`);

  const shutdown = async (signal: string): Promise<void> => {
    logger.log(`received ${signal}, shutting down`);
    await Promise.all([healthWorker.close(), importsWorker.close(), validationWorker.close(), scheduledWorker.close()]);
    await healthQueue.close();
    await scheduledQueue.close();
    await app.close();
    connection.disconnect();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

void bootstrap();
