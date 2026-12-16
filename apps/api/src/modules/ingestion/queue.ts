import { Injectable } from "@nestjs/common";
import { Queue } from "bullmq";
import Redis from "ioredis";
import {
  IMPORT_RUN_JOB,
  IMPORT_VALIDATE_JOB,
  QUEUE_NAMES,
  parseApiEnv,
} from "@repwatch/shared";

/** Injection token for the ingestion queue (BullMQ in production, fake in tests). */
export const INGESTION_QUEUE = "INGESTION_QUEUE";

export interface IngestionQueue {
  enqueueRun(importJobId: string): Promise<void>;
  enqueueValidate(importJobId: string): Promise<void>;
}

/**
 * BullMQ producer for the two ingestion stages. Stage one (fetch, raw
 * snapshot, parse) runs on the imports queue. Stage two (normalise,
 * validate, duplicate detection, review staging) runs on the
 * data-validation queue. Queue names come from @repwatch/shared.
 */
@Injectable()
export class BullMqIngestionQueue implements IngestionQueue {
  private connection: Redis | null = null;
  private queues: Map<string, Queue> = new Map();

  private ensureQueue(name: string): Queue {
    if (!this.connection) {
      const env = parseApiEnv(process.env);
      this.connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    }
    let queue = this.queues.get(name);
    if (!queue) {
      queue = new Queue(name, { connection: this.connection });
      this.queues.set(name, queue);
    }
    return queue;
  }

  async enqueueRun(importJobId: string): Promise<void> {
    await this.ensureQueue(QUEUE_NAMES.imports).add(
      IMPORT_RUN_JOB,
      { importJobId },
      { jobId: importJobId },
    );
  }

  async enqueueValidate(importJobId: string): Promise<void> {
    await this.ensureQueue(QUEUE_NAMES.dataValidation).add(
      IMPORT_VALIDATE_JOB,
      { importJobId },
      { jobId: `validate-${importJobId}` },
    );
  }
}

/** Capturing queue for unit tests and the verification script. */
export class MemoryIngestionQueue implements IngestionQueue {
  readonly runs: string[] = [];
  readonly validations: string[] = [];

  async enqueueRun(importJobId: string): Promise<void> {
    this.runs.push(importJobId);
  }

  async enqueueValidate(importJobId: string): Promise<void> {
    this.validations.push(importJobId);
  }
}
