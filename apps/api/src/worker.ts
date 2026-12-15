import { Queue, Worker } from "bullmq";
import Redis from "ioredis";
import { HEALTH_PING_JOB, QUEUE_NAMES, parseApiEnv } from "@repwatch/shared";

/**
 * Worker entrypoint (same image as the API, different command).
 * Scaffold scope: proves BullMQ wiring by processing a health.ping job.
 * Ingestion processors (imports, pdf-extraction, data-validation,
 * scheduled-collection) are Stage 4 tasks; queue names already exist in
 * @repwatch/shared.
 */
async function bootstrap(): Promise<void> {
  let env;
  try {
    env = parseApiEnv(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
  const queue = new Queue(QUEUE_NAMES.health, { connection });

  const worker = new Worker(
    QUEUE_NAMES.health,
    async (job) => {
      if (job.name === HEALTH_PING_JOB) {
        const at = new Date().toISOString();
        console.log(`[worker] ${HEALTH_PING_JOB} processing job ${job.id} at ${at}`);
        return { ok: true, at };
      }
      console.log(`[worker] ignoring unknown job ${job.name} (${job.id}) on health queue`);
      return { ok: false };
    },
    { connection },
  );

  worker.on("completed", (job) => {
    console.log(`[worker] ${HEALTH_PING_JOB} completed job ${job?.id}`);
  });
  worker.on("failed", (job, error) => {
    console.error(`[worker] job ${job?.id} failed: ${error.message}`);
  });

  // Self-proof on every worker boot: enqueue one ping and let this same
  // worker complete it, so `docker compose logs worker` evidences the flow.
  const ping = await queue.add(
    HEALTH_PING_JOB,
    { enqueuedAt: new Date().toISOString() },
    { jobId: `boot-ping-${Date.now()}` },
  );
  console.log(`[worker] enqueued ${HEALTH_PING_JOB} job ${ping.id} on queue ${QUEUE_NAMES.health}`);

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[worker] received ${signal}, shutting down`);
    await worker.close();
    await queue.close();
    connection.disconnect();
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

void bootstrap();
