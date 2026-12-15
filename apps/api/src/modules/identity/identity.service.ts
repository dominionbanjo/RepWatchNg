import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  ADMIN_ROLE_KEYS,
  type AssignRoleBody,
  type AssignScopeBody,
  type CreateUserBody,
} from "@repwatch/shared";
import { PrismaService } from "../../infrastructure/prisma.service";
import { AuditService } from "./audit.service";
import { AuthorizationService } from "./authorization.service";
import type { AuthPrincipal, RequestMeta } from "./identity.types";
import { PasswordService } from "./password.service";

/**
 * Admin user, role and scope operations (blueprint modules: users,
 * roles, permissions). Every mutation writes an AuditLog row with the
 * previous and new values in the same transaction as the change.
 *
 * Guard-declared permissions reach this service first; the rules that
 * depend on the target user live here so they hold for every caller:
 * - a Platform Administrator manages moderators and non-admin staff only;
 * - a Platform Administrator never scopes a user holding an admin role;
 * - no account row is ever created for PUBLIC_VISITOR (visitors have none).
 */
@Injectable()
export class IdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
  ) {}

  async listUsers(actor: AuthPrincipal) {
    const users = await this.prisma.user.findMany({
      include: {
        userRoles: { include: { role: true } },
        geographicScopes: true,
        _count: { select: { sessions: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    const visible = this.authorization.hasPermission(actor, "users:manage")
      ? users
      : users.filter(
          (user) =>
            !user.userRoles.some((ur) => (ADMIN_ROLE_KEYS as string[]).includes(ur.role.key)),
        );
    return visible.map((user) => this.publicUserRow(user));
  }

  async createUser(actor: AuthPrincipal, body: CreateUserBody, meta: RequestMeta) {
    if (body.roleKeys.includes("PUBLIC_VISITOR")) {
      throw new BadRequestException(
        "public visitors have no account row; accounts exist only for staff and verified contributors",
      );
    }
    if (
      !this.authorization.hasPermission(actor, "users:manage") &&
      body.roleKeys.some((key) => (ADMIN_ROLE_KEYS as string[]).includes(key))
    ) {
      throw new ForbiddenException(
        "platform administrators manage moderators and non-admin staff only; administrator accounts belong to a super administrator",
      );
    }
    const email = body.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new ConflictException(`an account already exists for ${email}`);

    const roles = await this.prisma.role.findMany({
      where: { key: { in: body.roleKeys as never[] } },
    });
    if (roles.length !== body.roleKeys.length) {
      throw new BadRequestException("unknown role key; run the identity seed first");
    }
    const passwordHash = await this.passwords.hash(body.password);

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: { email, name: body.name, passwordHash },
      });
      for (const role of roles) {
        await tx.userRole.create({
          data: { userId: user.id, roleId: role.id, assignedById: actor.id },
        });
      }
      await this.audit.record(
        {
          actorId: actor.id,
          action: "user.create",
          resourceType: "User",
          resourceId: user.id,
          newValue: { email, name: body.name, roleKeys: body.roleKeys },
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id: user.id, email: user.email, name: user.name, roleKeys: body.roleKeys };
    });
  }

  async assignRole(
    actor: AuthPrincipal,
    userId: string,
    body: AssignRoleBody,
    meta: RequestMeta,
  ) {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: { userRoles: { include: { role: true } } },
    });
    if (!target) throw new NotFoundException("user not found");
    if (body.roleKey === "PUBLIC_VISITOR") {
      throw new BadRequestException("public visitors have no account row to grant");
    }
    const role = await this.prisma.role.findUnique({ where: { key: body.roleKey as never } });
    if (!role) throw new BadRequestException("unknown role; run the identity seed first");

    const previousRoleKeys = target.userRoles.map((ur) => ur.role.key);
    return this.prisma.$transaction(async (tx) => {
      await tx.userRole.upsert({
        where: { userId_roleId: { userId: target.id, roleId: role.id } },
        update: {},
        create: { userId: target.id, roleId: role.id, assignedById: actor.id },
      });
      const after = await tx.userRole.findMany({
        where: { userId: target.id },
        include: { role: true },
      });
      const newRoleKeys = after.map((ur) => ur.role.key);
      await this.audit.record(
        {
          actorId: actor.id,
          action: "user_role.assign",
          resourceType: "User",
          resourceId: target.id,
          previousValue: { roleKeys: previousRoleKeys },
          newValue: { roleKeys: newRoleKeys, added: body.roleKey },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id: target.id, roleKeys: newRoleKeys };
    });
  }

  async assignScope(
    actor: AuthPrincipal,
    userId: string,
    body: AssignScopeBody,
    meta: RequestMeta,
  ) {
    const target = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        userRoles: { include: { role: true } },
        geographicScopes: true,
      },
    });
    if (!target) throw new NotFoundException("user not found");
    const targetRoleKeys = target.userRoles.map((ur) => ur.role.key);

    if (
      !this.authorization.hasPermission(actor, "roles:assign") &&
      targetRoleKeys.some((key) => (ADMIN_ROLE_KEYS as string[]).includes(key))
    ) {
      throw new ForbiddenException(
        "platform administrators assign scopes to moderators; administrator scopes belong to a super administrator",
      );
    }
    if (body.roleKey && !(targetRoleKeys as string[]).includes(body.roleKey)) {
      throw new BadRequestException(`the user does not hold role ${body.roleKey}`);
    }
    await this.assertScopeResolves(body.scope);

    const roleId = body.roleKey
      ? (await this.prisma.role.findUniqueOrThrow({ where: { key: body.roleKey as never } })).id
      : null;

    const duplicate = target.geographicScopes.find(
      (scope) =>
        scope.type === body.scope.type &&
        scope.stateId === (body.scope.stateId ?? null) &&
        scope.lgaId === (body.scope.lgaId ?? null) &&
        scope.wardId === (body.scope.wardId ?? null) &&
        scope.dataset === (body.scope.dataset ?? null) &&
        scope.module === (body.scope.module ?? null) &&
        scope.roleId === roleId,
    );
    if (duplicate) return { id: duplicate.id, userId, scope: body.scope, existing: true };

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.geographicScope.create({
        data: {
          userId: target.id,
          roleId,
          type: body.scope.type,
          stateId: body.scope.stateId ?? null,
          lgaId: body.scope.lgaId ?? null,
          wardId: body.scope.wardId ?? null,
          dataset: body.scope.dataset ?? null,
          module: body.scope.module ?? null,
          assignedById: actor.id,
        },
      });
      await this.audit.record(
        {
          actorId: actor.id,
          action: "geographic_scope.assign",
          resourceType: "User",
          resourceId: target.id,
          previousValue: { scopes: target.geographicScopes },
          newValue: { scope: body.scope, roleKey: body.roleKey ?? null },
          reason: body.reason,
          ipAddress: meta.ipAddress,
        },
        tx,
      );
      return { id: row.id, userId, scope: body.scope, existing: false };
    });
  }

  async listRoles() {
    const roles = await this.prisma.role.findMany({
      include: {
        permissions: { include: { permission: true } },
        _count: { select: { userRoles: true } },
      },
      orderBy: { key: "asc" },
    });
    return roles.map((role) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      description: role.description,
      userCount: role._count.userRoles,
      permissions: role.permissions.map((grant) => ({
        key: grant.permission.key,
        requiresScope: grant.requiresScope,
      })),
    }));
  }

  async listPermissions() {
    return this.prisma.permission.findMany({
      select: { id: true, key: true, description: true },
      orderBy: { key: "asc" },
    });
  }

  private async assertScopeResolves(scope: AssignScopeBody["scope"]): Promise<void> {
    if (scope.stateId) {
      const state = await this.prisma.state.findUnique({ where: { id: scope.stateId } });
      if (!state) throw new BadRequestException(`unknown stateId ${scope.stateId}`);
    }
    if (scope.lgaId) {
      const lga = await this.prisma.lga.findUnique({ where: { id: scope.lgaId } });
      if (!lga) throw new BadRequestException(`unknown lgaId ${scope.lgaId}`);
      if (scope.stateId && lga.stateId !== scope.stateId) {
        throw new BadRequestException("the LGA does not belong to the stated state");
      }
    }
    if (scope.wardId) {
      const ward = await this.prisma.ward.findUnique({ where: { id: scope.wardId } });
      if (!ward) throw new BadRequestException(`unknown wardId ${scope.wardId}`);
      if (scope.lgaId && ward.lgaId !== scope.lgaId) {
        throw new BadRequestException("the ward does not belong to the stated LGA");
      }
    }
  }

  private publicUserRow(user: {
    id: string;
    email: string;
    name: string;
    isActive: boolean;
    mfaEnabled: boolean;
    lastLoginAt: Date | null;
    createdAt: Date;
    userRoles: { role: { key: string } }[];
    geographicScopes: unknown[];
  }) {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      isActive: user.isActive,
      mfaEnabled: user.mfaEnabled,
      lastLoginAt: user.lastLoginAt,
      createdAt: user.createdAt,
      roleKeys: user.userRoles.map((ur) => ur.role.key),
      scopes: user.geographicScopes,
    };
  }
}
