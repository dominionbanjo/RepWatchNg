"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Reference lookup that opens the canonical submission status page. */
function SubmissionLookup() {
  const router = useRouter();
  const [reference, setReference] = React.useState("");
  const [error, setError] = React.useState("");

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = reference.trim().toUpperCase();
    if (!/^RW-(REP|COR)-\d{8}-[A-Z0-9]{6}$/.test(trimmed)) {
      setError("Enter the full reference number from your confirmation, for example RW-REP-20261218-AB12CD.");
      return;
    }
    router.push(`/submission/${trimmed}`);
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="submission-reference" className="text-sm font-medium text-foreground">
          Reference number
        </label>
        <Input
          id="submission-reference"
          value={reference}
          onChange={(event) => setReference(event.target.value)}
          placeholder="RW-REP-20261218-AB12CD"
        />
        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <Button type="submit">Open status page</Button>
    </form>
  );
}

export { SubmissionLookup };
