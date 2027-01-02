"use client";

import * as React from "react";
import type { FieldValues, Path, UseFormReturn } from "react-hook-form";

import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Reusable admin form fields (Section 8.6): one labelled control with
 * its hint, its accessible error and its described-by wiring, used by
 * every Stage 10 form so errors read the same everywhere. Values live
 * in React Hook Form, so a failed server validation never clears what
 * was typed: server field errors are mapped back onto the same paths.
 */

export const adminSelectClass =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

interface FieldShellProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}

export function FieldShell({ id, label, hint, error, children }: FieldShellProps) {
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint && !error ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

interface TextFieldProps<TValues extends FieldValues> {
  form: UseFormReturn<TValues>;
  name: Path<TValues>;
  label: string;
  hint?: string;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
}

export function TextField<TValues extends FieldValues>({
  form,
  name,
  label,
  hint,
  type = "text",
  placeholder,
  autoComplete,
}: TextFieldProps<TValues>) {
  const id = `admin-${String(name).replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const error = form.formState.errors[name]?.message;
  return (
    <FieldShell id={id} label={label} hint={hint} error={typeof error === "string" ? error : undefined}>
      <Input
        id={id}
        type={type}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        {...form.register(name)}
      />
    </FieldShell>
  );
}

interface TextAreaFieldProps<TValues extends FieldValues> {
  form: UseFormReturn<TValues>;
  name: Path<TValues>;
  label: string;
  hint?: string;
  rows?: number;
  placeholder?: string;
}

export function TextAreaField<TValues extends FieldValues>({
  form,
  name,
  label,
  hint,
  rows = 4,
  placeholder,
}: TextAreaFieldProps<TValues>) {
  const id = `admin-${String(name).replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const error = form.formState.errors[name]?.message;
  return (
    <FieldShell id={id} label={label} hint={hint} error={typeof error === "string" ? error : undefined}>
      <textarea
        id={id}
        rows={rows}
        placeholder={placeholder}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        {...form.register(name)}
      />
    </FieldShell>
  );
}

interface SelectFieldProps<TValues extends FieldValues> {
  form: UseFormReturn<TValues>;
  name: Path<TValues>;
  label: string;
  hint?: string;
  options: Array<{ value: string; label: string }>;
  emptyLabel?: string;
}

export function SelectField<TValues extends FieldValues>({
  form,
  name,
  label,
  hint,
  options,
  emptyLabel = "Select one",
}: SelectFieldProps<TValues>) {
  const id = `admin-${String(name).replace(/[^a-zA-Z0-9_-]/g, "-")}`;
  const error = form.formState.errors[name]?.message;
  return (
    <FieldShell id={id} label={label} hint={hint} error={typeof error === "string" ? error : undefined}>
      <select
        id={id}
        className={adminSelectClass}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        {...form.register(name)}
      >
        <option value="">{emptyLabel}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </FieldShell>
  );
}

/** Reason field shared by every admin mutation: the audit row needs it. */
export function ReasonField<TValues extends FieldValues>({
  form,
  hint = "Saved with this change in the audit log, with your name, the time and your IP address. At least 10 characters.",
}: {
  form: UseFormReturn<TValues>;
  hint?: string;
}) {
  return <TextAreaField form={form} name={"reason" as Path<TValues>} label="Reason for this change" hint={hint} rows={3} />;
}

export function FormErrorSummary({
  form,
  serverMessage,
}: {
  form: UseFormReturn<FieldValues>;
  serverMessage?: string;
}) {
  const errors = form.formState.errors;
  const entries = Object.entries(errors).filter(([, error]) => error && typeof error.message === "string");
  if (!serverMessage && entries.length === 0) return null;
  return (
    <div className="rounded-md border border-destructive bg-background p-4" role="alert">
      <p className="text-sm font-medium text-destructive">Please fix the following and submit again. Your entries are kept.</p>
      {serverMessage ? <p className="mt-1 text-sm text-destructive">{serverMessage}</p> : null}
      {entries.length > 0 ? (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-destructive">
          {entries.map(([path, error]) => (
            <li key={path}>
              {path}: {String(error?.message)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function applyServerFieldErrors(
  form: UseFormReturn<FieldValues>,
  fieldErrors: Record<string, string>,
): void {
  for (const [path, message] of Object.entries(fieldErrors)) {
    form.setError(path as never, { type: "server", message });
  }
}

export function gridClass(className?: string) {
  return cn("grid gap-5 sm:grid-cols-2", className);
}
