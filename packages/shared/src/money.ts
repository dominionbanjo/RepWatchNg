/**
 * Money formatting shared by web and api (docs/blueprint/03-design-tokens.md).
 *
 * Amounts are stored as Decimal and formatted at render time. The API
 * returns the numeric value plus a currency code, never a preformatted
 * string. NULL means unknown or not published, never zero, so a null
 * formats to the unknown label instead of a fake amount.
 *
 * String inputs are formatted with string arithmetic so large Decimal
 * values keep every digit (no float rounding on the way through).
 */

export interface FormatMoneyOptions {
  currency?: string;
  /** Shown when the value is null or undefined. Defaults to "Not published". */
  unknownLabel?: string;
}

const CURRENCY_PREFIX: Record<string, string> = {
  NGN: "₦",
};

function groupThousands(intPart: string): string {
  let rest = intPart;
  let grouped = "";
  while (rest.length > 3) {
    grouped = `,${rest.slice(-3)}${grouped}`;
    rest = rest.slice(0, -3);
  }
  return `${rest}${grouped}`;
}

/** Round a decimal string half up to two fraction digits, grouping thousands. */
function formatDecimalString(raw: string): string | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw.trim());
  if (!match) return null;
  const [, sign, intPart, fracRaw = ""] = match;
  let frac = (fracRaw + "00").slice(0, 2);
  let intDigits = intPart.replace(/^0+(?=\d)/, "");
  const thirdDigit = fracRaw[2];
  if (thirdDigit !== undefined && thirdDigit >= "5") {
    const cents = Number(frac) + 1;
    if (cents === 100) {
      frac = "00";
      intDigits = (BigInt(intDigits) + 1n).toString();
    } else {
      frac = String(cents).padStart(2, "0");
    }
  }
  return `${sign === "-" && (intDigits !== "0" || frac !== "00") ? "-" : ""}${groupThousands(intDigits)}.${frac}`;
}

export function formatMoney(
  value: string | number | bigint | null | undefined,
  options: FormatMoneyOptions = {},
): string {
  const currency = (options.currency ?? "NGN").toUpperCase();
  const unknownLabel = options.unknownLabel ?? "Not published";
  if (value === null || value === undefined || value === "") return unknownLabel;

  let formatted: string | null;
  if (typeof value === "bigint") {
    formatted = formatDecimalString(value.toString());
  } else if (typeof value === "number") {
    if (!Number.isFinite(value)) return unknownLabel;
    formatted = formatDecimalString(Math.abs(value) < 1e21 ? value.toFixed(2) : String(value));
  } else {
    formatted = formatDecimalString(value);
  }
  if (formatted === null) return unknownLabel;

  const prefix = CURRENCY_PREFIX[currency];
  const negative = formatted.startsWith("-");
  const digits = negative ? formatted.slice(1) : formatted;
  const sign = negative ? "-" : "";
  return prefix ? `${sign}${prefix}${digits}` : `${sign}${currency} ${digits}`;
}

/** Naira convenience wrapper: formatMoney(value, { currency: "NGN" }). */
export function formatNaira(
  value: string | number | bigint | null | undefined,
  options: Omit<FormatMoneyOptions, "currency"> = {},
): string {
  return formatMoney(value, { ...options, currency: "NGN" });
}
