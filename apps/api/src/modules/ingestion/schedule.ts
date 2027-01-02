/**
 * Stage 13 scheduled collection: pure schedule derivation, source
 * health aggregation and alert payloads. Kept free of Nest, Prisma and
 * BullMQ so the rules are unit-testable without infrastructure; the
 * worker and ImportService wire these decisions to real queues, jobs
 * and HTTP webhooks.
 *
 * Licence gate (blueprint 07): a source is only scheduled when its
 * licence check is recorded (licenceName present). Sources without a
 * recorded licence stay manual-trigger only, exactly as the connector
 * comments have always promised.
 */

export interface SchedulableDataSource {
  slug: string;
  connectorKey?: string | null;
  updateSchedule?: string | null;
  collectionFrequency?: string | null;
  licenceName?: string | null;
  baseUrl?: string | null;
  isActive?: boolean;
}

export interface ResolvedSchedule {
  cron: string;
  timezone: string;
  basis: "updateSchedule" | "collectionFrequency";
  frequencyLabel: string;
}

const CRON_FIELD = /^[\d*,\-/]+$/;
const NAMED_CRON = /^(@daily|@weekly|@monthly)$/;

export function isCronExpression(value: string): boolean {
  const trimmed = value.trim();
  if (NAMED_CRON.test(trimmed)) return true;
  const fields = trimmed.split(/\s+/);
  return fields.length === 5 && fields.every((field) => CRON_FIELD.test(field));
}

const FREQUENCY_CRONS: Record<string, { cron: string; label: string }> = {
  daily: { cron: "17 3 * * *", label: "daily at 03:17" },
  weekly: { cron: "23 3 * * 1", label: "weekly on Monday at 03:23" },
  monthly: { cron: "37 3 1 * *", label: "monthly on day 1 at 03:37" },
  quarterly: { cron: "41 3 1 1,4,7,10 *", label: "quarterly on day 1 at 03:41" },
};

/**
 * Decide whether a DataSource runs on a schedule, and when.
 * Precedence: explicit 5-field cron (or @daily/@weekly/@monthly) in
 * updateSchedule, then a named collectionFrequency. Anything else
 * (manual, null, unparseable) means no automatic runs.
 */
export function resolveSchedule(
  source: SchedulableDataSource,
  timezone: string = process.env.INGESTION_SCHEDULE_TZ || "Africa/Lagos",
): ResolvedSchedule | null {
  if (source.isActive === false) return null;
  if (!source.connectorKey) return null;
  if (!source.licenceName || source.licenceName.trim().length === 0) return null;
  if (!source.baseUrl || source.baseUrl.trim().length === 0) return null;

  const explicit = (source.updateSchedule ?? "").trim();
  if (explicit && isCronExpression(explicit)) {
    return { cron: explicit, timezone, basis: "updateSchedule", frequencyLabel: explicit };
  }
  const frequency = (source.collectionFrequency ?? "").trim().toLowerCase();
  const named = FREQUENCY_CRONS[frequency];
  if (named) {
    return { cron: named.cron, timezone, basis: "collectionFrequency", frequencyLabel: named.label };
  }
  return null;
}

/** Deterministic BullMQ scheduler id per source (upserts, never duplicates). */
export function schedulerIdFor(slug: string): string {
  return `scheduled-${slug}`;
}

export interface SourceJobOutcome {
  status: string;
  createdAt: Date;
  finishedAt?: Date | null;
  errorSummary?: string | null;
}

export interface SourceHealthEntry {
  slug: string;
  name: string;
  connectorKey: string | null;
  schedule: ResolvedSchedule | null;
  lastJobAt: string | null;
  lastStatus: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
  freshnessHours: number | null;
  stale: boolean;
  successCount: number;
  failureCount: number;
}

const SUCCESS_STATUSES = new Set(["COMPLETED", "PARTIAL"]);

/**
 * Aggregate per-source health from recent import jobs. A source is
 * stale when it has never succeeded or its last success is older than
 * the stale threshold. Failures never manufacture freshness: the last
 * good snapshot stays authoritative, which is also what the freshness
 * figure measures.
 */
export function buildSourceHealth(
  sources: Array<{
    slug: string;
    name: string;
    connectorKey?: string | null;
    updateSchedule?: string | null;
    collectionFrequency?: string | null;
    licenceName?: string | null;
    baseUrl?: string | null;
    isActive?: boolean;
    jobs: SourceJobOutcome[];
  }>,
  now: Date = new Date(),
  staleHours = 48,
): SourceHealthEntry[] {
  return sources.map((source) => {
    const jobs = [...source.jobs].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const successes = jobs.filter((job) => SUCCESS_STATUSES.has(job.status));
    const failures = jobs.filter((job) => job.status === "FAILED");
    const lastSuccess = successes[0] ?? null;
    const lastFailure = failures[0] ?? null;
    const successAt = lastSuccess ? (lastSuccess.finishedAt ?? lastSuccess.createdAt) : null;
    const freshnessHours = successAt
      ? Math.round(((now.getTime() - successAt.getTime()) / 3_600_000) * 10) / 10
      : null;
    return {
      slug: source.slug,
      name: source.name,
      connectorKey: source.connectorKey ?? null,
      schedule: resolveSchedule(source),
      lastJobAt: jobs[0]?.createdAt.toISOString() ?? null,
      lastStatus: jobs[0]?.status ?? null,
      lastSuccessAt: successAt?.toISOString() ?? null,
      lastFailureAt: lastFailure ? (lastFailure.finishedAt ?? lastFailure.createdAt).toISOString() : null,
      lastError: lastFailure?.errorSummary ?? null,
      freshnessHours,
      stale: freshnessHours === null || freshnessHours > staleHours,
      successCount: successes.length,
      failureCount: failures.length,
    };
  });
}

export interface SourceAlertEvent {
  kind: "scheduled_run_failed" | "source_stale" | "job_failed";
  sourceSlug: string;
  message: string;
  at: Date;
}

/** JSON body POSTed to ALERT_WEBHOOK_URL (Slack/Discord/generic receivers accept this shape or ignore it). */
export function buildAlertPayload(event: SourceAlertEvent): Record<string, unknown> {
  const text = `[RepWatch NG] ${event.kind} for source ${event.sourceSlug}: ${event.message}`;
  return {
    text,
    kind: event.kind,
    sourceSlug: event.sourceSlug,
    message: event.message,
    at: event.at.toISOString(),
    service: "repwatch-ng",
  };
}

/**
 * Fire-and-forget alert delivery. No-op without a configured webhook.
 * Delivery failures are logged by the caller, never thrown into the
 * import path: an alert outage must not break collection.
 */
export async function sendAlertWebhook(
  payload: Record<string, unknown>,
  webhookUrl: string | undefined,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 5000,
): Promise<boolean> {
  if (!webhookUrl) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
