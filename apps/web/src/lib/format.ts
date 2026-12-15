import { format } from "date-fns";

/**
 * Formatting helpers shared across the web app. Money formatting lives in
 * packages/shared (formatNaira) so the API and web render identical
 * figures; this module re-exports it and adds date display.
 */
export { formatMoney, formatNaira } from "@repwatch/shared";
export type { FormatMoneyOptions } from "@repwatch/shared";

/** Display date for records and charts, for example "15 Dec 2026". */
export function formatDate(value: Date | string | null | undefined): string {
  if (!value) return "Not published";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not published";
  return format(date, "dd MMM yyyy");
}

/** Date and time for audit rows and timestamps, for example "15 Dec 2026, 10:30". */
export function formatDateTime(value: Date | string | null | undefined): string {
  if (!value) return "Not published";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "Not published";
  return format(date, "dd MMM yyyy, HH:mm");
}
