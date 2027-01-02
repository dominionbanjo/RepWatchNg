import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../../infrastructure/prisma.service";
import { AuthorizationService } from "./authorization.service";
import type { AuthPrincipal } from "./identity.types";

export interface AuditRecordInput {
  actorId?: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string;
  ipAddress?: string;
}

export interface AuditListQuery {
  resourceType?: string;
  resourceId?: string;
  action?: string;
  limit?: number;
  offset?: number;
}

/**
 * Append-only audit log (Section 6.4). This service exposes record and
 * list only: there is deliberately no update or delete path, and the
 * database triggers in the migration reject UPDATE, DELETE and TRUNCATE
 * on audit_logs even if application code tried.
 */
@Injectable()
export class AuditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authorization: AuthorizationService,
  ) {}

  async record(
    input: AuditRecordInput,
    tx?: Prisma.TransactionClient,
  ): Promise<string> {
    const client = tx ?? this.prisma;
    const row = await client.auditLog.create({
      data: {
        actorId: input.actorId ?? null,
        action: input.action,
        resourceType: input.resourceType,
        resourceId: input.resourceId,
        previousValue: (input.previousValue ?? undefined) as Prisma.InputJsonValue | undefined,
        newValue: (input.newValue ?? undefined) as Prisma.InputJsonValue | undefined,
        reason: input.reason ?? null,
        ipAddress: input.ipAddress ?? null,
      },
    });
    return row.id;
  }

  /**
   * audit:view reads the full log. audit:view_own reads only rows where
   * the caller is the actor. Everyone else is refused at this layer too,
   * not only in the controller, so a future caller cannot forget.
   */
  async listFor(principal: AuthPrincipal, query: AuditListQuery) {
    const canViewAll = this.authorization.hasPermission(principal, "audit:view");
    const canViewOwn = this.authorization.hasPermission(principal, "audit:view_own");
    if (!canViewAll && !canViewOwn) {
      throw new ForbiddenException("this role may not view audit logs");
    }
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const offset = Math.max(query.offset ?? 0, 0);
    return this.prisma.auditLog.findMany({
      where: {
        ...(canViewAll ? {} : { actorId: principal.id ?? undefined }),
        ...(query.resourceType ? { resourceType: query.resourceType } : {}),
        ...(query.resourceId ? { resourceId: query.resourceId } : {}),
        ...(query.action ? { action: query.action } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    });
  }

  /**
   * Stage 13 security-event monitoring view: authentication, MFA,
   * session, password-reset and evidence events from the same
   * append-only log, newest first. audit:view sees every event;
   * audit:view_own sees only the caller's own events. No new storage:
   * the events already land here with IP and actor context.
   */
  async listSecurityEvents(principal: AuthPrincipal, limit?: number) {
    const canViewAll = this.authorization.hasPermission(principal, "audit:view");
    const canViewOwn = this.authorization.hasPermission(principal, "audit:view_own");
    if (!canViewAll && !canViewOwn) {
      throw new ForbiddenException("this role may not view security events");
    }
    const take = Math.min(Math.max(limit ?? 50, 1), 200);
    return this.prisma.auditLog.findMany({
      where: {
        ...(canViewAll ? {} : { actorId: principal.id ?? undefined }),
        OR: [
          { action: { startsWith: "auth." } },
          { action: { startsWith: "evidence." } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take,
    });
  }

  /**
   * Full change timeline for one record (Stage 10, Section 6.4): audit
   * rows, verification rows, moderation actions and transformation
   * history merged oldest first. Read-only by construction: this
   * service has no update or delete method, and the database triggers
   * reject mutation of every history table.
   *
   * Resource types are matched case-insensitively against the aliases
   * the writers use today (CONTRACT from corrections, Contract from
   * admin creates, Official and OFFICIAL, and so on), and a slug or
   * OCID resolves to the record id for contracts, projects, officials
   * and institutions so a reviewer can paste the public reference.
   * audit:view sees the whole timeline; audit:view_own sees only rows
   * where the caller was the actor (actor identity fields are dropped
   * except the caller's own name).
   */
  async timelineForRecord(principal: AuthPrincipal, resourceType: string, resourceRef: string) {
    const canViewAll = this.authorization.hasPermission(principal, "audit:view");
    const canViewOwn = this.authorization.hasPermission(principal, "audit:view_own");
    if (!canViewAll && !canViewOwn) {
      throw new ForbiddenException("this role may not view audit timelines");
    }
    const normalisedType = resourceType.trim().toUpperCase();
    const aliases = resourceTypeAliases(normalisedType);
    if (aliases.length === 0) {
      throw new BadRequestException(
        `resourceType must be one of CONTRACT, PROJECT, BUDGET_LINE, OFFICIAL, INSTITUTION, BUDGET, PublicReport, Correction or DataSource`,
      );
    }
    const resourceId = await this.resolveResourceId(normalisedType, resourceRef);
    const ownOnly = canViewAll ? {} : { actorId: principal.id ?? undefined };

    const [auditRows, verificationRows, moderationRows, transformationRows] = await Promise.all([
      this.prisma.auditLog.findMany({
        where: { resourceType: { in: aliases }, resourceId, ...ownOnly },
        orderBy: { createdAt: "asc" },
        take: 500,
        include: { actor: { select: { name: true } } },
      }),
      this.prisma.verification.findMany({
        where: {
          subjectId: resourceId,
          ...(canViewAll ? {} : { actorId: principal.id ?? undefined }),
        },
        orderBy: { createdAt: "asc" },
        take: 500,
        include: { actor: { select: { name: true } } },
      }),
      this.prisma.moderationAction.findMany({
        where: {
          subjectId: resourceId,
          ...(canViewAll ? {} : { actorId: principal.id ?? undefined }),
        },
        orderBy: { createdAt: "asc" },
        take: 500,
        include: { actor: { select: { name: true } } },
      }),
      this.prisma.transformationHistory.findMany({
        where: { normalisedEntityId: resourceId },
        orderBy: { createdAt: "asc" },
        take: 500,
      }),
    ]);

    type Entry = Record<string, unknown>;
    const entries: Entry[] = [
      ...auditRows.map((row) => ({
        id: row.id,
        source: "AUDIT_LOG",
        action: row.action,
        actorName: row.actor?.name ?? null,
        // IP address is part of the restricted audit record. It is only
        // returned to full audit viewers, never on the public timeline.
        ipAddress: canViewAll ? row.ipAddress : null,
        resourceType: row.resourceType,
        resourceId: row.resourceId,
        previousValue: row.previousValue ?? null,
        newValue: row.newValue ?? null,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
      ...verificationRows.map((row) => ({
        id: row.id,
        source: "VERIFICATION",
        action: `verification.${row.newStatus ?? "updated"}`,
        actorName: row.actor?.name ?? null,
        resourceType: row.subjectType,
        resourceId: row.subjectId,
        previousValue: row.previousStatus ? { verificationStatus: row.previousStatus } : null,
        newValue: row.newStatus ? { verificationStatus: row.newStatus } : null,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
      ...moderationRows.map((row) => ({
        id: row.id,
        source: "MODERATION_ACTION",
        action: row.action,
        actorName: row.actor?.name ?? null,
        resourceType: row.subjectType,
        resourceId: row.subjectId,
        previousValue: row.previousValue ?? null,
        newValue: row.newValue ?? null,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
      ...transformationRows.map((row) => ({
        id: row.id,
        source: "TRANSFORMATION_HISTORY",
        action: `transformation.${row.eventType}`,
        actorName: row.actorLabel ?? null,
        resourceType: row.normalisedEntityType,
        resourceId: row.normalisedEntityId,
        previousValue: row.previousValue ?? null,
        newValue: row.newValue ?? null,
        reason: row.reason,
        createdAt: row.createdAt.toISOString(),
      })),
    ];
    entries.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    return {
      resourceType: normalisedType,
      resourceId,
      requestedReference: resourceRef,
      entries,
      note: "Append-only history. Rows cannot be edited or deleted through the application or the database triggers, and corrections stay visible here instead of overwriting the earlier value.",
    };
  }

  /**
   * Public-safe timeline for a published record (Stage 10): approved
   * corrections (previous published value kept), verification status
   * changes and publication events. No actor ids, no names, no IP
   * addresses and no pending submission details are selected.
   */
  async publicTimelineForRecord(resourceType: string, resourceRef: string) {
    const normalisedType = resourceType.trim().toUpperCase();
    const aliases = resourceTypeAliases(normalisedType);
    if (aliases.length === 0) {
      throw new BadRequestException(
        `recordType must be one of CONTRACT, PROJECT, BUDGET_LINE or OFFICIAL`,
      );
    }
    const resourceId = await this.resolveResourceId(normalisedType, resourceRef);
    const correctionType = normalisedType as "CONTRACT" | "PROJECT" | "BUDGET_LINE" | "OFFICIAL";
    const [corrections, verifications] = await Promise.all([
      this.prisma.correction.findMany({
        where: { recordType: correctionType, recordId: resourceId, status: "APPROVED_AND_PUBLISHED" },
        orderBy: { appliedAt: "asc" },
        take: 200,
        select: {
          id: true,
          reference: true,
          fieldName: true,
          existingValue: true,
          suggestedValue: true,
          explanation: true,
          appliedAt: true,
        },
      }),
      this.prisma.verification.findMany({
        where: { subjectId: resourceId },
        orderBy: { createdAt: "asc" },
        take: 200,
        select: { id: true, previousStatus: true, newStatus: true, reason: true, createdAt: true },
      }),
    ]);
    const entries = [
      ...corrections.map((row) => ({
        id: row.id,
        source: "CORRECTION" as const,
        action: `Correction ${row.reference} applied`,
        fieldName: row.fieldName,
        previousValue: row.existingValue,
        newValue: row.suggestedValue,
        reason: row.explanation,
        createdAt: row.appliedAt?.toISOString() ?? null,
      })),
      ...verifications
        .filter((row) => row.previousStatus !== row.newStatus)
        .map((row) => ({
          id: row.id,
          source: "VERIFICATION" as const,
          action: "Verification status updated",
          fieldName: null as string | null,
          previousValue: row.previousStatus,
          newValue: row.newStatus,
          reason: row.reason,
          createdAt: row.createdAt.toISOString(),
        })),
    ]
      .filter((entry) => entry.createdAt !== null)
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    return { recordType: normalisedType, recordId: resourceId, entries };
  }

  private async resolveResourceId(normalisedType: string, ref: string): Promise<string> {
    const models: Record<string, string> = {
      CONTRACT: "contract",
      PROJECT: "project",
      BUDGET_LINE: "budgetLine",
      OFFICIAL: "official",
      INSTITUTION: "institution",
      BUDGET: "budget",
    };
    const model = models[normalisedType];
    if (!model) return ref;
    const db = this.prisma as unknown as Record<string, any>;
    const byId = await db[model].findUnique({ where: { id: ref }, select: { id: true } });
    if (byId) return byId.id;
    // Only models with a slug column can resolve by slug; budget and
    // budget line references are ids.
    const slugModels = new Set(["CONTRACT", "PROJECT", "OFFICIAL", "INSTITUTION"]);
    if (!slugModels.has(normalisedType)) {
      throw new NotFoundException(`${normalisedType.toLowerCase()} "${ref}" could not be found`);
    }
    const orClauses: Array<Record<string, string>> = [{ slug: ref }];
    if (normalisedType === "CONTRACT") orClauses.push({ ocid: ref });
    const bySlug = await db[model].findFirst({ where: { OR: orClauses }, select: { id: true } });
    if (bySlug) return bySlug.id;
    throw new NotFoundException(`${normalisedType.toLowerCase()} "${ref}" could not be found`);
  }
}

function resourceTypeAliases(normalisedType: string): string[] {
  switch (normalisedType) {
    case "CONTRACT":
      return ["CONTRACT", "Contract"];
    case "PROJECT":
      return ["PROJECT", "Project"];
    case "BUDGET_LINE":
      return ["BUDGET_LINE", "BudgetLine"];
    case "OFFICIAL":
      return ["OFFICIAL", "Official"];
    case "INSTITUTION":
      return ["INSTITUTION", "Institution"];
    case "BUDGET":
      return ["BUDGET", "Budget"];
    case "PUBLICREPORT":
    case "PUBLIC_REPORT":
      return ["PublicReport", "PUBLIC_REPORT"];
    case "CORRECTION":
      return ["Correction", "CORRECTION"];
    case "DATASOURCE":
    case "DATA_SOURCE":
      return ["DataSource", "DATA_SOURCE"];
    default:
      return [];
  }
}
