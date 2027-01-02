# RepWatch NG: NestJS module specifications

Source: Section 9.3 (suggested NestJS modules) and Section 9 (modular architecture with a dedicated ingestion service, no microservices for everything at first). Rule: every entity and every endpoint has exactly one owning module. Cross-module reads go through exported services, never through another module's Prisma queries directly.

## 1. Runtime shape

- apps/api is one NestJS package with two entrypoints: the HTTP API server and the BullMQ worker. The worker entrypoint hosts ingestion and extraction processors. The API process never runs imports inline: long jobs are enqueued and return an ImportJob reference (Section 7.7 background rule).
- API base path /api/v1 for public endpoints (Section 10). Admin endpoints live under /api/v1/admin and require authentication plus permission checks.
- All request bodies are validated with Zod schemas (Section 9.1). Shared schemas live in packages/shared and are consumed by web and api.

## 2. Domain modules

| Module | Owns (entities) | Endpoints (owning module only) | Depends on |
| --- | --- | --- | --- |
| auth | sessions, MFA enrolment, password hashing | POST /auth/login, POST /auth/logout, POST /auth/mfa/verify, password reset flow | users, roles |
| users | User | admin CRUD /admin/users | roles, permissions |
| roles | Role, RolePermission | admin CRUD /admin/roles | permissions |
| permissions | Permission catalogue | admin CRUD /admin/permissions | (none) |
| audit-logs | AuditLog | GET /admin/audit-logs (append-only, read via admin only) | users |
| geography/countries | Country | GET /geography/countries (supporting) | (none) |
| geography/states | State | GET /states, GET /states/:id | boundaries (read) |
| geography/lgas | Lga | GET /lgas, GET /lgas/:id | states |
| geography/wards | Ward | GET /wards (supporting, place selectors) | lgas |
| geography/boundaries | Boundary | GET /boundaries/:ownerType/:ownerId (map tiles data, Stage 6) | states, lgas, wards, documents |
| government/institutions | Institution, InstitutionType | GET /institutions, GET /institutions/:id, admin CRUD | geography |
| government/ministries, agencies, councils | typed views over Institution (no separate tables) | admin filtered lists by institution type | institutions |
| officials (people) | Person, PoliticalParty, PersonAffiliation, Office, OfficeTenure, ElectionEvent, PublicLocationAssociation, OfficialActivity | GET /officials, GET /officials/:id, admin people CRUD, GET /representatives (find-your-representatives backing query) | geography, government (offices sit in institutions), data-sources (sourceRecord reads) |
| representation | Constituency, RepresentationCoverage | supporting reads for officials module; admin CRUD /admin/representation | geography, officials |
| elections | ElectionEvent history views | supporting reads under officials | officials (people) |
| budgets | Budget, BudgetLine | GET /budgets, GET /budget-lines, GET /budget-lines/:id (linkable line), admin CRUD and import trigger | government, data-sources |
| allocations | Allocation | GET /allocations, admin CRUD | geography, data-sources |
| expenditures | Expenditure, BudgetRelease | supporting reads folded into budget detail; admin CRUD | budgets |
| procurement | Tender, ContractAmendment (lifecycle) | admin procurement views | government, data-sources |
| contractors | Contractor | GET /contractors, GET /contractors/:slag, admin CRUD | contracts (read) |
| contracts | Contract, ContractPayment | GET /contracts, GET /contracts/:id, admin CRUD | procurement, contractors, government, geography, projects (link) |
| projects | Project, ProjectLocation, ProjectAttribution, OfficialCommitment | GET /projects, GET /projects/:id, admin CRUD | geography, government, officials (attribution), contracts, budgets |
| evidence | ProjectEvidence, ReportAttachment storage coordination | evidence read endpoints via projects and reports; signed URL issuing | documents, public-submissions |
| reports | analyst report publishing metadata (Section 8.1 publish report) | GET /reports (published insights list), admin publish flow | users |
| documents | S3 document metadata, signed URLs for private evidence (Section 12) | GET /documents/:id (public docs), signed URL issuing for admins | infrastructure/storage |
| data-sources | DataSource, SourceRecord | GET /sources, admin source and connector config CRUD | infrastructure/storage |
| data-imports | ImportJob, connector runs | admin import trigger and job status; enqueues BullMQ jobs | data-sources, infrastructure/queues |
| data-quality | duplicate candidates, validation failures, source health | admin data-quality queues | data-imports, moderation |
| moderation | ModerationAction, Verification writes, queue reads | admin moderation queue and actions (Section 6.3) | projects, contracts, officials, budgets, public-submissions |
| public-submissions | PublicReport, Correction | POST /reports, POST /corrections, GET /submissions/:reference | evidence, documents, moderation (enqueue) |
| analytics | read models for Section 11 reports and Transparency Index | GET /statistics, GET /analytics/* | budgets, allocations, contracts, projects, data-sources |
| search | Meilisearch index sync and query | GET /search (grouped), admin reindex trigger | infrastructure/search, all public read modules (index events) |
| public-api | versioning policy, rate limiting, export (CSV/JSON), API changelog surface | export endpoints under /api/v1/exports/* delegating to owning read modules | analytics, infrastructure (rate limit store) |

## 3. Infrastructure (Section 9.3)

| Piece | Responsibility |
| --- | --- |
| database | PrismaService with connect and disconnect lifecycle; the only Prisma entry point |
| storage | S3-compatible client: source snapshots bucket, evidence bucket, signed URLs, file scanning hook |
| queues | BullMQ queue and worker registration; queue names from packages/shared (imports, pdf-extraction, data-validation, scheduled-collection, health) |
| search | Meilisearch client and index definitions; database remains source of truth, index is rebuildable |
| integrations | outbound connector clients (per source, Section 07-connectors.md); credentials from env or connector config, never in code |

## 4. Common (Section 9.3)

decorators (current user, required permission, geographic scope), guards (auth guard, permission guard, geographic scope guard), interceptors (audit interceptor for admin mutations, response envelope shaping for the public API), filters (consistent error envelope, Section 10), pipes (Zod validation pipe), utilities (slug generation, money formatting helpers shared with web via packages/shared where pure).

## 5. Ingestion worker boundary

- Worker processes (BullMQ): scheduled collection triggers, connector fetch, snapshot storage, PDF extraction, normalisation, validation, duplicate detection, search indexing sync. Processors live in the worker entrypoint of apps/api and call the same domain services as the API where reads are needed; writes during import go through data-imports services that create SourceRecord rows first, then normalised rows, then queue items only on validation failure or conflict (per 08-normalisation-verification.md).
- The API never imports connector code paths that fetch external sources; it only enqueues and reads job status.
- Search indexing is a worker concern fed by domain events or by a rebuild job; the API search module only queries Meilisearch and falls back to a database query shape documented in Stage 11.

## 6. Ownership cross-check

Every Section 10 endpoint maps to exactly one row above: states and lgas to geography, officials to officials (people), budgets and budget-lines to budgets, allocations to allocations, contracts to contracts, contractors to contractors, projects to projects, institutions to government/institutions, sources to data-sources, statistics to analytics, reports and corrections to public-submissions. The OpenAPI file (openapi.yaml) carries x-owner-module on each operation so the mapping is machine-checkable.
