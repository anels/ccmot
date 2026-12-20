import type { Offer, Reward } from '../types';
import { CATEGORIES } from './constants';

/** The built-in categories, then the person's own in use by an offer or a reward. */
export function listCategories(offers: Pick<Offer, 'category'>[], rewards: Pick<Reward, 'category'>[]): string[] {
    const builtIn = new Set<string>(CATEGORIES);
    const custom = new Set(
        [...offers, ...rewards]
            .map(item => item.category)
            .filter(category => category && !builtIn.has(category)),
    );
    return [...CATEGORIES, ...[...custom].sort()];
}

/** Case, punctuation and spacing stop mattering once it is just a word. */
const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '').trim();

/**
 * A person's own category that is really a built-in in different clothes
 * ("groceries" next to "Grocery Stores"): the two would split offers that
 * belong together. The name it should have used, or null when it stands alone.
 */
export function similarBuiltin(category: string): string | null {
    const custom = normalize(category);
    if (!custom || CATEGORIES.map(normalize).includes(custom)) return null;
    return CATEGORIES.find(builtIn => {
        const standard = normalize(builtIn);
        return custom.slice(0, 6) === standard.slice(0, 6);
    }) ?? null;
}
