/**
 * Small pure value helpers for ingestion mapping. Money parsing is strict:
 * a value that cannot be read as a decimal becomes a validation error at
 * the connector layer, never a silent zero.
 */

export function slugify(input: string): string {
  const slug = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
  return slug || "record";
}

export function textOf(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text === "" ? null : text;
}

/** Parse a published money figure to a canonical decimal string, or null. */
export function moneyOf(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    return String(value);
  }
  const cleaned = String(value)
    .trim()
    .replace(/^NGN\s*/i, "")
    .replace(/^₦\s*/, "")
    .replace(/,/g, "")
    .replace(/\s+/g, "");
  if (cleaned === "" || cleaned === "-" || cleaned.toLowerCase() === "null") return null;
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) return null;
  return cleaned;
}

export function isNegativeMoney(value: string | null): boolean {
  return value !== null && value.startsWith("-") && !/^-0+(?:\.0+)?$/.test(value);
}

/** Parse a published date to an ISO string, or null when unreadable. */
export function dateOf(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return new Date(`${raw}T00:00:00.000Z`).toISOString();
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function yearOfIso(iso: string | null): number | null {
  if (!iso) return null;
  const year = Number(iso.slice(0, 4));
  return Number.isInteger(year) ? year : null;
}

export function currencyOf(value: unknown): string {
  const text = textOf(value);
  if (!text) return "NGN";
  const code = text.toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : "NGN";
}

/** Read the first present key (aliases are tried in order). */
export function pick(row: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    const direct = row[key];
    if (direct !== null && direct !== undefined && direct !== "") return direct;
  }
  const lowered = new Map(Object.keys(row).map((key) => [key.trim().toLowerCase(), key]));
  for (const key of keys) {
    const actual = lowered.get(key.trim().toLowerCase());
    if (actual !== undefined) {
      const value = row[actual];
      if (value !== null && value !== undefined && value !== "") return value;
    }
  }
  return undefined;
}

/** RFC 4180 style CSV parser. Returns header keyed rows plus header order. */
export function parseCsvText(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (quoted) throw new Error("unterminated quoted field in CSV document");
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const nonEmpty = rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
  if (nonEmpty.length === 0) return [];
  const headers = nonEmpty[0].map((header) => header.trim());
  return nonEmpty.slice(1).map((cells) => {
    const record: Record<string, string> = {};
    headers.forEach((header, position) => {
      record[header] = (cells[position] ?? "").trim();
    });
    return record;
  });
}

/**
 * Split one published table line into cells. Pipe and comma separated
 * lines are supported, plus runs of two or more spaces (fixed width PDF
 * tables that keep column gaps).
 */
export function splitTableLine(line: string): string[] {
  if (line.includes("|")) return line.split("|").map((cell) => cell.trim());
  if (line.includes(",")) return line.split(",").map((cell) => cell.trim());
  return line.split(/\s{2,}/).map((cell) => cell.trim());
}

/** Find a header row in extracted text lines and map following rows to it. */
export function rowsFromTextLines(lines: string[]): Array<Record<string, string>> {
  const usable = lines.map((line) => line.trim()).filter((line) => line !== "");
  if (usable.length < 2) return [];
  const header = splitTableLine(usable[0]);
  if (header.length < 2) return usable.slice(1).map((line) => ({ text: line }));
  return usable.slice(1).map((line) => {
    const cells = splitTableLine(line);
    const record: Record<string, string> = {};
    header.forEach((key, position) => {
      record[key] = cells[position] ?? "";
    });
    return record;
  });
}
