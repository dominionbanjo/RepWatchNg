# RepWatch NG: RBAC permission matrix

Source: Section 6.1 (nine roles), Section 6.2 (geographic permissions), Section 6.3 (moderation actions), Section 6.4 (audit). Enforcement is server side in three layers: role permission, geographic scope, and resource rules (for example no self-approval). The matrix below is the contract the Stage 3 auth task implements and tests.

Legend: yes = allowed by role (still subject to geographic scope where a scope applies), no = denied by role, scope = allowed only inside the assigned geographic or dataset scope.

## 1. Roles (Section 6.1, verbatim duties)

| Role | Core duties from the source |
| --- | --- |
| Super Administrator | Full platform control: all users, roles and permissions; integrations and data sources; platform-wide settings; approve or reverse critical moderation decisions; audit logs and security settings |
| Platform Administrator | Platform operations: users and moderators; content and categories; data import jobs; public platform content; platform analytics |
| Data Administrator | Data operations: configure connectors; import datasets; map and normalise records; resolve duplicates; data quality and source health |
| Verification Moderator | Review citizen reports; verify projects and contract evidence; approve or reject corrections; request documentation; publish verified status changes |
| Regional Moderator | Assigned states or LGAs only: review local submissions; verify local project reports; suggest official and project corrections; cannot change global configuration |
| Research Analyst | Analytics access; create reports and comparisons; export permitted datasets; research annotations; cannot approve own submissions |
| Content Editor | News and explanatory articles; educational content; FAQs and public notices |
| Public Contributor | Signed-in limited submission: project observations, correction suggestions, supporting documents, track reference numbers |
| Public Visitor | Anonymous: browse and search all published records; download public datasets; submit permitted guest reports |

## 2. Capability matrix

| Capability | Super Admin | Platform Admin | Data Admin | Verification Mod | Regional Mod | Research Analyst | Content Editor | Contributor | Visitor |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Read published public records and API | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| Submit guest project report or correction | yes | yes | yes | yes | yes | yes | yes | yes | yes |
| Submit tracked report as signed-in contributor | yes | yes | yes | yes | yes | yes | yes | yes | no (guest flow instead) |
| Track own submission status by reference | yes | yes | yes | yes | yes | yes | yes | yes | yes (by reference, no account) |
| Create and edit users | yes | yes, moderators and non-admin staff only | no | no | no | no | no | no | no |
| Assign roles and permissions | yes | no (proposes, Super Admin confirms) | no | no | no | no | no | no | no |
| Assign geographic scopes | yes | scope-assignment for moderators, no new administrators | no | no | no | no | no | no | no |
| Platform settings and global configuration | yes | no | no | no | no | no | no | no | no |
| Configure integrations and data sources | yes | no | yes | no | no | no | no | no | no |
| Run and manage import jobs | yes | yes | yes | no | no | no | no | no | no |
| Map and normalise records, resolve duplicates | yes | no | yes | scope (project evidence) | scope (local projects) | no | no | no | no |
| Moderate queue: approve, reject (Section 6.3 actions) | yes, including reverse critical decisions | no (operational view only) | no | yes, all queues in scope | scope only: assigned state or LGAs, local queues | no | no | no | no |
| Request more information, mark duplicate, escalate, assign | yes | assign only | assign to data queue | yes | scope only | no | no | no | no |
| Approve own submission | no | no | no | no | no | no (explicit source rule) | no | no | no |
| Publish verification status changes | yes | no | no | yes | scope (local projects and reports) | no | no | no | no |
| Suggest official or project corrections (draft, not approve) | yes | yes | yes | yes | yes, local only | yes (as annotation) | no | yes (as correction request) | yes (guest correction) |
| Admin CRUD: geography, institutions, officials, budgets, allocations, contracts, projects | yes | yes for content-facing records | yes for data records (budgets, contracts, allocations, sources) | no (verify only) | scope: local officials and projects, suggest corrections rather than direct publish | no | institutions display content only | no | no |
| Publish articles, FAQs, notices, methodology pages | yes | yes | no | no | no | contribute drafts (annotations), publish no | yes | no | no |
| Analytics and exports | yes | yes (platform analytics) | yes (data exports for operations) | scope (verification stats) | scope (local stats) | yes (permitted datasets) | no | no | public downloads only |
| View audit logs | yes | yes | no | own actions only | own actions only | no | no | no | no |
| Security settings, MFA policy, session management | yes | no | no | no | no | no | no | no | no |

## 3. Geographic scopes (Section 6.2)

Scopes are assignable per user (and optionally per role grant) as GeographicScope rows: NATIONWIDE (entire Nigeria), FEDERAL (federal institutions and federal data), one or more STATE, individual LGA, WARD, DATASET (named dataset such as FAAC allocations), MODULE (named module such as budgets). A Regional Moderator example from the source: assigned Abia State with Aba North, Aba South and Osisioma LGAs; can review reports, verify local projects, suggest corrections and review LGA officials there.

Hard denials (locked):

1. Regional Moderator cannot approve federal data, manage other states, create administrators, or modify source configurations (Section 6.2 example, stated as general rules).
2. Regional Moderator cannot change global configuration (Section 6.1).
3. Research Analyst cannot approve their own submissions (Section 6.1, applied to every role in this blueprint).
4. Public Visitor is read-only plus guest reports and corrections; no admin surface is reachable without a staff session.
5. Public Contributor can submit and track only; contributor submissions enter the same moderation queue as guest submissions.
6. No role, including Super Administrator workflows in the UI, edits a published figure silently: corrections go through Correction plus Verification plus AuditLog (Section 6.4).

## 4. Moderation workflow binding (Section 6.3)

Queue tabs: project reports, contract corrections, budget corrections, official information corrections, evidence uploads, data import reviews, flagged content. Actions: approve, reject, request more information, mark duplicate, escalate, assign. Every action writes a ModerationAction row and, where a record changes, an AuditLog row with previous and new values (Section 6.4 fields: actorId, action, resourceType, resourceId, previousValue, newValue, reason, ipAddress, createdAt). Destructive actions require confirmation in the UI (Section 7.7).

## 5. Permission keys (seed list for Stage 3)

public:read, submissions:create, submissions:track, users:manage, users:manage_moderators, roles:assign, permissions:manage, scopes:assign, settings:manage, sources:configure, sources:view_health, imports:run, imports:manage, data:normalize, duplicates:resolve, moderation:review, moderation:approve, moderation:approve_critical, moderation:reverse_critical, moderation:assign, verification:publish, corrections:suggest, records:manage_data, records:manage_platform, content:publish, analytics:view, analytics:export, audit:view, audit:view_own, security:manage. The Stage 3 task seeds Role and Permission rows from this list and the matrix above, and adds RBAC tests per capability cell.
