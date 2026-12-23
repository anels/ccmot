import React, { useState } from 'react';
import { useStore, type WriteResult } from '../lib/store';
import { useSubmit } from '../hooks/useSubmit';
import { CATEGORIES, REWARD_UNITS } from '../lib/constants';
import { listCategories } from '../lib/categories';
import { formatReward } from '../lib/utils';
import { Trash2, Plus, ChevronDown, ChevronRight, Edit2 } from 'lucide-react';
import type { CardIssuer, CardType, Reward } from '../types';
import { CardTypeModal } from './CardTypeModal';
import { ConfirmDialog } from './ConfirmDialog';

// The select's value for typing a new category
const NEW_CATEGORY = '__new__';

type RewardDraft = {
    cardTypeId: string;
    category: string;
    rewardValue: number;
    rewardUnit: Reward['rewardUnit'];
    description: string;
};

export const RewardConfig: React.FC = () => {
    const cardTypes = useStore(state => state.cardTypes);
    const rewards = useStore(state => state.rewards);
    const offers = useStore(state => state.offers);
    const addCardType = useStore(state => state.addCardType);
    const updateCardType = useStore(state => state.updateCardType);
    const deleteCardType = useStore(state => state.deleteCardType);
    const addReward = useStore(state => state.addReward);
    const updateReward = useStore(state => state.updateReward);
    const deleteReward = useStore(state => state.deleteReward);
    const [expandedCardType, setExpandedCardType] = useState<string | null>(null);

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingType, setEditingType] = useState<CardType | undefined>(undefined);
    const [deleteTypeId, setDeleteTypeId] = useState<string | null>(null);

    const categories = listCategories(offers, rewards);

    const handleCreate = () => {
        setEditingType(undefined);
        setIsModalOpen(true);
    };

    const handleEdit = (type: CardType) => {
        setEditingType(type);
        setIsModalOpen(true);
    };

    const handleSave = (data: { name: string; issuer: CardIssuer; color: string; image?: string }) =>
        editingType ? updateCardType(editingType.id, data) : addCardType(data);

    return (
        <div className="space-y-5 animate-in fade-in duration-200">
            <div className="flex items-center justify-between gap-4">
                <div>
                    <p className="text-[11px] font-mono uppercase tracking-widest text-muted-foreground">Wallet</p>
                    <h2 className="text-xl font-semibold tracking-tight mt-0.5">Card Types & Rewards</h2>
                </div>
                <button
                    onClick={handleCreate}
                    className="h-9 px-3 bg-foreground text-background rounded-md text-xs font-medium uppercase tracking-wider hover:bg-foreground/85 transition-colors inline-flex items-center gap-1.5"
                >
                    <Plus size={14} strokeWidth={2.5} /> Card Type
                </button>
            </div>

            <CardTypeModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                onSave={handleSave}
                initialData={editingType}
                title={editingType ? 'Edit Card Type' : 'New Card Type'}
            />

            <ConfirmDialog
                isOpen={!!deleteTypeId}
                onClose={() => setDeleteTypeId(null)}
                onConfirm={() => { if (deleteTypeId) deleteCardType(deleteTypeId); }}
                title="Delete Card Type"
                message="Delete this card type? Its rewards will be deleted. Cards using it keep their issuer and color."
            />

            <div className="space-y-2">
                {cardTypes.length === 0 && (
                    <div className="text-center py-12 bg-muted/20 rounded-md border border-dashed border-border">
                        <p className="text-sm text-muted-foreground">No card types defined.</p>
                        <button onClick={handleCreate} className="mt-3 text-xs font-medium text-foreground hover:underline uppercase tracking-wider">
                            Create your first card type
                        </button>
                    </div>
                )}
                {cardTypes.map(cardType => (
                    <CardTypeRow
                        key={cardType.id}
                        cardType={cardType}
                        categories={categories}
                        rewards={rewards.filter(r => r.cardTypeId === cardType.id)}
                        isExpanded={expandedCardType === cardType.id}
                        toggleExpand={() => setExpandedCardType(expandedCardType === cardType.id ? null : cardType.id)}
                        onEdit={() => handleEdit(cardType)}
                        onDelete={() => setDeleteTypeId(cardType.id)}
                        onAddReward={addReward}
                        onEditReward={updateReward}
                        onDeleteReward={deleteReward}
                    />
                ))}
            </div>
        </div>
    );
};

const CardTypeRow: React.FC<{
    cardType: CardType;
    categories: string[];
    rewards: Reward[];
    isExpanded: boolean;
    toggleExpand: () => void;
    onEdit: () => void;
    onDelete: () => void;
    onAddReward: (r: RewardDraft) => Promise<WriteResult>;
    onEditReward: (id: string, updates: Partial<Reward>) => Promise<WriteResult>;
    onDeleteReward: (id: string) => Promise<WriteResult>;
}> = ({ cardType, categories, rewards, isExpanded, toggleExpand, onEdit, onDelete, onAddReward, onEditReward, onDeleteReward }) => {
    const [category, setCategory] = useState<string>(CATEGORIES[0]);
    // A custom category goes away with its last offer or reward
    const selectedCategory = categories.includes(category) ? category : CATEGORIES[0];
    const [unit, setUnit] = useState<Reward['rewardUnit']>('%');
    const [isCustomCategory, setIsCustomCategory] = useState(false);
    const [customCategory, setCustomCategory] = useState('');
    const [value, setValue] = useState('');
    const [description, setDescription] = useState('');
    const [isSaving, submit] = useSubmit();
    // A reward stays listed until the server accepts its delete, so block a second click
    const [isDeleting, submitDelete] = useSubmit();

    const handleAddReward = (e: React.FormEvent) => {
        e.preventDefault();
        if (!value) return;

        const finalCategory = isCustomCategory ? customCategory.trim() : selectedCategory;
        if (!finalCategory) return;

        submit(async () => {
            const result = await onAddReward({
                cardTypeId: cardType.id,
                category: finalCategory,
                rewardValue: parseFloat(value),
                rewardUnit: unit,
                description
            });
            if (!result.ok) return;
            setValue('');
            setDescription('');
            if (isCustomCategory) setCustomCategory('');
        });
    };

    return (
        <div className="bg-card rounded-md border border-border overflow-hidden">
            <div
                className="flex items-center justify-between p-3 cursor-pointer hover:bg-accent/40 transition-colors"
                onClick={toggleExpand}
            >
                <div className="flex items-center gap-3 min-w-0">
                    {isExpanded ? <ChevronDown size={16} className="text-muted-foreground shrink-0" /> : <ChevronRight size={16} className="text-muted-foreground shrink-0" />}
                    <div className="w-1 h-9 rounded-sm shrink-0" style={{ backgroundColor: cardType.color }} />
                    <div className="min-w-0">
                        <h3 className="text-sm font-semibold truncate">{cardType.name}</h3>
                        <p className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">{cardType.issuer}</p>
                    </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-mono tabular-nums text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                        {rewards.length} {rewards.length === 1 ? 'reward' : 'rewards'}
                    </span>
                    <button
                        onClick={(e) => { e.stopPropagation(); onEdit(); }}
                        className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent rounded-md transition-colors"
                        title="Edit Card Type"
                    >
                        <Edit2 size={14} />
                    </button>
                    <button
                        onClick={(e) => { e.stopPropagation(); onDelete(); }}
                        className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md transition-colors"
                        title="Delete Card Type"
                    >
                        <Trash2 size={14} />
                    </button>
                </div>
            </div>

            {isExpanded && (
                <div className="p-4 bg-muted/30 border-t border-border">
                    <form onSubmit={handleAddReward} className="flex flex-wrap gap-2 items-end mb-3 pb-3 border-b border-border">
                        <div>
                            <label className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">Category</label>
                            <div className="flex gap-1.5">
                                {!isCustomCategory ? (
                                    <select
                                        value={selectedCategory}
                                        onChange={(e) => {
                                            if (e.target.value === NEW_CATEGORY) setIsCustomCategory(true);
                                            else setCategory(e.target.value);
                                        }}
                                        className="h-8 px-2 rounded-md border border-border text-xs bg-card focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                                    >
                                        {categories.map(c => <option key={c} value={c}>{c}</option>)}
                                        <option value={NEW_CATEGORY}>Custom…</option>
                                    </select>
                                ) : (
                                    <div className="flex items-center gap-1.5">
                                        <input
                                            type="text"
                                            value={customCategory}
                                            onChange={(e) => setCustomCategory(e.target.value)}
                                            placeholder="Enter category"
                                            className="h-8 px-2 rounded-md border border-border text-xs bg-card w-32 focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                                            autoFocus
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setIsCustomCategory(false)}
                                            className="text-[11px] text-muted-foreground hover:text-foreground"
                                        >
                                            Cancel
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="w-20">
                            <label className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">Value</label>
                            <input
                                type="number"
                                step="0.1"
                                value={value}
                                onChange={(e) => setValue(e.target.value)}
                                placeholder="5"
                                className="w-full h-8 px-2 rounded-md border border-border text-xs bg-card font-mono tabular-nums focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                            />
                        </div>
                        <div>
                            <label className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">Unit</label>
                            <select
                                aria-label="Unit"
                                value={unit}
                                onChange={(e) => setUnit(e.target.value as Reward['rewardUnit'])}
                                className="h-8 px-2 rounded-md border border-border text-xs bg-card focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                            >
                                {REWARD_UNITS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                            </select>
                        </div>
                        <div className="flex-1 min-w-[180px]">
                            <label className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">Note</label>
                            <input
                                type="text"
                                value={description}
                                onChange={(e) => setDescription(e.target.value)}
                                placeholder="e.g. Rotating category"
                                className="w-full h-8 px-2 rounded-md border border-border text-xs bg-card focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                            />
                        </div>
                        <button type="submit" disabled={isSaving} className="h-8 px-3 bg-foreground hover:bg-foreground/85 text-background rounded-md text-[11px] font-medium uppercase tracking-wider transition-colors disabled:opacity-30">
                            Add Reward
                        </button>
                    </form>

                    <div className="space-y-1">
                        {rewards.length === 0 && <p className="text-xs text-muted-foreground italic">No rewards configured.</p>}
                        {rewards.map(reward => (
                            <RewardRow
                                // The stored values are part of the key, so a changed row
                                // remounts and its draft starts from what is stored.
                                key={`${reward.id}:${reward.rewardValue}:${reward.rewardUnit}:${reward.description}`}
                                reward={reward}
                                onEdit={onEditReward}
                                onDelete={() => submitDelete(async () => { await onDeleteReward(reward.id); })}
                                isDeleting={isDeleting}
                            />
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};

type RewardRowProps = {
    reward: Reward;
    onEdit: (id: string, updates: Partial<Reward>) => Promise<WriteResult>;
    onDelete: () => void;
    isDeleting: boolean;
};

// One configured reward: a line when settled, an inline form while edited.
const RewardRow: React.FC<RewardRowProps> = ({ reward, onEdit, onDelete, isDeleting }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [isSaving, submit] = useSubmit();
    const [value, setValue] = useState(String(reward.rewardValue));
    const [unit, setUnit] = useState<Reward['rewardUnit']>(reward.rewardUnit);
    const [description, setDescription] = useState(reward.description);

    // A cancelled edit starts from what is stored, never from a discarded draft.
    const resetDraft = () => {
        setValue(String(reward.rewardValue));
        setUnit(reward.rewardUnit);
        setDescription(reward.description);
    };

    if (isEditing) {
        return (
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    submit(async () => {
                        // A cleared field is NaN, which JSON sends as null and
                        // the server refuses with a raw constraint error.
                        const rewardValue = parseFloat(value);
                        if (!Number.isFinite(rewardValue)) return;
                        const result = await onEdit(reward.id, {
                            rewardValue,
                            rewardUnit: unit,
                            description,
                        });
                        if (result.ok) setIsEditing(false);
                    });
                }}
                className="flex flex-wrap items-end gap-2 bg-card px-3 py-2 rounded-md border border-border"
            >
                <div className="w-20">
                    <label className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">Value</label>
                    <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={value}
                        onChange={(e) => setValue(e.target.value)}
                        className="w-full h-8 px-2 rounded-md border border-border text-xs bg-card font-mono tabular-nums focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                    />
                </div>
                <div>
                    <label className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">Unit</label>
                    <select
                        aria-label="Unit"
                        value={unit}
                        onChange={(e) => setUnit(e.target.value as Reward['rewardUnit'])}
                        className="h-8 px-2 rounded-md border border-border text-xs bg-card focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                    >
                        {REWARD_UNITS.map(({ value: unitValue, label }) => (
                            <option key={unitValue} value={unitValue}>{label}</option>
                        ))}
                    </select>
                </div>
                <div className="flex-1 min-w-[140px]">
                    <label className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground mb-1">Note</label>
                    <input
                        type="text"
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        className="w-full h-8 px-2 rounded-md border border-border text-xs bg-card focus:ring-2 focus:ring-ring/40 focus:border-foreground/40 outline-none"
                    />
                </div>
                <button type="submit" disabled={isSaving} className="h-8 px-3 bg-foreground hover:bg-foreground/85 text-background rounded-md text-[11px] font-medium uppercase tracking-wider transition-colors disabled:opacity-30">
                    Save
                </button>
                <button type="button" onClick={() => { setIsEditing(false); resetDraft(); }} className="h-8 px-2 text-[11px] text-muted-foreground hover:text-foreground">
                    Cancel
                </button>
            </form>
        );
    }

    return (
        <div className="flex items-center justify-between bg-card px-3 py-1.5 rounded-md border border-border">
            <div className="flex items-center gap-3 min-w-0">
                <span className="font-mono tabular-nums font-semibold text-gain bg-gain-soft px-1.5 py-0.5 rounded-sm text-xs min-w-[44px] text-center">
                    {formatReward(reward.rewardValue, reward.rewardUnit)}
                </span>
                <span className="text-xs font-medium truncate">
                    {reward.category}
                </span>
                {reward.description && (
                    <span className="text-[11px] text-muted-foreground truncate border-l border-border pl-3">
                        {reward.description}
                    </span>
                )}
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
                <button
                    onClick={() => setIsEditing(true)}
                    className="text-muted-foreground hover:text-foreground transition-colors p-1 rounded-md hover:bg-accent"
                    title="Edit reward"
                    aria-label="Edit reward"
                >
                    <Edit2 size={13} />
                </button>
                <button
                    onClick={onDelete}
                    disabled={isDeleting}
                    className="text-muted-foreground hover:text-destructive transition-colors p-1 rounded-md hover:bg-destructive/10 disabled:opacity-30"
                    title="Delete reward"
                    aria-label="Delete reward"
                >
                    <Trash2 size={13} />
                </button>
            </div>
        </div>
    );
};
