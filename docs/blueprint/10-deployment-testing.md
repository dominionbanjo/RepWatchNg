# RepWatch NG: deployment shape and testing strategy

Source: Section 9.1 (stack), Section 9.2 (architecture), Section 12 (security), Section 14 (roadmap phases), Section 16 (priorities). The runnable shape is delivered by the scaffold task; this document is the contract it implements and the gates later tasks must pass.

## 1. Stack decisions taken at blueprint level

| Area | Decision | Basis |
| --- | --- | --- |
| Frontend | Next.js App Router with TypeScript, server rendering for public pages | Sections 9.1, 13 |
| UI | Tailwind CSS plus shadcn/ui primitives, tokens per 03-design-tokens.md | Sections 7.5, 9.1 |
| Backend | NestJS with TypeScript, modular monolith plus dedicated ingestion worker entrypoint | Sections 9, 9.3 |
| Database | PostgreSQL with PostGIS, Prisma ORM | Section 9.1 |
| Queue and cache | Redis with BullMQ (imports, pdf-extraction, data-validation, scheduled-collection, health) | Section 9.1 |
| Search | Meilisearch for the first build | Section 11 settles on Meilisearch initially, over the Section 9.1 either/or. Recorded as decision D-01 for human confirmation. |
| Storage | S3-compatible object storage (buckets repwatch-source-documents and repwatch-evidence). Local development image: RustFS 1.0.7, because the MinIO community images were removed from Docker Hub and quay.io stopped anonymous pulls in 2026; RustFS is the S3 drop-in the scaffold verified. Production storage choice stays with D-02 (Stage 13). | Sections 9.1, 2.3 |
| Maps and charts | MapLibre GL and Recharts | Section 9.1 |
| Validation | Zod shared schemas in packages/shared | Sections 8.6, 9.1 |
| Tests | Jest with Supertest for the API, Vitest or Jest acceptable for web unit tests per scaffold | Section 9.1 (Jest / Vitest plus Supertest) |
| Deployment | Docker Compose locally; separated web, API, workers, database and search in production on Docker with VPS or managed infrastructure. Hosting choice is decision D-02, not settled by this blueprint. | Section 9.1 |

## 2. Service shape (development and production-parity)

One Docker Compose file at the repo root starts every service with one command: web (3000), api (3001), worker (no port, BullMQ health.ping processor plus queue constants), migrate (one-shot prisma migrate deploy), db (PostgreSQL plus PostGIS, 5432), redis (6379), meilisearch (7700, getmeili/meilisearch image), s3 (9000 API, 9001 console, RustFS image) and s3-init (one-shot bucket creator). Health contracts: API GET /health returns the shared Zod HealthResponse with db, redis, meilisearch and s3 checks; web GET /api/health returns status ok. Web receives only NEXT_PUBLIC_ variables; the API fails fast on invalid env via Zod.

Production shape keeps the same separation (Section 9.1 deployment row): web, API and worker images built separately (worker reuses the API image with its entrypoint), database and search as managed or separately homed services per D-02, TLS terminated in front, backups for PostgreSQL and both buckets, signed URLs for private evidence (Section 12).

## 3. Environment and secrets

Root .env.example documents every variable with local placeholder values; real .env is gitignored. Secret classes: DATABASE_URL, REDIS_URL, MEILISEARCH_MASTER_KEY, S3 keys, session secrets (Stage 3), connector credentials (per source, write-only in connector config). No secret reaches browser code: the web app receives NEXT_PUBLIC_API_URL and similar public values only.

## 4. Testing strategy and per-deliverable gates

| Deliverable | Gate before it counts as done |
| --- | --- |
| Prisma schema (Stage 2) | prisma validate and format pass; migration applies on an empty PostGIS database; extension present in pg_extension |
| OpenAPI contract (this blueprint, then Stage 11) | YAML parses; every Section 10 operation present exactly once with an owning module; lint clean or waivers recorded |
| API modules | Jest unit tests for services; Supertest e2e per endpoint family asserting the error envelope, pagination meta and RBAC denials |
| RBAC (Stage 3) | matrix-driven tests: one test per role capability cell group, geographic scope denials, no-self-approval rule |
| Connectors (Stage 4 and 5) | recorded fixture per source format (OCDS JSON, budget Excel and PDF excerpts, FAAC tables) with snapshot, normalize and validate assertions; failure fixtures for malformed files |
| Normalisation rules | golden-record tests for money-stage mapping, geography matching and conflict queueing |
| Web (Stages 6 to 10) | typecheck, production build, and per-page state coverage loading, empty, error, populated plus URL filter sync (Section 7.7) |
| Scaffold (this run) | API Jest unit and Supertest health e2e without Docker (infra stubbed), web and API typecheck and production build, Docker cold start with all healthchecks green |
| Security (Stage 13) | rate limit, upload scanning, signed URL expiry, audit append-only checks |

## 5. Phased ticket map (32-task breakdown onto Section 14 phases)

Phase 1 foundation: blueprint (this document set), scaffold, geography schema and seed, finance and procurement schema, people and projects schema, sources provenance and verification, auth RBAC geographic permissions, design system. Ingestion then runs before data-dependent screens: connector framework, BPP import, Budget Office import, FAAC and LGA import, officials import. First public pages: maps, homepage dashboard, Nigeria explorer with state and LGA pages, budget explorer, contract explorer. People, projects and participation: officials directory, representation expansion, project tracker, citizen reporting, corrections, admin forms, moderation dashboard, audit trail. Open data and intelligence: public API, global search, analytics and Transparency Index, state expansion ingestion, security hardening, production separation and scheduled collection with final testing. The blueprint traceability index (README.md in this folder) maps each Section 18 item to its file and downstream task.

## 6. Explicitly deferred production concerns

CI pipeline wiring, TLS provisioning, VPS or managed hosting selection (D-02), backup scheduling and restore drills, and scheduled collection go-live belong to the Stage 13 deployment task. The scaffold must not pretend they exist: README states local development only.
