// Regressions from the 2026-12-22 bug hunt (frontend lib/store findings).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppData, CreditCard, Offer, Reward, TrackedOffer } from '../types';
import { buildOffersExport, byBestReward } from './dashboard';
import { getReadableTextColor } from './utils';
import { resolveMerchantLogo } from './merchantLogo';
import { ISSUER_MARKS } from './issuerMarks';
import { monogram } from './monogram';

const mocks = vi.hoisted(() => ({
    api: Object.fromEntries([
        'importData', 'addCard', 'updateCard', 'deleteCard', 'saveOffer', 'deleteOffer',
        'addTrackedOffer', 'updateTrackedOfferStatus', 'deleteTrackedOffer',
        'addCardType', 'updateCardType', 'deleteCardType', 'addReward', 'updateReward', 'deleteReward',
        'addMerchantLogo', 'updateMerchantLogo', 'deleteMerchantLogo', 'getRawInitialData',
    ].map(name => [name, vi.fn()])),
}));

vi.mock('../api/client', () => ({
    api: mocks.api,
    decodeAppData: (data: AppData) => data,
}));

const empty = (): AppData => ({ cards: [], offers: [], trackedOffers: [], cardTypes: [], merchantLogos: [], rewards: [] });

const appData = (overrides: Partial<AppData> = {}): AppData => ({
    ...empty(),
    cardTypes: [{ id: 't1', name: 'Gold', issuer: 'Amex', color: '#B8860B' }],
    ...overrides,
});

const reward = (id: string, rewardValue: number, rewardUnit: string = '%', category = 'Dining'): Reward => ({
    id, cardTypeId: 't1', category, rewardValue, rewardUnit: rewardUnit as Reward['rewardUnit'], description: '',
});

const deferred = <T,>() => {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>(r => { resolve = r; });
    return { promise, resolve };
};

async function freshStore() {
    vi.resetModules();
    const { useStore } = await import('./store');
    return useStore;
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('C10 unknown reward unit breaks the reward ranking', () => {
    it('C10 byBestReward stays transitive when a unit is unknown', () => {
        const a = reward('a', 5, 'miles');
        const b = reward('b', 1, '%');
        const c = reward('c', 10, 'x');

        expect(byBestReward(a, b)).toBeLessThanOrEqual(0);
        expect(byBestReward(b, c)).toBeLessThanOrEqual(0);
        // If a <= b and b <= c, a consistent comparator must have a <= c too.
        expect(byBestReward(a, c)).toBeLessThanOrEqual(0);
    });
});

describe('C11 wallet export is not ranked best first within a category', () => {
    it('C11 best_cards lists the better reward first inside one category', () => {
        const result = buildOffersExport(appData({ rewards: [reward('low', 1), reward('high', 5)] }));

        expect(result.best_cards.map(card => card.reward)).toEqual(['5%', '1%']);
    });
});

describe('C14 a failed write reload clobbers a later successful write', () => {
    it('C14 a late reload from a failed write does not undo a later successful one', async () => {
        const useStore = await freshStore();
        const reload = deferred<AppData>();
        mocks.api.getRawInitialData.mockReturnValueOnce(reload.promise);
        mocks.api.addCard.mockRejectedValueOnce(new Error('boom'));
        mocks.api.addCardType.mockResolvedValueOnce({});

        const failed = useStore.getState().addCard({ name: 'X', issuer: 'Citi', last4: '1111', color: '#000000' });
        await vi.waitFor(() => expect(mocks.api.getRawInitialData).toHaveBeenCalled());

        await useStore.getState().addCardType({ name: 'New Type', issuer: 'Chase', color: '#111111' });
        reload.resolve(empty());
        await failed;

        expect(useStore.getState().cardTypes.map(type => type.name)).toContain('New Type');
        expect(useStore.getState().exportData().cardTypes.map(type => type.name)).toContain('New Type');
    });
});

describe('C33 short hex white gets white text', () => {
    it('C33 reads #fff as a light color and returns dark text', () => {
        expect(getReadableTextColor('#fff')).toBe('#0A0A0A');
    });
});

describe('C34 save removes a tracked row added after the form opened', () => {
    it('C34 a save keeps a tracked row added after the form opened', async () => {
        const useStore = await freshStore();
        const card = (id: string): CreditCard => ({ id, name: id, issuer: 'Amex', last4: '1234', color: '#000000' });
        const offer: Offer = { id: 'o1', merchantName: 'Best Buy', description: 'd', terms: '', category: 'Shopping', expiryDate: '2030-01-31' };
        const x1: TrackedOffer = { id: 'x1', offerId: 'o1', cardId: 'c1', status: 'Added', dateAdded: '2030-01-01T00:00:00.000Z' };
        useStore.setState({ ...empty(), cards: [card('c1'), card('c2')], offers: [offer], trackedOffers: [x1] });

        // Another tab tracks the same offer on c2 while this offer's edit form is open.
        mocks.api.addTrackedOffer.mockResolvedValue({});
        await useStore.getState().trackOffer('o1', 'c2');

        // The server's with-cards rule: rows in seenRowIds whose card is not in cardIds are removed.
        mocks.api.saveOffer.mockImplementation(async (saved: Offer, { cardIds, seenRowIds }: { cardIds: string[]; seenRowIds: string[] }) => {
            const wanted = new Set(cardIds);
            const seen = new Set(seenRowIds);
            const trackedOffers = useStore.getState().trackedOffers
                .filter(t => t.offerId !== saved.id || wanted.has(t.cardId) || !seen.has(t.id));
            return { data: { offer: saved, trackedOffers } };
        });

        // The form saves with only c1 selected, as it showed when it opened:
        // the snapshot is the rows it saw then, which excludes x2.
        await useStore.getState().saveOffer(offer, ['c1'], 'o1', ['x1']);

        expect(useStore.getState().trackedOffers.filter(t => t.offerId === 'o1').map(t => t.cardId).sort()).toEqual(['c1', 'c2']);
    });
});

describe('C42 import reports success without reloading', () => {
    it('C42 import reports failure when it cannot reload the imported data', async () => {
        const useStore = await freshStore();
        const before: AppData = { ...empty(), cardTypes: [{ id: 't1', name: 'Old', issuer: 'Amex', color: '#111111' }] };
        mocks.api.getRawInitialData.mockResolvedValueOnce(before);
        await useStore.getState().initialize();

        mocks.api.importData.mockResolvedValueOnce({});
        mocks.api.getRawInitialData.mockRejectedValueOnce(new Error('server down'));

        const imported: AppData = { ...empty(), cardTypes: [{ id: 't2', name: 'Imported', issuer: 'Chase', color: '#222222' }] };
        const result = await useStore.getState().importData(imported);

        expect(result.ok).toBe(false);
    });
});

describe('C49 prototype keys resolve as stored keys', () => {
    it('C49 does not resolve a prototype key as a merchant logo', () => {
        expect(resolveMerchantLogo('constructor', [])).toBeUndefined();
        expect(resolveMerchantLogo('toString', [], undefined, {})).toBeUndefined();
    });

    it('C49 does not resolve a prototype key as an issuer mark', () => {
        expect((ISSUER_MARKS as Record<string, string | undefined>)['constructor']).toBeUndefined();
    });
});

describe('C50 astral first character becomes a lone surrogate', () => {
    it('C50 keeps an astral first character whole', () => {
        expect(monogram('𝐀lpha').initials).toBe('𝐀');
    });
});
