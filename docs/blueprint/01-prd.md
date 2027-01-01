# RepWatch NG: product requirements

Source for every requirement: the RepWatch source document (TeamShare document 9ff16280-f925-4bb0-a663-a08769bd57cf, "prompt.md"). Section numbers below refer to that document. Status of this document: draft for human review (see 11-decisions-register.md and the review note in README.md).

## 1. Product definition

RepWatch is a national, independent, public-facing government transparency platform. It aggregates, organises, verifies and presents public budgets, allocations, government contracts, contractors, elected officials and government-funded projects across Nigeria's federal, state and local tiers (Section 17).

Core mission (Section 17): make public spending information understandable, searchable, traceable and accessible to every Nigerian.

Four framing questions (Section 20) structure every page and record:

1. WHO governs, represents and administers my community?
2. WHERE? Which state, LGA, constituency and communities do they serve?
3. HOW MUCH? What money was budgeted, allocated, released, awarded and spent?
4. WHAT DID THEY DO? What responsibilities, projects, activities and documented results can be attributed to them?

## 2. Locked product principles

These principles are fixed by Sections 1 and 17 and apply to every later task. They are not open for redesign per task.

| ID | Principle |
| --- | --- |
| P1 | Public information is accessible without authentication. No registration wall around public records (Sections 1, 17). Accounts exist only for moderators, researchers, data administrators and verified contributors. |
| P2 | Every important financial figure carries a source and a reporting period (Section 1). |
| P3 | Money stages stay separate: proposed, approved, revised, released, committed, awarded, spent, paid and physically delivered are different figures with different meanings (Sections 1, 3.2). Never add them together as if they were separate revenue. |
| P4 | An allegation or community observation is never presented as an established fact (Section 1). |
| P5 | Corrections are traceable. History is never silently overwritten; originals are preserved and changes are audited (Sections 1, 6.4, 18). |
| P6 | Historical records remain available after officials leave office. Tenures are effective-dated, never overwritten (Section 9.4). |
| P7 | Every LGA has a dedicated page from the start, even when information is unavailable. Missing data shows an explicit information gap (Sections 1, 4.3). |
| P8 | Data is downloadable and available through a public API without a paid gate (Sections 1, 10). |
| P9 | Coverage is stated honestly. A list of records must say how many are in the dataset, which years and which institutions they cover (Section 16 closing note). |
| P10 | Every person, project, contract, institution and location has a permanent public URL (Section 20). |
| P11 | Original government records stay separate from normalised RepWatch records, so normalised data can be rebuilt without losing original evidence (Section 18). |
| P12 | Private personal data is never published: no personal phone numbers, residential addresses, exact home coordinates, real-time whereabouts or family details (Sections 12, 19.3). |

## 3. Target users

From Section 17: ordinary Nigerian citizens; journalists and media organisations; civil society organisations; researchers and academics; public policy analysts; developers and data analysts; government accountability organisations; plus authenticated staff (Section 6.1 roles).

Access model (Section 17): public records, search and downloads are free with no account; moderation and administration require authentication.

## 4. Functional requirements

Priorities use Section 16: Critical, High, Medium, Later.

| ID | Requirement | Source | Priority |
| --- | --- | --- | --- |
| FR-01 | National transparency dashboard: total approved federal budget, total documented contract awards, total FAAC allocations, tracked projects, completed projects, projects awaiting verification, each with year and source coverage | 4.2 | Critical |
| FR-02 | Nigeria explorer: hierarchy from country to federal government, 36 states plus FCT, LGAs and wards, with state and LGA profile pages (P7) | 4.3, 4.4 | Critical |
| FR-03 | Budget and allocation explorer with line level filtering by tier, state, LGA, MDA, year, category, economic classification, project code and funding source; each budget line independently linkable | 4.5 | Critical |
| FR-04 | Contract and procurement explorer with filters (contractor, government, state, LGA, MDA, amount range, date range, category, method, status, year), dedicated contract pages with procurement lifecycle, amendments and documents | 4.6 | Critical |
| FR-05 | Contractor profiles: awards received, total documented value, contracting institutions, explicit note that multiple awards are not evidence of wrongdoing | 4.6 | High |
| FR-06 | Financial lifecycle model distinguishing proposed, approved, revised, FAAC allocation, release, commitment, award, actual expenditure, payment and physical completion, with period and methodology on every calculation | 3.1, 3.2 | Critical |
| FR-07 | Source and verification system: immutable source snapshots, normalised records, three information states (officially published, independently verified, community reported), provenance on every imported record | 2.3, 18 | Critical |
| FR-08 | Government data ingestion engine: connectors for API, CSV, Excel, PDF and website sources feeding a moderator review queue before publication | 2.3 | Critical |
| FR-09 | Elected officials directory covering federal executive, federal legislature, state executive, state legislature and local government, with public profiles and accountability sections | 4.7 | High |
| FR-10 | People and representation expansion: appointed administrators and former officeholders, representation areas (senatorial district, constituencies, LGA coverage), official activities timeline limited to publicly announced engagements | 19.1 to 19.6 | Medium |
| FR-11 | Find your representatives: select state, LGA and optional ward, list the officials responsible at every level, each linking to a full profile | 19.5 | High |
| FR-12 | Project tracker with the nine statuses proposed, budgeted, procurement, awarded, ongoing, delayed, completed, abandoned, unverified; stale updates alone never mark a project abandoned | 5.1 | High |
| FR-13 | Citizen reporting: guest submissions with rate limiting and moderation, reference number, duplicate and spam checks, evidence uploads, publish only after approval, original submission preserved | 5.2 | High |
| FR-14 | Public correction requests for wrong amounts, official details, broken source links and misleading locations | 5.2, 8.5 | High |
| FR-15 | Admin data management forms for institutions, officials, contracts, projects, budgets, sources and users, with server-side validation and audit trails | 8.1 to 8.6 | High |
| FR-16 | Moderation dashboard and queue (project reports, contract corrections, budget corrections, official corrections, evidence uploads, import reviews, flagged content) with approve, reject, request more information, mark duplicate, escalate and assign actions | 6.3 | Critical |
| FR-17 | Append-only audit log for every sensitive action, with actor, action, resource, previous and new values, reason and timestamp | 6.4 | Critical |
| FR-18 | RBAC with nine roles plus geographic scopes (Nigeria, federal, state(s), LGA, ward, dataset or module), enforced server side | 6.1, 6.2 | Critical |
| FR-19 | Versioned public API under /api/v1 with pagination, filtering, sorting, consistent errors, attribution, licence info, CSV and JSON export, changelog; no API key for ordinary access | 10 | Medium |
| FR-20 | Grouped global search across locations, officials, institutions, budgets, contracts, contractors, projects and documents (Meilisearch for the first build, Section 11) | 11 | High |
| FR-21 | Analytics reports (12 listed in Section 11) and a Public Information Transparency Index that measures published information only, publishes methodology, allows challenges, and shows no score where coverage is too poor | 11 | Medium |
| FR-22 | Maps with MapLibre and PostGIS boundaries for states, LGAs and project locations; charting with Recharts | 4.2, 9.1 | High |
| FR-23 | Coverage indicators on every listing: records available, period covered, institutions represented | 16 | Critical |
| FR-24 | Security and privacy safeguards: MFA for privileged accounts, password hashing, rate limiting, CSRF protection, input validation, file scanning, signed URLs for private evidence, backups, retention policies | 12 | High |
| FR-25 | Permanent public URLs for every person, project, contract, institution and location, stable across redesigns (P10) | 20 | High |

## 5. Non-functional requirements

| ID | Requirement | Source |
| --- | --- | --- |
| NFR-01 | Public pages use server rendering and appropriate caching for SEO and performance; filters and pagination are shareable through the URL | 13 |
| NFR-02 | Modular monolith with a dedicated ingestion service first. No microservices-for-everything in the first build | 9, 9.1 |
| NFR-03 | Original source snapshots are immutable and stored separately from normalised records; normalised records can be rebuilt from snapshots | 18 |
| NFR-04 | Every table, chart and badge follows the design interaction rules: loading, empty, error and populated states; period and source on charts; explained verification badges; confirmed destructive actions | 7.7 |
| NFR-05 | Accessibility: accessible names and errors, keyboard operable controls, visible focus, mobile access to complete records (Sections 7.1, 8.6) |
| NFR-06 | Financial values use tabular numerals and consistent currency formatting, full amounts in detail views (Section 7.3) |
| NFR-07 | Audit data is append-only for application users with restricted access (Section 6.4) |
| NFR-08 | No private personal data stored in public record fields (P12; field list in 04-erd.md) |
| NFR-09 | Backups, disaster recovery and security event monitoring are part of the production shape (Section 12, detail in 10-deployment-testing.md) |
| NFR-10 | Data protection built with the Nigeria Data Protection Act in mind, including retention for private evidence uploads and guest contact emails (Sections 12, 18 open questions) |

## 6. Out of scope for the first build

- AI research assistant: Section 16 marks it Later.
- API keys as an entry gate. Keys may come later only for higher rate limits (Section 10).
- Microservices for every module (Section 9).
- Live tracking of officials. Activities are limited to publicly announced or documented engagements (Section 19.6).
- Pixel wireframes and copywriting. The UI spec defines behaviour and data needs; visual design tokens are in 03-design-tokens.md.
- Legal conclusions on licences, redistribution and NDPA retention periods. These are decisions for a human owner (11-decisions-register.md).

## 7. Launch set and roadmap

Section 14 launch set: complete administrative geography; federal procurement records; available FAAC history; federal budget records; elected officials with verified sources; a working project reporting system; a working moderation dashboard. Then expand state by state.

Phases (Section 14, planning estimates only, data work can take longer than interface work): Phase 1 foundation (3 to 4 weeks), Phase 2 financial transparency (3 to 4 weeks), Phase 3 projects and officials (3 to 4 weeks), Phase 4 data operations (3 to 4 weeks), Phase 5 intelligence and expansion (4 to 6 weeks). The 32-task breakdown maps onto these phases in 10-deployment-testing.md.

## 8. Glossary (locked vocabulary)

- Money stages: proposed budget, approved budget, revised budget, FAAC allocation, budget release, commitment, contract award, actual expenditure, payment, physical completion (Section 3.2). Never one generic amount (Section 9.4).
- Information states: OFFICIALLY_PUBLISHED, INDEPENDENTLY_VERIFIED, COMMUNITY_REPORTED (Section 2.3). Visible to readers.
- Project statuses: PROPOSED, BUDGETED, PROCUREMENT, AWARDED, ONGOING, DELAYED, COMPLETED, ABANDONED, UNVERIFIED (Section 5.1).
- Roles: the nine roles in Section 6.1, named exactly in 06-rbac-matrix.md.
- Provenance: source URL or document, publishing institution, publication date, reporting period, import date, last updated date, extraction method, verification status, original source identifier, transformation history (Section 2.3).
