// Batch B: CLI findings. Each test asserts the behavior the app/CLI contract
// implies, so it fails on current code only when the finding is real.
import { describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import { run, startServer, stamp } from '../server/test/hunt-helpers.mjs';

// Each command is a new process, and a busy machine starts one slowly.
vi.setConfig({ testTimeout: 30_000 });

const json = (res) => JSON.parse(res.stdout);

// A backup-shaped payload; /api/import replaces every table with it.
const dataset = (over = {}) => ({
    cardTypes: [{ id: 't1', name: 'Gold', issuer: 'Amex', color: '#52525B', image: null }],
    cards: [{ id: 'c1', name: 'Gold', issuer: 'Amex', last4: '1234', color: '#52525B', cardTypeId: 't1' }],
    offers: [],
    trackedOffers: [],
    merchantLogos: [],
    rewards: [],
    ...over,
});

async function withServer(fn) {
    const srv = await startServer();
    try {
        return await fn(srv);
    } finally {
        srv.close();
    }
}

async function seed(srv, data) {
    const res = await srv.post('import', data);
    expect(res.status, JSON.stringify(res.json)).toBe(200);
}

// A bare HTTP server that answers however `handler` says, for transport tests.
function rawServer(handler) {
    return new Promise((resolve) => {
        const server = createServer(handler);
        server.listen(0, '127.0.0.1', () => {
            resolve({
                base: `http://127.0.0.1:${server.address().port}/api`,
                close: () => { server.closeAllConnections(); server.close(); },
            });
        });
    });
}

const offer = (over = {}) => ({
    id: 'o1', merchantName: 'Best Buy', description: 'Spend $100, get $20', terms: '',
    category: 'Shopping', expiryDate: stamp(3), url: null, logo: null, ...over,
});

describe('CLI findings', () => {
    it('C17 addresses a UUID of the wrong case and a non-UUID reward id', async () => {
        await withServer(async (srv) => {
            const uuid = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
            await seed(srv, dataset({
                cards: [{ id: uuid, name: 'Gold', issuer: 'Amex', last4: '1234', color: '#52525B' }],
                rewards: [{ id: 'r1', cardTypeId: 't1', category: 'Dining', rewardValue: 4, rewardUnit: '%', description: '' }],
            }));

            const upper = await run(['update', 'cards', uuid.toUpperCase(), '--notes', 'upper', '--dry-run'], srv.base);
            const reward = await run(['update', 'rewards', 'r1', '--rewardValue', '5', '--dry-run'], srv.base);

            // Both ids exist; UUID_RE is case-insensitive, and rewards are addressed by id.
            expect({ upperUuid: upper.code, rewardId: reward.code }).toEqual({ upperUuid: 0, rewardId: 0 });
        });
    });

    it('C24 summary formats an empty rewardUnit as a percent, not "5 "', async () => {
        await withServer(async (srv) => {
            await seed(srv, dataset({
                rewards: [
                    { id: 'rw1', cardTypeId: 't1', category: 'Dining', rewardValue: 3, rewardUnit: '%', description: '' },
                    { id: 'rw2', cardTypeId: 't1', category: 'Dining', rewardValue: 5, rewardUnit: '', description: '' },
                ],
            }));
            const res = await run(['summary'], srv.base);
            expect(res.code, res.stderr).toBe(0);
            const dining = json(res).bestRewards.filter((r) => r.category === 'Dining').map((r) => r.reward);
            // src/api/client.ts reads an empty unit as '%', so 5 beats 3% in one group.
            expect(dining).toEqual(['5%']);
        });
    });

    it('C26 keeps a stored-Expired tracked offer out of expiring soon', async () => {
        await withServer(async (srv) => {
            await seed(srv, dataset({
                offers: [offer()],
                trackedOffers: [{ id: 'x1', offerId: 'o1', cardId: 'c1', status: 'Expired', dateAdded: '2029-12-01T00:00:00.000Z' }],
            }));
            const res = await run(['summary', '--within', '7'], srv.base);
            expect(res.code, res.stderr).toBe(0);
            // getTrackedOfferState keeps a stored Expired row Expired whatever its date.
            expect(json(res).expiringSoon).toEqual([]);
        });
    });

    it('C31 exits 4 for a 200 response with a non-JSON body', async () => {
        const srv = await rawServer((req, res) => {
            res.writeHead(200, { 'content-type': 'text/html' });
            res.end('<html>not the API</html>');
        });
        try {
            const res = await run(['list', 'cards'], srv.base);
            expect(res.code, res.stderr).toBe(4);
        } finally {
            srv.close();
        }
    });

    it('C31 exits 4 when the body read times out', async () => {
        const srv = await rawServer((req, res) => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.write('{"data":'); // never ends: the CLI gives up after 15s
        });
        try {
            const res = await run(['list', 'cards'], srv.base, 25000);
            expect(res.code, res.stderr).toBe(4);
        } finally {
            srv.close();
        }
    }, 45000);

    it('C39 rejects an empty --within / --expiring-within value', async () => {
        await withServer(async (srv) => {
            await seed(srv, dataset({
                offers: [offer({ id: 'o1' }), offer({ id: 'o2', merchantName: 'Later', expiryDate: stamp(30) })],
            }));
            const list = await run(['list', 'offers', '--expiring-within', ''], srv.base);
            const summary = await run(['summary', '--within', ''], srv.base);
            // '' is not a number of days: it must not silently mean "expires today".
            expect({ list: list.code, summary: summary.code }).toEqual({ list: 3, summary: 3 });
        });
    });

    it('C54 rejects Object.prototype names as resources', async () => {
        await withServer(async (srv) => {
            const cases = [
                ['list', 'constructor'],
                ['list', 'toString'],
                ['list', '__proto__'],
                ['update', 'constructor', 'x', '--name', 'y'],
                ['remove', '__proto__', 'x', '--yes'],
            ];
            const got = [];
            for (const args of cases) {
                const res = await run(args, srv.base);
                got.push(`${args.join(' ')} -> ${res.code}`);
            }
            // Each name is an unknown resource: exit 3, never a request or a crash.
            expect(got).toEqual(cases.map((args) => `${args.join(' ')} -> 3`));
        });
    });

    it('C55 rejects the --__proto__ flag as unknown', async () => {
        await withServer(async (srv) => {
            const res = await run(['list', 'offers', '--__proto__'], srv.base);
            expect(res.code, res.stderr).toBe(3);
            expect(res.stderr).toContain('unknown flag');
        });
    });
});
