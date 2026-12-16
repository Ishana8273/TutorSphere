import { useId, useState } from 'react';
import { availableStatuses, statusText, statusTone, visibleRecords } from './tableModel';
import './ui.css';

export function EmptyState({ title, description, onClear }) {
    return (
        <div className="ts-empty-state">
            <svg viewBox="0 0 48 48" width="48" height="48" fill="none" aria-hidden="true">
                <rect x="8" y="11" width="32" height="28" rx="6" stroke="currentColor" strokeWidth="1.6" />
                <path d="M16 20h16M16 26h10M16 32h6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
            <strong>{title}</strong>
            <p>{description}</p>
            {onClear && <button type="button" onClick={onClear}>Clear filters</button>}
        </div>
    );
}

export default function DataTable({
    title,
    records,
    emptyMessage = 'There are no records in the current view yet.',
    firstColumn = 'Record',
    actionColumn = 'Actions'
}) {
    const headingId = useId();
    const [query, setQuery] = useState('');
    const [status, setStatus] = useState('');
    const [sort, setSort] = useState('original');
    const statuses = availableStatuses(records);
    const selectedStatus = statuses.includes(status) ? status : '';
    const filtered = visibleRecords(records, query, selectedStatus, sort);
    const hasStatus = statuses.length > 0;
    const hasActions = records.some(record => record.actions != null);
    const changed = Boolean(query || status || sort !== 'original');

    function clear() {
        setQuery('');
        setStatus('');
        setSort('original');
    }

    return (
        <article className="card ts-data-card" aria-labelledby={headingId}>
            <header className="ts-data-heading">
                <div>
                    <h2 id={headingId}>{title}</h2>
                    <small>Search and filters apply to loaded records only.</small>
                </div>
                <span className="ts-record-count" role="status" aria-live="polite">
                    {filtered.length} of {records.length} loaded
                </span>
            </header>
            <div className="ts-data-toolbar">
                <label className="ts-data-search">
                    Search records
                    <input
                        type="search"
                        value={query}
                        placeholder={`Search ${title.toLocaleLowerCase()}…`}
                        onChange={event => setQuery(event.target.value)}
                    />
                </label>
                {hasStatus && (
                    <label>
                        Status
                        <select value={selectedStatus} onChange={event => setStatus(event.target.value)}>
                            <option value="">All statuses</option>
                            {statuses.map(value => (
                                <option key={value} value={value}>{statusText(value)}</option>
                            ))}
                        </select>
                    </label>
                )}
                <label>
                    Order
                    <select value={sort} onChange={event => setSort(event.target.value)}>
                        <option value="original">Original order</option>
                        <option value="ascending">A–Z / ascending</option>
                        <option value="descending">Z–A / descending</option>
                    </select>
                </label>
                {changed && <button type="button" onClick={clear}>Reset</button>}
            </div>
            {!records.length ? (
                <EmptyState title="No records yet" description={emptyMessage} />
            ) : !filtered.length ? (
                <EmptyState
                    title="No matching records"
                    description="Try another search term or clear your filters. Other server pages may contain matches."
                    onClear={clear}
                />
            ) : (
                <div className="ts-table-scroll" tabIndex={0} role="region" aria-label={`${title} records`}>
                    <table className="ts-data-table">
                        <thead>
                            <tr>
                                <th scope="col" aria-sort={sort === 'original' ? 'none' : sort}>{firstColumn}</th>
                                <th scope="col">Details</th>
                                {hasStatus && <th scope="col">Status</th>}
                                {hasActions && <th scope="col">{actionColumn}</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map(record => (
                                <tr key={record.id}>
                                    <th scope="row">{record.title}</th>
                                    <td>{record.details || '—'}</td>
                                    {hasStatus && (
                                        <td>
                                            {record.status ? (
                                                <span className={`ts-record-status ts-record-status-${statusTone(record.status)}`}>
                                                    {statusText(record.status)}
                                                </span>
                                            ) : '—'}
                                        </td>
                                    )}
                                    {hasActions && <td><div className="ts-data-actions">{record.actions}</div></td>}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </article>
    );
}
