import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const request = require('supertest');
const Database = require('better-sqlite3');
const { openDatabase } = require('../db');
const { createApp } = require('../app');

const cardType = { id: 't1', name: 'Gold', issuer: 'Amex', color: '#52525B', image: null };
const card = { id: 'c1', name: 'Gold', issuer: 'Amex', last4: '1234', color: '#52525B', cardTypeId: 't1' };
const offer = { id: 'o1', merchantName: 'Best Buy', description: 'Spend $100, get $20', terms: '', category: 'Shopping', expiryDate: '2099-01-31', url: 'https://example.com/o1', logo: null };
const tracked = { id: 'x1', offerId: 'o1', cardId: 'c1', status: 'Added', dateAdded: '2029-12-01T00:00:00.000Z' };
const reward = { id: 'r1', cardTypeId: 't1', category: 'Dining', rewardValue: 4, rewardUnit: '%', description: '' };

const backup = () => ({ cardTypes: [cardType], cards: [card], offers: [offer], trackedOffers: [tracked], merchantLogos: [], rewards: [reward] });

let api;

const seed = async () => {
    await api.post('/api/import').send(backup()).expect(200);
};
const initialData = async () => (await api.get('/api/initial-data').expect(200)).body;

beforeEach(() => {
    api = request(createApp(openDatabase(':memory:'), { logRequests: false }));
});

describe('resources', () => {
    it('creates and lists a row with camelCase fields', async () => {
        await api.post('/api/card-types').send(cardType).expect(200);
        await api.post('/api/cards').send(card).expect(200);

        const { body } = await api.get('/api/cards').expect(200);
        expect(body.data).toEqual([{ ...card, cardHolder: null, notes: null }]);
    });

    it('rejects a create with a missing required field', async () => {
        const { body } = await api.post('/api/cards').send({ ...card, cardTypeId: null, last4: '' }).expect(400);
        expect(body.error).toBe('cards[c1]: last4 is required');
    });

    it('rejects a row that breaks a foreign key', async () => {
        await api.post('/api/cards').send(card).expect(400);
    });

    it('rejects a second tracked offer for the same card and offer', async () => {
        await seed();
        await api.post('/api/tracked-offers').send({ ...tracked, id: 'x2' }).expect(400);
    });

    it('updates only the fields in the request', async () => {
        await seed();
        await api.put('/api/offers/o1').send({ description: 'Spend $50, get $10' }).expect(200);

        const { offers } = await initialData();
        expect(offers[0]).toEqual({ ...offer, description: 'Spend $50, get $10' });
    });

    it('clears a nullable field when the request sends null', async () => {
        await seed();
        await api.put('/api/cards/c1').send({ cardTypeId: null }).expect(200);

        const { cards } = await initialData();
        expect(cards[0].cardTypeId).toBeNull();
    });

    it('answers 404 for an update or delete of an unknown id', async () => {
        await api.put('/api/offers/nope').send({ description: 'x' }).expect(404);
        await api.delete('/api/offers/nope').expect(404);
    });

    it('answers 400 for an update with no known field', async () => {
        await seed();
        await api.put('/api/offers/o1').send({ unknown: 1 }).expect(400);
    });

    it('saves a reward again under the same id', async () => {
        await seed();
        await api.post('/api/rewards').send({ ...reward, rewardValue: 5 }).expect(200);

        const { rewards } = await initialData();
        expect(rewards).toEqual([{ ...reward, rewardValue: 5 }]);
    });
});

describe('validation', () => {
    const invalid = [
        ['offers', 'merchantName', '', 'merchantName is required'],
        ['offers', 'description', null, 'description is required'],
        ['offers', 'expiryDate', '01/31/2030', 'expiryDate must be a date as YYYY-MM-DD'],
        ['offers', 'expiryDate', '2030-02-30', 'expiryDate must be a date as YYYY-MM-DD'],
        ['offers', 'expiryDate', '2030-01-31Tgarbage', 'expiryDate must be a date as YYYY-MM-DD'],
        ['offers', 'url', 'javascript:alert(1)', 'url must be an http(s) link'],
        ['offers', 'url', 'java\nscript:alert(1)', 'url must be an http(s) link'],
        ['offers', 'url', '\u0001javascript:alert(1)', 'url must be an http(s) link'],
        ['offers', 'url', 123, 'url must be an http(s) link'],
        ['offers', 'logo', 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', 'logo must be a png, jpeg or webp data URL no larger than 512 KiB'],
        ['offers', 'logo', 'https://example.com/logo.png', 'logo must be a png, jpeg or webp data URL no larger than 512 KiB'],
        ['cardTypes', 'image', 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', 'image must be a png, jpeg or webp data URL no larger than 512 KiB'],
        ['trackedOffers', 'status', 'used', 'status must be one of Added, Used, Awarded, Expired'],
        ['trackedOffers', 'status', null, 'status must be one of Added, Used, Awarded, Expired'],
        ['cards', 'name', '', 'name is required'],
    ];
    const paths = { offers: 'offers', cardTypes: 'card-types', trackedOffers: 'tracked-offers', cards: 'cards' };

    it.each(invalid)('rejects an update of %s with a bad %s (%s)', async (key, field, value, problem) => {
        await seed();
        const { id } = backup()[key][0];
        const { body } = await api.put(`/api/${paths[key]}/${id}`).send({ [field]: value }).expect(400);

        expect(body.error).toBe(`${key}[${id}]: ${problem}`);
    });

    it.each(invalid)('rejects an import of %s with a bad %s (%s) and keeps the data', async (key, field, value, problem) => {
        await seed();
        const before = await initialData();
        const broken = backup();
        broken[key] = [{ ...broken[key][0], [field]: value }];
        const { body } = await api.post('/api/import').send(broken).expect(400);

        expect(body.error).toBe(`${key}[${broken[key][0].id}]: ${problem}`);
        expect(await initialData()).toEqual(before);
    });

    it('requires last4 of a new card only', async () => {
        const old = { ...card, last4: '' };
        await api.post('/api/import').send({ ...backup(), cards: [old] }).expect(200);
        await api.put('/api/cards/c1').send({ last4: '', notes: 'x' }).expect(200);
        const { body } = await api.post('/api/cards').send({ ...old, id: 'c2' }).expect(400);

        expect(body.error).toBe('cards[c2]: last4 is required');
    });

    it('rejects a create with a bad status', async () => {
        await api.post('/api/import').send({ ...backup(), trackedOffers: [] }).expect(200);
        await api.post('/api/tracked-offers').send({ ...tracked, status: 'bogus' }).expect(400);
    });

    it.each(['', null, '2030-01-31', '2030-01-31T23:59:59.000Z', '2028-02-29'])('accepts the offer date %s', async (expiryDate) => {
        await seed();
        await api.put('/api/offers/o1').send({ expiryDate }).expect(200);
    });

    it.each(['', null, 'https://shop.example/offer', 'www.shop.example/offer'])('accepts the offer link %s', async (url) => {
        await seed();
        await api.put('/api/offers/o1').send({ url }).expect(200);
    });
});

describe('images', () => {
    const image = 'data:image/png;base64,iVBORw0KGgo=';

    it('keeps a card image and an offer logo through save, export and import', async () => {
        await seed();
        await api.put('/api/card-types/t1').send({ image }).expect(200);
        await api.put('/api/offers/o1').send({ logo: image }).expect(200);

        const data = await initialData();
        expect(data.cardTypes[0].image).toBe(image);
        expect(data.offers[0].logo).toBe(image);

        await api.post('/api/import').send(data).expect(200);
        const again = await initialData();
        expect(again.cardTypes[0].image).toBe(image);
        expect(again.offers[0].logo).toBe(image);
    });

    it('accepts an image exactly at the size cap', async () => {
        await seed();
        const exact = `data:image/png;base64,${Buffer.alloc(512 * 1024).toString('base64')}`;

        await api.put('/api/offers/o1').send({ logo: exact }).expect(200);
    });

    it('rejects an image over the size cap', async () => {
        await seed();
        const big = `data:image/png;base64,${Buffer.alloc(512 * 1024 + 1).toString('base64')}`;
        const { body } = await api.put('/api/offers/o1').send({ logo: big }).expect(400);

        expect(body.error).toBe('offers[o1]: logo must be a png, jpeg or webp data URL no larger than 512 KiB');
    });
});

describe('merchant logos', () => {
    const logo = { id: 'l1', merchantKey: 'best buy', image: 'data:image/png;base64,iVBORw0KGgo=' };

    it('keeps one logo per merchant key', async () => {
        await seed();
        await api.post('/api/merchant-logos').send(logo).expect(200);

        expect((await initialData()).merchantLogos).toEqual([logo]);
    });

    it('rejects a second logo for the same merchant', async () => {
        await seed();
        await api.post('/api/merchant-logos').send(logo).expect(200);

        const { body } = await api.post('/api/merchant-logos').send({ ...logo, id: 'l2' }).expect(400);
        expect(body.error).toBe('This merchant already has a logo');
    });

    it('validates the image like a card image', async () => {
        await seed();

        await api.post('/api/merchant-logos').send({ ...logo, image: 'https://example.com/x.png' }).expect(400);
    });

    it('requires a normalized merchant key', async () => {
        await seed();

        const { body } = await api.post('/api/merchant-logos').send({ ...logo, merchantKey: 'Best Buy' }).expect(400);
        expect(body.error).toBe('merchantLogos[l1]: merchantKey must be a trimmed, lowercase merchant name');
    });

    it('rides along in an import', async () => {
        await seed();
        await api.post('/api/merchant-logos').send(logo).expect(200);

        await api.post('/api/import').send(await initialData()).expect(200);

        expect((await initialData()).merchantLogos).toEqual([logo]);
    });
});

describe('saving an offer with its cards', () => {
    const second = { ...card, id: 'c2', last4: '5678' };
    const put = (id, body) => api.put(`/api/offers/${id}/with-cards`).send(body);
    const create = (cardIds, fields = {}) =>
        put('o2', { offer: { ...offer, id: 'o2', ...fields }, cardIds, isNew: true, seenRowIds: [] });
    const change = (fields, cardIds, seenRowIds = ['x1']) =>
        put('o1', { offer: fields, cardIds, isNew: false, seenRowIds });

    beforeEach(async () => {
        await api.post('/api/import').send({ ...backup(), cards: [card, second], trackedOffers: [{ ...tracked, status: 'Used' }] }).expect(200);
    });

    it('creates an offer on the chosen cards as added', async () => {
        const { body } = await create(['c1', 'c2', 'c2']).expect(200);

        expect(body.data.offer).toEqual({ ...offer, id: 'o2' });
        expect(body.data.trackedOffers.map(row => [row.cardId, row.status])).toEqual([['c1', 'Added'], ['c2', 'Added']]);
        expect((await initialData()).trackedOffers).toHaveLength(3);
    });

    it('keeps the status of a kept card and removes the others', async () => {
        const kept = await change({ description: 'new' }, ['c1', 'c2']).expect(200);
        expect(kept.body.data.offer).toEqual({ ...offer, description: 'new' });
        expect(kept.body.data.trackedOffers.find(row => row.cardId === 'c1')).toEqual({ ...tracked, status: 'Used' });

        const moved = await change({}, ['c2']).expect(200);
        expect(moved.body.data.trackedOffers.map(row => row.cardId)).toEqual(['c2']);
    });

    it('keeps a row the caller has not seen', async () => {
        const { body } = await change({}, ['c2'], []).expect(200);

        expect(body.data.trackedOffers.map(row => row.cardId).sort()).toEqual(['c1', 'c2']);
    });

    it('saves an offer on no card', async () => {
        await change({}, []).expect(200);

        const data = await initialData();
        expect(data.trackedOffers).toEqual([]);
        expect(data.offers).toHaveLength(1);
    });

    it('changes nothing when a card does not exist', async () => {
        const before = await initialData();
        await change({ description: 'new' }, ['gone']).expect(400);
        await create(['gone']).expect(400);

        expect(await initialData()).toEqual(before);
    });

    it('does not bring back a deleted offer', async () => {
        await api.delete('/api/offers/o1').expect(200);
        await change({ ...offer }, ['c1']).expect(404);

        expect((await initialData()).offers).toEqual([]);
    });

    it('rejects a new offer with a missing required field or a taken id', async () => {
        await create([], { merchantName: '' }).expect(400);
        await put('o1', { offer, cardIds: [], isNew: true, seenRowIds: [] }).expect(400);
    });

    it('rejects an incomplete body', async () => {
        const body = { offer: {}, cardIds: [], isNew: false, seenRowIds: [] };
        for (const field of Object.keys(body)) {
            await put('o1', { ...body, [field]: undefined }).expect(400);
        }
        await put('o1', { ...body, cardIds: [7] }).expect(400);
    });
});

describe('friendly failures and guards', () => {
    it('answers a duplicate tracked offer with a friendly message', async () => {
        await seed();
        const { body } = await api.post('/api/tracked-offers').send({
            id: 'x9', offerId: 'o1', cardId: 'c1', status: 'Added', dateAdded: '2029-12-02T00:00:00.000Z',
        }).expect(400);
        expect(body.error).toBe('This offer is already tracked on this card');
    });

    it('refuses isNew true for an offer id that already exists', async () => {
        await seed();
        const { body } = await api.put('/api/offers/o1/with-cards').send({
            offer, isNew: true, cardIds: ['c1'], seenRowIds: [],
        }).expect(400);
        expect(body.error).toBe('offers o1: an offer with this id already exists (save it with isNew: false to update it)');
    });

    it('rejects a tracked offer whose dateAdded is not a timestamp', async () => {
        const { body } = await api.post('/api/tracked-offers').send({
            ...tracked, id: 'x9', dateAdded: 'yesterday',
        }).expect(400);
        expect(body.error).toBe('trackedOffers[x9]: dateAdded must be a timestamp, as in 2026-01-31T00:00:00.000Z');
    });

    it.each([0, -1, '5'])('rejects a reward value of %j', async (rewardValue) => {
        await seed();
        const { body } = await api.put('/api/rewards/r1').send({ rewardValue }).expect(400);
        expect(body.error).toBe('rewards[r1]: rewardValue must be a positive number');
    });

    it('hides the detail of an internal error', async () => {
        const db = openDatabase(':memory:');
        const broken = request(createApp(db, { logRequests: false }));
        db.close();
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const { body } = await broken.get('/api/cards').expect(500);
            expect(body.error).toBe('Internal server error');
        } finally {
            logged.mockRestore();
        }
    });
});

describe('allowed origins', () => {
    const allowed = 'http://localhost:5173';
    const originFor = async (origin) => {
        const app = createApp(openDatabase(':memory:'), { allowedOrigins: [allowed], logRequests: false });
        const { headers } = await request(app).get('/api/initial-data').set('Origin', origin).expect(200);
        return headers['access-control-allow-origin'];
    };

    // The API has no authentication, so this header is what keeps other sites from reading it.
    it('lets the app read answers and no other site', async () => {
        expect(await originFor(allowed)).toBe(allowed);
        expect(await originFor('https://evil.example')).toBeUndefined();
    });
});

describe('an import into a database file', () => {
    let dir;
    let dbPath;
    let db;
    let fileApi;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccmot-api-'));
        dbPath = path.join(dir, 'db.sqlite');
        db = openDatabase(dbPath);
        fileApi = request(createApp(db, { logRequests: false }));
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        db.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });

    it('names why it could not back up the database', async () => {
        fs.mkdirSync(`${dbPath}.pre-import.bak`);

        const { body } = await fileApi.post('/api/import').send(backup()).expect(500);

        expect(body.error).toContain('Could not write the pre-import backup');
    });

    it('is cancelled while another connection keeps the backup from being complete', async () => {
        await fileApi.post('/api/import').send(backup()).expect(200);
        const before = (await fileApi.get('/api/initial-data').expect(200)).body;
        const recoveryCopy = fs.readFileSync(`${dbPath}.pre-import.bak`);
        db.pragma('busy_timeout = 0'); // the default waits 5s before it gives up
        const reader = new Database(dbPath);
        try {
            reader.exec('BEGIN');
            reader.prepare('SELECT COUNT(*) FROM cards').get();

            const { body } = await fileApi.post('/api/import').send({ ...backup(), offers: [], trackedOffers: [] }).expect(500);

            expect(body.error).toContain('Could not checkpoint the database');
        } finally {
            reader.close();
        }
        expect((await fileApi.get('/api/initial-data').expect(200)).body).toEqual(before);
        expect(fs.readFileSync(`${dbPath}.pre-import.bak`).equals(recoveryCopy)).toBe(true);
    });

    it('leaves no unfinished copy behind when it is rejected', async () => {
        await fileApi.post('/api/import').send({ ...backup(), offers: [{ ...offer, merchantName: null }] }).expect(400);

        expect(fs.readdirSync(dir).filter(name => name.includes('.bak'))).toEqual([]);
    });
});

describe('cascades', () => {
    it('removes tracked offers with their card', async () => {
        await seed();
        await api.delete('/api/cards/c1').expect(200);

        const { trackedOffers, offers } = await initialData();
        expect(trackedOffers).toEqual([]);
        expect(offers).toHaveLength(1);
    });

    it('leaves a card looking as its deleted type made it', async () => {
        await seed();
        await api.put('/api/card-types/t1').send({ issuer: 'Chase', color: '#123456' }).expect(200);
        await api.delete('/api/card-types/t1').expect(200);

        const { cards } = await initialData();
        expect(cards[0]).toMatchObject({ issuer: 'Chase', color: '#123456', cardTypeId: null });
    });

    it('keeps what a deleted card type leaves empty', async () => {
        await seed();
        await api.put('/api/card-types/t1').send({ issuer: '' }).expect(200);
        await api.delete('/api/card-types/t1').expect(200);

        const { cards } = await initialData();
        expect(cards[0].issuer).toBe(card.issuer);
    });

    it('removes rewards and unlinks cards with their card type', async () => {
        await seed();
        await api.delete('/api/card-types/t1').expect(200);

        const { rewards, cards } = await initialData();
        expect(rewards).toEqual([]);
        expect(cards[0].cardTypeId).toBeNull();
    });
});

describe('import', () => {
    it('replaces all data', async () => {
        await seed();
        await api.post('/api/import').send({ ...backup(), offers: [], trackedOffers: [] }).expect(200);

        const data = await initialData();
        expect(data.offers).toEqual([]);
        expect(data.cards).toHaveLength(1);
    });

    it('empties a table the payload leaves out', async () => {
        await seed();
        await api.post('/api/import').send({ ...backup(), offers: undefined, trackedOffers: undefined }).expect(200);

        const data = await initialData();
        expect([data.offers, data.trackedOffers]).toEqual([[], []]);
        expect(data.cards).toHaveLength(1);
    });

    it('keeps the existing data when a row is rejected', async () => {
        await seed();
        const broken = { ...backup(), offers: [offer, { ...offer, id: 'o2', merchantName: null }] };
        await api.post('/api/import').send(broken).expect(400);

        expect(await initialData()).toEqual({
            ...backup(),
            cards: [{ ...card, cardHolder: null, notes: null }],
        });
    });

    it.each([
        ['a field of the wrong type', { offers: [{ ...offer, terms: {} }] }, 'offers[o1]: terms must be'],
        ['a column the database refuses', { trackedOffers: [{ ...tracked, dateAdded: null }] }, 'trackedOffers[x1]: NOT NULL'],
        ['a row without an id', { offers: [offer, { ...offer, id: '' }] }, 'offers[#1]: id is required'],
    ])('names the row of %s', async (_name, change, expected) => {
        const { body } = await api.post('/api/import').send({ ...backup(), ...change }).expect(400);
        expect(body.error).toContain(expected);
    });

    it('rejects a payload whose collection is not an array', async () => {
        const { body } = await api.post('/api/import').send({ cards: 'x' }).expect(400);
        expect(body.error).toBe('cards must be an array');
    });

    it('skips rows that point at a deleted row and unlinks a card from a deleted type', async () => {
        await api.post('/api/import').send({
            ...backup(),
            cards: [card, { ...card, id: 'c2', cardTypeId: 'gone' }],
            trackedOffers: [tracked, { ...tracked, id: 'x2', offerId: 'gone' }],
            rewards: [reward, { ...reward, id: 'r2', cardTypeId: 'gone' }],
        }).expect(200);

        const data = await initialData();
        expect(data.cards.map(row => row.cardTypeId)).toEqual(['t1', null]);
        expect(data.trackedOffers.map(row => row.id)).toEqual(['x1']);
        expect(data.rewards.map(row => row.id)).toEqual(['r1']);
    });

    it('keeps the first of two tracked offers for the same card and offer', async () => {
        await api.post('/api/import').send({ ...backup(), trackedOffers: [tracked, { ...tracked, id: 'x2' }] }).expect(200);

        const { trackedOffers } = await initialData();
        expect(trackedOffers.map(row => row.id)).toEqual(['x1']);
    });

    it('accepts a backup larger than 100kb', async () => {
        const offers = Array.from({ length: 400 }, (_, i) => ({ ...offer, id: `o${i}`, terms: 'x'.repeat(300) }));
        await api.post('/api/import').send({ ...backup(), offers, trackedOffers: [] }).expect(200);

        expect((await initialData()).offers).toHaveLength(400);
    });
});

describe('an offer past its expiry date', () => {
    const expiredOffer = { ...offer, id: 'o2', expiryDate: '2020-01-01' };
    const expiredTracked = { id: 'x2', offerId: 'o2', cardId: 'c1', status: 'Added', dateAdded: '2019-12-01T00:00:00.000Z' };
    const secondCard = { ...card, id: 'c2', last4: '5678' };
    const seedExpired = () =>
        api.post('/api/import').send({
            ...backup(), cards: [card, secondCard], offers: [offer, expiredOffer], trackedOffers: [tracked, expiredTracked],
        }).expect(200);

    it('still takes a new card on its last day, by the local clock', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(2030, 0, 31, 23, 30) });
        try {
            await api.post('/api/import').send({ ...backup(), offers: [{ ...offer, expiryDate: '2030-01-31' }], trackedOffers: [] }).expect(200);
            await api.post('/api/tracked-offers').send(tracked).expect(200);
            await api.delete('/api/tracked-offers/x1').expect(200);

            vi.setSystemTime(new Date(2030, 1, 1, 0, 30));
            await api.post('/api/tracked-offers').send(tracked).expect(400);
        } finally {
            vi.useRealTimers();
        }
    });

    it('refuses a new tracked offer through POST', async () => {
        await seedExpired();
        const { body } = await api.post('/api/tracked-offers').send({
            id: 'x3', offerId: 'o2', cardId: 'c2', status: 'Added', dateAdded: '2026-01-01T00:00:00.000Z',
        }).expect(400);
        expect(body.error).toBe('offers o2: its expiry date 2020-01-01 has passed, it cannot be put on a new card');
    });

    it('refuses a new card through with-cards and writes nothing', async () => {
        await seedExpired();
        const { body } = await api.put('/api/offers/o2/with-cards').send({
            offer: {}, isNew: false, cardIds: ['c2'], seenRowIds: [],
        }).expect(400);
        expect(body.error).toBe('offers o2: its expiry date 2020-01-01 has passed, it cannot be put on a new card');
        const { trackedOffers } = await initialData();
        expect(trackedOffers.map(row => row.id).sort()).toEqual(['x1', 'x2']);
    });

    it('still lets it keep the cards it already has', async () => {
        await seedExpired();
        await api.put('/api/offers/o2/with-cards').send({
            offer: { terms: 'kept' }, isNew: false, cardIds: ['c1'], seenRowIds: ['x2'],
        }).expect(200);

        const { trackedOffers, offers } = await initialData();
        expect(trackedOffers.filter(row => row.offerId === 'o2').map(row => row.id)).toEqual(['x2']);
        expect(offers.find(row => row.id === 'o2').terms).toBe('kept');
    });
});
