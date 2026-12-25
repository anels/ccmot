import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppData, CreditCard, TrackedOffer } from '../types';

vi.mock('../api/client', () => ({
    decodeAppData: (data: AppData) => data,
    api: Object.fromEntries([
        'importData', 'addCard', 'updateCard', 'deleteCard', 'saveOffer', 'deleteOffer',
        'addTrackedOffer', 'updateTrackedOfferStatus', 'deleteTrackedOffer',
        'addCardType', 'updateCardType', 'deleteCardType', 'addReward', 'updateReward', 'deleteReward',
        'addMerchantLogo', 'updateMerchantLogo', 'deleteMerchantLogo',
        'getRawInitialData',
    ].map(name => [name, vi.fn()])),
}));

const empty = (): AppData => ({ cards: [], offers: [], trackedOffers: [], cardTypes: [], merchantLogos: [], rewards: [] });
const card: CreditCard = { id: 'c1', name: 'Gold', issuer: 'Amex', last4: '1234', color: '#000000', cardTypeId: 't1' };
const offer = { id: 'o1', merchantName: 'Best Buy', description: 'd', terms: '', category: 'Shopping', expiryDate: '2030-01-31' };
const tracked: TrackedOffer = { id: 'x1', offerId: 'o1', cardId: 'c1', status: 'Added', dateAdded: '2030-01-01T00:00:00.000Z' };
const filled = (): AppData => ({
    cards: [card],
    offers: [offer],
    trackedOffers: [tracked],
    cardTypes: [{ id: 't1', name: 'Gold', issuer: 'Amex', color: '#B8860B' }],
    merchantLogos: [],
    rewards: [{ id: 'r1', cardTypeId: 't1', category: 'Dining', rewardValue: 4, rewardUnit: '%', description: '' }],
});

// Loaded anew for each test: the store module keeps the last server answer
// outside its state, which one test would hand to the next.
let api: typeof import('../api/client').api;
let useStore: typeof import('./store').useStore;

const store = () => useStore.getState();
const data = () => store().exportData();
const down = () => Promise.reject(new Error('Failed to fetch'));

beforeEach(async () => {
    vi.resetModules();
    ({ api } = await import('../api/client'));
    ({ useStore } = await import('./store'));
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    useStore.setState({ ...filled(), error: null });
});

describe('a write the server rejects', () => {
    const writes: [string, keyof typeof api, () => Promise<{ ok: boolean }>][] = [
        ['addCard', 'addCard', () => store().addCard({ ...card, id: undefined } as never)],
        ['updateCard', 'updateCard', () => store().updateCard('c1', { name: 'x' })],
        ['deleteCard', 'deleteCard', () => store().deleteCard('c1')],
        ['saveOffer', 'saveOffer', () => store().saveOffer(offer, [])],
        ['deleteOffer', 'deleteOffer', () => store().deleteOffer('o1')],
        ['trackOffer', 'addTrackedOffer', () => store().trackOffer('o1', 'c2')],
        ['updateOfferStatus', 'updateTrackedOfferStatus', () => store().updateOfferStatus('x1', 'Used')],
        ['deleteTrackedOffer', 'deleteTrackedOffer', () => store().deleteTrackedOffer('x1')],
        ['addCardType', 'addCardType', () => store().addCardType({ name: 'x', issuer: 'Amex', color: '' })],
        ['updateCardType', 'updateCardType', () => store().updateCardType('t1', { name: 'x' })],
        ['deleteCardType', 'deleteCardType', () => store().deleteCardType('t1')],
        ['addReward', 'addReward', () => store().addReward({ cardTypeId: 't1', category: 'Travel', rewardValue: 2, rewardUnit: '%' })],
        ['updateReward', 'updateReward', () => store().updateReward('r1', { rewardValue: 5 })],
        ['deleteReward', 'deleteReward', () => store().deleteReward('r1')],
    ];

    it.each(writes)('%s leaves the data alone with the backend down', async (_name, request, write) => {
        vi.mocked(api[request]).mockImplementation(down);
        vi.mocked(api.getRawInitialData).mockImplementation(down);

        const result = await write();

        expect(result).toEqual({ ok: false, error: 'Failed to fetch' });
        expect(data()).toEqual(filled());
        expect(store().error).toMatch(/\(Failed to fetch\)\. The change was not saved\.$/);
    });

    it('reloads, in case the data was stale', async () => {
        vi.mocked(api.deleteCard).mockRejectedValue(new Error('cards c1 not found'));
        vi.mocked(api.getRawInitialData).mockResolvedValue(empty());

        await store().deleteCard('c1');

        expect(store()).toMatchObject(empty());
    });

    it('keeps the saved result of a write running beside it', async () => {
        const server = filled();
        let release = () => {};
        vi.mocked(api.addTrackedOffer).mockImplementation(row => row.cardId === 'bad'
            ? Promise.reject(new Error('rejected'))
            : new Promise<unknown>(resolve => { release = () => resolve({}); }));
        vi.mocked(api.getRawInitialData).mockResolvedValue(server);

        const slow = store().trackOffer('o1', 'good');
        await store().trackOffer('o1', 'bad');
        release();
        await slow;

        expect(data().trackedOffers.map(row => row.cardId)).toEqual(['c1', 'good']);
    });
});

describe('merchant logos', () => {
    const image = 'data:image/png;base64,iVBORw0KGgo=';

    it('creates one for a merchant that has none', async () => {
        vi.mocked(api.addMerchantLogo).mockResolvedValue({});

        expect(await store().setMerchantLogo('best buy', image)).toEqual({ ok: true });
        expect(store().merchantLogos).toEqual([{ id: expect.any(String), merchantKey: 'best buy', image }]);
    });

    it('updates the existing one', async () => {
        useStore.setState({ merchantLogos: [{ id: 'l1', merchantKey: 'best buy', image: 'old' }] });
        vi.mocked(api.updateMerchantLogo).mockResolvedValue({});

        await store().setMerchantLogo('best buy', image);

        expect(api.updateMerchantLogo).toHaveBeenCalledWith('l1', { image });
        expect(store().merchantLogos).toEqual([{ id: 'l1', merchantKey: 'best buy', image }]);
    });

    it('removes it when the image is cleared', async () => {
        useStore.setState({ merchantLogos: [{ id: 'l1', merchantKey: 'best buy', image }] });
        vi.mocked(api.deleteMerchantLogo).mockResolvedValue({});

        await store().setMerchantLogo('best buy', undefined);

        expect(api.deleteMerchantLogo).toHaveBeenCalledWith('l1');
        expect(store().merchantLogos).toEqual([]);
    });

    it('does nothing for a merchant that has none and no image', async () => {
        expect(await store().setMerchantLogo('best buy', undefined)).toEqual({ ok: true });
        expect(api.addMerchantLogo).not.toHaveBeenCalled();
    });
});

describe('a write the server accepts', () => {
    it('changes nothing until then', async () => {
        let accept = () => {};
        vi.mocked(api.addCard).mockReturnValue(new Promise<unknown>(resolve => { accept = () => resolve({}); }));

        const write = store().addCard({ name: 'New', issuer: 'Citi', last4: '9999', color: '#111111' });
        expect(data().cards).toHaveLength(1);
        accept();

        expect(await write).toEqual({ ok: true });
        expect(data().cards.map(row => row.name)).toEqual(['Gold', 'New']);
    });

    const changes: [string, () => Promise<{ ok: boolean }>, () => Partial<AppData>][] = [
        ['updateCard', () => store().updateCard('c1', { name: 'x' }), () => ({ cards: [{ ...card, name: 'x' }] })],
        ['deleteCard', () => store().deleteCard('c1'), () => ({ cards: [], trackedOffers: [] })],
        ['deleteOffer', () => store().deleteOffer('o1'), () => ({ offers: [], trackedOffers: [] })],
        ['updateOfferStatus', () => store().updateOfferStatus('x1', 'Used'), () => ({ trackedOffers: [{ ...tracked, status: 'Used' }] })],
        ['deleteTrackedOffer', () => store().deleteTrackedOffer('x1'), () => ({ trackedOffers: [] })],
        ['updateCardType', () => store().updateCardType('t1', { name: 'x' }), () => ({ cardTypes: [{ ...filled().cardTypes[0], name: 'x' }] })],
        ['updateReward', () => store().updateReward('r1', { rewardValue: 5 }), () => ({ rewards: [{ ...filled().rewards[0], rewardValue: 5 }] })],
        ['deleteReward', () => store().deleteReward('r1'), () => ({ rewards: [] })],
    ];

    it.each(changes)('%s changes only its own rows', async (_name, write, changed) => {
        const other = {
            cards: [{ ...card, id: 'c9' }], offers: [{ ...offer, id: 'o9' }],
            trackedOffers: [{ ...tracked, id: 'x9', offerId: 'o9', cardId: 'c9' }],
            cardTypes: [{ ...filled().cardTypes[0], id: 't9' }], rewards: [{ ...filled().rewards[0], id: 'r9' }],
        };
        const withOther = (rows: AppData): AppData => ({
            ...rows,
            cards: [...rows.cards, ...other.cards], offers: [...rows.offers, ...other.offers],
            trackedOffers: [...rows.trackedOffers, ...other.trackedOffers],
            cardTypes: [...rows.cardTypes, ...other.cardTypes], rewards: [...rows.rewards, ...other.rewards],
        });
        useStore.setState(withOther(filled()));

        expect(await write()).toEqual({ ok: true });

        expect(data()).toEqual(withOther({ ...filled(), ...changed() }));
    });

    it('does not track an offer twice on one card', async () => {
        expect(await store().trackOffer('o1', 'c1')).toEqual({ ok: true });

        expect(api.addTrackedOffer).not.toHaveBeenCalled();
        expect(data().trackedOffers).toEqual([tracked]);
    });

    it('clears the message of an earlier failure', async () => {
        useStore.setState({ error: 'Failed to add card (Failed to fetch). The change was not saved.' });

        await store().deleteReward('r1');

        expect(store().error).toBeNull();
    });

    it('exports the rows it has after a write', async () => {
        vi.mocked(api.getRawInitialData).mockResolvedValue(filled());
        await store().refetchData();
        await store().addCard({ name: 'New', issuer: 'Citi', last4: '9999', color: '#111111' });

        expect(data().cards.map(row => row.name)).toEqual(['Gold', 'New']);
    });

    it('answers the id of a new card type', async () => {
        const result = await store().addCardType({ name: 'New', issuer: 'Citi', color: '' });

        const added = data().cardTypes[1];
        expect(result).toEqual({ ok: true, id: added.id });
        expect(added.color).toBe('#374151');
    });

    it('replaces an offer and its rows with what the server saved', async () => {
        const saved = { offer: { ...offer, description: 'new' }, trackedOffers: [{ ...tracked, id: 'x2', cardId: 'c2' }] };
        vi.mocked(api.saveOffer).mockResolvedValue({ data: saved });

        await store().saveOffer({ ...offer, description: 'new' }, ['c2'], 'o1');

        expect(api.saveOffer).toHaveBeenCalledWith(
            { ...offer, description: 'new' },
            { isNew: false, cardIds: ['c2'], seenRowIds: ['x1'] },
        );
        expect(data().offers).toEqual([saved.offer]);
        expect(data().trackedOffers).toEqual(saved.trackedOffers);
    });

    it('gives a new offer an id', async () => {
        vi.mocked(api.saveOffer).mockImplementation(async saved => ({ data: { offer: saved, trackedOffers: [] } }));
        const draft = { merchantName: 'New', description: 'd', terms: '', category: 'Shopping', expiryDate: '2030-01-31' };

        await store().saveOffer(draft, []);

        expect(data().offers).toHaveLength(2);
        expect(data().offers[1].id).toEqual(expect.any(String));
        expect(data().offers[1].id).not.toBe('o1');
    });

    it('removes with a card type what the database removes', async () => {
        await store().deleteCardType('t1');

        expect(data().cardTypes).toEqual([]);
        expect(data().rewards).toEqual([]);
        expect(data().cards[0]).toEqual({ ...card, color: '#B8860B', cardTypeId: undefined });
    });
});

describe('initialize', () => {
    it('shows what the server holds', async () => {
        useStore.setState(empty());
        vi.mocked(api.getRawInitialData).mockResolvedValue(filled());

        await store().initialize();

        // The state itself: exportData would hand back the raw answer.
        expect(store()).toMatchObject({ ...filled(), isLoading: false, error: null });
    });

    it('says so when the backend is down', async () => {
        vi.mocked(api.getRawInitialData).mockImplementation(down);

        await store().initialize();

        expect(store()).toMatchObject({ isLoading: false, error: 'Failed to load data. Is the backend running?' });
    });
});

describe('importData', () => {
    it('answers the server error without raising the banner', async () => {
        vi.mocked(api.importData).mockRejectedValue(new Error('cards[c1]: name is required'));
        vi.mocked(api.getRawInitialData).mockResolvedValue(filled());

        expect(await store().importData(empty())).toEqual({ ok: false, error: 'cards[c1]: name is required' });
        expect(store().error).toBeNull();
    });

    it('shows what the server holds afterwards', async () => {
        vi.mocked(api.getRawInitialData).mockResolvedValue(empty());

        expect(await store().importData(empty())).toEqual({ ok: true });
        expect(store()).toMatchObject(empty());
    });

    it('answers an unreadable backup as a failure', async () => {
        vi.mocked(api.getRawInitialData).mockResolvedValue(filled());

        const result = await store().importData({ cards: [null] } as never);

        expect(result.ok).toBe(false);
        expect(api.importData).not.toHaveBeenCalled();
    });
});
