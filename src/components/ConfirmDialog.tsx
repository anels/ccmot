import React, { useId } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { DialogShell } from './DialogShell';

interface ConfirmDialogProps {
    isOpen: boolean;
    onClose: () => void;
    onConfirm: () => void;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    variant?: 'danger' | 'warning' | 'info';
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
    isOpen,
    onClose,
    onConfirm,
    title,
    message,
    confirmText = 'Delete',
    cancelText = 'Cancel',
    variant = 'danger'
}) => {
    const titleId = useId();

    const iconTint =
        variant === 'danger' ? "bg-destructive/10 text-destructive" :
        variant === 'warning' ? "bg-warning-soft text-warning" :
        "bg-info-soft text-info";
    const buttonTone =
        variant === 'danger' ? "bg-destructive hover:bg-destructive/90 text-destructive-foreground" :
        variant === 'warning' ? "bg-warning hover:bg-warning/90 text-warning-foreground" :
        "bg-foreground hover:bg-foreground/85 text-background";

    return (
        <DialogShell isOpen={isOpen} onClose={onClose} labelledBy={titleId} className="max-w-md">
            <div className="p-5">
                <div className="flex items-start gap-3">
                    <div className={cn("p-2 rounded-md shrink-0", iconTint)}>
                        <AlertTriangle className="w-4 h-4" strokeWidth={2.25} />
                    </div>
                    <div className="flex-1 min-w-0">
                        <h3 id={titleId} className="text-sm font-semibold mb-1">{title}</h3>
                        <p className="text-sm text-muted-foreground leading-relaxed">{message}</p>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-1 rounded-md hover:bg-accent text-muted-foreground hover:text-foreground transition-colors shrink-0"
                        aria-label="Close"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>
            </div>
            <div className="px-5 py-3 bg-muted/30 border-t border-border flex justify-end gap-2">
                <button
                    onClick={onClose}
                    className="h-8 px-3 rounded-md border border-border bg-card hover:bg-accent transition-colors text-xs font-medium uppercase tracking-wider"
                >
                    {cancelText}
                </button>
                <button
                    onClick={() => {
                        onConfirm();
                        onClose();
                    }}
                    autoFocus
                    className={cn("h-8 px-3 rounded-md text-xs font-medium uppercase tracking-wider transition-colors", buttonTone)}
                >
                    {confirmText}
                </button>
            </div>
        </DialogShell>
    );
};
