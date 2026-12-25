// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../hooks/theme-provider';
import { useStore } from '../lib/store';
import Settings from './Settings';

const initialState = useStore.getState();
const backup = { cards: [{ id: 'c1' }], offers: [], trackedOffers: [], cardTypes: [], rewards: [] };
const importData = vi.fn();

const pick = (content: string) => {
    const { container } = render(<ThemeProvider defaultTheme="light"><Settings /></ThemeProvider>);
    fireEvent.change(container.querySelector('input[type="file"]')!, {
        target: { files: [new File([content], 'backup.json', { type: 'application/json' })] },
    });
};
const confirm = async (button: string) => {
    const dialog = await screen.findByRole('dialog', { name: 'Import Data' });
    fireEvent.click(within(dialog).getByRole('button', { name: button }));
};

beforeEach(() => {
    importData.mockReset().mockResolvedValue({ ok: true });
    useStore.setState({ importData });
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    cleanup();
    useStore.setState(initialState, true);
    vi.restoreAllMocks();
    localStorage.clear();
});

describe('importing a backup', () => {
    it('replaces the data only after a confirmation', async () => {
        pick(JSON.stringify(backup));
        await screen.findByRole('dialog', { name: 'Import Data' });
        expect(importData).not.toHaveBeenCalled();

        await confirm('Import');

        await screen.findByRole('alertdialog', { name: 'Import Successful' });
        expect(importData).toHaveBeenCalledExactlyOnceWith(backup);
    });

    it('does nothing when it is cancelled', async () => {
        pick(JSON.stringify(backup));

        await confirm('Cancel');

        expect(screen.queryByRole('dialog')).toBeNull();
        expect(importData).not.toHaveBeenCalled();
    });

    it('shows why the server refused it', async () => {
        importData.mockResolvedValue({ ok: false, error: 'cards[c1]: name is required' });
        pick(JSON.stringify(backup));

        await confirm('Import');

        const alert = await screen.findByRole('alertdialog', { name: 'Import Failed' });
        expect(alert.textContent).toContain('cards[c1]: name is required');
    });

    it.each([
        ['is not JSON', 'not json', 'Parse Error'],
        ['has no trackedOffers', JSON.stringify({ ...backup, trackedOffers: undefined }), 'Invalid File'],
        ['holds rewards that are not a list', JSON.stringify({ ...backup, rewards: {} }), 'Invalid File'],
    ])('refuses a file that %s', async (_name, content, title) => {
        pick(content);

        await screen.findByRole('alertdialog', { name: title });
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(importData).not.toHaveBeenCalled();
    });
});
