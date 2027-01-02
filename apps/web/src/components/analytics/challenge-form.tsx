"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiBase } from "@/lib/analytics-api";

interface ChallengeFormProps {
  jurisdictionType: "FEDERAL" | "STATE" | "LGA";
  jurisdictionSlug: string;
  jurisdictionName: string;
}

/**
 * Transparency Index challenge intake (Stage 12). Submitting stores the
 * challenge for moderator review. It changes no score by itself, which
 * the success message states plainly.
 */
function ChallengeForm({ jurisdictionType, jurisdictionSlug, jurisdictionName }: ChallengeFormProps) {
  const [componentKey, setComponentKey] = React.useState<string>("publishedBudgets");
  const [message, setMessage] = React.useState("");
  const [contactEmail, setContactEmail] = React.useState("");
  const [supportingUrl, setSupportingUrl] = React.useState("");
  const [status, setStatus] = React.useState<"idle" | "sending" | "done" | "error">("idle");
  const [reference, setReference] = React.useState<string | null>(null);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setStatus("sending");
    try {
      const response = await fetch(`${apiBase()}/analytics/transparency-index/challenges`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          jurisdictionType,
          jurisdictionSlug,
          componentKey,
          message,
          ...(contactEmail.trim() ? { contactEmail: contactEmail.trim() } : {}),
          ...(supportingUrl.trim() ? { supportingUrl: supportingUrl.trim() } : {}),
        }),
      });
      if (!response.ok) throw new Error("challenge request failed");
      const body = (await response.json()) as { reference?: string; id?: string };
      setReference(body.reference ?? body.id ?? null);
      setStatus("done");
    } catch {
      setStatus("error");
    }
  }

  if (status === "done") {
    return (
      <div className="rounded-lg border border-border bg-surface p-4" role="status">
        <p className="font-medium text-foreground">Challenge received{reference ? ` (reference ${reference})` : ""}.</p>
        <p className="mt-1 text-sm text-muted-foreground">
          It is stored for moderator review and changes no score until the evidence is checked and a correction is published
          through the methodology process for {jurisdictionName}.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-lg border border-border bg-surface p-4">
      <div className="space-y-2">
        <Label htmlFor="challenge-component">Component being challenged</Label>
        <Select value={componentKey} onValueChange={setComponentKey}>
          <SelectTrigger id="challenge-component">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="publishedBudgets">Published budgets (20 percent)</SelectItem>
            <SelectItem value="implementationReports">Implementation reports (20 percent)</SelectItem>
            <SelectItem value="procurementRecords">Procurement records (20 percent)</SelectItem>
            <SelectItem value="allocationInformation">Allocation information (15 percent)</SelectItem>
            <SelectItem value="projectData">Project data (15 percent)</SelectItem>
            <SelectItem value="timeliness">Timeliness (10 percent)</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="challenge-message">What is wrong or missing?</Label>
        <Textarea
          id="challenge-message"
          required
          minLength={20}
          maxLength={4000}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          placeholder="Describe the evidence, for example a published document RepWatch has not collected, with its date and publisher."
        />
        <p className="text-xs text-muted-foreground">At least 20 characters. Challenges are read by moderators before any score changes.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="challenge-email">Contact email (optional)</Label>
          <Input id="challenge-email" type="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="challenge-url">Supporting source URL (optional)</Label>
          <Input id="challenge-url" type="url" value={supportingUrl} onChange={(event) => setSupportingUrl(event.target.value)} />
        </div>
      </div>
      {status === "error" ? (
        <p className="text-sm text-destructive" role="alert">
          The challenge could not be sent. Please try again, or keep the evidence and retry when the API is reachable.
        </p>
      ) : null}
      <Button type="submit" disabled={status === "sending" || message.trim().length < 20}>
        {status === "sending" ? "Sending challenge" : "Submit challenge"}
      </Button>
    </form>
  );
}

export { ChallengeForm };
