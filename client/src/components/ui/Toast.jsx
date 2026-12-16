import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ToastContext } from './toastContext';
import './ui.css';

function ToastItem({ item, dismiss }) {
    const [paused, setPaused] = useState(false);

    useEffect(() => {
        if (paused || item.type === 'error') return;

        const timer = setTimeout(
            () => dismiss(item.id),
            5000
        );

        return () => clearTimeout(timer);
    }, [dismiss, item.id, item.type, paused]);

    return (
        <div
            className={`ts-toast ts-toast-${item.type}`}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocus={() => setPaused(true)}
            onBlur={event => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                    setPaused(false);
                }
            }}
        >
            <div className="ts-toast-symbol" aria-hidden="true">
                {item.type === 'success' ? '✓' : '!'}
            </div>
            <div
                className="ts-toast-copy"
                role={item.type === 'error' ? 'alert' : 'status'}
            >
                <strong>
                    {item.type === 'success' ? 'Success' : 'Action needs attention'}
                </strong>
                <p>{item.message}</p>
            </div>
            <button
                type="button"
                className="ts-toast-close"
                aria-label="Dismiss notification"
                onClick={() => dismiss(item.id)}
            >
                ×
            </button>
        </div>
    );
}

export default function ToastProvider({ children }) {
    const [items, setItems] = useState([]);
    const nextId = useRef(0);

    const dismiss = useCallback(id => {
        setItems(previous => previous.filter(item => item.id !== id));
    }, []);

    const clear = useCallback(() => {
        setItems([]);
    }, []);

    const notify = useCallback((message, type = 'success') => {
        if (!message) return;

        const item = {
            id: ++nextId.current,
            message: String(message),
            type: type === 'error' ? 'error' : 'success'
        };

        setItems(previous => [...previous, item].slice(-4));
    }, []);

    const value = useMemo(
        () => ({ notify, clear }),
        [notify, clear]
    );

    return (
        <ToastContext.Provider value={value}>
            {children}
            <div className="ts-toast-region" aria-label="Notifications">
                {items.map(item => (
                    <ToastItem
                        key={item.id}
                        item={item}
                        dismiss={dismiss}
                    />
                ))}
            </div>
        </ToastContext.Provider>
    );
}
