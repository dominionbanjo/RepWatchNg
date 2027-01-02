import { format } from "date-fns";

/**
 * Formatting helpers shared across the web app. Money formatting lives in
 * packages/shared (formatNaira) so the API and web render identical
 * figures; this module re-exports it and adds date display.
 *
 * Stage 13 locale groundwork: the site renders in en-NG (html lang and
 * Open Graph locale in the root layout). Dates and numbers go through
 * Intl with that locale in one place, so adding a confirmed Phase 5
 * language later means changing SITE_LOCALE and adding messages, not
 * hunting format calls. No locale is claimed beyond en-NG until a
 * human confirms the Phase 5 language list (see
 * docs/security-and-production-launch.md).
 */
export { formatMoney, formatNaira } from "@repwatch/shared";
export type { FormatMoneyOptions } from "@repwatch/shared";

export const SITE_LOCALE = "en-NG";

const dateFormatter = new Intl.DateTimeFormat(SITE_LOCALE, {
  day: "2-digit",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const dateTimeFormatter = new Intl.DateTimeFormat(SITE_LOCALE, {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "UTC",
});

const numberFormatter = new Intl.NumberFormat(SITE_LOCALE);

/** Locale-aware plain number (counts in tables), for example "12,400". */
export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "Not published";
  return numberFormatter.format(value);
}

/** Display date for records and charts, for example "15 Dec 2026". */
export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "Not published";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not published";
  // Date-only ISO values arrive at UTC midnight; Intl en-NG matches the
  // old date-fns shape ("15 Dec 2026") without timezone day-shifts.
  return dateFormatter.format(date).replace(/\//g, " ");
}

/** Date and time for audit rows and timestamps, for example "15 Dec 2026, 10:30". */
export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "Not published";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not published";
  return dateTimeFormatter.format(date).replace(/\//g, " ");
}

// Kept for callers that imported the date-fns formatter name directly.
export { format };
