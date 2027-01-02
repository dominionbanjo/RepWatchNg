import { Body, Controller, Delete, Get, Param, Post, Query, Req, UseInterceptors } from "@nestjs/common";
import {
  assignRoleSchema,
  assignScopeSchema,
  createUserSchema,
  forgotPasswordSchema,
  loginSchema,
  mfaVerifySchema,
  resetPasswordSchema,
  type AssignRoleBody,
  type AssignScopeBody,
  type CreateUserBody,
  type ForgotPasswordBody,
  type LoginBody,
  type MfaVerifyBody,
  type ResetPasswordBody,
} from "@repwatch/shared";
import { AuthService } from "./auth.service";
import { AuthRateLimitInterceptor } from "./auth-rate-limit.interceptor";
import { AuditService } from "./audit.service";
import { CurrentUser, MfaExempt, Public, RequirePermissions } from "./decorators";
import { IdentityService } from "./identity.service";
import type { AuthPrincipal, RequestMeta } from "./identity.types";
import { ZodBodyPipe } from "./zod-body.pipe";

interface HttpRequestLike {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}

function meta(request: HttpRequestLike): RequestMeta {
  const userAgent = request.headers["user-agent"];
  return {
    ipAddress: request.ip,
    userAgent: Array.isArray(userAgent) ? userAgent[0] : userAgent,
  };
}

/**
 * Auth endpoints (blueprint module: auth). Login, logout, me and the MFA
 * enrolment pair are the only account routes reachable before MFA
 * verifies; everything else with a permission declaration is MFA gated
 * for privileged accounts by PermissionsGuard.
 */
@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post("login")
  @Public()
  @MfaExempt()
  @UseInterceptors(AuthRateLimitInterceptor)
  login(
    @Body(new ZodBodyPipe(loginSchema)) body: LoginBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.auth.login(body, meta(request));
  }

  @Post("logout")
  @MfaExempt()
  logout(@CurrentUser() user: AuthPrincipal, @Req() request: HttpRequestLike) {
    return this.auth.logout(user, meta(request)).then(() => ({ loggedOut: true }));
  }

  @Get("me")
  @MfaExempt()
  me(@CurrentUser() user: AuthPrincipal) {
    return this.auth.publicUser(user);
  }

  @Post("mfa/enroll")
  @MfaExempt()
  enrollMfa(@CurrentUser() user: AuthPrincipal, @Req() request: HttpRequestLike) {
    return this.auth.enrollMfa(user, meta(request));
  }

  @Post("mfa/verify")
  @MfaExempt()
  @UseInterceptors(AuthRateLimitInterceptor)
  verifyMfa(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(mfaVerifySchema)) body: MfaVerifyBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.auth.verifyMfa(user, body.code, meta(request));
  }

  @Post("forgot-password")
  @Public()
  @MfaExempt()
  @UseInterceptors(AuthRateLimitInterceptor)
  forgotPassword(
    @Body(new ZodBodyPipe(forgotPasswordSchema)) body: ForgotPasswordBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.auth.requestPasswordReset(body, meta(request));
  }

  @Post("reset-password")
  @Public()
  @MfaExempt()
  @UseInterceptors(AuthRateLimitInterceptor)
  resetPassword(
    @Body(new ZodBodyPipe(resetPasswordSchema)) body: ResetPasswordBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.auth.resetPassword(body, meta(request));
  }

  /** Stage 13 session management for the signed-in account. */
  @Get("sessions")
  @MfaExempt()
  sessions(@CurrentUser() user: AuthPrincipal, @Query("userId") userId?: string) {
    return this.auth.listSessions(user, userId);
  }

  @Delete("sessions/:sessionId")
  @MfaExempt()
  revokeSession(
    @CurrentUser() user: AuthPrincipal,
    @Param("sessionId") sessionId: string,
    @Req() request: HttpRequestLike,
  ) {
    return this.auth.revokeSession(user, sessionId, meta(request));
  }

  @Post("sessions/revoke-others")
  @MfaExempt()
  revokeOtherSessions(@CurrentUser() user: AuthPrincipal, @Req() request: HttpRequestLike) {
    return this.auth.revokeOtherSessions(user, meta(request));
  }
}

/**
 * Admin user operations (blueprint module: users). Guards enforce the
 * permission layer on every route; IdentityService enforces the
 * target-dependent rules (moderators only for platform administrators).
 */
@Controller("admin/users")
export class AdminUsersController {
  constructor(private readonly identity: IdentityService) {}

  @Get()
  @RequirePermissions(["users:manage", "users:manage_moderators"], { any: true })
  list(@CurrentUser() user: AuthPrincipal) {
    return this.identity.listUsers(user);
  }

  @Post()
  @RequirePermissions(["users:manage", "users:manage_moderators"], { any: true })
  create(
    @CurrentUser() user: AuthPrincipal,
    @Body(new ZodBodyPipe(createUserSchema)) body: CreateUserBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.identity.createUser(user, body, meta(request));
  }

  @Post(":userId/roles")
  @RequirePermissions(["roles:assign"])
  assignRole(
    @CurrentUser() user: AuthPrincipal,
    @Param("userId") userId: string,
    @Body(new ZodBodyPipe(assignRoleSchema)) body: AssignRoleBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.identity.assignRole(user, userId, body, meta(request));
  }

  @Post(":userId/scopes")
  @RequirePermissions(["scopes:assign"])
  assignScope(
    @CurrentUser() user: AuthPrincipal,
    @Param("userId") userId: string,
    @Body(new ZodBodyPipe(assignScopeSchema)) body: AssignScopeBody,
    @Req() request: HttpRequestLike,
  ) {
    return this.identity.assignScope(user, userId, body, meta(request));
  }
}

/** Role and permission catalogue reads (blueprint modules: roles, permissions). */
@Controller("admin")
export class AdminCatalogueController {
  constructor(private readonly identity: IdentityService) {}

  @Get("roles")
  @RequirePermissions(["roles:assign", "users:manage", "users:manage_moderators"], {
    any: true,
  })
  roles() {
    return this.identity.listRoles();
  }

  @Get("permissions")
  @RequirePermissions(["permissions:manage", "roles:assign"], { any: true })
  permissions() {
    return this.identity.listPermissions();
  }
}

/** Append-only audit log reads (blueprint module: audit-logs). */
@Controller("admin/audit-logs")
export class AuditLogsController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions(["audit:view", "audit:view_own"], { any: true })
  list(
    @CurrentUser() user: AuthPrincipal,
    @Query("resourceType") resourceType?: string,
    @Query("resourceId") resourceId?: string,
    @Query("action") action?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
  ) {
    return this.audit.listFor(user, {
      resourceType,
      resourceId,
      action,
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
    });
  }

  @Get("security-events")
  @RequirePermissions(["audit:view", "audit:view_own"], { any: true })
  securityEvents(
    @CurrentUser() user: AuthPrincipal,
    @Query("limit") limit?: string,
  ) {
    return this.audit.listSecurityEvents(user, limit ? Number(limit) : undefined);
  }
}
