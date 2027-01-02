"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { apiBase } from "@/lib/api";

/**
 * Reset password (Section 13 auth group). The token arrives in the
 * ?token= parameter of the emailed link. Completing the reset sets a
 * new password and revokes every existing staff session, so a leaked
 * old credential stops working everywhere.
 */
function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const tokenFromUrl = searchParams.get("token") ?? "";
  const [token, setToken] = React.useState(tokenFromUrl);
  const [newPassword, setNewPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${apiBase()}/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword }),
        cache: "no-store",
      });
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        throw new Error(payload?.message ?? "The reset token is invalid or expired.");
      }
      setDone(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The reset could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="mt-8 max-w-xl space-y-3 rounded-md border border-border bg-surface p-5 text-sm">
        <p role="status" className="font-medium text-foreground">Password updated.</p>
        <p className="text-muted-foreground">
          Every existing sign-in session for this account was revoked. Sign in with the new password.
        </p>
        <Link href="/login" className="font-medium text-primary underline underline-offset-4">
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-8 max-w-xl space-y-4 rounded-md border border-border bg-surface p-5">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="reset-token" className="text-sm font-medium text-foreground">Reset token</label>
        <Input id="reset-token" type="text" autoComplete="off" required value={token} onChange={(e) => setToken(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="reset-new" className="text-sm font-medium text-foreground">New password</label>
        <Input id="reset-new" type="password" autoComplete="new-password" required minLength={10} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        <p className="text-xs text-muted-foreground">At least 10 characters.</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="reset-confirm" className="text-sm font-medium text-foreground">Confirm new password</label>
        <Input id="reset-confirm" type="password" autoComplete="new-password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" disabled={busy || !token || newPassword.length < 10 || newPassword !== confirm}>
        {busy ? "Updating" : "Set new password"}
      </Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Reset your password"
        description="Use the one-time link from the reset email. The link expires after one hour and works once."
      />
      <React.Suspense fallback={<p className="mt-8 text-sm text-muted-foreground">Loading the reset form.</p>}>
        <ResetPasswordForm />
      </React.Suspense>
    </main>
  );
}
