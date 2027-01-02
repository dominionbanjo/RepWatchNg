import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { ScopedResource } from "@repwatch/shared";
import { AuthService, visitorPrincipal } from "./auth.service";
import { AuthorizationService } from "./authorization.service";
import {
  IS_PUBLIC_KEY,
  MFA_EXEMPT_KEY,
  REQUIRED_PERMISSIONS_KEY,
  SCOPED_RESOURCE_KEY,
  type RequiredPermissionsMeta,
} from "./decorators";
import type { AuthPrincipal } from "./identity.types";

interface HttpRequestLike {
  headers: Record<string, string | string[] | undefined>;
  user?: AuthPrincipal;
  body?: Record<string, unknown> | undefined;
  params?: Record<string, unknown> | undefined;
}

function bearerToken(request: HttpRequestLike): string | null {
  const header = request.headers.authorization;
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw) return null;
  const [scheme, token] = raw.split(" ");
  if (scheme?.toLowerCase() !== "bearer" || !token) return null;
  return token.trim();
}

/**
 * Layer zero: who is calling? Every route resolves to a principal.
 * Public routes get the visitor principal with no account. Every admin
 * route requires a live session token, so an admin endpoint can never
 * be reached anonymously by forgetting a decorator later.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<HttpRequestLike>();
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const token = bearerToken(request);
    const principal = token ? await this.auth.principalForToken(token) : null;
    if (principal) {
      request.user = principal;
      return true;
    }
    if (isPublic) {
      request.user = visitorPrincipal();
      return true;
    }
    throw new UnauthorizedException("a staff session is required for this endpoint");
  }
}

/**
 * Stage 13 CSRF defence. RepWatch authenticates with bearer tokens
 * (never cookies), so classic CSRF has no credential to ride today.
 * This guard future-proofs that: if a request ever arrives with
 * cookies but no Authorization header on a mutating method, its
 * Origin must be on CORS_ALLOWED_ORIGINS (comma separated) when that
 * allowlist is configured. Bearer-authenticated requests are
 * unaffected, so current web and API clients keep working.
 */
@Injectable()
export class CsrfOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<HttpRequestLike & { method?: string }>();
    const method = (request.method ?? "GET").toUpperCase();
    if (["GET", "HEAD", "OPTIONS"].includes(method)) return true;
    const cookie = request.headers.cookie;
    if (!cookie) return true;
    if (bearerToken(request)) return true;
    const allowlist = (process.env.CORS_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (allowlist.length === 0) return true;
    const origin = request.headers.origin;
    const originValue = Array.isArray(origin) ? origin[0] : origin;
    if (originValue && !allowlist.includes(originValue)) {
      throw new ForbiddenException("cross-origin cookie-authenticated request refused");
    }
    return true;
  }
}

function pickString(source: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = source?.[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function resourceFromRequest(request: HttpRequestLike): {
  resource: ScopedResource;
  submittedById?: string;
} {
  const read = (key: string) =>
    pickString(request.body, key) ?? pickString(request.params, key);
  return {
    resource: {
      tier: read("tier") ?? null,
      stateId: read("stateId") ?? null,
      lgaId: read("lgaId") ?? null,
      wardId: read("wardId") ?? null,
      dataset: read("dataset") ?? null,
      module: read("module") ?? null,
    },
    submittedById: read("submittedById") ?? read("submitterId"),
  };
}

/**
 * Layers one to three, on every guarded route:
 * 1. MFA gate for privileged accounts (unless @MfaExempt).
 * 2. Role permission grants (@RequirePermissions).
 * 3. Geographic scope and no-self-approval (@ScopedResource routes),
 *    evaluated by AuthorizationService.
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authorization: AuthorizationService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<HttpRequestLike>();
    const principal = request.user;
    if (!principal) throw new UnauthorizedException("authentication required");

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const mfaExempt = this.reflector.getAllAndOverride<boolean>(MFA_EXEMPT_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const required = this.reflector.getAllAndOverride<RequiredPermissionsMeta | undefined>(
      REQUIRED_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required) {
      if (!isPublic && !mfaExempt) this.assertMfaSatisfied(principal);
      return true;
    }

    if (!mfaExempt) this.assertMfaSatisfied(principal);

    const held = required.any
      ? this.authorization.hasAnyPermission(principal, required.permissions)
      : this.authorization.hasAllPermissions(principal, required.permissions);
    if (!held) {
      throw new ForbiddenException(
        `this endpoint requires permission ${required.permissions.join(" and ")}`,
      );
    }

    const scoped = this.reflector.getAllAndOverride<boolean>(SCOPED_RESOURCE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (scoped) {
      const { resource, submittedById } = resourceFromRequest(request);
      for (const permission of required.permissions) {
        if (!this.authorization.hasPermission(principal, permission)) continue;
        this.authorization.assertCanActOn(principal, permission, resource, submittedById);
      }
    }
    return true;
  }

  private assertMfaSatisfied(principal: AuthPrincipal): void {
    if (principal.kind !== "user") return;
    if (this.authorization.isPrivileged(principal) && !principal.mfaVerified) {
      throw new ForbiddenException(
        "MFA enrolment and verification are required for privileged accounts before admin endpoints answer (POST /auth/mfa/enroll, then POST /auth/mfa/verify)",
      );
    }
  }
}
