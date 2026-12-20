import React, { useId } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/utils';
import { DialogShell } from './DialogShell';

interface ModalProps {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    children: React.ReactNode;
    className?: string;
    headerActions?: React.ReactNode;
    footer?: React.ReactNode;
}

export const Modal: React.FC<ModalProps> = ({
    isOpen,
    onClose,
    title,
    children,
    className,
    headerActions,
    footer
}) => {
    const titleId = useId();

    return (
        <DialogShell
            isOpen={isOpen}
            onClose={onClose}
            labelledBy={titleId}
            className={cn("flex flex-col max-w-2xl max-h-[90vh]", className)}
        >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
                <h3 id={titleId} className="text-base font-semibold tracking-tight">{title}</h3>
                <div className="flex items-center gap-1">
                    {headerActions}
                    <button
                        onClick={onClose}
                        className="p-1.5 rounded-md hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
                        aria-label="Close"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>

            <div className="p-5 overflow-y-auto flex-1 min-h-0">
                {children}
            </div>

            {footer && (
                <div className="px-5 py-3 border-t border-border bg-muted/30 flex items-center justify-end gap-2 shrink-0">
                    {footer}
                </div>
            )}
        </DialogShell>
    );
};
