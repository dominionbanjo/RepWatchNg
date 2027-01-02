"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { adminFetch, adminPost, adminErrorMessage } from "@/lib/admin-api";
import { formatDateTime } from "@/lib/format";

interface MeView {
  id: string | null;
  email: string | null;
  name: string;
  roleKeys: string[];
  permissions: string[];
  mfaRequired: boolean;
  mfaVerified: boolean;
}

interface SessionView {
  id: string;
  createdAt: string;
  expiresAt: string;
  ipAddress: string | null;
  userAgent: string | null;
  mfaVerified: boolean;
  current: boolean;
}

/**
 * Stage 13 settings: the signed-in account, its MFA state, and live
 * session management (list, revoke one, revoke everywhere else).
 * Privileged accounts must enrol and verify MFA before admin
 * endpoints answer; enrolment and verification live here and on the
 * login page.
 */
function AdminSettings() {
  const [me, setMe] = React.useState<MeView | null>(null);
  const [sessions, setSessions] = React.useState<SessionView[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [enrolment, setEnrolment] = React.useState<{ otpauthUrl: string; secret: string } | null>(null);
  const [code, setCode] = React.useState("");

  const load = React.useCallback(async () => {
    try {
      const [meResult, sessionRows] = await Promise.all([
        adminFetch<MeView>("/auth/me"),
        adminFetch<SessionView[]>("/auth/sessions"),
      ]);
      setMe(meResult);
      setSessions(sessionRows);
      setError(null);
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (sessionId: string) => {
    setError(null);
    setNotice(null);
    try {
      await adminFetch(`/auth/sessions/${sessionId}`, { method: "DELETE" });
      setNotice("Session revoked. It can no longer call the staff API.");
      await load();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  };

  const revokeOthers = async () => {
    setError(null);
    setNotice(null);
    try {
      const result = await adminPost<{ revokedCount: number }>("/auth/sessions/revoke-others", {});
      setNotice(`Revoked ${result.revokedCount} other session(s). This session stays signed in.`);
      await load();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  };

  const enroll = async () => {
    setError(null);
    try {
      const result = await adminPost<{ secret: string; otpauthUrl: string }>("/auth/mfa/enroll", {});
      setEnrolment(result);
      setNotice("Add the secret to your authenticator app, then confirm with the six digit code. Shown once.");
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  };

  const verify = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await adminPost("/auth/mfa/verify", { code });
      setNotice("Authenticator verified for this session.");
      setEnrolment(null);
      setCode("");
      await load();
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  };

  if (error && !me) {
    return <p role="alert" className="text-sm text-destructive">{error}</p>;
  }

  return (
    <div className="space-y-6">
      {error ? (
        <p role="alert" className="text-sm text-destructive">{error}</p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-muted-foreground">{notice}</p>
      ) : null}

      <Card>
        <CardHeader><CardTitle className="text-base">Account</CardTitle></CardHeader>
        <CardContent className="space-y-1 text-sm text-muted-foreground">
          {me ? (
            <>
              <p><span className="font-medium text-foreground">Name:</span> {me.name}</p>
              <p><span className="font-medium text-foreground">Email:</span> {me.email ?? "Not published"}</p>
              <p><span className="font-medium text-foreground">Roles:</span> {me.roleKeys.join(", ") || "None"}</p>
              <p>
                <span className="font-medium text-foreground">MFA:</span>{" "}
                {me.mfaVerified ? "Verified on this session." : me.mfaRequired ? "Required before admin endpoints answer." : "Not required for this account."}
              </p>
            </>
          ) : (
            <p>Loading account.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Authenticator (MFA)</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          {enrolment ? (
            <form onSubmit={verify} className="space-y-3">
              <p className="text-muted-foreground">
                Secret (shown once): <code className="font-mono">{enrolment.secret}</code>
              </p>
              <p className="break-all text-muted-foreground">{enrolment.otpauthUrl}</p>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="settings-mfa-code" className="text-sm font-medium text-foreground">
                  Six digit code
                </label>
                <Input
                  id="settings-mfa-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </div>
              <Button type="submit" disabled={code.length !== 6}>Verify and enable</Button>
            </form>
          ) : (
            <Button type="button" variant="outline" onClick={() => void enroll()}>
              Enrol an authenticator
            </Button>
          )}
          <p className="text-xs text-muted-foreground">
            Enrolment is refused once MFA is enabled on the account. Privileged roles need a verified code on
            the current session before moderation and admin endpoints answer.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Active sessions</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          {sessions.length === 0 ? (
            <p className="text-muted-foreground">No live sessions listed.</p>
          ) : (
            <ul className="space-y-2">
              {sessions.map((session) => (
                <li key={session.id} className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-2 last:border-0">
                  <span className="text-muted-foreground">
                    {session.current ? "This session" : "Session"}: signed in {formatDateTime(session.createdAt)},
                    expires {formatDateTime(session.expiresAt)}
                    {session.userAgent ? `, ${session.userAgent}` : ""}
                    {session.ipAddress ? `, ${session.ipAddress}` : ""}
                    {session.mfaVerified ? ", MFA verified" : ""}
                  </span>
                  {!session.current ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => void revoke(session.id)}>
                      Revoke
                    </Button>
                  ) : (
                    <span className="rounded-md bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">Current</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => void revokeOthers()}>
            Revoke all other sessions
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

export { AdminSettings };
