# RepWatch NG blueprint

Buildable contracts written before feature code, per Section 18 of the RepWatch source document (TeamShare document 9ff16280-f925-4bb0-a663-a08769bd57cf). This set is the contract the 32-task breakdown builds against. Human review is still required: the decisions register lists every open choice, and the review note at the end of this file records what has and has not been reviewed.

## Files

| File | Contents | Source sections |
| --- | --- | --- |
| 01-prd.md | Product requirements with FR and NFR IDs, locked principles P1 to P12, glossary | 1, 17, 3, 16, 20 |
| 02-ui-spec.md | Page-by-page behaviour for every Section 13 route and Section 4 surface, with data dependencies and empty, loading and error states | 4, 5, 13, 19.5 |
| 03-design-tokens.md | Colour, typography, spacing and radius tokens, shadcn inventory, shared component list, interaction rules | 7.2 to 7.7 |
| 04-erd.md | ERD diagram, relationship tables with cardinalities, indexes, locked modelling rules | 9.4, 19.7, 20 |
| schema.prisma | Complete Prisma schema draft implementing the ERD (PostgreSQL, PostGIS geometry via Unsupported) | 9.4, 18 |
| 05-nest-modules.md | Module specs: owned entities, endpoints, dependencies, ingestion worker boundary | 9.3, 9 |
| openapi.yaml | OpenAPI draft for every Section 10 endpoint (17 GETs plus POST reports and POST corrections, plus a marked CSV export extension), schemas, pagination, error envelope, rate limit and attribution policy | 10 |
| 06-rbac-matrix.md | Nine-role capability matrix, geographic scopes, hard denials, permission key seed list | 6.1, 6.2, 6.3, 6.4 |
| 07-connectors.md | Connector spec per Section 2.1 source plus the Section 2.2 matrix rows, licence gate, cadence and failure handling | 2.1, 2.2 |
| 08-normalisation-verification.md | Connector contract, provenance fields, dedupe and conflict rules, three information states, immutable snapshot rule | 2.3, 18 |
| 09-forms-moderation.md | Zod-ready form schemas for Sections 8.1 to 8.6 and 5.2, moderation queue workflow, audit fields | 8, 5.2, 6.3, 6.4 |
| 10-deployment-testing.md | Stack decisions, Docker service shape, env and secrets hygiene, per-deliverable test gates, phased ticket map | 9.1, 12, 14, 16 |
| 11-decisions-register.md | Decisions D-01 to D-12 for a human owner, with blueprint defaults and blocked tasks | 18 open questions throughout |

## Traceability index (Section 18 item to file to downstream task)

| Section 18 item | Blueprint file | Downstream task(s) |
| --- | --- | --- |
| 1. Complete PRD | 01-prd.md | all |
| 2. Page-by-page UI/UX spec | 02-ui-spec.md | design system, homepage, explorer, explorers, directory, tracker, admin |
| 3. Design tokens and shadcn config | 03-design-tokens.md | design-system-shadcn |
| 4. Database ERD and complete Prisma schema | 04-erd.md, schema.prisma | geography-schema-seed, finance-procurement-schema, people-projects-schema, sources-provenance-verification |
| 5. NestJS module specifications | 05-nest-modules.md | scaffold, ingestion-framework, public-api-v1 |
| 6. Complete API contracts and Swagger definitions | openapi.yaml | public-api-v1, global-search |
| 7. RBAC permission matrix | 06-rbac-matrix.md | auth-rbac-geo-permissions, moderation-dashboard, audit-trail-history |
| 8. Data-source connector specifications | 07-connectors.md | ingestion-framework, import-bpp-contracts, import-budget-office, import-faac-lgas, import-officials-institutions, state-expansion-ingestion |
| 9. Data normalization and verification rules | 08-normalisation-verification.md | sources-provenance-verification, ingestion-framework, all imports |
| 10. All forms, validation schemas and moderation workflows | 09-forms-moderation.md | admin-forms-workflows, citizen-reporting-evidence, corrections-intake, moderation-dashboard |
| 11. Deployment and infrastructure architecture | 10-deployment-testing.md | scaffold-platform-infra, deployment-ops-testing |
| 12. Testing strategy and phased implementation tickets | 10-deployment-testing.md sections 4 and 5 | all (gates), deployment-ops-testing |
| Cross-cutting: originals separate from normalised records | 04-erd.md rule R2, 08 section 3, schema.prisma SourceRecord | sources-provenance-verification, ingestion-framework |

## Scope note: draft schema versus scaffold schema

The scaffold task acceptance criteria require the active Prisma schema in apps/api to contain no domain models (Stage 2 owns the ERD), while this blueprint task requires a complete Prisma schema draft. Both are satisfied without contradiction: schema.prisma here is the reviewed draft contract, and apps/api keeps an extension-only schema whose migration enables PostGIS. Stage 2 promotes this draft into apps/api after human review of 04-erd.md. Do not generate migrations from the draft until that promotion.

## Review record

Build-pass self-review (Agent 1, 2026-12-15): cross-checked every Section 10 endpoint against openapi.yaml paths and 05-nest-modules.md owners (19 of 19 present, plus one marked export extension), every Section 9.4 table against 04-erd.md and schema.prisma models, every Section 6.1 role against 06-rbac-matrix.md, and every Section 2.1 source against 07-connectors.md. OpenAPI parses as valid YAML (20 paths including the export extension). Prisma draft validation result is recorded in the run report for this task.

Not yet reviewed: no human sign-off exists. Decisions D-01 to D-12 in 11-decisions-register.md await a human owner, and licence checks in D-03 have not been performed on any live source. Treat this set as a reviewed draft, not an approved baseline, until a human accepts it.
