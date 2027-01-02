import ExcelJS from "exceljs";
import { extractPdfTextLines } from "../../src/modules/ingestion/connectors";
import {
  BppNocopoConnector,
  BudgetOfficeConnector,
  reconcileBudgetYear,
} from "../../src/modules/ingestion/federal-connectors";
import { runPipeline, fingerprintForRecord } from "../../src/modules/ingestion/pipeline";
import { connectorByKey } from "../../src/modules/ingestion/registry";
import type { NormalisedBudgetLineRecord, NormalisedProvenance } from "@repwatch/shared";

function provenance(overrides: Partial<NormalisedProvenance> = {}): NormalisedProvenance {
  return {
    sourceUrl: "https://example.test/source",
    sourceDocumentName: "fixture",
    storageKey: "imports/abc/fixture",
    publisherName: "Fixture publisher",
    publicationDate: "2026-01-15T00:00:00.000Z",
    reportingPeriodStart: "2026-01-01T00:00:00.000Z",
    reportingPeriodEnd: "2026-12-31T00:00:00.000Z",
    extractionMethod: "CSV_IMPORT",
    originalSourceIdentifier: null,
    ...overrides,
  };
}

const ocdsRelease = {
  ocid: "ocds-test-001",
  id: "release-1",
  date: "2026-02-01T00:00:00.000Z",
  buyer: { id: "buyer-1", name: "Federal Ministry of Works" },
  tender: {
    title: "Rehabilitation of a federal highway",
    procurementMethod: "open",
    value: { amount: 600000000, currency: "NGN" },
    items: [{ category: "works" }],
  },
  awards: [
    {
      title: "Award 1",
      date: "2026-03-05T00:00:00.000Z",
      value: { amount: 500000000, currency: "NGN" },
      suppliers: [{ id: "sup-1", name: "Example Construction Ltd" }],
    },
  ],
  contracts: [{ status: "active", dateSigned: "2026-03-10T00:00:00.000Z" }],
};

const budgetCsv = [
  "mda,fiscalYear,budgetCode,description,approvedAmount,revisedAmount,releaseAmount,actualExpenditure,expenditureKind",
  "Federal Ministry of Health,2026,NG-HEALTH-001,Routine immunisation services,120000000,125000000,40000000,39000000,CAPITAL",
  "Federal Ministry of Health,2026,NG-HEALTH-002,Hospital equipment upgrade,80000000,80000000,10000000,9000000,RECURRENT",
  "Federal Ministry of Health,2026,NG-HEALTH-001,Routine immunisation services duplicate row,120000000,125000000,, ,CAPITAL",
  "Federal Ministry of Health,2026,,Missing code row,1000,,,,",
].join("\n");

function buildPdf(lines: string[]): Buffer {
  const escape = (text: string) => text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const content = ["BT", "/F1 10 Tf", "14 TL"]
    .concat(lines.map((line, index) => `${index === 0 ? "14 800" : "0 -14"} Td (${escape(line)}) Tj T*`))
    .concat(["ET"])
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, "utf8");
}

describe("connector catalogue", () => {
  it("registers one connector per source type plus the two federal connectors", () => {
    expect(connectorByKey("generic-csv").sourceType).toBe("csv");
    expect(connectorByKey("generic-excel").sourceType).toBe("excel");
    expect(connectorByKey("generic-pdf").sourceType).toBe("pdf");
    expect(connectorByKey("generic-api").sourceType).toBe("api");
    expect(connectorByKey("generic-website").sourceType).toBe("website");
    expect(connectorByKey("bpp-nocopo").connectorKey).toBe("bpp-nocopo");
    expect(connectorByKey("budget-office").connectorKey).toBe("budget-office");
  });
});

describe("BPP NOCOPO OCDS mapping", () => {
  it("maps a release to a contract with entity, contractor, award amount, date and OCID", async () => {
    const connector = new BppNocopoConnector();
    const [normalised] = await connector.normalize(ocdsRelease, { rowNumber: 1, provenanceBase: provenance() });
    expect(normalised.record.entityType).toBe("CONTRACT");
    if (normalised.record.entityType !== "CONTRACT") throw new Error("expected contract");
    expect(normalised.record.ocid).toBe("ocds-test-001");
    expect(normalised.record.procuringEntityName).toBe("Federal Ministry of Works");
    expect(normalised.record.contractorName).toBe("Example Construction Ltd");
    expect(normalised.record.awardValue).toBe("500000000");
    expect(normalised.record.awardDate).toBe("2026-03-05T00:00:00.000Z");
    expect(normalised.provenance.originalSourceIdentifier).toBe("ocds-test-001");
    const validation = await connector.validate(normalised);
    expect(validation.valid).toBe(true);
  });

  it("flags a repeated contract inside one batch and keeps a bad row visible", async () => {
    const connector = new BppNocopoConnector();
    const bad = { ...ocdsRelease, ocid: "ocds-test-002", awards: [{ value: { amount: -5, currency: "NGN" }, suppliers: [{ name: "Bad Co" }] }] };
    const result = await runPipeline({
      connector,
      rawRecords: [ocdsRelease, ocdsRelease, bad],
      provenanceBase: provenance(),
      expectedCount: 3,
    });
    expect(result.rows.map((row) => row.status)).toEqual(["PENDING_REVIEW", "DUPLICATE_IN_BATCH", "FAILED"]);
    expect(result.rows[2].errors.join(" ")).toMatch(/negative/);
    expect(result.counts).toMatchObject({ fetched: 3, duplicates: 1, failed: 1 });
    expect(result.coverage.isComplete).toBe(false);
    expect(result.coverage.years["2026"]).toBe(1);
    expect(result.coverage.byInstitution["Federal Ministry of Works"]).toBe(1);
  });

  it("skips an identical re-import and flags a changed amount as a conflict", async () => {
    const connector = new BppNocopoConnector();
    const [normalised] = await connector.normalize(ocdsRelease, { rowNumber: 1, provenanceBase: provenance() });
    const changed = { ...ocdsRelease, awards: [{ date: "2026-03-05T00:00:00.000Z", value: { amount: 700000000, currency: "NGN" }, suppliers: [{ name: "Example Construction Ltd" }] }] };
    const [changedNormalised] = await connector.normalize(changed, { rowNumber: 1, provenanceBase: provenance() });
    const result = await runPipeline({
      connector,
      rawRecords: [ocdsRelease, changed],
      provenanceBase: provenance(),
      existingPublished: [
        { entityType: "CONTRACT", naturalKey: "ocds-test-001", entityId: "contract-1", fingerprint: fingerprintForRecord(normalised) },
      ],
    });
    expect(result.rows[0].status).toBe("SKIPPED_DUPLICATE");
    expect(result.rows[1].status).toBe("CONFLICT");
    expect(result.rows[1].duplicateOf).toBe("contract-1");
  });

  it("reads flat CSV rows exported from the same dataset", async () => {
    const connector = new BppNocopoConnector();
    const csv = [
      "ocid,title,procuringEntityName,contractorName,awardValue,awardDate,currency",
      "ocds-csv-9,Rural electrification,Federal Ministry of Power,SolarCo Ltd,25000000,2026-01-20,NGN",
    ].join("\n");
    const raw = await connector.fetch({ sourceUrl: null, content: Buffer.from(csv, "utf8"), payload: null });
    const [normalised] = await connector.normalize(raw[0], { rowNumber: 1, provenanceBase: provenance() });
    if (normalised.record.entityType !== "CONTRACT") throw new Error("expected contract");
    expect(normalised.record.awardValue).toBe("25000000");
    expect(normalised.record.procuringEntityName).toBe("Federal Ministry of Power");
  });
});

describe("Budget Office mapping and reconciliation", () => {
  it("normalises CSV lines with MDA, year, code, amounts, releases and expenditure", async () => {
    const connector = new BudgetOfficeConnector();
    const raw = await connector.fetch({ sourceUrl: null, content: Buffer.from(budgetCsv, "utf8"), payload: null });
    const result = await runPipeline({ connector, rawRecords: raw, provenanceBase: provenance({ extractionMethod: "CSV_IMPORT" }) });
    expect(result.rows).toHaveLength(4);
    expect(result.rows[0].status).toBe("PENDING_REVIEW");
    expect(result.rows[2].status).toBe("DUPLICATE_IN_BATCH");
    expect(result.rows[3].status).toBe("FAILED");
    const first = result.rows[0].normalised?.record;
    if (!first || first.entityType !== "BUDGET_LINE") throw new Error("expected budget line");
    expect(first.institutionName).toBe("Federal Ministry of Health");
    expect(first.fiscalYear).toBe(2026);
    expect(first.budgetCode).toBe("NG-HEALTH-001");
    expect(first.approvedAmount).toBe("120000000");
    expect(first.revisedAmount).toBe("125000000");
    expect(first.releases[0].amount).toBe("40000000");
    expect(first.expenditures[0].amount).toBe("39000000");
    expect(first.expenditures[0].kind).toBe("CAPITAL");
  });

  it("reconciles line totals to the published appropriation for a sample year", async () => {
    const connector = new BudgetOfficeConnector();
    const raw = await connector.fetch({ sourceUrl: null, content: Buffer.from(budgetCsv, "utf8"), payload: null });
    const result = await runPipeline({ connector, rawRecords: raw, provenanceBase: provenance() });
    const records: NormalisedBudgetLineRecord[] = [];
    for (const row of result.rows) {
      if (row.status === "PENDING_REVIEW" && row.normalised?.record.entityType === "BUDGET_LINE") {
        records.push(row.normalised.record);
      }
    }
    const distinct = records;
    const summary = reconcileBudgetYear(distinct, 2026, "200000000");
    expect(summary.lineCount).toBe(2);
    expect(summary.approvedTotal).toBe("200000000");
    expect(summary.revisedTotal).toBe("205000000");
    expect(summary.reconciles).toBe(true);
    expect(summary.difference).toMatch(/^-?0+(\.0+)?$/);
    const mismatch = reconcileBudgetYear(distinct, 2026, "199000000");
    expect(mismatch.reconciles).toBe(false);
  });
});

describe("PDF and Excel ingestion", () => {
  // pdfjs-dist cold-loads its font/text stack on first use and can exceed
  // the default 5s Jest timeout on a busy machine; extraction itself is
  // fast once loaded. Stage 13 gives this one test a 30s budget.
  it("extracts pipe separated budget lines from a PDF and runs them through the pipeline", async () => {
    const lines = [
      "mda | fiscalYear | budgetCode | description | approvedAmount | revisedAmount",
      "Federal Ministry of Health | 2026 | NG-HEALTH-501 | Primary health centres | 50000000 | 51000000",
      "Federal Ministry of Health | 2026 | NG-HEALTH-502 | Teaching hospital upgrade | 70000000 | 70000000",
    ];
    const pdf = buildPdf(lines);
    expect((await extractPdfTextLines(pdf)).join("\n")).toContain("NG-HEALTH-501");
    const connector = new BudgetOfficeConnector();
    const raw = await connector.fetch({ sourceUrl: null, content: pdf, payload: null });
    expect(raw).toHaveLength(2);
    const result = await runPipeline({ connector, rawRecords: raw, provenanceBase: provenance({ extractionMethod: "PDF_EXTRACTION" }) });
    expect(result.rows.every((row) => row.status === "PENDING_REVIEW")).toBe(true);
    const records = result.rows.flatMap((row) => (row.normalised?.record.entityType === "BUDGET_LINE" ? [row.normalised.record] : []));
    expect(reconcileBudgetYear(records, 2026, "120000000").reconciles).toBe(true);
  }, 30_000);

  it("reads an Excel workbook through the generic connector", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Contracts");
    sheet.addRow(["ocid", "title", "awardValue"]);
    sheet.addRow(["ocds-xls-1", "Water scheme", 1234567]);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    const connector = connectorByKey("generic-excel");
    const raw = await connector.fetch({ sourceUrl: null, content: buffer, payload: null });
    expect(raw).toHaveLength(1);
    const result = await runPipeline({ connector, rawRecords: raw, provenanceBase: provenance({ extractionMethod: "EXCEL_IMPORT" }) });
    expect(result.rows[0].status).toBe("PENDING_REVIEW");
  });
});

describe("website and API connectors", () => {
  it("parses an HTML table through the website connector", async () => {
    const html = "<table><tr><th>code</th><th>name</th></tr><tr><td>NG-1</td><td>First item</td></tr></table>";
    const connector = connectorByKey("generic-website");
    const raw = await connector.fetch({ sourceUrl: null, content: Buffer.from(html, "utf8"), payload: null });
    expect(raw).toEqual([expect.objectContaining({ code: "NG-1", name: "First item" })]);
  });

  it("reads a JSON API payload through the API connector", async () => {
    const connector = connectorByKey("generic-api");
    const raw = await connector.fetch({
      sourceUrl: null,
      content: null,
      payload: [{ id: "a1", value: 10 }],
    });
    const result = await runPipeline({ connector, rawRecords: raw, provenanceBase: provenance({ extractionMethod: "API" }) });
    expect(result.rows[0].status).toBe("PENDING_REVIEW");
  });
});
