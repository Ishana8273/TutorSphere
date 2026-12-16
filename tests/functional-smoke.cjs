// Read-only unauthenticated development smoke checks. No credentials or mutations.
const base = 'http://localhost:5000/api/v1';
const fakeId = '000000000000000000000001';
const org = `/organizations/${fakeId}`;
const probes = [
    '/auth/me',
    '/organizations',
    '/organizations/invitations',
    `${org}/members`,
    `${org}/my-children`,
    `${org}/my-attendance`,
    `${org}/my-teaching-batches`,
    `${org}/finance-analytics`
];

async function main() {
    let passed = 0;
    for (const route of probes) {
        try {
            const res = await fetch(`${base}${route}`, {
                method: 'GET',
                redirect: 'manual',
                cache: 'no-store',
                signal: AbortSignal.timeout(5000)
            });
            const body = await res.json().catch(() => null);
            if (res.status === 401 && body?.success === false) {
                console.log(`PASS GET ${route}: HTTP 401`);
                passed++;
            } else {
                console.log(`FAIL GET ${route}: expected JSON HTTP 401, received ${res.status}`);
            }
        } catch {
            console.log(`FAIL GET ${route}: API unavailable or timeout`);
        }
    }
    console.log(`${passed}/${probes.length} unauthenticated smoke checks passed.`);
    if (passed !== probes.length) process.exitCode = 1;
}
main().catch(() => { process.exitCode = 1; });
