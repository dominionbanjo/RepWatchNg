import { Injectable } from "@nestjs/common";

/**
 * Labelled money-stage reads (Stage 2 finance and procurement task).
 *
 * Proposed, approved, revised, released and spent money are different
 * stages with different labels and reporting periods, and awarded and paid
 * are different stages again. This module is the only place stage totals
 * are summed, and it sums only within one stage: releases sum to the
 * RELEASED figure, expenditures sum to the EXPENDITURE figure, payments
 * sum to the PAYMENT figure. A stage with no published rows returns null
 * (unknown), never zero, so readers never see an invented figure.
 *
 * Amounts are returned as decimal strings. Arithmetic uses scaled BigInt
 * addition, never floats, so large naira values keep exact pennies.
 */

export type DecimalLike = { toString(): string } | string | bigint | number | null | undefined;

export interface MoneyEvent {
  amount: DecimalLike;
  periodStart?: Date | string | null;
  periodEnd?: Date | string | null;
  /** Single-day events (a release or payment date) when no period is given. */
  date?: Date | string | null;
}

export type StageReportingPeriod =
  | { type: "FISCAL_YEAR"; fiscalYear: number | null }
  | { type: "PERIOD"; start: string | null; end: string | null }
  | { type: "DATE"; date: string | null };

export interface StageFigure {
  stage: "PROPOSED" | "APPROVED" | "REVISED" | "RELEASED" | "EXPENDITURE" | "AWARDED" | "PAYMENT";
  label: string;
  amount: string | null;
  currency: string;
  reportingPeriod: StageReportingPeriod;
}

export interface BudgetLineStageInput {
  proposedAmount?: DecimalLike;
  approvedAmount?: DecimalLike;
  revisedAmount?: DecimalLike;
  currency?: string | null;
  fiscalYear?: number | null;
  releases?: MoneyEvent[];
  expenditures?: MoneyEvent[];
}

export interface ContractStageInput {
  awardValue?: DecimalLike;
  currency?: string | null;
  awardDate?: Date | string | null;
  periodStart?: Date | string | null;
  periodEnd?: Date | string | null;
  payments?: MoneyEvent[];
}

function decimalString(value: DecimalLike): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text === "" ? null : text;
}

interface ScaledDecimal {
  scaled: bigint;
  scale: number;
}

function parseScaled(text: string): ScaledDecimal {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    throw new Error(`not a decimal amount: ${text}`);
  }
  const [, sign, whole, fraction = ""] = match;
  const digits = `${whole}${fraction}`.replace(/^0+(?=\d)/, "");
  const scaled = BigInt(digits || "0") * (sign === "-" ? -1n : 1n);
  return { scaled, scale: fraction.length };
}

function formatScaled(scaled: bigint, scale: number): string {
  const negative = scaled < 0n;
  const digits = (negative ? -scaled : scaled).toString().padStart(scale + 1, "0");
  if (scale === 0) return negative ? `-${digits}` : digits;
  const whole = digits.slice(0, digits.length - scale) || "0";
  const fraction = digits.slice(digits.length - scale);
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

/** Exact decimal addition over string amounts. Empty input means unknown. */
export function sumDecimalStrings(values: Array<string | null | undefined>): string | null {
  const present: string[] = [];
  for (const value of values) {
    if (value !== null && value !== undefined && value !== "") present.push(value);
  }
  if (present.length === 0) return null;
  const parsed = present.map(parseScaled);
  const scale = Math.max(...parsed.map((item) => item.scale));
  let total = 0n;
  for (const item of parsed) {
    total += item.scaled * 10n ** BigInt(scale - item.scale);
  }
  return formatScaled(total, scale);
}

function isoOrNull(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function eventPeriod(events: MoneyEvent[]): { start: string | null; end: string | null } {
  const starts: string[] = [];
  const ends: string[] = [];
  for (const event of events) {
    const start = isoOrNull(event.periodStart) ?? isoOrNull(event.date);
    const end = isoOrNull(event.periodEnd) ?? isoOrNull(event.date);
    if (start) starts.push(start);
    if (end) ends.push(end);
  }
  starts.sort();
  ends.sort();
  return {
    start: starts.length > 0 ? starts[0] : null,
    end: ends.length > 0 ? ends[ends.length - 1] : null,
  };
}

function sumEvents(events: MoneyEvent[] | undefined): string | null {
  if (!events || events.length === 0) return null;
  return sumDecimalStrings(events.map((event) => decimalString(event.amount)));
}

export function getBudgetLineStageFigures(line: BudgetLineStageInput): StageFigure[] {
  const currency = line.currency ?? "NGN";
  const fiscalYear = line.fiscalYear ?? null;
  const appropriationPeriod: StageReportingPeriod = { type: "FISCAL_YEAR", fiscalYear };
  const releases = line.releases ?? [];
  const expenditures = line.expenditures ?? [];
  return [
    {
      stage: "PROPOSED",
      label: "Proposed budget",
      amount: decimalString(line.proposedAmount),
      currency,
      reportingPeriod: appropriationPeriod,
    },
    {
      stage: "APPROVED",
      label: "Approved budget",
      amount: decimalString(line.approvedAmount),
      currency,
      reportingPeriod: appropriationPeriod,
    },
    {
      stage: "REVISED",
      label: "Revised budget",
      amount: decimalString(line.revisedAmount),
      currency,
      reportingPeriod: appropriationPeriod,
    },
    {
      stage: "RELEASED",
      label: "Released",
      amount: sumEvents(releases),
      currency,
      reportingPeriod: { type: "PERIOD", ...eventPeriod(releases) },
    },
    {
      stage: "EXPENDITURE",
      label: "Actual expenditure",
      amount: sumEvents(expenditures),
      currency,
      reportingPeriod: { type: "PERIOD", ...eventPeriod(expenditures) },
    },
  ];
}

export function getContractStageFigures(contract: ContractStageInput): StageFigure[] {
  const currency = contract.currency ?? "NGN";
  const payments = contract.payments ?? [];
  const hasPeriod = contract.periodStart !== null && contract.periodStart !== undefined
    || contract.periodEnd !== null && contract.periodEnd !== undefined;
  const awardPeriod: StageReportingPeriod = hasPeriod
    ? { type: "PERIOD", start: isoOrNull(contract.periodStart), end: isoOrNull(contract.periodEnd) }
    : { type: "DATE", date: isoOrNull(contract.awardDate) };
  return [
    {
      stage: "AWARDED",
      label: "Awarded",
      amount: decimalString(contract.awardValue),
      currency,
      reportingPeriod: awardPeriod,
    },
    {
      stage: "PAYMENT",
      label: "Paid",
      amount: sumEvents(payments),
      currency,
      reportingPeriod: { type: "PERIOD", ...eventPeriod(payments) },
    },
  ];
}

@Injectable()
export class MoneyStagesService {
  budgetLineFigures(line: BudgetLineStageInput): StageFigure[] {
    return getBudgetLineStageFigures(line);
  }

  contractFigures(contract: ContractStageInput): StageFigure[] {
    return getContractStageFigures(contract);
  }
}
