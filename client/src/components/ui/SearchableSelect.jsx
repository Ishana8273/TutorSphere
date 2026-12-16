import { useId, useState } from 'react';
import './ui.css';

export default function SearchableSelect({
    name,
    label,
    options = [],
    value,
    defaultValue = '',
    onChange,
    required = false,
    disabled = false,
    placeholder = 'Select…'
}) {
    const fieldId = useId();
    const [query, setQuery] = useState('');
    const [internalValue, setInternalValue] = useState(defaultValue);
    const selected = value ?? internalValue;
    const term = query.trim().toLocaleLowerCase();
    const matches = options.filter(([, title]) =>
        String(title).toLocaleLowerCase().includes(term)
    );
    const visible = options.filter(([id, title]) =>
        id === selected || String(title).toLocaleLowerCase().includes(term)
    );
    const available = options.some(([id]) => id === selected);
    return (
        <div className="ts-search-select">
            <label htmlFor={`${fieldId}-search`}>
                Search {label.toLocaleLowerCase()}
            </label>
            <div className="ts-search-select-input">
                <input
                    id={`${fieldId}-search`}
                    type="search"
                    value={query}
                    disabled={disabled}
                    placeholder="Type a name or code"
                    onChange={event => setQuery(event.target.value)}
                />
                {query && (
                    <button
                        type="button"
                        disabled={disabled}
                        onClick={() => setQuery('')}
                    >
                        Clear
                    </button>
                )}
            </div>
            <label htmlFor={fieldId}>{label}</label>
            <select
                id={fieldId}
                name={name}
                value={available ? selected : ''}
                required={required}
                disabled={disabled}
                onChange={event => {
                    const next = event.target.value;
                    if (value === undefined) setInternalValue(next);
                    onChange?.(next);
                    setQuery('');
                }}
            >
                <option value="">{placeholder}</option>
                {visible.map(([id, title]) => (
                    <option key={id} value={id}>{title}</option>
                ))}
            </select>
            {term && (
                <small role="status">
                    {matches.length
                        ? `${matches.length} matching options`
                        : 'No matches. Clear the search to see all options.'}
                </small>
            )}
        </div>
    );
}
