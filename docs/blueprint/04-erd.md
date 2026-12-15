# RepWatch NG: entity relationship design

Source: Section 9.4 (database design) plus Section 19.7 (people and representation modules) and Section 20 (permanent URLs). The companion machine-readable draft is schema.prisma in this folder. That file is a blueprint draft: the scaffold keeps its own extension-only Prisma schema in apps/api, and the Stage 2 data-model tasks promote this draft into it after review. Validating and promoting are separate steps on purpose (see the scope note in README.md).

## 1. Locked modelling rules

1. Money stages are separate fields and separate tables where the source separates them. No generic amount field on budget or contract records (Sections 3.2, 9.4). A budget line carries proposed, approved and revised amounts. Releases and expenditures are their own tables pointing at budget lines. A contract carries an award amount. Payments are their own rows. A project carries status, not a summed total.
2. Originals stay separate from normalised records (Section 18). SourceRecord is the immutable snapshot: raw payload, document key in S3, hash, provenance. Normalised records point at the SourceRecord they were built from and can be rebuilt from it.
3. Three information states on every public record: OFFICIALLY_PUBLISHED, INDEPENDENTLY_VERIFIED, COMMUNITY_REPORTED (Section 2.3).
4. Tenures and affiliations are effective-dated (startDate, endDate nullable, status CURRENT or FORMER). A new officeholder never overwrites the previous one (Section 9.4).
5. A project is never located by stateId alone. ProjectLocation rows carry state, optional LGA, optional ward, optional constituency, and a project may have many locations plus a funding institution and a different implementing institution (Section 9.4).
6. Provenance on every imported record (Section 2.3): original source URL or document, publishing institution, publication date, reporting period, import date, last updated date, extraction method, verification status, original source identifier, transformation history. The first nine live on SourceRecord; verification status also lives on the normalised record for cheap public filtering.
7. Permanent public URLs (Section 20): slug on State, Lga (unique within state), Person, Institution, Contractor, Project and Contract, plus immutable id. Slugs never change once published; corrections create new versions, not new URLs.
8. No private personal data fields exist in this schema (Section 19.3): there is no residential address, home coordinates, private phone or family field anywhere. PublicLocationAssociation only accepts the approved public categories in its enum.
9. Money is Decimal(20,2) with a currency code column defaulting to NGN. Amounts are never float and never preformatted strings.

## 2. Diagram

```mermaid
erDiagram
  Country ||--o{ State : has
  State ||--o{ Lga : has
  Lga ||--o{ Ward : has
  State ||--o{ Boundary : has
  Lga ||--o{ Boundary : has
  InstitutionType ||--o{ Institution : classifies
  Institution ||--o{ Institution : parent_of
  Institution ||--o{ Budget : owns
  Budget ||--o{ BudgetLine : has
  BudgetLine ||--o{ BudgetRelease : has
  BudgetLine ||--o{ Expenditure : has
  State ||--o{ Allocation : receives
  Lga ||--o{ Allocation : receives
  Person ||--o{ OfficeTenure : holds
  Office ||--o{ OfficeTenure : held_via
  Office }o--|| Institution : sits_in
  Person ||--o{ PersonAffiliation : has
  PoliticalParty ||--o{ PersonAffiliation : affiliated
  Constituency ||--o{ RepresentationCoverage : covers
  Lga ||--o{ RepresentationCoverage : covered_by
  Person ||--o{ PublicLocationAssociation : located_via
  Person ||--o{ OfficialActivity : performs
  Tender ||--o{ Contract : produces
  Contractor ||--o{ Contract : wins
  Contract ||--o{ ContractAmendment : amended_by
  Contract ||--o{ ContractPayment : paid_via
  Institution ||--o{ Contract : procures
  Project ||--o{ ProjectLocation : located_at
  Project ||--o{ ProjectEvidence : evidenced_by
  Project ||--o{ ProjectAttribution : attributed_to
  Person ||--o{ ProjectAttribution : attributed_via
  Person ||--o{ OfficialCommitment : pledges
  Project ||--o{ OfficialCommitment : promised_in
  DataSource ||--o{ SourceRecord : produces
  DataSource ||--o{ ImportJob : run_by
  SourceRecord ||--o{ Verification : verified_by_history
  PublicReport ||--o{ ReportAttachment : has
  PublicReport ||--o{ Correction : may_include
  User ||--o{ UserRole : has
  Role ||--o{ UserRole : assigned
  Role ||--o{ RolePermission : grants
  Permission ||--o{ RolePermission : granted_by
  User ||--o{ GeographicScope : scoped_by
  User ||--o{ AuditLog : acts_in
```

## 3. Relationship tables

Cardinalities are database level. "Public record" means the model carries verificationStatus and a nullable sourceRecordId unless it is itself a source or platform table.

### Geography (Section 9.4 geography, Section 2.1 item 7)

| Entity | Key fields | Relations |
| --- | --- | --- |
| Country | id, name, code unique | 1 to many State |
| State | id, countryId, name, slug unique, code unique | 1 to many Lga, Ward (direct for FCT rows), Boundary, Allocation, ProjectLocation |
| Lga | id, stateId, name, slug, unique (stateId, slug) | 1 to many Ward, Boundary, Allocation, ProjectLocation |
| Ward | id, lgaId, stateId (denormalised for query speed, kept consistent by service), name, slug | 1 to many Boundary, ProjectLocation |
| Boundary | id, kind (STATE, LGA, WARD), stateId?, lgaId?, wardId?, geo geometry(Polygon,4326) via Unsupported, geojsonKey, sourceRecordId, licenceNote | belongs to exactly one of state, lga, ward (service enforced, at least one not null) |

### Government

| Entity | Key fields | Relations |
| --- | --- | --- |
| InstitutionType | id, name unique, tier | 1 to many Institution |
| Institution | id, name, slug unique, typeId, tier, parentId self, stateId?, lgaId?, code? | funder of Budget and Project, implementer of Project, procuring entity of Contract and Tender |

### People and representation (Sections 4.7, 19.1 to 19.7)

| Entity | Key fields | Relations |
| --- | --- | --- |
| Person | id, slug unique, fullName, photoUrl?, biography?, profession?, officialWebsiteUrl?, verifiedSocialJson?, diedOn? no, keep to source fields only | 1 to many OfficeTenure, PersonAffiliation, PublicLocationAssociation, OfficialActivity, ProjectAttribution, OfficialCommitment |
| PoliticalParty | id, name unique, abbreviation unique | 1 to many PersonAffiliation |
| PersonAffiliation | id, personId, partyId, startDate, endDate?, sourceRecordId | effective dated party history |
| Office | id, title, tier, institutionId, constituencyId?, level (executive or legislature) | 1 to many OfficeTenure, ElectionEvent |
| OfficeTenure | id, personId, officeId, startDate, endDate?, status CURRENT or FORMER, sourceRecordId, unique guard by service against overlapping current tenures per office | person shows former holders forever (P6) |
| ElectionEvent | id, officeId, electionYear, electionType, tenureId? (winner), sourceRecordId | history per office |
| Constituency | id, name, kind (SENATORIAL_DISTRICT, FEDERAL, STATE), stateId, boundaryId? | 1 to many RepresentationCoverage, Office, ProjectLocation |
| RepresentationCoverage | id, constituencyId, lgaId, wardId?, unique (constituencyId, lgaId) | resolves find-your-representatives inside an LGA |
| PublicLocationAssociation | id, personId, kind enum (CONSTITUENCY, REPRESENTED_AREA, OFFICE, CONSTITUENCY_OFFICE, GOVERNMENT_OFFICE, HOMETOWN, PUBLIC_VENUE), stateId?, lgaId?, wardId?, publicAddress?, sourceRecordId | approved public categories only (Section 19.3); hometown, constituency, workplace and office address stay separate fields (Section 19.4) |
| OfficialActivity | id, personId, activityType, publiclyAnnouncedDate, venueLocality, description, projectId?, institutionId?, sourceRecordId | publicly announced engagements only, never live tracking (Section 19.6) |

### Finance (Sections 3.1, 3.2, 4.5). Money rule R1 in full.

| Entity | Money fields (Decimal(20,2), currency default NGN) | Relations |
| --- | --- | --- |
| Budget | proposedAmount, approvedAmount, revisedAmount? | belongs to Institution; 1 to many BudgetLine |
| BudgetLine | proposedAmount?, approvedAmount, revisedAmount? | belongs to Budget and Institution (MDA); category, economicClassification, projectCode, fundingSource, code; 1 to many BudgetRelease, Expenditure; linked Project rows optional |
| Allocation | faacAmount | recipient is State xor Lga (service enforced, one not null); periodStart, periodEnd; sourceRecordId |
| BudgetRelease | releasedAmount, releasedDate? | belongs to BudgetLine; reporting period fields |
| Expenditure | actualExpenditureAmount, kind CAPITAL or RECURRENT | belongs to BudgetLine (nullable for whole-institution expenditure rows) and Institution |

### Procurement (Sections 4.6, 2.1 item 1)

| Entity | Money fields | Relations |
| --- | --- | --- |
| Tender | estimatedAmount? | procuring entity Institution; 1 to many Contract; method, category, publishedDate?, ocid? |
| Contractor | none | 1 to many Contract |
| Contract | awardAmount | procuringEntityId to Institution, contractorId, tenderId?, projectId? (a contract may deliver a project), lifecycleStage (PLANNING, TENDERING, AWARD, CONTRACTING, IMPLEMENTATION), awardDate?, method, category, ocid?, stateId?, lgaId?, wardId? (primary location, detail only; projects carry full multi-location), sourceRecordId |
| ContractAmendment | previousAwardAmount, newAwardAmount, reason | belongs to Contract |
| ContractPayment | paidAmount, paymentDate? | belongs to Contract |

### Projects and attribution (Sections 5.1, 9.4)

| Entity | Key fields | Relations |
| --- | --- | --- |
| Project | id, slug unique, title, description?, category, tier, fundingInstitutionId, implementingInstitutionId, sponsorPersonId? kept out (sponsorship lives in ProjectAttribution so it needs evidence), status (9 values), budgetYear?, budgetLineId?, contractId?, startDate?, expectedCompletionDate?, actualCompletionDate?, sourceRecordId | 1 to many ProjectLocation, ProjectEvidence, ProjectAttribution, OfficialCommitment |
| ProjectLocation | id, projectId, stateId, lgaId?, wardId?, constituencyId?, placeLabel?, geo Point via Unsupported nullable | many locations per project (Section 9.4) |
| ProjectEvidence | id, projectId, kind (PHOTO, VIDEO, DOCUMENT, INSPECTION_NOTE), fileKey, caption?, capturedAt?, publicReportId?, sourceRecordId | citizen evidence flows in as COMMUNITY_REPORTED, moderator approval can raise it |
| ProjectAttribution | id, projectId, personId, role (SPONSOR, NOMINATED_BY, ASSOCIATED_OFFICIAL), evidenceNote?, sourceRecordId required | sponsorship documented separately from budget ownership (Section 3) |
| OfficialCommitment | id, personId, projectId?, pledgeText, commitmentDate?, fulfilledStatus? as documented progress enum (PROMISED, IN_PROGRESS, DOCUMENTED_COMPLETE, NO_EVIDENCE), sourceRecordId | public commitments (Section 4.7) |

### Data, provenance and verification (Sections 2.3, 18)

| Entity | Key fields | Relations |
| --- | --- | --- |
| DataSource | id, name unique, slug unique, publisher, sourceUrl, sourceType (API, CSV, EXCEL, PDF, WEBSITE), tier?, category?, collectionFrequency?, licenceNote?, connectorKey?, isActive | 1 to many SourceRecord, ImportJob |
| SourceRecord | id, dataSourceId, originalSourceId?, unique (dataSourceId, originalSourceId) where present, sourceUrl?, documentKey (S3), sha256, rawPayload Json?, publishingInstitution?, publicationDate?, reportingPeriodStart?, reportingPeriodEnd?, importedAt, updatedAt, extractionMethod, transformationHistory Json, verificationStatus | immutable snapshot; normalised rows point here |
| ImportJob | id, dataSourceId, status (QUEUED, RUNNING, SUCCEEDED, FAILED, PARTIAL), startedAt?, finishedAt?, recordsFetched, recordsCreated, recordsUpdated, recordsFailed, errorSummary?, triggeredById? | queued through BullMQ (queue names in packages/shared) |
| Verification | id, subjectType (model name), subjectId, previousStatus?, newStatus, actorId?, reason?, sourceRecordId?, createdAt | append-only history behind every verificationStatus change; no silent overwrite (Section 2.3) |

### Community and moderation (Sections 5.2, 6.3, 8.5)

| Entity | Key fields | Relations |
| --- | --- | --- |
| PublicReport | id, reference unique, observationKind (CONSTRUCTION_ONGOING, APPEARS_COMPLETED, WORK_STOPPED, NO_EVIDENCE_AT_LOCATION, BROKEN_SOURCE_LINK, WRONG_AMOUNT, WRONG_OFFICIAL_DETAIL, WRONG_LOCATION, OTHER), projectId?, stateId?, lgaId?, description, guestEmail?, submitterId?, status (PENDING_REVIEW, IN_REVIEW, APPROVED_AND_PUBLISHED, REJECTED, MORE_INFO_REQUESTED, MARKED_DUPLICATE), duplicateOfId self?, createdAt | guest allowed, rate limited, publish only after approval |
| ReportAttachment | id, publicReportId, fileKey, mimeType, sizeBytes, scanStatus (PENDING, CLEAN, FLAGGED), kind | private evidence behind signed URLs (Section 12) |
| Correction | id, recordType, recordId, fieldName, existingValue Json, suggestedValue Json, explanation?, supportingUrl?, guestEmail?, submitterId?, status (same moderation set), createdAt | original value preserved; approval writes a Verification and AuditLog row, never edits history silently |
| ModerationAction | id, subjectType, subjectId, action (APPROVE, REJECT, REQUEST_MORE_INFO, MARK_DUPLICATE, ESCALATE, ASSIGN), actorId, assigneeId?, reason?, previousValue Json?, newValue Json?, createdAt | append-only queue history (Section 6.3) |

### Platform (Sections 6.1, 6.2, 6.4)

| Entity | Key fields | Relations |
| --- | --- | --- |
| User | id, email unique, name, passwordHash, isActive, mfaEnabled, lastLoginAt? | staff accounts only; public visitors have no row |
| Role | id, name (9-value enum), description | seeded from 06-rbac-matrix.md |
| Permission | id, key unique (for example contracts:approve), description | capability strings owned by the RBAC matrix |
| RolePermission | roleId, permissionId, composite key | role to permission grants |
| UserRole | userId, roleId, assignedById?, composite key | user to role grants |
| GeographicScope | id, userId, roleId?, scopeType (NATIONWIDE, FEDERAL, STATE, LGA, WARD, DATASET, MODULE), stateId?, lgaId?, wardId?, dataset?, module? | resource-level scopes on top of RBAC (Section 6.2) |
| AuditLog | id, actorId?, action, resourceType, resourceId, previousValue Json?, newValue Json?, reason?, ipAddress?, createdAt | append-only for application users (Section 6.4 interface verbatim) |

## 4. Indexes and constraints to carry into Stage 2 migrations

- Unique: State.slug, State.code, Lga (stateId, slug), Ward (lgaId, slug), Institution.slug, Person.slug, Contractor.slug, Project.slug, Contract.slug, DataSource.slug and name, SourceRecord (dataSourceId, originalSourceId), PublicReport.reference, User.email, Role.name, Permission.key.
- Filter indexes: BudgetLine (institutionId, budgetYear via Budget), Allocation (stateId, periodStart) and (lgaId, periodStart), Contract (stateId, awardDate), (contractorId), (procuringEntityId), Project (status), (state via ProjectLocation), OfficeTenure (officeId, status), (personId).
- Service-enforced (no cross-field unique in Prisma): Boundary has exactly one owner; Allocation has exactly one recipient; GeographicScope carries the fields its scopeType needs; overlapping CURRENT tenures per office are rejected; a moderator cannot approve their own submission (RBAC service rule, Section 6.1).
- PostGIS: geometry columns stay Unsupported in Prisma and are managed by the extension migration plus raw SQL where spatial queries land (Stage 2 and Stage 6 tasks). The scaffold migration already enables the extension.

## 5. What this draft deliberately does not decide

- Exact slug generation and collision policy beyond uniqueness (Stage 2).
- Whether Budget also stores released and spent totals as cached aggregates (default: no, derive from BudgetRelease and Expenditure, Section 3.2 forbids summing stages into one figure).
- Photo storage and rights workflow for Person.photoUrl (decision D-07).
- Search index shape (Stage 11 owns Meilisearch documents; the database stays the source of truth).
