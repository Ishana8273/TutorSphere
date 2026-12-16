// Pure helpers: never change the original records or their identifiers.
export const statusText = value => String(value ?? '')
    .replaceAll('_', ' ')
    .trim();

const normalize = value => String(value ?? '').trim().toLocaleLowerCase('en-IN');

export function availableStatuses(records) {
    return [...new Set(records.map(record => record.status).filter(Boolean))]
        .sort((a, b) => statusText(a).localeCompare(statusText(b), 'en-IN'));
}

export function visibleRecords(records, query = '', status = '', sort = 'original') {
    const words = normalize(query).split(/\s+/).filter(Boolean);
    const result = records.filter(record => {
        if (status && record.status !== status) return false;
        const searchable = normalize([
            record.title,
            record.details,
            statusText(record.status)
        ].join(' '));
        return words.every(word => searchable.includes(word));
    });

    if (sort === 'ascending' || sort === 'descending') {
        const direction = sort === 'ascending' ? 1 : -1;
        result.sort((a, b) => direction * String(a.title ?? '').localeCompare(
            String(b.title ?? ''), 'en-IN', { numeric: true, sensitivity: 'base' }
        ));
    }

    return result;
}

export function statusTone(value) {
    if (['active', 'present', 'published', 'results_published', 'graded', 'paid', 'approved'].includes(value)) {
        return 'positive';
    }
    if (['pending', 'draft', 'unmarked', 'confirmed', 'submitted', 'partially_paid', 'scheduled', 'late'].includes(value)) {
        return 'attention';
    }
    if (['suspended', 'revoked', 'rejected', 'declined', 'absent', 'overdue'].includes(value)) {
        return 'negative';
    }
    return 'neutral';
}
