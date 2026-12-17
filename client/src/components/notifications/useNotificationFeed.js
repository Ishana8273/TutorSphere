import { useCallback, useEffect, useRef, useState } from 'react';
import { workspaceRead, workspaceWrite } from '../../api';

const EMPTY = { page: 1, unread: false };

export function useNotificationFeed({ orgId, role, userId, enabled }) {
    const scope = orgId && role && userId ? [userId, orgId, role].join(':') : '';
    // A fresh identity/availability transition gets a new key, even when
    // the same account returns to the same tenant immediately after logout.
    const identity = scope + ':' + String(enabled);
    const [transition, setTransition] = useState({ identity, serial: 0 });
    if (transition.identity !== identity) {
        setTransition({ identity, serial: transition.serial + 1 });
    }
    const [selection, setSelection] = useState(null);
    const query = selection?.scope === scope ? selection : EMPTY;
    const { page, unread } = query;
    const [result, setResult] = useState(null);
    const [revision, setRevision] = useState(0);
    const requestKey = [scope, transition.serial, page, unread, revision].join(':');
    const generation = useRef(0);

    const reload = useCallback(() => {
        generation.current++;
        setRevision(value => value + 1);
    }, []);

    useEffect(() => {
        if (!scope || !enabled) return undefined;
        let stopped = false;
        let pending = false;
        const ticket = ++generation.current;

        async function load() {
            if (stopped || pending || document.visibilityState === 'hidden') return;
            pending = true;
            // Clear prior records before a fresh authorization check. They
            // must not survive denied access or a guardian-link revocation.
            setResult({ requestKey, loading: true });
            try {
                const data = await workspaceRead(
                    orgId,
                    '/notifications?' + new URLSearchParams({
                        role, page: String(page), unread: String(unread)
                    }),
                    { fresh: true }
                );
                if (!stopped && ticket === generation.current && document.visibilityState !== 'hidden') {
                    setResult({ requestKey, data });
                }
            } catch (error) {
                if (!stopped && ticket === generation.current && document.visibilityState !== 'hidden') {
                    setResult({ requestKey, error: error.message });
                }
            } finally {
                pending = false;
            }
        }

        function visibility() {
            if (document.visibilityState === 'hidden') {
                generation.current++;
                setResult(null);
            } else {
                // Cancel any response from the previously visible period.
                reload();
            }
        }

        const initial = window.setTimeout(load, 0);
        const interval = window.setInterval(load, 60000);
        document.addEventListener('visibilitychange', visibility);
        return () => {
            stopped = true;
            window.clearTimeout(initial);
            window.clearInterval(interval);
            document.removeEventListener('visibilitychange', visibility);
        };
    }, [scope, enabled, orgId, role, page, unread, requestKey, reload]);

    const choose = (newPage, newUnread) => {
        setSelection({ scope, page: newPage, unread: newUnread });
    };
    const current = enabled && scope && transition.identity === identity && result?.requestKey === requestKey ? result : null;

    return {
        data: current?.data || null,
        error: current?.error || '',
        loading: !current || !!current.loading,
        page, unread, choose, reload,
        async write(path, method, body) {
            const response = await workspaceWrite(
                orgId,
                '/notifications' + path + '?role=' + encodeURIComponent(role),
                method,
                body
            );
            reload();
            return response;
        }
    };
}
