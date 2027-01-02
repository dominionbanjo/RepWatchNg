import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface MoneyProps {
  /** Decimal amount as stored: string from the API, or number for demo data. Null means unknown. */
  value: string | number | bigint | null | undefined;
  currency?: string;
  /** Shown instead of an amount when the value is null. Defaults to "Not published". */
  unknownLabel?: string;
  className?: string;
}

/**
 * Money figure display (Section 7.3): Geist Mono with tabular numerals so
 * columns of figures align, and one consistent naira format everywhere.
 * A null amount renders the unknown label, never a fake zero.
 */
function Money({ value, currency = "NGN", unknownLabel, className }: MoneyProps) {
  if (value === null || value === undefined || value === "") {
    return (
      <span className={cn("text-sm text-muted-foreground", className)}>
        {unknownLabel ?? "Not published"}
      </span>
    );
  }
  return (
    <span className={cn("font-mono tabular-nums", className)}>
      {formatMoney(value, { currency, unknownLabel })}
    </span>
  );
}

export { Money };
