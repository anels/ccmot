import React from 'react';
import { cn } from '../lib/utils';
import { useDialogLayer } from '../hooks/useDialogLayer';
import { useFocusTrap } from '../hooks/useFocusTrap';

interface DialogShellProps {
    isOpen: boolean;
    onClose: () => void;
    /** The id of the element that names the dialog. */
    labelledBy: string;
    /** The id of the element that describes it. */
    describedBy?: string;
    role?: 'dialog' | 'alertdialog';
    className?: string;
    children: React.ReactNode;
}

/**
 * What every dialog shares: the overlay, the panel, the scroll lock and Escape
 * through useDialogLayer, the focus trap, and the dialog roles. Callers own
 * only the content inside the panel.
 */
export const DialogShell: React.FC<DialogShellProps> = ({
    isOpen,
    onClose,
    labelledBy,
    describedBy,
    role = 'dialog',
    className,
    children
}) => {
    useDialogLayer(isOpen, onClose);
    const panelRef = useFocusTrap<HTMLDivElement>(isOpen);

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-foreground/40 animate-in fade-in duration-100">
            <div className="absolute inset-0" onClick={onClose} aria-hidden />

            <div
                ref={panelRef}
                role={role}
                aria-modal="true"
                aria-labelledby={labelledBy}
                aria-describedby={describedBy}
                className={cn(
                    "relative z-10 w-full bg-card rounded-lg border border-border shadow-2xl shadow-foreground/10",
                    "overflow-hidden animate-in zoom-in-95 duration-100",
                    className
                )}
            >
                {children}
            </div>
        </div>
    );
};
