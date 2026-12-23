import { create } from 'zustand';
import type { CreditCard, Offer, AppData, OfferStatus, CardType, MerchantLogo, Reward } from '../types';
import { v4 as uuidv4 } from 'uuid';
import { api, decodeAppData } from '../api/client';
import { upgradeBackup } from './backup';
import { DEFAULT_CARD_TYPE_COLOR } from './constants';
import { resolveCards } from './utils';

type RewardInput = Partial<Reward> & Pick<Reward, 'cardTypeId' | 'category' | 'rewardValue' | 'rewardUnit'>;

/** What every write resolves with. Writes never reject. */
export type WriteResult = { ok: true } | { ok: false; error: string };
/** A create also answers the id of what it made. */
export type CreateResult = { ok: true; id: string } | { ok: false; error: string };

interface AppState extends AppData {
    isLoading: boolean;
    error: string | null;
    initialize: () => Promise<void>;
    clearError: () => void;

    // Reloads everything from the server; keeps what it has if that fails.
    // Resolves true only when the answer was applied, not when a newer write
    // superseded it.
    refetchData: () => Promise<boolean>;

    // Writes change local state only once the server has accepted them. A failure
    // is reported in `error` until the next write starts, except by importData,
    // whose caller shows it.
    addCard: (card: Omit<CreditCard, 'id'>) => Promise<WriteResult>;
    updateCard: (id: string, updates: Partial<CreditCard>) => Promise<WriteResult>;
    deleteCard: (id: string) => Promise<WriteResult>;

    /** Creates the offer, or updates it when `id` is given, tracked on exactly `cardIds`. */
    saveOffer: (offer: Omit<Offer, 'id'>, cardIds: string[], id?: string, seenRowIds?: string[]) => Promise<WriteResult>;
    deleteOffer: (id: string) => Promise<WriteResult>;

    trackOffer: (offerId: string, cardId: string) => Promise<WriteResult>;
    updateOfferStatus: (trackedOfferId: string, status: OfferStatus) => Promise<WriteResult>;
    deleteTrackedOffer: (id: string) => Promise<WriteResult>;

    // Bulk Operations (for Sync/Import)
    importData: (data: Partial<AppData>) => Promise<WriteResult>;
    exportData: () => AppData;

    addCardType: (cardType: Omit<CardType, 'id'>) => Promise<CreateResult>;
    updateCardType: (id: string, updates: Partial<CardType>) => Promise<WriteResult>;
    deleteCardType: (id: string) => Promise<WriteResult>;

    /** One picture for every offer of a merchant; undefined removes it. */
    setMerchantLogo: (merchantKey: string, image: string | undefined) => Promise<WriteResult>;

    addReward: (reward: RewardInput) => Promise<WriteResult>;
    updateReward: (id: string, updates: Partial<Reward>) => Promise<WriteResult>;
    deleteReward: (id: string) => Promise<WriteResult>;
}

const errorDetail = (error: unknown) => error instanceof Error && error.message ? error.message : 'Unknown error';

// The last rows the server answered with, as the database stores them, for an
// export that round-trips without the decode defaults written back in. A write
// makes it stale, so it is dropped then and the next load fills it again.
let lastRawData: AppData | null = null;

// Bumped by every applied write and every reload. A reload that resolves with
// an older number is stale and must not overwrite newer state.
let loadGeneration = 0;

export const useStore = create<AppState>((set, get) => {
    // The one path every single change takes: send it, apply it once the server
    // has accepted it, and otherwise report why and reload in case the data was stale.
    async function write<T>(
        failure: string,
        send: () => Promise<T>,
        apply: (state: AppState, response: T) => Partial<AppState>,
    ): Promise<WriteResult> {
        // An earlier failure's message would read as being about this attempt
        set({ error: null });
        try {
            const response = await send();
            set(state => apply(state, response));
            // An export may not miss this write, so the older raw snapshot goes,
            // and a reload still in flight from an earlier failure is now stale.
            lastRawData = null;
            loadGeneration += 1;
            return { ok: true };
        } catch (error) {
            console.error(`${failure}:`, error);
            const detail = errorDetail(error);
            set({ error: `${failure} (${detail}). The change was not saved.` });
            await get().refetchData();
            return { ok: false, error: detail };
        }
    }

    return {
        cards: [],
        offers: [],
        trackedOffers: [],
        cardTypes: [],
        merchantLogos: [],
        rewards: [],
        isLoading: false,
        error: null,

        initialize: async () => {
            set({ isLoading: true, error: null });
            const generation = ++loadGeneration;
            try {
                const raw = await api.getRawInitialData();
                if (generation !== loadGeneration) {
                    // A write or reload already applied newer data.
                    set({ isLoading: false });
                    return;
                }
                lastRawData = raw;
                const data = decodeAppData(raw);

                set({
                    ...data,
                    isLoading: false,
                });
            } catch (error) {
                console.error('Failed to initialize store:', error);
                set({ isLoading: false, error: 'Failed to load data. Is the backend running?' });
            }
        },

        clearError: () => set({ error: null }),

        refetchData: async () => {
            const generation = ++loadGeneration;
            try {
                const raw = await api.getRawInitialData();
                // A newer write won: this answer is stale and was not applied,
                // so a caller that needs the reload (import) must not hear ok.
                if (generation !== loadGeneration) return false;
                lastRawData = raw;
                set(decodeAppData(raw));
                return true;
            } catch (error) {
                console.error('Failed to refetch data:', error);
                return false;
            }
        },

        addCard: async (card) => {
            const newCard = { ...card, id: uuidv4() };
            return write('Failed to add card',
                () => api.addCard(newCard),
                state => ({ cards: [...state.cards, newCard] }));
        },

        updateCard: async (id, updates) => write('Failed to update card',
            () => api.updateCard(id, updates),
            state => ({ cards: state.cards.map(c => (c.id === id ? { ...c, ...updates } : c)) })),

        deleteCard: async (id) => write('Failed to delete card',
            () => api.deleteCard(id),
            state => ({
                cards: state.cards.filter(c => c.id !== id),
                trackedOffers: state.trackedOffers.filter(t => t.cardId !== id),
            })),

        saveOffer: async (offer, cardIds, id, seenAtOpen) => {
            const offerId = id ?? uuidv4();
            // The caller's snapshot wins: a row tracked after the form opened
            // was never seen and must not be deleted.
            const seenRowIds = seenAtOpen ?? get().trackedOffers.filter(t => t.offerId === offerId).map(t => t.id);
            return write(id ? 'Failed to update offer' : 'Failed to add offer',
                () => api.saveOffer({ ...offer, id: offerId }, { isNew: !id, cardIds, seenRowIds }),
                (state, { data }) => ({
                    offers: state.offers.some(o => o.id === offerId)
                        ? state.offers.map(o => (o.id === offerId ? data.offer : o))
                        : [...state.offers, data.offer],
                    trackedOffers: [
                        ...state.trackedOffers.filter(t => t.offerId !== offerId),
                        ...data.trackedOffers,
                    ],
                }));
        },

        deleteOffer: async (id) => write('Failed to delete offer',
            () => api.deleteOffer(id),
            state => ({
                offers: state.offers.filter(o => o.id !== id),
                trackedOffers: state.trackedOffers.filter(t => t.offerId !== id),
            })),

        trackOffer: async (offerId, cardId) => {
            const exists = get().trackedOffers.some(
                (t) => t.offerId === offerId && t.cardId === cardId
            );
            if (exists) return { ok: true };

            const newTrackedOffer = {
                id: uuidv4(),
                offerId,
                cardId,
                status: 'Added' as OfferStatus,
                dateAdded: new Date().toISOString(),
            };

            return write('Failed to track offer',
                () => api.addTrackedOffer(newTrackedOffer),
                state => ({ trackedOffers: [...state.trackedOffers, newTrackedOffer] }));
        },

        updateOfferStatus: async (trackedOfferId, status) => write('Failed to update tracked offer status',
            () => api.updateTrackedOfferStatus(trackedOfferId, status),
            state => ({
                trackedOffers: state.trackedOffers.map(t => (t.id === trackedOfferId ? { ...t, status } : t)),
            })),

        deleteTrackedOffer: async (id) => write('Failed to delete tracked offer',
            () => api.deleteTrackedOffer(id),
            state => ({ trackedOffers: state.trackedOffers.filter(t => t.id !== id) })),

        // The server replaces everything at once, so the new data is loaded rather than applied.
        importData: async (data) => {
            set({ error: null });
            try {
                await api.importData(upgradeBackup(data));
            } catch (error) {
                console.error('Failed to import data to backend:', error);
                // A lost response can follow a committed import, so reload in
                // case the server holds the new data.
                await get().refetchData();
                return { ok: false, error: errorDetail(error) };
            }
            // The import replaced everything, so the reload is part of it: a
            // success reported while the app still shows the old data is a lie.
            if (!await get().refetchData()) {
                return { ok: false, error: 'The import was saved but the data could not be reloaded. Reload the page.' };
            }
            return { ok: true };
        },

        exportData: () => {
            // The server's own rows keep empty categories and units empty, so an
            // export re-imports as exactly what was there. Before the first load
            // succeeds there is nothing raw, so the decoded state stands in.
            if (lastRawData) {
                return lastRawData;
            }
            const state = get();
            return {
                cards: state.cards,
                offers: state.offers,
                trackedOffers: state.trackedOffers,
                cardTypes: state.cardTypes,
                merchantLogos: state.merchantLogos,
                rewards: state.rewards,
            };
        },

        addCardType: async (cardType) => {
            const id = uuidv4();
            const newCardType = { ...cardType, id };
            if (!newCardType.color) newCardType.color = DEFAULT_CARD_TYPE_COLOR;

            const result = await write('Failed to add card type',
                () => api.addCardType(newCardType),
                state => ({ cardTypes: [...state.cardTypes, newCardType] }));
            return result.ok ? { ok: true, id } : result;
        },

        updateCardType: async (id, updates) => write('Failed to update card type',
            () => api.updateCardType(id, updates),
            state => ({ cardTypes: state.cardTypes.map(t => (t.id === id ? { ...t, ...updates } : t)) })),

        deleteCardType: async (id) => write('Failed to delete card type',
            () => api.deleteCardType(id),
            state => ({
                cardTypes: state.cardTypes.filter(c => c.id !== id),
                // As the server does, each card keeps the look its type gave it.
                // The picture is the type's, so it goes with the type.
                cards: state.cards.map(card => card.cardTypeId === id
                    ? { ...resolveCards([card], state.cardTypes)[0], cardTypeId: undefined, image: undefined }
                    : card
                ),
                rewards: state.rewards.filter(r => r.cardTypeId !== id),
            })),

        setMerchantLogo: async (merchantKey, image) => {
            const existing = get().merchantLogos.find(logo => logo.merchantKey === merchantKey);
            if (existing) {
                return image
                    ? write('Failed to update merchant logo',
                        () => api.updateMerchantLogo(existing.id, { image }),
                        state => ({
                            merchantLogos: state.merchantLogos.map(logo =>
                                logo.id === existing.id ? { ...logo, image } : logo),
                        }))
                    : write('Failed to remove merchant logo',
                        () => api.deleteMerchantLogo(existing.id),
                        state => ({ merchantLogos: state.merchantLogos.filter(logo => logo.id !== existing.id) }));
            }
            if (!image) return { ok: true };
            const logo: MerchantLogo = { id: uuidv4(), merchantKey, image };
            return write('Failed to save merchant logo',
                () => api.addMerchantLogo(logo),
                state => ({ merchantLogos: [...state.merchantLogos, logo] }));
        },

        updateReward: async (id, updates) => write('Failed to update reward',
            () => api.updateReward(id, updates),
            state => ({ rewards: state.rewards.map(r => (r.id === id ? { ...r, ...updates } : r)) })),

        addReward: async (reward) => {
            const id = reward.id || uuidv4();
            const newReward: Reward = {
                id,
                cardTypeId: reward.cardTypeId,
                category: reward.category,
                rewardValue: reward.rewardValue,
                rewardUnit: reward.rewardUnit,
                description: reward.description || '',
            };
            return write('Failed to add/update reward',
                () => api.addReward(newReward),
                state => ({ rewards: [...state.rewards.filter(r => r.id !== id), newReward] }));
        },

        deleteReward: async (id) => write('Failed to delete reward',
            () => api.deleteReward(id),
            state => ({ rewards: state.rewards.filter(r => r.id !== id) })),
    };
});
