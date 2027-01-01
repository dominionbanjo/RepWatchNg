import type { GeographicScopeInput } from "@repwatch/shared";

/** One permission held by a role, with its scope requirement from the matrix. */
export interface PermissionGrant {
  key: string;
  requiresScope: boolean;
}

/**
 * The authenticated principal attached to every request by AuthGuard.
 * A request with no account and no token is the PUBLIC_VISITOR principal:
 * public reading needs no account, and the visitor holds only the visitor
 * grants from the matrix (public:read, guest submissions, tracking).
 */
export interface AuthPrincipal {
  kind: "user" | "visitor";
  id: string | null;
  email: string | null;
  name: string;
  roleKeys: string[];
  permissionGrants: PermissionGrant[];
  scopes: GeographicScopeInput[];
  sessionId: string | null;
  mfaVerified: boolean;
}

export interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
}
