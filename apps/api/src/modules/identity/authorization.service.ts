import { ForbiddenException, Injectable } from "@nestjs/common";
import {
  canActOnScopedResource,
  isPrivilegedRole,
  isScopedRole,
  type ScopedResource,
} from "@repwatch/shared";
import type { AuthPrincipal } from "./identity.types";

/** Permissions where approving your own submission is always denied. */
const SELF_APPROVAL_PERMISSIONS = new Set([
  "moderation:approve",
  "moderation:approve_critical",
]);

/**
 * The three server-side layers of docs/blueprint/06-rbac-matrix.md:
 * role permission (grant present), geographic scope (resource inside the
 * assigned scope), and resource rules (no self-approval). Guards call
 * this service; controllers may call assertCanActOn for finer messages.
 */
@Injectable()
export class AuthorizationService {
  hasPermission(principal: AuthPrincipal, permissionKey: string): boolean {
    return principal.permissionGrants.some((grant) => grant.key === permissionKey);
  }

  hasAnyPermission(principal: AuthPrincipal, permissionKeys: string[]): boolean {
    return permissionKeys.some((key) => this.hasPermission(principal, key));
  }

  hasAllPermissions(principal: AuthPrincipal, permissionKeys: string[]): boolean {
    return permissionKeys.every((key) => this.hasPermission(principal, key));
  }

  /** True only when every grant of the permission carries the scope requirement. */
  permissionRequiresScope(principal: AuthPrincipal, permissionKey: string): boolean {
    const grants = principal.permissionGrants.filter((grant) => grant.key === permissionKey);
    return grants.length > 0 && grants.every((grant) => grant.requiresScope);
  }

  isPrivileged(principal: AuthPrincipal): boolean {
    return principal.roleKeys.some(isPrivilegedRole);
  }

  isScoped(principal: AuthPrincipal): boolean {
    return principal.roleKeys.some(isScopedRole);
  }

  canActOn(
    principal: AuthPrincipal,
    permissionKey: string,
    resource: ScopedResource = {},
    submittedById?: string | null,
  ): boolean {
    if (!this.hasPermission(principal, permissionKey)) return false;
    if (
      submittedById &&
      principal.id &&
      submittedById === principal.id &&
      SELF_APPROVAL_PERMISSIONS.has(permissionKey)
    ) {
      return false;
    }
    return canActOnScopedResource({
      subject: { roleKeys: principal.roleKeys, scopes: principal.scopes },
      permissionRequiresScope: this.permissionRequiresScope(principal, permissionKey),
      resource,
    });
  }

  assertPermission(principal: AuthPrincipal, permissionKey: string): void {
    if (!this.hasPermission(principal, permissionKey)) {
      throw new ForbiddenException(`role does not hold permission ${permissionKey}`);
    }
  }

  assertCanActOn(
    principal: AuthPrincipal,
    permissionKey: string,
    resource: ScopedResource = {},
    submittedById?: string | null,
  ): void {
    if (!this.hasPermission(principal, permissionKey)) {
      throw new ForbiddenException(`role does not hold permission ${permissionKey}`);
    }
    if (
      submittedById &&
      principal.id &&
      submittedById === principal.id &&
      SELF_APPROVAL_PERMISSIONS.has(permissionKey)
    ) {
      throw new ForbiddenException("you cannot approve your own submission");
    }
    const allowed = canActOnScopedResource({
      subject: { roleKeys: principal.roleKeys, scopes: principal.scopes },
      permissionRequiresScope: this.permissionRequiresScope(principal, permissionKey),
      resource,
    });
    if (allowed) return;
    if (resource.tier === "FEDERAL" && this.isScoped(principal)) {
      throw new ForbiddenException(
        "a regional moderator scoped to assigned states or LGAs cannot approve federal data",
      );
    }
    if (this.isScoped(principal) && principal.scopes.length === 0) {
      throw new ForbiddenException(
        "this role acts only inside an assigned geographic scope, and no scope is assigned yet",
      );
    }
    throw new ForbiddenException(
      "the resource is outside the geographic scope assigned to this account",
    );
  }
}
