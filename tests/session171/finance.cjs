'use strict';

const crypto = require('node:crypto');
const { Client } = require('./http-client.cjs');
const { requireSafe } = require('./isolation.cjs');
const {
    same, fields, id, exactRows, dates, financials, assertInvoice, assertSchedule,
    assertTotals, assertMethods, assertRedacted, assertReceipt
} = require('./oracle.cjs');

async function runFinance(ctx) {
    const {
        org, outside, learner, outsideStudent, teacher, guardian, otherLearner,
        admin, tutor, student, parent, other, step, anonymous = new Client()
    } = ctx;
    const a = admin.client;
    const t = tutor.client;
    const s = student.client;
    const p = parent.client;
    const u = other.client;
    const O = suffix => '/organizations/' + id(org) + suffix;
    const X = suffix => '/organizations/' + id(outside) + suffix;
    const C = suffix => O('/my-children/' + learner + '/finances' + suffix);
    const S = suffix => O('/my-finances' + suffix);
    const date = dates();
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    const ref = 'SYNTHETIC-' + crypto.randomBytes(8).toString('hex').toUpperCase();

    async function data(client, method, route, expected = 200, body) {
        return (await client.request(method, route, expected, body, {
            noStore: expected < 400 && /fee-structures|invoices|finances|finance-analytics/.test(route)
        })).data;
    }
    const get = (client, route, expected = 200) => data(client, 'GET', route, expected);
    const post = (client, route, expected, body) => data(client, 'POST', route, expected, body);
    const patch = (client, route, expected, body) => data(client, 'PATCH', route, expected, body);

    const { main, secondary, foreign } = await step('Create independent financial batches and enroll synthetic learners', async () => {
        const info = await get(t, X(''));
        const outsideTutor = id(info.membership._id);
        const courseInput = {
            name: 'Finance Integration Course', code: 'FIN171',
            description: 'Synthetic ledger integration fixture'
        };
        const course = id((await post(a, O('/courses'), 201, courseInput)).course._id);
        const foreignCourse = id((await post(t, X('/courses'), 201, courseInput)).course._id);
        const create = async (client, base, organizationId, code, courseId,
            tutorMembershipId, who, startTime, endTime) => {
            const result = await post(client, base('/batches'), 201, {
                name: 'Finance ' + code, code, courseId, tutorMembershipId,
                capacity: 2, days, startTime, endTime
            });
            const batch = id(result.batch._id);
            const route = base('/batches/' + batch);
            const enrollment = await post(client, route + '/enrollments', 201,
                { studentMembershipId: who });
            fields(enrollment.enrollment, { studentMembershipId: who, status: 'active' }, 'Enrollment');
            return { organizationId, batch, route, learner: who, enrollment: id(enrollment.enrollment._id) };
        };
        return {
            main: await create(a, O, org, 'FIN-A', course, teacher, learner, '09:00', '10:00'),
            secondary: await create(a, O, org, 'FIN-B', course, teacher, otherLearner, '11:00', '12:00'),
            foreign: await create(t, X, outside, 'FIN-A', foreignCourse,
                outsideTutor, outsideStudent, '09:00', '10:00')
        };
    });

    const feeBase = row => row.route + '/fee-structures';
    const invoiceBase = row => row.route + '/invoices';
    const feeRoute = (row, fee) => feeBase(row) + '/' + fee;
    const invoiceRoute = fixture => fixture.route + '/invoices/' + fixture.id;
    const paymentRoute = fixture => invoiceRoute(fixture) + '/payments';
    const receiptRoute = (fixture, payment) => paymentRoute(fixture) + '/' + payment.id + '/receipt';
    const tuition = {
        name: 'Synthetic Monthly Tuition', code: 'FEE171', frequency: 'monthly',
        components: [{ name: 'Tuition', amountPaise: 225000 }, { name: 'Materials', amountPaise: 50000 }]
    };
    const oneTime = {
        name: 'Synthetic Registration', code: 'REG171', frequency: 'one_time',
        components: [{ name: 'Registration', amountPaise: 100000 }]
    };

    async function assertAnalytics(client, base, fixtures, batch = null, page = 1) {
        const query = '?' + new URLSearchParams({
            ...(batch ? { batchId: batch } : {}), page: String(page)
        });
        const { analytics } = await get(client, base('/finance-analytics') + query);
        fields(analytics, { currency: 'INR', timeZone: 'Asia/Kolkata', batchId: batch, page, hasMore: false }, 'Analytics');
        assertTotals(analytics.summary, fixtures, analytics.asOfDate, true);
        assertMethods(analytics.paymentMethods, fixtures);
        const batchIds = [...new Set(fixtures.map(row => row.batch))];
        same(analytics.batchCount, batchIds.length, 'Analytics batch count');
        exactRows(analytics.batches, page === 1 ? batchIds : [], 'batchId', 'Analytics batch rows');
        for (const row of analytics.batches) {
            const subset = fixtures.filter(f => f.batch === row.batchId);
            assertTotals(row.summary, subset, analytics.asOfDate, true);
            assertMethods(row.paymentMethods, subset);
            requireSafe(typeof row.batchName === 'string' && row.batchName.length > 0,
                'Analytics batch name missing.');
        }
        return analytics;
    }

    await step('Empty finance summaries, role denial and invalid analytics query', async () => {
        await assertAnalytics(a, O, []);
        await assertAnalytics(a, O, [], main.batch);
        await assertAnalytics(t, X, []);
        for (const client of [t, s, p, u, anonymous]) {
            await get(client, O('/finance-analytics'), client.access === '' ? 401 : 403);
        }
        await get(a, O('/finance-analytics?batchId=' + foreign.batch), 404);
        await get(a, O('/finance-analytics?page=0'), 400);
        await get(a, O('/finance-analytics?asOfDate=2000-01-01'), 400);
        await get(a, O('/finance-analytics?organizationId=' + outside), 400);
        await get(a, X('/finance-analytics'), 404);
        const { dashboard } = await get(s, S(''));
        assertTotals(dashboard.summary, [], dashboard.asOfDate);
        exactRows(dashboard.invoices, [], 'invoiceId', 'Empty dashboard');
        await get(p, C(''), 404);
    });

    const fee = await step('Draft fee validation, normalized unique code and admin role enforcement', async () => {
        for (const malformed of [
            { components: [{ name: 'Tuition', amountPaise: 1.5 }] },
            { components: [{ name: 'Tuition', amountPaise: -1 }] },
            { components: [{ name: 'Tuition', amountPaise: '100' }] },
            { components: [{ name: 'Tuition', amountPaise: 1 }, { name: ' tuition ', amountPaise: 1 }] },
            { currency: 'USD' }, { status: 'active' }, { organizationId: outside }
        ]) await post(a, feeBase(main), 400, { ...tuition, ...malformed });
        for (const client of [t, s, p, u]) {
            await post(client, feeBase(main), 403, tuition);
            await get(client, feeBase(main), 403);
        }
        const draft = (await post(a, feeBase(main), 201, {
            ...tuition, code: ' fee171 ', components: [{ name: 'Tuition', amountPaise: 200000 }]
        })).feeStructure;
        fields(draft, { organizationId: org, batchId: main.batch, code: 'FEE171',
            status: 'draft', totalAmountPaise: 200000, currency: 'INR' }, 'Fee draft');
        await post(a, feeBase(secondary), 409, tuition);
        return id(draft._id);
    });

    await step('Draft edit, fee filter, exact scope and activation transitions', async () => {
        const changed = await patch(a, feeRoute(main, fee), 200, { components: tuition.components });
        same(changed.feeStructure.totalAmountPaise, 275000, 'Edited fee');
        const draftList = await get(a, feeBase(main) + '?status=draft');
        exactRows(draftList.feeStructures, [fee], '_id', 'Draft list');
        await get(a, feeBase(main) + '?page=0', 400);
        await get(a, feeBase(main) + '?status=invalid', 400);
        await get(a, feeRoute(secondary, fee), 404);
        await get(t, feeRoute(foreign, fee), 404);
        await patch(a, feeRoute(main, fee) + '/status', 409, { status: 'archived' });
        const attempted = { feeStructureId: fee, studentMembershipId: learner,
            billingPeriod: date.previous, dueDate: date.today };
        await post(a, invoiceBase(main), 409, attempted);
        const active = (await patch(a, feeRoute(main, fee) + '/status', 200, { status: 'active' })).feeStructure;
        fields(active, { _id: fee, status: 'active', totalAmountPaise: 275000 }, 'Active fee');
        const replay = (await patch(a, feeRoute(main, fee) + '/status', 200, { status: 'active' })).feeStructure;
        same(replay.activatedAt, active.activatedAt, 'Activation timestamp');
        await patch(a, feeRoute(main, fee), 409, { name: 'Locked fee' });
        const detail = await get(a, feeRoute(main, fee));
        fields(detail.feeStructure, { _id: fee, status: 'active', totalAmountPaise: 275000 }, 'Fee detail');
    });

    async function makeActive(client, row, input) {
        const fee = id((await post(client, feeBase(row), 201, input)).feeStructure._id);
        const active = await patch(client, feeRoute(row, fee) + '/status', 200, { status: 'active' });
        same(active.feeStructure.status, 'active', 'Fee activation');
        return fee;
    }
    const { foreignFee, secondFee, registrationFee } = await step('Tenant-local fee codes, separate batch and one-time fee', async () => ({
        foreignFee: await makeActive(t, foreign, { ...tuition,
            components: [{ name: 'Tuition', amountPaise: 50000 }] }),
        secondFee: await makeActive(a, secondary, { ...tuition, code: 'FEE171-B' }),
        registrationFee: await makeActive(a, main, oneTime)
    }));

    function invoiceInput(fee, who, period, dueDate) {
        return { feeStructureId: fee, studentMembershipId: who,
            ...(period === null ? {} : { billingPeriod: period }), dueDate };
    }
    async function issue(client, row, feeId, input, period, dueDate) {
        const result = await post(client, invoiceBase(row), 201,
            invoiceInput(feeId, row.learner, period, dueDate));
        const fixture = {
            id: id(result.invoice._id), org: row.organizationId, batch: row.batch,
            learner: row.learner, route: row.route, fee: feeId,
            feeName: input.name, feeCode: input.code, billingPeriod: period, dueDate,
            gross: input.components.reduce((sum, component) => sum + component.amountPaise, 0),
            discount: 0, paid: 0, payments: [], plan: [], components: input.components
        };
        assertInvoice(result.invoice, fixture);
        same(result.invoice.terms, null, 'Initial terms');
        same(result.invoice.components.length, input.components.length, 'Invoice component count');
        input.components.forEach((component, index) =>
            fields(result.invoice.components[index], component, 'Immutable component'));
        return fixture;
    }

    await step('Invoice issuance rejects foreign student, wrong batch, missing monthly key and forged totals', async () => {
        const valid = invoiceInput(fee, learner, date.previous, date.today);
        await post(a, invoiceBase(main), 404, { ...valid, studentMembershipId: outsideStudent });
        await post(a, invoiceBase(main), 409, { ...valid, studentMembershipId: otherLearner });
        await post(a, invoiceBase(main), 404, { ...valid, feeStructureId: foreignFee });
        await post(a, invoiceBase(secondary), 404, { ...valid, studentMembershipId: otherLearner });
        await post(a, invoiceBase(main), 400, invoiceInput(fee, learner, null, date.today));
        await post(a, invoiceBase(main), 400, { ...valid, dueDate: '2025-02-30' });
        await post(a, invoiceBase(main), 400, { ...valid, amountPaidPaise: 100 });
        await post(a, invoiceBase(main), 400, { ...valid, feeStructureId: registrationFee });
        for (const client of [t, s, p, u]) await post(client, invoiceBase(main), 403, valid);
    });

    const first = await step('Issue monthly invoice, snapshot price, reject duplicate billing key', async () => {
        const fixture = await issue(a, main, fee, tuition, date.previous, date.today);
        await post(a, invoiceBase(main), 409, invoiceInput(fee, learner, date.previous, date.later));
        return fixture;
    });
    const next = await step('Issue second monthly period without overwriting first', async () =>
        issue(a, main, fee, tuition, date.current, date.later));
    const registration = await step('One-time invoice snapshot with null billing period', async () => {
        const fixture = await issue(a, main, registrationFee, oneTime, null, date.tomorrow);
        await post(a, invoiceBase(main), 409, invoiceInput(registrationFee, learner, null, date.later));
        return fixture;
    });
    const second = await step('Issue different learner invoice in separate institute batch', () =>
        issue(a, secondary, secondFee, { ...tuition, code: 'FEE171-B' }, date.previous, date.today));
    const external = await step('Issue independently scoped outside invoice for same account', () =>
        issue(t, foreign, foreignFee, { ...tuition,
            components: [{ name: 'Tuition', amountPaise: 50000 }] }, date.previous, date.today));
    const all = [first, next, registration, second];
    const own = [first, next, registration];

    await step('Invoice list, detail, pagination and cross-scope isolation', async () => {
        const list = await get(a, invoiceBase(main));
        exactRows(list.invoices, own.map(f => f.id), '_id', 'Batch invoices');
        fields(list, { page: 1, hasMore: false }, 'Invoice page');
        const empty = await get(a, invoiceBase(main) + '?page=2');
        exactRows(empty.invoices, [], '_id', 'Empty invoice page');
        const filtered = await get(a, invoiceBase(main) + '?studentMembershipId=' + otherLearner);
        exactRows(filtered.invoices, [], '_id', 'Filtered invoice page');
        await get(a, invoiceBase(main) + '?page=0', 400);
        for (const f of all) assertInvoice((await get(a, invoiceRoute(f))).invoice, f);
        await get(a, invoiceBase(main) + '/' + second.id, 404);
        await get(t, invoiceBase(foreign) + '/' + first.id, 404);
        await get(a, invoiceBase(main) + '/' + external.id, 404);
    });

    const terms = {
        discountAmountPaise: 25000, discountReason: 'Synthetic concession',
        installments: [
            { dueDate: date.yesterday, amountPaise: 125000 },
            { dueDate: date.tomorrow, amountPaise: 125000 }
        ]
    };
    await step('Invalid terms rejected; configure valid discount and installments once', async () => {
        const route = invoiceRoute(first) + '/terms';
        for (const invalid of [
            { ...terms, discountAmountPaise: 275000 },
            { ...terms, discountReason: undefined },
            { ...terms, installments: [terms.installments[0]] },
            { ...terms, installments: terms.installments.slice().reverse() },
            { ...terms, installments: [terms.installments[0], { ...terms.installments[1], amountPaise: 124999 }] }
        ]) await patch(a, route, 400, invalid);
        await patch(t, route, 403, terms);
        const result = await patch(a, route, 200, terms);
        first.discount = 25000;
        first.plan = terms.installments;
        assertInvoice(result.invoice, first);
        same(result.invoice.terms.discountReason, terms.discountReason, 'Discount reason');
        exactRows(result.invoice.terms.installments, terms.installments.map(row => row.dueDate),
            'dueDate', 'Terms due dates');
        await patch(a, route, 409, terms);
        const regTerms = await patch(a, invoiceRoute(registration) + '/terms', 200, {
            discountAmountPaise: 10000, discountReason: 'Synthetic registration concession'
        });
        registration.discount = 10000;
        assertInvoice(regTerms.invoice, registration);
        assertSchedule((await get(a, invoiceRoute(first) + '/payment-schedule')).schedule, first);
        assertSchedule((await get(a, invoiceRoute(registration) + '/payment-schedule')).schedule, registration);
    });

    const update = (f, body, result) => {
        fields(result.payment, { invoiceId: f.id, organizationId: f.org, batchId: f.batch,
            studentMembershipId: f.learner, currency: 'INR', amountPaise: body.amountPaise,
            method: body.method, requestId: body.requestId }, 'Payment');
        same(result.payment.reference ?? null, body.reference ?? null, 'Payment reference');
        const payment = { ...body, id: id(result.payment._id) };
        requireSafe(!f.payments.some(row => row.id === payment.id), 'Duplicate recorded payment ID.');
        f.payments.push(payment);
        f.paid += body.amountPaise;
        fields(result.invoice, { _id: f.id, ...financials(f) }, 'Payment balance');
        same(result.replayed, false, 'New payment replay flag');
        return payment;
    };
    const paymentInput = (amountPaise, method = 'cash', reference) => ({
        amountPaise, method, requestId: crypto.randomUUID(),
        ...(reference ? { reference } : {})
    });
    async function record(client, f, body) {
        return update(f, body, await post(client, paymentRoute(f), 201, body));
    }
    async function assertLedger(client, f) {
        const result = await get(client, paymentRoute(f));
        fields(result.invoice, { _id: f.id, ...financials(f) }, 'Ledger balance');
        fields(result, { page: 1, hasMore: false }, 'Payment page');
        exactRows(result.payments, f.payments.map(row => row.id), '_id', 'Payment ledger');
        for (const row of result.payments) {
            const expected = f.payments.find(p => p.id === row._id);
            fields(row, { invoiceId: f.id, organizationId: f.org, batchId: f.batch,
                studentMembershipId: f.learner, currency: 'INR', amountPaise: expected.amountPaise,
                method: expected.method, requestId: expected.requestId }, 'Ledger row');
            same(row.reference ?? null, expected.reference ?? null, 'Ledger reference');
        }
        same(result.payments.reduce((sum, row) => sum + row.amountPaise, 0), f.paid, 'Ledger total');
        assertInvoice((await get(client, invoiceRoute(f))).invoice, f);
        assertSchedule((await get(client, invoiceRoute(f) + '/payment-schedule')).schedule, f);
    }

    await step('Payment input validation, overpayment, role and scope denials leave zero ledger', async () => {
        const valid = paymentInput(100000);
        for (const bad of [
            { amountPaise: 0 }, { amountPaise: -1 }, { amountPaise: 1.25 },
            { amountPaise: '1000' }, { requestId: 'bad' }, { method: 'upi' },
            { reference: ref }, { method: 'card' }, { recordedBy: admin.id }
        ]) await post(a, paymentRoute(first), 400, { ...valid, ...bad });
        await post(a, paymentRoute(first), 409, paymentInput(250001));
        for (const client of [t, s, p, u]) {
            await post(client, paymentRoute(first), 403, valid);
            await get(client, paymentRoute(first), 403);
            await get(client, invoiceRoute(first) + '/payment-schedule', 403);
        }
        await post(t, invoiceBase(foreign) + '/' + first.id + '/payments', 404, valid);
        await post(a, invoiceBase(main) + '/' + external.id + '/payments', 404, valid);
        await assertLedger(a, first);
    });

    const cashInput = paymentInput(100000);
    const cash = await step('Partial cash payment allocates FIFO; invoice and ledger agree', async () => {
        const payment = await record(a, first, cashInput);
        await assertLedger(a, first);
        return payment;
    });
    await step('Identical payment retry is idempotent; altered or reused request ID denied', async () => {
        const replay = await post(a, paymentRoute(first), 200, cashInput);
        fields(replay, { replayed: true }, 'Payment replay');
        same(replay.payment._id, cash.id, 'Replay payment identity');
        fields(replay.invoice, financials(first), 'Replay balance');
        await post(a, paymentRoute(first), 409, { ...cashInput, amountPaise: 100001 });
        await post(a, paymentRoute(next), 409, cashInput);
        const repeats = await Promise.allSettled([1, 2].map(() =>
            post(a, paymentRoute(first), 200, cashInput)));
        requireSafe(repeats.every(row => row.status === 'fulfilled' &&
            row.value.replayed === true && row.value.payment._id === cash.id),
            'Concurrent replay did not preserve payment ID.');
        await assertLedger(a, first);
        await assertLedger(a, next);
    });

    const upi = await step('Complete invoice with synthetic UPI reference; duplicate reference and overpayment denied', async () => {
        const payment = await record(a, first, paymentInput(150000, 'upi', ref));
        await post(a, paymentRoute(next), 409, paymentInput(100, 'upi', ref.toLowerCase()));
        await post(a, paymentRoute(first), 409, paymentInput(1));
        const replay = await post(a, paymentRoute(first), 200, cashInput);
        same(replay.payment._id, cash.id, 'Paid invoice replay identity');
        fields(replay.invoice, financials(first), 'Paid invoice replay balance');
        await assertLedger(a, first);
        return payment;
    });

    await step('Two concurrent payments cannot overdraw the same invoice', async () => {
        const inputs = [paymentInput(200000), paymentInput(200000)];
        // Settle both HTTP operations before asserting. No automatic mutation retry.
        const outcomes = await Promise.allSettled(inputs.map(body =>
            a.request('POST', paymentRoute(second), [201, 409], body, { noStore: true })));
        requireSafe(outcomes.every(result => result.status === 'fulfilled'), 'Concurrent HTTP request failed.');
        const responses = outcomes.map(result => result.value);
        same(responses.filter(response => response.status === 201).length, 1, 'Concurrent winner count');
        same(responses.filter(response => response.status === 409).length, 1, 'Concurrent denial count');
        const winner = responses.findIndex(response => response.status === 201);
        update(second, inputs[winner], responses[winner].data);
        await assertLedger(a, second);
        await patch(a, invoiceRoute(second) + '/terms', 409, {
            discountAmountPaise: 10000, discountReason: 'After payment'
        });
    });

    await step('Same external reference and request ID are independent across tenants', async () => {
        const original = first.payments.find(row => row.id === upi.id);
        await record(t, external, {
            requestId: original.requestId, amountPaise: 50000,
            method: original.method, reference: original.reference
        });
        await assertLedger(t, external);
        await assertLedger(a, first);
    });

    await step('Archive one-time fee, block new issuance and preserve invoice snapshot', async () => {
        const archived = await patch(a, feeRoute(main, registrationFee) + '/status', 200, { status: 'archived' });
        same(archived.feeStructure.status, 'archived', 'Archived fee state');
        await patch(a, feeRoute(main, registrationFee) + '/status', 409, { status: 'active' });
        await post(a, invoiceBase(main), 409, invoiceInput(registrationFee, learner, null, date.tomorrow));
        assertInvoice((await get(a, invoiceRoute(registration))).invoice, registration);
    });

    await step('Withdraw learner, block new invoices, archive batch, collect historical balance', async () => {
        await patch(a, main.route + '/enrollments/' + main.enrollment + '/status', 200, { status: 'withdrawn' });
        // A duplicate monthly key would independently produce 409; use a new month.
        await post(a, invoiceBase(main), 409, invoiceInput(fee, learner, date.following, date.following + '-15'));
        const archived = await patch(a, main.route + '/status', 200, { status: 'archived' });
        same(archived.batch.status, 'archived', 'Archived batch state');
        await record(a, registration, paymentInput(90000, 'bank_transfer', ref + '-BANK'));
        await assertLedger(a, registration);
    });

    await step('Payment pages and immutable receipts reconcile without exposing internal metadata', async () => {
        const page = await get(a, paymentRoute(first) + '?page=2');
        exactRows(page.payments, [], '_id', 'Payment page two');
        fields(page.invoice, financials(first), 'Payment page two balance');
        await get(a, paymentRoute(first) + '?page=0', 400);
        const receipt = (await get(a, receiptRoute(first, upi))).receipt;
        assertReceipt(receipt, first, upi, false);
        await get(a, receiptRoute(next, upi), 404);
        await get(t, receiptRoute(first, upi), 403);
        await get(t, paymentRoute(external) + '/' + upi.id + '/receipt', 404);
        const cashReceipt = (await get(a, receiptRoute(first, cash))).receipt;
        assertReceipt(cashReceipt, first, cash, false);
    });

    async function dashboard(client, route, who, fixtures, page = 1) {
        const result = (await get(client, route + '?page=' + page)).dashboard;
        fields(result, { studentMembershipId: who, currency: 'INR',
            timeZone: 'Asia/Kolkata', page, hasMore: false }, 'Dashboard');
        assertTotals(result.summary, fixtures, result.asOfDate);
        exactRows(result.invoices, page === 1 ? fixtures.map(f => f.id) : [], 'invoiceId', 'Dashboard rows');
        result.invoices.forEach(row => assertInvoice(row, fixtures.find(f => f.id === row.invoiceId), true));
        assertRedacted(result);
        return result;
    }
    const studentDetail = f => S('/invoices/' + f.id);
    const childDetail = f => C('/invoices/' + f.id);
    const accessReceipt = (base, pay) => base + '/payments/' + pay.id + '/receipt';

    async function details(client, route, fixture) {
        const result = await get(client, route);
        assertInvoice(result.invoice, fixture, true);
        assertSchedule(result.invoice, fixture);
        exactRows(result.payments, fixture.payments.map(row => row.id), 'paymentId', 'Student receipt list');
        for (const row of result.payments) {
            assertReceipt(row, fixture, fixture.payments.find(pay => pay.id === row.paymentId), true);
        }
        assertRedacted(result);
    }

    await step('Student historical dashboard includes only own invoices; other learner and foreign tenant denied', async () => {
        await dashboard(s, S(''), learner, own);
        await dashboard(s, S(''), learner, own, 2);
        await dashboard(u, S(''), otherLearner, [second]);
        await dashboard(s, X('/my-finances'), outsideStudent, [external]);
        await get(s, studentDetail(second), 404);
        await get(u, studentDetail(first), 404);
        await get(s, studentDetail(external), 404);
        await get(s, X('/my-finances/invoices/' + first.id), 404);
        await details(s, studentDetail(first), first);
        assertReceipt((await get(s, accessReceipt(studentDetail(first), upi))).receipt, first, upi, true);
        await get(u, accessReceipt(studentDetail(first), upi), 404);
        await get(s, accessReceipt(studentDetail(next), upi), 404);
        await get(s, S('?page=0'), 400);
        // The actor's membership, not a supplied query ID, controls ownership.
        const ignored = (await get(s, S('?studentMembershipId=' + otherLearner))).dashboard;
        same(ignored.studentMembershipId, learner, 'Query override');
        exactRows(ignored.invoices, own.map(f => f.id), 'invoiceId', 'Query override rows');
    });

    const link = await step('Guardian access denied until learner consent and administrator approval', async () => {
        await get(p, C(''), 404);
        await get(p, childDetail(first), 404);
        await get(p, accessReceipt(childDetail(first), upi), 404);
        const request = await post(p, O('/guardian-requests'), 201, {
            studentMembershipId: learner, relationship: 'parent'
        });
        const decision = O('/guardian-requests/' + id(request.request._id) + '/decision');
        await patch(a, decision, 409, { action: 'approve', relationshipVerified: true });
        await patch(s, decision, 200, { action: 'confirm' });
        await get(p, C(''), 404);
        const approved = await patch(a, decision, 200, { action: 'approve', relationshipVerified: true });
        same(approved.request.status, 'approved', 'Guardian approval');
        const links = await get(a, O('/parent-student-links'));
        const matches = links.links.filter(row => row.studentMembershipId === learner &&
            row.parentMembershipId === guardian);
        same(matches.length, 1, 'Guardian link count');
        return id(matches[0]._id);
    });

    await step('Approved guardian receives scoped and redacted financial reports only', async () => {
        await dashboard(p, C(''), learner, own);
        await dashboard(p, C(''), learner, own, 2);
        await details(p, childDetail(first), first);
        assertReceipt((await get(p, accessReceipt(childDetail(first), upi))).receipt, first, upi, true);
        await get(p, childDetail(second), 404);
        await get(p, accessReceipt(childDetail(next), upi), 404);
        await get(p, O('/my-children/' + otherLearner + '/finances'), 404);
        await get(p, O('/my-children/' + outsideStudent + '/finances'), 404);
        await get(p, S(''), 403);
    });

    await step('Student and guardian suspension fail closed; restoration preserves historical finance', async () => {
        for (const [member, blocked] of [[learner, s], [guardian, p]]) {
            const route = O('/members/' + member + '/status');
            await patch(a, route, 200, { status: 'suspended' });
            if (blocked === s) {
                await get(s, S(''), 404);
                await get(p, C(''), 404);
                await get(p, childDetail(first), 404);
            } else {
                await get(p, C(''), 404);
                await get(p, accessReceipt(childDetail(first), upi), 404);
            }
            await patch(a, route, 200, { status: 'active' });
            await dashboard(s, S(''), learner, own);
            await dashboard(p, C(''), learner, own);
        }
    });

    await step('Guardian revocation denies dashboard, invoice and receipt without changing learner records', async () => {
        await patch(a, O('/parent-student-links/' + link + '/status'), 200, { status: 'revoked' });
        await get(p, C(''), 404);
        await get(p, childDetail(first), 404);
        await get(p, accessReceipt(childDetail(first), upi), 404);
        await dashboard(s, S(''), learner, own);
    });

    await step('Admin analytics reconcile all invoice, payment, method and batch totals, including archive', async () => {
        const totals = await assertAnalytics(a, O, all);
        fields(totals.summary, {
            invoiceCount: 4, totalAmountPaise: 925000, discountAmountPaise: 35000,
            payableAmountPaise: 890000, amountPaidPaise: 540000, balancePaise: 350000,
            paidInvoiceCount: 2, partiallyPaidInvoiceCount: 1, unpaidInvoiceCount: 1,
            paymentCount: 4, collectionRatePercentage: 60.67
        }, 'Final institute totals');
        same(totals.batches.find(row => row.batchId === main.batch).batchStatus,
            'archived', 'Historical analytics batch state');
        await assertAnalytics(a, O, own, main.batch);
        await assertAnalytics(a, O, [second], secondary.batch);
        await assertAnalytics(a, O, all, null, 2);
        await assertAnalytics(t, X, [external]);
        for (const f of all) await assertLedger(a, f);
        await assertLedger(t, external);
    });
}

module.exports = { runFinance };
