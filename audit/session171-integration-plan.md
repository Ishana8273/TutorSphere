# Session 171 — Finance integration test plan

## Baseline and safety

Session 170 was completed by Vansh on Windows: 34 runner self-tests reported
passed earlier, then **63/63 live groups** passed on a disposable Atlas database
after the OTP masking repair. Session 171 uses the same verified bootstrap,
loopback process isolation, read-only DB probe, restricted role, real OTP
flow and HTTP client contract. Five accounts are required (the additional
learner is essential to verify ownership within the same institute).
No production source changed. This is an additive package.

Read-only preflight checks an explicit disposable DB name and URI outside
the repo, exact single readWrite grant to that database, zero collections,
replica set/sharded topology. It runs again in the isolated child before real
server entrypoint loading. The child has fresh auth/OTP secrets, listens only
on loopback port 5099, and uses existing SMTP settings for controlled aliases.
No test code bypasses normal verification or grants roles through DB edits.
All experimental money is integer paise and synthetic internal ledger entries.
Only real registration emails leave the local application; no payment network.

## Live plan

34 bootstrap groups: five real registrations (pending, denied login, real
OTP, consumed OTP replay denied, identity), all five refreshed, two tenants,
unrelated tenant denied, five invited tenant memberships (including outside student
and second institute learner; 8 tenant-bootstrap groups total).

28 finance groups:

| # | Workflow | Expected evidence |
|---|---|---|
| 1 | Fixture courses/batches/enrollment | Three batches across two tenants; second learner separate batch |
| 2 | Empty analytics, permissions, invalid query | Zero totals/null rate; 401/403/404/400 as applicable |
| 3 | Fee validation/create | Strict schema, positive paise, unique normalized tenant code |
| 4 | Fee edit/read/activate | Draft edit; list filters; invalid transition; active price locked |
| 5 | Same code in separate tenant | Independent monthly and one-time fee templates |
| 6 | Invoice eligibility | Wrong tenant/student/batch, invalid date, monetary injection denied |
| 7 | First invoice | Immutable 275000-paise snapshot; duplicate 409 |
| 8 | Second month | Different billing key creates a separate invoice |
| 9 | One-time fee | Null billing period; duplicate 409 |
| 10 | Second learner invoice | Separate institute batch |
| 11 | Outside invoice | Same account but different membership/tenant |
| 12 | Invoice listing/details | Exact rows, pagination, filters, wrong-scope denial |
| 13 | Invoice terms | Bad discount, reason/date/order/sum denied; discount and terms lock |
| 14 | Invalid payments | Fractional/negative/string/forged fields, overpay, actor/scope denial |
| 15 | Partial payment | FIFO and exact ledger reconciliation |
| 16 | Idempotency | Same ID replay, changed input and across-invoice reuse denied; parallel replay |
| 17 | Complete invoice | UPI reference normalization and uniqueness; paid invoice cannot overpay |
| 18 | Concurrent overspend | 201/409 once each; balance and ledger correct; terms locked |
| 19 | Outside reference reuse | Same request ID/reference independent in another tenant |
| 20 | Archive template | No new issuance; historical invoice retained |
| 21 | Withdraw/archive batch | New issuance blocked; existing invoice can still be paid |
| 22 | Receipt & payment page | Immutable receipt, no internal request/staff/balance fields, scoped denial |
| 23 | Learner finance | Own dashboard/details/receipts, query override ignored, no other learner or tenant data |
| 24 | Guardian consent | Confirm by learner and approve by admin; pending denied |
| 25 | Guardian finance | Correct child only, redacted receipts/internal reason, no other student |
| 26 | Suspension/restore | Access denied while student or guardian suspended; re-read on restoration |
| 27 | Revocation | All three guardian finance endpoints denied; student unchanged |
| 28 | Analytics | Exact totals, methods, batch filters, empty second page/full totals, archived batch, independent outside tenant |

All 20 archived financial route declarations are traversed by the offline
synthetic driver, which uses scripted negative cases (not authorization).
Strict live checks require actual HTTP status, JSON success flag, credential
redaction and no-store on successful financial responses. Assertions use
IDs learned via API and expected amounts computed from fixture inputs, never
trust returned invoice totals as the expected reference. Race uses two
simultaneous requests with distinct IDs and exact 201/409 result counts,
settles both, then reads persisted ledger and invoice before proceeding.
Parallel identical replay is read-verified and does not alter ledger.

## Reconciliation target (not new live evidence)

| Invoice | Gross | Discount | Paid | Balance |
|---|---:|---:|---:|---:|
| Main learner tuition first month | 275000 | 25000 | 250000 | 0 |
| Main learner tuition second month | 275000 | 0 | 0 | 275000 |
| Main learner registration | 100000 | 10000 | 90000 | 0 |
| Other learner tuition | 275000 | 0 | 200000 | 75000 |
| Institute total | 925000 | 35000 | 540000 | 350000 |

All values paise; payable 890000; collection rate 60.67%; two paid,
one partial, one unpaid. Payments: cash 2/300000, UPI 1/150000,
bank_transfer 1/90000. The outside tenant has one 50000 invoice/payment and
must not enter institute amounts. Due dates adapt to server IST calendar;
midnight, leap day, month/year boundaries are tested offline. Test suite
expects the server/runner clocks to agree approximately and current IST
date (allows previous day for in-flight midnight crossover).

## Evidence and production gates

Assistant ran syntax checks and 32 offline self-tests, including synthetic
full-path exercise and mutation of a synthetic ledger response to verify that
the runner stops. This environment does not have the user's actual source
checkout, MongoDB credentials or SMTP inbox, so the 62 live groups are not
claimed passed. The historical source excerpts and Session 168 route contract
are used; user execution validates present local behavior. Do not weaken a
failed assertion until actual contract/source has been inspected.

No refund/reversal/credit-note route exists in the archive. Refunds, payment
gateway settlement/webhooks, chargeback handling, formal receipt compliance,
invoice cancellation and audit policies require explicit requirements if
needed for deployment. Existing app records manual cash/UPI/bank-transfer
ledger entries, not actual payment processing. Large persisted pagination
(>50 invoices/batches/payments), multi-admin simultaneous revocation/write,
fault injection/rollback, sustained load and backup/restore remain unverified.
No direct DB corruption or deletion is attempted. The older Session 169
dedicated auth, refresh reuse, multi-device, password recovery cases remain
a separate gate. Next recommended scope: notifications and communication,
then outstanding authentication, browser end-to-end and operational tests.
