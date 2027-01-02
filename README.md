# RepWatch NG

Nigeria's public accountability and government spending platform. This repository contains the Stage 1 foundation (the implementation blueprint under `docs/blueprint/` and a runnable monorepo scaffold: Next.js web, NestJS API and worker, PostgreSQL with PostGIS via Prisma, Redis with BullMQ, Meilisearch and S3 storage) plus the Stage 2 core data model: geography (country, 36 states plus FCT, 774 LGAs, 8,799 wards, boundary geometry columns), institutions, officials, offices and effective-dated tenures, projects with locations, evidence, attributions and commitments, finance and procurement tables with separate money stages (proposed, approved, revised, released, spent, awarded, paid), and provenance tables (data sources, immutable source snapshots and records, import jobs, transformation history) with the three verification states on every public record. Stage 3 added accounts, the nine-role permission matrix, audit logging and the web design system. Stage 4 adds the ingestion engine and the two federal imports (BPP NOCOPO OCDS contracts and Budget Office budgets), detailed below. Explorer pages and the full public API arrive in later stages.

## Prerequisites

- Docker with the Compose v2 plugin (Docker Desktop on Windows and macOS is fine). Docker is the only requirement for the cold start.
- For local (non-Docker) development and tests: Node.js 20 or newer and pnpm (Corepack will pin pnpm 11.22.0 from `packageManager`).

## Cold start (one command)

```bash
cp .env.example .env
docker compose up --build
```

Wait for `docker compose ps` to show the long-running services healthy, then use the health URLs below. The one-shot `migrate` service enables the PostGIS extension before the API and worker start, and the one-shot `s3-init` service creates the `repwatch-source-documents` and `repwatch-evidence` buckets on a fresh volume. No manual step is needed.

If a host port is already taken on your machine (5432, 6379 and 7700 are commonly used), change the matching `DB_PORT`, `REDIS_PORT`, `MEILI_PORT`, `API_PORT` or `WEB_PORT` value in `.env` and re-run `docker compose up --build`.

## Production launch (Stage 13)

Production runs web, API, worker, db (PostgreSQL with PostGIS), redis, meilisearch and S3 storage as separate services on an internal network, with healthchecks, restart policies, resource limits and env-only secrets (required secrets refusing startup when unset):

```bash
cp .env.example .env   # set every required secret and the public origins
docker compose -f docker-compose.prod.yml up -d --build
```

Deploy, rollback, backup and restore (with `scripts/backup-db.sh`), secret rotation, retention and scheduled collection are documented in [docs/security-and-production-launch.md](docs/security-and-production-launch.md). The NDPA and dataset-licence review checklist is in [docs/legal-ndpa-review.md](docs/legal-ndpa-review.md); its sign-off lines are for the accountable human reviewers before public launch.

## Ports and health URLs

| Service | Port (default) | Health check |
| --- | --- | --- |
| web (Next.js) | 3000 | <http://localhost:3000/api/health> returns `{"status":"ok"}`; `/` renders the scaffold page |
| api (NestJS) | 3001 | <http://localhost:3001/health> returns the shared health body with db, redis, meilisearch and s3 checks |
| worker (BullMQ) | no port | `docker compose logs worker` shows a `health.ping` job enqueued and completed on boot |
| db (PostgreSQL + PostGIS) | 5432 | `docker compose exec db pg_isready` |
| redis | 6379 | `docker compose exec redis redis-cli ping` returns `PONG` |
| meilisearch | 7700 | <http://localhost:7700/health> returns 200 (master key from `.env`) |
| s3 (RustFS, S3 compatible) | 9000 API, 9001 console | <http://localhost:9000/minio/health/live> |

Storage note: the MinIO container images were removed from public registries in 2026, so the local S3 service runs RustFS 1.0.7, an S3-compatible drop-in. The application contract (S3 endpoint, bucket names, health endpoint) is unchanged; production storage selection is a Stage 13 decision.

Verify PostGIS after the cold start:

```bash
docker compose exec db psql -U repwatch -d repwatch -c "SELECT PostGIS_Version();"
docker compose exec db psql -U repwatch -d repwatch -c "SELECT extname FROM pg_extension WHERE extname = 'postgis';"
```

## Local development without Docker for the app processes

```bash
corepack enable
pnpm install
cp .env.example .env   # then point DATABASE_URL etc. at the Compose services if you run them via docker compose up db redis meilisearch minio
pnpm --filter @repwatch/shared build
pnpm --filter @repwatch/api exec prisma generate
pnpm build             # shared, api and web production builds
pnpm typecheck
pnpm test              # API Jest unit tests (infra stubbed)
pnpm test:e2e          # API Jest plus Supertest health e2e (infra stubbed, no Docker needed)
```

## Stop and reset

```bash
docker compose down        # stop, keep data volumes
docker compose down -v     # stop and DELETE all data volumes (database, Redis, Meilisearch, S3) - fresh start next time
```

Warning: `down -v` deletes local data. There is nothing irreplaceable in the scaffold volumes, but later stages will hold real development data.

## Repository layout

- `apps/web` Next.js App Router web app (scaffold page with MapLibre and Recharts placeholders, `/api/health`).
- `apps/api` NestJS API (`GET /health`) and BullMQ worker entrypoints, the Stage 2 Prisma schema and migrations, the offline geography seed (`prisma/seed.mjs`, snapshot and provenance in `prisma/data/`), a database verification script (`prisma/verify-core-model.mjs`), and the provenance, money-stage and tenure services under `src/modules/`. Local dev also runs the other Compose services (`docker compose up db redis meilisearch s3`).

## Core data model and geography seed

```bash
pnpm --filter @repwatch/api exec prisma migrate deploy   # apply migrations (PostGIS, constraints, triggers)
pnpm --filter @repwatch/api db:seed                      # seed Nigeria geography offline from the vendored snapshot
node apps/api/prisma/verify-core-model.mjs               # optional: database constraint checks (needs DATABASE_URL, seed first)
```

The seed is idempotent: re-running it changes no counts and creates no duplicates. Applying migrations on a fresh database creates every table, the PostGIS geometry columns (nullable until boundary files load), the money and verification CHECK constraints, the tenure non-overlap exclusion, geography hierarchy triggers, and immutability triggers on the original source tables.
- `packages/shared` Zod health and env schemas plus BullMQ queue-name constants, consumed by both apps.
- `docs/blueprint` PRD, ERD with Prisma draft, NestJS module specs, OpenAPI draft, RBAC matrix, connector specs, decisions register. Read `docs/blueprint/README.md` first.

## Identity, permissions and design system

Accounts exist only for staff and verified contributors. Public reading needs no account: the unauthenticated principal is the Public Visitor. The nine roles, permission catalogue and grants are seeded from `packages/shared/src/identity-matrix.json` (the contract in `docs/blueprint/06-rbac-matrix.md`, 100 grants across 9 roles and 30 permissions). Server-side enforcement is three layered in the Nest identity guards: session auth, role permissions, then geographic scope and no-self-approval for scoped routes. Privileged accounts (Super, Platform and Data Administrators) must enrol in TOTP MFA and verify it on the session before admin endpoints answer. Sensitive actions write append-only `audit_logs` rows with previous and new values; the database rejects UPDATE, DELETE and TRUNCATE on that table.

```bash
pnpm --filter @repwatch/api exec prisma migrate deploy   # includes the identity migration
pnpm --filter @repwatch/api db:seed                      # geography plus identity catalogue
node apps/api/prisma/verify-identity-model.mjs           # dev DB only: catalogue, scope CHECKs, audit triggers
# Bootstrap the first super administrator (set AUTH_MFA_ENCRYPTION_KEY first, see .env.example):
ADMIN_EMAIL=you@example.ng ADMIN_PASSWORD='...' node apps/api/dist/scripts/create-admin.js
```

Endpoints: `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/mfa/enroll`, `POST /auth/mfa/verify`, `GET/POST /admin/users`, `POST /admin/users/:userId/roles`, `POST /admin/users/:userId/scopes`, `GET /admin/roles`, `GET /admin/permissions`, `GET /admin/audit-logs`. A Regional Moderator scoped to Abia can review Aba North submissions and cannot approve federal data or touch another state; the scope rules live in `packages/shared` (`canActOnScopedResource`) so the web can reason about the same matrix.

The design system lives in `apps/web/src/components/ui` (shadcn/ui inventory on Radix, vendor code only there), `components/shared` (page-header, stat-card, status-badge, data-source-badge, verification-indicator, data-table with loading/empty/error/populated states, filter-bar, location-selector, empty and error states, audit-timeline, search-command), `components/charts` (every chart wrapped in a ChartCard that forces a period and source footer) and `components/geography` (MapLibre baseline, state and LGA selectors). Tokens are locked in `docs/blueprint/03-design-tokens.md` and applied in `globals.css`: primary #174C3A on background #F7F9F7, Inter for interface text, Geist Mono with tabular numerals for money, 1440px content width, 256px sidebar and a 72px header. Money formats through `packages/shared` `formatNaira`; null means not published, never zero. Dark mode stays deferred per decision D-11. Visit `/style-preview` to see every token and component in use.

## Ingestion engine and federal imports

Imports run as BullMQ background jobs through one connector contract (fetch, normalize, validate) for API, CSV, Excel, PDF and website sources, plus the two federal connectors: BPP NOCOPO procurement records in OCDS form (OCID kept as the source identifier) and Budget Office appropriations, releases and expenditure. Stage one snapshots raw bytes to the source documents bucket and writes immutable source records; stage two normalises, validates, detects duplicates (in-batch repeats flagged, identical re-imports skipped, changed figures queued as conflicts) and stages every row that needs a human decision in the moderator review queue. Failed rows stay visible with their errors on the import rows endpoint. Nothing publishes until a moderator approves a queue item, and approval writes the audit row in the same transaction. Job counts and coverage (fetched, valid, failed, duplicates, period, years, institutions) are stored on every job; a partial import never reports itself complete. See `docs/ingestion.md` for endpoints and the pipeline order.

```bash
pnpm --filter @repwatch/api exec prisma migrate deploy   # includes the ingestion staging migration
pnpm --filter @repwatch/api db:seed                      # geography, identity catalogue, federal sources
pnpm --filter @repwatch/api build
node apps/api/prisma/verify-ingestion.mjs                # dev DB only: end to end import, review and publish checks
```

## Admin, moderation and audit trail

Stage 10 adds the staff surfaces on top of the Stage 9 queue and decision endpoints: admin data entry forms for users, roles and geographic scopes, institutions, officials with multiple historical tenures, manual contracts and projects, data source and connector configuration (type, URL, tier, category, collection frequency and a write-only credential reference: the environment variable name, never the secret), budget and contract imports with a dry-run flag, verification requests, published analytical reports and categories. Forms use React Hook Form with the shared Zod schemas (the same schemas validate on the server), reusable fields, autosave drafts, and accessible errors that keep entered values. The moderator dashboard at `/admin` shows scoped summary counts (pending submissions, reports awaiting verification, contracts awaiting review, failed imports, sources needing attention, unresolved duplicates, recently approved updates and moderator activity) and the seven queue tabs (project reports, contract, budget and official corrections, evidence uploads, import reviews and flagged content). Each review item shows the submission beside the published record, the proposed change, sources, evidence, submitter details, moderation history and any conflict of interest warning; researchers hold no approval permission and nobody approves their own submission. Every sensitive action writes an append-only audit row (actor, action, resource, previous and new values, reason, IP address, timestamp) in the same transaction, `GET /admin/records/:resourceType/:resourceId/timeline` merges audit, verification, moderation and transformation history for any record, and the public pages for contracts, projects, budget lines and officials gain a change history card fed by `GET /public/records/:recordType/:id/timeline`. The database triggers reject UPDATE, DELETE and TRUNCATE on `audit_logs`, `moderation_actions`, `verifications` and `transformation_history`, and there is no edit or delete path for audit rows in the API. See `docs/admin-moderation-audit.md`.

```bash
pnpm --filter @repwatch/shared build
pnpm --filter @repwatch/api exec prisma migrate deploy   # includes the Stage 10 admin migration
pnpm test        # API Jest unit tests (infra stubbed), including the Stage 10 admin suite
```

## Public API and global search

Stage 11 publishes the versioned public API under `/api/v1` (Section 10): states, LGAs, officials, budgets, budget lines, allocations, contracts, contractors, projects, institutions, sources and statistics, plus grouped global search, CSV and JSON exports with a bulk download manifest, licence information, a changelog and the live OpenAPI document at `/api/v1/openapi.json`. Every list response uses one envelope (`data` plus `meta` with page, limit, total, licence and version), money stays as labelled stage objects with null for unpublished figures, and every record carries its verification status and source attribution. Public GET access needs no API key and is rate limited per caller (reads and search 120 per minute, exports 30, submissions 20, with a 429 and Retry-After when a limit is hit). `POST /api/v1/reports` and `POST /api/v1/corrections` reuse the Stage 9 moderated submissions flow, so nothing publishes before approval. The `/developers` page documents the API for site visitors.

Global search (Section 11) groups results into locations, officials, institutions, budgets, contracts, contractors, projects and documents. Meilisearch (`repwatch_public_v1` index) answers first when it is populated, with a database query path behind it that produces the same groups and ranking, so search works without the index. Ranking is recomputed for both engines: an exact budget code lands on its budget line, and an exact LGA name such as Aba North outranks weaker text matches. The header search box and Ctrl K open the command palette, `/search` shows the full grouped page, and every hit links to its own detail page type. The index rebuilds from the database on demand (`POST /api/v1/search/reindex`, settings permission) and resyncs automatically after import approvals and moderation approvals. See `docs/public-api-search.md`.

```bash
pnpm --filter @repwatch/shared build
pnpm --filter @repwatch/api typecheck
pnpm test        # API Jest unit tests, including the Stage 11 public API and search suite
```

## Environment and secrets

`.env.example` documents every variable with local placeholder values. Real `.env` is gitignored. The API validates its environment at boot and fails fast with a readable error. The web app receives only `NEXT_PUBLIC_*` variables. This is a local development shape only: production hosting, TLS, backups and scheduled collection belong to the final deployment stage.
