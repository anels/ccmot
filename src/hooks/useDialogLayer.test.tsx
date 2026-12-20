// @vitest-environment jsdom
import { StrictMode } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDialogLayer } from './useDialogLayer';
import { DialogShell } from '../components/DialogShell';

const Dialog = ({ name, isOpen, onClose }: { name: string; isOpen: boolean; onClose: () => void }) => {
    useDialogLayer(isOpen, onClose);
    return isOpen ? <div>{name}</div> : null;
};

const stacked = (outer: boolean, inner: boolean, closeOuter: () => void, closeInner: () => void) => (
    <>
        <Dialog name="outer" isOpen={outer} onClose={closeOuter} />
        <Dialog name="inner" isOpen={inner} onClose={closeInner} />
    </>
);

afterEach(() => {
    cleanup();
    document.body.style.overflow = '';
});

describe('useDialogLayer', () => {
    it('gives Escape to the topmost dialog only', () => {
        const closeOuter = vi.fn();
        const closeInner = vi.fn();
        const { rerender } = render(stacked(true, true, closeOuter, closeInner));

        fireEvent.keyDown(document, { key: 'Escape' });
        expect(closeInner).toHaveBeenCalledTimes(1);
        expect(closeOuter).not.toHaveBeenCalled();

        rerender(stacked(true, false, closeOuter, closeInner));
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(closeOuter).toHaveBeenCalledTimes(1);

        rerender(stacked(false, false, closeOuter, closeInner));
    });

    it('restores the scroll it locked, under StrictMode', () => {
        document.body.style.overflow = 'auto';
        const { rerender } = render(<StrictMode>{stacked(true, true, () => {}, () => {})}</StrictMode>);
        expect(document.body.style.overflow).toBe('hidden');

        rerender(<StrictMode>{stacked(true, false, () => {}, () => {})}</StrictMode>);
        expect(document.body.style.overflow).toBe('hidden');

        rerender(<StrictMode>{stacked(false, false, () => {}, () => {})}</StrictMode>);
        expect(document.body.style.overflow).toBe('auto');
    });
});

describe('DialogShell', () => {
    const shell = (isOpen: boolean, onClose: () => void) => (
        <DialogShell isOpen={isOpen} onClose={onClose} labelledBy="title">
            <h3 id="title">Title</h3>
        </DialogShell>
    );

    it('names the panel and closes on Escape and on a backdrop click', () => {
        const onClose = vi.fn();
        const { container, getByRole } = render(shell(true, onClose));

        expect(getByRole('dialog', { name: 'Title' }).getAttribute('aria-modal')).toBe('true');

        fireEvent.keyDown(document, { key: 'Escape' });
        expect(onClose).toHaveBeenCalledTimes(1);

        fireEvent.click(container.querySelector('[aria-hidden="true"]')!);
        expect(onClose).toHaveBeenCalledTimes(2);
    });

    it('renders nothing while closed', () => {
        const { queryByRole } = render(shell(false, () => {}));

        expect(queryByRole('dialog')).toBeNull();
    });

    it('keeps an alert role and its description', () => {
        const { getByRole } = render(
            <DialogShell isOpen onClose={() => {}} labelledBy="title" describedBy="message" role="alertdialog">
                <h3 id="title">Title</h3>
                <p id="message">Message</p>
            </DialogShell>
        );

        expect(getByRole('alertdialog', { name: 'Title', description: 'Message' })).toBeTruthy();
    });
});
