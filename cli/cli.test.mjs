import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { symlinkSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../server/db.js';
import { createApp } from '../server/app.js';

const CLI = fileURLToPath(new URL('./ccmot.mjs', import.meta.url));

let httpServer;
let base;

beforeAll(async () => {
    const db = openDatabase(':memory:');
    httpServer = createServer(createApp(db, { logRequests: false }));
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${httpServer.address().port}/api`;

    const seed = async (resource, body) => {
        const res = await fetch(`${base}/${resource}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });
        return (await res.json()).data;
    };
    const type = await seed('card-types', { id: 't-1', name: 'Sapphire', issuer: 'Chase', color: '#1a73e8' });
    await seed('cards', { id: 'c-1', name: 'Chase Freedom', issuer: 'Chase', last4: '1234', color: '#4285f4', cardTypeId: type.id });
    await seed('cards', { id: 'c-2', name: 'Amex Gold', issuer: 'Amex', last4: '5678', color: '#f4b400' });
    // A local date, as the CLI reads expiry dates: a UTC date is a day ahead
    // once the local date falls behind UTC.
    const soonDate = new Date();
    soonDate.setDate(soonDate.getDate() + 3);
    const soon = `${soonDate.getFullYear()}-${String(soonDate.getMonth() + 1).padStart(2, '0')}-${String(soonDate.getDate()).padStart(2, '0')}`;
    await seed('offers', { id: 'o-1', merchantName: 'Amazon', description: 'Spend 100 get 20', category: 'Shopping', expiryDate: soon });
    await seed('offers', { id: 'o-2', merchantName: 'Amazon Web', description: 'Cloud credit', category: 'Shopping' });
    await seed('rewards', { id: 'r-1', cardTypeId: type.id, category: 'Dining', rewardValue: 3, rewardUnit: '%' });
    await seed('rewards', { id: 'r-2', cardTypeId: type.id, category: 'Dining', rewardValue: 5, rewardUnit: 'x' });
});

afterAll(() => {
    // fetch keeps keep-alive sockets open; without this the suite never exits.
    httpServer.closeAllConnections();
    httpServer.close();
});

// Runs the CLI as a real process, the way an agent would, against the test
// API. Async on purpose: the server lives in this process, and a synchronous
// wait would block the event loop the child's request needs.
async function run(args, timeoutMs = 10000, url = base) {
    const child = spawn(process.execPath, [CLI, ...args, '--api-url', url], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    const code = await new Promise((resolve) => child.on('close', (status) => {
        clearTimeout(timer);
        resolve(status);
    }));
    return {
        code,
        stdout,
        stderr,
        json: () => JSON.parse(stdout),
        err: () => JSON.parse(stderr),
    };
}

describe('reads', () => {
    it('lists a resource', async () => {
        const result = await run(['list', 'offers']);
        expect(result.code).toBe(0);
        const rows = result.json();
        expect(rows).toHaveLength(2);
        expect(rows.map((row) => row.merchantName).sort()).toEqual(['Amazon', 'Amazon Web']);
    });

    it('filters with --query and --status', async () => {
        expect((await run(['list', 'offers', '--query', 'cloud'])).json()).toHaveLength(1);
        expect((await run(['list', 'tracked', '--status', 'Added'])).json()).toHaveLength(0);
    });

    it('sums up the dashboard numbers', async () => {
        const tracked = await fetch(`${base}/tracked-offers`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ id: 'tk-1', offerId: 'o-1', cardId: 'c-1', status: 'Added', dateAdded: new Date().toISOString() }),
        }).then((res) => res.json());
        expect(tracked.data.status).toBe('Added');

        const summary = (await run(['summary'])).json();
        expect(summary.trackedByStatus).toEqual({ Added: 1, Used: 0, Awarded: 0, Expired: 0 });
        expect(summary.expiringSoon).toHaveLength(1);
        expect(summary.expiringSoon[0].merchantName).toBe('Amazon');
        expect(summary.expiringSoon[0].card).toBe('1234');
        expect(summary.expiringSoon[0].daysLeft).toBe(3);
        expect(summary.bestRewards).toEqual([
            { category: 'Dining', reward: '3%', cardType: 'Sapphire', cardTypeId: 't-1' },
            { category: 'Dining', reward: '5x', cardType: 'Sapphire', cardTypeId: 't-1' },
        ]);
    });

    it('excludes Used and Awarded offers from expiringSoon', async () => {
        await fetch(`${base}/tracked-offers/tk-1`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ status: 'Used' }),
        });
        expect((await run(['summary'])).json().expiringSoon).toHaveLength(0);
    });

    it('adds a merchant logo and addresses it by merchant name', async () => {
        const image = 'data:image/png;base64,iVBORw0KGgo=';
        await run(['add', 'merchant-logos', '--merchantKey', 'best buy', '--image', image]);

        expect((await run(['update', 'merchant-logos', 'Best Buy', '--image', image])).code).toBe(0);
        expect((await run(['list', 'merchant-logos'])).json()).toEqual([
            { id: expect.any(String), merchantKey: 'best buy', image },
        ]);
    });

    it('exports the full import shape', async () => {
        const data = (await run(['export'])).json();
        expect(Object.keys(data).sort()).toEqual(['cardTypes', 'cards', 'merchantLogos', 'offers', 'rewards', 'trackedOffers']);
        expect(data.offers).toHaveLength(2);
    });
});

describe('writes', () => {
    it('adds a card, then updates it by name', async () => {
        const added = (await run(['add', 'cards', '--name', 'Citi Double Cash', '--issuer', 'Citi', '--last4', '9999', '--color', '#ff0000'])).json();
        expect(added.last4).toBe('9999');

        const updated = await run(['update', 'cards', 'Citi Double Cash', '--notes', 'backup card']);
        expect(updated.code).toBe(0);
        expect(updated.json()).toEqual({ id: added.id, updated: ['notes'] });

        const rows = (await run(['list', 'cards', '--query', 'Citi'])).json();
        expect(rows[0].notes).toBe('backup card');
    });

    it('updates an offer by merchant name and reports ambiguity', async () => {
        const updated = await run(['update', 'offers', 'amazon web', '--terms', 'limited']);
        expect(updated.code).toBe(0);
        expect(updated.json().id).toBe('o-2');

        const ambiguous = await run(['update', 'offers', 'amazon', '--terms', 'x']);
        expect(ambiguous.code).toBe(2);
        expect(ambiguous.err().error).toContain('matches 2');
    });

    it('tracks an offer by name and last4, and refuses a duplicate', async () => {
        const tracked = (await run(['track', 'amazon web', '--card', '5678'])).json();
        expect(tracked.offerId).toBe('o-2');
        expect(tracked.cardId).toBe('c-2');
        expect(tracked.status).toBe('Added');

        const duplicate = await run(['track', 'amazon web', '--card', '5678']);
        expect(duplicate.code).toBe(1);
        expect(duplicate.err().error).toContain('already tracked');
    });

    it('changes a status by tracked id and rejects an unknown status', async () => {
        expect((await run(['set-status', 'amazon web', 'Expired'])).json()).toEqual({ id: expect.any(String), status: 'Expired' });
        expect((await run(['set-status', 'amazon web', 'Returned'])).code).toBe(3);
    });

    it('previews writes with --dry-run without sending them', async () => {
        const before = (await run(['list', 'offers'])).json().length;
        const dry = (await run(['add', 'offers', '--merchantName', 'Target', '--description', '5 back', '--dry-run'])).json();
        expect(dry.dryRun).toBe(true);
        expect(dry.method).toBe('POST');
        expect(dry.body.merchantName).toBe('Target');
        expect((await run(['list', 'offers'])).json().length).toBe(before);
    });

    it('requires --yes to delete', async () => {
        expect((await run(['remove', 'cards', 'Citi Double Cash'])).code).toBe(3);
        expect((await run(['list', 'cards', '--query', 'Citi'])).json()).toHaveLength(1);

        const removed = await run(['remove', 'cards', '9999', '--yes']);
        expect(removed.code).toBe(0);
        expect(removed.json().deleted).toBe(true);
        expect((await run(['list', 'cards', '--query', 'Citi'])).json()).toHaveLength(0);
    });

    it('passes the API validation through with exit code 1', async () => {
        const bad = await run(['add', 'offers', '--description', 'no merchant']);
        expect(bad.code).toBe(1);
        expect(bad.err().error).toContain('merchantName is required');
    });

    it('rejects an invalid expiry date', async () => {
        const bad = await run(['add', 'offers', '--merchantName', 'X', '--description', 'Y', '--category', 'Shopping', '--expiryDate', '2026-02-30']);
        expect(bad.code).toBe(1);
        expect(bad.err().error).toContain('YYYY-MM-DD');
    });
});

describe('arg parsing', () => {
    it('refuses a value flag with no value instead of silently using "true"', async () => {
        const result = await run(['list', 'offers', '--query']);
        expect(result.code).toBe(3);
        expect(result.err().error).toContain('--query needs a value');
    });

    it('accepts a value that starts with --, like --description "--5% off"', async () => {
        const dry = (await run(['add', 'offers', '--merchantName', 'Costco', '--description', '--5% off', '--dry-run'])).json();
        expect(dry.dryRun).toBe(true);
        expect(dry.body.description).toBe('--5% off');
    });

    it('rejects unknown flags so a typo like --dryrun cannot send a real write', async () => {
        const result = await run(['add', 'offers', '--merchantName', 'T', '--description', 'd', '--dryrun']);
        expect(result.code).toBe(3);
        expect(result.err().error).toContain('unknown flag --dryrun');
    });

    it('runs through a symlink, the way an npm bin install invokes it', async () => {
        const link = `${tmpdir()}/ccmot-test-bin-${process.pid}`;
        try {
            symlinkSync(CLI, link);
            const child = spawn(process.execPath, [link, 'list', 'offers', '--api-url', base], { stdio: ['ignore', 'pipe', 'pipe'] });
            let stdout = '';
            child.stdout.on('data', (chunk) => { stdout += chunk; });
            const code = await new Promise((resolve) => child.on('close', resolve));
            expect(code).toBe(0);
            expect(JSON.parse(stdout)).toHaveLength(2);
        } finally {
            try { unlinkSync(link); } catch { /* already gone */ }
        }
    });
});

describe('failure paths', () => {
    it('reports an unreachable server with exit code 4', async () => {
        const result = await run(['list', 'offers'], 10000, 'http://127.0.0.1:1/api');
        expect(result.code).toBe(4);
        expect(result.err().error).toContain('Start the server first');
    });

    it('reports an unknown resource and command with exit code 3', async () => {
        expect((await run(['list', 'nope'])).code).toBe(3);
        expect((await run(['frobnicate'])).code).toBe(3);
    });
});

describe('summary status counts', () => {
    it('count a stored Added row past its expiry as Expired, like the app shows it', async () => {
        await fetch(`${base}/import`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
                cardTypes: [], rewards: [],
                cards: [{ id: 'c-1', name: 'Chase Freedom', issuer: 'Chase', last4: '1234', color: '#4285f4' }],
                offers: [{ id: 'o-old', merchantName: 'Old', description: 'Gone', category: 'Shopping', expiryDate: '2020-01-01' }],
                trackedOffers: [{ id: 'tk-old', offerId: 'o-old', cardId: 'c-1', status: 'Added', dateAdded: '2019-12-01T00:00:00.000Z' }],
            }),
        });

        const summary = (await run(['summary'])).json();
        expect(summary.trackedByStatus).toEqual({ Added: 0, Used: 0, Awarded: 0, Expired: 1 });
    });
});
