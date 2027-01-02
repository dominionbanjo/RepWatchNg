import { BadRequestException } from "@nestjs/common";
import { PROJECT_STATUSES, type CorrectableField } from "@repwatch/shared";

/**
 * Pure value handling for correction requests (blueprint 09 section 2.2).
 * Suggested values arrive as form strings and are parsed into the typed
 * JSON value stored on the Correction row. Existing values are read from
 * the published record by the server and serialised the same way, so the
 * before and after values in history always use one shape.
 */

export type CorrectionJsonValue = string | number | null;

function normaliseMoney(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^(NGN|₦)\s*/i, "")
    .replace(/,/g, "")
    .replace(/\s+/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new BadRequestException(
      `suggested correction "${raw}" is not a valid amount. Enter the figure in naira, for example 700000000 or 700000000.50.`,
    );
  }
  const [whole, fraction = ""] = cleaned.split(".");
  return `${whole}.${fraction.padEnd(2, "0")}`;
}

function parseDateValue(raw: string, label: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    throw new BadRequestException(`suggested correction for ${label} must be a date in YYYY-MM-DD form.`);
  }
  const date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== `${match[1]}-${match[2]}-${match[3]}`) {
    throw new BadRequestException(`suggested correction for ${label} is not a real calendar date.`);
  }
  return `${match[1]}-${match[2]}-${match[3]}`;
}

export function parseSuggestedValue(field: CorrectableField, raw: string): CorrectionJsonValue {
  const trimmed = raw.trim();
  if (field.kind === "money") return normaliseMoney(trimmed);
  if (field.kind === "integer") {
    if (!/^\d+$/.test(trimmed)) {
      throw new BadRequestException(`suggested correction for ${field.label} must be a whole number.`);
    }
    const value = Number.parseInt(trimmed, 10);
    if (field.fieldName === "budgetYear" && (value < 1999 || value > 2100)) {
      throw new BadRequestException("budget year must be between 1999 and 2100.");
    }
    return value;
  }
  if (field.kind === "date") return parseDateValue(trimmed, field.label);
  if (field.kind === "projectStatus") {
    if (!(PROJECT_STATUSES as readonly string[]).includes(trimmed.toUpperCase())) {
      throw new BadRequestException(
        `project status must be one of ${PROJECT_STATUSES.join(", ")}.`,
      );
    }
    return trimmed.toUpperCase();
  }
  if (!trimmed) {
    throw new BadRequestException(`suggested correction for ${field.label} is required.`);
  }
  return trimmed;
}

export function serialiseRecordValue(field: CorrectableField, raw: unknown): CorrectionJsonValue {
  if (raw === null || raw === undefined) return null;
  if (field.kind === "money") {
    const text = String(raw);
    const [whole, fraction = ""] = text.split(".");
    return /^\d+$/.test(whole) ? `${whole}.${fraction.padEnd(2, "0").slice(0, 2)}` : text;
  }
  if (field.kind === "date") {
    if (raw instanceof Date) return raw.toISOString().slice(0, 10);
    return parseDateValue(String(raw), field.label);
  }
  if (field.kind === "integer") return typeof raw === "number" ? raw : Number.parseInt(String(raw), 10);
  return String(raw);
}

/** Convert a stored JSON correction value into the Prisma update value. */
export function coerceForDatabase(field: CorrectableField, value: CorrectionJsonValue): unknown {
  if (value === null) return null;
  if (field.kind === "date") return new Date(`${value}T00:00:00.000Z`);
  if (field.kind === "integer") return Number(value);
  return String(value);
}

/**
 * Magic byte check for evidence uploads. The declared mime type comes from
 * the client, so the file content must still look like that type before it
 * can ever publish. This is the scan seam from blueprint 09 section 1:
 * the production malware scanner plugs in here and returns the same
 * CLEAN or FLAGGED verdict shape.
 */
export function sniffEvidenceKind(mimeType: string, bytes: Buffer): "CLEAN" | "FLAGGED" {
  const mime = mimeType.toLowerCase();
  const matches = (signature: number[], offset = 0): boolean =>
    bytes.length >= offset + signature.length &&
    signature.every((byte, index) => bytes[offset + index] === byte);

  if (mime === "image/jpeg") return matches([0xff, 0xd8, 0xff]) ? "CLEAN" : "FLAGGED";
  if (mime === "image/png") return matches([0x89, 0x50, 0x4e, 0x47]) ? "CLEAN" : "FLAGGED";
  if (mime === "image/webp") {
    const riff = bytes.subarray(0, 4).toString("ascii");
    const webp = bytes.subarray(8, 12).toString("ascii");
    return riff === "RIFF" && webp === "WEBP" ? "CLEAN" : "FLAGGED";
  }
  if (mime === "application/pdf") {
    return bytes.subarray(0, 4).toString("ascii") === "%PDF" ? "CLEAN" : "FLAGGED";
  }
  if (mime === "video/webm") return matches([0x1a, 0x45, 0xdf, 0xa3]) ? "CLEAN" : "FLAGGED";
  if (mime === "video/mp4" || mime === "video/quicktime") {
    return bytes.subarray(4, 8).toString("ascii") === "ftyp" ? "CLEAN" : "FLAGGED";
  }
  return "FLAGGED";
}
