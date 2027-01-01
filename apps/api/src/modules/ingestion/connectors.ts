import type {
  ConnectorFetchInput,
  ConnectorRecordContext,
  GovernmentDataConnector,
  NormalisedGovernmentRecord,
  ValidationResult,
} from "@repwatch/shared";
import ExcelJS from "exceljs";
import { parseCsvText, rowsFromTextLines, splitTableLine, textOf } from "./values";

/**
 * Generic source-type connectors. Each implements the locked contract in
 * docs/blueprint/08-normalisation-verification.md section 1: fetch returns
 * raw records, normalize maps one raw record, validate checks the result.
 * Specialised federal connectors (BPP NOCOPO, Budget Office) live in
 * federal-connectors.ts and reuse these fetchers where the shape matches.
 */

function asRecords(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    for (const key of ["releases", "records", "data", "items", "rows"]) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }
    return [payload];
  }
  return [];
}

async function fetchUrl(url: string | null): Promise<Buffer> {
  if (!url) throw new Error("a source URL is required when no document content was supplied");
  const response = await fetch(url, {
    headers: { accept: "application/json, text/csv, text/html;q=0.8, application/pdf;q=0.6" },
    redirect: "follow",
  });
  if (!response.ok) throw new Error(`source fetch failed with HTTP ${response.status} for ${url}`);
  return Buffer.from(await response.arrayBuffer());
}

function genericRecord(
  raw: unknown,
  context: ConnectorRecordContext,
  sourceFieldPrefix = "",
): NormalisedGovernmentRecord[] {
  const row = (raw && typeof raw === "object" ? raw : { value: raw }) as Record<string, unknown>;
  const identifier =
    textOf(row.ocid) ?? textOf(row.id) ?? textOf(row.code) ?? `row-${context.rowNumber}`;
  const fields: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(row)) {
    fields[key] =
      value === null || value === undefined
        ? null
        : typeof value === "string" || typeof value === "number" || typeof value === "boolean"
          ? value
          : String(value);
  }
  return [
    {
      record: { entityType: "GENERIC", naturalKey: identifier, fields },
      provenance: {
        ...context.provenanceBase,
        originalSourceIdentifier: identifier,
      },
      transformations: Object.keys(fields).map((key) => ({
        targetField: key,
        sourceField: `${sourceFieldPrefix}${key}`,
        rawValue: row[key] ?? null,
      })),
    },
  ];
}

function genericValidate(record: NormalisedGovernmentRecord): ValidationResult {
  const errors: string[] = [];
  if (!record.provenance.originalSourceIdentifier) {
    errors.push("missing original source identifier in provenance");
  }
  if (!record.provenance.extractionMethod) {
    errors.push("missing extraction method in provenance");
  }
  if (record.record.entityType === "GENERIC" && Object.keys(record.record.fields).length === 0) {
    errors.push("record carries no fields");
  }
  return { valid: errors.length === 0, errors, warnings: [] };
}

export class CsvConnector implements GovernmentDataConnector {
  readonly connectorKey = "generic-csv";
  readonly sourceName = "Generic CSV download";
  readonly sourceType = "csv" as const;
  readonly extractionMethod = "CSV_IMPORT" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    if (input.payload) return asRecords(input.payload);
    const bytes = input.content ?? (await fetchUrl(input.sourceUrl));
    return parseCsvText(Buffer.from(bytes).toString("utf8"));
  }

  async normalize(raw: unknown, context: ConnectorRecordContext) {
    return genericRecord(raw, context);
  }

  async validate(record: NormalisedGovernmentRecord) {
    return genericValidate(record);
  }
}

export class ExcelConnector implements GovernmentDataConnector {
  readonly connectorKey = "generic-excel";
  readonly sourceName = "Generic Excel workbook";
  readonly sourceType = "excel" as const;
  readonly extractionMethod = "EXCEL_IMPORT" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    if (input.payload) return asRecords(input.payload);
    const bytes = input.content ?? (await fetchUrl(input.sourceUrl));
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(bytes as unknown as ArrayBuffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) return [];
    const rows: Array<Record<string, unknown>> = [];
    let headers: string[] | null = null;
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells = (row.values as unknown[]).slice(1).map((value) => {
        if (value && typeof value === "object" && "text" in (value as Record<string, unknown>)) {
          return String((value as { text: unknown }).text ?? "");
        }
        if (value instanceof Date) return value.toISOString();
        return value ?? "";
      });
      if (headers === null) {
        headers = cells.map((cell) => String(cell).trim());
        return;
      }
      const record: Record<string, unknown> = {};
      headers.forEach((header, index) => {
        record[header] = cells[index] ?? "";
      });
      rows.push(record);
    });
    return rows;
  }

  async normalize(raw: unknown, context: ConnectorRecordContext) {
    return genericRecord(raw, context);
  }

  async validate(record: NormalisedGovernmentRecord) {
    return genericValidate(record);
  }
}

/** Extract text lines from a PDF buffer with pdfjs-dist (legacy Node build). */
export async function extractPdfTextLines(content: Uint8Array): Promise<string[]> {
  // pdfjs-dist ships an ESM build. Load it through the native ESM loader
  // (via a Function constructor) resolved from this module, so the same
  // code path works in the Nest worker (CommonJS) and under Jest, whose
  // module registry cannot parse the ESM entry itself.
  const { createRequire } = await import("node:module");
  const { pathToFileURL } = await import("node:url");
  const { join } = await import("node:path");
  const here = typeof __dirname === "string" ? __dirname : process.cwd();
  const requireHere = createRequire(join(here, "pdf-loader.cjs"));
  let pdfjs: unknown;
  try {
    const resolved = requireHere.resolve("pdfjs-dist/legacy/build/pdf.mjs");
    pdfjs = await new Function("specifier", "return import(specifier)")(pathToFileURL(resolved).href);
  } catch {
    pdfjs = await new Function("specifier", "return import(specifier)")(
      "pdfjs-dist/legacy/build/pdf.mjs",
    );
  }
  const data = new Uint8Array(content);
  let standardFontDataUrl: string | undefined;
  try {
    const { dirname } = await import("node:path");
    const packageJson = requireHere.resolve("pdfjs-dist/package.json");
    const fontsDir = join(dirname(packageJson), "standard_fonts");
    const { existsSync } = await import("node:fs");
    if (existsSync(fontsDir)) {
      standardFontDataUrl = `${pathToFileURL(fontsDir).href}/`;
    }
  } catch {
    standardFontDataUrl = undefined;
  }
  const document = await (pdfjs as unknown as {
    getDocument: (input: { data: Uint8Array; disableFontFace?: boolean; standardFontDataUrl?: string }) => {
      promise: {
        numPages: number;
        getPage: (pageNumber: number) => Promise<{
          getTextContent: () => Promise<{
            items: Array<{ str: string; hasEOL?: boolean }>;
          }>;
        }>;
      };
    };
  }).getDocument({ data, disableFontFace: true, standardFontDataUrl }).promise;
  const lines: string[] = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const textContent = await page.getTextContent();
    let line = "";
    for (const item of textContent.items) {
      line += item.str;
      if (item.hasEOL) {
        lines.push(line);
        line = "";
      }
    }
    if (line.trim() !== "") lines.push(line);
  }
  return lines;
}

export class PdfConnector implements GovernmentDataConnector {
  readonly connectorKey = "generic-pdf";
  readonly sourceName = "Generic PDF document";
  readonly sourceType = "pdf" as const;
  readonly extractionMethod = "PDF_EXTRACTION" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    if (input.payload) return asRecords(input.payload);
    const bytes = input.content ?? (await fetchUrl(input.sourceUrl));
    const lines = await extractPdfTextLines(bytes);
    return rowsFromTextLines(lines);
  }

  async normalize(raw: unknown, context: ConnectorRecordContext) {
    return genericRecord(raw, context);
  }

  async validate(record: NormalisedGovernmentRecord) {
    return genericValidate(record);
  }
}

export class ApiConnector implements GovernmentDataConnector {
  readonly connectorKey = "generic-api";
  readonly sourceName = "Generic API endpoint";
  readonly sourceType = "api" as const;
  readonly extractionMethod = "API" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    if (input.payload) return asRecords(input.payload);
    if (input.content) {
      return asRecords(JSON.parse(Buffer.from(input.content).toString("utf8")) as unknown);
    }
    const bytes = await fetchUrl(input.sourceUrl);
    return asRecords(JSON.parse(Buffer.from(bytes).toString("utf8")) as unknown);
  }

  async normalize(raw: unknown, context: ConnectorRecordContext) {
    return genericRecord(raw, context);
  }

  async validate(record: NormalisedGovernmentRecord) {
    return genericValidate(record);
  }
}

/**
 * Website collector. Honours the blueprint rule that web collection is the
 * last resort behind APIs and downloads. Parses HTML table rows when the
 * page has a table, and falls back to one record per non-empty text line.
 */
export class WebsiteConnector implements GovernmentDataConnector {
  readonly connectorKey = "generic-website";
  readonly sourceName = "Generic website page";
  readonly sourceType = "website" as const;
  readonly extractionMethod = "WEBSITE_COLLECTION" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    if (input.payload) return asRecords(input.payload);
    const bytes = input.content ?? (await fetchUrl(input.sourceUrl));
    const html = Buffer.from(bytes).toString("utf8");
    const tableRows = parseHtmlTableRows(html);
    if (tableRows.length > 0) return tableRows;
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, "\n")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&");
    return text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
      .map((line) => ({ text: line }));
  }

  async normalize(raw: unknown, context: ConnectorRecordContext) {
    return genericRecord(raw, context);
  }

  async validate(record: NormalisedGovernmentRecord) {
    return genericValidate(record);
  }
}

export function parseHtmlTableRows(html: string): Array<Record<string, string>> {
  const rowMatches = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  if (rowMatches.length < 2) return [];
  const parseCells = (fragment: string): string[] =>
    [...fragment.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((match) =>
      (match[1] ?? "")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .trim(),
    );
  const headers = parseCells(rowMatches[0][1] ?? "");
  if (headers.length < 2) return [];
  return rowMatches.slice(1).map((match) => {
    const cells = parseCells(match[1] ?? "");
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      record[header] = cells[index] ?? "";
    });
    return record;
  });
}

export function splitPublishedLine(line: string): string[] {
  return splitTableLine(line);
}

