# Budget and contract explorers (Stage 7)

Stage 7 turns the Stage 6 thin records pages into the full money explorers from
blueprint Sections 4.5 and 4.6: a budget and allocation explorer with line level
filtering, linkable budget line pages, Section 3.2 indicators, a contract
explorer with the full Section 4.6 filter set, contract pages with the five
stage procurement lifecycle, and contractor profiles. It builds on the Stage 6
cumulative tree. All reads are public and need no account.

## Money stage rule

Proposed, approved, revised, released and actual expenditure on a budget line
are separate money stages (Section 3.2), as are a tender estimate, an award
value and payments on a contract. Totals sum one stage at a time. Stages are
never added together, and a stage with no published record stays null (shown
as "Not published"), never zero.

## API additions

All reads live in the existing modules: `apps/api/src/modules/explorer`
(budget lines list, contract list and detail extensions, contractor reads),
`apps/api/src/modules/ingestion/controllers.ts` (budget line detail) and
`apps/api/src/modules/ingestion/public-directory.controller.ts` (allocations
filters). Shared contracts and constants live in
`packages/shared/src/money-explorers.ts`, and pure shaping helpers (stage
totals, indicators, lifecycle, contractor grouping) live in
`explorer-shaping.ts` with unit tests in `test/unit/money-explorers.spec.ts`.

- `GET /budget-lines`: line level list with filters for tier, state, LGA,
  MDA (`institution` or `mda` slug), fiscal year, budget category (the eleven
  Section 4.5 categories, matched across source spellings), economic
  classification (code contains), project code, funding source and free text
  (`q` over item, project description, budget code and project code). The
  response carries the page of lines plus `totals` (one total per money
  stage, with the count of lines publishing that stage), a `totalsNote`
  stating how many lines the totals cover, `indicators` (below) and `facets`
  for the filter selects. Totals and indicators recompute from the filtered
  set: they cover the first 2000 matching lines in fiscal year order, and
  the response says so when more lines match (`totalsTruncated`).
- `GET /budget-lines/:id` (existing Stage 4 endpoint, extended): now returns
  the full line record for public pages: tier, budget, state, LGA and ward,
  project code and description, location label, explicit stage amounts,
  releases and expenditures (published records only), a capital, recurrent
  and unclassified expenditure breakdown, linked contracts and projects, and
  the source document. Only officially published or independently verified
  lines are returned; anything else is a 404. Each line is independently
  linkable at `/budgets/<id>`.
- `GET /contracts`: extended with `government` (procuring entity tier),
  `ministry` (alias of `institution`), `category`, `method`, `status`,
  `year` (award year), `awardFrom` and `awardTo` (award date range), and
  `minAmount` and `maxAmount` (award value range). `q` also searches
  contractor and institution names. The response meta now carries the
  matching award count, the total documented award value over all matching
  awards (published award values only), how many awards publish a value, and
  the award date period, plus `facets` (distinct categories, methods and
  statuses). Existing parameters (`state`, `lga`, `institution`,
  `contractor`, `ocid`, `limit`, `offset`) behave as before.
- `GET /contracts/:slug` (existing, extended): now also returns `awardYear`,
  a `duration` object (contract period with a plain label),
  `relatedProjects` (the linked project plus published projects on the same
  budget line), `lifecycle` (the five stages, below), and tender
  published and close dates with the tender source document.
- `GET /contractors`: contractor summaries (award count, awards with a
  published value, total documented value) for the contract filter select,
  searchable by name with `q`.
- `GET /contractors/:slug`: the contractor profile read: all published
  awards, total documented value (single currency only; per-currency totals
  are always listed), awards with a published value, award period, and
  `institutions`, one summary per contracting institution with its award
  count and documented value. The standing note says several contracts are
  not, on their own, evidence of wrongdoing.
- `GET /allocations`: extended with `year`, `limit` and `offset` (the
  existing `tier`, `state` and `lga` filters are unchanged), so the
  allocations page filters server side instead of trimming a 500 row fetch
  in the browser. Response shape is unchanged (a bare row array).

### Section 3.2 indicators

`GET /budget-lines` returns four indicators, each with its period, method,
source and coverage note beside the figure:

- Budget utilisation: actual expenditure divided by the revised budget
  (approved where no revised figure is published), over the lines that
  publish both. Lines without published expenditure are excluded, never
  counted as zero spend.
- Release rate: amount released divided by the same budget denominator,
  over lines publishing both.
- Capital versus recurrent expenditure: published expenditure split by its
  recorded kind. Shares use classified expenditure (capital plus recurrent)
  as the denominator. Expenditure whose kind the source does not publish is
  shown as its own unclassified row and never assigned a kind.
- Contract awards versus approved budget: linked published award values
  divided by approved budgets for the same lines. The ratio compares two
  different money stages; it never adds them.

### Procurement lifecycle

Each contract page lists planning, tendering, award, contracting and
implementation. A stage is documented only when a published record evidences
it: tendering from the linked tender record, award from the contract award
date or value, contracting from a published contract period or amendments,
and implementation from published payments or a related project. Planning has
no record type in the source data, so it is marked unavailable until planning
records are published. Unavailable always means undocumented in the published
records. It is never presented as an incomplete or failed stage.

## Web pages

- `/budgets`: the budget explorer. Every filter (search, tier, year, state,
  LGA, MDA, category, economic classification, project code, funding source)
  submits as a GET form, so a filtered view is shareable by URL. The page
  shows per-stage totals for the filters, the four Section 3.2 indicators
  with period, method and source, and the line table (item with project
  description, category and codes, MDA, year, proposed, approved (original),
  revised, released and actual expenditure in separate columns, location and
  source). Pagination preserves the filters.
- `/budgets/[id]`: the linkable budget line page with facts (item, MDA, year,
  category, codes, funding source, project description, location), the money
  stage table with reporting periods, capital and recurrent amounts, release
  and expenditure tables, linked contracts and projects, and the source
  document card.
- `/allocations`: FAAC list with tier, state, LGA and year filters applied
  server side, pagination, and the existing CSV download. Every amount keeps
  its not-a-project-budget label.
- `/contracts`: the contract explorer. The filter bar (now including
  contractor, contracting government, ministry or agency, amount range,
  award date range, category, method, status and award year) syncs to the
  URL. The results header recomputes the matching count and total documented
  award value from the filters. Contractor names link to profiles.
- `/contracts/[slug]`: contract page with procuring entity, contractor
  (linked to its profile), location, award year, method, duration, OCID,
  the lifecycle card, amendments, payments where published, related
  projects, and original documents (contract and tender sources).
- `/contractors/[slug]`: contractor profile with published award count,
  total documented value, awards with a published value, contracting
  institutions table, full award history, and the standing note that several
  contracts are not evidence of wrongdoing.

Visibility follows the existing public rules: only officially published or
independently verified records appear, and contractor profiles require a
published contractor record.

## Verification

- `pnpm --filter @repwatch/api test` includes `money-explorers.spec.ts`
  (the eleven categories and slug matching, exact percentage maths, per-stage
  totals that never mix stages, the four indicators including null handling,
  lifecycle documented versus unavailable rules, and contractor grouping and
  currency totals).
- `pnpm typecheck` covers shared, API and web. The web production build
  renders with no API reachable: pages show their error and empty states.
