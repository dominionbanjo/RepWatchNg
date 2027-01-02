# Admin, moderation and audit trail (Stage 10)

Stage 10 completes the staff side of the platform: the admin data
entry forms from blueprint Section 8.1 to 8.4 and 8.6, the moderator
dashboard and verification queue from Section 6.3, and the full audit
trail from Section 6.4. It builds on the Stage 9 submission queue and
decision endpoints and the Stage 4 import review queue instead of
replacing either decision path.

## Shared contracts

`packages/shared/src/admin.ts` is the single source for the admin
form schemas, so the browser (React Hook Form) and the API validate
with the same rules:

- Institution: tier conditional geography (STATE needs a state, LOCAL
  needs state and LGA, FEDERAL carries neither), permanent slug.
- Official: a repeatable tenure list. Each tenure is its own
  effective-dated row, tenures for one person may not overlap, the end
  date is the inclusive last day in post, and a photograph (URL or
  uploaded file) needs a source record reference until photograph
  rights are decided (D-07). Representation detail lives on the office
  each tenure points at.
- Contract: award amount is the award stage figure only. Create
  rejects a duplicate OCID, a duplicate slug, and the same title,
  entity and award amount already on file. Edit requires a reason,
  keeps the slug, and writes previous and new values to the audit log.
  Changing verification status needs `verification:publish`.
- Project: repeatable locations (one primary at most), sponsoring
  official requires an evidence source record, and budget amount
  (budget stage) and contract amount (award stage) are separate
  fields. Entering one figure for both is rejected with an explanation
  instead of merging the stages.
- Data source: source name, source type, URL, government tier, data
  category, collection frequency and connector key. A licence note or
  licence name is required before a source is active, and an API
  source needs a registered connector key. The credential field is
  write-only: the form sends the name of the environment variable
  that holds the secret, never the secret. Responses expose only
  whether a credential reference is configured.
- Category (managed catalogue by family), verification request
  (subject, assignee, reason, optional due time) and published
  analytical report (draft or published, with methodology note and
  coverage statement required to publish).

Repo conventions carried through: slugs are permanent, money stages
are never merged, NULL means unknown, and every admin change needs a
reason of at least 10 characters that lands in the audit log.

## Data model additions

Migration `20261219000000_admin_moderation_audit` adds:

- `data_sources`: `government_tier`, `data_category`,
  `collection_frequency`, `connector_key` and `credential_env_ref`
  (the environment variable name only, never a secret value).
- `projects`: `budget_amount` and `contract_amount`, two separate
  stage-labelled columns for manually entered project figures. They
  never replace the linked budget line or contract amounts and are
  never summed together.
- `categories` (unique family plus slug), `verification_requests`
  and `published_reports` tables.
- Append-only triggers on `moderation_actions`, `verifications` and
  `transformation_history`, joining `audit_logs` (Stage 3): UPDATE,
  DELETE and TRUNCATE are rejected by the database on every history
  table.

## API

`apps/api/src/modules/admin` owns the new endpoints. Guards declare
the matrix permission on every route, and the services re-check
geographic scope against the stored or submitted footprint, so the
three layers hold for every caller:

- `GET /admin/forms/options` and `GET /admin/forms/lgas`: reference
  lists for the forms (institution types, institutions, offices,
  parties, states, contractors).
- `POST /admin/records/institutions`, `POST /admin/records/officials`,
  `POST /admin/records/officials/:id/tenures` (append one tenure; the
  earlier rows keep their dates and the official keeps resolving by
  slug after a successor starts), `POST /admin/records/contracts`,
  `PATCH /admin/records/contracts/:id` and
  `POST /admin/records/projects`.
- `GET/POST /admin/sources` and `PATCH /admin/sources/:id`:
  connector configuration with write-only credential references.
- `POST /admin/evidence`: staff file uploads under the same type,
  size and magic-byte scan rules as citizen evidence. Flagged files
  are stored with their verdict and must not be attached to published
  records as clean evidence.
- `POST /admin/imports/dry-run`: fetch, normalise and validate through
  the registered connector and report counts and errors. Nothing is
  stored and no job is enqueued (the Section 8.1 dry-run flag).
- `GET/POST /admin/categories`, `GET/POST
  /admin/verification-requests`, `POST
  /admin/verification-requests/:id/close`, and the published report
  routes (`GET/POST /admin/published-reports`,
  `POST /admin/published-reports/:id/publish`). The public reads are
  `GET /published-reports` and `GET /published-reports/:slug`,
  published records only.
- `GET /admin/dashboard`: summary counts after scoping (pending
  submissions, reports awaiting verification, contracts awaiting
  review, failed import rows and jobs, sources needing attention,
  unresolved duplicates, escalated and spam-flagged items), the seven
  queue tab counts, sources needing attention, recently approved
  updates from the last 7 days, and recent moderator activity (a
  regional moderator sees only their own activity there).
- `GET /admin/dashboard/queue?tab=`: one scoped queue per tab:
  project reports, contract corrections, budget corrections, official
  corrections, evidence uploads (submissions carrying files), import
  reviews and flagged content (spam, escalated, duplicate candidates
  and flagged files).
- `GET /admin/dashboard/import-reviews/:id`: one import review item
  with its staged row, scoped the same way as the Stage 4 approval.
- `GET /admin/records/:resourceType/:resourceId/timeline`: the full
  change timeline for one record, merging audit rows, verification
  rows, moderation actions and transformation history oldest first.
  `audit:view` sees the whole timeline including IP addresses;
  `audit:view_own` sees only rows where the caller was the actor and
  no IP addresses. Resource types accept the aliases the writers use
  (CONTRACT and Contract, OFFICIAL and Official, and so on) and slugs
  or OCIDs resolve to the record id.
- `GET /public/records/:recordType/:id/timeline`: the public-safe
  timeline (approved corrections with previous published values kept,
  and verification status changes). No actor names, no IP addresses,
  no contact details and no pending submissions are selected.

Every mutation writes its `AuditLog` row in the same transaction as
the change, with actor, action, resource type and id, previous and
new values, the reason, the IP address and the timestamp. There is
no edit or delete route for audit rows anywhere in the API, and the
database triggers reject mutation even if application code tried.

### Review detail and decisions

`GET /admin/submissions/:reference` (Stage 9) now also returns a
`reviewContext`: the published record, the proposed change with the
value at submission, the current published value and the suggested
value (flagging when the published value changed after submission),
the sources and evidence with scan statuses, and conflict facts for
the signed-in reviewer. Approving your own submission is refused for
every role, and a Research Analyst holds no approval permission at
all. Approving a citizen report publishes its clean evidence on the
linked project as community reported and leaves the project status
unchanged, as Stage 9 defined. Decisions still go through
`POST /admin/submissions/:reference/decide` and the Stage 4
`POST /admin/review-queue/:id/approve|reject` endpoints, and every
decision lands in the audit log with its reason field.

## Web

- `/admin`: the moderator dashboard. A token gate takes the staff
  bearer token from the API sign-in (kept in sessionStorage for the
  tab only, never in a URL or cookie), then renders the summary
  widgets and the seven queue tabs. Counts shown are the scoped
  counts the API returns.
- `/admin/moderation/:reference`: side-by-side review. Submitted
  information beside the published record and proposed change,
  sources and evidence with scan statuses, submitter details where
  available, moderation and verification history, a conflict of
  interest warning when it applies, and the decision form (approve,
  reject, request more information, mark duplicate with the surviving
  reference, escalate, assign). Reasons are required by the shared
  schema for reject and more-information decisions.
- `/admin/moderation/import/:id`: one import review item with its
  staged row and the approve or reject form.
- `/admin/forms`: every admin data entry form on one page (users with
  roles and geographic scopes, institution, official with repeatable
  tenures and a scanned photograph upload, add-tenure, contract
  create and edit, project with repeatable locations, data source,
  import with dry-run, verification request, published report and
  category). Forms use React Hook Form with the shared Zod schemas,
  reusable fields with accessible errors, server field errors mapped
  back onto the same paths so entered values are preserved, autosave
  drafts in localStorage (file choices and passwords are not drafted),
  and an unsaved-changes warning. Pick lists come from
  `/admin/forms/options`; an LGA id can be pasted where a cascade is
  not wired.
- `/published-reports` and `/published-reports/:slug`: public
  analytical reports with methodology and coverage sections.
- Change history cards on contract, project, budget line and official
  pages, fed by the public timeline endpoint. Contract pages keep
  their Stage 9 correction history section as well; the timeline adds
  verification changes and the same previous values in one list.

## Verification

`apps/api/test/unit/admin-moderation.spec.ts` covers the shared
schemas (tier geography, second tenure and overlap rules, photograph
source requirement, budget and contract amount separation, sponsor
evidence, data source fields and licence and credential rules), the
record service against an in-memory Prisma fake (second tenure
appended without editing the first, duplicate OCID and overlapping
office tenure rejection, separate project stage amounts with the
audit row, data source storage without exposing the credential
reference, regional scope refusal), the dashboard (regional queue
scoping, tab counts, failed imports and source health, self-approval
conflict facts), and the audit timeline (merged oldest-first history
with IP for full viewers, own-rows-only for scoped viewers, public
timeline without actor or contact data, no edit or delete method on
the audit service, and the append-only triggers in both migrations).
Former officeholder resolution is covered through the tenure service
queries the people pages use.
