// Cache pending work only. Completed protected data is never kept in this pool.
export function createReadPool({ maxPending = 64 } = {}) {
    let revision = 0;
    const pending = new Map();

    function invalidate() {
        revision += 1;
        pending.clear();
    }

    function assertCurrent(expected) {
        if (expected !== revision) {
            throw new Error('Request discarded because the workspace or data changed. Please refresh.');
        }
    }

    async function read(key, task, { fresh = false } = {}) {
        const expected = revision;
        let flight = fresh ? undefined : pending.get(key);
        if (!flight) {
            flight = Promise.resolve().then(() => {
                assertCurrent(expected);
                return task(() => assertCurrent(expected));
            });
            if (!fresh && pending.size < maxPending) {
                pending.set(key, flight);
                const release = () => {
                    if (pending.get(key) === flight) pending.delete(key);
                };
                // Handle both outcomes without creating an unhandled rejection.
                flight.then(release, release);
            }
        }
        try {
            const value = await flight;
            assertCurrent(expected);
            // Each consumer owns its response, even when network work is shared.
            return structuredClone(value);
        } catch (error) {
            assertCurrent(expected);
            throw error;
        }
    }

    return { read, invalidate };
}

// Wait for every read before releasing the application's shared action lock.
// Prioritize session expiry if another concurrent read also failed.
export async function settleReads(promises) {
    const results = await Promise.allSettled(promises);
    const rejected = results.filter(result => result.status === 'rejected');
    if (rejected.length) {
        throw (rejected.find(result => result.reason?.status === 401) || rejected[0]).reason;
    }
    return results.map(result => result.value);
}
