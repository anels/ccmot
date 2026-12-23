import React from 'react';
import { RotateCcw, ArrowRight, Trash2, ExternalLink } from 'lucide-react';
import { format } from 'date-fns';
import type { OfferStatus } from '../types';
import { cn, isSafeOfferUrl, offerHref } from '../lib/utils';
import type { TrackedItem } from '../lib/dashboard';
import { getOfferExpiry } from '../lib/lifecycle';
import { STATUS_COLORS, STATUS_DOT, getCategoryColor } from '../lib/constants';
import { EntityThumb } from './EntityThumb';
import { useMerchantLogo } from '../hooks/useMerchantLogo';

interface TrackedOfferCardProps {
    item: TrackedItem;
    /** Other tracked entries of the same offer. With two or more, the card
     * renders one wallet row per entry, each with its own status and actions. */
    group?: TrackedItem[];
    onUpdateStatus: (id: string, status: OfferStatus) => void;
    onDelete: (id: string) => void;
}

const StatusPill: React.FC<{ status: OfferStatus }> = ({ status }) => (
    <span
        className={cn(
            "px-1.5 py-0.5 rounded text-[10px] font-medium uppercase tracking-wider ring-1 ring-inset flex items-center gap-1 shrink-0",
            STATUS_COLORS[status],
        )}
    >
        <span className={cn("dot", STATUS_DOT[status])} />
        {status}
    </span>
);

/** Chip, card name and last four digits, the wallet line every mode shares.
 *  compact drops the masked-digits prefix for the tight per-row wallet lines. */
const WalletChip: React.FC<{ item: TrackedItem; compact?: boolean }> = ({ item, compact }) => (
    <>
        {item.card.image ? (
            <img
                src={item.card.image}
                alt=""
                className="w-2.5 h-2.5 rounded-sm shrink-0 ring-1 ring-border object-cover"
            />
        ) : (
            <span
                className="w-2.5 h-2.5 rounded-sm shrink-0 ring-1 ring-border"
                style={{ backgroundColor: item.card.color }}
                aria-hidden
            />
        )}
        <span className="font-medium text-foreground/90 truncate min-w-0">{item.card.name}</span>
        <span className={cn("font-mono whitespace-nowrap shrink-0", compact ? "text-muted-foreground" : "text-muted-foreground/50")}>
            {compact ? `· ${item.card.last4}` : '·'}
        </span>
        {!compact && <span className="font-mono whitespace-nowrap shrink-0">•••• {item.card.last4}</span>}
    </>
);

/** Actions of one tracked entry, sized down to live inside a wallet row. */
const EntryActions: React.FC<{
    item: TrackedItem;
    small?: boolean;
    iconOnly?: boolean;
    onUpdateStatus: TrackedOfferCardProps['onUpdateStatus'];
    onDelete: TrackedOfferCardProps['onDelete'];
}> = ({ item, small, iconOnly, onUpdateStatus, onDelete }) => {
    const { next, canReset } = item.state;
    const size = small ? "h-6" : "h-7";
    return (
        <div className="flex items-center gap-1">
            {next && (
                <button
                    onClick={() => onUpdateStatus(item.id, next)}
                    className={cn(
                        size,
                        "px-2 inline-flex items-center gap-1 rounded-md border border-border hover:bg-accent transition-colors text-[10px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground",
                    )}
                    title={`Mark as ${next}`}
                >
                    {!iconOnly && next}
                    <ArrowRight className="w-2.5 h-2.5" strokeWidth={2.5} />
                </button>
            )}
            {canReset && (
                <button
                    onClick={() => onUpdateStatus(item.id, 'Added')}
                    className={cn(
                        size,
                        small ? "w-6" : "w-7",
                        "inline-flex items-center justify-center rounded-md border border-border hover:bg-accent transition-colors text-muted-foreground hover:text-foreground",
                    )}
                    title="Reset"
                    aria-label="Reset"
                >
                    <RotateCcw className="w-3 h-3" />
                </button>
            )}
            <button
                onClick={() => onDelete(item.id)}
                className={cn(
                    size,
                    small ? "w-6" : "w-7",
                    "inline-flex items-center justify-center rounded-md border border-border hover:bg-destructive/10 transition-colors text-muted-foreground hover:text-destructive",
                )}
                title="Stop tracking"
                aria-label="Stop tracking"
            >
                <Trash2 className="w-3 h-3" />
            </button>
        </div>
    );
};

export const TrackedOfferCard: React.FC<TrackedOfferCardProps> = ({ item, group, onUpdateStatus, onDelete }) => {
    const rows = group && group.length > 1 ? group : [item];
    const grouped = rows.length > 1;
    const catColor = getCategoryColor(item.offer.category || 'Other');
    const merchantLogo = useMerchantLogo(item.offer);
    const { date: expiryDate, daysLeft, isPast, isSoon } = getOfferExpiry(item.offer);
    // A used or awarded offer never expires, even once its date has passed.
    const isExpired = rows.every(row => row.state.status === 'Expired');
    const isLapsed = isExpired && isPast;

    return (
        <div
            className={cn(
                "group relative flex bg-card rounded-lg border border-border overflow-hidden transition-colors",
                !isExpired && "hover:border-foreground/30",
                isExpired && "opacity-60",
            )}
        >
            {/* Category color bar */}
            <div
                className={cn("w-1 shrink-0", isExpired ? "bg-zinc-300 dark:bg-zinc-700" : catColor.bar)}
                aria-hidden
            />

            <div className="flex-1 min-w-0 p-4">
                {/* Top row: icon tile + merchant + status */}
                <div className="flex items-start justify-between gap-3 mb-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <EntityThumb
                            name={item.offer.merchantName}
                            image={merchantLogo}
                            className={cn("w-8 h-8 rounded-md text-xs shrink-0", isExpired && "opacity-60")}
                        />
                        <div className="min-w-0 flex-1">
                            <h3
                                className={cn(
                                    "text-sm font-semibold leading-tight truncate",
                                    isExpired && "line-through decoration-muted-foreground/40",
                                )}
                            >
                                {item.offer.merchantName}
                            </h3>
                            <div
                                className={cn(
                                    "text-[11px] font-medium mt-0.5 truncate",
                                    isExpired ? "text-muted-foreground" : catColor.text,
                                )}
                            >
                                {item.offer.category}
                            </div>
                        </div>
                    </div>
                    {grouped ? (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium uppercase tracking-wider bg-muted text-muted-foreground shrink-0">
                            {rows.length} cards
                        </span>
                    ) : (
                        <StatusPill status={item.state.status} />
                    )}
                </div>

                {/* Description */}
                <p className="text-sm text-foreground/80 line-clamp-2 mb-3 min-h-[2.5rem] leading-snug">
                    {item.offer.description}
                </p>

                {isSafeOfferUrl(item.offer.url) && (
                    <a
                        href={offerHref(item.offer.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors mb-3"
                    >
                        <ExternalLink className="w-3 h-3" />
                        Open offer
                    </a>
                )}

                {grouped ? (
                    /* One wallet row per tracked entry, each with its own status and actions. */
                    <div className="space-y-1.5 mb-1">
                        {rows.map(row => (
                            <div key={row.id} className="flex items-center gap-2 rounded-md bg-muted/40 border border-border/60 px-2 py-1.5">
                                <div className="flex items-center gap-2 text-xs min-w-0 flex-1">
                                    <WalletChip item={row} compact />
                                </div>
                                <StatusPill status={row.state.status} />
                                <EntryActions item={row} small iconOnly onUpdateStatus={onUpdateStatus} onDelete={onDelete} />
                            </div>
                        ))}
                    </div>
                ) : (
                    /* Card meta row */
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mb-3">
                        <WalletChip item={item} />
                    </div>
                )}

                {/* Footer */}
                <div className={cn("flex items-center justify-between pt-3 border-t border-border", grouped && "mt-3")}>
                    <div
                        className={cn(
                            "text-[11px] font-mono tabular-nums",
                            isLapsed ? "text-destructive" : isSoon ? "text-warning" : "text-muted-foreground",
                        )}
                    >
                        {expiryDate
                            ? <>
                                <span className="opacity-60 uppercase tracking-wider mr-1">{isLapsed ? 'Expired' : 'Exp'}</span>
                                {format(expiryDate, 'MMM dd, yyyy')}
                                {!isPast && (
                                    <span className="ml-1.5 opacity-70">({daysLeft}d)</span>
                                )}
                            </>
                            : 'No date'}
                    </div>

                    {!grouped && <EntryActions item={item} onUpdateStatus={onUpdateStatus} onDelete={onDelete} />}
                </div>
            </div>
        </div>
    );
};
