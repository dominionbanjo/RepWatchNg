"use client";

import * as React from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiBase } from "@/lib/api";
import {
  OBSERVATION_KINDS,
  OBSERVATION_KIND_LABELS,
  validateEvidenceFileList,
} from "@repwatch/shared";

interface GeoOption {
  id: string;
  name: string;
  slug: string;
}

const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint && !error ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Guest citizen project report form (Section 5.2). Values stay in the form
 * when the server rejects a submission, and file problems are reported
 * inline before anything is sent. On success the reference number links
 * straight to the status page.
 */
function ProjectReportForm({
  states,
  initialProjectName = "",
  initialProjectSlug = "",
}: {
  states: GeoOption[];
  initialProjectName?: string;
  initialProjectSlug?: string;
}) {
  const [projectName, setProjectName] = React.useState(initialProjectName);
  const [stateId, setStateId] = React.useState("");
  const [lgas, setLgas] = React.useState<GeoOption[]>([]);
  const [lgaMessage, setLgaMessage] = React.useState("");
  const [lgaId, setLgaId] = React.useState("");
  const [observationKind, setObservationKind] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [contactEmail, setContactEmail] = React.useState("");
  const [consent, setConsent] = React.useState(false);
  const [honeypot, setHoneypot] = React.useState("");
  const [files, setFiles] = React.useState<File[]>([]);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [serverError, setServerError] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [result, setResult] = React.useState<{ reference: string; statusUrl: string } | null>(null);

  const loadLgas = React.useCallback(async (nextStateId: string) => {
    setLgaId("");
    setLgas([]);
    if (!nextStateId) {
      setLgaMessage("");
      return;
    }
    setLgaMessage("Loading LGAs for the selected state.");
    try {
      const response = await fetch(`${apiBase()}/geo/states/${encodeURIComponent(nextStateId)}/lgas`);
      if (!response.ok) throw new Error("could not load LGAs");
      const rows = (await response.json()) as GeoOption[];
      setLgas(rows);
      setLgaMessage(rows.length === 0 ? "No LGAs are published for this state yet." : "");
    } catch {
      setLgaMessage("LGAs could not be loaded. Reload the page and try again.");
    }
  }, []);

  const onFiles = (next: FileList | null) => {
    const list = next ? Array.from(next) : [];
    const verdict = validateEvidenceFileList(
      list.map((file) => ({ name: file.name, mimeType: file.type, sizeBytes: file.size })),
    );
    if (!verdict.ok) {
      setErrors((prev) => ({ ...prev, files: verdict.reason ?? "file problem" }));
      setFiles([]);
      return;
    }
    setErrors((prev) => ({ ...prev, files: "" }));
    setFiles(list);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!projectName.trim()) nextErrors.projectName = "Project name is required.";
    if (!stateId) nextErrors.stateId = "Select the state where you saw this.";
    if (!lgaId) nextErrors.lgaId = "Select the LGA where you saw this.";
    if (!observationKind) nextErrors.observationKind = "Select what you observed.";
    if (description.trim().length < 20) nextErrors.description = "Describe what you saw in at least 20 characters.";
    if (!consent) nextErrors.consent = "Consent is required before the report can be stored.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const formData = new FormData();
    formData.set("projectName", projectName.trim());
    if (initialProjectSlug) formData.set("projectSlug", initialProjectSlug);
    formData.set("stateId", stateId);
    formData.set("lgaId", lgaId);
    formData.set("observationKind", observationKind);
    formData.set("description", description.trim());
    if (contactEmail.trim()) formData.set("contactEmail", contactEmail.trim());
    formData.set("consent", "true");
    if (honeypot) formData.set("website", honeypot);
    for (const file of files) formData.append("files", file);

    setSubmitting(true);
    setServerError("");
    try {
      const response = await fetch(`${apiBase()}/reports`, { method: "POST", body: formData });
      const payload = (await response.json().catch(() => null)) as
        | { reference?: string; statusUrl?: string; message?: string }
        | null;
      if (!response.ok) {
        const detail =
          payload && typeof payload === "object" && "message" in payload && typeof payload.message === "string"
            ? payload.message
            : "The report could not be saved. Your entries are still here, fix the problem and submit again.";
        throw new Error(detail);
      }
      if (!payload?.reference) throw new Error("The server saved the report but returned no reference. Use the status page lookup with the reference from the confirmation message.");
      setResult({ reference: payload.reference, statusUrl: payload.statusUrl ?? `/submission/${payload.reference}` });
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "The report could not be saved.");
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <div className="rounded-md border border-border bg-surface p-5" role="status">
        <h2 className="text-base font-semibold text-foreground">Report received as pending</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Reference number: <span className="font-mono font-medium text-foreground">{result.reference}</span>
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          Nothing from this report is public yet. A moderator reviews it first, and only an approved report appears
          on the project page. Keep the reference number to track progress.
        </p>
        <p className="mt-4">
          <Link href={result.statusUrl} className="text-sm font-medium text-primary underline underline-offset-4">
            Open the status page for {result.reference}
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <Field id="report-project-name" label="Project name" error={errors.projectName} hint="Use the name as published, if you know it.">
        <Input
          id="report-project-name"
          value={projectName}
          onChange={(event) => setProjectName(event.target.value)}
          placeholder="For example, Lagos to Ibadan expressway reconstruction"
        />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="report-state" label="State" error={errors.stateId}>
          <select
            id="report-state"
            className={selectClass}
            value={stateId}
            onChange={(event) => {
              setStateId(event.target.value);
              void loadLgas(event.target.value);
            }}
          >
            <option value="">Select a state</option>
            {states.map((state) => (
              <option key={state.id} value={state.id}>
                {state.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id="report-lga" label="LGA" error={errors.lgaId} hint={lgaMessage || undefined}>
          <select id="report-lga" className={selectClass} value={lgaId} onChange={(event) => setLgaId(event.target.value)} disabled={!stateId}>
            <option value="">Select an LGA</option>
            {lgas.map((lga) => (
              <option key={lga.id} value={lga.id}>
                {lga.name}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field id="report-observation" label="What did you observe?" error={errors.observationKind}>
        <select id="report-observation" className={selectClass} value={observationKind} onChange={(event) => setObservationKind(event.target.value)}>
          <option value="">Select an observation</option>
          {OBSERVATION_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {OBSERVATION_KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </Field>

      <Field
        id="report-description"
        label="Description"
        error={errors.description}
        hint="Say what you saw, where, and when. At least 20 characters."
      >
        <textarea
          id="report-description"
          className="min-h-32 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="For example, on Tuesday morning the northern section had graders and workers on site, and a new culvert at the stream crossing."
        />
      </Field>

      <Field
        id="report-files"
        label="Evidence files (optional)"
        error={errors.files}
        hint="Photos (jpg, png, webp) up to 10 MB each, video (mp4, webm, mov) up to 50 MB, documents (pdf) up to 25 MB. At most 10 files. Files stay private until a moderator approves the report."
      >
        <Input id="report-files" type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,application/pdf" onChange={(event) => onFiles(event.target.files)} />
        {files.length > 0 ? (
          <ul className="text-xs text-muted-foreground">
            {files.map((file) => (
              <li key={`${file.name}-${file.size}`}>
                {file.name} ({Math.round(file.size / 1024)} KB)
              </li>
            ))}
          </ul>
        ) : null}
      </Field>

      <Field id="report-email" label="Contact email (optional)" hint="Only used so a moderator can ask for more evidence. Never published.">
        <Input id="report-email" type="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} placeholder="you@example.org" />
      </Field>

      <div className="space-y-1">
        <label className="flex items-start gap-2 text-sm text-foreground" htmlFor="report-consent">
          <input id="report-consent" type="checkbox" className="mt-1" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          <span>
            I consent to RepWatch NG storing this report and its files for moderation. I understand that nothing is
            published until a moderator approves it, and that the original submission is kept on file.
          </span>
        </label>
        {errors.consent ? (
          <p className="text-xs text-destructive" role="alert">
            {errors.consent}
          </p>
        ) : null}
      </div>

      {/* Honeypot: real people leave this empty. */}
      <div className="hidden" aria-hidden="true">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(event) => setHoneypot(event.target.value)} />
        </label>
      </div>

      {serverError ? (
        <p className="rounded-md border border-destructive bg-background p-3 text-sm text-destructive" role="alert">
          {serverError}
        </p>
      ) : null}

      <Button type="submit" disabled={submitting}>
        {submitting ? "Saving report..." : "Submit report for moderation"}
      </Button>
    </form>
  );
}

export { ProjectReportForm };
