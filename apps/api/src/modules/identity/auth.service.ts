import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { LoginBody } from "@repwatch/shared";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../infrastructure/prisma.service";
import { AuditService } from "./audit.service";
import { AuthorizationService } from "./authorization.service";
import type { AuthPrincipal, RequestMeta } from "./identity.types";
import { PasswordService } from "./password.service";
import { TotpService } from "./totp.service";

function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function sessionTtlMs(): number {
  const hours = Number(process.env.AUTH_SESSION_TTL_HOURS ?? "12");
  const valid = Number.isFinite(hours) && hours > 0 ? hours : 12;
  return valid * 60 * 60 * 1000;
}

/** Unauthenticated principal: PUBLIC_VISITOR grants from the matrix, no account. */
export function visitorPrincipal(): AuthPrincipal {
  return {
    kind: "visitor",
    id: null,
    email: null,
    name: "Public Visitor",
    roleKeys: ["PUBLIC_VISITOR"],
    permissionGrants: [
      { key: "public:read", requiresScope: false },
      { key: "submissions:create", requiresScope: false },
      { key: "submissions:track", requiresScope: false },
    ],
    scopes: [],
    sessionId: null,
    mfaVerified: false,
  };
}

/**
 * Sessions, login and MFA enrolment (blueprint module: auth).
 * Accounts exist only for staff and verified contributors. Public
 * reading never reaches this service: AuthGuard substitutes the visitor
 * principal for public routes.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly totp: TotpService,
    private readonly audit: AuditService,
    private readonly authorization: AuthorizationService,
  ) {}

  async login(body: LoginBody, meta: RequestMeta) {
    const email = body.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      include: { userRoles: { include: { role: true } } },
    });
    const passwordOk = user
      ? await this.passwords.verify(body.password, user.passwordHash)
      : false;
    if (!user || !passwordOk) {
      throw new UnauthorizedException("invalid email or password");
    }
    if (!user.isActive) {
      throw new UnauthorizedException("this account is disabled");
    }

    let mfaVerifiedAt: Date | null = null;
    if (user.mfaEnabled) {
      if (!user.mfaSecretEncrypted) {
        throw new UnauthorizedException("MFA is enabled but not enrolled");
      }
      if (body.mfaCode) {
        const secret = this.totp.decryptSecret(user.mfaSecretEncrypted);
        if (!this.totp.verifyCode(secret, body.mfaCode)) {
          throw new UnauthorizedException("invalid MFA code");
        }
        mfaVerifiedAt = new Date();
      }
    }

    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + sessionTtlMs());
    const session = await this.prisma.session.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(token),
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        mfaVerifiedAt,
        expiresAt,
      },
    });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });
    await this.audit.record({
      actorId: user.id,
      action: "auth.login",
      resourceType: "Session",
      resourceId: session.id,
      newValue: { mfaVerified: Boolean(mfaVerifiedAt) },
      ipAddress: meta.ipAddress,
    });

    const principal = await this.loadPrincipal(user.id, session.id, Boolean(mfaVerifiedAt));
    return {
      accessToken: token,
      tokenType: "Bearer",
      expiresAt: expiresAt.toISOString(),
      mfaRequired: user.mfaEnabled && !mfaVerifiedAt,
      mfaEnrolled: user.mfaEnabled,
      user: this.publicUser(principal),
    };
  }

  async logout(principal: AuthPrincipal, meta: RequestMeta): Promise<void> {
    if (!principal.sessionId || !principal.id) return;
    await this.prisma.session.update({
      where: { id: principal.sessionId },
      data: { revokedAt: new Date() },
    });
    await this.audit.record({
      actorId: principal.id,
      action: "auth.logout",
      resourceType: "Session",
      resourceId: principal.sessionId,
      ipAddress: meta.ipAddress,
    });
  }

  /**
   * Resolve a bearer token to a principal, or null. AuthGuard decides
   * whether null is acceptable (public routes) or a 401 (admin routes).
   */
  async principalForToken(token: string): Promise<AuthPrincipal | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (!session || session.revokedAt || session.expiresAt.getTime() <= Date.now()) return null;
    if (!session.user.isActive) return null;
    return this.loadPrincipal(
      session.userId,
      session.id,
      Boolean(session.mfaVerifiedAt),
    );
  }

  async loadPrincipal(
    userId: string,
    sessionId: string | null,
    mfaVerified: boolean,
  ): Promise<AuthPrincipal> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: {
        userRoles: {
          include: {
            role: {
              include: {
                permissions: { include: { permission: true } },
              },
            },
          },
        },
        geographicScopes: true,
      },
    });
    const roleKeys: string[] = [];
    const permissionGrants: AuthPrincipal["permissionGrants"] = [];
    const seen = new Set<string>();
    for (const userRole of user.userRoles) {
      roleKeys.push(userRole.role.key);
      for (const grant of userRole.role.permissions) {
        const key = `${grant.permission.key}:${grant.requiresScope}`;
        if (seen.has(key)) continue;
        seen.add(key);
        permissionGrants.push({
          key: grant.permission.key,
          requiresScope: grant.requiresScope,
        });
      }
    }
    return {
      kind: "user",
      id: user.id,
      email: user.email,
      name: user.name,
      roleKeys,
      permissionGrants,
      scopes: user.geographicScopes.map((scope) => ({
        type: scope.type,
        stateId: scope.stateId,
        lgaId: scope.lgaId,
        wardId: scope.wardId,
        dataset: scope.dataset,
        module: scope.module,
      })),
      sessionId,
      mfaVerified,
    };
  }

  async enrollMfa(principal: AuthPrincipal, meta: RequestMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: principal.id ?? "" } });
    if (user.mfaEnabled || user.mfaSecretEncrypted) {
      throw new ConflictException("MFA is already enrolled for this account");
    }
    const secret = this.totp.generateSecret();
    await this.prisma.user.update({
      where: { id: user.id },
      data: { mfaSecretEncrypted: this.totp.encryptSecret(secret) },
    });
    await this.audit.record({
      actorId: user.id,
      action: "auth.mfa_enroll",
      resourceType: "User",
      resourceId: user.id,
      ipAddress: meta.ipAddress,
    });
    return {
      secret,
      otpauthUrl: this.totp.keyUri(secret, user.email),
      message:
        "Add this secret to your authenticator app, then confirm with POST /auth/mfa/verify. The secret is shown once.",
    };
  }

  async verifyMfa(
    principal: AuthPrincipal,
    code: string,
    meta: RequestMeta,
  ): Promise<{ mfaEnabled: true; mfaVerified: true }> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: principal.id ?? "" } });
    if (!user.mfaSecretEncrypted) {
      throw new ConflictException("MFA enrolment has not started for this account");
    }
    const secret = this.totp.decryptSecret(user.mfaSecretEncrypted);
    if (!this.totp.verifyCode(secret, code)) {
      throw new UnauthorizedException("invalid MFA code");
    }
    const now = new Date();
    await this.prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: true } });
    if (principal.sessionId) {
      await this.prisma.session.update({
        where: { id: principal.sessionId },
        data: { mfaVerifiedAt: now },
      });
    }
    await this.audit.record({
      actorId: user.id,
      action: "auth.mfa_verify",
      resourceType: "User",
      resourceId: user.id,
      previousValue: { mfaEnabled: user.mfaEnabled },
      newValue: { mfaEnabled: true },
      ipAddress: meta.ipAddress,
    });
    return { mfaEnabled: true, mfaVerified: true };
  }

  publicUser(principal: AuthPrincipal) {
    return {
      id: principal.id,
      email: principal.email,
      name: principal.name,
      roleKeys: principal.roleKeys,
      permissions: principal.permissionGrants.map((grant) => grant.key),
      scopes: principal.scopes,
      mfaRequired: this.authorization.isPrivileged(principal) && !principal.mfaVerified,
      mfaVerified: principal.mfaVerified,
    };
  }
}
