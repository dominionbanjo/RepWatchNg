import { ForbiddenException, Injectable } from "@nestjs/common";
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
}
