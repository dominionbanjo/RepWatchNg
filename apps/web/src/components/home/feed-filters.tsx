"use client";

import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { LgaSelector } from "@/components/geography/lga-selector";
import { StateSelector } from "@/components/geography/state-selector";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PROJECT_STATUSES, projectStatusLabel } from "@/lib/api";

export interface FeedFiltersProps {
  states: Array<{ slug: string; name: string }>;
  lgas: Array<{ slug: string; name: string; stateSlug: string }>;
  categories: string[];
  initial: {
    state?: string;
    lga?: string;
    q?: string;
    category?: string;
    status?: string;
    year?: string;
  };
  /** Include the year and category fields (project feed). */
  showCategoryYear?: boolean;
}

const ALL = "__all__";

/**
 * URL-synced filters for the project feed (Section 4.2 D: state, LGA,
 * category, year, status, plus a text search). Changes rewrite the
 * query string, so a filtered feed stays shareable and the server list
 * under it re-renders with the same values.
 */
function FeedFilters({ states, lgas, categories, initial, showCategoryYear = true }: FeedFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [stateSlug, setStateSlug] = React.useState(initial.state);
  const [lgaSlug, setLgaSlug] = React.useState(initial.lga);
  const [q, setQ] = React.useState(initial.q ?? "");
  const [category, setCategory] = React.useState(initial.category ?? ALL);
  const [status, setStatus] = React.useState(initial.status ?? ALL);
  const [year, setYear] = React.useState(initial.year ?? "");

  const apply = (next: { state?: string; lga?: string; q?: string; category?: string; status?: string; year?: string }) => {
    const params = new URLSearchParams();
    const merged = {
      state: next.state !== undefined ? next.state : stateSlug,
      lga: next.lga !== undefined ? next.lga : lgaSlug,
      q: next.q !== undefined ? next.q : q,
      category: next.category !== undefined ? next.category : category,
      status: next.status !== undefined ? next.status : status,
      year: next.year !== undefined ? next.year : year,
    };
    if (merged.state) params.set("state", merged.state);
    if (merged.lga) params.set("lga", merged.lga);
    if (merged.q) params.set("q", merged.q);
    if (showCategoryYear && merged.category && merged.category !== ALL) params.set("category", merged.category);
    if (merged.status && merged.status !== ALL) params.set("status", merged.status);
    if (showCategoryYear && merged.year) params.set("year", merged.year);
    const suffix = params.toString();
    router.push(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
  };

  const clear = () => {
    setStateSlug(undefined);
    setLgaSlug(undefined);
    setQ("");
    setCategory(ALL);
    setStatus(ALL);
    setYear("");
    router.push(pathname, { scroll: false });
  };

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      role="search"
      aria-label="Filter the project feed"
      onSubmit={(event) => {
        event.preventDefault();
        apply({});
      }}
    >
      <div className="flex min-w-52 flex-1 flex-col gap-1.5 sm:max-w-72">
        <label htmlFor="feed-q" className="text-xs font-medium text-muted-foreground">
          Search projects
        </label>
        <Input
          id="feed-q"
          value={q}
          onChange={(event) => setQ(event.target.value)}
          placeholder="Search by title"
        />
      </div>
      <div className="flex min-w-44 flex-col gap-1.5">
        <label htmlFor="feed-state" className="text-xs font-medium text-muted-foreground">
          State
        </label>
        <StateSelector
          id="feed-state"
          states={states.map((s) => ({ id: s.slug, name: s.name }))}
          value={stateSlug}
          placeholder="All states"
          allowAll
          onValueChange={(next) => {
            const value = !next || next === "__all_states__" ? undefined : next;
            setStateSlug(value);
            setLgaSlug(undefined);
            apply({ state: value, lga: undefined });
          }}
        />
      </div>
      <div className="flex min-w-44 flex-col gap-1.5">
        <label htmlFor="feed-lga" className="text-xs font-medium text-muted-foreground">
          LGA
        </label>
        <LgaSelector
          id="feed-lga"
          lgas={lgas.map((l) => ({ id: l.slug, name: l.name, stateId: l.stateSlug }))}
          stateId={stateSlug}
          value={lgaSlug}
          placeholder={stateSlug ? "All LGAs" : "Select a state first"}
          allowAll
          disabled={!stateSlug}
          onValueChange={(next) => {
            const value = !next || next === "__all_lgas__" ? undefined : next;
            setLgaSlug(value);
            apply({ lga: value });
          }}
        />
      </div>
      {showCategoryYear ? (
        <>
          <div className="flex min-w-44 flex-col gap-1.5">
            <label htmlFor="feed-category" className="text-xs font-medium text-muted-foreground">
              Category
            </label>
            <Select
              value={category}
              onValueChange={(next) => {
                setCategory(next);
                apply({ category: next });
              }}
            >
              <SelectTrigger id="feed-category" aria-label="Category">
                <SelectValue placeholder="All categories" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All categories</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex w-32 flex-col gap-1.5">
            <label htmlFor="feed-year" className="text-xs font-medium text-muted-foreground">
              Budget year
            </label>
            <Input
              id="feed-year"
              inputMode="numeric"
              value={year}
              onChange={(event) => setYear(event.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
              placeholder="2026"
            />
          </div>
        </>
      ) : null}
      <div className="flex min-w-44 flex-col gap-1.5">
        <label htmlFor="feed-status" className="text-xs font-medium text-muted-foreground">
          Status
        </label>
        <Select
          value={status}
          onValueChange={(next) => {
            setStatus(next);
            apply({ status: next });
          }}
        >
          <SelectTrigger id="feed-status" aria-label="Status">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All statuses</SelectItem>
            {PROJECT_STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {projectStatusLabel(s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex gap-2">
        <Button type="submit">Search</Button>
        <Button type="button" variant="outline" onClick={clear}>
          Clear filters
        </Button>
      </div>
    </form>
  );
}

export { FeedFilters };
