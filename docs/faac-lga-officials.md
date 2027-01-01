# FAAC, LGA and officials imports (Stage 5)

## What runs

1. The Stage 4 pipeline is reused unchanged in shape: POST /admin/imports creates an ImportJob, the worker snapshots the raw document, stages rows, then normalises, validates and deduplicates them into the moderator review queue. Nothing publishes before review approval.
2. Approving a queue item publishes inside one transaction with the audit row. A row whose geography does not match the seeded states and LGAs fails loudly at publish time and stays in the queue for a moderator to reject or fix at source. It is never matched by LGA name alone.
3. Failed, duplicate and conflict rows stay visible on GET /admin/imports/:id/rows with their errors, as in Stage 4.

Licence gate: live scheduled fetching stays off until the licence and redistribution check is recorded per source (blueprint 07-connectors.md, decision D-03). The seeded sources accept operator supplied downloads, documents and URLs through the same pipeline today. No allocation amounts and no officials are seeded as data.

## Connectors

Implemented in apps/api/src/modules/ingestion/faac-officials-connectors.ts, contracts in packages/shared/src/ingestion.ts:

- nbs-faac and oagf-faac map PDF, Excel, CSV and API shaped FAAC tables onto ALLOCATION records: tier (FEDERAL, STATE or LOCAL), state and LGA identifiers (source code, slug or name), optional recipient institution, amount, currency and reporting period. Monthly periods accept 2026-01, January 2026 and ISO dates. The natural key is tier, recipient geo segment, institution segment and period month. A LOCAL row with no LGA, a missing or negative amount, or a missing period fails validation and stays visible. An allocation is an intergovernmental transfer for its tier and period. It is never a project budget and every public read labels it that way.
- lga-portal maps Local Governance Accountability Portal rows by shape: profile rows onto LGA_PROFILE records (state plus LGA slug or source code, council name, coordinates), FAAC rows onto ALLOCATION records, and official rows onto OFFICIAL records forced to COMMUNITY_REPORTED until cross-checked against an official source, because the portal is a secondary aggregator.
- inec-nass-officials maps INEC, National Assembly and state assembly rows onto OFFICIAL records: full name, source official identifier where published, office title and derived office kind (senator, House member, governor, deputy governor, state assembly member, LGA official, executive or other), institution, constituency where published, party, and an effective-dated tenure (end date is the inclusive last day in post, no end date means currently serving).
- institutions maps ministry, department, agency and council lists onto INSTITUTION records with tier, type, state and LGA where published, parent ministry or institution where published, former names, and status.

Every institution and official row must carry a source reference and a last verified date or validation fails it. The publisher stores both on the profile row (primary source record plus verifiedAt).

## Coverage and the LGA pages

Geography itself is canonical and already seeded: 37 states including FCT and all 774 LGAs. Publishing an LGA_PROFILE verifies the row against that seed, fills coordinates only where they are missing, and attaches the named council. It never creates geography ad hoc.

assessLgaCoverage in apps/api/src/modules/ingestion/geography-coverage.ts compares normalised allocations with the seeded geography: covered LGAs have at least one allocation, every other LGA is an explicit gap, and rows naming an unknown LGA code, an unknown state, or an LGA under the wrong state are listed as mismatches for review.

Public reads (apps/api/src/modules/ingestion/public-directory.controller.ts):

- GET /lgas lists every seeded LGA with its FAAC record count and, where the count is zero, the explicit gap notice. Every LGA renders.
- GET /lgas/:stateSlug/:lgaSlug returns the profile, the council where published and visible, current visible officials, and the monthly FAAC history ascending by period, each row with tier, period, amount, currency, verification status and source document. With no history, faacGapNotice says plainly that nothing has been published yet. Nothing is shown as zero and no figure is estimated.
- GET /allocations filters by tier, state and LGA.
- GET /institutions and GET /officials (plus GET /officials/:slug) are filtered to officially published or independently verified records that carry a source record and a last verified date. Community-reported records stay out of the public directory, including the single profile page.

## Review scope

Stage 4 federal records keep the federal-only approval rule. Stage 5 records carry their real footprint into the scope check: tier from the record, dataset from the connector key, and the seeded state and LGA row ids resolved from the geo codes or slugs in the payload. A regional moderator scoped to a state or LGA can therefore decide records inside that scope and nothing outside it.

## Seeds and verification

- apps/api/prisma/seed-faac-officials.mjs upserts the nbs-faac, oagf-faac, lga-portal and inec-nass-officials data sources plus the MINISTRY, DEPARTMENT, AGENCY, COUNCIL, LEGISLATURE and MDA institution types. It is wired into seed.mjs after the Stage 4 ingestion seed.
- node apps/api/prisma/verify-faac-lga-coverage.mjs confirms 37 states, one FCT row, 774 LGAs with no duplicate source codes, every LGA joining a seeded state, and the mismatch probes.
- Unit tests: apps/api/test/unit/faac-officials.spec.ts covers FAAC CSV mapping across tiers, validation failures, duplicate and conflict handling, monthly period parsing, the 774 coverage assessment against the real geography snapshot, portal profile and official mapping with the community-reported rule, senator and institution mapping, missing source or verified date failures, office classification and public visibility. apps/api/test/unit/publisher.spec.ts covers the publisher refusing allocations and profiles that do not match the seeded geography.

Known limit: the database publish paths (allocation upsert, council attach, official with office, tenure and party) are typechecked and covered at the pipeline and guard level, but were not run against a live Postgres in this session because the Docker daemon was not running. Run migrate, seed, approval of one fixture row per connector, then verify-core-model.mjs before relying on scheduled collection.
