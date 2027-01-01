# Analytics reports, Transparency Index and state expansion (Stage 12)

## What runs

1. Reports read only publicly visible published records (officially published or independently verified). Nothing in this stage seeds figures as data, and no live state portal is fetched on a schedule. State connectors process operator supplied downloads and URLs through the Stage 4 pipeline until each licence check is recorded.
2. An import still flows snapshot first, parse second, then moderator review. Approving a state contract, state or LGA budget line, or ward project publishes inside one transaction with the audit row. A present but unresolvable state, LGA or ward fails loudly at publish time and stays in the review queue. It is never matched by guesswork.
3. Analytics endpoints are read models over the published tables. They never write domain rows. The only write in this module is Transparency Index challenge intake, stored for moderator review.

## The twelve reports

Catalogue in packages/shared/src/analytics.ts, builders in apps/api/src/modules/analytics/analytics-reports.ts, service in analytics.service.ts:

- federal-budget-trends: proposed, approved and revised federal amounts by fiscal year.
- state-budget-trends: the same stages by state and year, with every seeded state listed and unpublished states shown as explicit gaps.
- monthly-faac-distribution: allocations by month and tier, always labelled as intergovernmental transfers, not project budgets.
- lga-comparisons: local allocation totals and record counts per LGA against all 774 seeded LGAs, with the covered and gap counts stated.
- capital-expenditure-trends: capital, recurrent and kind-not-published expenditure kept in separate groups.
- contract-award-distributions: documented awards by year, procuring entity and category, counting awards with no published value separately.
- contractor-concentration: documented award value and counts per contractor with shares, plus the plain statement that concentration alone is not evidence of wrongdoing.
- project-delivery-performance: counts by the nine project statuses, overdue counted only from published expected completion dates.
- institution-spending: approved, released and expenditure by institution and year, each stage in its own column.
- constituency-tracking: project counts by named constituency, with unassigned projects in their own group.
- historical-administration-comparisons: fiscal year series labelled with a governor only where a published tenure covers that state and year. Years without a tenure carry no administration name.
- data-availability-scorecards: per state counts of budgets, allocations, contracts and projects with their gaps listed.

Money is summed only within one stage, using the Stage 2 decimal sum helper. A stage with no published amount in a group returns null, which the web renders as Not published, never zero.

## Coverage honesty

Every report envelope (AnalyticsReportEnvelope) carries period, coverage, method and generatedAt next to its data. The coverage block states the record count behind the report, its period start and end, institution and state counts, and each contributing source with publisher, licence note, update schedule, last collection date and record count.

Completeness follows the ingestion rule from Stage 4: isComplete is true only when a published expected total was met. Analytics over published records normally has no publisher expected total, so isComplete stays false and the note says the counts cover RepWatch records only. A dataset of 500 records therefore reads as 500 records over its true period and institutions, never as full coverage. Reads are capped at 5000 rows per source table, and the cap is stated in coverage when a read hits it.

## Public Information Transparency Index

Weights, fixed in packages/shared/src/analytics.ts: published budgets 20 percent, implementation reports 20 percent, procurement records 20 percent, allocation information 15 percent, project data 15 percent, timeliness 10 percent.

The index measures published information only. It never measures corruption, effectiveness, value for money or service quality, and every response carries that disclaimer. Scoring is pure and deterministic in apps/api/src/modules/analytics/transparency-index.ts:

- Budgets, implementation reports, procurement records and project data score 100 with evidence in three or more reporting years, 65 with two years, 35 with one year, and 0 with none.
- Allocation information scores 100 with twelve or more published months, 75 with six or more, 50 with three or more, 25 with fewer, and 0 with none.
- Timeliness scores from the gap between the newest evidence and its reporting period: 100 within 90 days, then 80, 55, 30 and 10 up to beyond two years.
- No overall score is published below the coverage floor: every component needs at least one evidence record and at least three components need evidence in two or more distinct periods. Below the floor the component scores and counts are shown and the overall score stays null with the reason stated.

Evidence per jurisdiction is counted from geo-tagged published records: budget lines, releases and expenditures, contracts, allocations and projects. The method text published in every response matches this rubric, including the two year periods counted for depth.

Challenges: POST /analytics/transparency-index/challenges accepts jurisdiction, optional component, a message of at least 20 characters, and optional contact email and supporting URL. Rows land in the transparency_challenges table with status OPEN (migration 20261217000000_transparency_challenges, approve path unchanged). A challenge changes no score until a moderator reviews it and a correction is published. GET /admin/transparency-index/challenges lists intake behind the analytics:view permission and never returns contact emails. The web challenge form at /transparency-index says the same thing in plain words before submission.

## State expansion connectors

Configuration lives in packages/shared/src/state-sources.ts. Each entry is one state dataset: DataSource slug, dataset kind (state-budget, state-contracts, lga-budget or ward-projects), state slug, name and geography source code, source and publisher names, base URL when verified, extraction method, licence note, update schedule, coverage note, and liveFetchEnabled. Enugu is configured for all four datasets as the worked example, because the source document names the Enugu e-Procurement portal as the state OCDS example. Its state code NG014 comes from the vendored geography snapshot. No licence fact, portal URL or update schedule is asserted for any live portal: entries without a recorded check say so, and live fetching stays off.

Onboarding a new state means adding its config entries and seeding its DataSource rows (apps/api/prisma/seed-state-sources.mjs, wired into seed.mjs). The connector factory (createStateConnector in apps/api/src/modules/ingestion/state-connectors.ts), the registry, the pipeline and the publisher need no per state code changes. The job DataSource slug selects the config, supplied through ConnectorRecordContext.dataSourceSlug by the import service and the pipeline. Rows may also name their own geography, which overrides the config default for that row.

Dataset behaviour:

- state-contracts reuses the BPP OCDS mapper and stamps the configured tier and geography, so state contracts in OCDS form where published land on CONTRACT records with state, LGA and ward links.
- state-budget and lga-budget reuse the Budget Office mapper, stamp tier STATE or LOCAL, and prefix the state segment onto the natural key so the same budget code in two states is never one line. LGA budget rows must name their LGA or validation fails them visibly.
- ward-projects maps rows onto PROJECT records: title, published status words mapped onto the nine locked statuses (anything unmapped becomes UNVERIFIED with the raw words kept in transformations), funding and implementing institutions as separate roles, budget year and dates, and ward then LGA geography. A row with an LGA but no ward publishes at LGA level with a warning; a row with neither fails validation.

Publisher changes (publisher.ts): contract, tender and budget line publishing now resolve optional tier and geography against the seeded states, LGAs and wards (code first, then slug, then slugified name inside the parent). Federal records without geography publish exactly as before. Institutions created from state records carry the state tier and geography. PROJECT publishing upserts by slug, attaches the named constituency where published, and writes one primary project location (ward, else LGA, else state label).

Review scope (review.service.ts): contract and budget line records with a non-federal tier or geography now use the Stage 5 footprint path (tier, connector dataset, resolved state, LGA and ward ids), so a regional moderator scoped to the state can decide them. Records with no tier or geography keep the Stage 4 federal-only rule.

## Endpoints and pages

- GET /statistics: homepage figures owned by the explorer module (approved federal budget, documented contract awards total, FAAC allocations total, tracked, completed and awaiting verification projects), each with coverage, period and method. The analytics module does not register this route again.
- GET /analytics: the twelve report definitions plus the index weights and challenge route.
- GET /analytics/{reportKey}: one report envelope. Query params year, state, tier and limit are validated with the shared analyticsQuerySchema.
- GET /analytics/transparency-index: federal plus every state, with component evidence and withheld reasons.
- GET /analytics/transparency-index/{type}/{slug}: one jurisdiction (federal, a state slug or code, or LGA with ?state=).
- POST /analytics/transparency-index/challenges: public challenge intake.
- GET /admin/transparency-index/challenges: staff list behind analytics:view.
- GET /analytics/state-expansion and /analytics/state-expansion/{stateSlug}: per state datasets with source, licence note, update schedule, last collection date, record counts and gap notes. States without published data show gaps on their pages.
- Web: /analytics (all twelve reports with coverage, method, tables, and Recharts bar charts for federal budget trends, monthly federal FAAC, capital expenditure, contract award values by year and project counts by status; a chart plots only published values and the table under it stays authoritative), /transparency-index (weights, method, jurisdiction scores and the challenge form), /analytics/state-expansion (every state and dataset).

## Seeds and verification

- apps/api/prisma/seed-state-sources.mjs upserts the four Enugu DataSource rows with licence notes and coverage notes recorded. ImportService.ensureDataSource also creates a configured state DataSource from the shared config when an operator imports against a new slug, so config stays the single source of truth at runtime.
- node apps/api/prisma/verify-analytics-state.mjs runs offline checks: catalogue and weights, 500 record coverage honesty, the coverage floor, Enugu config values against the geography snapshot, and every state dataset gap on an empty dataset.
- Unit tests: analytics.spec.ts covers the catalogue, coverage acceptance rule, every report builder including gaps and null stages, index weights, scoring, the withheld score case and challenge validation. state-connectors.spec.ts covers config onboarding through the factory, Enugu OCDS stamping, missing state failure, row geography fallback, state and LGA budget stamping and natural keys, and ward project mapping with status words. Together with the earlier suites the API unit run is 118 tests across 9 suites.
- E2E tests: analytics.e2e-spec.ts boots the real Nest app with Prisma stubbed and asserts the catalogue and weights over HTTP, the 500 record coverage envelope (500 records, true 2024 to 2026 period, two institutions, never complete), a 404 for an unknown report, and challenge intake acceptance plus short message rejection. The e2e run is 5 tests across 2 suites including health.
- Database paths (state publish to contracts, budget lines and projects, challenge creation, report reads over live tables) are typechecked and covered at pipeline and builder level. Run migrate, seed, approve one fixture row per state dataset through the review queue, then read /analytics/state-expansion/enugu and /analytics/transparency-index/state/enugu before relying on scheduled collection. The challenge table migration must be applied by migrate deploy like the others.

Known limits: report reads aggregate in memory over a 5000 row cap per table and say so in coverage when capped, which suits the current holdings. Administration labels cover governors only, because those are the tenures the published records carry per state and year; presidential terms are deliberately not inferred from budget years. Timeliness uses the newest evidence update RepWatch holds against its reporting period, since publisher publication timestamps are not uniformly published.
