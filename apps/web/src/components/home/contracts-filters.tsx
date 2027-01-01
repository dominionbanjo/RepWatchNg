"use client";

import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { LgaSelector } from "@/components/geography/lga-selector";
import { StateSelector } from "@/components/geography/state-selector";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface ContractsFilterValues {
  state?: string;
  lga?: string;
  q?: string;
  contractor?: string;
  government?: string;
  institution?: string;
  category?: string;
  method?: string;
  status?: string;
  year?: string;
  minAmount?: string;
  maxAmount?: string;
  awardFrom?: string;
  awardTo?: string;
}

export interface ContractsFiltersProps {
  states: Array<{ slug: string; name: string }>;
  lgas: Array<{ slug: string; name: string; stateSlug: string }>;
  contractors: Array<{ slug: string; name: string }>;
  institutions: Array<{ slug: string; name: string }>;
  facets: { categories: string[]; methods: string[]; statuses: string[] };
  initial: ContractsFilterValues;
}

const selectClass =
  "flex h-9 rounded-md border border-input bg-background px-3 text-sm";

/**
 * URL-synced filters for the contracts explorer (Section 4.6): contractor,
 * contracting government (tier), state, LGA, ministry or agency, award
 * amount range, award date range, category, method, status and award year.
 * Every value lives in the URL so a filtered view is shareable.
 */
function ContractsFilters({
  states,
  lgas,
  contractors,
  institutions,
  facets,
  initial,
}: ContractsFiltersProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [stateSlug, setStateSlug] = React.useState(initial.state);
  const [lgaSlug, setLgaSlug] = React.useState(initial.lga);
  const [q, setQ] = React.useState(initial.q ?? "");
  const [contractor, setContractor] = React.useState(initial.contractor ?? "");
  const [government, setGovernment] = React.useState(initial.government ?? "");
  const [institution, setInstitution] = React.useState(initial.institution ?? "");
  const [category, setCategory] = React.useState(initial.category ?? "");
  const [method, setMethod] = React.useState(initial.method ?? "");
  const [status, setStatus] = React.useState(initial.status ?? "");
  const [year, setYear] = React.useState(initial.year ?? "");
  const [minAmount, setMinAmount] = React.useState(initial.minAmount ?? "");
  const [maxAmount, setMaxAmount] = React.useState(initial.maxAmount ?? "");
  const [awardFrom, setAwardFrom] = React.useState(initial.awardFrom ?? "");
  const [awardTo, setAwardTo] = React.useState(initial.awardTo ?? "");

  const apply = (next: Partial<ContractsFilterValues>) => {
    const merged: ContractsFilterValues = {
      state: stateSlug,
      lga: lgaSlug,
      q: q || undefined,
      contractor: contractor || undefined,
      government: government || undefined,
      institution: institution || undefined,
      category: category || undefined,
      method: method || undefined,
      status: status || undefined,
      year: year || undefined,
      minAmount: minAmount || undefined,
      maxAmount: maxAmount || undefined,
      awardFrom: awardFrom || undefined,
      awardTo: awardTo || undefined,
      ...next,
    };
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(merged)) {
      if (value) params.set(key, value);
    }
    const suffix = params.toString();
    router.push(suffix ? `${pathname}?${suffix}` : pathname, { scroll: false });
  };

  const clearAll = () => {
    setStateSlug(undefined);
    setLgaSlug(undefined);
    setQ("");
    setContractor("");
    setGovernment("");
    setInstitution("");
    setCategory("");
    setMethod("");
    setStatus("");
    setYear("");
    setMinAmount("");
    setMaxAmount("");
    setAwardFrom("");
    setAwardTo("");
    router.push(pathname, { scroll: false });
  };

  const field = (
    id: string,
    label: string,
    control: React.ReactNode,
  ) => (
    <div className="flex min-w-44 flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-muted-foreground">
        {label}
      </label>
      {control}
    </div>
  );

  const plainSelect = (
    id: string,
    value: string,
    onChange: (value: string) => void,
    placeholder: string,
    options: Array<{ value: string; label: string }>,
  ) => (
    <select
      id={id}
      value={value}
      className={selectClass}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{placeholder}</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      role="search"
      aria-label="Filter contracts"
      onSubmit={(event) => {
        event.preventDefault();
        apply({});
      }}
    >
      <div className="flex min-w-52 flex-1 flex-col gap-1.5 sm:max-w-72">
        <label htmlFor="contracts-q" className="text-xs font-medium text-muted-foreground">
          Search title, reference, contractor or institution
        </label>
        <Input id="contracts-q" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search contracts" />
      </div>
      {field(
        "contracts-contractor",
        "Contractor",
        plainSelect(
          "contracts-contractor",
          contractor,
          (value) => {
            setContractor(value);
            apply({ contractor: value || undefined });
          },
          "All contractors",
          contractors.map((c) => ({ value: c.slug, label: c.name })),
        ),
      )}
      {field(
        "contracts-government",
        "Contracting government",
        plainSelect(
          "contracts-government",
          government,
          (value) => {
            setGovernment(value);
            apply({ government: value || undefined });
          },
          "All governments",
          [
            { value: "FEDERAL", label: "Federal" },
            { value: "STATE", label: "State" },
            { value: "LOCAL", label: "Local government" },
          ],
        ),
      )}
      <div className="flex min-w-44 flex-col gap-1.5">
        <label htmlFor="contracts-state" className="text-xs font-medium text-muted-foreground">
          State
        </label>
        <StateSelector
          id="contracts-state"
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
        <label htmlFor="contracts-lga" className="text-xs font-medium text-muted-foreground">
          LGA
        </label>
        <LgaSelector
          id="contracts-lga"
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
      {field(
        "contracts-institution",
        "Ministry or agency",
        plainSelect(
          "contracts-institution",
          institution,
          (value) => {
            setInstitution(value);
            apply({ institution: value || undefined });
          },
          "All institutions",
          institutions.map((i) => ({ value: i.slug, label: i.name })),
        ),
      )}
      {field(
        "contracts-minamount",
        "Award amount from (NGN)",
        <Input
          id="contracts-minamount"
          value={minAmount}
          inputMode="decimal"
          placeholder="Minimum award value"
          onChange={(event) => setMinAmount(event.target.value)}
        />,
      )}
      {field(
        "contracts-maxamount",
        "Award amount to (NGN)",
        <Input
          id="contracts-maxamount"
          value={maxAmount}
          inputMode="decimal"
          placeholder="Maximum award value"
          onChange={(event) => setMaxAmount(event.target.value)}
        />,
      )}
      {field(
        "contracts-awardfrom",
        "Award date from",
        <Input
          id="contracts-awardfrom"
          type="date"
          value={awardFrom}
          onChange={(event) => setAwardFrom(event.target.value)}
        />,
      )}
      {field(
        "contracts-awardto",
        "Award date to",
        <Input
          id="contracts-awardto"
          type="date"
          value={awardTo}
          onChange={(event) => setAwardTo(event.target.value)}
        />,
      )}
      {field(
        "contracts-year",
        "Award year",
        <Input
          id="contracts-year"
          value={year}
          inputMode="numeric"
          placeholder="2026"
          onChange={(event) => setYear(event.target.value)}
        />,
      )}
      {field(
        "contracts-category",
        "Category",
        plainSelect(
          "contracts-category",
          category,
          (value) => {
            setCategory(value);
            apply({ category: value || undefined });
          },
          "All categories",
          facets.categories.map((value) => ({ value, label: value })),
        ),
      )}
      {field(
        "contracts-method",
        "Method",
        plainSelect(
          "contracts-method",
          method,
          (value) => {
            setMethod(value);
            apply({ method: value || undefined });
          },
          "All methods",
          facets.methods.map((value) => ({ value, label: value })),
        ),
      )}
      {field(
        "contracts-status",
        "Status",
        plainSelect(
          "contracts-status",
          status,
          (value) => {
            setStatus(value);
            apply({ status: value || undefined });
          },
          "All statuses",
          facets.statuses.map((value) => ({ value, label: value })),
        ),
      )}
      <div className="flex gap-2">
        <Button type="submit">Apply filters</Button>
        <Button type="button" variant="outline" onClick={clearAll}>
          Clear filters
        </Button>
      </div>
    </form>
  );
}

export { ContractsFilters };
