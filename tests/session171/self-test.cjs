'use strict';

const assert = require('node:assert/strict');
const {
    dateAt, dates, financials, schedule, summary, methods, exactRows,
    assertInvoice, assertSchedule, assertTotals, assertMethods, assertReceipt, assertRedacted
} = require('./oracle.cjs');
const { databaseName, checkRoles, isolatedEnvironment, safeFailure } = require('./isolation.cjs');
const { Client, assertNoSecrets, assertRefreshCookie } = require('./http-client.cjs');
const { contractRoute } = require('./contract.cjs');
const { replay } = require('./mock-workflow.cjs');

const oid = n => n.toString(16).padStart(24, '0');
const fixture = (overrides = {}) => ({
    id: oid(1), org: oid(2), batch: oid(3), learner: oid(4), fee: oid(5),
    feeCode: 'FEE171', feeName: 'Synthetic tuition', billingPeriod: '2026-12',
    dueDate: '2026-12-31', gross: 275000, discount: 25000, paid: 100000,
    payments: [{ id: oid(6), amountPaise: 100000, method: 'cash' }],
    plan: [
        { dueDate: '2026-12-20', amountPaise: 125000 },
        { dueDate: '2027-01-10', amountPaise: 125000 }
    ],
    ...overrides
});
const current = () => dateAt();
const base = '/organizations/' + oid(2) + '/batches/' + oid(3) + '/invoices/' + oid(1);
const receipt = () => ({
    receiptNumber: 'TS-' + oid(6).toUpperCase(), paymentId: oid(6),
    invoiceId: oid(1), organizationId: oid(2), batchId: oid(3), studentMembershipId: oid(4),
    feeCode: 'FEE171', feeName: 'Synthetic tuition', billingPeriod: '2026-12',
    currency: 'INR', amountPaise: 100000, method: 'cash', reference: null,
    recordedAt: '2026-12-12T00:00:00.000Z'
});
const invoice = f => ({
    _id: f.id, organizationId: f.org, batchId: f.batch,
    studentMembershipId: f.learner, feeStructureId: f.fee, billingPeriod: f.billingPeriod,
    currency: 'INR', dueDate: f.dueDate, feeCode: f.feeCode, feeName: f.feeName,
    ...financials(f)
});

async function mockedFetch(fn, test) {
    const original = global.fetch;
    global.fetch = fn;
    try {
        await test();
    } finally {
        global.fetch = original;
    }
}

async function selfTest() {
    const tests = [
        ['IST midnight rollover', () =>
            assert.equal(dateAt(Date.parse('2026-12-31T18:30:00Z')), '2027-01-01')],
        ['Month and year boundaries produce valid billing periods', () => {
            const d = dates(Date.parse('2026-12-31T19:00:00Z'));
            assert.deepEqual([d.previous, d.current, d.following, d.yesterday, d.tomorrow],
                ['2026-12', '2027-01', '2027-02', '2026-12-31', '2027-01-02']);
        }],
        ['Leap day remains canonical', () =>
            assert.equal(dates(Date.parse('2028-03-01T00:00:00Z')).yesterday, '2028-02-29')],
        ['Integer invoice gross, discount, paid and balance', () => {
            assert.deepEqual(financials(fixture()), {
                totalAmountPaise: 275000, discountAmountPaise: 25000,
                payableAmountPaise: 250000, amountPaidPaise: 100000,
                balancePaise: 150000, status: 'partially_paid'
            });
        }],
        ['Zero paid and full payment have distinct statuses', () => {
            assert.equal(financials(fixture({ paid: 0 })).status, 'unpaid');
            assert.equal(financials(fixture({ paid: 250000 })).status, 'paid');
        }],
        ['Fractional, negative, numeric string and unsafe integer amounts rejected', () => {
            for (const paid of [0.1, -1, '100000', Number.MAX_SAFE_INTEGER + 1]) {
                assert.throws(() => financials(fixture({ paid })));
            }
        }],
        ['Overpayment and full-value discount rejected', () => {
            assert.throws(() => financials(fixture({ paid: 250001 })));
            assert.throws(() => financials(fixture({ discount: 275000 })));
        }],
        ['FIFO partial installment allocation with fixed expected amounts', () => {
            const result = schedule(fixture(), '2026-12-21');
            assert.deepEqual(result.installments.map(row => [
                row.paidAmountPaise, row.balancePaise, row.status, row.overdue
            ]), [[100000, 25000, 'partially_paid', true], [0, 125000, 'unpaid', false]]);
            assert.equal(result.overdueAmountPaise, 25000);
            assert.equal(result.nextOutstandingDueDate, '2026-12-20');
        }],
        ['Due today not overdue', () => {
            const result = schedule(fixture(), '2026-12-20');
            assert.equal(result.dueTodayAmountPaise, 25000);
            assert.equal(result.overdueAmountPaise, 0);
        }],
        ['Paid installments have no outstanding date or overdue amount', () => {
            const result = schedule(fixture({ paid: 250000 }), '2027-02-01');
            assert.equal(result.nextOutstandingDueDate, null);
            assert.equal(result.overdueAmountPaise, 0);
            assert(result.installments.every(row => row.status === 'paid'));
        }],
        ['No plan creates single net payable due item', () => {
            const result = schedule(fixture({ plan: [] }), '2026-12-31');
            assert.equal(result.installments.length, 1);
            assert.equal(result.installments[0].amountPaise, 250000);
            assert.equal(result.dueTodayAmountPaise, 150000);
        }],
        ['Invalid calendar date and allocation mismatch fail closed', () => {
            assert.throws(() => schedule(fixture(), '2026-02-30'));
            assert.throws(() => schedule(fixture({ plan: [{ dueDate: '2026-12-20', amountPaise: 1 }] }), '2026-12-20'));
        }],
        ['Empty report has zero totals and null outstanding date', () => {
            const result = summary([], '2026-12-20');
            assert.equal(result.invoiceCount, 0);
            assert.equal(result.balancePaise, 0);
            assert.equal(result.nextOutstandingDueDate, null);
        }],
        ['Fixed four-invoice reconciliation gross 925000, paid 540000, balance 350000', () => {
            const rows = [
                fixture({ paid: 250000 }),
                fixture({ id: oid(7), discount: 0, paid: 0, plan: [] }),
                fixture({ id: oid(8), gross: 100000, discount: 10000, paid: 90000, plan: [] }),
                fixture({ id: oid(9), discount: 0, paid: 200000, plan: [] })
            ];
            const result = summary(rows, '2026-12-20');
            assert.deepEqual([
                result.invoiceCount, result.totalAmountPaise, result.discountAmountPaise,
                result.payableAmountPaise, result.amountPaidPaise, result.balancePaise,
                result.paidInvoiceCount, result.unpaidInvoiceCount, result.partiallyPaidInvoiceCount
            ], [4, 925000, 35000, 890000, 540000, 350000, 2, 1, 1]);
        }],
        ['Exact row matcher rejects extra, missing and duplicate records', () => {
            exactRows([{ _id: oid(1) }, { _id: oid(2) }], [oid(2), oid(1)], '_id', 'Rows');
            for (const rows of [[], [{ _id: oid(1) }, { _id: oid(1) }],
                [{ _id: oid(1) }, { _id: oid(3) }]]) {
                assert.throws(() => exactRows(rows, [oid(1), oid(2)], '_id', 'Rows'));
            }
        }],
        ['Invoice verification rejects foreign learner and incorrect balances', () => {
            const f = fixture();
            assertInvoice(invoice(f), f);
            assert.throws(() => assertInvoice({ ...invoice(f), studentMembershipId: oid(99) }, f));
            assert.throws(() => assertInvoice({ ...invoice(f), balancePaise: 1 }, f));
        }],
        ['Schedule verification detects incorrect FIFO order and money fields', () => {
            const f = fixture();
            const view = schedule(f, current());
            assertSchedule(view, f);
            assert.throws(() => assertSchedule({
                ...view, installments: [...view.installments].reverse()
            }, f));
            assert.throws(() => assertSchedule({ ...view, dueTodayAmountPaise: 100000 }, f));
        }],
        ['Analytics verifies percentage and number of payments', () => {
            const f = fixture();
            const result = { ...summary([f], current()), paymentCount: 1, collectionRatePercentage: 40 };
            assertTotals(result, [f], current(), true);
            assert.throws(() => assertTotals({ ...result, collectionRatePercentage: 41 }, [f], current(), true));
            assert.throws(() => assertTotals({ ...result, paymentCount: 2 }, [f], current(), true));
        }],
        ['Payment methods must match both exact amounts and ledger totals', () => {
            const f = fixture();
            const result = methods([f]);
            assert.deepEqual(result, [
                { method: 'cash', paymentCount: 1, amountPaise: 100000 },
                { method: 'upi', paymentCount: 0, amountPaise: 0 },
                { method: 'bank_transfer', paymentCount: 0, amountPaise: 0 }
            ]);
            assertMethods(result, [f]);
            assert.throws(() => assertMethods(result, [fixture({ paid: 100001 })]));
            assert.throws(() => assertMethods([result[0], result[0], result[2]], [f]));
        }],
        ['Receipt identity and immutable amount verified', () => {
            const f = fixture();
            assertReceipt(receipt(), f, f.payments[0], false);
            assert.throws(() => assertReceipt({ ...receipt(), amountPaise: 100001 }, f, f.payments[0], false));
            assert.throws(() => assertReceipt({ ...receipt(), invoiceId: oid(9) }, f, f.payments[0], false));
        }],
        ['Student and guardian receipt privacy fails closed, even for null secret fields', () => {
            const f = fixture();
            const { reference, ...redacted } = receipt();
            assertReceipt(redacted, f, f.payments[0], true);
            assert.throws(() => assertReceipt({ ...redacted, reference: null }, f, f.payments[0], true));
            assert.throws(() => assertRedacted({ nested: [{ discountReason: 'private' }] }));
            assert.throws(() => assertRedacted({ requestId: 'private' }));
        }],
        ['Explicit disposable database name required; unsafe overrides denied', () => {
            assert.equal(databaseName('mongodb://example.invalid/tutorsphere_test_171a'), 'tutorsphere_test_171a');
            for (const uri of [
                'mongodb://example.invalid/tutorsphere',
                'mongodb://example.invalid/',
                'mongodb://example.invalid/tutorsphere_test_171a?dbName=main',
                'mongodb://example.invalid/tutorsphere_test_171a?tls=false',
                'mongodb://example.invalid/tutorsphere_test_171a?tlsAllowInvalidCertificates=true'
            ]) assert.throws(() => databaseName(uri));
        }],
        ['Only exact database-specific readWrite role is accepted', () => {
            const roles = [{ role: 'readWrite', db: 'tutorsphere_test_171a' }];
            checkRoles({ authInfo: { authenticatedUserRoles: roles } }, 'tutorsphere_test_171a');
            for (const invalid of [
                [{ role: 'readWriteAnyDatabase', db: 'admin' }],
                [...roles, { role: 'read', db: 'another' }],
                [{ role: 'readWrite', db: 'another' }]
            ]) assert.throws(() => checkRoles({ authInfo: { authenticatedUserRoles: invalid } }, 'tutorsphere_test_171a'));
        }],
        ['Test child has fresh unrelated secrets and fixed port', () => {
            const uri = 'mongodb://example.invalid/tutorsphere_test_171a';
            const env = isolatedEnvironment(uri);
            assert.equal(env.PORT, '5099');
            assert.equal(env.MONGODB_URI, uri);
            assert.notEqual(env.ACCESS_TOKEN_SECRET, env.REFRESH_TOKEN_SECRET);
            assert.notEqual(env.ACCESS_TOKEN_SECRET, isolatedEnvironment(uri).ACCESS_TOKEN_SECRET);
        }],
        ['Safe DNS diagnostics omit credentials', () => {
            const error = Object.assign(new Error('private-secret'), { code: 'ENOTFOUND' });
            const result = safeFailure(error, 'MongoDB connection').message;
            assert(result.includes('ENOTFOUND'));
            assert(!result.includes('private-secret'));
        }],
        ['Route contract accepts payment and receipt routes but not invented refunds', () => {
            assert(contractRoute('POST', base + '/payments'));
            assert(contractRoute('GET', base + '/payments/' + oid(6) + '/receipt'));
            assert(!contractRoute('POST', base + '/refunds'));
            assert(!contractRoute('DELETE', base + '/payments/' + oid(6)));
            assert(!contractRoute('POST', base + '/payments#bad'));
        }],
        ['HTTP transport binds fixed loopback, rejects redirects and returns verified status', async () => {
            await mockedFetch(async (url, options) => {
                assert.equal(url, 'http://127.0.0.1:5099/api/v1' + base + '/payments');
                assert.equal(options.redirect, 'error');
                assert.equal(options.headers.Origin, 'http://localhost:5173');
                return new Response(JSON.stringify({ success: true, data: {} }),
                    { status: 201, headers: { 'Cache-Control': 'no-store' } });
            }, async () => {
                const result = await new Client().request('POST', base + '/payments',
                    [201, 409], {}, { noStore: true });
                assert.equal(result.status, 201);
            });
        }],
        ['Unexpected HTTP status does not disclose response body', async () => {
            await mockedFetch(async () => new Response('private-body', { status: 500 }), async () =>
                assert.rejects(new Client().request('GET', base, 200),
                    error => error.message === 'Expected HTTP 200, received 500.'));
        }],
        ['Missing no-store fails sensitive response validation', async () => {
            await mockedFetch(async () => new Response(JSON.stringify({ success: true }), { status: 200 }),
                () => assert.rejects(new Client().request('GET', base, 200, undefined,
                    { noStore: true }), /Cache-Control/));
        }],
        ['Nested credential disclosure and insecure refresh cookie rejected', () => {
            assert.throws(() => assertNoSecrets({ data: [{ refreshTokenHash: 'secret' }] }));
            assert.throws(() => assertRefreshCookie({ value: 'synthetic', attributes: ['samesite=strict', 'path=/api/v1/auth'] }));
        }],
        ['All finance orchestration groups traverse all 20 archived endpoints using synthetic responses', async () => {
            const r = await replay();
            assert.equal(r.count, 28);
            assert.equal(r.routes, 20);
            assert(r.negative > 100);
            console.log('  Synthetic path: ' + r.requests + ' calls, ' + r.negative +
                ' scripted negative cases, ' + r.routes + ' finance endpoints (not live evidence).');
        }],
        ['Corrupted synthetic ledger stops orchestration', async () =>
            assert.rejects(replay({ corruptLedger: true }), /Ledger row.amountPaise mismatch/)]
    ];

    for (const [name, run] of tests) {
        await run();
        console.log('PASS ' + name);
    }
    console.log(tests.length + ' financial runner self-tests passed (no MongoDB, SMTP or live backend).');
}

module.exports = { selfTest };
