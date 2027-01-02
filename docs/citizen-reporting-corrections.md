# Citizen reporting and corrections (Stage 9)

Stage 9 adds the two public submission flows from blueprint Sections 5.2
and 8.5: guest citizen project reports with evidence uploads, and public
correction requests for wrong records. Both flows store the submission as
pending with a reference number, queue it for moderators, and publish
nothing until a moderator approves it. The original submission is never
edited afterwards.

## Data model additions

The community and moderation tables from blueprint 04 (Community and
moderation) that Stage 2 had not promoted are now in
`apps/api/prisma/schema.prisma` with migration
`20261218000000_citizen_reporting_corrections`:

- `PublicReport`: reference (unique), project name, optional linked
  project, state and LGA, observation kind (construction ongoing, appears
  completed, work stopped, no evidence at the stated location, other),
  description, optional private contact email, optional signed-in
  submitter, submission status, spam flags, duplicate candidate and
  confirmed duplicate links, submitter IP hash (never the raw address),
  consent timestamp, publication timestamp and the latest moderator
  reason.
- `ReportAttachment` and `CorrectionAttachment`: private evidence files
  with storage key, mime type, size, kind and scan status (PENDING, CLEAN
  or FLAGGED). Files live in the evidence bucket behind signed URLs and
  are never given public URLs by the API.
- `Correction`: reference (unique), record type and resolved record id,
  the reference as submitted, the record label at submission, field name,
  the existing published value snapshotted by the server at submission,
  the suggested value, explanation, supporting source URL, optional
  contact email, submission status, applied timestamp and moderator,
  spam flags, duplicate link, IP hash, consent timestamp and latest
  moderator reason (rejections keep their reason here and in
  `ModerationAction`).
- `ModerationAction`: append-only queue history per submission (approve,
  reject, request more information, mark duplicate, escalate, assign,
  plus submitter evidence additions), with actor, assignee, reason and
  previous and new values.
- `Verification`: append-only history behind verification status
  decisions. Approving a correction writes one row per applied change,
  linked to the correction, with the source record id preserved.
- `ProjectEvidence.publicReportId`: set only when evidence rows were
  published from an approved citizen report.

## Shared contracts

`packages/shared/src/public-submissions.ts` is the single source for the
observation kinds, submission statuses and labels, moderation actions,
correctable fields per record type, upload limits, the two form schemas,
the moderation decision schema, reference format, duplicate similarity,
spam assessment and the hourly rate limit. The API and the web forms
validate with the same schemas.

Upload rules (blueprint 09 section 1 defaults): images (jpg, png, webp)
up to 10 MB each, video (mp4, webm, mov) up to 50 MB, documents (pdf) up
to 25 MB, at most 10 files per submission. The server additionally sniffs
file magic bytes against the declared mime type before a file can ever
publish; mismatched files are stored as FLAGGED and never published as
project evidence. The production malware scanner replaces that check at
the same seam in Stage 13.

Correctable fields are deliberately narrow. Contracts: award amount
(award stage), title, status, award date, method, category. Projects:
title, description, category, status, budget year. Budget lines:
description, proposed, approved and revised amounts (each labelled by
stage). Officials: full name. Slugs are never correctable because
published URLs never change.

## API

`apps/api/src/modules/public-submissions` owns the endpoints from
blueprint 05 (public-submissions row):

- `POST /reports` (public, guest allowed): validates the shared schema,
  state and LGA pairing, optional linked project slug, rate limit by IP
  hash (5 per hour across reports and corrections), spam signals
  (honeypot, link stuffing, shouting text) and duplicate candidates
  (same project, same observation kind, similar description within 7
  days). Stores files privately, saves the report as PENDING_REVIEW and
  returns `{ reference, status, statusUrl }`. References look like
  `RW-REP-20261218-AB12CD`.
- `POST /corrections` (public, guest allowed): resolves the record by id,
  slug or OCID, checks the field is correctable for that record type,
  parses the suggested value by field kind (money, date, integer, project
  status or text), snapshots the existing published value from the record
  itself, and rejects no-op corrections. The request schema has no
  existing-value field, so submitters cannot rewrite the starting point.
- `GET /corrections/lookup?recordType=&reference=` (public): returns the
  record label and the correctable fields with their current published
  values, for the read-only existing value on the form.
- `GET /submissions/:reference` (public): status page payload for reports
  and corrections: status and meaning, submitted details, file metadata
  (names and sizes only, never storage keys), moderation history without
  actor identities, moderator reason for rejected and more-information
  submissions, duplicate links, and for approved corrections the applied
  change with the preserved previous value. Contact email, IP hash and
  spam internals are never selected here.
- `POST /submissions/:reference/evidence` (public): only while the
  status is MORE_INFO_REQUESTED. Adds validated files (10 files total per
  submission), returns the submission to PENDING_REVIEW under the same
  reference, and records the addition in moderation history.
- `GET /admin/submissions` (moderation:review): the queue. National
  moderators see all actionable items; scoped roles only see items their
  geographic scope covers (reports by state and LGA, corrections through
  the location of the record they target).
- `GET /admin/submissions/:reference` (moderation:review): full detail
  for reviewers, including contact email, spam flags, current record
  value for corrections, moderation history with actor names and
  verification rows.
- `POST /admin/submissions/:reference/decide` (moderation:review or
  moderation:approve to reach the handler): per-action permission checks
  inside the service (approve and reject need moderation:approve),
  geographic scope checks against the stored submission, and the
  no-self-approval rule. Actions: approve, reject (reason required and
  kept on file), request more information (reason required), mark
  duplicate (surviving reference required), escalate, assign.

### Approval effects

Approving a report publishes it: clean evidence files become
`ProjectEvidence` rows on the linked project at COMMUNITY_REPORTED with a
link back to the report, and flagged files are counted in the moderation
action but never published. The project status itself is not changed by a
citizen observation. The project detail response gains a `citizenReports`
list containing approved reports only, so pending submissions can never
reach a project page.

Approving a correction applies the suggested value to the normalised
record inside a transaction with a `Verification` row (previous and
current verification status, actor, reason citing the correction and its
explanation, source record id preserved), a `ModerationAction` row and an
`AuditLog` row whose previous value carries both the value found at
approval time and the value snapshotted when the correction was submitted.
The contract detail response gains `correctionHistory` with approved
corrections (field, previous published value, corrected value, applied
date and explanation), so a changed contract amount keeps its published
source value visible in history. Rejecting a correction leaves the record
unchanged and keeps the reason in `moderationReason`, the moderation
action and the audit log.

## Web

- `/report-project`: guest report form (project name, state and LGA
  selectors backed by `GET /geo/states` and `GET /geo/states/:stateRef/lgas`,
  observation type, description, evidence uploads with inline type and
  size errors, optional contact email, consent and privacy notice,
  honeypot). Project pages link here prefilled with the project name and
  slug.
- `/report-correction`: correction form (record type, reference, server
  lookup showing the published value read only, field in error from the
  correctable list, suggested correction, explanation, supporting source
  URL and documents, optional contact, consent). Contract pages link
  here prefilled.
- `/submission/[reference]`: status page for reports and corrections,
  including the add-evidence form while more information is requested.
  `/submission` is a reference lookup that opens the canonical page.
- Project pages gain a Citizen observations section (approved reports
  only, labelled community reported) and contract pages gain the
  Correction history section described above. The public header links to
  all three new pages.

## Verification

`apps/api/test/unit/public-submissions.spec.ts` covers the shared
schemas, upload rules and magic byte sniffing, reference format,
duplicate similarity and spam signals, correction value parsing, and the
service flows against an in-memory Prisma fake: pending storage with
private contact data, duplicate candidates, approval publishing only
clean evidence, rejection reasons kept on file, the more-evidence round
trip under one reference, confirmed duplicates, IP rate limiting, the
contract amount correction keeping its published value in history,
invalid fields and records, no-op corrections, self-approval denial and
scoped queue visibility. The full API test suite, typechecks and builds
pass (see the run report for the exact commands).

## Notes and limits

- Rate limiting counts stored submissions by IP hash in the database, so
  it holds across API instances for the hourly window. The hash is
  SHA-256 of the client address as seen (including a single forwarded
  address); raw addresses are not stored on submissions.
- Duplicate detection is a candidate flag with a moderator-confirmed
  mark-duplicate step, never an automatic merge or deletion.
- The Stage 10 admin and moderation task builds its dashboard on the
  queue and decision endpoints above rather than replacing them.
  Evidence malware scanning, signed URL serving for private files and
  submitter email notifications belong to the later security and admin
  stages and plug into the scanner and storage seams in
  `evidence-storage.ts`.
