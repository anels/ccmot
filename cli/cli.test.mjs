import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CLI, run as runCli, spawnNode, stamp, startServer } from '../server/test/hunt-helpers.mjs';

// Each command is a new process, and a busy machine starts one slowly.
vi.setConfig({ testTimeout: 30_000 });

const image = 'data:image/png;base64,iVBORw0KGgo=';

// Every test starts from this data, so none depends on what another one wrote.
const dataset = () => ({
    cardTypes: [{ id: 't-1', name: 'Sapphire', issuer: 'Chase', color: '#1a73e8' }],
    cards: [
        { id: 'c-1', name: 'Chase Freedom', issuer: 'Chase', last4: '1234', color: '#4285f4', cardTypeId: 't-1' },
        { id: 'c-2', name: 'Amex Gold', issuer: 'Amex', last4: '5678', color: '#f4b400' },
    ],
    offers: [
        { id: 'o-1', merchantName: 'Amazon', description: 'Spend 100 get 20', category: 'Shopping', expiryDate: stamp(3) },
        { id: 'o-2', merchantName: 'Amazon Web', description: 'Cloud credit', category: 'Shopping' },
        { id: 'o-3', merchantName: 'Later', description: 'Next month', category: 'Travel', expiryDate: stamp(30) },
    ],
    trackedOffers: [
        { id: 'tk-1', offerId: 'o-1', cardId: 'c-1', status: 'Added', dateAdded: '2026-01-01T00:00:00.000Z' },
        { id: 'tk-2', offerId: 'o-3', cardId: 'c-2', status: 'Used', dateAdded: '2026-01-01T00:00:00.000Z' },
    ],
    merchantLogos: [{ id: 'l-1', merchantKey: 'amazon', image }],
    rewards: [
        { id: 'r-1', cardTypeId: 't-1', category: 'Dining', rewardValue: 3, rewardUnit: '%' },
        { id: 'r-2', cardTypeId: 't-1', category: 'Dining', rewardValue: 5, rewardUnit: 'x' },
        { id: 'r-3', cardTypeId: 't-1', category: 'Travel', rewardValue: 2, rewardUnit: 'points' },
    ],
});

let server;

beforeAll(async () => { server = await startServer(); });
afterAll(() => server.close());

const seed = async (over = {}) => {
    const { status, json } = await server.post('import', { ...dataset(), ...over });
    expect(status, JSON.stringify(json)).toBe(200);
};
beforeEach(() => seed());

const stored = async () => (await fetch(`${server.base}/initial-data`)).json();

async function run(args, url = server.base) {
    const result = await runCli(args, url);
    return { ...result, json: () => JSON.parse(result.stdout), err: () => JSON.parse(result.stderr) };
}
const ids = (result) => result.json().map((row) => row.id);

describe('reads', () => {
    it('lists a resource', async () => {
        const result = await run(['list', 'offers']);
        expect(result.code).toBe(0);
        expect(result.json().map((row) => row.merchantName)).toEqual(['Amazon', 'Amazon Web', 'Later']);
    });

    it('filters with --query, --status and --expiring-within', async () => {
        expect(ids(await run(['list', 'offers', '--query', 'cloud']))).toEqual(['o-2']);
        expect(ids(await run(['list', 'tracked', '--status', 'Used']))).toEqual(['tk-2']);
        expect(ids(await run(['list', 'offers', '--expiring-within', '7']))).toEqual(['o-1']);
    });

    it('sums up the dashboard numbers', async () => {
        const summary = (await run(['summary'])).json();
        expect(summary.trackedByStatus).toEqual({ Added: 1, Used: 1, Awarded: 0, Expired: 0 });
        expect(summary.expiringSoon).toMatchObject([{ trackedId: 'tk-1', merchantName: 'Amazon', card: '1234', daysLeft: 3 }]);
        expect(summary.bestRewards).toEqual([
            { category: 'Dining', reward: '3%', cardType: 'Sapphire', cardTypeId: 't-1' },
            { category: 'Dining', reward: '5x', cardType: 'Sapphire', cardTypeId: 't-1' },
            { category: 'Travel', reward: '2 pts', cardType: 'Sapphire', cardTypeId: 't-1' },
        ]);
    });

    it.each(['Used', 'Awarded'])('excludes %s offers from expiringSoon', async (status) => {
        await seed({ trackedOffers: [{ ...dataset().trackedOffers[0], status }] });
        expect((await run(['summary'])).json().expiringSoon).toEqual([]);
    });

    it('counts a stored Added row past its expiry as Expired, like the app shows it', async () => {
        await seed({ offers: [{ ...dataset().offers[0], expiryDate: '2020-01-01' }] });
        expect((await run(['summary'])).json().trackedByStatus).toEqual({ Added: 0, Used: 0, Awarded: 0, Expired: 1 });
    });

    it('exports the full import shape, to the screen or to a file', async () => {
        const data = await stored();
        expect(Object.keys(data).sort()).toEqual(['cardTypes', 'cards', 'merchantLogos', 'offers', 'rewards', 'trackedOffers']);
        expect((await run(['export'])).json()).toEqual(data);

        const dir = mkdtempSync(path.join(tmpdir(), 'ccmot-cli-'));
        try {
            const out = path.join(dir, 'backup.json');
            expect((await run(['export', '--out', out])).json()).toEqual({ savedTo: out });
            expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual(data);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('writes', () => {
    it('adds a card, then updates it by name', async () => {
        const added = (await run(['add', 'cards', '--name', 'Citi Double Cash', '--issuer', 'Citi', '--last4', '9999', '--color', '#ff0000'])).json();
        expect(added.last4).toBe('9999');

        const updated = await run(['update', 'cards', 'Citi Double Cash', '--notes', 'backup card']);
        expect(updated.code).toBe(0);
        expect(updated.json()).toEqual({ id: added.id, updated: ['notes'] });
        expect((await stored()).cards.find((row) => row.id === added.id).notes).toBe('backup card');
    });

    it('adds a merchant logo and addresses one by merchant name', async () => {
        await run(['add', 'merchant-logos', '--merchantKey', 'best buy', '--image', image]);

        const changed = 'data:image/png;base64,AAAA';
        expect((await run(['update', 'merchant-logos', 'Best Buy', '--image', changed])).code).toBe(0);
        expect((await stored()).merchantLogos).toEqual([
            { id: 'l-1', merchantKey: 'amazon', image },
            { id: expect.any(String), merchantKey: 'best buy', image: changed },
        ]);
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
        expect(tracked).toMatchObject({ offerId: 'o-2', cardId: 'c-2', status: 'Added' });

        const duplicate = await run(['track', 'amazon web', '--card', '5678']);
        expect(duplicate.code).toBe(1);
        expect(duplicate.err().error).toContain('already tracked');
    });

    it('changes a status by merchant name and rejects an unknown status', async () => {
        expect((await run(['set-status', 'later', 'Awarded'])).json()).toEqual({ id: 'tk-2', status: 'Awarded' });
        expect((await stored()).trackedOffers.map((row) => row.status)).toEqual(['Added', 'Awarded']);
        expect((await run(['set-status', 'later', 'Returned'])).code).toBe(3);
    });

    it.each([
        ['POST', ['add', 'offers', '--merchantName', 'Target', '--description', '5 back']],
        ['PUT', ['update', 'offers', 'Later', '--terms', 'x']],
        ['POST', ['track', 'amazon web', '--card', '5678']],
        ['PUT', ['set-status', 'tk-1', 'Used']],
        ['DELETE', ['remove', 'cards', '1234', '--yes']],
    ])('previews a %s with --dry-run without sending it: %j', async (method, args) => {
        const before = await stored();
        expect((await run([...args, '--dry-run'])).json()).toMatchObject({ dryRun: true, method });
        expect(await stored()).toEqual(before);
    });

    it('requires --yes to delete', async () => {
        const before = await stored();
        expect((await run(['remove', 'cards', '5678'])).code).toBe(3);
        expect(await stored()).toEqual(before);

        const removed = await run(['remove', 'cards', '5678', '--yes']);
        expect(removed.code).toBe(0);
        expect(removed.json().deleted).toBe(true);
        expect((await stored()).cards.map((row) => row.id)).toEqual(['c-1']);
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

describe('the fields each resource takes', () => {
    // The CLI keeps its own copy of the server's columns. A stored row has them all.
    it.each([
        ['card-types', 'cardTypes'], ['cards', 'cards'], ['offers', 'offers'],
        ['tracked-offers', 'trackedOffers'], ['merchant-logos', 'merchantLogos'], ['rewards', 'rewards'],
    ])('are the columns the server has for %s', async (resource, key) => {
        const columns = Object.keys((await stored())[key][0]).filter((column) => column !== 'id');

        const { error } = (await run(['add', resource])).err();
        expect(error).toBe(`nothing to add; pass one of: ${columns.join(', ')}`);

        const help = (await run(['fields'])).stdout.split('\n').map((line) => line.trim().split(/\s+/));
        expect(help.find(([name]) => name === resource).slice(1).map((field) => field.replace(',', ''))).toEqual(columns);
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
        const dir = mkdtempSync(path.join(tmpdir(), 'ccmot-cli-'));
        try {
            const link = path.join(dir, 'ccmot');
            symlinkSync(CLI, link);
            const { code, stdout } = await spawnNode([link, 'list', 'offers', '--api-url', server.base]);
            expect(code).toBe(0);
            expect(JSON.parse(stdout)).toHaveLength(3);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });
});

describe('failure paths', () => {
    it('reports an unreachable server with exit code 4', async () => {
        const result = await run(['list', 'offers'], 'http://127.0.0.1:1/api');
        expect(result.code).toBe(4);
        expect(result.err().error).toContain('Start the server first');
    });

    it('reports an unknown resource and command with exit code 3', async () => {
        expect((await run(['list', 'nope'])).code).toBe(3);
        expect((await run(['frobnicate'])).code).toBe(3);
    });
});
