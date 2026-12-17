# Session 169 — Live integration test gate

## Learning concepts

Authentication proves who an account is; authorization proves what it may do.
Account roles describe account purposes; membership roles grant organization
permissions. An access JWT is distinct from an HttpOnly refresh cookie and a
persisted session. Guardian membership alone never authorizes a child's
records: consent from the student, independent admin approval, an active
relationship, and current eligible memberships are separate checks.

The previous static audit covered route declarations and syntax, not the
runtime database or authorization. These sequential HTTP tests exercise the
real server with disposable fixtures. The Node client explicitly provides the
Origin, bearer token and refresh cookie; no mocked successful backend results
are counted as live. Offline harness tests deliberately mock fetch only.

## Fixtures

| Account | Global role | Solo workspace A | Institute workspace B |
| --- | --- | --- | --- |
| AdminA | tutor | admin + tutor | none |
| AdminB | tutor | none | admin |
| Learner | student, then adds tutor account role | student | student |
| Guardian | parent | parent | none |

Every test account registers normally, initially pending, receives a real OTP,
and verifies through the API. No direct database seeding, bulk account
activation, bypass of guardian consent, fabricated verification or database
deletion. All names are synthetic, all four emails must be controlled by the
test operator. Existing SMTP delivery is the only intentional external effect.

## Test matrix (expected, not observed live)

| Group | Positive evidence | Negative evidence |
| --- | --- | --- |
| Authentication | pending → verified → active, identity and role match | anonymous, pending, duplicate, wrong password, forged access, reused OTP |
| Session rotation | distinct device families, new refresh cookie and session ID | bad Origin, old token replay, replacement family revoked |
| Logout | single device then both logout-all sessions | revoked refresh attempts; another user's session remains active |
| Workspaces | solo and institute creator roles, invitations, tenant listing | student cannot create; invalid ID, cross-tenant reads, stolen and reused invitation |
| RBAC | tutor endpoint works for solo creator, accepted member reads | student finance/admin/tutor denied, parent student-only API denied, foreign membership write denied |
| Membership status | restoration returns access, other tenant remains accessible | suspension blocks tenant access, linked learner visibility |
| Guardian workflow | request → student confirm → independent admin approval → scoped child attendance | no link, direct linking, foreign learner, wrong Origin, self-approval, early approval, wrong tenant, no review attestation, wrong list role |
| Revocation | exactly one active link, correctly scoped attendance response | another tenant cannot revoke; revoked link blocks subsequent child reads and direct reactivation |
| Account vs membership roles | legitimate global tutor upgrade | admin role injection and tutor/admin tenant access denied |
| Reset | real OTP, version invalidation, new password login | OTP replay, old password, both old access tokens and refresh cookies rejected |

The runner expects 56 sequential scenario groups (several perform multiple HTTP
requests). It interrupts on the first failure rather than treating dependent
results as trustworthy. No raw responses, runtime tokens, generated passwords,
mail addresses, or OTP codes are printed by the runner.

## Isolation boundary

- Private URI file outside the repository, explicit test database name prefix,
  strict URI option allowlist.
- Separate MongoClient preflights authenticated role (exactly readWrite on the
  named database), checks there are no collections, and verifies replica-set
  or sharded topology. It does not seed or drop data.
- Test child receives a small environment, fresh distinct JWT and OTP
  secrets and only existing SMTP configuration. Normal dotenv.config is
  disabled in the child; it may not load normal .env again.
- Existing Mongoose connect and HTTP listen entrypoints are guarded. Bind is
  IPv4 loopback port 5099 only, after matching database connection. Ordinary
  server is not restarted, edited or killed. This is a test guard, not a general
  OS sandbox; assume the actual TutorSphere checkout is trusted.
- User confirmation before invoking the child. Mongo privilege preflight is
  deliberately strict: if Atlas or server config cannot prove exact role,
  stop and investigate. Do not widen privilege or bypass the check.
- Existing normal server must use the archived connect/listen pattern. If it
  has been changed, runner fails closed; inspect source rather than removing
  a safety guard. Model initialization is awaited before sending HTTP requests.
- Cookies are kept in memory, access JWTs are not persisted, output redacted.
  Child stdout/stderr suppressed to avoid accidental token/mail/DB disclosure.
- No automatic DB cleanup; cancel or failure can leave test records. Use a new
  empty database per run. Manually revoke test user afterward.

## Verified in assistant workspace

- Baseline materialized from Session 168 ZIP and cumulative learning notes.
  These contain contracts and archived source excerpts, not current runnable
  server files or installed application dependencies.
- Node 24: all three new CJS files passed syntax checks.
- 19 runner self-tests passed (including mocked HTTP transport safety).
- Unconfigured live run rejected with exit code 1, zero completed groups.
- Session 168 archived functional-audit runner: eight self-tests passed.

Not executed here: actual Atlas/SMTP or TutorSphere live HTTP workflow,
browser cookie/CSRF enforcement, production HTTPS/CORS, account suspension
at global account level, expiry under real time, concurrent refresh/reset
races, all roles' frontend browser integration, nonempty academic attendance
fixture, complete academic/finance workflows or real deployment. A successful
empty attendance report validates authorization and scoped response identity,
not correctness of an attendance ledger. Successful logout does not promise
immediate access JWT revocation; reset tests do require authVersion invalidation.

## Next production gates

P0: Run this live suite on the actual checkout, fix only reproduced issues,
then repeat with fresh isolated fixtures. Verify dependency audit and native
bcrypt, and rerun Session 168 smoke and static contracts after restart.
P0: Session 170: end-to-end academic workflows (course, batch, enrollment,
attendance record/finalize, assignments, grading, exams/results, student
and guardian reports). Include tutor reassignment, conflict and isolation.
P0: Session 171: finance ledger/receipts, idempotency, authorization and
reconciliation; no real money in fixtures.
P0: Real browser integration on all roles, verification/recovery, cookies,
CORS/Origin, mobile and accessibility; include concurrency and expiry.
P0: Deployment and operational readiness: production configuration, HTTPS,
secrets, backup/restore drill, controlled migrations/index verification,
rate limits, logs/alerts, privacy and support procedures.
P1: Resolve product requirements that remain unavailable or unverified,
including public discovery/booking (not advertised as working), verified
legacy-account enrollment and support workflows. Prioritize core user journeys
before optional expansion or visual changes.
