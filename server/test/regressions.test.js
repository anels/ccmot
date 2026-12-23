// Minimal reproductions for the batch A findings. Each test asserts the
// behavior that should hold, so it fails on the current code only when the
// finding is real.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    request, openDatabase, createApp, Database, startServer, run,
    backup, cardType, card, offer, tracked, reward,
} from './hunt-helpers.mjs';

const makeApi = (db = openDatabase(':memory:')) => request(createApp(db, { logRequests: false }));
const initialData = async (api) => (await api.get('/api/initial-data').expect(200)).body;
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ccmot-bugA-'));

const readBakCardTypeName = (bakPath) => {
    const bak = new Database(bakPath, { readonly: true });
    try {
        return bak.prepare('SELECT name FROM card_types').get()?.name;
    } finally {
        bak.close();
    }
};

describe('C01 import with no usable body', () => {
    it('C01 rejects an import sent without a JSON body instead of wiping every table', async () => {
        const api = makeApi();
        await api.post('/api/import').send(backup()).expect(200);

        await api.post('/api/import').type('text/plain').send('hello').expect(400);

        expect((await initialData(api)).offers).toHaveLength(1);
    });

    it('C01 an explicit JSON body is still a partial import: a missing table is emptied', async () => {
        const api = makeApi();
        await api.post('/api/import').send(backup()).expect(200);

        // Clearing is explicit: the empty backup has all six tables.
        await api.post('/api/import').send({ cardTypes: [], cards: [], offers: [], trackedOffers: [], merchantLogos: [], rewards: [] }).expect(200);

        expect((await initialData(api)).offers).toHaveLength(0);
    });

    it('C01 rejects an empty object instead of wiping every table', async () => {
        const api = makeApi();
        await api.post('/api/import').send(backup()).expect(200);

        await api.post('/api/import').send({}).expect(400);

        expect((await initialData(api)).offers).toHaveLength(1);
    });

    it('C01 rejects a null table instead of reading it as empty', async () => {
        const api = makeApi();
        await api.post('/api/import').send(backup()).expect(200);

        await api.post('/api/import').send({ cards: null }).expect(400);

        expect((await initialData(api)).offers).toHaveLength(1);
    });

    it('C01 rejects a body that carries keys but no known table', async () => {
        const api = makeApi();
        await api.post('/api/import').send(backup()).expect(200);

        await api.post('/api/import').send({ typo: 1 }).expect(400);

        expect((await initialData(api)).offers).toHaveLength(1);
    });
});

describe('C02 the pre-import backup', () => {
    it('C02 a rejected import does not overwrite the recovery copy', async () => {
        const dir = tempDir();
        const dbPath = path.join(dir, 'db.sqlite');
        const bakPath = `${dbPath}.pre-import.bak`;
        const db = openDatabase(dbPath);
        try {
            const api = request(createApp(db, { logRequests: false }));
            const named = (name) => ({ ...backup(), cardTypes: [{ ...cardType, name }] });

            await api.post('/api/import').send(named('First')).expect(200);
            await api.post('/api/import').send(named('Second')).expect(200);
            // The recovery copy is the state before the last successful import.
            expect(readBakCardTypeName(bakPath)).toBe('First');

            await api.post('/api/import').send({
                ...backup(), offers: [{ ...offer, merchantName: null }],
            }).expect(400);

            // The rejected import changed nothing, so it must not replace the copy.
            expect(readBakCardTypeName(bakPath)).toBe('First');
        } finally {
            db.close();
            try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may hold the file */ }
        }
    });
});

describe('C08 PUT tracked-offers bypasses the expiry rule', () => {
    it('C08 PUT tracked-offers cannot move a row onto an expired offer', async () => {
        const api = makeApi();
        const expired = { ...offer, id: 'o2', expiryDate: '2020-01-01' };
        await api.post('/api/import').send({
            ...backup(), offers: [offer, expired], trackedOffers: [tracked],
        }).expect(200);

        await api.put('/api/tracked-offers/x1').send({ offerId: 'o2' }).expect(400);

        const { trackedOffers } = await initialData(api);
        expect(trackedOffers.find(row => row.id === 'x1').offerId).toBe('o1');
    });

    it('C08 PUT tracked-offers cannot move a row of an expired offer to another card', async () => {
        const api = makeApi();
        const expired = { ...offer, id: 'o2', expiryDate: '2020-01-01' };
        const secondCard = { ...card, id: 'c2', last4: '5678' };
        await api.post('/api/import').send({
            ...backup(),
            offers: [offer, expired],
            cards: [card, secondCard],
            trackedOffers: [{ ...tracked, offerId: 'o2' }],
        }).expect(200);

        await api.put('/api/tracked-offers/x1').send({ cardId: 'c2' }).expect(400);

        const { trackedOffers } = await initialData(api);
        expect(trackedOffers.find(row => row.id === 'x1').cardId).toBe('c1');
    });
});

describe('C09 POST tracked-offers with a non-scalar offerId', () => {
    it.each([
        ['object', {}],
        ['array', []],
        ['boolean', true],
    ])('C09 answers 400 for an offerId of type %s', async (_name, offerId) => {
        const api = makeApi();
        await api.post('/api/import').send({ ...backup(), trackedOffers: [] }).expect(200);

        const res = await api.post('/api/tracked-offers').send({
            id: 'x9', offerId, cardId: 'c1', status: 'Added', dateAdded: '2029-12-02T00:00:00.000Z',
        });

        expect(res.status).toBe(400);
    });
});

describe('C10 rewardUnit is not validated', () => {
    it('C10 rejects an unknown rewardUnit on update', async () => {
        const api = makeApi();
        await api.post('/api/import').send(backup()).expect(200);

        await api.put('/api/rewards/r1').send({ rewardUnit: 'bogus' }).expect(400);
    });

    it('C10 rejects an unknown rewardUnit on create', async () => {
        const api = makeApi();
        await api.post('/api/import').send(backup()).expect(200);

        await api.post('/api/rewards').send({ ...reward, id: 'r2', rewardUnit: 'bogus' }).expect(400);
    });
});

describe('C23 the JSON body limit is below a backup the app can export', () => {
    it('C23 re-imports a backup of 16 max-size offer logos (over 10 MB)', async () => {
        const api = makeApi();
        const logo = `data:image/png;base64,${Buffer.alloc(512 * 1024).toString('base64')}`;
        const offers = Array.from({ length: 16 }, (_, i) => ({ ...offer, id: `o${i}`, logo }));
        const payload = { ...backup(), offers, trackedOffers: [] };
        expect(Buffer.byteLength(JSON.stringify(payload))).toBeGreaterThan(10 * 1024 * 1024);

        await api.post('/api/import').send(payload).expect(200);

        expect((await initialData(api)).offers).toHaveLength(16);
    }, 60000);
});

describe('C32 text columns and the create response', () => {
    it('C32 a numeric last4 is not stored as "1234.0" and the response matches the row', async () => {
        const api = makeApi();
        await api.post('/api/import').send({ ...backup(), trackedOffers: [] }).expect(200);

        const res = await api.post('/api/cards').send({ ...card, id: 'c2', last4: 1234 });
        if (res.status === 400) return; // refusing a number in a text column is also correct
        expect(res.status).toBe(200);

        const stored = (await initialData(api)).cards.find(row => row.id === 'c2');
        expect(stored.last4).toBe('1234');
        expect(res.body.data).toEqual(stored);
    });
});

describe('C44 ids are not URL-encoded', () => {
    it('C44 the CLI updates a card whose id contains a slash', async () => {
        const server = await startServer();
        try {
            const weird = { ...card, id: 'weird/id', name: 'Weird', cardTypeId: null };
            const imported = await server.post('import', { cards: [weird] });
            expect(imported.status).toBe(200);

            const out = await run(['update', 'cards', 'Weird', '--notes', 'ok'], server.base);

            expect(out.code, out.stderr).toBe(0);
            const { data } = await (await fetch(`${server.base}/cards`)).json();
            expect(data.find(row => row.id === 'weird/id').notes).toBe('ok');
        } finally {
            server.close();
        }
    });
});

describe('C53 import with a duplicate reward id', () => {
    it('C53 refuses two rewards with the same id and keeps the data', async () => {
        const api = makeApi();
        await api.post('/api/import').send(backup()).expect(200);
        const before = await initialData(api);

        await api.post('/api/import').send({
            ...backup(), rewards: [reward, { ...reward, rewardValue: 5 }],
        }).expect(400);

        expect(await initialData(api)).toEqual(before);
    });
});
