import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { useCards } from '../hooks/useCards';
import { useSearch } from '../hooks/useSearch';
import { ConfirmDialog } from './ConfirmDialog';
import { Modal } from './Modal';
import { PageHeader } from './PageHeader';
import type { Offer } from '../types';
import { Trash2, Calendar, Info, CreditCard, Edit2, ExternalLink, ChevronDown } from 'lucide-react';
import { cn, isSafeOfferUrl, offerHref } from '../lib/utils';
import { formatExpiry, getOfferExpiry, historyLostBy } from '../lib/lifecycle';
import { useSubmit } from '../hooks/useSubmit';
import { OFFER_SEARCH_FIELDS } from '../lib/search';
import { getCategoryColor } from '../lib/constants';
import { listCategories, similarBuiltin } from '../lib/categories';
import { merchantKey, resolveMerchantLogo } from '../lib/merchantLogo';
import { BRAND_LOGOS } from '../lib/brandLogos';
import { CategoryIcon } from './CategoryIcon';
import { EntityThumb } from './EntityThumb';
import { ImageField } from './ImageField';

type DateInputWithPicker = HTMLInputElement & {
    showPicker?: () => void;
};

const OfferManager: React.FC = () => {
    const cards = useCards();
    const offers = useStore(state => state.offers);
    const trackedOffers = useStore(state => state.trackedOffers);
    const rewards = useStore(state => state.rewards);
    const merchantLogos = useStore(state => state.merchantLogos);
    const saveOffer = useStore(state => state.saveOffer);
    const deleteOffer = useStore(state => state.deleteOffer);
    const setMerchantLogo = useStore(state => state.setMerchantLogo);
    const [isSaving, submit] = useSubmit();
    const [isFormOpen, setIsFormOpen] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [selectedCards, setSelectedCards] = useState<Set<string>>(new Set());
    const [deleteId, setDeleteId] = useState<string | null>(null);
    // Set while asking whether to drop recorded uses and rewards
    const [removalWarning, setRemovalWarning] = useState<string | null>(null);

    const { searchTerm, setSearchTerm, filteredItems: filteredOffers } = useSearch(offers, OFFER_SEARCH_FIELDS);
    // Status and category filters sit on top of the search; expired offers sink to the end
    const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'expired'>('all');
    const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
    // Re-renders once a minute, so an Expired label appears when the day
    // changes while the page stays open (Dashboard does the same).
    const [minute, setMinute] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setMinute(n => n + 1), 60_000);
        return () => clearInterval(timer);
    }, []);

    const visibleOffers = useMemo(() => {
        let list = filteredOffers;
        if (statusFilter !== 'all') list = list.filter(o => getOfferExpiry(o).isPast === (statusFilter === 'expired'));
        if (categoryFilter) list = list.filter(o => (o.category || 'Other') === categoryFilter);
        const byDate = [...list].sort((a, b) => (a.expiryDate || '').localeCompare(b.expiryDate || ''));
        return [...byDate.filter(o => !getOfferExpiry(o).isPast), ...byDate.filter(o => getOfferExpiry(o).isPast)];
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `minute` only forces the date-dependent recompute
    }, [filteredOffers, statusFilter, categoryFilter, minute]);
    const filterCategories = useMemo(() => listCategories(offers, rewards), [offers, rewards]);

    const [formData, setFormData] = useState<Omit<Offer, 'id'>>({
        merchantName: '',
        description: '',
        terms: '',
        expiryDate: '',
        category: 'Shopping', // Default
        url: '',
        logo: '',
    });

    // Same-merchant offers already on record: a heads-up against a double entry,
    // since one merchant often carries several offers at once.
    const merchantSearchKey = formData.merchantName.trim().toLowerCase();
    const sameMerchant = !editingId && merchantSearchKey
        ? offers.filter(offer => offer.merchantName.trim().toLowerCase() === merchantSearchKey)
        : [];

    // Changes whenever the form is reset or loaded, so a late save leaves a newer form alone
    const formSession = useRef(0);
    // The merchant logo is shared by every offer of the merchant, so it is only
    // written when the person actually picked or cleared one in this form. What
    // was shown at open is captured too: removing a shared logo must delete
    // that merchant's, even after a rename, and never one that was not shown.
    const [logoDirty, setLogoDirty] = useState(false);
    const [sharedLogoAtOpen, setSharedLogoAtOpen] = useState<{ key: string; image: string } | null>(null);
    const [removeSharedLogo, setRemoveSharedLogo] = useState(false);
    // The tracked rows this form was opened with: a row tracked since then was
    // never seen here and must survive the save.
    const [seenRowIdsAtOpen, setSeenRowIdsAtOpen] = useState<string[]>([]);

    const resetForm = () => {
        formSession.current += 1;
        setLogoDirty(false);
        setSharedLogoAtOpen(null);
        setRemoveSharedLogo(false);
        setSeenRowIdsAtOpen([]);
        setFormData({
            merchantName: '',
            description: '',
            terms: '',
            // Left blank: the required check catches a save without a date
            // rather than a guessed date landing.
            expiryDate: '',
            category: 'Shopping',
            url: '',
            logo: '',
        });
        setSelectedCards(new Set());
        setEditingId(null);
        setIsFormOpen(false);
    };

    const handleEdit = (offer: Offer) => {
        formSession.current += 1;
        setFormData({
            merchantName: offer.merchantName,
            description: offer.description,
            terms: offer.terms,
            // A date input cannot hold a time: keep only the day it stored.
            expiryDate: offer.expiryDate?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? '',
            category: offer.category || 'Shopping', // Fallback for existing
            url: offer.url || '',
            // Only what this offer owns: a shared or built-in logo must not be
            // saved back as if it were the offer's own.
            logo: offer.logo || '',
        });
        setLogoDirty(false);
        setRemoveSharedLogo(false);
        const key = merchantKey(offer.merchantName);
        const shared = merchantLogos.find(logo => logo.merchantKey === key);
        setSharedLogoAtOpen(shared ? { key, image: shared.image } : null);
        setEditingId(offer.id);
        setIsFormOpen(true);
        // Pre-select cards that are already tracking this offer
        const existingRows = trackedOffers.filter(t => t.offerId === offer.id);
        setSelectedCards(new Set(existingRows.map(t => t.cardId)));
        setSeenRowIdsAtOpen(existingRows.map(t => t.id));
    };

    // Past its date, an offer keeps the cards it is already on but takes no new ones.
    const { isPast: isFormPast } = getOfferExpiry(formData);
    const trackedRows = trackedOffers.filter(t => t.offerId === editingId);
    const trackedCardIds = new Set(trackedRows.map(t => t.cardId));
    const canSelectCard = (cardId: string) => !isFormPast || trackedCardIds.has(cardId);
    // Cards picked before the date was moved into the past are dropped, as are cards
    // deleted since they were picked: the list no longer shows them to deselect
    const cardIdsToSave = Array.from(selectedCards)
        .filter(cardId => canSelectCard(cardId) && cards.some(card => card.id === cardId));

    const save = () => submit(async () => {
        const session = formSession.current;
        const result = await saveOffer(formData, cardIdsToSave, editingId ?? undefined, editingId ? seenRowIdsAtOpen : undefined);
        // On failure the store has reported it; keep the form so the input is not lost
        if (result.ok && session === formSession.current) {
            if (logoDirty) {
                // A picked logo belongs to the merchant, so every offer of it
                // picks it up. A removal deletes only the shared one that was shown.
                if (formData.logo) await setMerchantLogo(merchantKey(formData.merchantName), formData.logo);
                else if (removeSharedLogo && sharedLogoAtOpen) await setMerchantLogo(sharedLogoAtOpen.key, undefined);
            }
            if (session === formSession.current) resetForm();
        }
    });

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();

        const lost = historyLostBy(trackedRows, cardIdsToSave);
        if (lost.length === 0) {
            save();
            return;
        }
        const names = lost.map(row => `${cards.find(card => card.id === row.cardId)?.name ?? 'Unknown card'} (${row.status})`);
        setRemovalWarning(`Saving removes this offer's record on: ${names.join(', ')}.`);
    };

    const toggleCardSelection = (cardId: string) => {
        const newSelected = new Set(selectedCards);
        if (newSelected.has(cardId)) {
            newSelected.delete(cardId);
        } else {
            newSelected.add(cardId);
        }
        setSelectedCards(newSelected);
    };

    const confirmDelete = async () => {
        if (deleteId) {
            await deleteOffer(deleteId);
            setDeleteId(null);
        }
    };

    return (
        <div className="space-y-6">
            <ConfirmDialog
                isOpen={!!deleteId}
                onClose={() => setDeleteId(null)}
                onConfirm={confirmDelete}
                title="Delete Offer"
                message="Are you sure you want to delete this offer? This will also remove it from any cards where it is being tracked."
            />
            <PageHeader
                title="Available Offers"
                searchTerm={searchTerm}
                onSearchChange={setSearchTerm}
                onAddClick={() => {
                    resetForm();
                    setIsFormOpen(true);
                }}
                addButtonLabel="Add Offer"
                isFormOpen={isFormOpen}
                searchPlaceholder="Search offers..."
            />

            <div className="flex items-center gap-2 flex-wrap mb-4">
                <div className="flex items-center gap-1 p-0.5 border border-border rounded-md bg-card">
                    {(['all', 'active', 'expired'] as const).map((status) => (
                        <button
                            key={status}
                            type="button"
                            onClick={() => setStatusFilter(status)}
                            className={cn(
                                "px-2.5 py-1 text-[11px] font-medium rounded-[5px] capitalize transition-colors",
                                statusFilter === status
                                    ? "bg-foreground text-background"
                                    : "text-muted-foreground hover:text-foreground"
                            )}
                        >
                            {status}
                        </button>
                    ))}
                </div>
                <div className="relative">
                    <select
                        value={categoryFilter ?? ''}
                        onChange={(e) => setCategoryFilter(e.target.value || null)}
                        className={cn(
                            "appearance-none text-[11px] font-medium border border-border rounded-md bg-card pl-2.5 pr-7 py-1.5 outline-none cursor-pointer focus:ring-2 focus:ring-ring/40 transition-colors",
                            !categoryFilter && "text-muted-foreground"
                        )}
                    >
                        <option value="">All categories</option>
                        {filterCategories.map(cat => (
                            <option key={cat} value={cat}>{cat}</option>
                        ))}
                    </select>
                    <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none text-muted-foreground">
                        <ChevronDown className="w-3 h-3" />
                    </div>
                </div>
                <span className="text-[11px] text-muted-foreground ml-auto font-mono tabular-nums">
                    {visibleOffers.length} / {offers.length}
                </span>
            </div>

            <Modal
                isOpen={isFormOpen}
                onClose={() => setIsFormOpen(false)}
                title={editingId ? 'Edit Offer' : 'Add New Offer'}
                footer={
                    <>
                        <button
                            type="button"
                            onClick={() => setIsFormOpen(false)}
                            className="h-9 px-3 border border-border bg-card hover:bg-accent rounded-md transition-colors text-xs font-medium uppercase tracking-wider"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            form="offer-form"
                            disabled={isSaving}
                            className="h-9 px-3 bg-foreground hover:bg-foreground/85 text-background rounded-md transition-colors text-xs font-medium uppercase tracking-wider disabled:opacity-30"
                        >
                            {editingId ? 'Update' : 'Save Offer'}
                        </button>
                    </>
                }
            >
                <form id="offer-form" onSubmit={handleSubmit} className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-4">
                            <div>
                                <label className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground mb-1.5">Merchant Name</label>
                                <input
                                    type="text"
                                    required
                                    placeholder="e.g. Best Buy"
                                    className="w-full h-9 px-3 border border-border rounded-md bg-card text-sm focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                                    value={formData.merchantName}
                                    onChange={(e) => setFormData({ ...formData, merchantName: e.target.value })}
                                />
                                {sameMerchant.length > 0 && (
                                    <div className="mt-1.5 text-[11px] text-muted-foreground bg-muted/60 border border-border rounded-md px-2 py-1.5">
                                        <span className="font-medium">Already on record from this merchant:</span>
                                        {sameMerchant.slice(0, 3).map(offer => (
                                            <div key={offer.id} className="truncate">
                                                {offer.description}{offer.expiryDate ? ` · exp ${offer.expiryDate.slice(0, 10)}` : ''}
                                            </div>
                                        ))}
                                        {sameMerchant.length > 3 && <div>and {sameMerchant.length - 3} more</div>}
                                    </div>
                                )}
                            </div>
                            <ImageField
                                label="Merchant Logo"
                                value={formData.logo || (removeSharedLogo ? undefined : sharedLogoAtOpen?.image)}
                                onChange={(logo) => {
                                    setLogoDirty(true);
                                    // Removing what is shown: only a displayed shared logo is marked for deletion.
                                    if (!logo && !formData.logo && sharedLogoAtOpen) setRemoveSharedLogo(true);
                                    if (logo) setRemoveSharedLogo(false);
                                    setFormData(prev => ({ ...prev, logo }));
                                }}
                                hint="Optional and shared by every offer from this merchant. PNG, JPEG or WebP; resized to 512 px."
                                previewClassName="w-12 h-12"
                            />
                            <div>
                                <label className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground mb-1.5">Expiry Date</label>
                                <input
                                    type="date"
                                    required
                                    className="w-full h-9 px-3 border border-border rounded-md bg-card text-sm font-mono tabular-nums focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none cursor-pointer"
                                    value={formData.expiryDate}
                                    onChange={(e) => setFormData({ ...formData, expiryDate: e.target.value })}
                                    onClick={(e) => {
                                        try {
                                            // Explicitly show picker on click for better UX
                                            const input = e.currentTarget as DateInputWithPicker;
                                            input.showPicker?.();
                                        } catch {
                                            // Fallback or ignore if not supported
                                        }
                                    }}
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground mb-2">Category</label>
                            <div className="flex flex-wrap gap-1.5">
                                {listCategories(offers, rewards).map((cat) => {
                                    const cc = getCategoryColor(cat);
                                    const active = formData.category === cat;
                                    return (
                                        <button
                                            key={cat}
                                            type="button"
                                            onClick={() => setFormData({ ...formData, category: cat })}
                                            className={cn(
                                                "flex items-center gap-2 px-2.5 py-1.5 rounded-md border transition-colors text-left whitespace-nowrap",
                                                active
                                                    ? cn(cc.tile, cc.text, "ring-1 ring-inset border-transparent", cc.ring)
                                                    : "border-border bg-card hover:bg-accent text-muted-foreground"
                                            )}
                                        >
                                            <CategoryIcon category={cat} className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                                            <span className="text-[11px] font-medium">{cat}</span>
                                        </button>
                                    );
                                })}
                            </div>
                            {listCategories(offers, rewards)
                                .map(cat => ({ cat, shadowOf: similarBuiltin(cat) }))
                                .filter(entry => entry.shadowOf)
                                .map(({ cat, shadowOf }) => (
                                    <p key={cat} className="text-[11px] text-muted-foreground">
                                        <span className="font-medium">&ldquo;{cat}&rdquo;</span> shadows the built-in{' '}
                                        <span className="font-medium">{shadowOf}</span>. Prefer the built-in so its offers
                                        group with everything else.
                                    </p>
                                ))}
                        </div>
                        <div className="md:col-span-2">
                            <label className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground mb-1.5">Offer Details</label>
                            <input
                                type="text"
                                required
                                placeholder="e.g. Spend $100, get $20 back"
                                className="w-full h-9 px-3 border border-border rounded-md bg-card text-sm focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                                value={formData.description}
                                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                            />
                        </div>
                        <div className="md:col-span-2">
                            <label className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground mb-1.5">Terms & Conditions</label>
                            <textarea
                                rows={3}
                                placeholder="e.g. Online only, expires soon..."
                                className="w-full px-3 py-2 border border-border rounded-md bg-card text-sm focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none resize-none"
                                value={formData.terms}
                                onChange={(e) => setFormData({ ...formData, terms: e.target.value })}
                            />
                        </div>
                        <div className="md:col-span-2">
                            <label className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground mb-1.5">Link (optional)</label>
                            <input
                                type="text"
                                inputMode="url"
                                placeholder="https://..."
                                className="w-full h-9 px-3 border border-border rounded-md bg-card text-sm focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                                value={formData.url ?? ''}
                                onChange={(e) => setFormData({ ...formData, url: e.target.value })}
                            />
                        </div>
                    </div>

                    {/* Card Selection */}
                    <div className="pt-4 border-t border-border">
                        <label className="block text-[11px] font-medium uppercase tracking-wider text-muted-foreground mb-2">
                            Track on Cards
                        </label>
                        {isFormPast && (
                            <p className="text-xs text-muted-foreground mb-2">
                                The expiry date has passed, so this offer can't be added to more cards.
                            </p>
                        )}
                        {cards.length === 0 ? (
                            <p className="text-sm text-muted-foreground">No cards available. Add cards in the Cards tab first.</p>
                        ) : (
                            <div className="space-y-2">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                    {cards.map(card => {
                                        const selectable = canSelectCard(card.id);
                                        const selected = selectable && selectedCards.has(card.id);
                                        return (
                                            <div
                                                key={card.id}
                                                aria-disabled={!selectable}
                                                aria-checked={selected}
                                                role="checkbox"
                                                tabIndex={selectable ? 0 : -1}
                                                onKeyDown={(e) => {
                                                    if (!selectable) return;
                                                    if (e.key === 'Enter' || e.key === ' ') {
                                                        e.preventDefault();
                                                        toggleCardSelection(card.id);
                                                    }
                                                }}
                                                onClick={() => {
                                                    if (!selectable) return;
                                                    toggleCardSelection(card.id);
                                                }}
                                                className={cn(
                                                    "flex items-center p-2.5 border rounded-md transition-colors",
                                                    selectable ? "cursor-pointer" : "cursor-not-allowed opacity-50",
                                                    selected
                                                        ? "bg-foreground/5 border-foreground"
                                                        : cn("border-border bg-card", selectable && "hover:bg-accent")
                                                )}
                                            >
                                                {card.image ? (
                                                    <img
                                                        src={card.image}
                                                        alt=""
                                                        className="w-1 h-8 rounded-sm mr-2.5 shrink-0 object-cover"
                                                    />
                                                ) : (
                                                    <div
                                                        className="w-1 h-8 rounded-sm mr-2.5 shrink-0"
                                                        style={{ backgroundColor: card.color || '#666' }}
                                                    />
                                                )}
                                                <CreditCard className="w-3.5 h-3.5 text-muted-foreground mr-2 shrink-0" />
                                                <div className="flex-1 min-w-0">
                                                    <div className="text-xs font-medium truncate">{card.name}</div>
                                                    <div className="text-[11px] text-muted-foreground font-mono">
                                                        {card.issuer} · •••• {card.last4}
                                                    </div>
                                                </div>
                                                {selected && (
                                                    <div className="dot bg-foreground shrink-0 ml-2" />
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>


                </form>
            </Modal>

            {/* After the form in the document, so it stacks above it */}
            <ConfirmDialog
                isOpen={!!removalWarning}
                onClose={() => setRemovalWarning(null)}
                onConfirm={save}
                title="Remove Cards"
                message={removalWarning ?? ''}
                confirmText="Remove"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {visibleOffers.map((offer) => {
                    const { isPast } = getOfferExpiry(offer);

                    const cc = getCategoryColor(offer.category);
                    return (
                        <div key={offer.id} className={cn(
                            "bg-card border border-border rounded-lg overflow-hidden transition-colors relative group",
                            isPast ? "opacity-60 hover:opacity-100" : "hover:border-foreground/30"
                        )}>
                            <div className={cn("h-0.5 w-full", cc.bar)} aria-hidden />
                            <div className="p-4">
                            <div className="flex justify-between items-start mb-2 gap-3">
                                <div className="flex items-start gap-2.5 min-w-0">
                                    <EntityThumb
                                        name={offer.merchantName}
                                        image={resolveMerchantLogo(offer.merchantName, merchantLogos, offer.logo, BRAND_LOGOS)}
                                        className="w-8 h-8 rounded-md text-xs shrink-0"
                                    />
                                    <div className="min-w-0">
                                        <h3 className={cn("text-sm font-semibold leading-tight tracking-tight truncate", isPast && "line-through decoration-destructive/50")}>
                                            {offer.merchantName}
                                        </h3>
                                        <span className={cn("text-[10px] uppercase tracking-widest font-medium", cc.text)}>{offer.category}</span>
                                    </div>
                                </div>
                                <div className="flex gap-0.5 shrink-0">
                                    <button
                                        onClick={() => handleEdit(offer)}
                                        className="p-1 text-muted-foreground hover:text-foreground hover:bg-accent rounded-md transition-colors"
                                        aria-label="Edit offer"
                                    >
                                        <Edit2 className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                        onClick={() => setDeleteId(offer.id)}
                                        className="p-1 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors"
                                        aria-label="Delete offer"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>

                            <p className="text-sm text-foreground/90 font-medium mb-2 leading-snug">{offer.description}</p>

                            {isSafeOfferUrl(offer.url) && !isPast && (
                                <a
                                    href={offerHref(offer.url)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 -mt-1 mb-2 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
                                >
                                    <ExternalLink className="w-3 h-3" />
                                    Open offer
                                </a>
                            )}

                            <div className={cn("text-xs text-muted-foreground mb-3 line-clamp-2 leading-relaxed", !offer.terms && "hidden")} title={offer.terms}>
                                <Info className="w-3 h-3 inline mr-1 mb-0.5" />
                                {offer.terms}
                            </div>

                            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-muted-foreground border-t border-border pt-2">
                                <div className="flex items-center gap-1.5">
                                    <Calendar className="w-3 h-3" />
                                    <span className="uppercase tracking-wider opacity-70">EXP</span>
                                    {formatExpiry(offer)}
                                </div>
                                {isPast && <span className="text-destructive uppercase tracking-wider">Expired</span>}
                            </div>
                            </div>
                        </div>
                    );
                })}

                {offers.length > 0 && visibleOffers.length === 0 && !isFormOpen && (
                    <div className="col-span-full py-16 text-center border border-dashed border-border rounded-lg">
                        <p className="text-sm font-medium">No offers match these filters</p>
                        <p className="text-xs text-muted-foreground">Try widening the status or category filters.</p>
                    </div>
                )}

                {offers.length === 0 && !isFormOpen && (
                    <div className="col-span-full py-16 text-center border border-dashed border-border rounded-lg grid-pattern relative">
                        <div className="relative inline-flex flex-col items-center gap-2 px-8 py-6 bg-background rounded-lg border border-border">
                            <p className="text-sm font-medium">No offers yet</p>
                            <p className="text-xs text-muted-foreground">Click "Add Offer" to start tracking.</p>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default OfferManager;
