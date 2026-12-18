# RepWatch NG: connector specifications

Source: Section 2.1 (initial data sources), Section 2.2 (data availability matrix), Section 2.3 (connector contract and ingestion architecture). Every connector implements the GovernmentDataConnector contract in 08-normalisation-verification.md.

Licence gate (locked, Section 2.1 warning): sources do not form one unified API. No connector is built until its licence, terms, update schedule and redistribution rights are checked and recorded in DataSource.licenceNote. Where redistribution is not permitted, RepWatch stores the snapshot for internal normalisation only where the terms allow it and otherwise links to the official document (Section 12 copyright rule). Availability below is a plan, not a verified fact about any live endpoint.

## 1. Per-source specifications

### 1.1 Bureau of Public Procurement (BPP), NOCOPO. High priority

- Covers: federal procurement and contract records, contracting entities, suppliers, tendering, award, contract and implementation information in OCDS form (Section 2.1 item 1).
- Collection method (Section 2.2): OCDS downloads (JSON, CSV, Excel as published).
- Connector: sourceType downloads, extractionMethod API for JSON endpoints where offered else CSV_IMPORT or EXCEL_IMPORT; connectorKey bpp-nocopo. Maps OCDS releases to Tender, Contract, Contractor, ContractAmendment and ContractPayment where payments are published.
- Cadence: weekly poll for new packages once the download index is confirmed; exact cadence is a decision-register item (D-03) because the source update schedule is unverified.
- Snapshot: every download stored immutable in repwatch-source-documents with sha256 before parsing (Object store rule, Section 18).
- Dedup and validation: OCID plus source originalSourceId is the natural key; award amount, dates and parties validated, conflicts queued (rules in 08).
- Failure handling: failed download keeps the previous good snapshot, job marked PARTIAL or FAILED with errorSummary, source health flagged in data-quality queue.

### 1.2 Budget Office of the Federation. High priority

- Covers: federal appropriation acts, budget line items, ministry and agency budgets, quarterly budget implementation reports, capital and recurrent expenditure (Section 2.1 item 2).
- Collection method (Section 2.2): PDF, Excel, CSV documents.
- Connector: extractionMethod PDF_EXTRACTION for PDFs and EXCEL_IMPORT or CSV_IMPORT for spreadsheets; connectorKey budget-office. Maps to Budget (proposed, approved, revised) and BudgetLine, then BudgetRelease and Expenditure from implementation reports.
- Cadence: per publication (appropriation act yearly, implementation reports quarterly); schedule-driven poll of the publications pages, human-confirmed download list until the index is stable.
- Normalisation risk: line item codes and MDA names differ per year; institution matching is a normalisation table task, never silent fuzzy writes (see 08).
- Failure handling: unparseable document still snapshots; job PARTIAL with page-level extraction errors queued for Data Administrator.

### 1.3 National Bureau of Statistics (NBS). High priority

- Covers: FAAC allocation publications, state and local government financial statistics, economic and demographic statistics (Section 2.1 item 3).
- Collection method (Section 2.2): reports, API where available. The matrix does not promise an API, so the connector is document-first with an API mode only after verification (decision D-03).
- Connector: extractionMethod PDF_EXTRACTION, EXCEL_IMPORT or API; connectorKey nbs. Maps FAAC tables to Allocation rows per state and LGA with reporting period.
- Cadence: monthly for FAAC publications once confirmed.

### 1.4 Local Governance Accountability Portal. High priority

- Covers: 774 LGA profiles, historical FAAC allocations, LGA officials, council information (Section 2.1 item 4).
- Collection method (Section 2.2): structured data or downloads.
- Connector: extractionMethod API or CSV_IMPORT depending on what the licence check finds; connectorKey lga-portal. Maps to Lga profile enrichment, Allocation history and officials as COMMUNITY_REPORTED until cross-checked against an official source, because the portal is a secondary aggregator, not the publishing government.
- Dedup: LGA matching by state plus slug against the geography seed (Stage 2), never by name alone.

### 1.5 Tracka. (Section 2.1 item 5)

- Covers: constituency project information, budget breakdowns, monitoring reports, implementation and non-implementation evidence.
- Collection method (Section 2.2): data import.
- Connector: extractionMethod CSV_IMPORT or EXCEL_IMPORT (document archive import); connectorKey tracka. Maps to Project and ProjectEvidence with COMMUNITY_REPORTED or INDEPENDENTLY_VERIFIED only after moderator checks; Tracka remains the credited source on the SourceRecord.

### 1.6 Open Contracting Partnership

- Covers: OCDS standard, procurement data structures, registry of published OCDS data (Section 2.1 item 6).
- Role: reference and discovery source for OCDS packages (including BPP packages) rather than a primary record source. Connector, if built, is read-only discovery: fetch package metadata, then fetch the publisher package through its own connector. No republication decision until licence check (D-03).

### 1.7 Open Admin Data Nigeria

- Covers: 37 state-level records (36 states plus FCT), 774 LGA records, 8,799 ward records, geographic hierarchy (Section 2.1 item 7).
- Collection method: API (the source document links an API endpoint).
- Connector: extractionMethod API; connectorKey open-admin-data. Maps to Country, State, Lga and Ward seed rows in Stage 2. Boundary geometry is not in this source per the document, so boundaries stay a separate loading job with a licence decision (D-04).
- Cadence: one-time seed plus change poll; geography changes are rare and always reviewed because every downstream record joins on these rows.

### 1.8 Secondary sources named in Section 2.1

- Federal Ministry of Finance: fiscal publications and federation revenue. Document import candidate for Allocation cross-checks (PDF or Excel).
- Enugu e-Procurement: state-level OCDS procurement example. Pattern source for state connectors (Section 2.2 state contracts row): OCDS where published, scraping only where permitted.
- ConsTrack: citizen-led project monitoring. Same handling as Tracka: Project and evidence import with source credit, COMMUNITY_REPORTED until verified.

### 1.9 Matrix rows without a named Section 2.1 source (Section 2.2)

State budgets (individual state portals, PDF, Excel or API), state contracts (state procurement portals), LGA budgets (LGA financial documents, manual or automated extraction), constituency projects (budget documents or Tracka), elected officials (INEC, NASS, state records, structured import with verification), project completion (citizen submissions and inspections, Section 5.2 flow). Each lands as its own connector spec amendment before build; the state-by-state expansion task owns the per-state formats because they vary (breakdown plan unknowns).

## 2. Shared connector behaviour

- Snapshot first, parse second: raw bytes land in repwatch-source-documents (or the evidence bucket for citizen files) with sha256 before any normalisation runs.
- Every run is an ImportJob with counts fetched, created, updated, failed and an error summary; status PARTIAL never silently drops failures.
- Connector credentials, where an API needs them, live in environment or connector configuration managed by Data Administrator, never in code or in the repo.
- Robots, rate limits and terms of each publisher are honoured by the fetcher; website collection is the last resort in the Section 2.3 pipeline order, behind APIs and downloads.
- Scheduled collection runs through the scheduled-collection queue; PDF-heavy sources through pdf-extraction; validation through data-validation (queue names owned by packages/shared).
