import { Injectable } from "@nestjs/common";

/**
 * Effective-dated tenure and affiliation queries (Stage 2 people task).
 *
 * endDate is the inclusive last day in post or affiliated. NULL endDate
 * means still current. History is never overwritten: querying a past date
 * returns the holder of that time, and the current holder is a different
 * row. The database additionally rejects overlapping tenures for one
 * office (exclusion constraint in the migration), so read helpers can
 * assume at most one holder per office on any given day.
 */

export interface EffectiveDated {
  startDate: Date | string;
  endDate?: Date | string | null;
}

function toTime(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

export function effectiveOn<T extends EffectiveDated>(items: T[], on: Date | string): T | undefined {
  const at = toTime(on);
  return items.find((item) => {
    const start = toTime(item.startDate);
    const end = item.endDate === null || item.endDate === undefined ? Infinity : toTime(item.endDate);
    return start <= at && at <= end;
  });
}

export function currentEffective<T extends EffectiveDated>(items: T[]): T | undefined {
  const open = items.filter((item) => item.endDate === null || item.endDate === undefined);
  open.sort((a, b) => toTime(b.startDate) - toTime(a.startDate));
  return open[0];
}

/**
 * Holder for a calendar year, evaluated mid-year (1 July) so a handover in
 * the middle of the year resolves deterministically to the holder who
 * served most of that year. Use holderOnDate for an exact day.
 */
export function effectiveForYear<T extends EffectiveDated>(items: T[], year: number): T | undefined {
  return effectiveOn(items, new Date(Date.UTC(year, 6, 1)));
}

export function rangesOverlap(a: EffectiveDated, b: EffectiveDated): boolean {
  const aStart = toTime(a.startDate);
  const aEnd = a.endDate === null || a.endDate === undefined ? Infinity : toTime(a.endDate);
  const bStart = toTime(b.startDate);
  const bEnd = b.endDate === null || b.endDate === undefined ? Infinity : toTime(b.endDate);
  return aStart <= bEnd && bStart <= aEnd;
}

@Injectable()
export class TenureService {
  holderOnDate<T extends EffectiveDated>(tenures: T[], on: Date | string): T | undefined {
    return effectiveOn(tenures, on);
  }

  currentHolder<T extends EffectiveDated>(tenures: T[]): T | undefined {
    return currentEffective(tenures);
  }

  holderForYear<T extends EffectiveDated>(tenures: T[], year: number): T | undefined {
    return effectiveForYear(tenures, year);
  }

  affiliationOnDate<T extends EffectiveDated>(affiliations: T[], on: Date | string): T | undefined {
    return effectiveOn(affiliations, on);
  }

  affiliationForYear<T extends EffectiveDated>(affiliations: T[], year: number): T | undefined {
    return effectiveForYear(affiliations, year);
  }
}
