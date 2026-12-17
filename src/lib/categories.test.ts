import { describe, expect, it } from 'vitest';
import type { Offer, Reward } from '../types';
import { listCategories, similarBuiltin } from './categories';

const offers: Pick<Offer, 'category'>[] = [{ category: 'Groceries' }];
const rewards: Pick<Reward, 'category'>[] = [];

describe('listCategories', () => {
    it('lists the built-ins first, then the custom ones in use', () => {
        const result = listCategories(offers, rewards);
        expect(result[0]).toBe('Travel');
        expect(result.at(-1)).toBe('Groceries');
    });

    it('skips a custom category no offer or reward uses', () => {
        expect(listCategories([], [])).not.toContain('Groceries');
    });
});

describe('similarBuiltin', () => {
    it('flags a custom category that shadows a built-in', () => {
        expect(similarBuiltin('Groceries')).toBe('Grocery Stores');
        expect(similarBuiltin('grocery stores ')).toBeNull();
        expect(similarBuiltin('Pet supplies')).toBeNull();
    });
});
