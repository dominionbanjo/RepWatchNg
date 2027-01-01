# RepWatch NG: page-by-page UI specification

Covers every Section 13 route and Section 4 surface. Behaviour and data needs only; visual tokens live in 03-design-tokens.md. Global rules from Section 7.7 apply to every page: filters update the URL, every table has loading, empty, error and populated states, every chart shows period and source, every verification badge has an explanation, statistics link to the corresponding filtered records.

Role visibility key: VIS = public visitor (no account), CON = public contributor, plus staff roles from 06-rbac-matrix.md. "Staff" below means any authenticated role with the matching permission; moderation pages additionally require the geographic scope to match.

## Public pages

### / (homepage national transparency dashboard, Sections 4.1, 4.2)

- Purpose: answer "what is happening with public money in Nigeria?" immediately.
- Sections: A national overview stats (approved federal budget, documented contract awards, total FAAC, tracked projects, completed, awaiting verification; each stat shows year and source coverage and links to filtered records). B Explore Nigeria map (select state, view LGAs, select LGA, view profile). C Recently awarded contracts (title, institution, contractor, value, award date, location, verification status). D Project feed near communities (filter by state, LGA, category, year, status). E Accountability insights (highest capital execution states, largest FAAC LGAs, ministries by award value, projects without updates, contractors with multiple awards; comparisons must account for period and coverage).
- Data: GET /api/v1/statistics, /contracts, /projects, /allocations (aggregates).
- States: skeleton stats while loading; coverage notice when a dataset is empty ("no records published yet for this period"); error banner with retry, page shell stays usable.
- Visibility: VIS.

### /explore, /explore/states/[state], /explore/states/[state]/lgas/[lga] (Sections 4.3, 4.4)

- Purpose: Nigeria explorer and state/LGA profiles. Hierarchy Nigeria, federal government, 36 states plus FCT, LGAs, wards.
- State page: overview, governor and administration, budgets by year, implementation, FAAC history, procurement, projects, ministries and agencies, assembly representatives, all LGAs, historical administrations.
- LGA page: profile and boundary, state affiliation, council leadership (current and former), monthly FAAC allocations (time series chart plus downloadable table), annual budgets, revenue and expenditure where available, procurement and contracts, projects and locations, ward information, citizen observations. Tabs: Overview, Allocations, Budgets, Contracts, Projects, Leadership, Documents, Public reports.
- Data: GET /api/v1/states/:id, /lgas/:id, /allocations?lga=, /budgets, /contracts, /projects, /officials scoped by location.
- States: every one of the 774 LGAs renders even with no data, showing an explicit "information not yet published" gap panel per empty tab (P7). Boundary missing shows a text hierarchy fallback.
- Visibility: VIS.

### /budgets and /budgets/[budgetId], /allocations (Section 4.5)

- Purpose: budget and allocation explorer with line level detail.
- Filters: tier, state, LGA, MDA, year, category (health, education, infrastructure, roads and transportation, agriculture, security, water and sanitation, housing, energy, administration, social development), economic classification, project code, funding source. Filter state lives in the URL.
- Budget line view: item, MDA, year, original, revised, released, actual expenditure (separate labelled figures, never summed), description, location, budget code, source document. Independently linkable.
- Data: GET /api/v1/budgets, /budget-lines, /allocations.
- States: empty filter results with "clear filters" action; money stage definitions in tooltips.
- Visibility: VIS.

### /contracts and /contracts/[contractId], /contractors/[contractorId] (Section 4.6)

- Purpose: contract explorer, contract detail, contractor profile.
- Filters: contractor name, contracting government, state, LGA, ministry or agency, award amount range, award date range, category, method, status, year.
- Contract detail: title, verification badge, award value (large, tabular numerals), procuring entity, contractor, location, award year, method, duration if documented, OCID or source identifier, lifecycle steps planning to implementation with undocumented stages marked unavailable, amendments, payments when available, related projects, original documents, public reports. Coverage note per P9.
- Contractor profile: awards received, total documented value, contracting institutions, standard note that several contracts are not evidence of wrongdoing.
- Data: GET /api/v1/contracts, /contracts/:id, /contractors.
- Visibility: VIS.

### /officials and /officials/[officialId], /institutions/[institutionId] (Sections 4.7, 19)

- Purpose: officials directory and profiles; institution profiles.
- Profiles: full name, portrait if available, position, party, state, constituency or district, term start and end, current or former status, election info, previous offices (multiple historical tenures), representation fields (senatorial district, federal and state constituency, LGA coverage, official office location; hometown kept as a separate field), accountability section (associated projects, budget records, bills and motions, commitments, documented progress, statements).
- Hard rule: never label the total value of associated projects as a personal allocation. Sponsor, budget owner and implementing agency are shown as separate roles.
- Data: GET /api/v1/officials, /officials/:id, /institutions.
- States: former officeholders stay listed with former status; missing photo or biography shows a neutral placeholder, not a broken image.
- Visibility: VIS.

### /find-representatives (Section 19.5)

- Purpose: who represents me. Selectors: state, LGA, optional ward, loaded from the geography hierarchy.
- Result groups in order: president and vice president, governor and deputy governor, senator, House of Representatives member, state assembly member, LGA chairman, ward councillor, relevant appointed administrators. Each result links to the full profile.
- Data: GET /api/v1/officials with location filters.
- States: if a level has no verified record, show "no verified record published yet" for that slot instead of omitting it.
- Visibility: VIS.

### /projects and /projects/[projectId] (Sections 5.1, 4.2 D)

- Purpose: project tracker. Filters: state, LGA, category, year, status (the nine statuses from Section 5.1).
- Detail: lifecycle status with evidence basis, locations (multiple allowed), funding institution, implementing agency, contractor and contract links, budget and contract amounts as separate labelled figures, evidence timeline, map of locations.
- Data: GET /api/v1/projects, /projects/:id.
- Visibility: VIS.

### /analytics, /reports, /search, /about, /methodology, /data-sources, /api-docs (Sections 11, 13)

- Analytics: the 12 reports from Section 11, each stating period, source and coverage; Transparency Index page states it measures published information only, links methodology, and offers a challenge route; no score when coverage is too poor.
- Search: grouped results (locations, officials, institutions, budgets, contracts, contractors, projects, documents) from global search; query in URL.
- Data-sources: published sources list with publisher, coverage period and licence note (GET /api/v1/sources).
- Api-docs: OpenAPI view plus rate limit, attribution and licence policies.
- Visibility: VIS. Methodology edits: Content Editor and above (staff only).

## Contribution pages (authenticated not required)

### /report-project (Section 5.2)

- Form: project name, state, LGA, observation type (ongoing, appears completed, work stopped, no evidence at stated location, other), description, evidence uploads (images, video, documents), optional contact email, consent and privacy notice.
- On submit: reference number shown, submission saved as pending, duplicate and spam checks run, queued for moderation, publish only after approval. Reference lookup at /submission/[reference].
- States: validation preserves entered values; upload progress and file type errors inline; rate limit message when throttled.
- Visibility: VIS (guest) and CON.

### /report-correction (Sections 5.2, 8.5)

- Form: record type, record reference, field in error, existing value, suggested correction, explanation, supporting source URL, supporting documents, optional contact.
- Visibility: VIS and CON.

### /submission/[reference]

- Shows submission status (pending, in review, published, rejected with reason category) without exposing private contact data. VIS and CON (own submissions).

## Auth pages

/login, /forgot-password, /reset-password (Section 13). Staff only. MFA enrolment prompt for privileged roles after first login (Section 12). No public registration wall is built for public records (P1); staff accounts are created by administrators (Section 8.1).

## Admin pages (staff session required, permission and scope checked server side)

All routes under /admin (Section 13): dashboard, users, roles, permissions, geography, officials, institutions, budgets, allocations, contracts, contractors, projects, data-sources, data-imports, verification, moderation, analytics, audit-logs, settings.

- Dashboard widgets (Section 6.3): pending submissions, reports awaiting verification, contracts awaiting review, imports with errors, sources needing attention, unresolved duplicates, recently approved updates, moderator activity. Widgets respect the viewer's geographic scope.
- Moderation queue (Section 6.3): 7 tabs (project reports, contract corrections, budget corrections, official information corrections, evidence uploads, data import reviews, flagged content). Review item shows submitted info, existing record, proposed changes, source documents, evidence, submitter where available, moderation history, conflict warning. Actions: approve, reject, request more information, mark duplicate, escalate, assign. Destructive actions confirm (Section 7.7). A reviewer cannot approve their own submission (Section 6.1 analyst rule, applied generally).
- Data forms (Section 8): create and edit users, assign role and geographic scope, institutions, officials, contracts, projects, sources and API connectors, category management. Long forms autosave (moderator forms), validation errors accessible and value-preserving (Section 8.6).
- Audit logs page: append-only list, restricted to Super Administrator and Platform Administrator (Section 6.4).
- Visibility: per 06-rbac-matrix.md. Regional Moderator sees only assigned states or LGAs and dataset scopes.
