import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import { SearchIndexService } from "../public-api/search-index.service";
import type { NormalisedGovernmentRecord } from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { AuditService } from "../identity/audit.service";
import { AuthorizationService } from "../identity/authorization.service";
import type { AuthPrincipal, RequestMeta } from "../identity/identity.types";
import { publishNormalisedRecord } from "./publisher";
import { fingerprintForRecord } from "./pipeline";

/**
 * Moderator review queue (blueprint 08 section 7). Every staged row that
 * needs a human decision lands here: valid normalised records awaiting
 * approval, validation failures with their errors, in-batch duplicates
 * and conflicts with published records. Approving publishes inside one
 * transaction with the audit row, and no one approves their own import.
 */
@Injectable()
export class ReviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
    @Optional() @Inject(SearchIndexService) private readonly searchIndex?: SearchIndexService,
  ) {}

  async listQueue(query: { status?: string; entityType?: string; limit?: number; offset?: number }) {
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const offset = Math.max(query.offset ?? 0, 0);
    return this.prisma.reviewQueueItem.findMany({
      where: {
        ...(query.status ? { status: query.status as never } : {}),
        ...(query.entityType ? { entityType: query.entityType } : {}),
      },
      orderBy: [{ priority: "desc" }, { createdAt: "asc" }],
      take: limit,
      skip: offset,
      include: { importRow: true },
    });
  }

  async getItem(id: string) {
    const item = await this.prisma.reviewQueueItem.findUnique({
      where: { id },
      include: { importRow: true },
    });
    if (!item) throw new NotFoundException("review queue item not found");
    return item;
  }

  async approve(actor: AuthPrincipal, itemId: string, reason: string | undefined, meta: RequestMeta) {
    const item = await this.prisma.reviewQueueItem.findUnique({
      where: { id: itemId },
      include: { importRow: true, importJob: true },
    });
    if (!item) throw new NotFoundException("review queue item not found");
    if (item.status !== "PENDING") throw new BadRequestException("this queue item has already been decided");
    if (item.importJob.importedById && item.importJob.importedById === actor.id) {
      throw new ForbiddenException("no one may approve their own import");
    }
    if (item.importRow.status === "FAILED") {
      throw new BadRequestException("a row that failed validation cannot be approved; fix the source data and re-import");
    }
    if (item.importRow.status === "DUPLICATE_IN_BATCH") {
      throw new BadRequestException("an in-batch duplicate cannot be approved separately; approve the first occurrence instead");
    }
    if (item.importRow.status === "SKIPPED_DUPLICATE") {
      throw new BadRequestException("this record is already published identically and needs no approval");
    }

    const payload = item.importRow.normalisedPayload as unknown as {
      record: NormalisedGovernmentRecord["record"];
      provenance: NormalisedGovernmentRecord["provenance"];
      transformations: NormalisedGovernmentRecord["transformations"];
    } | null;
    if (!payload?.record) {
      throw new BadRequestException("this row has no normalised payload to publish");
    }
    const normalised: NormalisedGovernmentRecord = {
      record: payload.record,
      provenance: payload.provenance,
      transformations: payload.transformations ?? [],
    };
    await this.assertReviewAllowed(actor, item.entityType, item.importJob.connectorKey, payload.record);

    const result = await this.prisma.$transaction(async (tx) => {
      const published = await publishNormalisedRecord({
        tx,
        normalised,
        sourceRecordId: item.importRow.sourceRecordId,
      });
      const decided = await tx.reviewQueueItem.update({
        where: { id: item.id },
        data: {
          status: "APPROVED",
          decidedById: actor.id,
          decidedAt: new Date(),
          decisionReason: reason ?? null,
        },
      });
      await tx.importRow.update({
        where: { id: item.importRowId },
        data: {
          status: published.entityId ? "PUBLISHED" : "APPROVED_STAGED",
          normalisedEntityType: published.entityType,
          normalisedEntityId: published.entityId || null,
        },
      });
      // Append-only trace of what was published from which source record.
      await tx.transformationHistory.create({
        data: {
          normalisedEntityType: published.entityType,
          normalisedEntityId: published.entityId || item.importRowId,
          sourceRecordId: item.importRow.sourceRecordId,
          importJobId: item.importJobId,
          eventType: "PUBLISHED",
          fieldName: null,
          previousValue: undefined,
          newValue: { naturalKey: published.naturalKey, fingerprint: fingerprintForRecord(normalised) } as never,
          reason: reason ?? "Approved in the moderator review queue",
          actorType: "user",
          actorId: actor.id,
          actorLabel: actor.name,
          transformVersion: "ingestion-v1",
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "ingestion.approved",
          resourceType: "ReviewQueueItem",
          resourceId: item.id,
          previousValue: { status: "PENDING", naturalKey: item.naturalKey },
          newValue: { status: "APPROVED", entityType: published.entityType, entityId: published.entityId || null, naturalKey: published.naturalKey },
          reason: reason ?? "Approved in the moderator review queue",
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { ...decided, published };
    });
    // Stage 11: a newly published import record belongs in global
    // search right away. The resync is fire-and-forget because the
    // database query path stays correct if Meilisearch is down.
    this.searchIndex?.queueResync("import approval");
    return result;
  }

  async reject(actor: AuthPrincipal, itemId: string, reason: string | undefined, meta: RequestMeta) {
    const item = await this.prisma.reviewQueueItem.findUnique({ where: { id: itemId } });
    if (!item) throw new NotFoundException("review queue item not found");
    if (item.status !== "PENDING") throw new BadRequestException("this queue item has already been decided");
    return this.prisma.$transaction(async (tx) => {
      const decided = await tx.reviewQueueItem.update({
        where: { id: item.id },
        data: { status: "REJECTED", decidedById: actor.id, decidedAt: new Date(), decisionReason: reason ?? null },
      });
      await tx.importRow.update({ where: { id: item.importRowId }, data: { status: "REJECTED" } });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "ingestion.rejected",
          resourceType: "ReviewQueueItem",
          resourceId: item.id,
          previousValue: { status: "PENDING", naturalKey: item.naturalKey },
          newValue: { status: "REJECTED", naturalKey: item.naturalKey },
          reason: reason ?? "Rejected in the moderator review queue",
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return decided;
    });
  }

  /**
   * Scope gate for approval. Federal contract and budget records keep the
   * Stage 4 rule (nationwide or federal scopes only). Stage 5 records
   * carry their real footprint: tier from the record, dataset from the
   * connector, and the seeded state and LGA row ids resolved from the
   * published geo codes or slugs, so a regional moderator scoped to Abia
   * can decide an Aba North allocation or local official but never a
   * federal record or another state record.
   */
  private async assertReviewAllowed(
    actor: AuthPrincipal,
    entityType: string,
    connectorKey: string,
    record: NormalisedGovernmentRecord["record"],
  ): Promise<void> {
    // Stage 12: state contracts, state and LGA budget lines and ward
    // projects carry tier and geography on the record. Those use the
    // real footprint path below, so a regional moderator scoped to the
    // state can decide them. Records with no tier or geography keep the
    // Stage 4 federal-only rule unchanged.
    const recordTier = (record as { tier?: string | null }).tier ?? null;
    const recordGeo = record as {
      stateCode?: string | null; stateSlug?: string | null; stateName?: string | null;
      lgaCode?: string | null; lgaSlug?: string | null; lgaName?: string | null;
    };
    const hasStateFootprint = Boolean(
      (recordTier && recordTier !== "FEDERAL") ||
        recordGeo.stateCode || recordGeo.stateSlug || recordGeo.stateName ||
        recordGeo.lgaCode || recordGeo.lgaSlug || recordGeo.lgaName,
    );
    const isFederalStage4 =
      (entityType === "CONTRACT" || entityType === "BUDGET_LINE" || entityType === "GENERIC") && !hasStateFootprint;
    if (isFederalStage4) {
      const allowed = this.authorization.canActOn(actor, "moderation:approve", {
        tier: "FEDERAL",
        dataset: "federal-imports",
      });
      if (!allowed) {
        throw new ForbiddenException("this record is federal data and is outside your assigned scope");
      }
      return;
    }
    const tier = entityType === "OFFICIAL"
      ? record.entityType === "OFFICIAL" ? record.officeTier : "LOCAL"
      : entityType === "LGA_PROFILE"
        ? "LOCAL"
        : record.entityType === "ALLOCATION" ||
            record.entityType === "INSTITUTION" ||
            record.entityType === "PROJECT" ||
            record.entityType === "CONTRACT" ||
            record.entityType === "BUDGET_LINE"
          ? (record.tier ?? null)
          : null;
    const geo = record as {
      stateCode?: string | null; stateSlug?: string | null; stateName?: string | null;
      lgaCode?: string | null; lgaSlug?: string | null; lgaName?: string | null;
      wardCode?: string | null; wardSlug?: string | null; wardName?: string | null;
    };
    const state = geo.stateCode || geo.stateSlug || geo.stateName
      ? await this.prisma.state.findFirst({
          where: {
            OR: [
              ...(geo.stateCode ? [{ code: geo.stateCode }] : []),
              ...(geo.stateSlug ? [{ slug: geo.stateSlug }] : []),
              ...(geo.stateName ? [{ name: geo.stateName }] : []),
            ],
          },
          select: { id: true },
        })
      : null;
    const lga = geo.lgaCode || geo.lgaSlug
      ? await this.prisma.lga.findFirst({
          where: {
            OR: [
              ...(geo.lgaCode ? [{ sourceCode: geo.lgaCode }] : []),
              ...(geo.lgaSlug && state ? [{ slug: geo.lgaSlug, stateId: state.id }] : []),
            ],
          },
          select: { id: true },
        })
      : null;
    const wardSlug = geo.wardSlug ?? null;
    const ward = geo.wardCode || wardSlug
      ? await this.prisma.ward.findFirst({
          where: {
            ...(lga ? { lgaId: lga.id } : state ? { stateId: state.id } : {}),
            OR: [
              ...(geo.wardCode ? [{ sourceCode: geo.wardCode }] : []),
              ...(wardSlug ? [{ slug: wardSlug }] : []),
            ],
          },
          select: { id: true },
        })
      : null;
    const allowed = this.authorization.canActOn(actor, "moderation:approve", {
      tier,
      dataset: connectorKey,
      stateId: state?.id ?? null,
      lgaId: lga?.id ?? null,
      wardId: ward?.id ?? null,
    });
    if (!allowed) {
      throw new ForbiddenException("this record is outside the geographic or dataset scope assigned to this account");
    }
  }
}
