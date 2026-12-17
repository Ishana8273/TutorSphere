# Session 172 — Academic notifications and announcements

## Baseline evidence and recovered sources

Archived Session 171 ZIP and its cumulative notes were already materialized
in the working directory. Inspected Session 168 route inventory and contracts;
Session 171 runner, role and tenant checks, ordinary and isolated server start;
historical model/controller source (Assignment, Submission, ClassSession,
Examination, Membership, ParentStudentLink, GuardianRequest, Enrollment, Batch,
User/accountScope, attendance/grade/result publication); Session 165 API
workspaceRead/workspaceWrite and scope invalidation; Session 167's complete App.jsx.
The archived App was extracted verbatim as install/App.baseline.jsx and the
installer generated install/App.session172.jsx. The actual current local
checkout was not supplied, so anchor-checked installation protects unknown
local changes. No full source replacement of server files or academic/finance
controllers is required.

Previously user-confirmed: Session 170 63/63 live academic groups on isolated
170b; Session 171 62/62 live finance groups on isolated 171a, including five
real OTP registrations, payment race 201/409, duplicate payment replay, invoice
ledger reconciliation, same-tenant and cross-tenant ownership, guardian
suspension/revocation, archived batch reporting. Across these two completed
runs, 125 groups passed (overlap in bootstrap, not 125 unique features). The
dedicated Session 169 remaining auth/security coverage is still separate.

## Architecture / transaction decision

Use a **read-time transactional projection** rather than adding notification
side effects to existing academic write controllers. The existing transactional
publication/finalization/grade records are durable source events; feed queries
and current authorization execute inside one MongoDB snapshot transaction.
A committed academic operation becomes visible on the next fresh feed
request; failed or uncommitted mutations do not produce a notification.
Stable SHA-256 event keys derive from tenant, member, role, kind, source ID
and variant. Identical retry does not create duplicate feed entries.

Notification collection persists read acknowledgements (no academic text or
student IDs in the notification payload); unique role/member/event index
and 60-day TTL. Announcement collection stores plain text, current-audience
rule, author and idempotency UUID; unique per organization/author/request.
NotificationPreference collection stores five optional category switches,
unique organization/member/role. Guardian connection events are mandatory
and not part of the optional preference schema. All notification-specific
writes use snapshot transactions and server-owned actor context. Announcement
publish replays identical keys; changed input returns 409. Archive is
idempotent and hides the announcement for recipients. No new dependencies.

This is deliberately NOT an outbox inserted atomically by the academic
transaction, an immutable event history, a push notification worker or email/
SMS service. State-derived notices (e.g. pending guardian request, new tutor
submission, upcoming assignment reminder) disappear or change when the
source state changes. All notices are limited to the most recent 30 days and
100 visible rows; per-source cap may truncate, and 'limited' is explicit.
20 per page, unread count exact within that retained visible set, not an
all-history total. Mark all acknowledges the current retained feed.
Guardian read permission is checked on every fresh snapshot (active role,
current membership and account, email verification, active exact-tenant link,
eligible child). A concurrent revocation already in progress can race an
in-flight snapshot, not eliminate a response already authorized; subsequent
reads remove the protected activity. No scores, answers, marks, child names,
source IDs, private account or external references in academic notices.
Guardian connection status is generic and remains visible to its participant
even after revocation, not a grant of child access.

Academic events are sourced from frozen student roster or actual student's
submission, preserving authorized historical reads after withdrawal.
Announcements target current active tenant membership and roles, and for
batch audience require active enrollment (guardian via active link), assigned
tutor or admin; no recipient identity accepted from clients. Tutor can publish
only to students/guardians of own currently assigned active batch. Admin can
publish organization-wide or to active batch and select all four roles.
Newly authorized members can see still-recent matching announcements.
Management list admin all tenant, tutor only their own current assigned
batch announcements. Only admin or current authorized original tutor can
archive. Staff must not publish private learner data in free text.

## Route contracts

Mounted at /api/v1/organizations/:organizationId/notifications only AFTER
existing authenticateUser and requireTenant. Child router mergeParams; strict
query role validated against actual current membership and global user role.
All responses no-store; existing authorization middleware remains intact.

| Method | Relative route | Body/query |
|---|---|---|
| GET | /?role=student&page=1&unread=false | Role required; page 1–5; unread optional |
| PATCH | /read?role=student | {keys: [64 hex event keys]} max 100, no duplicates |
| PATCH | /read-all?role=student | {} |
| PATCH | /preferences?role=student | All five category booleans, strict |
| GET | /announcements?role=admin | Staff management list |
| POST | /announcements?role=admin | UUID requestId, nullable batchId, roles, title/body |
| PATCH | /announcements/:announcementId/archive?role=admin | {} |

Status: 200 success, 201 new announcement, 400 strict validation, 401 auth,
404 missing tenant/unavailable mark/announcement, 403 wrong active role or
audience, 409 duplicate conflict or scope size exceeds safety bound, 429
announcement publish rate limit. Do not send raw secrets to debug failures.

## React integration

Existing App retains all 167 navigation, auth, accessibility and data
handling: adds a bell icon and Notifications entry, scoped useNotificationFeed
hook (fresh requests using existing api.js, 60s visible polling, hidden-tab
clear and resume, generation+scope+transition checks to suppress stale data,
clears prior view before auth re-check), lazy NotificationCentre with activity,
unread filtering, pagination, mark/read all, preferences and staff composer/
archive. Uses existing shared desk lock for writes, no automatic mutation
retry, request ID stable for retries with identical draft. No extra CSS
dependencies or external assets. Archive and message text rendered as plain
React text, no HTML injection. Current role displayed via original workspace
selector. No redesign. Preview HTML uses same component CSS but synthetic
standalone page, not React/backend; workspace sidebar is illustrative.

## Verification

Executed: 26 offline mocked repository and pure service/installer checks.
The mock enforces transaction session and Mongo scope query shapes; it is not
MongoDB or Express validation. JS syntax checked for backend, test runner,
installer, and preview's inline JS; ESM hook parsed with node --input-type=module.
Actual production React compile/lint not performed: full checkout and
React/Vite/Mongoose/Zod dependencies unavailable. Browser attempt failed because
Chromium launcher had no underlying executable; no screenshots or browser pass
claimed. Provided browser test script can run with Playwright + Chromium
installed separately; not required by project.

Pending local: eight installed Zod/model/index declaration/Express route checks,
existing regression suites, client lint/build, 44 planned live scenario groups
(34 account/tenant + 10 notification) using disposable DB and five real OTPs.
Live workflow includes draft suppression, exactly-once stable event keys,
deadline reminders, ownership/read flags, consent, scheduling and timed actual
result publication, denial of unauthorized announcements, preferences, archive,
suspension and revocation. Existing invitation list remains the pre-membership
inbox; invitation notifications are not duplicated into tenant feed. No email
notification besides existing auth OTPs, real-time WebSocket, scheduled job,
direct messaging or financial reminders. Large-scale feed query plans,
optimizing index scans, concurrency at authorization boundaries and delivery
guarantees remain production work. Test scope is bounded (500 linked learners,
2000 active enrollment/batch rows); oversized scope fails closed rather than
silently leaking or giving partial authorization.

## Install

Copy additive sources, execute anchor check then apply, preserve backups.
No changes to previous academic/finance write handlers. Server startup adds
init calls for three models before listen; index declarations are checked
by installed tests but physical creation is not verified until local start.
See README for step-by-step workflow and rollback.
