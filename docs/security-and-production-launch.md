# Security hardening and production launch (Stage 13)

This note records what the final stage changed, how production runs,
and what a human still owns. It covers both member tasks: security,
privacy and legal safeguards, and separate production services with
scheduled collection and finished testing.

## Branch restoration note

This run started on a branch based on the empty baseline commit (the
update from origin/master had failed when the tree was created). The
Stage 11 tree (public API and global search) was restored from its
branch tip, then Stage 12 (analytics, transparency index, state
expansion) was ported onto it, resolving the four overlapping files
(schema, app module, shared index, public header) by keeping both
sides. The integrated tree typechecks and passes the unit baseline
before any Stage 13 change. Expect the pull request to contain the
restored trees plus Stage 13; that is an artefact of the branch base,
not new scope.

## Security controls implemented

Identity and sessions (existing, verified and extended):

- Role and geographic access control on every non-public route
  (AuthGuard, PermissionsGuard, scoped resources, no self-approval).
- MFA (TOTP, AES-256-GCM encrypted secrets) required for privileged
  roles before admin endpoints answer.
- Passwords hashed with scrypt; session tokens stored SHA-256 hashed.
- New in Stage 13: session management endpoints (list own sessions,
  revoke one, revoke all others; users:manage may revoke for others),
  written to the audit log. Password reset: forgot-password always
  answers generically (no account enumeration), stores only a hashed
  single-use one-hour token, and completing a reset revokes every
  live session for the account. Email delivery is an operator mailer
  hook (`AuthService.issuePasswordResetToken` returns the plaintext
  once to the delivery layer); the HTTP API never returns it.

Abuse controls:

- Auth rate limiting (login, MFA verify, forgot-password) keyed by IP
  and account hash, env tunable, 429 with Retry-After. In-process per
  replica; move buckets to Redis for multi-replica deploys.
- Public API rate limiting already existed (reads, search, exports,
  submissions buckets). Failed logins and MFA/session/reset events
  land in the append-only audit log; the security-events view
  (`GET /admin/audit-logs/security-events`, audit:view) surfaces them.
- Security headers from the API entrypoint: nosniff, DENY framing,
  referrer and permissions policies, JSON-only content policy, HSTS
  in production, X-Powered-By removed. Client IP honours
  TRUST_PROXY_HOPS (default 0) so X-Forwarded-For cannot be spoofed
  into audit rows or limiter buckets without a trusted proxy.
- CSRF: authentication is bearer-token based, never cookies, so there
  is no ambient credential to ride. `CsrfOriginGuard` additionally
  refuses cookie-only mutating requests from origins outside
  CORS_ALLOWED_ORIGINS if cookie auth is ever introduced.
- Input validation stays Zod-first via the shared schemas and the
  body pipe; unknown keys are rejected on strict schemas.

Evidence files:

- Uploads keep the existing type allowlist, size caps and magic-byte
  sniff. The scanner now also flags active-content polyglots (PDF
  script/launch actions, embedded markup or PHP in media) to FLAGGED,
  and flagged files never publish as clean evidence. The scanner seam
  is where an external malware engine (for example ClamAV) plugs in
  at deployment; the verdict shape does not change.
- Private evidence is only reachable through signed URLs. Files land
  in the private evidence bucket with digest keys (never submitter
  identity). Staff mint short-lived SigV4 signed GET URLs through
  `POST /admin/evidence/signed-url` (moderation or records
  permission, every mint audited, default 5 minutes, hard cap 1
  hour). The moderator dashboard opens evidence only through that
  mint. There is no public or unsigned route to evidence bytes.

## Privacy and publication rules

- Public profiles have no residential address, private phone, exact
  home coordinates, date of birth or whereabouts fields anywhere in
  schema or shared contracts. Public location writes are strict
  schemas plus a private-field key deny-list, unit tested.
- Contact channels on officials are official office contacts from
  public sources, in separate public categories.
- Citizen contact email and submitter IP hash are private intake
  columns, never selected into public responses.
- Allegations, observations and verified facts stay labelled apart
  (methodology page). Citizen observations publish as community
  reported only after approval; approvals never move the project
  status on their own.
- Dataset licences are recorded per source (licence name, URL, terms
  notes) and shown on the data sources page. Scheduled collection
  only runs for sources with a recorded licence; other sources link
  out rather than redistribute.

## Production services

`docker-compose.prod.yml` runs web, API, worker, db (PostgreSQL with
PostGIS), redis, meilisearch and s3 (RustFS, S3-compatible) as
separate services, plus one-shot migrate and s3-init. Stateful
services sit on an internal network with no published ports; only web
and API publish. Every service has a healthcheck, restart policy,
log rotation and resource limits. Required secrets use Compose :?
guards so a missing secret refuses startup. The dev compose file is
unchanged for local cold starts.

VPS sizing guidance: minimum 4 CPU and 8 GB RAM on one host (PostGIS
2 GB, search 1 GB, API and worker 1 GB each, web 1 GB in the compose
limits; imports peak inside the worker). Put TLS termination in the
reverse proxy in front of web and API, and set
NEXT_PUBLIC_SITE_URL to the public origin.

## Scheduled collection and source health

The worker registers one BullMQ repeatable job per schedulable
DataSource at boot (upserted by source slug, so restarts never
duplicate). A source is schedulable when it is active, has a
connector and base URL, has a recorded licence, and has either a cron
updateSchedule or a named collectionFrequency (daily, weekly,
monthly, quarterly; timezone INGESTION_SCHEDULE_TZ, default
Africa/Lagos). Each firing creates at most one import job: in-flight
jobs for the same source and connector within 2 hours, or any job
from the last 10 minutes, make the firing a no-op. Manual triggers
keep working through the existing imports API.

`GET /admin/sources/health` reports per source: resolved schedule,
last job and status, last success and failure with error text,
freshness of the last success, stale flag against
SOURCE_HEALTH_STALE_HOURS (default 48), and success/failure counts.
Failed runs preserve the last good snapshot by construction (the
pipeline writes snapshots only for fetched content). Failed import
stages POST an alert payload to ALERT_WEBHOOK_URL when configured;
delivery failures never fail the job.

## Runbook

Deploy:

1. Set secrets in `.env` (see `.env.example`; required entries are
   guarded in the prod compose file). Generate the MFA key with the
   printed node command. Set NEXT_PUBLIC_SITE_URL and
   NEXT_PUBLIC_API_URL to the public origins, TRUST_PROXY_HOPS to the
   real proxy depth.
2. `docker compose -f docker-compose.prod.yml up -d --build`
3. Check health: `docker compose -f docker-compose.prod.yml ps` and
   `curl /health` on the API port and `/api/health` on web.

Rollback: redeploy the previous image tags or previous git revision
with the same compose file. Migrations are forward-only by design;
take a database backup before migrating (below) and restore it if a
migration must be unwound.

Backup and restore:

- Daily: `./scripts/backup-db.sh` (pg_dump custom format, 14 day
  local retention). Copy the backups off the host; the script prints
  the restore command.
- Restore drill: restore the dump into a scratch database on a
  scratch instance, run `prisma migrate deploy`, spot-check table
  counts and the health endpoint, then discard. Do this before
  relying on backups in anger and after every schema migration.
- Object storage: back up or replicate the evidence and
  source-documents buckets with your storage provider tooling (for
  the local RustFS service, snapshot the s3-data volume with the
  dumps). Database-only backups cannot recreate evidence bytes.

Secret rotation: replace the value in `.env`, then
`docker compose -f docker-compose.prod.yml up -d` to recreate affected
services. Rotating AUTH_MFA_ENCRYPTION_KEY does not re-encrypt stored
TOTP secrets; plan a forced MFA re-enrolment window if it ever
rotates. Rotating S3 or Meilisearch keys needs the matching service
restart only.

Logs and health inspection: `docker compose -f docker-compose.prod.yml
logs -f api worker` (rotation is capped by the compose logging
config). Security events: admin audit-logs page or
`GET /admin/audit-logs/security-events`. Source health: admin data
sources page or `GET /admin/sources/health`.

## Data retention

- Sessions: expire by TTL (AUTH_SESSION_TTL_HOURS, default 12) and
  are revoked on logout, reset completion and admin revocation.
  Expired rows are inert; prune them quarterly with an operator SQL
  delete older than 90 days.
- Password reset tokens: single use, one hour, cleared on completion.
- Audit log and moderation history: append-only and retained for the
  life of the platform (accountability value); database triggers
  refuse edits and deletes.
- Citizen submissions: pending records stay until decided; rejected
  submissions keep the minimal moderation record (reference, reason,
  decision) without contact data in public views. Contact email and
  IP hash are intake data; delete them with the account process when
  a submission closes and no appeal window remains (operator
  decision, suggested 24 months).
- Import snapshots and raw evidence: retained as the provenance
  record of published figures. Flagged (rejected) evidence uploads
  should be deleted from the bucket after the related submission
  closes; clean published evidence follows the record retention.
- Backups: 14 days local in the script default, longer off-box per
  operator policy.

## Verification performed (Stage 13 run)

- Shared package build, API typecheck and build, web typecheck: pass.
- Web production build: compiles, types check and prerenders all
  routes (17 static pages generated, sitemap.xml and robots.txt
  emitted). The final standalone trace copy fails on the Windows
  host with EPERM on pnpm symlinks; the same build runs on Linux in
  Docker. Route inventory verified against the generated output
  (about, methodology, data-sources, api-docs, reports redirect,
  login, forgot-password, reset-password, all admin sections).
- API unit suites: 232 tests pass (16 suites), including 15 new
  Stage 13 tests (signed URLs, scanner, privacy schemas, schedules,
  source health, alerts, auth rate limiting, CSRF guard, password
  reset, sessions). One pre-existing PDF test needed a 30 second
  budget for pdfjs cold load; recorded in the test.
- API e2e suites (Supertest, infra stubbed): 23 tests pass (health,
  analytics, and the new public API contract suite covering every
  public v1 list endpoint envelope, pagination validation, 404s,
  statistics and exports, submission validation, and moderation
  401/403 cases through the real guards).
- Accessibility smoke (`scripts/a11y-smoke.mjs`) over prerendered
  pages: lang en-NG, skip link, title and viewport present on all
  checked pages. Dynamic pages are not prerendered and are skipped
  by the script honestly.
- Production compose: `docker compose -f docker-compose.prod.yml
  config` validates (and the required-secret guards refuse startup
  without secrets, as intended). Full up-and-build smoke was
  attempted four times on the build host and failed each time inside
  `pnpm install` on npm registry timeouts (error 23, aborted after
  4-6 minutes at 800+ of 815 packages). Host-side install from the
  local pnpm store succeeds, and every build that needs no network
  (shared, API, web compile) passes. Re-run the smoke on a host with
  healthy registry access before calling production ready.
- Backup/restore drill: pg_dump custom format taken from a scratch
  PostGIS instance, restored into a scratch database with
  pg_restore, marker row verified. Uses the same commands as
  scripts/backup-db.sh.

## Known limitations and owners

- Legal sign-off: docs/legal-ndpa-review.md is the signed-off-ready
  checklist. The signature lines are for the accountable human or
  counsel; no signature is claimed in code.
- Password reset emails need the operator mailer wired to
  `issuePasswordResetToken`. Until then administrators reset manually
  with the same service entry point.
- External malware scanning plugs into the EVIDENCE_SCANNER seam at
  deployment. The in-tree scanner is magic-byte plus active-content
  heuristics.
- Auth rate limits are per-replica in-process. Move to Redis buckets
  before running multiple API replicas.
- Phase 5 languages: no human-confirmed language list exists in the
  task record, so the build ships en-NG locale-aware formatting and
  the Intl seams, with html lang en-NG. Confirm the list with the
  product owner, then add messages per locale; do not machine
  translate silently.
- The basic accessibility pass covers skip link, focus visibility,
  labelled controls, table headers with contained scroll, contrast
  tokens and reduced motion, verified by the build plus static
  checks. A full WCAG audit with assistive technology remains an
  owner task before claiming certification.
