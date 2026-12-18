"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiBase } from "@/lib/api";
import { validateEvidenceFileList } from "@repwatch/shared";

/** Adds evidence to a submission a moderator has sent back for more information. */
function AddEvidenceForm({ reference }: { reference: string }) {
  const router = useRouter();
  const [files, setFiles] = React.useState<File[]>([]);
  const [error, setError] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  const onFiles = (next: FileList | null) => {
    const list = next ? Array.from(next) : [];
    const verdict = validateEvidenceFileList(
      list.map((file) => ({ name: file.name, mimeType: file.type, sizeBytes: file.size })),
    );
    if (!verdict.ok) {
      setError(verdict.reason ?? "file problem");
      setFiles([]);
      return;
    }
    setError("");
    setFiles(list);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (files.length === 0) {
      setError("Attach at least one file.");
      return;
    }
    const formData = new FormData();
    for (const file of files) formData.append("files", file);
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch(`${apiBase()}/submissions/${encodeURIComponent(reference)}/evidence`, {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json().catch(() => null)) as { message?: string } | null;
      if (!response.ok) {
        throw new Error(
          payload && typeof payload.message === "string" ? payload.message : "The files could not be added.",
        );
      }
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The files could not be added.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="add-evidence-files" className="text-sm font-medium text-foreground">
          Add evidence files
        </label>
        <Input
          id="add-evidence-files"
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime,application/pdf"
          onChange={(event) => onFiles(event.target.files)}
        />
        <p className="text-xs text-muted-foreground">
          The same reference number stays in use. Once added, the submission goes back to pending review.
        </p>
        {files.length > 0 ? (
          <ul className="text-xs text-muted-foreground">
            {files.map((file) => (
              <li key={`${file.name}-${file.size}`}>
                {file.name} ({Math.round(file.size / 1024)} KB)
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={submitting}>
        {submitting ? "Adding evidence..." : "Add evidence and resubmit"}
      </Button>
    </form>
  );
}

export { AddEvidenceForm };
