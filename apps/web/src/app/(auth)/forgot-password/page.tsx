"use client";

import * as React from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/shared/page-header";
import { apiBase } from "@/lib/api";

/**
 * Forgot password (Section 13 auth group). The API always answers the
 * same generic acceptance whether or not the account exists, so this
 * page shows the same confirmation either way. A real account gets a
 * single-use, one-hour reset link by email from the operator mailer.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`${apiBase()}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
        cache: "no-store",
      });
      if (!response.ok) throw new Error("The request could not be completed. Try again in a minute.");
      setSent(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The request could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-[1440px] px-6 pb-16 pt-8">
      <PageHeader
        title="Forgot your password?"
        description="Enter the email on your staff account and we will send a sign-in reset link if the account exists."
      />
      {sent ? (
        <div className="mt-8 max-w-xl space-y-3 rounded-md border border-border bg-surface p-5 text-sm">
          <p role="status" className="font-medium text-foreground">
            If that account exists, a reset link is on its way.
          </p>
          <p className="text-muted-foreground">
            The link works once and expires after one hour. Signing in anywhere else stays unaffected until
            the reset is completed.
          </p>
          <Link href="/login" className="font-medium text-primary underline underline-offset-4">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8 max-w-xl space-y-4 rounded-md border border-border bg-surface p-5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="forgot-email" className="text-sm font-medium text-foreground">Email</label>
            <Input id="forgot-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" disabled={busy || !email}>
              {busy ? "Sending" : "Send reset link"}
            </Button>
            <Link href="/login" className="text-sm font-medium text-primary underline underline-offset-4">
              Back to sign in
            </Link>
          </div>
        </form>
      )}
    </main>
  );
}
