# RepWatch NG

Nigeria's public accountability and government spending platform (scaffold stage). This repository currently contains the Stage 1 foundation: the implementation blueprint under `docs/blueprint/` and a runnable monorepo scaffold (Next.js web, NestJS API and worker, PostgreSQL with PostGIS via Prisma, Redis with BullMQ, Meilisearch and MinIO S3 storage) started by one Docker Compose command. No domain features, tables or data are built yet: later stages own those (see `docs/blueprint/10-deployment-testing.md`).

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
- `apps/api` NestJS API (`GET /health`) and BullMQ worker entrypoints, Prisma schema (PostGIS extension only at this stage). Local dev also runs the other Compose services (`docker compose up db redis meilisearch s3`).
- `packages/shared` Zod health and env schemas plus BullMQ queue-name constants, consumed by both apps.
- `docs/blueprint` PRD, ERD with Prisma draft, NestJS module specs, OpenAPI draft, RBAC matrix, connector specs, decisions register. Read `docs/blueprint/README.md` first.

## Environment and secrets

`.env.example` documents every variable with local placeholder values. Real `.env` is gitignored. The API validates its environment at boot and fails fast with a readable error. The web app receives only `NEXT_PUBLIC_*` variables. This is a local development shape only: production hosting, TLS, backups and scheduled collection belong to the final deployment stage.
