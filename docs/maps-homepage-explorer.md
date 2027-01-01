# Maps, homepage and Nigeria explorer (Stage 6)

Stage 6 delivers the public discovery shell: MapLibre maps with state, LGA and project
locations, the national transparency homepage, and the Nigeria explorer with state pages
and all 774 LGA profile pages. It builds on the Stage 5 cumulative tree (geography seed,
FAAC and officials imports). All reads are public and need no account.

## Boundaries into PostGIS

Boundary geometry lives in the existing `boundaries` table (PostGIS MultiPolygon, SRID 4326).
The loader at `apps/api/prisma/load-boundaries.mjs` resolves the current geoBoundaries
gbOpen Nigeria download URLs at load time (37 states, 774 LGAs, source GRID3, CC BY 4.0),
matches every feature to the seeded geography, and upserts one Boundary row per unit with
geometry, licence note, source shapeID and loaded timestamp.

Matching is deterministic and reported:

- States match by normalised name, with "Abuja Federal Capital Territory" aliased to the
  seeded FCT.
- LGAs match by feature-centroid point-in-polygon against the matched state polygons,
  then by normalised name inside that state, then by nearest seeded centroid inside the
  state, with a national nearest-centroid fallback for coastal LGAs whose seeded centroid
  falls outside the simplified polygon.

Run after migrate and seed:

```bash
pnpm --filter @repwatch/api db:load-boundaries
node apps/api/prisma/load-boundaries.mjs --dry-run   # match only, no writes
BOUNDARY_GEOMETRY=full node prisma/load-boundaries.mjs
```

The simplified geometry (used by default) is about 4 MB in total and is what the map serves.
`node prisma/verify-explorer.mjs` re-runs the matcher and asserts 37 of 37 states and
774 of 774 LGAs resolve; when DATABASE_URL is set it also checks the loaded PostGIS counts.

`GET /boundaries?kind=STATE|LGA&state=<slug>` serves the GeoJSON. Units without loaded
geometry return a Point at their centroid with `boundaryLoaded: false`, and the response
meta carries a missing notice plus the licence note. The map never invents an outline.

## API additions

New module: `apps/api/src/modules/explorer` (controller plus pure shaping helpers in
`explorer-shaping.ts`, unit tested in `test/unit/explorer.spec.ts`). Shared contracts live
in `packages/shared/src/explorer.ts`.

- `GET /states` and `GET /states/:slug`: state summaries and the full profile aggregate
  (governor and administration, historical administrations, budgets by year, budget
  implementation sums per stage, FAAC yearly totals and monthly series, procurement,
  projects by status, ministries and agencies, assembly representatives, every LGA,
  coverage gaps).
- `GET /boundaries`: state or LGA GeoJSON from PostGIS as described above.
- `GET /statistics`: the six homepage figures. Each item carries value, year, period,
  record count, source names, a plain coverage note and a link to the filtered records.
  Money is null (never zero) until a reviewed record publishes it. The federal budget
  figure is the latest fiscal year with approved amounts, or the requested `?year=`.
- `GET /insights`: largest FAAC LGAs, capital expenditure by state, procuring entities by
  award value, contractors with multiple documented awards (with the standing note that
  several contracts are not evidence of wrongdoing), and projects longest without an
  update. Each insight states its period, source and coverage limits.
- `GET /contracts`, `GET /contracts/:slug`, `GET /projects`, `GET /projects/:slug`:
  public lists and details the homepage, explorer tabs and map links land on. Contract
  detail separates award value, tender estimate, amendments and payments. Project detail
  separates funding institution from implementing agency and budget line amounts from
  contract awards.
- `GET /project-locations`: points labelled EXACT, LGA_CENTROID or STATE_CENTROID, each
  linking to its project page. Points without coordinates are excluded and stay visible
  in the accompanying tables.
- `GET /budgets`: budget rows with proposed, approved and revised amounts in separate
  columns.
- `GET /representatives?state=&lga=&ward=`: the find-your-representatives backing query.
  Slots run president, vice president, governor, deputy governor, senator, House member,
  state assembly member, LGA chairman, ward councillor, appointed administrator. Empty
  slots return an explicit notice. Federal legislators resolve through their office state,
  LGA or constituency state.
- `GET /allocations.csv?state=&lga=&tier=&year=`: the downloadable table behind the LGA
  allocations tab, with the not-a-project-budget label on every row.

The Stage 5 LGA detail response (`GET /lgas/:stateSlug/:lgaSlug`) gained additive fields:
budgets by year (each stage summed separately), recent contracts, projects, full
leadership history (current and former), source documents, wards, boundary status and
coverage gaps. Public reports remain an explicit gap until the citizen reporting stage
publishes moderated reports.

Visibility follows the existing public directory rules: contracts, projects, budgets and
allocations only appear when officially published or independently verified. Officials
keep the stricter rule (source record plus verified date). Community-reported portal rows
never reach these public reads.

## Web pages

- `/` homepage: hero with the Who represents you finder, national overview cards (year and
  coverage next to each number, clicking opens the filtered records), the Explore Nigeria
  map, recently awarded contracts (title, institution, contractor, value, date, location,
  verification), the searchable project feed (state, LGA, category, year, status and text
  filters in the URL), and accountability insight cards. Sections load behind Suspense
  skeletons and failsoft error banners keep the shell usable.
- `/explore`: the hierarchy page with the same map block, a federal government section,
  and cards for all 37 states.
- `/explore/states/[state]`: the state profile described in the API section, with the LGA
  map, FAAC monthly chart (ChartCard period and source footer) and every LGA linked.
- `/explore/states/[state]/lgas/[lga]`: tabs for Overview, Allocations, Budgets,
  Contracts, Projects, Leadership, Documents and Public reports. The Allocations tab
  charts monthly values and downloads the CSV. Every one of the 774 LGAs renders; empty
  tabs show an explicit gap panel, never zeros.
- `/find-representatives`: state, LGA and optional ward selectors with the grouped
  results linking to `/officials/[slug]` profiles.
- Thin records pages the statistics and pins link to: `/officials`, `/officials/[slug]`,
  `/contracts`, `/contracts/[slug]`, `/projects`, `/projects/[slug]`, `/budgets`,
  `/allocations`. Later stages own the full explorers and will extend these.

Map behaviour: state polygons load first, LGA polygons overlay the selected state, and
centroid points stand in for units without geometry. Clicking a state writes the same
`state` and `lga` URL filters the tables use. The map canvas is keyboard pannable when
focused, and the state/LGA lists beside it provide the full keyboard and mobile path to
every profile. Project pins open a popup that labels exact points versus centroid
fallbacks and links to the project page.

## Verification

- `pnpm --filter @repwatch/api test` includes `explorer.spec.ts` (monthly series,
  yearly totals skipping nulls, CSV escaping and labelling, representative slot
  precedence and empty-slot notices, coverage stat serialisation, boundary meta gaps).
- `node apps/api/prisma/verify-explorer.mjs` asserts the boundary matcher resolves
  37 of 37 states and 774 of 774 LGAs (database checks run when DATABASE_URL is set).
- Typechecks and the web production build run with no API reachable: pages render their
  error and gap states instead of failing the build.
