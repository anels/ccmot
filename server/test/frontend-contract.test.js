// The app's own store and API client against the real API. Each side's other
// tests replace the far side with a fake, so only this file notices when a
// request the app sends is not one the server takes. It lives here because the
// server has no types for the frontend's type check.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { backup, card, offer, reward, startServer } from './hunt-helpers.mjs';

const TABLES = ['cardTypes', 'cards', 'offers', 'trackedOffers', 'merchantLogos', 'rewards'];
const image = 'data:image/png;base64,iVBORw0KGgo=';

let server;
let useStore;
const store = () => useStore.getState();
const shown = () => Object.fromEntries(TABLES.map(table => [table, store()[table]]));

// Runs a write, then checks that what the store shows is what a reload shows.
async function saves(write) {
    expect(await write).toMatchObject({ ok: true });
    const local = shown();
    expect(await store().refetchData()).toBe(true);
    expect(local).toEqual(shown());
}

beforeEach(async () => {
    server = await startServer();
    await server.post('import', backup());
    // The client reads its base URL once, when it is loaded.
    vi.stubEnv('VITE_API_URL', server.base);
    vi.resetModules();
    ({ useStore } = await import('../../src/lib/store'));
    await store().initialize();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    server.close();
});

describe('the store against the real API', () => {
    it('loads what the server holds', () => {
        expect(TABLES.map(table => store()[table].map(row => row.id))).toEqual([['t1'], ['c1'], ['o1'], ['x1'], [], ['r1']]);
    });

    it('saves cards', async () => {
        await saves(store().addCard({ name: 'New', issuer: 'Citi', last4: '9999', color: '#111111', cardHolder: 'Alex', notes: '' }));
        expect(store().cards.map(row => row.name)).toEqual(['Gold', 'New']);

        await saves(store().updateCard('c1', { name: 'Renamed', cardTypeId: undefined }));
        expect(store().cards[0]).toMatchObject({ name: 'Renamed' });
        expect(store().cards[0].cardTypeId).toBeUndefined();

        await saves(store().deleteCard('c1'));
        expect(store().cards.map(row => row.name)).toEqual(['New']);
        expect(store().trackedOffers).toEqual([]);
    });

    it('saves card types, and a deleted one leaves its look on its cards', async () => {
        await saves(store().addCardType({ name: 'Sapphire', issuer: 'Chase', color: '#1A73E8' }));
        await saves(store().updateCardType('t1', { issuer: 'Chase', color: '#123456', image }));
        expect(store().cardTypes[0]).toMatchObject({ issuer: 'Chase', image });

        await saves(store().deleteCardType('t1'));
        expect(store().cardTypes.map(row => row.name)).toEqual(['Sapphire']);
        expect(store().cards[0]).toMatchObject({ issuer: 'Chase', color: '#123456' });
        expect(store().rewards).toEqual([]);
    });

    it('saves offers and the cards that track them', async () => {
        const draft = { merchantName: 'Target', description: '5 back', terms: '', category: 'Shopping', expiryDate: '2099-01-31', url: '', logo: undefined };
        await saves(store().saveOffer(draft, ['c1']));
        const added = store().offers[1];
        expect(added.merchantName).toBe('Target');
        expect(store().trackedOffers.map(row => row.offerId)).toEqual(['o1', added.id]);

        await saves(store().saveOffer({ ...draft, description: '10 back' }, [], added.id));
        expect(store().offers[1].description).toBe('10 back');
        expect(store().trackedOffers.map(row => row.offerId)).toEqual(['o1']);

        await saves(store().deleteOffer('o1'));
        expect(store().offers.map(row => row.id)).toEqual([added.id]);
        expect(store().trackedOffers).toEqual([]);
    });

    it('saves tracked offers', async () => {
        await saves(store().updateOfferStatus('x1', 'Used'));
        expect(store().trackedOffers[0].status).toBe('Used');

        await saves(store().deleteTrackedOffer('x1'));
        expect(store().trackedOffers).toEqual([]);

        await saves(store().trackOffer('o1', 'c1'));
        expect(store().trackedOffers).toMatchObject([{ offerId: 'o1', cardId: 'c1', status: 'Added' }]);
    });

    it('saves merchant logos', async () => {
        const other = 'data:image/png;base64,AAAA';
        await saves(store().setMerchantLogo('best buy', image));
        await saves(store().setMerchantLogo('best buy', other));
        expect(store().merchantLogos).toMatchObject([{ merchantKey: 'best buy', image: other }]);

        await saves(store().setMerchantLogo('best buy', undefined));
        expect(store().merchantLogos).toEqual([]);
    });

    it('saves rewards', async () => {
        await saves(store().addReward({ cardTypeId: 't1', category: 'Travel', rewardValue: 2, rewardUnit: 'x' }));
        await saves(store().updateReward('r1', { rewardValue: 5 }));
        expect(store().rewards.map(row => row.rewardValue)).toEqual([5, 2]);

        await saves(store().deleteReward('r1'));
        expect(store().rewards.map(row => row.category)).toEqual(['Travel']);
    });

    it('imports a backup and shows it', async () => {
        await saves(store().importData({ ...backup(), cards: [{ ...card, name: 'Imported' }] }));

        expect(store().cards.map(row => row.name)).toEqual(['Imported']);
    });

    it('exports the rows as the server stores them, not as the app shows them', async () => {
        await server.post('import', { ...backup(), offers: [{ ...offer, category: '' }], rewards: [{ ...reward, rewardUnit: '' }] });
        await store().refetchData();
        expect([store().offers[0].category, store().rewards[0].rewardUnit]).toEqual(['Shopping', '%']);

        const exported = store().exportData();

        expect([exported.offers[0].category, exported.rewards[0].rewardUnit]).toEqual(['', '']);
    });

    it('reports what the server refused and keeps the data', async () => {
        const before = shown();

        const result = await store().updateOfferStatus('x1', 'bogus');

        expect(result).toEqual({ ok: false, error: 'trackedOffers[x1]: status must be one of Added, Used, Awarded, Expired' });
        expect(shown()).toEqual(before);
    });
});
