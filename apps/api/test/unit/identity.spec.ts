import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import type { ExecutionContext } from "@nestjs/common";
import {
  PERMISSION_KEYS,
  ROLE_DEFINITIONS,
  ROLE_KEYS,
  canActOnScopedResource,
  formatNaira,
  rolePermissions,
} from "@repwatch/shared";
import { AuditService } from "../../src/modules/identity/audit.service";
import { AuthGuard, PermissionsGuard } from "../../src/modules/identity/guards";
import { AuthorizationService } from "../../src/modules/identity/authorization.service";
import { IdentityService } from "../../src/modules/identity/identity.service";
import type { AuthPrincipal } from "../../src/modules/identity/identity.types";
import { PasswordService } from "../../src/modules/identity/password.service";
import { TotpService } from "../../src/modules/identity/totp.service";

function principalFor(
  roleKeys: string[],
  overrides: Partial<AuthPrincipal> = {},
): AuthPrincipal {
  const grants: AuthPrincipal["permissionGrants"] = [];
  for (const key of roleKeys) {
    const role = ROLE_DEFINITIONS.find((r) => r.key === key);
    if (!role) continue;
    for (const permission of role.permissions) grants.push({ key: permission, requiresScope: false });
    for (const permission of role.scopedPermissions)
      grants.push({ key: permission, requiresScope: true });
  }
  return {
    kind: "user",
    id: "user-1",
    email: "user@example.ng",
    name: "Test User",
    roleKeys,
    permissionGrants: grants,
    scopes: [],
    sessionId: "session-1",
    mfaVerified: false,
    ...overrides,
  };
}

const ABIA = "state-abia";
const ABA_NORTH = "lga-aba-north";
const LAGOS = "state-lagos";

function abiaModerator(): AuthPrincipal {
  return principalFor(["REGIONAL_MODERATOR"], {
    id: "mod-abia",
    scopes: [{ type: "STATE", stateId: ABIA }],
  });
}

describe("role and permission matrix (docs/blueprint/06-rbac-matrix.md)", () => {
  it("has the nine roles and the 30 seeded permissions", () => {
    expect(ROLE_KEYS).toHaveLength(9);
    expect(PERMISSION_KEYS).toHaveLength(30);
  });

  it("only grants permissions that exist in the catalogue", () => {
    for (const role of ROLE_DEFINITIONS) {
      for (const key of rolePermissions(role.key)) {
        expect(PERMISSION_KEYS).toContain(key);
      }
    }
  });

  it("gives the super administrator every capability except the own-audit row", () => {
    const held = rolePermissions("SUPER_ADMINISTRATOR");
    for (const key of PERMISSION_KEYS) {
      if (key === "audit:view_own") continue;
      expect(held).toContain(key);
    }
  });

  it("lets a platform administrator manage moderators but not assign roles or settings", () => {
    const held = rolePermissions("PLATFORM_ADMINISTRATOR");
    expect(held).toContain("users:manage_moderators");
    expect(held).not.toContain("users:manage");
    expect(held).not.toContain("roles:assign");
    expect(held).not.toContain("settings:manage");
    expect(held).not.toContain("security:manage");
    expect(held).not.toContain("moderation:approve");
  });

  it("gives a public visitor read, guest submission and tracking only", () => {
    expect([...rolePermissions("PUBLIC_VISITOR")].sort()).toEqual([
      "public:read",
      "submissions:create",
      "submissions:track",
    ]);
  });

  it("scopes every regional moderator grant except public participation", () => {
    const role = ROLE_DEFINITIONS.find((r) => r.key === "REGIONAL_MODERATOR");
    expect(role?.permissions.sort()).toEqual([
      "audit:view_own",
      "public:read",
      "submissions:create",
      "submissions:track",
    ]);
    expect(role?.scopedPermissions).toContain("moderation:approve");
    expect(role?.scopedPermissions).toContain("verification:publish");
  });

  it("gives a research analyst no approval permission at all", () => {
    const held = rolePermissions("RESEARCH_ANALYST");
    expect(held).not.toContain("moderation:approve");
    expect(held).not.toContain("moderation:review");
    expect(held).toContain("analytics:export");
  });
});

describe("geographic scope matching (Section 6.2)", () => {
  const abiaState = [{ type: "STATE" as const, stateId: ABIA }];

  it("lets an Abia-scoped moderator act on an Aba North submission", () => {
    expect(
      canActOnScopedResource({
        subject: { roleKeys: ["REGIONAL_MODERATOR"], scopes: abiaState },
        permissionRequiresScope: true,
        resource: { tier: "LOCAL", stateId: ABIA, lgaId: ABA_NORTH },
      }),
    ).toBe(true);
  });

  it("denies federal data to a state scope", () => {
    expect(
      canActOnScopedResource({
        subject: { roleKeys: ["REGIONAL_MODERATOR"], scopes: abiaState },
        permissionRequiresScope: true,
        resource: { tier: "FEDERAL" },
      }),
    ).toBe(false);
  });

  it("denies another state to a state scope", () => {
    expect(
      canActOnScopedResource({
        subject: { roleKeys: ["REGIONAL_MODERATOR"], scopes: abiaState },
        permissionRequiresScope: true,
        resource: { tier: "STATE", stateId: LAGOS },
      }),
    ).toBe(false);
  });

  it("restricts an LGA-only scope to that LGA", () => {
    const scopes = [{ type: "LGA" as const, stateId: ABIA, lgaId: ABA_NORTH }];
    const subject = { roleKeys: ["REGIONAL_MODERATOR"], scopes };
    expect(
      canActOnScopedResource({
        subject,
        permissionRequiresScope: true,
        resource: { stateId: ABIA, lgaId: ABA_NORTH },
      }),
    ).toBe(true);
    expect(
      canActOnScopedResource({
        subject,
        permissionRequiresScope: true,
        // Another LGA in the same state is outside an LGA-only scope.
        resource: { stateId: ABIA, lgaId: "lga-umuahia-north" },
      }),
    ).toBe(false);
    // A state-level resource in the same state still passes.
    expect(
      canActOnScopedResource({
        subject,
        permissionRequiresScope: true,
        resource: { stateId: ABIA },
      }),
    ).toBe(true);
  });

  it("denies a scoped role with no scopes assigned", () => {
    expect(
      canActOnScopedResource({
        subject: { roleKeys: ["REGIONAL_MODERATOR"], scopes: [] },
        permissionRequiresScope: true,
        resource: { stateId: ABIA },
      }),
    ).toBe(false);
  });

  it("passes national staff with no explicit scopes on scoped moderator rows", () => {
    expect(
      canActOnScopedResource({
        subject: { roleKeys: ["VERIFICATION_MODERATOR"], scopes: [] },
        permissionRequiresScope: true,
        resource: { stateId: LAGOS },
      }),
    ).toBe(true);
  });

  it("matches dataset and module scopes by name", () => {
    expect(
      canActOnScopedResource({
        subject: {
          roleKeys: ["DATA_ADMINISTRATOR"],
          scopes: [{ type: "DATASET", dataset: "faac-allocations" }],
        },
        permissionRequiresScope: true,
        resource: { dataset: "faac-allocations" },
      }),
    ).toBe(true);
    expect(
      canActOnScopedResource({
        subject: {
          roleKeys: ["DATA_ADMINISTRATOR"],
          scopes: [{ type: "DATASET", dataset: "faac-allocations" }],
        },
        permissionRequiresScope: true,
        resource: { dataset: "budget-lines" },
      }),
    ).toBe(false);
  });
});

describe("AuthorizationService three layers", () => {
  const authz = new AuthorizationService();

  it("allows the Abia moderator to approve an Aba North submission", () => {
    expect(
      authz.canActOn(abiaModerator(), "moderation:approve", {
        tier: "LOCAL",
        stateId: ABIA,
        lgaId: ABA_NORTH,
      }),
    ).toBe(true);
  });

  it("refuses federal approval with a federal-data message", () => {
    expect(() =>
      authz.assertCanActOn(abiaModerator(), "moderation:approve", { tier: "FEDERAL" }),
    ).toThrow(/federal data/);
  });

  it("refuses another state with an outside-scope message", () => {
    expect(() =>
      authz.assertCanActOn(abiaModerator(), "moderation:approve", { stateId: LAGOS }),
    ).toThrow(/outside the geographic scope/);
  });

  it("refuses self-approval for every role including verification moderators", () => {
    const mod = principalFor(["VERIFICATION_MODERATOR"], { id: "mod-9" });
    expect(authz.canActOn(mod, "moderation:approve", {}, "mod-9")).toBe(false);
    expect(() => authz.assertCanActOn(mod, "moderation:approve", {}, "mod-9")).toThrow(
      /own submission/,
    );
    expect(authz.canActOn(mod, "moderation:approve", {}, "someone-else")).toBe(true);
  });

  it("refuses a contributor any moderation permission", () => {
    const contributor = principalFor(["PUBLIC_CONTRIBUTOR"]);
    expect(authz.canActOn(contributor, "moderation:approve", { stateId: ABIA })).toBe(false);
    expect(authz.hasPermission(contributor, "submissions:create")).toBe(true);
  });
});

describe("guards", () => {
  const authorization = new AuthorizationService();

  function fakeContext(request: Record<string, unknown>, meta: Record<string, unknown>) {
    const reflector = {
      getAllAndOverride: (key: string) => meta[key],
    };
    const context = {
      getHandler: () => () => undefined,
      getClass: () => class FakeController {},
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { reflector: reflector as never, context };
  }

  it("lets a public visitor reach a public route with no account", async () => {
    const request: Record<string, unknown> = { headers: {} };
    const { reflector, context } = fakeContext(request, { isPublic: true });
    const authStub = { principalForToken: async () => null } as never;
    const guard = new AuthGuard(reflector, authStub);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    const user = (request.user as AuthPrincipal).kind;
    expect(user).toBe("visitor");
    expect((request.user as AuthPrincipal).roleKeys).toEqual(["PUBLIC_VISITOR"]);
  });

  it("refuses a protected route with no token", async () => {
    const { reflector, context } = fakeContext({ headers: {} }, {});
    const guard = new AuthGuard(reflector, { principalForToken: async () => null } as never);
    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("resolves a staff session on a protected route", async () => {
    const request: Record<string, unknown> = {
      headers: { authorization: "Bearer good-token" },
    };
    const { reflector, context } = fakeContext(request, {});
    const guard = new AuthGuard(reflector, {
      principalForToken: async () => principalFor(["CONTENT_EDITOR"]),
    } as never);
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect((request.user as AuthPrincipal).email).toBe("user@example.ng");
  });

  it("enforces the geographic layer on a scoped route", () => {
    const meta = {
      requiredPermissions: { permissions: ["moderation:approve"], any: false },
      scopedResource: true,
    };
    const ok = fakeContext(
      {
        user: abiaModerator(),
        body: { stateId: ABIA, lgaId: ABA_NORTH, submittedById: "citizen-1" },
        params: {},
        headers: {},
      },
      meta,
    );
    const guard = new PermissionsGuard(ok.reflector, authorization);
    expect(guard.canActivate(ok.context)).toBe(true);

    const federal = fakeContext(
      {
        user: abiaModerator(),
        body: { tier: "FEDERAL", submittedById: "citizen-1" },
        params: {},
        headers: {},
      },
      meta,
    );
    const guard2 = new PermissionsGuard(federal.reflector, authorization);
    expect(() => guard2.canActivate(federal.context)).toThrow(ForbiddenException);
    expect(() => guard2.canActivate(federal.context)).toThrow(/federal data/);
  });

  it("blocks a privileged account that has not verified MFA", () => {
    const pending = principalFor(["SUPER_ADMINISTRATOR"], { mfaVerified: false });
    const { reflector, context } = fakeContext(
      { user: pending, body: {}, params: {}, headers: {} },
      { requiredPermissions: { permissions: ["users:manage"], any: false } },
    );
    const guard = new PermissionsGuard(reflector, authorization);
    expect(() => guard.canActivate(context)).toThrow(/MFA enrolment/);

    const verified = principalFor(["SUPER_ADMINISTRATOR"], { mfaVerified: true });
    const ok = fakeContext(
      { user: verified, body: {}, params: {}, headers: {} },
      { requiredPermissions: { permissions: ["users:manage"], any: false } },
    );
    expect(new PermissionsGuard(ok.reflector, authorization).canActivate(ok.context)).toBe(true);
  });

  it("refuses a visitor any moderation permission", () => {
    const visitor = principalFor(["PUBLIC_VISITOR"], { kind: "visitor", id: null });
    const { reflector, context } = fakeContext(
      { user: visitor, body: {}, params: {}, headers: {} },
      { requiredPermissions: { permissions: ["moderation:approve"], any: false } },
    );
    const guard = new PermissionsGuard(reflector, authorization);
    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});

describe("password hashing", () => {
  const passwords = new PasswordService();

  it("hashes with scrypt and verifies, rejecting wrong passwords", async () => {
    const stored = await passwords.hash("correct horse battery staple");
    expect(stored.startsWith("scrypt:16384:8:1:")).toBe(true);
    expect(stored).not.toContain("correct horse");
    await expect(passwords.verify("correct horse battery staple", stored)).resolves.toBe(true);
    await expect(passwords.verify("wrong password", stored)).resolves.toBe(false);
  });
});

describe("TOTP MFA", () => {
  const totp = new TotpService();
  const previousKey = process.env.AUTH_MFA_ENCRYPTION_KEY;

  beforeAll(() => {
    process.env.AUTH_MFA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  });

  afterAll(() => {
    if (previousKey === undefined) delete process.env.AUTH_MFA_ENCRYPTION_KEY;
    else process.env.AUTH_MFA_ENCRYPTION_KEY = previousKey;
  });

  it("generates and verifies codes, rejecting wrong ones", () => {
    const secret = totp.generateSecret();
    const at = new Date("2026-12-15T10:00:00.000Z");
    const code = totp.generateCode(secret, at);
    expect(code).toMatch(/^\d{6}$/);
    expect(totp.verifyCode(secret, code, at)).toBe(true);
    expect(totp.verifyCode(secret, code === "000000" ? "111111" : "000000", at)).toBe(false);
  });

  it("encrypts secrets at rest so ciphertext never contains the plaintext", () => {
    const secret = totp.generateSecret();
    const encrypted = totp.encryptSecret(secret);
    expect(encrypted.startsWith("v1:")).toBe(true);
    expect(encrypted).not.toContain(secret);
    expect(totp.decryptSecret(encrypted)).toBe(secret);
  });

  it("builds an otpauth URL with the RepWatch issuer", () => {
    const url = totp.keyUri("JBSWY3DPEHPK3PXP", "mod@example.ng");
    expect(url.startsWith("otpauth://totp/")).toBe(true);
    expect(url).toContain("issuer=RepWatch%20NG");
    expect(url).toContain("secret=JBSWY3DPEHPK3PXP");
  });
});

describe("audit log service", () => {
  const authorization = new AuthorizationService();

  function fakePrisma() {
    const created: Record<string, unknown>[] = [];
    let lastWhere: Record<string, unknown> | undefined;
    return {
      created,
      where: () => lastWhere,
      auditLog: {
        create: async ({ data }: { data: Record<string, unknown> }) => {
          created.push(data);
          return { id: "audit-1", ...data };
        },
        findMany: async ({ where }: { where: Record<string, unknown> }) => {
          lastWhere = where;
          return [];
        },
      },
    };
  }

  it("records previous and new values and exposes no edit path on the service", () => {
    const prisma = fakePrisma();
    const service = new AuditService(prisma as never, authorization);
    expect(
      (service as unknown as Record<string, unknown>).update,
    ).toBeUndefined();
    expect(
      (service as unknown as Record<string, unknown>).remove,
    ).toBeUndefined();
  });

  it("records an action with previous and new values", async () => {
    const prisma = fakePrisma();
    const service = new AuditService(prisma as never, authorization);
    await service.record({
      actorId: "admin-1",
      action: "user_role.assign",
      resourceType: "User",
      resourceId: "user-2",
      previousValue: { roleKeys: ["PUBLIC_CONTRIBUTOR"] },
      newValue: { roleKeys: ["PUBLIC_CONTRIBUTOR", "REGIONAL_MODERATOR"] },
    });
    expect(prisma.created[0]).toMatchObject({
      actorId: "admin-1",
      action: "user_role.assign",
      previousValue: { roleKeys: ["PUBLIC_CONTRIBUTOR"] },
      newValue: { roleKeys: ["PUBLIC_CONTRIBUTOR", "REGIONAL_MODERATOR"] },
    });
  });

  it("restricts audit:view_own callers to their own rows at the query layer", async () => {
    const prisma = fakePrisma();
    const service = new AuditService(prisma as never, authorization);
    const own = principalFor(["VERIFICATION_MODERATOR"], { id: "mod-1" });
    await service.listFor(own, {});
    expect(prisma.where()).toMatchObject({ actorId: "mod-1" });
  });

  it("refuses callers with no audit permission", async () => {
    const prisma = fakePrisma();
    const service = new AuditService(prisma as never, authorization);
    const analyst = principalFor(["RESEARCH_ANALYST"]);
    await expect(service.listFor(analyst, {})).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe("admin target rules", () => {
  const authorization = new AuthorizationService();

  function serviceWith(user: Record<string, unknown>) {
    const prisma = {
      user: { findUnique: async () => user },
    };
    return new IdentityService(
      prisma as never,
      new PasswordService(),
      { record: async () => "audit-x" } as never,
      authorization,
    );
  }

  it("stops a platform administrator creating an administrator account", async () => {
    const prisma = { user: { findUnique: async () => null } };
    const service = new IdentityService(
      prisma as never,
      new PasswordService(),
      { record: async () => "audit-x" } as never,
      authorization,
    );
    const actor = principalFor(["PLATFORM_ADMINISTRATOR"]);
    await expect(
      service.createUser(
        actor,
        {
          email: "new-admin@example.ng",
          name: "New Admin",
          password: "long enough password",
          roleKeys: ["SUPER_ADMINISTRATOR"],
        },
        {},
      ),
    ).rejects.toThrow(/moderators and non-admin staff only/);
  });

  it("stops a platform administrator scoping a user who holds an admin role", async () => {
    const service = serviceWith({
      id: "admin-user",
      userRoles: [{ role: { key: "DATA_ADMINISTRATOR" } }],
      geographicScopes: [],
    });
    const actor = principalFor(["PLATFORM_ADMINISTRATOR"]);
    await expect(
      service.assignScope(
        actor,
        "admin-user",
        { scope: { type: "STATE", stateId: ABIA } },
        {},
      ),
    ).rejects.toThrow(/administrator scopes belong/);
  });

  it("refuses to create a public visitor account row", async () => {
    const prisma = { user: { findUnique: async () => null } };
    const service = new IdentityService(
      prisma as never,
      new PasswordService(),
      { record: async () => "audit-x" } as never,
      authorization,
    );
    const actor = principalFor(["SUPER_ADMINISTRATOR"]);
    await expect(
      service.createUser(
        actor,
        {
          email: "visitor@example.ng",
          name: "Visitor",
          password: "long enough password",
          roleKeys: ["PUBLIC_VISITOR"],
        },
        {},
      ),
    ).rejects.toThrow(/no account row/);
  });
});

describe("money formatting", () => {
  it("formats the blueprint example with grouped naira and two decimals", () => {
    expect(formatNaira("1250000000")).toBe("₦1,250,000,000.00");
    expect(formatNaira("1250000000.5")).toBe("₦1,250,000,000.50");
  });

  it("treats null as not published, never zero", () => {
    expect(formatNaira(null)).toBe("Not published");
    expect(formatNaira(undefined)).toBe("Not published");
    expect(formatNaira("0")).toBe("₦0.00");
  });

  it("rounds half up on the third decimal without float drift", () => {
    expect(formatNaira("999.995")).toBe("₦1,000.00");
    expect(formatNaira("1.004")).toBe("₦1.00");
  });

  it("formats negatives with a leading minus", () => {
    expect(formatNaira("-2500")).toBe("-₦2,500.00");
  });
});
