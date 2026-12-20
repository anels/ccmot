import React from 'react';
import { RotateCcw, ArrowRight, Trash2 } from 'lucide-react';
import { format } from 'date-fns';
import type { OfferStatus } from '../types';
import { cn } from '../lib/utils';
import type { TrackedItem } from '../lib/dashboard';
import { getOfferExpiry } from '../lib/lifecycle';
import { STATUS_COLORS, STATUS_DOT } from '../lib/constants';
import { EntityThumb } from './EntityThumb';
import { useMerchantLogo } from '../hooks/useMerchantLogo';

interface HistoryRowProps {
    item: TrackedItem;
    onUpdateStatus: (id: string, status: OfferStatus) => void;
    onDelete: (id: string) => void;
}

/**
 * One compact line for a used, awarded or expired offer. The dashboard's
 * history repeats what the category sections already show, so it renders rows
 * about a quarter of a card's height instead of full cards.
 */
export const HistoryRow: React.FC<HistoryRowProps> = ({ item, onUpdateStatus, onDelete }) => {
    const { status, next, canReset } = item.state;
    const { date: expiryDate, isPast } = getOfferExpiry(item.offer);
    // A used or awarded offer never expires, even once its date has passed.
    const isLapsed = status === 'Expired' && isPast;
    const merchantLogo = useMerchantLogo(item.offer);

    return (
        <div
            className={cn(
                "flex items-center gap-3 bg-card rounded-md border border-border px-3 py-2",
                status === 'Expired' && "opacity-60",
            )}
        >
            <EntityThumb
                name={item.offer.merchantName}
                image={merchantLogo}
                className="w-7 h-7 rounded-md text-[10px] shrink-0"
            />

            <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                    <span
                        className={cn(
                            "text-sm font-medium truncate",
                            status === 'Expired' && "line-through decoration-muted-foreground/40",
                        )}
                    >
                        {item.offer.merchantName}
                    </span>
                    <span
                        className={cn(
                            "px-1.5 py-0.5 rounded text-[10px] font-medium uppercase tracking-wider ring-1 ring-inset flex items-center gap-1 shrink-0",
                            STATUS_COLORS[status],
                        )}
                    >
                        <span className={cn("dot", STATUS_DOT[status])} />
                        {status}
                    </span>
                </div>
                <div className="text-[11px] text-muted-foreground truncate flex items-center gap-1.5">
                    {item.card.image ? (
                        <img
                            src={item.card.image}
                            alt=""
                            className="w-2 h-2 rounded-sm ring-1 ring-border shrink-0 object-cover"
                        />
                    ) : (
                        <span
                            className="w-2 h-2 rounded-sm ring-1 ring-border shrink-0"
                            style={{ backgroundColor: item.card.color }}
                            aria-hidden
                        />
                    )}
                    <span className="truncate">{item.card.name}</span>
                    <span className="font-mono shrink-0">•••• {item.card.last4}</span>
                </div>
            </div>

            <div
                className={cn(
                    "text-[11px] font-mono tabular-nums shrink-0",
                    isLapsed ? "text-destructive" : "text-muted-foreground",
                )}
            >
                {expiryDate ? format(expiryDate, 'MMM dd, yyyy') : 'No date'}
            </div>

            <div className="flex items-center gap-1 shrink-0">
                {next && (
                    <button
                        onClick={() => onUpdateStatus(item.id, next)}
                        className="h-6 px-2 inline-flex items-center gap-1 rounded-md border border-border hover:bg-accent transition-colors text-[10px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
                        title={`Mark as ${next}`}
                    >
                        {next}
                        <ArrowRight className="w-2.5 h-2.5" strokeWidth={2.5} />
                    </button>
                )}
                {canReset && (
                    <button
                        onClick={() => onUpdateStatus(item.id, 'Added')}
                        className="h-6 w-6 inline-flex items-center justify-center rounded-md border border-border hover:bg-accent transition-colors text-muted-foreground hover:text-foreground"
                        title="Reset"
                        aria-label="Reset"
                    >
                        <RotateCcw className="w-3 h-3" />
                    </button>
                )}
                <button
                    onClick={() => onDelete(item.id)}
                    className="h-6 w-6 inline-flex items-center justify-center rounded-md border border-border hover:bg-destructive/10 transition-colors text-muted-foreground hover:text-destructive"
                    title="Stop tracking"
                    aria-label="Stop tracking"
                >
                    <Trash2 className="w-3 h-3" />
                </button>
            </div>
        </div>
    );
};
