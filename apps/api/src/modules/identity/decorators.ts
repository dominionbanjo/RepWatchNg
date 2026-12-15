import { createParamDecorator, ExecutionContext, SetMetadata } from "@nestjs/common";
import type { AuthPrincipal } from "./identity.types";

export const IS_PUBLIC_KEY = "isPublic";
/** Route needs no account. The visitor principal still applies. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const MFA_EXEMPT_KEY = "mfaExempt";
/** Route is reachable before MFA verifies (login, enrolment, verify, me, logout). */
export const MfaExempt = () => SetMetadata(MFA_EXEMPT_KEY, true);

export interface RequiredPermissionsMeta {
  permissions: string[];
  /** True when holding any one listed permission is enough. */
  any: boolean;
}

export const REQUIRED_PERMISSIONS_KEY = "requiredPermissions";
/**
 * Permission layer of the three-layer check. By default every listed
 * permission is required; pass { any: true } for endpoints two roles may
 * reach through different grants (for example users:manage for a Super
 * Administrator and users:manage_moderators for a Platform Administrator).
 */
export const RequirePermissions = (permissions: string[], options?: { any?: boolean }) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, {
    permissions,
    any: options?.any ?? false,
  } satisfies RequiredPermissionsMeta);

export const SCOPED_RESOURCE_KEY = "scopedResource";
/**
 * Geographic layer: the guard reads tier, stateId, lgaId, wardId,
 * dataset, module and submittedById from the request body or route
 * params and checks them against the principal's scopes.
 */
export const ScopedResource = () => SetMetadata(SCOPED_RESOURCE_KEY, true);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthPrincipal => {
    const request = ctx.switchToHttp().getRequest<{ user: AuthPrincipal }>();
    return request.user;
  },
);
