/**
 * BullMQ queue names (single source of truth for web, api and worker).
 * Source Section 9.1 queue duties: imports, PDF extraction, data validation,
 * scheduled collection. The health queue exists for the scaffold worker proof.
 */
export const QUEUE_NAMES = {
  imports: "imports",
  pdfExtraction: "pdf-extraction",
  dataValidation: "data-validation",
  scheduledCollection: "scheduled-collection",
  health: "health",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

/** Job processed by the worker entrypoint to prove BullMQ wiring. */
export const HEALTH_PING_JOB = "health.ping" as const;

/**
 * Stage 13 scheduled collection: repeatable jobs on the
 * scheduled-collection queue, one per schedulable DataSource. The worker
 * turns each firing into a normal import run through the same pipeline.
 */
export const IMPORT_SCHEDULED_JOB = "ingestion.scheduled-run" as const;
