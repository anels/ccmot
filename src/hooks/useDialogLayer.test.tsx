// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDialogLayer } from './useDialogLayer';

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

afterEach(cleanup);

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

    it('locks the body scroll until the last dialog closes', () => {
        const { rerender } = render(stacked(true, true, () => {}, () => {}));
        expect(document.body.style.overflow).toBe('hidden');

        rerender(stacked(true, false, () => {}, () => {}));
        expect(document.body.style.overflow).toBe('hidden');

        rerender(stacked(false, false, () => {}, () => {}));
        expect(document.body.style.overflow).toBe('');
    });
});
