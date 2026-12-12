function validDate(value) {
    if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(value + "T00:00:00.000Z");
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validTerms(invoice, terms) {
    if (!terms || !Number.isSafeInteger(invoice.totalAmountPaise) || invoice.totalAmountPaise < 1) return false;
    const { discountAmountPaise: discount, discountReason: reason, installments } = terms;
    if (!Number.isSafeInteger(discount) || discount < 0 || discount >= invoice.totalAmountPaise) return false;
    if (discount > 0 ? typeof reason !== "string" || reason.trim().length < 3 || reason.length > 500 : reason != null) return false;
    if (!Array.isArray(installments) || installments.length > 12 || installments.length === 1 || (!discount && !installments.length)) return false;
    let sum = 0;
    let previous = "";
    for (const row of installments) {
        if (!row || !validDate(row.dueDate) || row.dueDate <= previous ||
            (invoice.frequency === "monthly" && row.dueDate < invoice.billingKey + "-01") ||
            !Number.isSafeInteger(row.amountPaise) || row.amountPaise < 1 || row.amountPaise > invoice.totalAmountPaise) return false;
        previous = row.dueDate;
        sum += row.amountPaise;
    }
    return !installments.length || sum === invoice.totalAmountPaise - discount;
}

function invoiceFinancials(invoice) {
    const total = invoice.totalAmountPaise;
    const paid = invoice.amountPaidPaise;
    const terms = invoice.terms;
    if (!Number.isSafeInteger(total) || total < 1 || total > 100000000 || !validDate(invoice.dueDate) ||
        (terms != null && (!validTerms(invoice, terms) || !(terms.configuredAt instanceof Date) ||
            !Number.isFinite(terms.configuredAt.getTime()) || !/^[a-fA-F0-9]{24}$/.test(String(terms.configuredBy))))) {
        throw new Error("Invalid invoice financial terms.");
    }
    const discountAmountPaise = terms?.discountAmountPaise ?? 0;
    const payableAmountPaise = total - discountAmountPaise;
    if (!Number.isSafeInteger(paid) || paid < 0 || paid > payableAmountPaise) throw new Error("Invalid invoice balance.");
    const balancePaise = payableAmountPaise - paid;
    return { discountAmountPaise, payableAmountPaise, balancePaise,
        effectiveDueDate: terms?.installments?.length ? terms.installments[terms.installments.length - 1].dueDate : invoice.dueDate,
        status: balancePaise === 0 ? "paid" : paid === 0 ? "unpaid" : "partially_paid" };
}

module.exports = { validDate, validTerms, invoiceFinancials };
