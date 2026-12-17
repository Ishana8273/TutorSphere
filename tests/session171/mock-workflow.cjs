'use strict';

// Synthetic driver only. Negative statuses are scripted; this does not test
// backend authorization, MongoDB transactions, server validation or SMTP.
const assert = require('node:assert/strict');
const { runFinance } = require('./finance.cjs');
const { contractRoute } = require('./contract.cjs');
const { dateAt, financials, schedule, summary, methods } = require('./oracle.cjs');

const oid = n => n.toString(16).padStart(24, '0');
const clone = value => JSON.parse(JSON.stringify(value));

async function replay({ corruptLedger = false } = {}) {
    const [org, outside, learner, outsideStudent, teacher, guardian, otherLearner,
        outsideTutor, adminId, linkId, guardianRequest] =
        Array.from({ length: 11 }, (_, i) => oid(i + 1));
    let serial = 100;
    const nextId = () => oid(serial++);
    const batches = new Map();
    const fees = new Map();
    const invoices = new Map();
    const enrollment = new Map();
    let count = 0;
    let requests = 0;
    let negative = 0;
    const coverage = new Set();
    const financeRoutes = require('./route-contract.json').organizationRoutes.filter(
        row => /fee-structures|invoices|finances|finance-analytics/.test(row.path));
    const matcher = pattern => new RegExp('^/organizations' + pattern
        .replace(/:[a-zA-Z]+/g, '[a-f0-9]{24}') + '$');
    const mark = (method, path) => {
        const row = financeRoutes.find(r => r.method === method && matcher(r.path).test(path));
        if (row) coverage.add(method + ' ' + row.path);
    };
    const scoped = (tenant, batch, who) => [...invoices.values()].filter(f =>
        f.org === tenant && (!batch || f.batch === batch) && (!who || f.learner === who));
    const pageOf = query => Number(query.get('page') || 1);
    const pageRows = (rows, page) => rows.slice((page - 1) * 50, page * 50);
    const ledgerRow = (f, p) => ({
        ...p, _id: p.id, organizationId: f.org, batchId: f.batch, invoiceId: f.id,
        studentMembershipId: f.learner, currency: 'INR'
    });
    const invoice = f => ({
        _id: f.id, organizationId: f.org, batchId: f.batch, studentMembershipId: f.learner,
        feeStructureId: f.fee, feeName: f.feeName, feeCode: f.feeCode,
        billingPeriod: f.billingPeriod, dueDate: f.dueDate, currency: 'INR',
        components: f.components, terms: f.terms, ...financials(f)
    });
    const receipt = (f, payment, redacted = false) => ({
        receiptNumber: 'TS-' + payment.id.toUpperCase(), paymentId: payment.id,
        invoiceId: f.id, organizationId: f.org, batchId: f.batch,
        studentMembershipId: f.learner, feeName: f.feeName, feeCode: f.feeCode,
        billingPeriod: f.billingPeriod, currency: 'INR', amountPaise: payment.amountPaise,
        method: payment.method, recordedAt: '2026-12-12T00:00:00.000Z',
        ...(redacted ? {} : { reference: payment.reference ?? null })
    });
    const totals = (rows, day) => ({
        summary: {
            ...summary(rows, day),
            paymentCount: rows.flatMap(f => f.payments).length,
            collectionRatePercentage: rows.length ? Math.round(
                rows.reduce((sum, f) => sum + f.paid, 0) /
                rows.reduce((sum, f) => sum + f.gross - f.discount, 0) * 10000) / 100 : null
        },
        paymentMethods: methods(rows)
    });

    function respond(actor, method, path, query, body, status) {
        const [, , tenant, kind, rid, sub, child, leaf, payId, action] = path.split('/');
        const page = pageOf(query);
        const day = dateAt();
        if (!kind) return { membership: { _id: outsideTutor } };
        if (kind === 'courses') return { course: { _id: nextId(), ...body } };
        if (kind === 'members') return {};
        if (kind === 'guardian-requests') return {
            request: { _id: guardianRequest, status: body.action === 'approve' ? 'approved' : 'pending' }
        };
        if (kind === 'parent-student-links') return {
            links: [{ _id: linkId, studentMembershipId: learner, parentMembershipId: guardian }]
        };
        if (kind === 'finance-analytics') {
            const batch = query.get('batchId');
            const rows = scoped(tenant, batch);
            const ids = [...new Set(rows.map(f => f.batch))];
            return { analytics: {
                currency: 'INR', timeZone: 'Asia/Kolkata', batchId: batch, asOfDate: day,
                ...totals(rows, day), batchCount: ids.length, page, hasMore: false,
                batches: pageRows(ids, page).map(batchId => ({
                    batchId, batchName: batches.get(batchId).name,
                    batchStatus: batches.get(batchId).status,
                    ...totals(rows.filter(f => f.batch === batchId), day)
                }))
            } };
        }
        if (kind === 'my-finances' || kind === 'my-children') {
            const who = kind === 'my-children' ? rid :
                actor === 'other' ? otherLearner : tenant === outside ? outsideStudent : learner;
            const chunks = path.split('/');
            const invoiceId = kind === 'my-children' ? chunks[7] : chunks[5];
            const paymentId = kind === 'my-children' ? chunks[9] : chunks[7];
            if (!invoiceId) {
                const rows = scoped(tenant, null, who);
                return { dashboard: {
                    studentMembershipId: who, asOfDate: day, timeZone: 'Asia/Kolkata',
                    currency: 'INR', page, hasMore: false, summary: summary(rows, day),
                    invoices: pageRows(rows, page).map(f => schedule(f, day))
                } };
            }
            const f = invoices.get(invoiceId);
            if (paymentId) return { receipt: receipt(f, f.payments.find(p => p.id === paymentId), true) };
            return { invoice: schedule(f, day), payments: f.payments.map(p => receipt(f, p, true)) };
        }
        assert.equal(kind, 'batches');
        if (!rid) {
            const batch = { _id: nextId(), ...body, organizationId: tenant, status: 'active' };
            batches.set(batch._id, batch);
            return { batch };
        }
        const batch = batches.get(rid);
        if (sub === 'status') {
            batch.status = body.status;
            return { batch };
        }
        if (sub === 'enrollments') {
            if (!child) {
                const row = { _id: nextId(), status: 'active', ...body };
                enrollment.set(row._id, row);
                return { enrollment: row };
            }
            const row = enrollment.get(child);
            row.status = body.status;
            return { enrollment: row };
        }
        if (sub === 'fee-structures') {
            if (!child && method === 'POST') {
                const fee = { _id: nextId(), ...body, organizationId: tenant,
                    batchId: rid, currency: 'INR', code: body.code.trim().toUpperCase(), status: 'draft' };
                fees.set(fee._id, fee);
                return { feeStructure: { ...fee, totalAmountPaise: fee.components.reduce((sum, c) => sum + c.amountPaise, 0) } };
            }
            const view = fee => ({ ...fee, totalAmountPaise: fee.components.reduce((sum, c) => sum + c.amountPaise, 0) });
            if (!child) return { feeStructures: [...fees.values()].filter(f => f.batchId === rid &&
                (!query.get('status') || query.get('status') === f.status)).map(view) };
            const fee = fees.get(child);
            if (method === 'PATCH') {
                Object.assign(fee, body);
                if (body.status === 'active') fee.activatedAt ||= '2026-12-12T00:00:00.000Z';
            }
            return { feeStructure: view(fee) };
        }
        assert.equal(sub, 'invoices');
        if (!child && method === 'POST') {
            const fee = fees.get(body.feeStructureId);
            const f = {
                id: nextId(), org: tenant, batch: rid, learner: body.studentMembershipId,
                fee: fee._id, feeName: fee.name, feeCode: fee.code, billingPeriod: body.billingPeriod ?? null,
                dueDate: body.dueDate, components: fee.components,
                gross: fee.components.reduce((sum, c) => sum + c.amountPaise, 0),
                paid: 0, discount: 0, plan: [], payments: [], terms: null
            };
            invoices.set(f.id, f);
            return { invoice: invoice(f) };
        }
        if (!child) return {
            invoices: pageRows(scoped(tenant, rid, query.get('studentMembershipId')), page).map(invoice),
            page, hasMore: false
        };
        const f = invoices.get(child);
        if (!leaf) return { invoice: invoice(f) };
        if (leaf === 'terms') {
            f.discount = body.discountAmountPaise;
            f.plan = body.installments || [];
            f.terms = { ...body, installments: f.plan };
            return { invoice: invoice(f) };
        }
        if (leaf === 'payment-schedule') return { schedule: schedule(f, day) };
        assert.equal(leaf, 'payments');
        if (payId) return { receipt: receipt(f, f.payments.find(p => p.id === payId)) };
        if (method === 'GET') {
            const rows = pageRows(f.payments, page).map(p => ledgerRow(f, p));
            if (corruptLedger && rows.length) rows[0].amountPaise++;
            return { invoice: invoice(f), payments: rows, page, hasMore: false };
        }
        if (status === 200) {
            const p = f.payments.find(row => row.requestId === body.requestId);
            return { invoice: invoice(f), payment: ledgerRow(f, p), replayed: true };
        }
        const p = { ...body, id: nextId() };
        f.paid += p.amountPaise;
        f.payments.push(p);
        return { invoice: invoice(f), payment: ledgerRow(f, p), replayed: false };
    }

    function actor(name, access = 'synthetic') {
        return { id: adminId, client: {
            access,
            async request(method, route, expected, body = {}) {
                requests++;
                assert(contractRoute(method, route), 'Synthetic route is absent from archive.');
                const [pathname, query] = route.split('?');
                mark(method, pathname);
                // Only the concurrency case derives status from synthetic balance.
                let status = expected;
                if (Array.isArray(expected)) {
                    const f = invoices.get(pathname.split('/')[6]);
                    status = f.paid + body.amountPaise > f.gross - f.discount ? 409 : 201;
                }
                if (status >= 400) {
                    negative++;
                    return { status };
                }
                return { data: clone(respond(name, method, pathname,
                    new URLSearchParams(query), body, status)), status };
            }
        } };
    }
    await runFinance({
        org, outside, learner, outsideStudent, teacher, guardian, otherLearner,
        admin: actor('admin'), tutor: actor('tutor'), student: actor('student'),
        parent: actor('parent'), other: actor('other'), anonymous: actor('anonymous', '').client,
        step: async (_label, fn) => {
            const result = await fn();
            count++;
            return result;
        }
    });
    assert.equal(coverage.size, financeRoutes.length, 'Not all archived finance routes traversed.');
    return { count, requests, negative, routes: coverage.size };
}

module.exports = { replay };
