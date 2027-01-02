import { BadRequestException, ForbiddenException, HttpException } from "@nestjs/common";
import {
  createPublicLocationSchema,
  isPrivateOfficialFieldKey,
} from "@repwatch/shared";
import { AuthService } from "../../src/modules/identity/auth.service";
import { AuthRateLimitInterceptor } from "../../src/modules/identity/auth-rate-limit.interceptor";
import { CsrfOriginGuard } from "../../src/modules/identity/guards";
import { PasswordService } from "../../src/modules/identity/password.service";
import { TotpService } from "../../src/modules/identity/totp.service";
import type { AuthPrincipal } from "../../src/modules/identity/identity.types";
import {
  MagicByteEvidenceScanner,
  MemoryEvidenceStorage,
  clampSignedUrlTtl,
  containsActiveContent,
  createS3SignedGetUrl,
  verifyS3SignedGetUrl,
} from "../../src/modules/public-submissions/evidence-storage";
import {
  buildAlertPayload,
  buildSourceHealth,
  isCronExpression,
  resolveSchedule,
  sendAlertWebhook,
} from "../../src/modules/ingestion/schedule";

/**
 * Stage 13 security hardening and production scheduling units. Each
 * block names the acceptance rule it protects: private evidence only
 * via signed URLs, no private fields on public profiles, schedules
 * only for licence-recorded sources, and auth abuse controls.
 */

describe("signed evidence URLs (Stage 13)", () => {
  const input = {
    endpoint: "http://s3:9000",
    bucket: "repwatch-evidence",
    key: "citizen-submissions/RW-REP-1/ab-photo.jpg",
    accessKeyId: "repwatch_admin",
    secretAccessKey: "test-secret-value",
    region: "us-east-1",
    expiresInSeconds: 300,
    now: new Date("2027-01-02T10:00:00.000Z"),
  };

  it("mints a verifiable SigV4 URL and rejects tampering and expiry", () => {
    const url = createS3SignedGetUrl(input);
    expect(url).toContain("X-Amz-Signature=");
    expect(verifyS3SignedGetUrl(url, { secretAccessKey: "test-secret-value", region: "us-east-1" }, input.now)).toBe(true);
    const tampered = url.replace("ab-photo.jpg", "other-photo.jpg");
    expect(verifyS3SignedGetUrl(tampered, { secretAccessKey: "test-secret-value", region: "us-east-1" }, input.now)).toBe(false);
    expect(
      verifyS3SignedGetUrl(url, { secretAccessKey: "test-secret-value", region: "us-east-1" }, new Date("2027-01-02T10:06:00.000Z")),
    ).toBe(false);
    expect(verifyS3SignedGetUrl(url, { secretAccessKey: "wrong-secret", region: "us-east-1" }, input.now)).toBe(false);
  });

  it("clamps lifetimes to the 30 second to 1 hour window", () => {
    expect(clampSignedUrlTtl(undefined)).toBe(300);
    expect(clampSignedUrlTtl(10)).toBe(30);
    expect(clampSignedUrlTtl(24 * 3600)).toBe(3600);
  });

  it("memory storage mints URLs the same verifier accepts", async () => {
    const storage = new MemoryEvidenceStorage();
    const { storageKey } = await storage.putEvidence({
      reference: "RW-REP-9",
      bytes: Buffer.from("pixels"),
      fileName: "site photo.jpg",
    });
    const url = await storage.createSignedUrl(storageKey, 600);
    // File names are sanitised into the storage key (spaces become dashes).
    expect(url).toContain("-site-photo.jpg");
    expect(verifyS3SignedGetUrl(url, { secretAccessKey: "memory-secret-key", region: "us-east-1" })).toBe(true);
  });
});

describe("evidence scanner hardening (Stage 13)", () => {
  const scanner = new MagicByteEvidenceScanner();
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);

  it("accepts clean evidence of the declared type", async () => {
    await expect(scanner.scan({ mimeType: "image/jpeg", bytes: jpeg })).resolves.toBe("CLEAN");
    const pdf = Buffer.from("%PDF-1.7\n% clean budget scan\n");
    await expect(scanner.scan({ mimeType: "application/pdf", bytes: pdf })).resolves.toBe("CLEAN");
  });

  it("flags wrong magic bytes and active-content polyglots", async () => {
    await expect(scanner.scan({ mimeType: "image/jpeg", bytes: Buffer.from("<html>not a jpeg") })).resolves.toBe("FLAGGED");
    const polyglot = Buffer.concat([jpeg, Buffer.from("<script>alert(1)</script>")]);
    await expect(scanner.scan({ mimeType: "image/jpeg", bytes: polyglot })).resolves.toBe("FLAGGED");
    const scriptedPdf = Buffer.from("%PDF-1.7\n/OpenAction /JavaScript app.alert(1)\n");
    await expect(scanner.scan({ mimeType: "application/pdf", bytes: scriptedPdf })).resolves.toBe("FLAGGED");
    expect(containsActiveContent(Buffer.from("<?php system($_GET['c']);"))).toBe(true);
  });
});

describe("public profile privacy (Stage 13)", () => {
  it("rejects private field keys and private location kinds at the schema", () => {
    expect(isPrivateOfficialFieldKey("privatePhoneNumber")).toBe(true);
    expect(isPrivateOfficialFieldKey("residentialAddress")).toBe(true);
    expect(isPrivateOfficialFieldKey("publicAddress")).toBe(false);
    const withPrivateKey = createPublicLocationSchema.safeParse({
      kind: "OFFICIAL_OFFICE_ADDRESS",
      publicAddress: "Federal Secretariat, Abuja",
      residentialAddress: "1 Private Close",
      primarySourceRecordId: "src-1",
    });
    expect(withPrivateKey.success).toBe(false);
    const privateKind = createPublicLocationSchema.safeParse({
      kind: "HOME_ADDRESS",
      label: "Home",
      primarySourceRecordId: "src-1",
    });
    expect(privateKind.success).toBe(false);
  });
});

describe("scheduled collection derivation (Stage 13)", () => {
  const base = {
    slug: "bpp-nocopo",
    connectorKey: "bpp-nocopo",
    licenceName: "Open Data Licence",
    baseUrl: "https://www.bpp.gov.ng/downloads/",
    isActive: true,
  };

  it("prefers an explicit cron, then named frequencies, in Africa/Lagos by default", () => {
    expect(resolveSchedule({ ...base, updateSchedule: "30 2 * * *" })?.cron).toBe("30 2 * * *");
    const weekly = resolveSchedule({ ...base, collectionFrequency: "weekly" });
    expect(weekly?.cron).toBe("23 3 * * 1");
    expect(weekly?.timezone).toBe("Africa/Lagos");
    expect(resolveSchedule({ ...base, collectionFrequency: "DAILY" })?.basis).toBe("collectionFrequency");
  });

  it("never schedules unlicenced, inactive, manual or malformed sources", () => {
    expect(resolveSchedule({ ...base, licenceName: null, collectionFrequency: "daily" })).toBeNull();
    expect(resolveSchedule({ ...base, isActive: false, collectionFrequency: "daily" })).toBeNull();
    expect(resolveSchedule({ ...base, baseUrl: null, collectionFrequency: "daily" })).toBeNull();
    expect(resolveSchedule({ ...base, collectionFrequency: "manual" })).toBeNull();
    expect(isCronExpression("not a cron at all here")).toBe(false);
    expect(isCronExpression("*/15 2 * * 1-5")).toBe(true);
    // A malformed explicit schedule falls back to the named frequency.
    expect(resolveSchedule({ ...base, updateSchedule: "sometimes", collectionFrequency: "monthly" })?.cron).toBe("37 3 1 * *");
  });

  it("aggregates source health: failures never manufacture freshness", () => {
    const now = new Date("2027-01-10T12:00:00.000Z");
    const health = buildSourceHealth(
      [
        {
          slug: "budget-office",
          name: "Budget Office",
          connectorKey: "budget-office",
          licenceName: "Licence",
          baseUrl: "https://budgetoffice.gov.ng/",
          jobs: [
            { status: "COMPLETED", createdAt: new Date("2027-01-09T03:00:00.000Z"), finishedAt: new Date("2027-01-09T03:05:00.000Z") },
            { status: "FAILED", createdAt: new Date("2027-01-10T03:00:00.000Z"), finishedAt: new Date("2027-01-10T03:01:00.000Z"), errorSummary: "upstream 503" },
          ],
        },
        { slug: "never-ran", name: "Never Ran", connectorKey: null, jobs: [] },
      ],
      now,
      48,
    );
    const budget = health.find((entry) => entry.slug === "budget-office");
    expect(budget?.lastSuccessAt).toBe("2027-01-09T03:05:00.000Z");
    expect(budget?.lastFailureAt).toBe("2027-01-10T03:01:00.000Z");
    expect(budget?.freshnessHours).toBeCloseTo(32.9, 1);
    expect(budget?.stale).toBe(false);
    expect(budget?.successCount).toBe(1);
    expect(budget?.failureCount).toBe(1);
    expect(health.find((entry) => entry.slug === "never-ran")?.stale).toBe(true);
  });

  it("builds alert payloads and never throws on webhook failure", async () => {
    const payload = buildAlertPayload({
      kind: "job_failed",
      sourceSlug: "bpp-nocopo",
      message: "upstream 503",
      at: new Date("2027-01-10T03:00:00.000Z"),
    });
    expect(payload.text).toContain("bpp-nocopo");
    await expect(sendAlertWebhook(payload, undefined)).resolves.toBe(false);
    const failing = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    await expect(sendAlertWebhook(payload, "https://hooks.example.test/x", failing)).resolves.toBe(false);
    const okFetch = (async () => ({ ok: true })) as unknown as typeof fetch;
    await expect(sendAlertWebhook(payload, "https://hooks.example.test/x", okFetch)).resolves.toBe(true);
  });
});

describe("auth abuse controls (Stage 13)", () => {
  function fakeContext(url: string, ip: string, body: Record<string, unknown> = {}) {
    const headers = new Map<string, string>();
    const response = { setHeader: (name: string, value: string) => headers.set(name, value) };
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ url, ip, body }),
        getResponse: () => response,
      }),
    } as unknown as Parameters<AuthRateLimitInterceptor["intercept"]>[0];
    return { context, headers };
  }

  it("rate limits repeated login attempts per IP and account", () => {
    process.env.AUTH_LOGIN_RATE_LIMIT_PER_MINUTE = "3";
    const interceptor = new AuthRateLimitInterceptor();
    const next = { handle: () => "ok" } as never;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const { context } = fakeContext("/auth/login", "203.0.113.7", { email: "a@example.ng" });
      expect(() => interceptor.intercept(context, next)).not.toThrow();
    }
    const blocked = fakeContext("/auth/login", "203.0.113.7", { email: "a@example.ng" });
    let thrown: unknown;
    try {
      interceptor.intercept(blocked.context, next);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(HttpException);
    expect((thrown as HttpException).getStatus()).toBe(429);
    expect(JSON.stringify((thrown as HttpException).getResponse())).toContain("RATE_LIMITED");
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    // A different account from the same IP has its own bucket.
    const other = fakeContext("/auth/login", "203.0.113.7", { email: "b@example.ng" });
    expect(() => interceptor.intercept(other.context, next)).not.toThrow();
    delete process.env.AUTH_LOGIN_RATE_LIMIT_PER_MINUTE;
  });

  it("CSRF origin guard only constrains cookie-only mutating requests", () => {
    const guard = new CsrfOriginGuard();
    const contextFor = (request: Record<string, unknown>) =>
      ({ switchToHttp: () => ({ getRequest: () => request }) }) as never;
    process.env.CORS_ALLOWED_ORIGINS = "https://repwatch.example.ng";
    expect(() =>
      guard.canActivate(contextFor({ method: "POST", headers: { cookie: "session=x", origin: "https://evil.example" } })),
    ).toThrow(ForbiddenException);
    expect(
      guard.canActivate(contextFor({ method: "POST", headers: { cookie: "session=x", origin: "https://repwatch.example.ng" } })),
    ).toBe(true);
    // Bearer clients (the RepWatch web admin) are never origin-checked.
    expect(
      guard.canActivate(
        contextFor({ method: "POST", headers: { cookie: "x=1", origin: "https://evil.example", authorization: "Bearer tok" } }),
      ),
    ).toBe(true);
    expect(guard.canActivate(contextFor({ method: "GET", headers: { cookie: "x=1" } }))).toBe(true);
    delete process.env.CORS_ALLOWED_ORIGINS;
  });
});

describe("password reset and session management (Stage 13)", () => {
  const passwords = new PasswordService();
  const vendorAudit = { record: async () => "audit-1" };

  function makeAuth(prisma: unknown) {
    return new AuthService(
      prisma as never,
      passwords,
      new TotpService(),
      vendorAudit as never,
      { isPrivileged: () => false, hasPermission: () => false } as never,
    );
  }

  it("issues a single-use hashed token and completes the reset, revoking sessions", async () => {
    const user: Record<string, unknown> = {
      id: "user-1",
      email: "officer@example.ng",
      isActive: true,
      passwordHash: await passwords.hash("old-password-1"),
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
    };
    let revokedSessions = 0;
    const tx = {
      user: {
        update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(user, data),
      },
      session: {
        updateMany: async () => {
          revokedSessions += 1;
          return { count: 2 };
        },
      },
    };
    const prisma = {
      user: {
        findUnique: async () => user,
        findFirst: async ({ where }: { where: { passwordResetTokenHash: string } }) =>
          user.passwordResetTokenHash === where.passwordResetTokenHash ? user : null,
        update: async ({ data }: { data: Record<string, unknown> }) => Object.assign(user, data),
      },
      session: { updateMany: async () => ({ count: 0 }) },
      $transaction: async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
    };
    const auth = makeAuth(prisma);
    const accepted = await auth.requestPasswordReset({ email: "officer@example.ng" }, {});
    expect(accepted).toEqual({ accepted: true });
    expect(user.passwordResetTokenHash).toBeTruthy();
    expect(user.passwordResetTokenHash).not.toContain("old-password");

    const token = await auth.issuePasswordResetToken("user-1", "officer@example.ng", {});
    const done = await auth.resetPassword({ token, newPassword: "new-password-2" }, {});
    expect(done).toEqual({ reset: true });
    expect(await passwords.verify("new-password-2", String(user.passwordHash))).toBe(true);
    expect(user.passwordResetTokenHash).toBeNull();
    expect(revokedSessions).toBe(1);

    // The same token cannot be replayed.
    await expect(auth.resetPassword({ token, newPassword: "another-password-3" }, {})).rejects.toBeInstanceOf(BadRequestException);
  });

  it("forgot-password stays generic for unknown accounts", async () => {
    let updates = 0;
    const prisma = {
      user: {
        findUnique: async () => null,
        update: async () => {
          updates += 1;
        },
      },
    };
    const auth = makeAuth(prisma);
    await expect(auth.requestPasswordReset({ email: "ghost@example.ng" }, {})).resolves.toEqual({ accepted: true });
    expect(updates).toBe(0);
  });

  it("session revocation is owner-only unless the caller manages users", async () => {
    const sessions = [
      { id: "s-1", userId: "user-1", createdAt: new Date(), expiresAt: new Date(Date.now() + 3600_000), ipAddress: null, userAgent: "test", mfaVerifiedAt: null },
    ];
    const prisma = {
      session: {
        findMany: async () => sessions,
        findUnique: async () => ({ id: "s-9", userId: "someone-else", revokedAt: null }),
        update: async () => ({}),
      },
    };
    const principal = {
      kind: "user",
      id: "user-1",
      sessionId: "s-1",
      permissionGrants: [],
    } as unknown as AuthPrincipal;
    const auth = makeAuth(prisma);
    const list = await auth.listSessions(principal);
    expect(list).toHaveLength(1);
    expect(list[0]?.current).toBe(true);
    await expect(auth.revokeSession(principal, "s-9", {})).rejects.toBeInstanceOf(ForbiddenException);
  });
});
