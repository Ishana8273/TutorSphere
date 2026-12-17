'use strict';

const { requireSafe } = require('./isolation.cjs');

const METHODS = ['cash', 'upi', 'bank_transfer'];
const IST = 19800000;
const DAY = 86400000;

function same(actual, expected, label) {
    requireSafe(actual === expected, label + ' mismatch.');
}

function fields(actual, expected, label) {
    requireSafe(actual && typeof actual === 'object', label + ' missing.');
    for (const [key, value] of Object.entries(expected)) {
        same(actual[key], value, label + '.' + key);
    }
}

function id(value) {
    requireSafe(typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value),
        'Expected a returned MongoDB ID.');
    return value;
}

function exactRows(rows, ids, key, label) {
    requireSafe(Array.isArray(rows), label + ' missing.');
    same(rows.length, ids.length, label + ' length');
    same(new Set(rows.map(row => row[key])).size, ids.length, label + ' unique IDs');
    requireSafe(ids.every(value => rows.some(row => row[key] === value)),
        label + ' unexpected or missing IDs.');
}

function dateAt(epoch = Date.now(), offset = 0) {
    return new Date(epoch + IST + offset * DAY).toISOString().slice(0, 10);
}

function dates(now = Date.now()) {
    const today = dateAt(now);
    const calendar = new Date(today + 'T00:00:00.000Z');
    const previous = new Date(Date.UTC(calendar.getUTCFullYear(),
        calendar.getUTCMonth(), 0)).toISOString().slice(0, 7);
    return {
        previous, current: today.slice(0, 7), today,
        following: new Date(Date.UTC(calendar.getUTCFullYear(),
            calendar.getUTCMonth() + 1, 1)).toISOString().slice(0, 7),
        yesterday: dateAt(now, -1), tomorrow: dateAt(now, 1),
        later: dateAt(now, 15)
    };
}

function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + 'T00:00:00.000Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function amount(value) {
    requireSafe(Number.isSafeInteger(value) && value >= 0, 'Invalid integer paise.');
    return value;
}

// Expectations are derived only from test inputs and successful operation
// identities, never from the application's returned balance or totals.
function financials(fixture) {
    const gross = amount(fixture.gross);
    const discount = amount(fixture.discount);
    const paid = amount(fixture.paid);
    const payable = gross - discount;
    requireSafe(payable > 0 && paid <= payable, 'Invalid expected invoice.');
    const balance = payable - paid;
    return {
        totalAmountPaise: gross,
        discountAmountPaise: discount,
        payableAmountPaise: payable,
        amountPaidPaise: paid,
        balancePaise: balance,
        status: balance === 0 ? 'paid' : paid === 0 ? 'unpaid' : 'partially_paid'
    };
}

function schedule(fixture, asOfDate) {
    requireSafe(validDate(asOfDate), 'Invalid server as-of date.');
    const totals = financials(fixture);
    const plan = fixture.plan || [];
    const items = plan.length ? plan : [{
        dueDate: fixture.dueDate, amountPaise: totals.payableAmountPaise
    }];
    let remaining = fixture.paid;
    // Compute allocation using cumulative thresholds rather than trusting API rows.
    const installments = items.map((item, index) => {
        const paid = Math.min(item.amountPaise, remaining);
        remaining -= paid;
        const balance = item.amountPaise - paid;
        return {
            number: index + 1, dueDate: item.dueDate, amountPaise: item.amountPaise,
            paidAmountPaise: paid, balancePaise: balance,
            status: balance === 0 ? 'paid' : paid === 0 ? 'unpaid' : 'partially_paid',
            overdue: balance > 0 && item.dueDate < asOfDate
        };
    });
    const sum = rows => rows.reduce((acc, row) => acc + row.balancePaise, 0);
    same(remaining, 0, 'Expected allocation remainder');
    same(sum(installments), totals.balancePaise, 'Expected allocation balance');
    return {
        ...totals, invoiceId: fixture.id, currency: 'INR',
        timeZone: 'Asia/Kolkata', asOfDate, hasInstallmentPlan: plan.length > 0,
        effectiveDueDate: items.at(-1).dueDate,
        overdueAmountPaise: sum(installments.filter(row => row.overdue)),
        dueTodayAmountPaise: sum(installments.filter(row => row.dueDate === asOfDate)),
        nextOutstandingDueDate: installments.find(row => row.balancePaise > 0)?.dueDate ?? null,
        installments
    };
}

function assertInvoice(actual, fixture, view = false) {
    fields(actual, {
        [view ? 'invoiceId' : '_id']: fixture.id,
        ...financials(fixture)
    }, 'Invoice');
    if (!view) {
        fields(actual, {
            organizationId: fixture.org, batchId: fixture.batch,
            studentMembershipId: fixture.learner, feeStructureId: fixture.fee,
            billingPeriod: fixture.billingPeriod, currency: 'INR',
            dueDate: fixture.dueDate, feeCode: fixture.feeCode,
            feeName: fixture.feeName
        }, 'Invoice scope');
        if (fixture.components) {
            same(actual.components?.length, fixture.components.length, 'Invoice components');
            fixture.components.forEach((component, index) =>
                fields(actual.components[index], component, 'Invoice component snapshot'));
        }
    }
}

function assertSchedule(actual, fixture) {
    requireSafe(actual && typeof actual === 'object', 'Schedule missing.');
    // Allow an IST midnight crossover while the HTTP call is in flight.
    requireSafe([dateAt(Date.now(), -1), dateAt()].includes(actual.asOfDate),
        'Schedule server date is not current IST.');
    const { installments, ...expected } = schedule(fixture, actual.asOfDate);
    fields(actual, expected, 'Schedule');
    exactRows(actual.installments, installments.map(row => row.number), 'number', 'Installments');
    installments.forEach((row, index) => fields(actual.installments[index], row, 'Installment'));
}

function summary(fixtures, asOfDate) {
    const result = {
        invoiceCount: fixtures.length, paidInvoiceCount: 0,
        unpaidInvoiceCount: 0, partiallyPaidInvoiceCount: 0,
        totalAmountPaise: 0, discountAmountPaise: 0, payableAmountPaise: 0,
        amountPaidPaise: 0, balancePaise: 0, overdueAmountPaise: 0,
        dueTodayAmountPaise: 0, nextOutstandingDueDate: null
    };
    const money = Object.keys(result).filter(key => key.endsWith('Paise'));
    for (const fixture of fixtures) {
        const row = schedule(fixture, asOfDate);
        const count = {
            paid: 'paidInvoiceCount', unpaid: 'unpaidInvoiceCount',
            partially_paid: 'partiallyPaidInvoiceCount'
        }[row.status];
        result[count]++;
        for (const key of money) result[key] = amount(result[key] + row[key]);
        if (row.nextOutstandingDueDate &&
            (!result.nextOutstandingDueDate || row.nextOutstandingDueDate < result.nextOutstandingDueDate)) {
            result.nextOutstandingDueDate = row.nextOutstandingDueDate;
        }
    }
    return result;
}

function methods(fixtures) {
    return METHODS.map(method => {
        const rows = fixtures.flatMap(f => f.payments).filter(p => p.method === method);
        return {
            method, paymentCount: rows.length,
            amountPaise: rows.reduce((sum, row) => amount(sum + row.amountPaise), 0)
        };
    });
}

function assertTotals(actual, fixtures, asOfDate, analytics = false) {
    requireSafe([dateAt(Date.now(), -1), dateAt()].includes(asOfDate),
        'Summary server date is not current IST.');
    const expected = summary(fixtures, asOfDate);
    if (analytics) {
        expected.paymentCount = fixtures.flatMap(row => row.payments).length;
        expected.collectionRatePercentage = expected.payableAmountPaise
            ? Math.round(expected.amountPaidPaise / expected.payableAmountPaise * 10000) / 100
            : null;
    }
    fields(actual, expected, 'Financial summary');
}

function assertMethods(actual, fixtures) {
    const expected = methods(fixtures);
    exactRows(actual, METHODS, 'method', 'Payment methods');
    expected.forEach((row, index) => fields(actual[index], row, 'Payment method'));
    same(expected.reduce((sum, row) => sum + row.amountPaise, 0),
        fixtures.reduce((sum, row) => sum + row.paid, 0), 'Expected ledger reconciliation');
}

function assertRedacted(value) {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
        requireSafe(!/^(reference|requestId|recordedBy|issuedBy|configuredBy|configuredAt|discountReason)$/i.test(key),
            'Student or guardian response exposed internal financial metadata.');
        assertRedacted(item);
    }
}

function assertReceipt(actual, fixture, payment, redacted) {
    fields(actual, {
        receiptNumber: 'TS-' + payment.id.toUpperCase(), paymentId: payment.id,
        invoiceId: fixture.id, organizationId: fixture.org, batchId: fixture.batch,
        studentMembershipId: fixture.learner, feeCode: fixture.feeCode,
        feeName: fixture.feeName, billingPeriod: fixture.billingPeriod,
        currency: 'INR', amountPaise: payment.amountPaise, method: payment.method
    }, 'Receipt');
    requireSafe(typeof actual.recordedAt === 'string' &&
        Number.isFinite(Date.parse(actual.recordedAt)), 'Receipt timestamp missing.');
    if (redacted) assertRedacted(actual);
    else same(actual.reference, payment.reference ?? null, 'Receipt reference');
    for (const key of ['requestId', 'recordedBy', 'balancePaise']) {
        requireSafe(!Object.hasOwn(actual, key), 'Receipt exposed internal or mutable metadata.');
    }
}

module.exports = {
    same, fields, id, exactRows, dateAt, dates, financials, schedule,
    assertInvoice, assertSchedule, summary, methods, assertTotals,
    assertMethods, assertRedacted, assertReceipt
};
