"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { apiBase } from "@/lib/api";
import { setAdminToken } from "@/lib/admin-api";

interface LoginResponse {
  accessToken: string;
  mfaRequired?: boolean;
  mfaEnrolled?: boolean;
  user?: { mfaRequired?: boolean; mfaVerified?: boolean };
}

async function postJson<T>(path: string, body: unknown, token?: string): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${apiBase()}${path}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const payload = (await response.json().catch(() => null)) as (T & { message?: string }) | null;
  if (!response.ok) {
    throw new Error(payload?.message ?? "The sign-in request could not be completed.");
  }
  return payload as T;
}

/**
 * Staff sign-in (Section 13 auth group). Email and password go to
 * POST /auth/login; privileged accounts then confirm a six digit TOTP
 * code at POST /auth/mfa/verify before admin endpoints answer. The
 * token is kept in sessionStorage for this tab only, through the same
 * slot the admin token gate reads.
 */
export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [mfaCode, setMfaCode] = React.useState("");
  const [pendingToken, setPendingToken] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const finish = (token: string) => {
    setAdminToken(token);
    router.push("/admin");
  };

  const signIn = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await postJson<LoginResponse>("/auth/login", { email, password });
      // The login response carries mfaRequired when the account has MFA
      // enrolled but no code was verified yet; ask for the code next.
      const needsMfa = Boolean(result.mfaRequired || result.user?.mfaRequired);
      if (needsMfa && !result.user?.mfaVerified) {
        setPendingToken(result.accessToken);
        setError("This account needs its six digit authenticator code to continue.");
        return;
      }
      finish(result.accessToken);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The sign-in request could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  const verifyMfa = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pendingToken) return;
    setBusy(true);
    setError(null);
    try {
      await postJson("/auth/mfa/verify", { code: mfaCode }, pendingToken);
      finish(pendingToken);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The code could not be verified.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Staff sign-in"
        description="Staff and verified contributor accounts only. Public pages need no account."
      />
      {!pendingToken ? (
        <form onSubmit={signIn} className="mt-8 max-w-xl space-y-4 rounded-md border border-border bg-surface p-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-email" className="text-sm font-medium text-foreground">Email</label>
            <Input id="login-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-password" className="text-sm font-medium text-foreground">Password</label>
            <Input id="login-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" disabled={busy || !email || !password}>
              {busy ? "Signing in" : "Sign in"}
            </Button>
            <Link href="/forgot-password" className="text-sm font-medium text-primary underline underline-offset-4">
              Forgot your password?
            </Link>
          </div>
        </form>
      ) : (
        <form onSubmit={verifyMfa} className="mt-8 max-w-xl space-y-4 rounded-md border border-border bg-surface p-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-mfa" className="text-sm font-medium text-foreground">
              Authenticator code
            </label>
            <Input
              id="login-mfa"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              required
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              placeholder="Six digits from your authenticator app"
            />
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <Button type="submit" disabled={busy || mfaCode.length !== 6}>
            {busy ? "Verifying" : "Verify code and continue"}
          </Button>
        </form>
      )}
    </main>
  );
}
