# RepWatch NG: normalisation and verification rules

Source: Section 2.3 (Government Data Intelligence Engine, connector contract, provenance list, source-of-truth rule, three information states) and Section 18 (keep original records separate from normalised records).

## 1. Connector contract (locked interface shape)

Every source connector implements the Section 2.3 contract:

```ts
interface GovernmentDataConnector {
  sourceName: string;
  sourceType: "api" | "csv" | "excel" | "pdf" | "website";
  fetch(): Promise<unknown[]>;
  normalize(record: unknown): Promise<NormalizedGovernmentRecord[]>;
  validate(record: NormalizedGovernmentRecord): Promise<ValidationResult>;
}
```

fetch returns raw records only. normalize maps one raw record to zero or more normalised records plus their field-level provenance. validate checks a normalised record against the rules in section 4 and returns pass, or the list of failures. No connector writes normalised rows directly: the import service writes SourceRecord first, then calls normalize and validate, then applies the rules below.

## 2. Provenance (mandatory, Section 2.3 list)

Every imported record preserves: original source URL, original document (S3 key), publishing institution, publication date, reporting period, date imported, last updated date, extraction method, verification status, original source identifier, transformation history. In the schema these live on SourceRecord (sourceUrl, documentKey, publishingInstitution, publicationDate, reportingPeriodStart and reportingPeriodEnd, importedAt, updatedAt, extractionMethod, verificationStatus, originalSourceId, transformationHistory) and the normalised row points back with sourceRecordId.

## 3. Immutable snapshots and auditable corrections (source-of-truth rule)

- SourceRecord rows and their S3 objects are never edited. A changed government document creates a new SourceRecord; normalised rows are rebuilt or superseded, and the old rows remain reachable through history.
- A moderator never edits a published figure in place. The Section 2.3 example applies directly: a ₦500 million contract does not become ₦700 million silently. The change arrives as a Correction, a moderator approves it, and the approval writes the new value as a new normalised version plus Verification and AuditLog rows (previous value, new value, actor, reason).
- Normalised records can be rebuilt from snapshots alone (Section 18): deleting normalised rows and re-running normalize over stored SourceRecords reproduces them, transformationHistory included.

## 4. Normalisation rules

1. Money stays in its stage. Mapping tables name the exact target field (for example approvedAmount on BudgetLine, awardAmount on Contract, faacAmount on Allocation). Unmapped money-like source fields land in transformationHistory for review, never in a generic amount bucket.
2. Currency defaults to NGN; any other currency is stored with its code and never converted silently.
3. Dates normalise to ISO dates with the reporting period kept separate from publication and import dates.
4. Geography matching is by key, not by hope: states, LGAs and wards match the Stage 2 seed by slug and code; a name-only match is a candidate for review, not a write. LGA Portal and similar secondary sources match by state plus slug (07-connectors.md 1.4).
5. Institution matching (MDA names and codes): code match first, then exact name match within the same tier, then a review candidate. Fuzzy matches never auto-apply.
6. People matching: officials and contractors match by source identifier first (for example OCID party ids, NASS or INEC ids where published), then exact normalised name plus office or constituency context. Possible duplicates go to the data-quality queue.
7. Slugs come from the slug utility (common/utilities) and are unique per 04-erd.md; collisions get a numeric suffix recorded in transformationHistory, and published slugs never change afterwards.
8. Tenures and affiliations are effective-dated. A new tenure closes the previous CURRENT tenure for that office with an end date; it never overwrites the person row.
9. OCDS mapping (BPP and state portals): release packages map to Tender and Contract with ocid preserved; the raw package stays on the SourceRecord.
10. Every transformation appends an entry to transformationHistory (rule name, source field, target field, actor or job id, timestamp), so any normalised value can be traced back to its raw field.

## 5. Validation and conflict rules

A normalised record fails validation, and is held out of publication, when any of these apply: missing sourceRecordId or provenance fields; money figure without currency or with negative value where the stage forbids it; approved amount present but budget year missing; allocation without exactly one recipient (state xor LGA); contract award without procuring entity; project without funding institution or without at least one location after mapping; tenure with end before start; duplicated natural key with different money values (for example same OCID, different award amount).

Conflicts never resolve by overwrite. The incoming record and the existing record both stay; a data-quality or moderation queue item shows both values, both sources and both snapshots, and a human picks the resolution. Duplicate candidates (same project, contract or person from two sources) follow the same path: link as duplicates only after review (duplicateOfId for reports, data-quality resolution for records).

## 6. Verification states (locked vocabulary)

| State | Meaning (Section 2.3) | Typical origin |
| --- | --- | --- |
| OFFICIALLY_PUBLISHED | Found in an identifiable government publication | BPP, Budget Office, NBS, gazetted official lists |
| INDEPENDENTLY_VERIFIED | Checked against additional credible evidence | moderator verification with a second source, inspection evidence |
| COMMUNITY_REPORTED | Submitted by a member of the public but not independently verified | citizen reports, Tracka or ConsTrack imports until checked |

Rules: the state is visible to readers on every record and explained by the verification badge (Section 7.7). State changes happen only through the moderation or data-admin flow and always write a Verification history row with previous status, new status, actor, reason and supporting source. Community-submitted evidence starts at COMMUNITY_REPORTED and is promoted only after review. An allegation in a description field never raises a record above COMMUNITY_REPORTED by itself.

## 7. Pipeline order (Section 2.3 diagram, binding)

Government sources, acquisition layer (API connectors, PDF Excel CSV importers, web collectors, manual moderator uploads), raw data storage, parsing and extraction, normalisation engine, duplicate detection, validation and matching, moderator review queue, approved public database, then public API, public website, analytics and search. Nothing reaches the public database without passing validation, and nothing flagged passes without the review queue.
