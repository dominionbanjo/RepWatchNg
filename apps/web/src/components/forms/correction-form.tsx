"use client";

import * as React from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiBase } from "@/lib/api";
import {
  CORRECTABLE_FIELDS,
  RECORD_TYPES,
  RECORD_TYPE_LABELS,
  validateEvidenceFileList,
  type CorrectionRecordType,
} from "@repwatch/shared";

const selectClass = "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm";

interface LookupField {
  fieldName: string;
  label: string;
  kind: string;
  hint: string | null;
  existingValue: string | number | null;
}

interface LookupResult {
  recordType: string;
  recordLabel: string;
  recordReference: string;
  fields: LookupField[];
}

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
 * Public correction request form (Section 8.5). The existing value is
 * looked up from the published record on the server and shown read only,
 * so the history of a correction always starts from the real published
 * figure, never from a value typed by the submitter.
 */
function CorrectionForm({
  initialRecordType = "",
  initialReference = "",
}: {
  initialRecordType?: string;
  initialReference?: string;
}) {
  const [recordType, setRecordType] = React.useState(initialRecordType);
  const [recordReference, setRecordReference] = React.useState(initialReference);
  const [lookup, setLookup] = React.useState<LookupResult | null>(null);
  const [lookupError, setLookupError] = React.useState("");
  const [lookedFor, setLookedFor] = React.useState("");
  const [fieldName, setFieldName] = React.useState("");
  const [suggestedCorrection, setSuggestedCorrection] = React.useState("");
  const [explanation, setExplanation] = React.useState("");
  const [supportingSourceUrl, setSupportingSourceUrl] = React.useState("");
  const [contactEmail, setContactEmail] = React.useState("");
  const [consent, setConsent] = React.useState(false);
  const [honeypot, setHoneypot] = React.useState("");
  const [files, setFiles] = React.useState<File[]>([]);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [serverError, setServerError] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [result, setResult] = React.useState<{ reference: string; statusUrl: string } | null>(null);

  const fieldsForType = recordType ? CORRECTABLE_FIELDS[recordType as CorrectionRecordType] : [];
  const selectedField = lookup?.fields.find((field) => field.fieldName === fieldName);
  const existingDisplay =
    selectedField?.existingValue === null || selectedField?.existingValue === undefined
      ? "Not published"
      : String(selectedField.existingValue);

  const runLookup = async () => {
    setLookupError("");
    setLookup(null);
    setFieldName("");
    if (!recordType) {
      setLookupError("Select the record type first.");
      return;
    }
    if (!recordReference.trim()) {
      setLookupError("Enter the record reference first.");
      return;
    }
    const params = new URLSearchParams({ recordType, reference: recordReference.trim() });
    try {
      const response = await fetch(`${apiBase()}/corrections/lookup?${params.toString()}`);
      const payload = (await response.json().catch(() => null)) as LookupResult | { message?: string } | null;
      if (!response.ok) {
        throw new Error(
          payload && "message" in payload && typeof payload.message === "string"
            ? payload.message
            : "That record could not be found. Check the reference and try again.",
        );
      }
      setLookup(payload as LookupResult);
      setLookedFor(`${recordType}:${recordReference.trim()}`);
    } catch (error) {
      setLookupError(error instanceof Error ? error.message : "That record could not be found.");
    }
  };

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
    if (!recordType) nextErrors.recordType = "Select the record type.";
    if (!recordReference.trim()) nextErrors.recordReference = "Record reference is required.";
    if (!fieldName) nextErrors.fieldName = "Look up the record, then select the field in error.";
    if (!suggestedCorrection.trim()) nextErrors.suggestedCorrection = "Suggested correction is required.";
    if (explanation.trim().length < 20) nextErrors.explanation = "Explain why, in at least 20 characters.";
    if (!consent) nextErrors.consent = "Consent is required before the correction can be stored.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    if (!lookup || lookedFor !== `${recordType}:${recordReference.trim()}`) {
      setServerError("Look up the record again so the field list matches the reference you entered.");
      return;
    }

    const formData = new FormData();
    formData.set("recordType", recordType);
    formData.set("recordReference", recordReference.trim());
    formData.set("fieldName", fieldName);
    formData.set("suggestedCorrection", suggestedCorrection.trim());
    formData.set("explanation", explanation.trim());
    if (supportingSourceUrl.trim()) formData.set("supportingSourceUrl", supportingSourceUrl.trim());
    if (contactEmail.trim()) formData.set("contactEmail", contactEmail.trim());
    formData.set("consent", "true");
    if (honeypot) formData.set("website", honeypot);
    for (const file of files) formData.append("files", file);

    setSubmitting(true);
    setServerError("");
    try {
      const response = await fetch(`${apiBase()}/corrections`, { method: "POST", body: formData });
      const payload = (await response.json().catch(() => null)) as
        | { reference?: string; statusUrl?: string; message?: string }
        | null;
      if (!response.ok) {
        throw new Error(
          payload && typeof payload.message === "string"
            ? payload.message
            : "The correction could not be saved. Your entries are still here, fix the problem and submit again.",
        );
      }
      if (!payload?.reference) throw new Error("The server saved the correction but returned no reference.");
      setResult({ reference: payload.reference, statusUrl: payload.statusUrl ?? `/submission/${payload.reference}` });
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "The correction could not be saved.");
    } finally {
      setSubmitting(false);
    }
  };

  if (result) {
    return (
      <div className="rounded-md border border-border bg-surface p-5" role="status">
        <h2 className="text-base font-semibold text-foreground">Correction received as pending</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Reference number: <span className="font-mono font-medium text-foreground">{result.reference}</span>
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          The published record is unchanged while a moderator reviews this. If the correction is approved, the
          record changes and the originally published value stays visible in the correction history. Keep the
          reference number to track progress.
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
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="correction-type" label="Record type" error={errors.recordType}>
          <select
            id="correction-type"
            className={selectClass}
            value={recordType}
            onChange={(event) => {
              setRecordType(event.target.value);
              setLookup(null);
              setFieldName("");
            }}
          >
            <option value="">Select a record type</option>
            {RECORD_TYPES.map((type) => (
              <option key={type} value={type}>
                {RECORD_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="correction-reference"
          label="Record reference"
          error={errors.recordReference}
          hint="The page address name (slug) of the record, its record code, or its internal reference from the record page."
        >
          <Input
            id="correction-reference"
            value={recordReference}
            onChange={(event) => setRecordReference(event.target.value)}
            placeholder="For example, the contract page name"
          />
        </Field>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={() => void runLookup()}>
          Look up record
        </Button>
        {lookup ? (
          <p className="text-sm text-muted-foreground" role="status">
            Found: <span className="font-medium text-foreground">{lookup.recordLabel}</span>
          </p>
        ) : null}
        {lookupError ? (
          <p className="text-sm text-destructive" role="alert">
            {lookupError}
          </p>
        ) : null}
      </div>

      <Field id="correction-field" label="Field in error" error={errors.fieldName} hint="Only fields that can be corrected are listed. Page addresses never change.">
        <select
          id="correction-field"
          className={selectClass}
          value={fieldName}
          onChange={(event) => setFieldName(event.target.value)}
          disabled={!lookup}
        >
          <option value="">{lookup ? "Select the field in error" : "Look up the record first"}</option>
          {(lookup ? lookup.fields : fieldsForType).map((field) => (
            <option key={field.fieldName} value={field.fieldName}>
              {field.label}
              {"kind" in field && field.hint ? ` (${field.hint})` : ""}
            </option>
          ))}
        </select>
      </Field>

      <Field id="correction-existing" label="Existing published value" hint="Filled from the published record by the server. This value is kept in history even after a correction.">
        <Input id="correction-existing" value={fieldName ? existingDisplay : ""} readOnly placeholder="Select a field to see the published value" />
      </Field>

      <Field
        id="correction-suggested"
        label="Suggested correction"
        error={errors.suggestedCorrection}
        hint={selectedField?.kind === "money" ? "Enter the amount in naira, for example 700000000. Keep it to the digit figure on the source document." : undefined}
      >
        <Input
          id="correction-suggested"
          value={suggestedCorrection}
          onChange={(event) => setSuggestedCorrection(event.target.value)}
          placeholder="The corrected value"
        />
      </Field>

      <Field id="correction-explanation" label="Explanation" error={errors.explanation} hint="Why is the published value wrong, and how do you know? At least 20 characters.">
        <textarea
          id="correction-explanation"
          className="min-h-28 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          value={explanation}
          onChange={(event) => setExplanation(event.target.value)}
          placeholder="For example, the award letter published by the bureau shows a different figure, and the page below is the source."
        />
      </Field>

      <Field id="correction-source-url" label="Supporting source URL (optional)">
        <Input
          id="correction-source-url"
          type="url"
          value={supportingSourceUrl}
          onChange={(event) => setSupportingSourceUrl(event.target.value)}
          placeholder="https://example.gov.ng/document"
        />
      </Field>

      <Field
        id="correction-files"
        label="Supporting documents (optional)"
        error={errors.files}
        hint="Photos (jpg, png, webp) up to 10 MB each, video (mp4, webm, mov) up to 50 MB, documents (pdf) up to 25 MB. At most 10 files."
      >
        <Input id="correction-files" type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,application/pdf" onChange={(event) => onFiles(event.target.files)} />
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

      <Field id="correction-email" label="Contact email (optional)" hint="Only used so a moderator can ask for more evidence. Never published.">
        <Input id="correction-email" type="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} placeholder="you@example.org" />
      </Field>

      <div className="space-y-1">
        <label className="flex items-start gap-2 text-sm text-foreground" htmlFor="correction-consent">
          <input id="correction-consent" type="checkbox" className="mt-1" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
          <span>
            I consent to RepWatch NG storing this correction request and its files for moderation. I understand the
            published record only changes if a moderator approves this request.
          </span>
        </label>
        {errors.consent ? (
          <p className="text-xs text-destructive" role="alert">
            {errors.consent}
          </p>
        ) : null}
      </div>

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
        {submitting ? "Saving correction..." : "Submit correction for review"}
      </Button>
    </form>
  );
}

export { CorrectionForm };
