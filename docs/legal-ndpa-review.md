# Nigeria Data Protection Act and licence review checklist

Status: technical controls implemented (Stage 13). Legal sign-off:
PENDING the accountable signatories at the bottom of this note. Do
not treat this document as legal advice or as a completed sign-off.
It is the review checklist the build was asked to produce, written so
a reviewer can sign each line or refute it.

## Personal data inventory (what the platform holds)

- Staff accounts: name, work email, password hash (scrypt), MFA
  secret (encrypted), roles, geographic scopes, session metadata
  (IP, user agent), audit rows (actor, IP, before/after values).
- Citizen submissions: optional contact email, submitter IP hash,
  description text, evidence files (photos, video, PDF), names as
  typed by the submitter in free text.
- Public officials: names, offices, tenures, party affiliations,
  official office contacts and public locations from public sources.
- Transparency challenges: message, optional contact email, optional
  supporting URL.

## NDPA-aligned controls checklist

| # | Control | Where it lands in the build | Status |
|---|---------|------------------------------|--------|
| 1 | Lawful basis recorded per processing purpose (public accountability, moderation, security) | Purpose of each intake is stated on the submission forms and this note; staff accounts exist to operate the service | Implemented in product copy; basis wording for DPCO registration is a legal-owner decision |
| 2 | Data minimisation: no private phone, residential address, identity documents, exact home coordinates, date of birth or whereabouts fields exist in schema, shared contracts or forms | `PRIVATE_OFFICIAL_FIELD_KEYS` deny-list plus strict public-location schemas; unit test `public profile privacy` | Implemented |
| 3 | Private intake never republishes: contact email and IP hash are private columns never selected into public responses | Public shaping in the submissions, people and explorer services | Implemented |
| 4 | Citizen evidence stays private; only staff-minted short-lived signed URLs can open it; every mint is audited | Evidence storage plus `POST /admin/evidence/signed-url`; moderator dashboard opens files only through a mint | Implemented |
| 5 | Allegations, observations and verified facts are labelled apart; no status can be bought or sponsored | Verification statuses, community-reported labelling, methodology page | Implemented |
| 6 | Access control: role and geographic scope on every staff action, MFA for privileged accounts, no self-approval | Guards and authorization service from Stage 3, extended in Stage 13 | Implemented |
| 7 | Security measures: hashing at rest (scrypt passwords, encrypted MFA secrets), transport headers, auth rate limiting, failed-login audit | Stage 13 security doc | Implemented |
| 8 | Retention limits defined and applied (sessions, reset tokens, submissions, backups) | Retention table in docs/security-and-production-launch.md | Implemented as policy; quarterly pruning is an operator task |
| 9 | Data subject rights path: correction of published records and challenge of index scores exist; contact-data removal on request follows the retention note | Correction flow, transparency challenges, record timelines | Implemented in product; mailbox/process owner to confirm |
| 10 | Processor and hosting record: production runs in named Docker services with secrets from environment only; object storage and search are replaceable managed services | docker-compose.prod.yml and runbook | Implemented; hosting provider record is an operator entry |
| 11 | Breach readiness: security events (auth failures, session revocation, evidence mints, reset requests) are queryable in one append-only log | `GET /admin/audit-logs/security-events` | Implemented |
| 12 | Backups and recovery tested before launch | scripts/backup-db.sh plus restore drill in the runbook | Script implemented; drill evidence recorded per environment |

## Dataset licence register

Licence terms sit on each DataSource row (licence name, licence URL,
terms notes) and render on the public data sources page with publisher
and coverage. Rules applied during ingestion:

- Scheduled (automatic) collection only runs when a licence is
  recorded on the source. Unlicenced or licence-pending sources are
  manual-trigger only.
- Where redistribution is not permitted, the platform links to the
  publisher rather than copying content.
- Boundary outlines credit geoBoundaries gbOpen Nigeria (GRID3),
  Creative Commons Attribution 4.0 International, shown in the site
  footer.
- Public API output carries the licence name (CC BY with attribution
  to RepWatch NG and the original publisher) in every envelope.

Reviewer action: confirm each licensed source row against its
publisher terms before enabling its schedule, and record the outcome
in the source terms notes.

## Private exclusions (never published)

Personal phone numbers; residential addresses; identity documents;
exact home coordinates; real-time whereabouts; family details; dates
of birth; citizen contact emails; submitter IP addresses; flagged
evidence contents. None of these have a field in the public schemas.

## Sign-off

Public launch items 1, 9, 10 and the licence register confirmation
above need a named human decision. Suggested signatories:

- Data protection lead (NDPA registration, lawful bases, retention,
  rights process):
  Name: ______________________  Signature: ______________________
  Date: __________
- Legal reviewer (dataset licences, publication rules):
  Name: ______________________  Signature: ______________________
  Date: __________
- Platform owner (controls above accepted for launch):
  Name: ______________________  Signature: ______________________
  Date: __________

Record any refused item here with owner and date instead of editing
the checklist to hide it.
