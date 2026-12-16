# TutorSphere — Session 168 functional completion audit
16 December 2026 | Baseline: Session 167

## Decision
Freeze cosmetic redesigns. Complete and test the learning-first product on the existing React/Vite + Express/CommonJS + MongoDB/Mongoose architecture. No marketplace or unrelated framework migration. Do not treat the UI milestone percentage as project completion.

## Evidence and coverage
- Actual saved Session 159–167 source archives were overlaid in session order into an isolated directory. They are incremental patches, not a full repository. Session 167 App, workspace stylesheet and Toast; Session 166 landing; Session 165 API, request pool and academic workspace; Session 163 scoped learner controllers and name helper were reviewed as applicable.
- Cumulative Session 167 learning notes contain historical full and partial source, route integration instructions and recorded user verification. The latest recovered complete organization router is Session 154. The current Windows checkout, complete server package/lock files, actual installed auth router, startup source, database indexes, SMTP configuration and environment are not available for this audit. The similarly named Next.js Linen Stone design archive is NOT the Express application and was not treated as production backend source.
- 89 organization route declarations: 51 GET, 20 POST, 18 PATCH. All 89 have authenticateUser, 85 have requireTenant, 82 have explicit role checks and 8 have trusted-origin guards. The four intentionally non-tenant routes are organization creation/listing and invitation inbox/acceptance. Course listing/detail and organization detail use active tenant membership without a narrower role guard. These observations are about archived declarations only.
- 13 auth route requirements consolidated from integration history; not a recovered current auth router. 32 controller modules, 18 model references (17 recovered fenced model source blocks, Session model referenced only), 18 validator modules referenced. See API_inventory.md, route-contract.json and source_evidence.md for detail. Route count is not proof of implementation completeness.
- User Session 167 results: 88/88 checks, clean ESLint and production build; 39 modules, initial JS 290.46 KB (88.57 KB gzip), academic JS 71.16 KB (19.40 KB gzip), initial CSS 40.39 KB (9.43 KB gzip), latest build 300 ms. Vite chose port 5174 when 5173 was occupied.
- Re-executed all 88 Node checks against reconstructed incremental files in this audit. Audit checker self-tests 8/8 passed; archived organization route comparison 89 recognized, zero contract differences. Smoke harness tested with a disposable mock HTTP 401 server, 8/8 passed. No live production or MongoDB integration test performed. No new frontend build performed here; no user source or database modified.

## Feature inventory
| Area | Available implementation / evidence | Status and release gap |
|---|---|---|
| Auth | Register/login, refresh cookie rotation, logout and logout-all routes recorded; early live refresh/logout tests | Implemented; current browser cookie flows and revocation/concurrency must be revalidated. Logout-all backend exists but no current account UI action. |
| Email verification | Six-digit email OTP, resend, pending-to-active flow | Implemented; actual latest delivery/expiry/replay and legacy unverified account enrollment pending. |
| Recovery | OTP, rate limits, authVersion, transaction consuming code and revoking refresh sessions | Implemented; historical user checklist confirmation, not proof of stale JWT/concurrent reset cases. |
| Personal profiles | Private per-role fields, strict validators | Implemented; local route load historical, live persistence and privacy pending. |
| Solo and institute | Organization/membership transaction, separate private profile API | Implemented; local role/profile integration pending. |
| Membership | Invitation inbox, scoped invitation creation/acceptance, status management | Implemented; historical missing route repaired, acceptance lifecycle live test pending. |
| Courses and batches | Tenant course code; batch code, assigned tutor, capacity, schedule, status | Implemented; test status transitions, schedule conflict and capacity under concurrency. |
| Enrollment | Unique tenant/batch/student key; status changes; batch counters | Implemented; verify counters and simultaneous enrollment at capacity. |
| Guardian | Parent request, student confirmation, independent administrator review, revoke link, block old direct path | Implemented; historical screenshot proves pending visibility only (Session 152), not complete approval/revocation. |
| Attendance | Batch/date session, roster, mark/finalize and learner reports; monthly calendar | Implemented; calendar model tests passed. Test live roster, report and access revocation. |
| Assignment | Draft/publish, answer submission, grading and feedback, parent progress | Implemented; tutor grade scoped to assigned batch, admin creates/publishes. Reverify lifecycle, deadlines and eligibility. |
| Examination | Draft/schedule, paper marks, publication, own/linked-child results | Implemented; verify missing/absent/zero marks, publication constraints, tenant scope. |
| Finance | Fee templates, invoices, discount/installment terms, ledger, receipts, reports | Implemented; historical admin terms/report HTTP evidence (Sessions 101/105); current live finance regression and reconciliation pending. Recording payments is not an online payment gateway. |
| Timetable | Batch schedule and dated attendance sessions; exam schedule | Partial; no dedicated timetable/event routes in archived contract. Existing ClassSession archived unique key tenant/batch/date restricts one session per batch/day; confirm latest schema and required scheduling semantics before changing. |
| Resources | No dedicated route/model found in recorded API | Proposed missing capability; confirm local tree. Implement protected resource metadata/storage/download with explicit enrollment or linked-child authorization. |
| Notification centre | Existing UI toast messages, upcoming indicators | Partial concept only; no persistent notification endpoint/model found. Distinguish academic event notifications from UI toasts. |
| Communication | No dedicated route/model found | Optional after academic completion; clarify moderated announcement scope and privacy. |
| Public search / bookings | Reference demo excluded from working claims | Not implemented in main app; optional future product, no requirement to add for core launch. |
| Exports / analytics | Existing academic progress and fee dashboards | Partial; dedicated downloadable report/advanced trend requirements not established. |

## Security and correctness release blockers
| Priority | Finding | Action and evidence required |
|---|---|---|
| P0 | Live installed route and model drift unknown | Run functional-audit.cjs and route require checks; reconcile missing/changed guards with current file source before edits. |
| P0 | Historic npm install reported 25 advisories, including 3 critical (Session 30) | Obtain current `npm audit --omit=dev` on both packages; examine actual dependency paths, update targeted packages only, regression-test. Not a statement of current vulnerability count. |
| P0 | Guardian independence and conflict checks need end-to-end coverage | Disposable parent/student/admin/tutor accounts; before approval, after approval, after revocation; attempt unauthorized marks/attendance/publication. Confirm no writes on rejected requests. |
| P0 | Tenant/RBAC and mutable authorization races | Separate organizations with overlapping roles, suspended user/member, reassigned tutor, concurrent revoke/suspend/grade. Verify data and mutation outcomes on real transaction-capable MongoDB. Snapshot reads do not imply immediate revocation. |
| P0 | Refresh/session controls and production transport | Verify authVersion recovery invalidation, cookie rotation/replay, HTTPS and Secure cookies, exact origin, CORS credentials, secrets, browser sessions and multi-tab behavior. Archived logout-all revokes refresh sessions; ordinary access JWTs may remain valid until expiry. Decide immediate revocation policy and test before release. |
| P0 | Physical index and integrity guarantees | Inspect actual database indexes, unique keys and TTL for sessions; audit orphaned references, duplicate links, ledger/counter consistency. Back up before migrations; never auto-delete user data. |
| P0 | Production deployment / privacy | Separate staging database and secrets; minimal privilege, backup/restore drill, privacy and retention policy, restricted log access, rate limiting appropriate to deployment, body limits and monitoring. For minor learners, review legal/consent requirements before live use. |
| P1 | Account load failures and recovery | Current restore waits for both organization and invitation reads, and reloadAccount updates sequentially. Failed reads can leave an incomplete directory view. Test and fix if reproduced; don't confuse empty membership with unavailable data. |
| P1 | Legacy account lifecycle | Existing verified-email-only recovery/role grants exclude manually activated unverified users. Add secure verified-email enrollment or a documented migration, never manually bypass account checks. |
| P1 | Rate limit distribution, login abuse, logging | Review actual middleware across auth routes, distributed limit/storage if scaled, safe error logs; avoid secrets or OTPs in logs. |
| P1 | Browser accessibility and performance | Real browser and screen-reader tests, WebGL if desired, measure network/TTI rather than build duration. |

No critical exploit or corrupted live record was established from the available evidence. The historical security warnings and design limitations are release gates, not permission to blindly rewrite controllers. No application files are replaced in this audit. New static and live unauthenticated smoke tooling makes missing route guards/wiring detectable. If the local runner detects a regression, inspect the current relevant source and make a minimal tested repair before starting a new module.

## Completion roadmap and gates
1. Session 169: live core identity and tenancy verification. Start server with correct local frontend origin. Use dedicated test accounts, including separate independent admin and two tenants. Validate login, verification, recovery, profiles, invitations, role boundaries and guardian lifecycle. Reconcile route and dependency audit output. Do not print tokens or OTPs.
2. Session 170: complete academic lifecycle regression. Create disposable batch/course/enrollment; attendance create/mark/finalize/read; assignment draft/publish/submit/grade; exam schedule/mark/publish. Verify parent visibility and denied cross-tenant reads/writes, archived and suspended states. Test finance terms/payment/idempotency/receipts and reconciliation with disposable fixtures.
3. Session 171: timetable and upcoming classes. Confirm existing Batch/ClassSession semantics; decide one/multiple sessions per day, recurrence exceptions, timezone and cancellation. Build protected timetable reads from existing schedule first; only extend schema where required. Include all four roles with explicit access policy.
4. Session 172: learning resources. Define allowed file types/sizes, safe storage, authorization per download, ownership, deletion/retention and tests; no public bucket URLs. Start with minimal metadata plus controlled link/upload strategy; do not add fictitious functionality.
5. Session 173: academic notifications. Implement persistent in-app notifications and read state for deadlines, publications and guardian events. Recipient scoping and idempotency; avoid leaking marks in external messages. Email/SMS optional after delivery configuration.
6. Session 174: security hardening, data migration and operational readiness. Resolve dependency advisories, verify current cookies/origin, session invalidation, deployment secrets, indexes, backup/restore and error logging. Add CI regression and live staging E2E suite.
7. Session 175: staging release and acceptance. Repeat role/tenant scenarios against real staging storage, accessibility/performance checks, rollback drill, final sign-off. Optional tutor marketplace, chat, exports and online payments follow only if product scope requires them.

Session numbers after 169 are planning labels, not promises of work or durations. Defects found at a gate take priority over the next feature. No overall completion percentage is defensible until a release scope and live acceptance criteria are agreed.

## How to use the audit package
Merge `audit/` and `tests/` into the project root. Nothing in client/src or server is replaced. Run from project root:
```
node tests/functional-audit.cjs --self-test
node tests/functional-audit.cjs
```
The checker is intentionally static and recognizes the existing literal `router.get/post/patch(...);` declaration style; dynamically constructed or differently formatted routes may require manual review. It verifies expected handler names/guards, local file inventory, syntax, literal relative imports. It does not execute controllers or check their exports, dynamic imports, runtime middleware ordering beyond recognized declarations, or database permissions. Extra routes require manual inspection. A reported mismatch may reflect a legitimate local change; do not overwrite files based only on checker output.

Then from `server/`, with existing safe local env configuration, check route imports using `node -e "require('dotenv').config(); require('./routes/authRoutes'); require('./routes/organizationRoutes'); console.log('Routes loaded')"` and start the backend normally. Route import may initialize local environment or other module side effects; run only on development. From root in another terminal run `node tests/functional-smoke.cjs`. It uses only GET against localhost:5000 and expects 401 JSON, no credentials or writes. 401 responses do not establish authenticated authorization. On both server and client run `npm audit --omit=dev` without automatic fixes. Do not share credentials, raw token-bearing HTTP responses, environment files, database URI, or private learner data.

## Test acceptance
- 8 audit-runner self-tests (synthetic route strings).
- 89 archived organization declarations checked against extracted contract (consistency, not independent correctness proof).
- 88 existing checks re-executed successfully (10 source/UI, 12 landing, 26 cache/session, 16 calendar, 24 mocked scoped-name checks).
- 8/8 unauthenticated smoke checks against a disposable mock server (harness only).
- Local server scan, live HTTP checks, SMTP and authenticated E2E pending.
