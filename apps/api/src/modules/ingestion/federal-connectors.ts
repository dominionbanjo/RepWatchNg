import type {
  ConnectorFetchInput,
  ConnectorRecordContext,
  GovernmentDataConnector,
  NormalisedBudgetLineRecord,
  NormalisedContractRecord,
  NormalisedGovernmentRecord,
  ValidationResult,
} from "@repwatch/shared";
import { ApiConnector, CsvConnector, ExcelConnector, PdfConnector } from "./connectors";
import { sumDecimalStrings } from "../finance/money-stages.service";
import {
  currencyOf,
  dateOf,
  isNegativeMoney,
  moneyOf,
  pick,
  slugify,
  textOf,
} from "./values";

/**
 * Federal specialised connectors. Both accept the published download
 * shapes (JSON, CSV and Excel for BPP; PDF, Excel and CSV for the Budget
 * Office) and map them onto the normalised contract and budget line
 * records the publisher materialises after moderator review.
 *
 * Licence gate (docs/blueprint/07-connectors.md): live scheduled fetching
 * stays off until the licence and redistribution check is recorded per
 * source. These connectors process operator supplied downloads and URLs
 * through the same pipeline, so enabling a verified endpoint later is a
 * data source configuration change, not new code.
 */

function asRow(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : { value: raw };
}

function nested(row: Record<string, unknown>, ...keys: string[]): Record<string, unknown> {
  for (const key of keys) {
    const value = row[key];
    if (value && typeof value === "object") return value as Record<string, unknown>;
  }
  return {};
}

function firstOf(...values: Array<unknown>): unknown {
  for (const value of values) {
    if (value !== null && value !== undefined && value !== "") return value;
  }
  return undefined;
}

async function fetchAny(
  input: ConnectorFetchInput,
  routes: Array<() => Promise<unknown[]>>,
): Promise<unknown[]> {
  if (input.payload) {
    const payload = input.payload as Record<string, unknown>;
    if (Array.isArray(payload?.releases)) return payload.releases as unknown[];
    if (Array.isArray(input.payload)) return input.payload as unknown[];
    return [input.payload];
  }
  let lastError: Error | null = null;
  for (const route of routes) {
    try {
      return await route();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  throw lastError ?? new Error("no connector route could read the source");
}

export function detectContentKind(content: Uint8Array | null, sourceUrl: string | null): string {
  if (content) {
    if (Buffer.from(content.subarray(0, 5)).toString("utf8") === "%PDF-") return "pdf";
    if (Buffer.from(content.subarray(0, 2)).toString("hex") === "504b") return "excel";
    const head = Buffer.from(content.subarray(0, 512)).toString("utf8").trimStart();
    if (head.startsWith("{") || head.startsWith("[")) return "api";
    return "csv";
  }
  const url = (sourceUrl ?? "").toLowerCase();
  if (url.endsWith(".pdf")) return "pdf";
  if (url.endsWith(".xlsx") || url.endsWith(".xls")) return "excel";
  if (url.endsWith(".csv")) return "csv";
  return "api";
}

export class BppNocopoConnector implements GovernmentDataConnector {
  readonly connectorKey = "bpp-nocopo";
  readonly sourceName = "Bureau of Public Procurement (NOCOPO)";
  readonly sourceType = "api" as const;
  readonly extractionMethod = "API" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    const kind = detectContentKind(input.content, input.sourceUrl);
    return fetchAny(input, [
      async () => {
        if (kind === "csv") return new CsvConnector().fetch(input);
        if (kind === "excel") return new ExcelConnector().fetch(input);
        return new ApiConnector().fetch(input);
      },
    ]);
  }

  async normalize(
    rawRelease: unknown,
    context: ConnectorRecordContext,
  ): Promise<NormalisedGovernmentRecord[]> {
    const release = asRow(rawRelease);
    const releaseId = textOf(release.id) ?? textOf(release.ocid);

    // Flat CSV or Excel row shape (one contract per row).
    const flatOcid = textOf(pick(release, ["ocid", "OCID", "ocId"]));
    if (flatOcid && !release.tender && !release.awards) {
      return [this.contractRecord(release, {
        context,
        ocid: flatOcid,
        title: textOf(pick(release, ["title", "tenderTitle", "contractTitle", "description", "itemDescription"])) ?? "Untitled federal contract",
        procuringEntityName:
          textOf(pick(release, ["procuringEntityName", "buyerName", "buyer", "procuringEntity", "clientName"])) ?? "",
        procuringEntityCode: textOf(pick(release, ["procuringEntityCode", "buyerCode", "mdaCode"])),
        contractorName: textOf(pick(release, ["contractorName", "supplierName", "supplier", "awardeeName"])),
        contractorRegistrationIdentifier: textOf(pick(release, ["contractorRegistrationIdentifier", "supplierRegistrationNumber"])),
        awardValue: moneyOf(pick(release, ["awardValue", "awardAmount", "contractAmount", "amount", "award_value"])),
        awardDate: dateOf(pick(release, ["awardDate", "award_date", "date", "publishedDate"])),
        currency: currencyOf(pick(release, ["currency", "awardCurrency"])),
        method: textOf(pick(release, ["method", "procurementMethod", "tenderMethod"])),
        category: textOf(pick(release, ["category", "itemCategory"])),
        status: textOf(pick(release, ["status", "contractStatus"])),
        estimatedValue: moneyOf(pick(release, ["estimatedValue", "tenderValue", "budget"])),
      })];
    }

    // OCDS release shape: tender, awards, contracts, parties.
    const ocid = textOf(release.ocid) ?? flatOcid ?? "";
    const tender = nested(release, "tender");
    const parties = Array.isArray(release.parties) ? (release.parties as Array<Record<string, unknown>>) : [];
    const buyer = parties.find((party) => {
      const roles = Array.isArray(party.roles) ? (party.roles as unknown[]) : [];
      return roles.includes("buyer") || roles.includes("procuringEntity");
    }) ?? nested(release, "buyer");
    const awards = Array.isArray(release.awards) ? (release.awards as Array<Record<string, unknown>>) : [];
    const award = awards[0] ?? {};
    const contracts = Array.isArray(release.contracts) ? (release.contracts as Array<Record<string, unknown>>) : [];
    const contract = contracts[0] ?? {};
    const supplierParty = parties.find((party) => {
      const roles = Array.isArray(party.roles) ? (party.roles as unknown[]) : [];
      return roles.includes("supplier") || roles.includes("awardee");
    });
    const supplier = (Array.isArray(firstOf(award.suppliers, contract.suppliers))
      ? ((firstOf(award.suppliers, contract.suppliers) as unknown[]) [0] as Record<string, unknown> | undefined)
      : undefined) ?? supplierParty ?? {};
    const tenderValue = nested(tender, "value");
    const awardValue = nested(award, "value");
    const contractValue = nested(contract, "value");
    const buyerName =
      textOf(buyer.name) ?? textOf((buyer.party as Record<string, unknown> | undefined)?.name) ?? "";
    const supplierName =
      textOf(supplier.name) ?? textOf((supplier.party as Record<string, unknown> | undefined)?.name);
    return [
      this.contractRecord(release, {
        context,
        ocid,
        title:
          textOf(tender.title) ??
          textOf(contract.title) ??
          textOf(award.title) ??
          `Federal contract ${ocid || releaseId || context.rowNumber}`,
        procuringEntityName: buyerName,
        procuringEntityCode: textOf(buyer.id),
        contractorName: supplierName,
        contractorRegistrationIdentifier: textOf(supplier.id),
        awardValue:
          moneyOf(awardValue.amount) ?? moneyOf(contractValue.amount) ?? moneyOf(award.amount),
        awardDate: dateOf(firstOf(award.date, contract.dateSigned, release.date)),
        currency: currencyOf(firstOf(awardValue.currency, contractValue.currency, tenderValue.currency)),
        method: textOf(tender.procurementMethod),
        category: textOf(tender.category) ?? textOf(nested(tender, "items") && ((tender.items as Array<Record<string, unknown>> | undefined)?.[0]?.category)),
        status: textOf(contract.status) ?? textOf(award.status),
        estimatedValue: moneyOf(tenderValue.amount),
        tenderItems: tender.items,
        period: nested(contract, "period"),
      }),
    ];
  }

  private contractRecord(
    raw: unknown,
    input: {
      context: ConnectorRecordContext;
      ocid: string;
      title: string;
      procuringEntityName: string;
      procuringEntityCode: string | null;
      contractorName: string | null;
      contractorRegistrationIdentifier: string | null;
      awardValue: string | null;
      awardDate: string | null;
      currency: string;
      method: string | null;
      category: string | null;
      status: string | null;
      estimatedValue: string | null;
      tenderItems?: unknown;
      period?: Record<string, unknown>;
    },
  ): NormalisedGovernmentRecord {
    const record: NormalisedContractRecord = {
      entityType: "CONTRACT",
      naturalKey: input.ocid,
      ocid: input.ocid,
      title: input.title,
      procurementMethod: input.method,
      category: input.category,
      status: input.status,
      tenderEstimatedValue: input.estimatedValue,
      procuringEntityName: input.procuringEntityName,
      procuringEntityCode: input.procuringEntityCode,
      contractorName: input.contractorName,
      contractorRegistrationIdentifier: input.contractorRegistrationIdentifier,
      awardValue: input.awardValue,
      awardDate: input.awardDate,
      currency: input.currency,
      periodStart: input.period ? dateOf(input.period.startDate) : null,
      periodEnd: input.period ? dateOf(input.period.endDate) : null,
    };
    const transformations: NormalisedGovernmentRecord["transformations"] = [
      { targetField: "ocid", sourceField: "ocid", rawValue: input.ocid || null },
      { targetField: "title", sourceField: "tender.title", rawValue: input.title },
      { targetField: "procuringEntityName", sourceField: "buyer.name", rawValue: input.procuringEntityName || null },
      { targetField: "contractorName", sourceField: "awards[0].suppliers[0].name", rawValue: input.contractorName },
      { targetField: "awardValue", sourceField: "awards[0].value.amount", rawValue: input.awardValue },
      { targetField: "awardDate", sourceField: "awards[0].date", rawValue: input.awardDate },
    ];
    if (input.tenderItems) {
      transformations.push({ targetField: "category", sourceField: "tender.items[0].category", rawValue: input.category });
    }
    void raw;
    return {
      record,
      provenance: {
        ...input.context.provenanceBase,
        originalSourceIdentifier: input.ocid || null,
      },
      transformations,
    };
  }

  async validate(record: NormalisedGovernmentRecord): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    if (record.record.entityType !== "CONTRACT") {
      return { valid: false, errors: ["bpp-nocopo normalises to CONTRACT records only"], warnings };
    }
    const contract = record.record;
    if (!contract.ocid) errors.push("missing OCID: the OCID is the source identifier and is required");
    if (!contract.procuringEntityName) errors.push("missing procuring entity: a contract award without a buyer cannot publish");
    if (isNegativeMoney(contract.awardValue)) errors.push("award value is negative");
    if (isNegativeMoney(contract.tenderEstimatedValue)) errors.push("tender estimated value is negative");
    if (!contract.awardValue) warnings.push("no award amount published, awardValue will stay unknown (null), not zero");
    if (!contract.awardDate) warnings.push("no award date published");
    if (!contract.contractorName) warnings.push("no contractor (supplier) named in this release");
    if (record.provenance.originalSourceIdentifier === null) {
      errors.push("missing original source identifier in provenance");
    }
    return { valid: errors.length === 0, errors, warnings };
  }
}

const BUDGET_MDA_KEYS = ["mda", "MDA", "institution", "institutionName", "ministry", "agency", "mdAName", "entityName"];
const BUDGET_YEAR_KEYS = ["fiscalYear", "year", "budgetYear", "fiscal_year"];
const BUDGET_CODE_KEYS = ["budgetCode", "code", "budget_code", "itemCode", "headCode"];
const BUDGET_DESC_KEYS = ["description", "item", "lineItem", "projectDescription", "name", "title"];

export class BudgetOfficeConnector implements GovernmentDataConnector {
  readonly connectorKey = "budget-office";
  readonly sourceName = "Budget Office of the Federation";
  readonly sourceType = "excel" as const;
  readonly extractionMethod = "EXCEL_IMPORT" as const;

  async fetch(input: ConnectorFetchInput): Promise<unknown[]> {
    const kind = detectContentKind(input.content, input.sourceUrl);
    if (kind === "pdf") return new PdfConnector().fetch(input);
    if (kind === "excel") return new ExcelConnector().fetch(input);
    if (kind === "csv") return new CsvConnector().fetch(input);
    return new ApiConnector().fetch(input);
  }

  async normalize(
    rawRow: unknown,
    context: ConnectorRecordContext,
  ): Promise<NormalisedGovernmentRecord[]> {
    const row = asRow(rawRow);
    const institutionName = textOf(pick(row, BUDGET_MDA_KEYS)) ?? "";
    const institutionCode = textOf(pick(row, ["institutionCode", "mdaCode", "code_mda"]));
    const rawYear = pick(row, BUDGET_YEAR_KEYS);
    const fiscalYear = typeof rawYear === "number" ? rawYear : Number(textOf(rawYear)?.slice(0, 4));
    const budgetCode = textOf(pick(row, BUDGET_CODE_KEYS)) ?? "";
    const description = textOf(pick(row, BUDGET_DESC_KEYS)) ?? budgetCode ?? "Budget line";
    const kindRaw = textOf(pick(row, ["expenditureKind", "kind", "classification", "economicClassification"]));
    const kind = kindRaw && kindRaw.toUpperCase().includes("CAPITAL")
      ? "CAPITAL"
      : kindRaw && (kindRaw.toUpperCase().includes("RECURRENT") || kindRaw.toUpperCase().includes("PERSONNEL") || kindRaw.toUpperCase().includes("OVERHEAD"))
        ? "RECURRENT"
        : null;
    const rowPeriodStart = dateOf(pick(row, ["reportingPeriodStart", "periodStart", "period_start"]));
    const rowPeriodEnd = dateOf(pick(row, ["reportingPeriodEnd", "periodEnd", "period_end"]));
    const quarter = textOf(pick(row, ["quarter", "period", "reportingPeriod"]));
    const releases: NormalisedBudgetLineRecord["releases"] = [];
    const expenditures: NormalisedBudgetLineRecord["expenditures"] = [];
    const releaseAmount = moneyOf(pick(row, ["releaseAmount", "releasedAmount", "releases", "cashReleased", "release"]));
    const releasePeriod = periodForQuarter(fiscalYear, quarter, rowPeriodStart, rowPeriodEnd);
    if (releaseAmount) releases.push({ amount: releaseAmount, periodStart: releasePeriod.start, periodEnd: releasePeriod.end, kind });
    const expenditureAmount = moneyOf(pick(row, ["actualExpenditure", "expenditure", "actualAmount", "expended", "spentAmount"]));
    if (expenditureAmount) expenditures.push({ amount: expenditureAmount, periodStart: releasePeriod.start, periodEnd: releasePeriod.end, kind });

    const record: NormalisedBudgetLineRecord = {
      entityType: "BUDGET_LINE",
      naturalKey: `${slugify(institutionCode ?? institutionName)}:${fiscalYear}:${budgetCode}`,
      institutionName,
      institutionCode,
      fiscalYear,
      budgetCode,
      description,
      category: textOf(pick(row, ["category"])),
      economicClassification: kindRaw,
      fundingSource: textOf(pick(row, ["fundingSource", "funding_source"])),
      proposedAmount: moneyOf(pick(row, ["proposedAmount", "proposed", "estimate"])),
      approvedAmount: moneyOf(pick(row, ["approvedAmount", "approved", "originalBudget", "budget", "appropriation"])),
      revisedAmount: moneyOf(pick(row, ["revisedAmount", "revised", "revisedBudget", "virement"])),
      currency: currencyOf(pick(row, ["currency"])),
      releases,
      expenditures,
    };
    return [
      {
        record,
        provenance: { ...context.provenanceBase, originalSourceIdentifier: record.naturalKey },
        transformations: [
          { targetField: "institutionName", sourceField: "mda", rawValue: institutionName || null },
          { targetField: "fiscalYear", sourceField: "fiscalYear", rawValue: Number.isFinite(fiscalYear) ? fiscalYear : null },
          { targetField: "budgetCode", sourceField: "budgetCode", rawValue: budgetCode || null },
          { targetField: "approvedAmount", sourceField: "approvedAmount", rawValue: record.approvedAmount },
          { targetField: "revisedAmount", sourceField: "revisedAmount", rawValue: record.revisedAmount },
        ],
      },
    ];
  }

  async validate(record: NormalisedGovernmentRecord): Promise<ValidationResult> {
    const errors: string[] = [];
    const warnings: string[] = [];
    if (record.record.entityType !== "BUDGET_LINE") {
      return { valid: false, errors: ["budget-office normalises to BUDGET_LINE records only"], warnings };
    }
    const line = record.record;
    if (!line.institutionName && !line.institutionCode) errors.push("missing MDA: a budget line needs its ministry, department or agency");
    if (!Number.isInteger(line.fiscalYear) || line.fiscalYear < 1990 || line.fiscalYear > 2200) {
      errors.push("missing or unreadable fiscal year");
    }
    if (!line.budgetCode) errors.push("missing budget code: the line natural key needs its published code");
    for (const [label, amount] of [
      ["approved amount", line.approvedAmount],
      ["revised amount", line.revisedAmount],
      ["proposed amount", line.proposedAmount],
    ] as const) {
      if (isNegativeMoney(amount)) errors.push(`${label} is negative`);
    }
    for (const release of line.releases) {
      if (isNegativeMoney(release.amount)) errors.push("a release amount is negative");
    }
    for (const expenditure of line.expenditures) {
      if (isNegativeMoney(expenditure.amount)) errors.push("an expenditure amount is negative");
    }
    if (!line.approvedAmount && !line.revisedAmount) warnings.push("no approved or revised amount published, amounts stay unknown (null)");
    return { valid: errors.length === 0, errors, warnings };
  }
}

function periodForQuarter(
  fiscalYear: number,
  quarter: string | null,
  start: string | null,
  end: string | null,
): { start: string | null; end: string | null } {
  if (start || end) return { start, end };
  const match = quarter?.match(/[Qq]([1-4])/) ?? quarter?.match(/quarter\s*([1-4])/i);
  if (!match || !Number.isFinite(fiscalYear)) return { start: null, end: null };
  const q = Number(match[1]);
  const month = (q - 1) * 3 + 1;
  const startIso = new Date(Date.UTC(fiscalYear, month - 1, 1)).toISOString();
  const lastDay = new Date(Date.UTC(fiscalYear, month + 2, 0)).getUTCDate();
  const endIso = new Date(Date.UTC(fiscalYear, month + 1, lastDay)).toISOString();
  return { start: startIso, end: endIso };
}

/** Sum approved amounts from normalised budget lines for one fiscal year. */
export function reconcileBudgetYear(
  records: NormalisedBudgetLineRecord[],
  fiscalYear: number,
  publishedAppropriationTotal: string | null,
): { fiscalYear: number; lineCount: number; approvedTotal: string | null; revisedTotal: string | null; publishedTotal: string | null; difference: string | null; reconciles: boolean | null } {
  const lines = records.filter((record) => record.fiscalYear === fiscalYear);
  const approvedTotal = sumDecimalStrings(lines.map((line) => line.approvedAmount));
  const revisedTotal = sumDecimalStrings(lines.map((line) => line.revisedAmount));
  const publishedTotal = publishedAppropriationTotal ? moneyOf(publishedAppropriationTotal) : null;
  let difference: string | null = null;
  let reconciles: boolean | null = null;
  if (publishedTotal && approvedTotal) {
    difference = sumDecimalStrings([approvedTotal, publishedTotal.startsWith("-") ? publishedTotal.slice(1) : "-" + publishedTotal.replace(/^-/, "")]);
    if (publishedTotal.startsWith("-")) {
      difference = sumDecimalStrings([approvedTotal, publishedTotal.slice(1)]);
    }
    reconciles = difference !== null && /^-?0+(\.0+)?$/.test(difference);
  }
  return { fiscalYear, lineCount: lines.length, approvedTotal, revisedTotal, publishedTotal, difference, reconciles };
}
