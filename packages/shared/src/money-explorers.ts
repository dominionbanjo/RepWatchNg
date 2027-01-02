/**
 * Shared contracts for the Stage 7 money explorers: the budget and
 * allocation explorer (blueprint Section 4.5), the contract and
 * procurement explorer (Section 4.6) and the Section 3.2 financial
 * indicators.
 *
 * Money stages stay separate everywhere (Section 3.2): proposed,
 * approved, revised, released and actual expenditure on a budget line,
 * and award value, tender estimate and payments on a contract are
 * different figures with different meanings. They are never added to
 * one another. A null amount means nothing has been published for that
 * stage yet, never zero.
 */

/** The eleven budget categories from source Section 4.5. */
export const BUDGET_CATEGORY_OPTIONS = [
  { slug: "health", label: "Health" },
  { slug: "education", label: "Education" },
  { slug: "infrastructure", label: "Infrastructure" },
  { slug: "roads-and-transportation", label: "Roads and transportation" },
  { slug: "agriculture", label: "Agriculture" },
  { slug: "security", label: "Security" },
  { slug: "water-and-sanitation", label: "Water and sanitation" },
  { slug: "housing", label: "Housing" },
  { slug: "energy", label: "Energy" },
  { slug: "administration", label: "Administration" },
  { slug: "social-development", label: "Social development" },
] as const;

export type BudgetCategorySlug = (typeof BUDGET_CATEGORY_OPTIONS)[number]["slug"];

/**
 * Normalise a stored or requested category value to a slug so filters
 * match across the spellings sources use ("Health", "HEALTH",
 * "Roads & Transportation", "roads-and-transportation").
 */
export function budgetCategorySlug(value: string | null | undefined): string | null {
  if (!value) return null;
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug === "" ? null : slug;
}

/** Canonical label for a category value when it is one of the eleven. */
export function budgetCategoryLabel(value: string | null | undefined): string | null {
  const slug = budgetCategorySlug(value);
  if (!slug) return null;
  const match = BUDGET_CATEGORY_OPTIONS.find((option) => option.slug === slug);
  return match ? match.label : value?.trim() ?? null;
}

/** True when a stored category matches a requested filter value. */
export function budgetCategoryMatches(
  stored: string | null | undefined,
  requested: string | null | undefined,
): boolean {
  if (!requested) return true;
  const storedSlug = budgetCategorySlug(stored);
  const requestedSlug = budgetCategorySlug(requested);
  if (!storedSlug || !requestedSlug) return false;
  return storedSlug === requestedSlug;
}

/** One money stage total over a filtered set of budget lines. */
export interface BudgetStageTotal {
  stage: "PROPOSED" | "APPROVED" | "REVISED" | "RELEASED" | "EXPENDITURE";
  label: string;
  /** Null when no visible line publishes this stage. Never a summed mix. */
  amount: string | null;
  currency: string;
  /** How many of the totalled lines publish this stage. */
  publishedLineCount: number;
}

/** A Section 3.2 indicator computed from a filtered set of lines. */
export interface MoneyIndicator {
  key:
    | "budgetUtilisation"
    | "releaseRate"
    | "capitalVsRecurrent"
    | "contractAwardVsApprovedBudget";
  label: string;
  /** Primary money amount for the indicator, when it has one. */
  amount: string | null;
  currency: string;
  /** Percentage with two decimals as a string, or null when not calculable. */
  percent: string | null;
  numeratorAmount: string | null;
  denominatorAmount: string | null;
  /** Extra labelled splits, for example capital and recurrent amounts. */
  breakdown: Array<{
    label: string;
    amount: string | null;
    currency: string;
    /** Share of the classified total, percent string, when calculable. */
    percent: string | null;
    recordCount: number;
  }>;
  /** Reporting period the calculation covers. Always stated. */
  period: string;
  /** How the figure was calculated, in plain language. Always stated. */
  method: string;
  /** Source datasets behind the lines used. */
  source: string;
  coverageNote: string;
}

/** The five stage procurement lifecycle from source Section 4.6. */
export type ContractLifecycleStageKey =
  | "PLANNING"
  | "TENDERING"
  | "AWARD"
  | "CONTRACTING"
  | "IMPLEMENTATION";

export const CONTRACT_LIFECYCLE_STAGES: Array<{
  key: ContractLifecycleStageKey;
  label: string;
}> = [
  { key: "PLANNING", label: "Planning" },
  { key: "TENDERING", label: "Tendering" },
  { key: "AWARD", label: "Award" },
  { key: "CONTRACTING", label: "Contracting" },
  { key: "IMPLEMENTATION", label: "Implementation" },
];

export interface ContractLifecycleStage {
  key: ContractLifecycleStageKey;
  label: string;
  /**
   * DOCUMENTED when a published record evidences the stage.
   * UNAVAILABLE when no record for the stage has been published.
   * Unavailable never means the stage did not happen, and it is never
   * labelled as an incomplete stage.
   */
  status: "DOCUMENTED" | "UNAVAILABLE";
  detail: string;
  /** ISO date evidencing the stage, when the record publishes one. */
  date: string | null;
  /** Money amount evidencing the stage, when the record publishes one. */
  amount: string | null;
  currency: string;
}

/** One contracting institution on a contractor profile. */
export interface ContractorInstitutionSummary {
  institution: { id: string; name: string; slug: string };
  awardCount: number;
  /** Awards with a published award value. */
  documentedAwardCount: number;
  /** Sum of published award values only, or null when none publish a value. */
  documentedValue: string | null;
  currency: string;
}

/** Documented award total for one currency on a contractor profile. */
export interface ContractorCurrencyTotal {
  currency: string;
  amount: string | null;
  /** Awards whose award value was published in this currency. */
  documentedAwardCount: number;
}
