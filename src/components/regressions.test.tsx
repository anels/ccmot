// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useStore } from '../lib/store';
import OfferManager from './OfferManager';
import { TrackedOfferCard } from './TrackedOfferCard';
import { CatalogOfferCard } from './CatalogOfferCard';
import { RewardConfig } from './RewardConfig';
import CardManager from './CardManager';
import { ThemeProvider } from '../hooks/theme-provider';
import type { CardType, CreditCard, Offer, Reward, TrackedOffer } from '../types';
import type { TrackedItem } from '../lib/dashboard';

// The store's own actions, to put back after each test replaced some with mocks.
const initialState = useStore.getState();

const logoA = 'data:image/png;base64,AAAA';

const makeOffer = (over: Partial<Offer> = {}): Offer => ({
    id: 'o1',
    merchantName: 'Acme',
    description: 'Spend $50, get $10 back',
    terms: '',
    expiryDate: '2099-12-31',
    category: 'Shopping',
    url: '',
    logo: '',
    ...over,
});

const makeCard = (over: Partial<CreditCard> = {}): CreditCard => ({
    id: 'c1',
    name: 'Gold Card',
    issuer: 'Amex',
    last4: '1234',
    color: '#111111',
    cardHolder: '',
    notes: '',
    ...over,
});

const makeCardType = (over: Partial<CardType> = {}): CardType => ({
    id: 't1',
    name: 'Gold Card',
    issuer: 'Amex',
    color: '#111111',
    ...over,
});

const makeReward = (over: Partial<Reward> = {}): Reward => ({
    id: 'r1',
    cardTypeId: 't1',
    category: 'Dining',
    rewardValue: 5,
    rewardUnit: '%',
    description: '',
    ...over,
});

const trackedItem = (offer: Offer): TrackedItem => ({
    id: 'to1',
    offerId: offer.id,
    cardId: 'c1',
    status: 'Added',
    dateAdded: '2026-01-01T00:00:00.000Z',
    offer,
    card: makeCard(),
    state: { status: 'Added', next: 'Used', canReset: false },
});

afterEach(() => {
    cleanup();
    useStore.setState(initialState, true);
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete (window as { matchMedia?: unknown }).matchMedia;
    document.documentElement.className = '';
    localStorage.clear();
});

describe('C05 reward edit with a cleared value', () => {
    it('C05 clearing Value in the inline reward edit does not submit a null rewardValue', () => {
        const updateReward = vi.fn().mockResolvedValue({ ok: true });
        useStore.setState({ cardTypes: [makeCardType()], rewards: [makeReward()], offers: [], updateReward });

        render(<RewardConfig />);
        fireEvent.click(screen.getByText('Gold Card'));
        fireEvent.click(screen.getByRole('button', { name: 'Edit reward' }));

        const form = screen.getByRole('button', { name: 'Save' }).closest('form')!;
        fireEvent.change(within(form).getByRole('spinbutton'), { target: { value: '' } });
        fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

        // A cleared value would reach the server as NaN (JSON null).
        expect(updateReward).not.toHaveBeenCalled();
    });

    it('C05 a changed value is saved', async () => {
        const updateReward = vi.fn().mockResolvedValue({ ok: true });
        useStore.setState({ cardTypes: [makeCardType()], rewards: [makeReward()], offers: [], updateReward });

        render(<RewardConfig />);
        fireEvent.click(screen.getByText('Gold Card'));
        fireEvent.click(screen.getByRole('button', { name: 'Edit reward' }));

        const form = screen.getByRole('button', { name: 'Save' }).closest('form')!;
        fireEvent.change(within(form).getByRole('spinbutton'), { target: { value: '7' } });
        fireEvent.click(within(form).getByRole('button', { name: 'Save' }));

        // Saving closes the inline form.
        await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
        expect(updateReward).toHaveBeenCalledWith('r1', { rewardValue: 7, rewardUnit: '%', description: '' });
    });
});

describe('C16 scheme-less offer links', () => {
    it('C16a OfferManager renders a scheme-less link as absolute https', () => {
        useStore.setState({
            offers: [makeOffer({ url: 'example.com' })],
            cards: [],
            cardTypes: [],
            trackedOffers: [],
            rewards: [],
            merchantLogos: [],
        });

        render(<OfferManager />);
        const link = screen.getByText('Open offer').closest('a')!;
        expect(link.getAttribute('href')).toBe('https://example.com');
    });

    it('C16b TrackedOfferCard renders a scheme-less link as absolute https', () => {
        useStore.setState({ merchantLogos: [] });
        render(
            <TrackedOfferCard
                item={trackedItem(makeOffer({ url: 'example.com' }))}
                onUpdateStatus={vi.fn()}
                onDelete={vi.fn()}
            />,
        );
        const link = screen.getByText('Open offer').closest('a')!;
        expect(link.getAttribute('href')).toBe('https://example.com');
    });

    it('C16c CatalogOfferCard renders a scheme-less link as absolute https', () => {
        useStore.setState({ merchantLogos: [] });
        render(
            <CatalogOfferCard
                offer={makeOffer({ url: 'example.com' })}
                cards={[]}
                trackedOffers={[]}
                onTrackOffer={vi.fn()}
            />,
        );
        const link = screen.getByText('Open offer').closest('a')!;
        expect(link.getAttribute('href')).toBe('https://example.com');
    });
});

describe('C18 expiry date round-trip', () => {
    it('C18 an expiry date stored with a time component can be re-saved', async () => {
        const saveOffer = vi.fn().mockResolvedValue({ ok: true });
        useStore.setState({
            saveOffer,
            offers: [makeOffer({ expiryDate: '2026-01-15T00:00:00.000Z' })],
            cards: [],
            cardTypes: [],
            trackedOffers: [],
            rewards: [],
            merchantLogos: [],
        });

        render(<OfferManager />);
        fireEvent.click(screen.getByRole('button', { name: 'Edit offer' }));

        const dateInput = document.querySelector('input[type="date"]') as HTMLInputElement;
        expect(dateInput.value).toBe('2026-01-15');

        fireEvent.click(screen.getByRole('button', { name: 'Update' }));

        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(saveOffer).toHaveBeenCalledWith(expect.objectContaining({ expiryDate: '2026-01-15' }), [], 'o1', []);
    });
});

describe('the cards an offer is saved on', () => {
    const openForm = (status: TrackedOffer['status']) => {
        const saveOffer = vi.fn().mockResolvedValue({ ok: true });
        const row: TrackedOffer = { id: 'x1', offerId: 'o1', cardId: 'c1', status, dateAdded: '2026-01-01T00:00:00.000Z' };
        useStore.setState({
            saveOffer,
            offers: [makeOffer()],
            cards: [makeCard(), makeCard({ id: 'c2', name: 'Travel Card' })],
            cardTypes: [],
            trackedOffers: [row],
            rewards: [],
            merchantLogos: [],
        });
        render(<OfferManager />);
        fireEvent.click(screen.getByRole('button', { name: 'Edit offer' }));
        return { saveOffer, row };
    };

    it('names only the rows seen when the form opened, so a later one survives', async () => {
        const { saveOffer, row } = openForm('Added');
        // Another tab tracks the offer on the second card while the form is open.
        act(() => useStore.setState({ trackedOffers: [row, { ...row, id: 'x2', cardId: 'c2' }] }));

        fireEvent.click(screen.getByRole('button', { name: 'Update' }));

        await vi.waitFor(() => expect(saveOffer).toHaveBeenCalledWith(expect.anything(), ['c1'], 'o1', ['x1']));
    });

    it('asks before a save drops the record of a use', async () => {
        const { saveOffer } = openForm('Used');
        fireEvent.click(screen.getByRole('checkbox', { name: /Gold Card/ }));
        fireEvent.click(screen.getByRole('button', { name: 'Update' }));

        const warning = screen.getByRole('dialog', { name: 'Remove Cards' });
        expect(warning.textContent).toContain('Gold Card (Used)');
        expect(saveOffer).not.toHaveBeenCalled();

        fireEvent.click(within(warning).getByRole('button', { name: 'Remove' }));

        await vi.waitFor(() => expect(saveOffer).toHaveBeenCalledWith(expect.anything(), [], 'o1', ['x1']));
    });
});

describe('C20 reward edit state', () => {
    it('C20 Cancel discards reward edits before the next edit', () => {
        useStore.setState({
            cardTypes: [makeCardType()],
            rewards: [makeReward()],
            offers: [],
            updateReward: vi.fn().mockResolvedValue({ ok: true }),
        });

        render(<RewardConfig />);
        fireEvent.click(screen.getByText('Gold Card'));
        fireEvent.click(screen.getByRole('button', { name: 'Edit reward' }));

        const form = screen.getByRole('button', { name: 'Save' }).closest('form')!;
        fireEvent.change(within(form).getByRole('spinbutton'), { target: { value: '9' } });
        fireEvent.click(within(form).getByRole('button', { name: 'Cancel' }));

        fireEvent.click(screen.getByRole('button', { name: 'Edit reward' }));
        const reopened = screen.getByRole('button', { name: 'Save' }).closest('form')!;
        expect((within(reopened).getByRole('spinbutton') as HTMLInputElement).value).toBe('5');
    });
});

describe('C28 merchant logo ownership', () => {
    it('C28 removing a shared merchant logo deletes that merchant logo', async () => {
        const setMerchantLogo = vi.fn().mockResolvedValue({ ok: true });
        useStore.setState({
            offers: [makeOffer({ logo: '' })],
            merchantLogos: [{ id: 'm1', merchantKey: 'acme', image: logoA }],
            cards: [],
            cardTypes: [],
            trackedOffers: [],
            rewards: [],
            saveOffer: vi.fn().mockResolvedValue({ ok: true }),
            setMerchantLogo,
        });

        render(<OfferManager />);
        // The card shows the shared logo, so editing it must expose it (and its Remove).
        fireEvent.click(screen.getByRole('button', { name: 'Edit offer' }));
        const dialog = screen.getByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
        // The removal is visible: the shared logo is no longer previewed.
        expect(within(dialog).queryByRole('button', { name: 'Remove' })).toBeNull();
        fireEvent.click(within(dialog).getByRole('button', { name: 'Update' }));

        await vi.waitFor(() => expect(setMerchantLogo).toHaveBeenCalledWith('acme', undefined));
    });

    it('C28 removing an offer-owned logo leaves the shared merchant logo alone', async () => {
        const setMerchantLogo = vi.fn().mockResolvedValue({ ok: true });
        useStore.setState({
            offers: [makeOffer({ logo: logoA })],
            merchantLogos: [{ id: 'm1', merchantKey: 'acme', image: 'data:image/png;base64,SHARED' }],
            cards: [],
            cardTypes: [],
            trackedOffers: [],
            rewards: [],
            saveOffer: vi.fn().mockResolvedValue({ ok: true }),
            setMerchantLogo,
        });

        render(<OfferManager />);
        fireEvent.click(screen.getByRole('button', { name: 'Edit offer' }));
        const dialog = screen.getByRole('dialog');
        fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
        fireEvent.click(within(dialog).getByRole('button', { name: 'Update' }));

        await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        expect(setMerchantLogo).not.toHaveBeenCalled();
    });
});

describe('C37 day tick on the Offers page', () => {
    it('C37 the Offers page updates expiring states as the day passes', () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-12-22T10:00:00'));
        useStore.setState({
            offers: [makeOffer({ expiryDate: '2026-12-22' })],
            cards: [],
            cardTypes: [],
            trackedOffers: [],
            rewards: [],
            merchantLogos: [],
        });

        render(<OfferManager />);
        expect(screen.queryByText('Expired')).toBeNull();

        vi.setSystemTime(new Date('2026-12-23T10:00:00'));
        act(() => {
            vi.advanceTimersByTime(24 * 60 * 60 * 1000);
        });

        expect(screen.queryByText('Expired')).not.toBeNull();
    });
});

describe('C41 system theme changes', () => {
    it('C41 the system theme follows OS changes', () => {
        const handlers: Array<(event: { matches: boolean }) => void> = [];
        const mql = {
            matches: true,
            media: '(prefers-color-scheme: dark)',
            onchange: null as ((event: { matches: boolean }) => void) | null,
            addEventListener: (type: string, handler: (event: { matches: boolean }) => void) => {
                if (type === 'change') handlers.push(handler);
            },
            removeEventListener: vi.fn(),
            addListener: (handler: (event: { matches: boolean }) => void) => handlers.push(handler),
            removeListener: vi.fn(),
            dispatchEvent: vi.fn(),
        };
        (window as { matchMedia?: unknown }).matchMedia = vi.fn(() => mql);

        render(
            <ThemeProvider storageKey="theme-test" defaultTheme="system">
                <div>app</div>
            </ThemeProvider>,
        );
        const root = document.documentElement;
        expect(root.classList.contains('dark')).toBe(true);

        mql.matches = false;
        act(() => {
            handlers.forEach(handler => handler({ matches: false }));
            mql.onchange?.({ matches: false });
        });
        expect(root.classList.contains('light')).toBe(true);
    });
});

describe('C46 editing a card without last4', () => {
    it('C46 an existing card without last4 can be edited and saved', async () => {
        const updateCard = vi.fn().mockResolvedValue({ ok: true });
        useStore.setState({ updateCard, cards: [makeCard({ last4: '' })], cardTypes: [] });

        render(<CardManager />);
        fireEvent.click(screen.getByRole('button', { name: 'Edit card' }));

        fireEvent.click(screen.getByRole('button', { name: 'Update' }));

        await vi.waitFor(() => expect(updateCard).toHaveBeenCalledWith('c1', expect.objectContaining({ name: 'Gold Card', last4: '' })));
    });
});
