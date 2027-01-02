import { z } from "zod";
import matrix from "./identity-matrix.json";

/**
 * Identity contracts shared by the API and the web app (Stage 3).
 *
 * The role and permission matrix lives in identity-matrix.json so the
 * database seed and the running code read one source of truth. The matrix
 * is the contract in docs/blueprint/06-rbac-matrix.md (Sections 6.1, 6.2
 * and 6.4 of the source document).
 */

export interface PermissionDefinition {
  key: string;
  description: string;
}

export interface RoleDefinition {
  key: string;
  label: string;
  description: string;
  /** Permissions granted without a geographic scope check. */
  permissions: string[];
  /** Permissions granted only inside the user's assigned geographic scope. */
  scopedPermissions: string[];
}

const matrixData = matrix as { permissions: PermissionDefinition[]; roles: RoleDefinition[] };

export const PERMISSION_DEFINITIONS: PermissionDefinition[] = matrixData.permissions;
export const ROLE_DEFINITIONS: RoleDefinition[] = matrixData.roles;

export const PERMISSION_KEYS = PERMISSION_DEFINITIONS.map((p) => p.key);
export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export const ROLE_KEYS = ROLE_DEFINITIONS.map((r) => r.key);
export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLE_LABELS: Record<string, string> = Object.fromEntries(
  ROLE_DEFINITIONS.map((r) => [r.key, r.label]),
);

/** Every permission a role holds, scoped and unscoped together. */
export function rolePermissions(roleKey: string): string[] {
  const role = ROLE_DEFINITIONS.find((r) => r.key === roleKey);
  if (!role) return [];
  return [...role.permissions, ...role.scopedPermissions];
}

/** True when the role holds the permission only inside a geographic scope. */
export function rolePermissionRequiresScope(roleKey: string, permissionKey: string): boolean {
  const role = ROLE_DEFINITIONS.find((r) => r.key === roleKey);
  return Boolean(role?.scopedPermissions.includes(permissionKey));
}

/**
 * Privileged accounts must enrol in MFA and verify it on the session
 * before admin endpoints answer (FR-24: MFA for privileged accounts).
 */
export const PRIVILEGED_ROLE_KEYS: RoleKey[] = [
  "SUPER_ADMINISTRATOR",
  "PLATFORM_ADMINISTRATOR",
  "DATA_ADMINISTRATOR",
];

/** Roles that may never act outside an assigned geographic scope. */
export const SCOPED_ROLE_KEYS: RoleKey[] = ["REGIONAL_MODERATOR"];

/** Administrator roles a Platform Administrator may not create or scope. */
export const ADMIN_ROLE_KEYS: RoleKey[] = [
  "SUPER_ADMINISTRATOR",
  "PLATFORM_ADMINISTRATOR",
  "DATA_ADMINISTRATOR",
];

export function isPrivilegedRole(roleKey: string): boolean {
  return (PRIVILEGED_ROLE_KEYS as string[]).includes(roleKey);
}

export function isScopedRole(roleKey: string): boolean {
  return (SCOPED_ROLE_KEYS as string[]).includes(roleKey);
}

// ---------------------------------------------------------------------------
// Geographic scopes (Section 6.2)
// ---------------------------------------------------------------------------

export const GEOGRAPHIC_SCOPE_TYPES = [
  "NATIONWIDE",
  "FEDERAL",
  "STATE",
  "LGA",
  "WARD",
  "DATASET",
  "MODULE",
] as const;
export type GeographicScopeType = (typeof GEOGRAPHIC_SCOPE_TYPES)[number];

export interface GeographicScopeInput {
  type: GeographicScopeType;
  stateId?: string | null;
  lgaId?: string | null;
  wardId?: string | null;
  dataset?: string | null;
  module?: string | null;
}

/** The geographic or dataset footprint of a record being acted on. */
export interface ScopedResource {
  tier?: string | null;
  stateId?: string | null;
  lgaId?: string | null;
  wardId?: string | null;
  dataset?: string | null;
  module?: string | null;
}

const scopeBase = {
  type: z.enum(GEOGRAPHIC_SCOPE_TYPES),
  stateId: z.string().min(1).optional(),
  lgaId: z.string().min(1).optional(),
  wardId: z.string().min(1).optional(),
  dataset: z.string().min(1).max(120).optional(),
  module: z.string().min(1).max(120).optional(),
};

export const geographicScopeSchema = z
  .object(scopeBase)
  .superRefine((scope, ctx) => {
    const need = (field: keyof typeof scopeBase, message: string) => {
      if (!scope[field]) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message });
      }
    };
    switch (scope.type) {
      case "STATE":
        need("stateId", "a STATE scope needs stateId");
        break;
      case "LGA":
        need("stateId", "an LGA scope needs stateId (the parent state)");
        need("lgaId", "an LGA scope needs lgaId");
        break;
      case "WARD":
        need("stateId", "a WARD scope needs stateId (the parent state)");
        need("lgaId", "a WARD scope needs lgaId (the parent LGA)");
        need("wardId", "a WARD scope needs wardId");
        break;
      case "DATASET":
        need("dataset", "a DATASET scope needs dataset");
        break;
      case "MODULE":
        need("module", "a MODULE scope needs module");
        break;
      default:
        break;
    }
  });
export type GeographicScopeBody = z.infer<typeof geographicScopeSchema>;

/**
 * Does one scope row cover this resource?
 *
 * Hard rules from Section 6.2 applied here: a STATE, LGA or WARD scope
 * never covers federal data (tier FEDERAL), and an LGA scope covers its
 * own LGA plus state-level resources in the same state, but not other
 * LGAs of that state when the resource names an LGA.
 */
export function scopeMatchesResource(
  scope: GeographicScopeInput,
  resource: ScopedResource,
): boolean {
  switch (scope.type) {
    case "NATIONWIDE":
      return true;
    case "FEDERAL":
      return resource.tier === "FEDERAL";
    case "STATE":
      if (resource.tier === "FEDERAL") return false;
      return Boolean(scope.stateId) && resource.stateId === scope.stateId;
    case "LGA":
      if (resource.tier === "FEDERAL") return false;
      if (resource.lgaId) return resource.lgaId === scope.lgaId;
      return Boolean(scope.stateId) && resource.stateId === scope.stateId;
    case "WARD":
      if (resource.tier === "FEDERAL") return false;
      if (resource.wardId) return resource.wardId === scope.wardId;
      if (resource.lgaId) return resource.lgaId === scope.lgaId;
      return Boolean(scope.stateId) && resource.stateId === scope.stateId;
    case "DATASET":
      return Boolean(scope.dataset) && resource.dataset === scope.dataset;
    case "MODULE":
      return Boolean(scope.module) && resource.module === scope.module;
    default:
      return false;
  }
}

export interface AuthorizationSubject {
  roleKeys: string[];
  scopes: GeographicScopeInput[];
}

/**
 * Layer two of the server-side check (role permission is layer one,
 * resource rules such as no self-approval are layer three).
 *
 * - An unscoped permission passes here; the phase checks happen elsewhere.
 * - A scoped permission passes for national staff with no explicit scopes.
 * - A scoped permission passes for a scoped role (Regional Moderator) only
 *   when one of the user's scopes covers the resource. A Regional
 *   Moderator with no scopes can do nothing scoped.
 * - Explicit scopes restrict any holder: if scopes are assigned, one of
 *   them must cover the resource.
 */
export function canActOnScopedResource(args: {
  subject: AuthorizationSubject;
  permissionRequiresScope: boolean;
  resource: ScopedResource;
}): boolean {
  if (!args.permissionRequiresScope) return true;
  const { scopes, roleKeys } = args.subject;
  const hasScopedRole = roleKeys.some(isScopedRole);
  if (scopes.length === 0) return !hasScopedRole;
  return scopes.some((scope) => scopeMatchesResource(scope, args.resource));
}

// ---------------------------------------------------------------------------
// Request bodies (Zod, shared so web and api validate identically)
// ---------------------------------------------------------------------------

export const loginSchema = z.object({
  email: z.string().email("a valid email is required"),
  password: z.string().min(1, "password is required"),
  /** Optional TOTP code at login, used once MFA is enrolled. */
  mfaCode: z
    .string()
    .regex(/^\d{6}$/, "mfaCode must be six digits")
    .optional(),
});
export type LoginBody = z.infer<typeof loginSchema>;

export const mfaVerifySchema = z.object({
  code: z.string().regex(/^\d{6}$/, "code must be six digits"),
});
export type MfaVerifyBody = z.infer<typeof mfaVerifySchema>;

export const createUserSchema = z.object({
  email: z.string().email("a valid email is required"),
  name: z.string().min(1).max(200),
  password: z
    .string()
    .min(10, "password must be at least 10 characters")
    .max(200),
  roleKeys: z
    .array(z.enum(ROLE_KEYS as [string, ...string[]]))
    .min(1, "at least one role is required"),
});
export type CreateUserBody = z.infer<typeof createUserSchema>;

export const assignRoleSchema = z.object({
  roleKey: z.enum(ROLE_KEYS as [string, ...string[]]),
  reason: z.string().min(1).max(500).optional(),
});
export type AssignRoleBody = z.infer<typeof assignRoleSchema>;

export const assignScopeSchema = z.object({
  scope: geographicScopeSchema,
  /** Scopes are optionally issued for one role the user holds. */
  roleKey: z.enum(ROLE_KEYS as [string, ...string[]]).optional(),
  reason: z.string().min(1).max(500).optional(),
});
export type AssignScopeBody = z.infer<typeof assignScopeSchema>;

/**
 * Password reset (Stage 13). Forgot-password always answers the same
 * generic success so the endpoint cannot be used to enumerate accounts.
 * The reset token itself travels out of band (email link built by the
 * operator mailer); only its SHA-256 hash and expiry are stored.
 */
export const forgotPasswordSchema = z.object({
  email: z.string().email("a valid email is required"),
});
export type ForgotPasswordBody = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().min(20, "reset token is required").max(200),
  newPassword: z
    .string()
    .min(10, "newPassword must be at least 10 characters")
    .max(200),
});
export type ResetPasswordBody = z.infer<typeof resetPasswordSchema>;

/** Staff request for a short-lived signed download URL for private evidence. */
export const evidenceSignedUrlSchema = z.object({
  storageKey: z.string().min(1).max(500),
  expiresInSeconds: z.number().int().positive().max(3600).optional(),
});
export type EvidenceSignedUrlBody = z.infer<typeof evidenceSignedUrlSchema>;
