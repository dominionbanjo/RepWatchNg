# RepWatch NG: form schemas and moderation workflows

Source: Section 8 (forms 8.1 to 8.6), Section 5.2 (citizen reporting), Section 6.3 (moderator dashboard), Section 6.4 (audit log). All schemas are Zod-first and shared through packages/shared so the same rules validate in the browser and on the server (Section 8.6 server-side validation). Field lists below name the schema fields and the key rules; exact Zod code lands with the owning Stage 3 to 10 tasks.

## 1. Engineering standards (Section 8.6, locked)

React Hook Form plus Zod, reusable form field components, server-side validation always, file type and size restrictions, malware scanning for uploads, duplicate checks, conditional field validation, autosave for lengthy moderator forms, accessible error messages, unsaved-change warnings, values preserved on validation failure (Sections 7.7, 8.6).

Evidence upload defaults (to confirm as decision D-10): images (jpg, png, webp) up to 10 MB each, video up to 50 MB, documents (pdf) up to 25 MB, maximum 10 files per submission. Private evidence goes to the evidence bucket behind signed URLs; scans gate publication (ReportAttachment.scanStatus).

## 2. Public forms

### 2.1 Citizen project report (Sections 5.2, 8.5 family)

Fields: projectName (required, max 200), stateId (required, must exist), lgaId (required, must belong to state), observationKind (enum: construction ongoing, project appears completed, work appears to have stopped, no evidence at the stated location, other), description (required, min 20 chars), evidenceFiles (optional, rules above), contactEmail (optional, email format, stored privately, never published), consent checkbox (required true).

Server flow: rate limit by IP, spam and duplicate checks (same project plus same observation kind plus near-identical description inside 7 days flags a duplicate candidate), reference number generated, saved as PENDING_REVIEW, queued for moderation, published only after approval, original submission and moderation history preserved.

### 2.2 Correction request (Section 8.5)

Fields: recordType (enum of public record types), recordId or reference (must resolve), fieldName (must be a correctable field for that record type), existingValue (server-filled from the record, shown read-only), suggestedCorrection (required), explanation (required, min 20), supportingSourceUrl (optional URL), supportingDocuments (optional uploads), contactEmail (optional).

Approval applies the correction as a new verified version with Verification and AuditLog rows (08 section 3). The existing value stays in history.

## 3. Administrative forms (Section 8.1 catalogue)

| Form | Schema fields (summary) | Permission |
| --- | --- | --- |
| Create and edit user, assign role, assign geographic scope | name, email (unique), roleId, scopes array (scopeType plus state, lga, ward, dataset or module per type, conditional validation), isActive | users:manage, scopes:assign |
| Create government institution | name, slug (auto, editable before publish), typeId, tier, parent institution, state, lga (conditional on tier) | records:manage_data or records:manage_platform by tier |
| Create and update official | fullName, photograph (upload or URL), officeId, tier, partyId, state, senatorial district, federal constituency, state constituency, lga, ward, termStart, termEnd (optional, after start), electionYear, currentStatus derived from tenure, biography, officialProfileUrl, evidence references (sourceRecordId list) | records manage, regional scope for local officials |
| Import budget, import contract dataset | sourceId, file or connector run selection, mapping profile, dry-run flag (validate and report without writing) | imports:run |
| Create and edit contract | title, procuring entity, contractor (existing or create inline), tender link, awardAmount plus currency (stage-labelled, never generic), awardDate, method, category, lifecycleStage, ocid, state, lga, ward, source reference | records:manage_data |
| Create and update project | title, description, category, tier, funding institution, implementing MDA, sponsoring official (optional, needs evidence), state, lga, ward, address or coordinates label, multiple locations list, budget year, budget amount (budget stage), contract amount (award stage, separate field with stage label), contractor, contract reference, start date, expected completion, actual completion, current status (9 values), source document, evidence attachments | records manage per tier and scope |
| Create data source, configure API connector | per 09 section 4 below | sources:configure |
| Create verification request | subject record, assignee, reason, due context | moderation:assign |
| Publish report (analytical content) | title, summary, body, related records, methodology note, coverage statement | content:publish |
| Create category | name, slug, family (project category, budget category, institution type) | Platform Administrator |

### 3.1 Project creation form field notes (Section 8.3)

Budget amount and contract amount are separate labelled inputs bound to the budget and award stages; the form warns when a user tries to enter one figure for both. Locations are a repeatable list (state required per row, LGA, ward, constituency optional), enforcing the multi-location rule. Sponsoring official requires an evidence source before submit.

### 3.2 Official management form notes (Section 8.4)

Multiple historical office records per person are supported by design: the form edits tenures, not a single current office field. Representation fields (senatorial district, federal constituency, state constituency, LGA, ward) are distinct inputs. Photograph rights are decision D-07; until then the photo field accepts only sourced uploads with a sourceRecordId.

## 4. Data-source configuration form (Section 8.2)

Fields: sourceName, sourceType (API, CSV, Excel, PDF, website), sourceUrl, governmentTier, dataCategory, collectionFrequency, connectorKey (from the registered connector list), licenceNote (required before activation), notes. Credential fields for API connectors are write-only secrets held in environment or encrypted config; they are never rendered back into the form.

## 5. Moderation workflow (Sections 6.3, 6.4)

Queue tabs: project reports, contract corrections, budget corrections, official information corrections, evidence uploads, data import reviews, flagged content. Review item contents: submitted information, existing published record, proposed changes (field level diff), source documents, uploaded evidence, submitter information where available, previous moderation history, conflict-of-interest warning where the reviewer is connected to the record.

Actions and effects:

| Action | Effect |
| --- | --- |
| Approve | record or report published or updated; Verification row if status changes; AuditLog row; submitter notified where contact exists |
| Reject | status rejected with reason category; record unchanged; AuditLog row |
| Request more information | status MORE_INFO_REQUESTED; submitter can add evidence against the same reference |
| Mark as duplicate | links to the surviving report or record (duplicateOfId); AuditLog row |
| Escalate | moves to Verification Moderator or Super Administrator queue with reason |
| Assign | sets assignee within scope; AuditLog row |

Verification workflow: evidence check, source check, second-source check for INDEPENDENTLY_VERIFIED, then publish the status change. Regional Moderators work only their assigned scopes (06-rbac-matrix.md hard denials). No reviewer approves their own submission.

## 6. Audit log fields (Section 6.4, verbatim interface)

actorId, action, resourceType, resourceId, previousValue, newValue, reason, ipAddress, createdAt. Append-only for application users, restricted access, tamper-resistant storage. Every moderation action, verification change, permission change and correction approval writes one row.
