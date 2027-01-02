# Ingestion engine and federal imports (Stage 4)

## What runs

1. An operator (or a scheduled collection job later) creates an import through POST /admin/imports with the imports:run permission. The API writes an ImportJob row with status QUEUED, records an audit row, and enqueues the ingestion.run job on the imports BullMQ queue. The API never parses files inline.
2. Worker stage one (processImportJob) fetches the source through the connector, stores the raw bytes in the repwatch-source-documents bucket under imports/<sha256>/<document name>, writes the immutable SourceSnapshot and one SourceRecord per row, and stages RECEIVED import rows. Snapshot first, parse second.
3. Worker stage two (processValidationJob on the data-validation queue) normalises each row, validates it, detects duplicates (inside the batch, then against published records by natural key), and writes the final row status plus counts and coverage on the job.
4. Rows that need a human decision land in the moderator review queue: valid normalised records, validation failures with their errors, in-batch duplicates, and conflicts with published records. Identical re-imports are marked SKIPPED_DUPLICATE and create nothing.
5. Approving a queue item (moderation:approve, no self-approval, federal scope rule enforced in the review service) publishes inside one transaction with the audit row: contracts upsert Tender and Contract rows by OCID with the procuring institution and contractor resolved by slug, budget lines upsert Budget and BudgetLine by institution, year and budget code, with separate BudgetRelease and Expenditure rows. Rejecting keeps the row visible as REJECTED.

## Connectors

One contract for every source type (packages/shared/src/ingestion.ts), implemented in apps/api/src/modules/ingestion/:

- generic-csv reads CSV downloads with a strict RFC 4180 style parser.
- generic-excel reads the first worksheet of an .xlsx workbook.
- generic-pdf extracts text lines with pdfjs-dist and maps pipe, comma or fixed width table lines by header row.
- generic-api reads JSON arrays and JSON objects wrapping records, releases, data, items or rows.
- generic-website parses HTML tables, falling back to text lines. Web collection stays the last resort behind APIs and downloads.
- bpp-nocopo maps OCDS releases (tender, awards, contracts, parties) and flat CSV or Excel exports onto CONTRACT records, keeping the OCID as the natural key. Contractors come from award suppliers, award value and date from the first award.
- budget-office maps PDF, Excel and CSV rows onto BUDGET_LINE records with MDA, fiscal year, budget code, proposed, approved and revised amounts, and releases plus expenditure with quarter periods and capital or recurrent kind where published.

Licence gate: live scheduled fetching stays off until the licence and redistribution check is recorded per source in DataSource.coverageNotes (blueprint 07-connectors.md). The seeded sources (bpp-nocopo, budget-office) accept operator supplied downloads and URLs through the same pipeline today.

## Coverage honesty

Every finished job stores counts (fetched, valid, failed, duplicates, conflicts, skippedDuplicates) and a coverage block: period start and end from award dates or fiscal years, counts by year, counts by institution. isComplete is true only when the publisher gave an expectedCount, the fetch met it, and nothing failed or duplicated. Without an expected count the basis is FETCHED_ONLY and the job never reads as complete. GET /admin/imports/coverage aggregates the same blocks.

## Endpoints

- POST /admin/imports (imports:run), GET /admin/imports and GET /admin/imports/:id (imports:manage or sources:view_health), GET /admin/imports/:id/rows (failed and duplicate rows stay listable here), GET /admin/imports/coverage, GET /admin/imports/connectors.
- GET /admin/review-queue and GET /admin/review-queue/:id (moderation:review), POST /admin/review-queue/:id/approve and /reject (moderation:approve).
- Public: GET /contracts and GET /contracts/:id (by id or OCID), GET /budget-lines/:id. Each returns labelled money stages and the source document attribution. The explorer modules own the full public catalogue later; these detail reads make a reviewed federal contract and budget line viewable immediately after approval.

Request bodies use the shared Zod schemas: contentBase64 for documents, records for already parsed API payloads, sourceUrl for fetches.

## Verification

- Unit tests: apps/api/test/unit/ingestion.spec.ts covers CSV, PDF (a generated fixture PDF), Excel (a generated workbook), API and website connectors end to end through the pipeline, OCDS mapping, duplicate and conflict handling, failed row visibility, and budget reconciliation.
- Database verification: after migrate, seed and build, node apps/api/prisma/verify-ingestion.mjs runs the real services against Postgres: OCDS batch with a duplicate and a failed row, approval publishing one contract, a re-run creating no duplicate, and a Budget Office batch publishing lines whose approved total reconciles to the fixture appropriation.
