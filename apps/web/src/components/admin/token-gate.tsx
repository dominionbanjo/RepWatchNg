"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { clearAdminToken, getAdminToken, setAdminToken } from "@/lib/admin-api";

/**
 * Staff token gate for the admin surfaces. The token comes from
 * POST /auth/login on the API and is kept in sessionStorage for this
 * tab only. The gate never displays, logs or persists it anywhere else.
 */
function TokenGate({ children }: { children: (token: string, clear: () => void) => React.ReactNode }) {
  const [token, setToken] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState("");
  const [loaded, setLoaded] = React.useState(false);

  React.useEffect(() => {
    setToken(getAdminToken());
    setLoaded(true);
  }, []);

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    setAdminToken(draft);
    setToken(draft.trim());
    setDraft("");
  };

  const clear = () => {
    clearAdminToken();
    setToken(null);
  };

  if (!loaded) {
    return <p className="text-sm text-muted-foreground">Loading admin access.</p>;
  }

  if (!token) {
    return (
      <form onSubmit={save} className="max-w-xl space-y-4 rounded-md border border-border bg-surface p-5">
        <h2 className="text-base font-semibold text-foreground">Staff sign-in token required</h2>
        <p className="text-sm text-muted-foreground">
          These pages act on the staff API. Sign in at{" "}
          <a href="/login" className="font-medium text-primary underline underline-offset-4">
            Staff sign-in
          </a>{" "}
          first (with your authenticator code for privileged accounts), then paste the returned token here if
          prompted. It stays in this tab only and is sent as a bearer token. Your role and geographic scope
          decide what you can see and do: the server enforces both on every request.
        </p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="admin-token" className="text-sm font-medium text-foreground">
            Staff token
          </label>
          <Input
            id="admin-token"
            type="password"
            autoComplete="off"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Paste the token from the sign-in response"
          />
        </div>
        <Button type="submit" disabled={!draft.trim()}>
          Use this token
        </Button>
      </form>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <span>Staff token active for this tab.</span>
        <Button type="button" variant="outline" size="sm" onClick={clear}>
          Remove token
        </Button>
      </div>
      {children(token, clear)}
    </div>
  );
}

export { TokenGate };
