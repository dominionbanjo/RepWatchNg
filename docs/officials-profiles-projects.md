# Officials, profiles and the project tracker (Stage 8)

Stage 8 turns the Stage 6 thin officials and projects pages into the full
people and projects surfaces from blueprint Sections 4.7, 5.1, 8.3 and
19.1 to 19.6. It builds on the cumulative Stage 1 to 7 tree. All reads are
public and need no account.

## Data model additions

Four blueprint ERD tables that Stage 2 had not promoted are now in
`apps/api/prisma/schema.prisma` with migration
`20261217000000_officials_profiles_projects`:

- `ElectionEvent`: election year and type per office, optionally linked to
  the winning tenure. Shown as profile election information.
- `PublicLocationAssociation`: one row per approved public location kind
  (hometown, constituency, represented area, place of work, official office
  address, constituency office, government office, public venue). There is
  no private kind and no coordinate column, so residential addresses, home
  coordinates, private phone numbers and real-time whereabouts have nowhere
  to be stored.
- `OfficialActivity`: a publicly announced engagement with a required
  source record. Activities are published only when officially published or
  independently verified and sourced. There is no live-tracking field.
- `LegislativeRecord`: a bill or motion with a required source record,
  shown in the profile accountability section.

## API

Reads live in `apps/api/src/modules/people` (`people.controller.ts`,
`people.service.ts`, `people-shaping.ts`). The Stage 5 officials directory
and profile endpoints moved there from the public directory controller and
keep their paths and response shapes, with additions:

- `GET /officials`: filters are now `kind` and `tier` (existing) plus
  `level` (EXECUTIVE or LEGISLATURE), `state` (slug or code),
  `constituency` (slug), `status` (current, former or all; the legacy
  `current=false` still means all, and the default stays current only),
  `party` (name, slug or abbreviation), `appointment` (ELECTED or
  APPOINTED, derived from the office title) and `q` (name contains). Rows
  add appointment kind, ward, party slug, portrait URL, term end date and
  status. Each tenure is one row, so a person with several appointments
  shows each tenure with its dates.
- `GET /officials/:slug`: the full profile. Existing fields are kept. Added:
  portrait, biography, profession and official website; all tenures with
  appointment kind and per-tenure source; previous offices (ended tenures)
  and career history separate from current service; election events;
  representation areas (senatorial districts, federal and state
  constituencies, LGA coverage) derived from current tenures; public
  locations by kind and public office contacts; a deduplicated sources
  list; officially documented activities; and the accountability section.
- `GET /officials/:slug/activities`: the activities timeline, newest
  publicly announced engagement first, published records only.

### Accountability and role separation

The accountability section separates three roles that are often merged:

- The legislator role: the current legislature office, its institution
  and constituency.
- The budget owner: the funding institution linked through attributed
  projects. Budget ownership sits with the institution.
- The implementing agency: the institution that implements the attributed
  projects.

Sponsored, nominated and oversight projects are listed with their
attribution evidence note. Associated project values belong to the
project, its funding institution and its implementing agency. They are
never labelled a personal allocation to an official, and no per-official
money total is computed. FAAC allocations for represented states and LGAs
are listed with the standing label that they are intergovernmental
transfers for the tier and period shown, not a personal allocation or a
project budget. Bills, motions and commitments publish only with source
records and keep their documented progress status.

### Appointed officials

Appointment kind is derived from the office title because that is the
signal the published data carries today: ministers, permanent secretaries,
agency heads (director-general, managing director, executive secretary,
chief executive) and council administrators are APPOINTED; governors,
deputy governors, legislators, LGA chairmen and ward councillors are
ELECTED. The directory filters on it, and the representatives finder shows
appointed administrators as its eighth level.

### Representatives finder levels

`GET /representatives` (Stage 6) returns ten fixed slots plus `levels`:
the eight Section 19.5 levels grouping those slots: federal executive
(president, vice president), state executive (governor, deputy governor),
senator, House of Representatives member, state assembly member, LGA
chairman, ward councillor, appointed administrators. Every slot always
appears, with an explicit empty notice when no verified record is
published, and every result links to its profile. The web finder renders
the `levels` grouping (with a local fallback grouping for older payloads)
so each level heading covers its slot cards.

### Admin writes for locations and activities

- `POST /admin/officials/:id/locations` and
  `POST /admin/officials/:id/activities` require the
  `records:manage_platform` permission and record an AuditLog row in the
  same transaction as the create.
- Bodies validate against the strict shared schemas in
  `packages/shared/src/people.ts`. Unknown keys are rejected, so private
  fields (residential address, home coordinates, latitude or longitude,
  private phone number, real-time whereabouts, family details) cannot be
  entered through the API, and forms built on the same schemas cannot offer
  them. An official office address requires public address text. A source
  record id is required and must match a published source record.

## Project tracker

`GET /projects` now adds a per-project `statusEvidence` object and a
`statusNote` (missing evidence list, or the stale-update note) to each row.
The note shows on the list card, so an unverified project says what is
missing before anyone opens it.

`GET /projects/:slug` adds:

- `statusEvidence`: the nine Section 5.1 statuses with plain-language
  meanings. `basis` lists the facts from the published record behind the
  status. `missingEvidence` lists what is still missing. For DELAYED,
  `schedule` cites the documented expected completion date, or says that
  no documented schedule is published. For UNVERIFIED, `missingEvidence`
  names the absent source document, budget line, contract linkage,
  progress evidence, location and attribution evidence. `staleUpdateNote`
  appears when the last update is more than 180 days old and states in
  words that a stale update alone never marks a project abandoned.
  `abandonedBasis` explains the ABANDONED decision; a status counts as
  supported only with published stopping evidence (inspection report,
  published report or document). Staleness never qualifies.
- `evidence`: the progress evidence timeline (type, title, description,
  capture date, source).
- `attributions`: responsible officials and institutions by role, with
  office title, evidence note and source.
- `commitments`: commitments linked to the project with their official.
- `contractors` and a contractor link per contract.
- Locations now include ward context alongside state and LGA, and keep the
  existing map with exact points or LGA centroids labelled as such.

The guard logic lives in `people-shaping.ts` (`projectStatusEvidence`,
`canRecordAbandoned`, `missingEvidenceForProject`) so the status rules are
unit tested without a database.

## Web pages

- `/officials`: directory with a GET filter form (search, state, tier,
  branch level, constituency slug, current or former status, party,
  elected or appointed). Rows show appointment kind, current or former
  badge, party, constituency, state or LGA, and term dates. Filters live
  in the URL.
- `/officials/[slug]`: portrait (with a plain-language note when none is
  published), biography, offices and terms, previous offices and career
  history, election information, party history, representation areas,
  public locations and office contacts (with the private-fields note),
  accountability (legislator role, budget owner and implementing agency
  blocks, associated projects with attribution evidence, allocations with
  their label, bills, motions, commitments), the official activities
  timeline, and the full sources list.
- `/find-representatives`: results grouped under the eight level headings,
  each slot linking to its profile, empty slots keeping their notice.
- `/projects`: cards show the status note (missing evidence or stale
  update) when there is one.
- `/projects/[slug]`: facts, a status evidence card (meaning, basis,
  documented schedule, missing evidence, stale and abandoned notes,
  evidence timeline), responsible officials and institutions (attributions,
  commitments, contractors), linked budget line and contracts with
  contractors, and the locations map with state, LGA and ward context.

## Verification

- `pnpm --filter @repwatch/api test` includes `people-projects.spec.ts`:
  appointed versus elected classification, several tenures per person,
  representation areas, legislator, budget owner and implementing agency
  separation, the eight finder levels, activity publication rules, each
  project status evidence rule (delayed schedule citation, unverified
  missing evidence, stale never abandoned, budgeted line, completion
  date), and private field rejection in the strict schemas.
- `pnpm typecheck` covers shared, API and web. Prisma schema validation
  passes against the new models.
- Database verify scripts (`verify-core-model.mjs` and siblings) need a
  migrated PostgreSQL database and were not run in this environment; the
  migration is additive (new tables and enums only) and follows the
  existing migration conventions.
