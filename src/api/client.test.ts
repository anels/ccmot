import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, decodeAppData } from './client';

const answer = (body: unknown, status = 200) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

const offerRow = { id: 'o1', merchantName: 'Best Buy', description: 'd', terms: null, category: 'Shopping', expiryDate: null, url: null };
const offer = { id: 'o1', merchantName: 'Best Buy', description: 'd', terms: '', category: 'Shopping', expiryDate: '' };

afterEach(() => vi.unstubAllGlobals());

describe('ids in request paths', () => {
    it('encodes an id so a slash is not a path segment', async () => {
        const fetchMock = vi.fn(async (url: string) => new Response(JSON.stringify({ url }), { status: 200 }));
        vi.stubGlobal('fetch', fetchMock);

        await api.updateCard('a/b', { name: 'n' });

        expect(fetchMock.mock.calls[0][0]).toContain('/cards/a%2Fb');
    });
});

describe('server rows', () => {
    it('reads null columns as the app types them', async () => {
        answer({
            cards: [{ id: 'c1', cardHolder: null, notes: null, cardTypeId: null }],
            offers: [offerRow],
            trackedOffers: [],
            cardTypes: [],
            rewards: [{ id: 'r1', rewardValue: 0, rewardUnit: 'x', description: null }],
        });

        const data = decodeAppData(await api.getRawInitialData());

        expect(data.cards).toStrictEqual([{ id: 'c1', cardHolder: '', notes: '' }]);
        expect(data.offers).toStrictEqual([offer]);
        expect(data.rewards).toStrictEqual([{ id: 'r1', rewardValue: 0, rewardUnit: 'x', description: '' }]);
    });

    it('files an offer without a category and reads a reward without a unit as percent', async () => {
        answer({
            cards: [],
            offers: [{ ...offerRow, category: '' }],
            trackedOffers: [],
            cardTypes: [],
            rewards: [{ id: 'r1', rewardValue: 2, rewardUnit: '', description: '' }],
        });

        const data = decodeAppData(await api.getRawInitialData());

        expect(data.offers[0].category).toBe('Shopping');
        expect(data.rewards[0].rewardUnit).toBe('%');
    });

    it('leaves a null card type image out', async () => {
        answer({
            cards: [],
            offers: [],
            trackedOffers: [],
            cardTypes: [{ id: 't1', name: 'Gold', issuer: 'Amex', color: '#000000', image: null }],
            rewards: [],
        });

        const data = decodeAppData(await api.getRawInitialData());

        expect(data.cardTypes).toStrictEqual([{ id: 't1', name: 'Gold', issuer: 'Amex', color: '#000000' }]);
    });

    it('sends null to clear a card type image, since JSON drops undefined', async () => {
        const requests: { url: string; body: string }[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            requests.push({ url, body: String(init?.body) });
            return new Response(JSON.stringify({ changes: 1 }));
        }));

        await api.updateCardType('t1', { image: undefined });

        expect(requests[0].url).toContain('/card-types/t1');
        expect(JSON.parse(requests[0].body)).toEqual({ image: null });
    });

    it('sends null to clear an offer logo, since JSON drops undefined', async () => {
        const requests: { url: string; body: string }[] = [];
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            requests.push({ url, body: String(init?.body) });
            return new Response(JSON.stringify({ data: { offer: offerRow, trackedOffers: [] } }));
        }));

        await api.saveOffer({ ...offer, logo: undefined }, { isNew: false, cardIds: [], seenRowIds: [] });

        expect(requests[0].url).toContain('/offers/o1/with-cards');
        expect(JSON.parse(requests[0].body).offer.logo).toBeNull();
    });

    it('reads a saved offer the same way', async () => {
        answer({ data: { offer: offerRow, trackedOffers: [] } });

        const { data } = await api.saveOffer(offer, { isNew: true, cardIds: [], seenRowIds: [] });

        expect(data.offer).toStrictEqual(offer);
    });

    it('rejects with the reason the server gave', async () => {
        answer({ error: 'offers[o1]: merchantName is required' }, 400);

        await expect(api.getRawInitialData()).rejects.toThrow('offers[o1]: merchantName is required');
    });
});
