"use client";

import * as React from "react";
import type { FieldValues, UseFormReturn } from "react-hook-form";

/**
 * Autosave for long moderator forms (Section 8.6): the current draft
 * is kept in localStorage under a per-form key, restored on load, and
 * cleared only after a successful submit. Files cannot be restored
 * from a draft, so file inputs stay outside the saved values and the
 * form says so. Leaving the page with unsaved changes asks first.
 */
export function useFormAutosave<TValues extends FieldValues>(
  form: UseFormReturn<TValues>,
  storageKey: string,
) {
  const [restored, setRestored] = React.useState(false);
  const restoredRef = React.useRef(false);

  React.useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const draft = JSON.parse(raw) as Partial<TValues>;
        form.reset(draft as TValues);
        setRestored(true);
      }
    } catch {
      // A corrupt draft is ignored rather than blocking the form.
    }
    restoredRef.current = true;
    // form methods are stable; run once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  React.useEffect(() => {
    const subscription = form.watch((values) => {
      if (!restoredRef.current) return;
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(values));
      } catch {
        // Storage full or unavailable: autosave is best effort.
      }
    });
    return () => subscription.unsubscribe();
  }, [form, storageKey]);

  React.useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (form.formState.isDirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [form.formState.isDirty]);

  const clearDraft = React.useCallback(() => {
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Nothing to clear.
    }
  }, [storageKey]);

  return { restored, clearDraft };
}
