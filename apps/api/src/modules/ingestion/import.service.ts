import { Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { CreateImportBody, NormalisedProvenance } from "@repwatch/shared";
import { stateSourceConfigBySlug } from "@repwatch/shared";
import { createHash } from "node:crypto";
import { PrismaService } from "../../infrastructure/prisma.service";
import { AuditService } from "../identity/audit.service";
import type { AuthPrincipal, RequestMeta } from "../identity/identity.types";
import { connectorByKey } from "./registry";
import { buildSourceHealth, resolveSchedule } from "./schedule";
import { fingerprintForRecord, runPipeline, type ExistingPublishedRecord } from "./pipeline";
import { INGESTION_QUEUE, type IngestionQueue } from "./queue";
import { RAW_STORAGE, type RawStorage } from "./storage";
import { sha256Hex } from "../provenance/provenance";
import { slugify } from "./values";

export const INGESTION_TRANSFORM_VERSION = "ingestion-v1";

interface PendingPayload {
  contentBase64?: string;
  records?: Array<Record<string, unknown>>;
  sourceUrl?: string | null;
}

/**
 * Import job lifecycle (blueprint 05 section 5 and 08 section 7).
 *
 * Stage one (processImportJob) snapshots raw bytes to object storage,
 * writes the immutable SourceSnapshot and SourceRecord rows, parses with
 * the connector fetch step and stages RECEIVED import rows. Stage two
 * (processValidationJob) normalises, validates, detects duplicates and
 * routes rows into the moderator review queue. The API only enqueues;
 * the worker runs both stages as BullMQ jobs.
 */
@Injectable()
export class ImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(RAW_STORAGE) private readonly storage: RawStorage,
    @Inject(INGESTION_QUEUE) private readonly queue: IngestionQueue,
  ) {}

  async createImport(actor: AuthPrincipal, body: CreateImportBody, meta: RequestMeta) {
    const connector = connectorByKey(body.connectorKey);
    const dataSource = await this.ensureDataSource(body.dataSourceSlug ?? defaultSlugFor(body.connectorKey), connector.sourceName);
    const payload: PendingPayload = {
      contentBase64: body.contentBase64,
      records: body.records,
      sourceUrl: body.sourceUrl ?? null,
    };
    const job = await this.prisma.$transaction(async (tx) => {
      const row = await tx.importJob.create({
        data: {
          dataSourceId: dataSource.id,
          connectorKey: body.connectorKey,
          extractionMethod: connector.extractionMethod,
          sourceUrl: body.sourceUrl ?? null,
          documentTitle: body.documentTitle ?? null,
          publicationDate: body.publicationDate ? new Date(body.publicationDate) : null,
          reportingPeriodStart: body.reportingPeriodStart ? new Date(body.reportingPeriodStart) : null,
          reportingPeriodEnd: body.reportingPeriodEnd ? new Date(body.reportingPeriodEnd) : null,
          status: "QUEUED",
          importedById: actor.id,
          transformVersion: INGESTION_TRANSFORM_VERSION,
          counts: {
            pendingPayload: payload,
            expectedCount: body.expectedCount ?? null,
          } as unknown as Prisma.InputJsonValue,
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "import.created",
          resourceType: "ImportJob",
          resourceId: row.id,
          previousValue: null,
          newValue: { connectorKey: body.connectorKey, dataSourceId: dataSource.id, sourceUrl: body.sourceUrl ?? null },
          reason: "import job created",
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return row;
    });
    await this.queue.enqueueRun(job.id);
    return { id: job.id, status: job.status, connectorKey: job.connectorKey, enqueued: true };
  }

  /**
   * Stage 13 scheduled collection entry point, called by the worker
   * when a repeatable job fires. Idempotency: if a job for the same
   * source and connector is already in flight (QUEUED, RUNNING or
   * PARSED within the last 2 hours), or any job for the pair was
   * created in the last 10 minutes, the firing is skipped instead of
   * double-importing. Only licence-recorded, active sources with a
   * base URL are scheduled (see schedule.ts resolveSchedule).
   */
  async createScheduledImportForSource(dataSourceSlug: string) {
    const dataSource = await this.prisma.dataSource.findUnique({ where: { slug: dataSourceSlug } });
    if (!dataSource) return { created: false, reason: "source_not_found" as const };
    const schedule = resolveSchedule(dataSource);
    if (!schedule || !dataSource.connectorKey) {
      return { created: false, reason: "not_schedulable" as const };
    }
    const connector = connectorByKey(dataSource.connectorKey);
    const now = new Date();
    const inFlight = await this.prisma.importJob.findFirst({
      where: {
        dataSourceId: dataSource.id,
        connectorKey: dataSource.connectorKey,
        OR: [
          {
            status: { in: ["QUEUED", "RUNNING", "PARSED"] },
            createdAt: { gt: new Date(now.getTime() - 2 * 60 * 60 * 1000) },
          },
          { createdAt: { gt: new Date(now.getTime() - 10 * 60 * 1000) } },
        ],
      },
      orderBy: { createdAt: "desc" },
    });
    if (inFlight) {
      return { created: false, reason: "already_in_flight" as const, importJobId: inFlight.id };
    }
    const job = await this.prisma.importJob.create({
      data: {
        dataSourceId: dataSource.id,
        connectorKey: dataSource.connectorKey,
        extractionMethod: connector.extractionMethod,
        sourceUrl: dataSource.baseUrl,
        status: "QUEUED",
        importedById: null,
        transformVersion: INGESTION_TRANSFORM_VERSION,
        counts: {
          pendingPayload: { sourceUrl: dataSource.baseUrl },
          scheduled: true,
          scheduleBasis: schedule.basis,
          scheduleCron: schedule.cron,
          scheduleTimezone: schedule.timezone,
        } as unknown as Prisma.InputJsonValue,
      },
    });
    await this.audit.record({
      actorId: null,
      action: "import.scheduled_created",
      resourceType: "ImportJob",
      resourceId: job.id,
      previousValue: null,
      newValue: {
        connectorKey: dataSource.connectorKey,
        dataSourceId: dataSource.id,
        sourceSlug: dataSource.slug,
        cron: schedule.cron,
        timezone: schedule.timezone,
      },
      reason: "scheduled collection firing",
    });
    await this.queue.enqueueRun(job.id);
    return { created: true, importJobId: job.id };
  }

  /**
   * Stage 13 source health: per-source last success/failure, freshness
   * against SOURCE_HEALTH_STALE_HOURS, and the resolved schedule.
   * Failed runs preserve the last good snapshot by construction (the
   * pipeline only writes snapshots for fetched content), so freshness
   * always measures the last success.
   */
  async listSourceHealth() {
    const staleHoursRaw = Number(process.env.SOURCE_HEALTH_STALE_HOURS);
    const staleHours = Number.isFinite(staleHoursRaw) && staleHoursRaw > 0 ? staleHoursRaw : 48;
    const [sources, jobs] = await Promise.all([
      this.prisma.dataSource.findMany({
        select: {
          id: true,
          slug: true,
          name: true,
          connectorKey: true,
          updateSchedule: true,
          collectionFrequency: true,
          licenceName: true,
          baseUrl: true,
          isActive: true,
        },
        orderBy: { slug: "asc" },
      }),
      this.prisma.importJob.findMany({
        orderBy: { createdAt: "desc" },
        take: 1000,
        select: { dataSourceId: true, status: true, createdAt: true, finishedAt: true, errorSummary: true },
      }),
    ]);
    const jobsBySource = new Map<string, typeof jobs>();
    for (const job of jobs) {
      const list = jobsBySource.get(job.dataSourceId) ?? [];
      list.push(job);
      jobsBySource.set(job.dataSourceId, list);
    }
    const slugById = new Map(sources.map((row) => [row.id, row.slug]));
    const jobsBySlug = new Map<string, typeof jobs>();
    for (const [id, list] of jobsBySource) {
      const slug = slugById.get(id);
      if (slug) jobsBySlug.set(slug, list);
    }
    return buildSourceHealth(
      sources.map((source) => ({ ...source, jobs: jobsBySlug.get(source.slug) ?? [] })),
      new Date(),
      staleHours,
    );
  }

  async ensureDataSource(slug: string, fallbackName: string) {
    const existing = await this.prisma.dataSource.findUnique({ where: { slug } });
    if (existing) return existing;
    // State expansion (Stage 12): a configured state source slug creates
    // its DataSource row from the config, licence note and update schedule
    // included, so onboarding a state needs no code change here.
    const stateConfig = stateSourceConfigBySlug(slug);
    if (stateConfig) {
      return this.prisma.dataSource.create({
        data: {
          slug: stateConfig.slug,
          name: stateConfig.sourceName,
          publisherName: stateConfig.publisherName,
          sourceType: stateConfig.dataset === "state-contracts" ? "downloads" : "documents",
          baseUrl: stateConfig.baseUrl,
          licenceName: stateConfig.licenceName,
          termsNotes: stateConfig.licenceNote,
          updateSchedule: stateConfig.updateSchedule,
          coverageNotes: `${stateConfig.coverageNote} ${stateConfig.licenceNote}`,
        },
      });
    }
    const publisherName = slug === "bpp-nocopo"
      ? "Bureau of Public Procurement"
      : slug === "budget-office"
        ? "Budget Office of the Federation"
        : slug === "nbs-faac"
          ? "National Bureau of Statistics"
          : slug === "oagf-faac"
            ? "Office of the Accountant-General of the Federation"
            : slug === "lga-portal"
              ? "Local Governance Accountability Portal"
              : slug === "inec-nass-officials"
                ? "INEC, National Assembly and state records"
                : fallbackName;
    return this.prisma.dataSource.create({
      data: {
        slug,
        name: fallbackName,
        publisherName,
        sourceType: slug === "bpp-nocopo" ? "downloads" : slug === "budget-office" ? "documents" : "manual",
        coverageNotes:
          "Licence and redistribution check is recorded per source before live scheduled fetching is enabled (docs/blueprint/07-connectors.md). This source accepts operator supplied downloads and URLs through the same review gated pipeline.",
      },
    });
  }

  async listImports(query: { status?: string; connectorKey?: string; limit?: number; offset?: number }) {
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const offset = Math.max(query.offset ?? 0, 0);
    const jobs = await this.prisma.importJob.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.connectorKey ? { connectorKey: query.connectorKey } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
      include: { _count: { select: { rows: true, reviewItems: true } } },
    });
    return jobs.map((job) => this.publicJob(job));
  }

  async getImport(id: string) {
    const job = await this.prisma.importJob.findUnique({
      where: { id },
      include: { _count: { select: { rows: true, reviewItems: true } } },
    });
    if (!job) throw new NotFoundException("import job not found");
    return this.publicJob(job);
  }

  async listRows(importJobId: string, query: { status?: string; limit?: number; offset?: number }) {
    const job = await this.prisma.importJob.findUnique({ where: { id: importJobId } });
    if (!job) throw new NotFoundException("import job not found");
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 500);
    const offset = Math.max(query.offset ?? 0, 0);
    return this.prisma.importRow.findMany({
      where: {
        importJobId,
        ...(query.status ? { status: query.status as never } : {}),
      },
      orderBy: { rowNumber: "asc" },
      take: limit,
      skip: offset,
    });
  }

  async coverage(connectorKey?: string) {
    const jobs = await this.prisma.importJob.findMany({
      where: connectorKey ? { connectorKey } : {},
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const summaries = jobs.map((job) => extractCoverage(job.counts));
    const byYear: Record<string, number> = {};
    const byInstitution: Record<string, number> = {};
    let fetched = 0;
    let failed = 0;
    let duplicates = 0;
    let periodStart: string | null = null;
    let periodEnd: string | null = null;
    for (const summary of summaries) {
      const coverage = summary?.coverage;
      if (!coverage) continue;
      fetched += coverage.fetched;
      failed += coverage.failed;
      duplicates += coverage.duplicates;
      for (const [year, count] of Object.entries(coverage.years)) byYear[year] = (byYear[year] ?? 0) + count;
      for (const [name, count] of Object.entries(coverage.byInstitution)) byInstitution[name] = (byInstitution[name] ?? 0) + count;
      if (coverage.periodStart && (!periodStart || coverage.periodStart < periodStart)) periodStart = coverage.periodStart;
      if (coverage.periodEnd && (!periodEnd || coverage.periodEnd > periodEnd)) periodEnd = coverage.periodEnd;
    }
    return {
      jobs: summaries.length,
      fetched,
      failed,
      duplicates,
      period: { start: periodStart, end: periodEnd },
      years: byYear,
      byInstitution,
      note: "Counts cover the listed jobs only. A job is complete only when its published expected count was met with no failures, so a partial import never looks complete.",
      jobsDetail: jobs.map((job) => ({ id: job.id, connectorKey: job.connectorKey, status: job.status, coverage: extractCoverage(job.counts)?.coverage ?? null })),
    };
  }

  /** Stage one: snapshot first, parse second. */
  async processImportJob(importJobId: string) {
    const job = await this.prisma.importJob.findUnique({ where: { id: importJobId } });
    if (!job) throw new NotFoundException("import job not found");
    if (job.status === "COMPLETED" || job.status === "PARTIAL") return this.getImport(importJobId);

    await this.prisma.importJob.update({ where: { id: importJobId }, data: { status: "RUNNING", startedAt: new Date() } });

    try {
      const stored = extractPending(job.counts);
      const connector = connectorByKey(job.connectorKey);
      const content = stored.contentBase64 ? Buffer.from(stored.contentBase64, "base64") : null;
      const rawRecords = await connector.fetch({
        sourceUrl: job.sourceUrl,
        content,
        payload: stored.records ?? null,
      });

      // Snapshot the raw bytes (or the serialised payload for inline runs)
      // before any normalised row exists.
      const snapshotBytes = content ?? Buffer.from(JSON.stringify(stored.records ?? rawRecords), "utf8");
      const contentHash = sha256Hex(snapshotBytes);
      const documentName = documentNameFor(job);
      const mimeType = content
        ? mimeForContent(content, job.connectorKey)
        : "application/json";
      const { storageKey } = await this.storage.putRaw({ bytes: snapshotBytes, contentHash, mimeType, documentName });

      await this.prisma.$transaction(async (tx) => {
        const snapshot = await tx.sourceSnapshot.upsert({
          where: { dataSourceId_contentHash: { dataSourceId: job.dataSourceId, contentHash } },
          update: {},
          create: {
            importJobId: job.id,
            dataSourceId: job.dataSourceId,
            sourceUrl: job.sourceUrl,
            documentName,
            storageKey,
            mimeType,
            byteSize: snapshotBytes.length,
            contentHash,
            publishingInstitutionName: await publisherNameFor(this.prisma, job.dataSourceId),
            publicationDate: job.publicationDate,
            reportingPeriodStart: job.reportingPeriodStart,
            reportingPeriodEnd: job.reportingPeriodEnd,
            extractionMethod: job.extractionMethod,
          },
        });

        let stagingIndex = 0;
        for (const [index, raw] of rawRecords.entries()) {
          stagingIndex += 1;
          const identifier = sourceIdentifierOf(raw);
          const rowHash = createHash("sha256").update(JSON.stringify(raw ?? null)).digest("hex");
          const sourceRecord = await tx.sourceRecord.upsert({
            where: {
              dataSourceId_originalSourceIdentifier_contentHash: {
                dataSourceId: job.dataSourceId,
                originalSourceIdentifier: identifier ?? "",
                contentHash: rowHash,
              },
            },
            update: {},
            create: {
              sourceSnapshotId: snapshot.id,
              dataSourceId: job.dataSourceId,
              importJobId: job.id,
              originalSourceIdentifier: identifier,
              rawPayload: (raw ?? null) as Prisma.InputJsonValue,
              rawRowNumber: index + 1,
              contentHash: rowHash,
              extractionMethod: job.extractionMethod,
            },
          });
          await tx.importRow.upsert({
            where: { importJobId_rowNumber: { importJobId: job.id, rowNumber: stagingIndex } },
            update: { sourceRecordId: sourceRecord.id, rawPayload: (raw ?? null) as Prisma.InputJsonValue },
            create: {
              importJobId: job.id,
              dataSourceId: job.dataSourceId,
              sourceRecordId: sourceRecord.id,
              rowNumber: stagingIndex,
              sourceIdentifier: identifier,
              entityType: "PENDING",
              status: "RECEIVED",
              rawPayload: (raw ?? null) as Prisma.InputJsonValue,
              contentHash: rowHash,
              errors: [] as Prisma.InputJsonValue,
              warnings: [] as Prisma.InputJsonValue,
            },
          });
        }

        const counts = job.counts && typeof job.counts === "object" ? { ...(job.counts as Record<string, unknown>) } : {};
        delete counts.pendingPayload;
        counts.snapshot = { storageKey, contentHash, fetched: rawRecords.length };
        await tx.importJob.update({
          where: { id: job.id },
          data: { status: "PARSED", contentHash, counts: counts as Prisma.InputJsonValue },
        });
      });

      await this.queue.enqueueValidate(job.id);
      return this.getImport(importJobId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.prisma.importJob.update({
        where: { id: importJobId },
        data: { status: "FAILED", finishedAt: new Date(), errorSummary: message.slice(0, 2000) },
      });
      throw error;
    }
  }

  /** Stage two: normalise, validate, deduplicate, stage for review. */
  async processValidationJob(importJobId: string) {
    const job = await this.prisma.importJob.findUnique({ where: { id: importJobId } });
    if (!job) throw new NotFoundException("import job not found");
    const received = await this.prisma.importRow.findMany({
      where: { importJobId, status: "RECEIVED" },
      orderBy: { rowNumber: "asc" },
    });
    if (received.length === 0 && job.status !== "PARSED" && job.status !== "RUNNING") {
      return this.getImport(importJobId);
    }

    const connector = connectorByKey(job.connectorKey);
    const dataSource = await this.prisma.dataSource.findUnique({ where: { id: job.dataSourceId } });
    const provenanceBase: NormalisedProvenance = {
      sourceUrl: job.sourceUrl,
      sourceDocumentName: job.documentTitle,
      storageKey: extractSnapshotStorageKey(job.counts),
      publisherName: dataSource?.publisherName ?? null,
      publicationDate: job.publicationDate?.toISOString() ?? null,
      reportingPeriodStart: job.reportingPeriodStart?.toISOString() ?? null,
      reportingPeriodEnd: job.reportingPeriodEnd?.toISOString() ?? null,
      extractionMethod: job.extractionMethod,
      originalSourceIdentifier: null,
    };

    const existingPublished = await this.existingPublished();
    const rawRecords = received.map((row) => row.rawPayload);
    const result = await runPipeline({
      connector,
      rawRecords,
      provenanceBase,
      existingPublished,
      expectedCount: extractExpectedCount(job.counts),
      dataSourceSlug: dataSource?.slug ?? null,
    });

    await this.prisma.$transaction(async (tx) => {
      const usedSourceRows = new Set<number>();
      let nextExtraRowNumber = received.length + 1;
      for (const pipelineRow of result.rows) {
        const receivedRow = received[pipelineRow.rowNumber - 1];
        if (!receivedRow) continue;
        // The first output for a source row updates its RECEIVED staging
        // row. If a connector ever expands one raw row into several
        // records, later outputs get fresh staging rows appended after
        // the received set so row numbers stay unique per job.
        let targetRowId: string;
        if (!usedSourceRows.has(pipelineRow.rowNumber)) {
          usedSourceRows.add(pipelineRow.rowNumber);
          targetRowId = receivedRow.id;
        } else {
          const created = await tx.importRow.create({
            data: {
              importJobId: job.id,
              dataSourceId: job.dataSourceId,
              sourceRecordId: receivedRow.sourceRecordId ?? null,
              rowNumber: nextExtraRowNumber,
              sourceIdentifier: pipelineRow.sourceIdentifier,
              entityType: pipelineRow.entityType,
              status: "RECEIVED",
              rawPayload: pipelineRow.raw as Prisma.InputJsonValue,
              contentHash: pipelineRow.contentHash,
              errors: [] as Prisma.InputJsonValue,
              warnings: [] as Prisma.InputJsonValue,
            },
          });
          nextExtraRowNumber += 1;
          targetRowId = created.id;
        }

        await tx.importRow.update({
          where: { id: targetRowId },
          data: {
            sourceIdentifier: pipelineRow.sourceIdentifier,
            naturalKey: pipelineRow.naturalKey,
            entityType: pipelineRow.entityType,
            status: pipelineRow.status,
            normalisedPayload: pipelineRow.normalised
              ? {
                  sourceRowNumber: pipelineRow.rowNumber,
                  record: pipelineRow.normalised.record,
                  provenance: pipelineRow.normalised.provenance,
                  transformations: pipelineRow.normalised.transformations,
                } as unknown as Prisma.InputJsonValue
              : undefined,
            errors: pipelineRow.errors as Prisma.InputJsonValue,
            warnings: pipelineRow.warnings as Prisma.InputJsonValue,
            duplicateOf: pipelineRow.duplicateOf,
          },
        });

        const needsReview =
          pipelineRow.status === "PENDING_REVIEW" ||
          pipelineRow.status === "FAILED" ||
          pipelineRow.status === "CONFLICT" ||
          pipelineRow.status === "DUPLICATE_IN_BATCH";
        if (needsReview) {
          const reason =
            pipelineRow.status === "PENDING_REVIEW"
              ? "Normalised record awaiting moderator review before publication."
              : pipelineRow.status === "FAILED"
                ? `Validation failed: ${pipelineRow.errors.join("; ")}`
                : pipelineRow.status === "CONFLICT"
                  ? `Conflicts with published record ${pipelineRow.duplicateOf ?? ""}. Both values are kept for a moderator to resolve.`
                  : `Duplicate of ${pipelineRow.duplicateOf ?? "an earlier row in this batch"}. Flagged so a repeated contract is never published twice.`;
          await tx.reviewQueueItem.upsert({
            where: { importRowId: targetRowId },
            update: { reason },
            create: {
              importRowId: targetRowId,
              importJobId: job.id,
              entityType: pipelineRow.entityType,
              naturalKey: pipelineRow.naturalKey,
              priority: pipelineRow.status === "PENDING_REVIEW" ? "NORMAL" : "HIGH",
              reason,
              duplicateOf: pipelineRow.duplicateOf,
            },
          });
        }
      }

      const finalStatus = result.counts.failed > 0 || result.counts.conflicts > 0 ? "PARTIAL" : "COMPLETED";
      const counts = job.counts && typeof job.counts === "object" ? { ...(job.counts as Record<string, unknown>) } : {};
      delete counts.pendingPayload;
      counts.pipeline = result.counts;
      counts.coverage = result.coverage;
      await tx.importJob.update({
        where: { id: job.id },
        data: {
          status: finalStatus,
          finishedAt: new Date(),
          counts: counts as Prisma.InputJsonValue,
          errorSummary:
            result.counts.failed > 0
              ? `${result.counts.failed} row(s) failed validation and stay visible on the import rows and review queue.`
              : null,
        },
      });
    });

    return this.getImport(importJobId);
  }

  /** Convenience for tests and the worker fallback: both stages in order. */
  async executeImport(importJobId: string) {
    await this.processImportJob(importJobId);
    return this.processValidationJob(importJobId);
  }

  private async existingPublished(): Promise<ExistingPublishedRecord[]> {
    const [contracts, budgetLines, allocations, institutions] = await Promise.all([
      this.prisma.contract.findMany({
        where: { ocid: { not: null } },
        select: { id: true, ocid: true, awardValue: true, awardDate: true, contractor: { select: { name: true } }, currency: true },
      }),
      this.prisma.budgetLine.findMany({
        where: { budgetCode: { not: null } },
        select: {
          id: true,
          budgetCode: true,
          approvedAmount: true,
          revisedAmount: true,
          proposedAmount: true,
          institution: { select: { slug: true, code: true, name: true } },
          budget: { select: { fiscalYear: true } },
          state: { select: { slug: true } },
          releases: { select: { amount: true } },
          expenditures: { select: { amount: true } },
        },
      }),
      this.prisma.allocation.findMany({
        select: {
          id: true, tier: true, amount: true, currency: true, periodStart: true, periodEnd: true,
          state: { select: { slug: true, code: true } },
          lga: { select: { slug: true, sourceCode: true } },
          institution: { select: { slug: true, code: true, name: true } },
        },
      }),
      this.prisma.institution.findMany({
        select: {
          id: true, name: true, slug: true, code: true, tier: true, status: true, verifiedAt: true,
          type: { select: { code: true } },
          parent: { select: { slug: true, code: true, name: true } },
          state: { select: { slug: true } },
          lga: { select: { slug: true, sourceCode: true } },
        },
      }),
    ]);
    const published: ExistingPublishedRecord[] = [];
    for (const contract of contracts) {
      if (!contract.ocid) continue;
      published.push({
        entityType: "CONTRACT",
        naturalKey: contract.ocid,
        entityId: contract.id,
        fingerprint: fingerprintForRecord({
          record: {
            entityType: "CONTRACT",
            naturalKey: contract.ocid,
            ocid: contract.ocid,
            title: "",
            procurementMethod: null,
            category: null,
            status: null,
            tenderEstimatedValue: null,
            procuringEntityName: "",
            procuringEntityCode: null,
            contractorName: contract.contractor?.name ?? null,
            contractorRegistrationIdentifier: null,
            awardValue: contract.awardValue?.toString() ?? null,
            awardDate: contract.awardDate?.toISOString() ?? null,
            currency: contract.currency,
            periodStart: null,
            periodEnd: null,
          },
          provenance: emptyProvenance(),
          transformations: [],
        }),
      });
    }
    for (const line of budgetLines) {
      if (!line.budgetCode) continue;
      const institutionKey = slugify(line.institution.code ?? line.institution.name);
      // Stage 12 state lines carry the state segment in their natural
      // key (state connector factory), so published keys must match or
      // an identical re-import would not be recognised as a duplicate.
      const naturalKey = line.state?.slug
        ? `${line.state.slug}:${institutionKey}:${line.budget.fiscalYear}:${line.budgetCode}`
        : `${institutionKey}:${line.budget.fiscalYear}:${line.budgetCode}`;
      published.push({
        entityType: "BUDGET_LINE",
        naturalKey,
        entityId: line.id,
        fingerprint: fingerprintForRecord({
          record: {
            entityType: "BUDGET_LINE",
            naturalKey,
            institutionName: line.institution.name,
            institutionCode: line.institution.code,
            fiscalYear: line.budget.fiscalYear,
            budgetCode: line.budgetCode,
            description: "",
            category: null,
            economicClassification: null,
            fundingSource: null,
            proposedAmount: line.proposedAmount?.toString() ?? null,
            approvedAmount: line.approvedAmount?.toString() ?? null,
            revisedAmount: line.revisedAmount?.toString() ?? null,
            currency: "NGN",
            releases: line.releases.map((release) => ({ amount: release.amount.toString(), periodStart: null, periodEnd: null, kind: null })),
            expenditures: line.expenditures.map((expenditure) => ({ amount: expenditure.amount.toString(), periodStart: null, periodEnd: null, kind: null })),
          },
          provenance: emptyProvenance(),
          transformations: [],
        }),
      });
    }
    for (const allocation of allocations) {
      const periodStart = allocation.periodStart.toISOString();
      const geoSegment = allocation.tier === "LOCAL"
        ? allocation.lga?.slug ?? "unknown-lga"
        : allocation.tier === "STATE"
          ? allocation.state?.slug ?? "unknown-state"
          : "federal";
      const institutionSegment = allocation.institution
        ? slugify(allocation.institution.code ?? allocation.institution.name)
        : "none";
      const naturalKey = `${allocation.tier}:${allocation.state?.slug ?? "federal"}:${geoSegment}:${institutionSegment}:${periodStart.slice(0, 7)}`;
      published.push({
        entityType: "ALLOCATION",
        naturalKey,
        entityId: allocation.id,
        fingerprint: fingerprintForRecord({
          record: {
            entityType: "ALLOCATION",
            naturalKey,
            tier: allocation.tier,
            stateName: null, stateCode: allocation.state?.code ?? null, stateSlug: allocation.state?.slug ?? null,
            lgaName: null, lgaCode: allocation.lga?.sourceCode ?? null, lgaSlug: allocation.lga?.slug ?? null,
            institutionName: allocation.institution?.name ?? null,
            institutionCode: allocation.institution?.code ?? null,
            amount: allocation.amount.toString(),
            currency: allocation.currency,
            periodStart,
            periodEnd: allocation.periodEnd.toISOString(),
          },
          provenance: emptyProvenance(),
          transformations: [],
        }),
      });
    }
    for (const institution of institutions) {
      const geoSegment = institution.tier === "LOCAL"
        ? institution.lga?.slug ?? "unknown-lga"
        : institution.tier === "STATE"
          ? institution.state?.slug ?? "unknown-state"
          : "federal";
      const naturalKey = `${institution.tier}:${geoSegment}:${institution.slug}`;
      published.push({
        entityType: "INSTITUTION",
        naturalKey,
        entityId: institution.id,
        fingerprint: fingerprintForRecord({
          record: {
            entityType: "INSTITUTION",
            naturalKey,
            name: institution.name,
            code: institution.code,
            acronym: null,
            typeCode: institution.type.code,
            typeName: institution.type.code,
            tier: institution.tier,
            parentName: institution.parent?.name ?? null,
            parentCode: institution.parent?.code ?? null,
            parentSlug: institution.parent?.slug ?? null,
            stateName: null, stateCode: null, stateSlug: institution.state?.slug ?? null,
            lgaName: null, lgaCode: institution.lga?.sourceCode ?? null, lgaSlug: institution.lga?.slug ?? null,
            formerNames: [],
            status: institution.status,
            lastVerifiedAt: institution.verifiedAt?.toISOString() ?? null,
            sourceReference: null,
            verificationStatus: "OFFICIALLY_PUBLISHED",
          },
          provenance: emptyProvenance(),
          transformations: [],
        }),
      });
    }
    // OFFICIAL and LGA_PROFILE re-imports are handled at publish time
    // (official, office and tenure rows are found or created by their
    // natural keys), so they need no published fingerprint here.
    return published;
  }

  private publicJob(job: {
    id: string;
    connectorKey: string;
    extractionMethod: string;
    sourceUrl: string | null;
    documentTitle: string | null;
    status: string;
    counts: unknown;
    errorSummary: string | null;
    contentHash: string | null;
    createdAt: Date;
    finishedAt: Date | null;
    _count?: { rows: number; reviewItems: number };
  }) {
    const counts = job.counts && typeof job.counts === "object" ? (job.counts as Record<string, unknown>) : {};
    return {
      id: job.id,
      connectorKey: job.connectorKey,
      extractionMethod: job.extractionMethod,
      sourceUrl: job.sourceUrl,
      documentTitle: job.documentTitle,
      status: job.status,
      errorSummary: job.errorSummary,
      contentHash: job.contentHash,
      createdAt: job.createdAt.toISOString(),
      finishedAt: job.finishedAt?.toISOString() ?? null,
      counts: {
        pipeline: counts.pipeline ?? null,
        coverage: counts.coverage ?? null,
        snapshot: counts.snapshot ?? null,
      },
      rows: job._count?.rows ?? null,
      reviewItems: job._count?.reviewItems ?? null,
    };
  }
}

function emptyProvenance(): NormalisedProvenance {
  return {
    sourceUrl: null,
    sourceDocumentName: null,
    storageKey: null,
    publisherName: null,
    publicationDate: null,
    reportingPeriodStart: null,
    reportingPeriodEnd: null,
    extractionMethod: "API",
    originalSourceIdentifier: null,
  };
}

function defaultSlugFor(connectorKey: string): string {
  return connectorKey;
}

function sourceIdentifierOf(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const value = row.ocid ?? row.OCID ?? row.id;
  return value === null || value === undefined || value === "" ? null : String(value);
}

function documentNameFor(job: { documentTitle: string | null; sourceUrl: string | null; id: string; connectorKey: string }): string {
  if (job.documentTitle) return job.documentTitle.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 120);
  if (job.sourceUrl) {
    try {
      const name = new URL(job.sourceUrl).pathname.split("/").filter(Boolean).pop();
      if (name) return name;
    } catch {
      // fall through
    }
  }
  return `${job.connectorKey}-${job.id}.bin`;
}

function mimeForContent(content: Buffer, connectorKey: string): string {
  if (content.subarray(0, 5).toString("utf8") === "%PDF-") return "application/pdf";
  if (content.subarray(0, 2).toString("hex") === "504b") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  if (connectorKey.includes("csv")) return "text/csv";
  return "application/octet-stream";
}

function extractPending(counts: unknown): PendingPayload {
  if (!counts || typeof counts !== "object") return {};
  const record = counts as Record<string, unknown>;
  const pending = (record.pendingPayload ?? record) as Record<string, unknown>;
  return {
    contentBase64: typeof pending.contentBase64 === "string" ? pending.contentBase64 : undefined,
    records: Array.isArray(pending.records) ? (pending.records as Array<Record<string, unknown>>) : undefined,
    sourceUrl: typeof pending.sourceUrl === "string" ? pending.sourceUrl : null,
  };
}

function extractExpectedCount(counts: unknown): number | null {
  if (!counts || typeof counts !== "object") return null;
  const expected = (counts as Record<string, unknown>).expectedCount;
  return typeof expected === "number" ? expected : null;
}

function extractSnapshotStorageKey(counts: unknown): string | null {
  if (!counts || typeof counts !== "object") return null;
  const snapshot = (counts as Record<string, unknown>).snapshot as Record<string, unknown> | undefined;
  return typeof snapshot?.storageKey === "string" ? snapshot.storageKey : null;
}

function extractCoverage(counts: unknown) {
  if (!counts || typeof counts !== "object") return null;
  const record = counts as Record<string, unknown>;
  const coverage = record.coverage as {
    fetched: number;
    failed: number;
    duplicates: number;
    periodStart: string | null;
    periodEnd: string | null;
    years: Record<string, number>;
    byInstitution: Record<string, number>;
  } | undefined;
  return coverage ? { coverage } : null;
}

async function publisherNameFor(prisma: PrismaService, dataSourceId: string): Promise<string> {
  const source = await prisma.dataSource.findUnique({ where: { id: dataSourceId } });
  return source?.publisherName ?? "Unknown publisher";
}
