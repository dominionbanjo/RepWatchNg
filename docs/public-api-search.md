# Public API and global search (Stage 11)

Stage 11 publishes the versioned public API from blueprint Section 10 and the grouped global search from Sections 11 and 7.6. The API lives in `apps/api/src/modules/public-api`, the shared contracts live in `packages/shared/src/public-api.ts`, and the web surfaces are the header command palette, `/search`, `/developers`, `/sources` and `/institutions/[slug]`.

## Endpoints

All routes sit under `/api/v1`. Public GET access needs no API key. Every list endpoint paginates with `page` and `limit` (maximum 100) and returns the shared envelope: a `data` array plus `meta` with `page`, `limit`, `offset`, `total`, `totalPages`, the licence name, the API version and a generation time. Detail reads return `data` plus the same licence meta. Invalid pagination parameters are a 400 with a readable message, and the error envelope is `{ error: { code, message } }` everywhere.

Reads: `GET /states`, `GET /states/:id`, `GET /lgas` (with a `state` slug filter), `GET /lgas/:id`, `GET /officials` (with `q`, `tier`, `state`, `lga` and `status` filters), `GET /officials/:id`, `GET /budgets`, `GET /budget-lines` (with `year`, `category`, `institutionId`, `code`, `projectCode` and `q`), `GET /budget-lines/:id`, `GET /allocations` (with `state`, `lga`, `from`, `to` and `tier`), `GET /contracts` (with `state`, `lga`, `year`, `minAmount`, `maxAmount`, `contractorId`, `status` and `q`), `GET /contracts/:id`, `GET /contractors`, `GET /projects`, `GET /projects/:id`, `GET /institutions`, `GET /institutions/:id`, `GET /sources` and `GET /statistics`. Ids accept the permanent id or the slug or code the existing explorer routes already accept.

The Section 10 example holds: a contract row carries `contractAmount` as a value and currency object, `contractor` with id, name and slug, `location` with state and LGA names and slugs, `verificationStatus`, and `source` attribution with name, URL, publisher, document name and reporting period. Only published verification statuses (officially published and independently verified) are listed. Money keeps its stage label and a null value means not published yet, never zero.

Submissions: `POST /api/v1/reports` and `POST /api/v1/corrections` accept the same JSON bodies as the Stage 9 website forms and delegate to the same service, so validation, rate limiting, spam and duplicate checks and moderation all apply unchanged. Both return 201 with the RW-REP or RW-COR reference and publish nothing before approval. Evidence uploads stay on the existing multipart endpoints.

## Rate limits

Public GET access is key-less and rate limited per caller IP: 120 requests per minute for reads and search, 30 for exports and 20 for submissions. Limits can be raised with the `PUBLIC_API_RATE_LIMIT_PER_MINUTE`, `PUBLIC_API_EXPORT_RATE_LIMIT_PER_MINUTE`, `PUBLIC_API_SEARCH_RATE_LIMIT_PER_MINUTE` and `PUBLIC_API_POST_RATE_LIMIT_PER_MINUTE` environment variables. Every response carries `X-RateLimit-Limit` and `X-RateLimit-Remaining`; a blocked caller gets a 429 with the `RATE_LIMITED` error code and a `Retry-After` header. The limiter is a fixed window counter in the API process, which suits the single API service in Compose. API keys are not an entry gate and may only raise limits later.

## Exports, licence and changelog

`GET /api/v1/exports` is the bulk download manifest: every dataset (contracts, allocations, budget-lines, projects, officials, institutions, states, lgas, contractors, sources and budgets) with its published record count and its download URLs. `GET /api/v1/exports/{dataset}.csv` returns CSV with attribution header rows naming RepWatch NG, the licence and the generation time, so a downloaded file still credits its source. `GET /api/v1/exports/{dataset}.json` returns the same rows as JSON with the licence, a count and a generation time. Downloads cap at 10,000 published rows.

`GET /api/v1/licence` returns the licence name (CC BY 4.0 for RepWatch compilations), its URL and the attribution text, noting that underlying government documents keep the licence recorded on their source record. `GET /api/v1/changelog` returns the version history, starting with 1.0.0 on 2027-01-01. `GET /api/v1/openapi.json` serves the live OpenAPI document, built from the same constants as the controllers, and `docs/blueprint/openapi.yaml` is the published 1.0.0 contract in the repository. The `/developers` web page explains all of this for site visitors and links the examples.

## Grouped global search

`GET /api/v1/search?q=...` returns hits grouped in a fixed order: Locations, Officials, Institutions, Budgets, Contracts, Contractors, Projects and Documents. Each hit carries its kind, title, subtitle, score, match quality, verification status, source name and a `href` built by one shared mapping function, so every group links to the right detail page type: state and LGA profiles, official profiles, institution profiles, budget line pages, contract pages, contractor pages, project pages, published reports and the sources page.

Ranking is shared between the two engines and recomputed at query time. An exact code match (a budget code, a project code or a contract OCID) scores highest, so a budget code search lands on its budget line. An exact name match such as the LGA Aba North outranks weaker text matches that merely contain the words, and locations carry a group weight above documents.

Two engines answer the same query. Meilisearch holds the `repwatch_public_v1` index, built from published database records by `SearchIndexService` (states, LGAs, institutions, officials with their latest office, budgets, budget lines, contracts, contractors, projects, published reports and data sources). When Meilisearch is configured and returns hits, they are rescored with the shared ranking before grouping. When it is unreachable or empty, a database query path runs the same contains and exact code queries per group and produces the same response shape, with `engine` naming which one answered. The database stays the source of truth and the index is always rebuildable.

Freshness: `POST /api/v1/search/reindex` (settings permission) rebuilds the whole index from the database. Import approvals in the review queue and moderation approvals of corrections queue a resync after committing, fire and forget, so a Meilisearch outage never blocks publishing and the database path stays correct meanwhile.

On the web, the header search box and Ctrl K open the command palette (`search-command`, grown from the Stage 3 placeholder into a live client of the search endpoint with debounced queries), and `/search?q=` renders the full grouped page with an explicit unavailable state when the API does not answer.

## Verification

Unit tests in `apps/api/test/unit/public-api-search.spec.ts` cover pagination parsing and rejection, the envelope, the Section 10 contract shape, CSV attribution and escaping, the rate limiter window, the Aba North and budget code ranking acceptance cases, group ordering, the href mapping for every kind, and the live OpenAPI path and owner coverage. The gates are `pnpm --filter @repwatch/shared build`, `pnpm --filter @repwatch/api typecheck`, `pnpm --filter @repwatch/web typecheck` and `pnpm test`.
