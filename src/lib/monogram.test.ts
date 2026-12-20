import { describe, expect, it } from 'vitest';
import { monogram } from './monogram';

describe('monogram', () => {
    it('takes one initial from a single word and two from two words', () => {
        expect(monogram('Amazon').initials).toBe('A');
        expect(monogram('Best Buy').initials).toBe('BB');
    });

    it('is stable for the same name and differs between names', () => {
        expect(monogram('Costco')).toEqual(monogram('Costco'));
        expect(monogram('Costco').background).not.toBe(monogram('Target').background);
    });

    it('falls back to a question mark for an empty name', () => {
        expect(monogram('   ').initials).toBe('?');
    });
});
