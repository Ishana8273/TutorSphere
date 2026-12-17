# Session 170 — academic lifecycle integration

## Baseline and evidence

Session 169 was delivered as an additive security integration runner. The user
reported 19/19 local offline self-tests. The original hidden terminal prompts
were confusing; the hotfix made database/email/confirmation input visible
while retaining hidden OTP entry. The user demonstrated a working prompt.
The initial live run failed during startup; the read-only diagnostic reported
ENOTFOUND. The user subsequently corrected the hostname and chose to proceed
to academic testing without verified live Session 169 results. Do not mark
authentication, tenant isolation, refresh/reset or guardian live tests complete.

Session 170 uses the terminal-fixed Session 169 bootstrap and isolation
patterns. Archived Session 168 route contract (89 org, 13 auth routes) and
archived controllers/validators in the cumulative notes inform API payloads,
status assertions and report summaries. The current runnable server checkout
is not in the assistant workspace. No application source, dependencies, UI,
data migration or deployment configuration are changed.

## Implementation files

- tests/academic-integration.cjs — independent live entrypoint and fixture
  registration, normal OTP verification, invitations, identity refresh,
  process lifecycle and preflight command.
- tests/session170/isolation.cjs — Session 169 isolation safeguards with
  read-only connection diagnostics before email prompts; sanitized error
  stage/code, fresh secrets, restricted DB role, empty DB, transaction topology,
  guarded Mongoose connection and loopback bind.
- tests/session170/http-client.cjs — real fetch with bounded timeout, strict
  statuses, no redirects, no-store checks, response redaction checks and
  in-memory access/refresh credentials; only archived method/path pairs allowed.
- tests/session170/contract.cjs and route-contract.json — route allowlist
  derived from Session 168; JSON contains only method/path pairs.
- tests/session170/academic.cjs — 35 scenario groups, real API calls,
  calendar, result assertions, time-bound exam waiting and fail-fast workflow.
- tests/session170/self-test.cjs — 34 offline unit/transport/orchestration tests.
- tests/session170/mock-workflow.cjs — synthetic response driver exercising
  academic orchestration; the caller's negative expected statuses are deliberately
  not independently simulated, so these are not authorization tests.

## Concepts

1. Enrollment determines current capacity and submission eligibility. Roster
   snapshots preserve historical session, assignment and scheduled exam
   membership; later withdrawal cannot erase prior reports.
2. Membership roles are tenant-scoped. A global tutor role grants no
   assessment authorization; staff needs an active assigned tutor membership
   or appropriate independent administrator authorization.
3. Draft assignments/exams do not expose data to students. Publication/
   scheduling snapshots an eligible roster. Grading is immutable after
   evaluation; result publication requires a complete matrix.
4. Guardian membership and guardian relationship are different. Consent then
   independent administrator approval authorizes child reads. Revoking that
   relationship cuts off future reads but the historical link continues to
   create conflict of interest for assessment writes.
5. IST calendar months define attendance days and assignment due-month
   reporting. Excused is excluded from the applicable attendance denominator;
   absent is included. Exam absent means marks null, not numeric zero.
6. Avoid faking time: real live exam papers start about 120 seconds ahead,
   end within 142 seconds, and the runner waits for the real end (bounded
   three-minute wait). It rejects pre-end marks before recording results.
   A slow backend that misses the early-mark window causes explicit failure.
   No clock change, direct DB seed or bypass of time/consent controls.

## Isolated fixture design

Four verified synthetic adults: independent tutor (owns solo tenant, invited
as institute tutor), institute admin (global tutor but membership admin only),
student (different membership ID in each tenant), guardian (institute parent,
upgraded to global tutor and independently invited to institute tutor role to
exercise conflict of interest). Two independent organizations, one course
per tenant with the same course code, institute batch with capacity one and
one enrolled learner. Four OTP registration emails; no reset OTP. Fixture
roles are granted exclusively through real API workflows. The parent link
attestation is for synthetic consenting accounts only, not a real legal review.

| Phase | Core positive assertions | Negative assertions |
|---|---|---|
| Setup | Verified identity and distinct tenant/member IDs; real invitations; fresh tokens | pending login, reused OTP, invitation theft/replay, unrelated tenant |
| Courses | same code in different tenants, edit/archive/restore, own catalog | duplicate, role/field injection, foreign course, active-batch archive |
| Batch & enrollment | assigned tutor catalog, active seats 0 -> 1 -> 0 -> 1, stable ID | invalid times, foreign course/learner, duplicate, tutor admin mutation, archive with enrollment |
| Consent | request -> confirm -> independent approval and exact child | unlinked read, early approval, foreign membership, account role without membership |
| Attendance | three dated sessions, present/absent/excused, finalized, named learner | invalid date, duplicate, unmarked finalize, wrong roster, suspension, reassignment, guardian conflict, finalized edit |
| Assignment | draft, publish roster, submit once, evaluation 18/20, named detail | past deadline, draft hidden, tutor publication, cross-tenant, withdrawn learner, score injection, over-max, double grade, guardian conflict |
| Examinations | two nonoverlapping papers, schedule snapshot, timetable visible, 80/100 and absent/null 50 | overlapping draft/schedule, hidden result, early marks, partial publication, foreign/invalid marks, reassigned tutor, guardian conflict, immutable published result |
| Reports | student and guardian attendance 50%, assignment performance 90%, exam 80/150 = 53.33% | wrong child ID, suspended learner, revoked access, historical guardian assessment conflict |
| History | reports persist after enrollment withdrawal, student retains access after link revoked | guardian cannot access any child report after revocation; revoked link still prevents assessment |

A full run has 63 groups: 28 fixture and identity groups; 35 academic groups.
Some perform several API requests. In the offline synthetic academic replay,
160 method/path calls were traversed (72 negative-case expected requests).
The fake response driver returns no data for expected denials; it is designed
to exercise orchestration/route and report assertions, not prove security.

## Evidence from this session

Observed here: 34/34 offline checks (including full synthetic traversal and
intentional corrupted grade failure), all seven CJS syntax checks, missing-URI
preflight refusal with exit code 1, 19 Session 169 offline checks, eight
Session 168 audit-runner self-tests. ZIP validation and cumulative note prefix
comparison are performed before delivery.

NOT observed: actual live backend/MongoDB/SMTP, 63 live passes, browser cookies
or role UX, real database index/concurrent transaction verification, all
resource combinations. The core fixtures have one learner per batch and do not
establish concurrent capacity saturation, large pagination/load or race
behavior. No exam cancellation/rescheduling, regrading/correction, real money,
or statutory receipt testing. Production readiness remains pending. No
critical production bug is claimed fixed; the new preflight improves diagnosis
and avoids requiring input before detecting the known connectivity blocker.

## Next steps

1. Run offline tests on user's checkout. Run the improved preflight and resolve
   DNS/credential/role/empty DB errors first. Then run the live academic suite.
   Treat the first failing group as evidence for a targeted fix, not a reason
   to weaken assertions.
2. Complete pending Session 169 live session/reset security tests on a new
   isolated DB before release.
3. Session 171: finance transaction/ledger/receipts, idempotency, reconciliation,
   tenant/guardian authorization, synthetic money only.
4. Browser integration on all four roles; deployment, HTTPS/CORS, environment
   secrets, dependency audit, backups/restoration, rate limits and monitoring.
5. Close product requirements and operational acceptance before production.
