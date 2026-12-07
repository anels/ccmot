import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Keeps keyboard focus inside an open dialog (Tab cycles it), focuses the
// dialog when it opens without moving focus the caller already placed, and
// restores focus to whatever had it before.
export function useFocusTrap<T extends HTMLElement>(isOpen: boolean) {
    const containerRef = useRef<T>(null);

    useEffect(() => {
        if (!isOpen) return;
        const previouslyFocused = document.activeElement as HTMLElement | null;
        const container = containerRef.current;
        if (!container) return;

        const focusables = () => Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE));

        if (!container.contains(document.activeElement)) {
            focusables()[0]?.focus();
        }

        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Tab') return;
            const list = focusables();
            if (list.length === 0) return;
            const first = list[0];
            const last = list[list.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };
        document.addEventListener('keydown', onKey);

        return () => {
            document.removeEventListener('keydown', onKey);
            previouslyFocused?.focus?.();
        };
    }, [isOpen]);

    return containerRef;
}
