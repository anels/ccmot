import { describe, expect, it } from 'vitest';
import { monogram } from './monogram';

describe('monogram', () => {
    it('takes one initial from a single word and two from two words', () => {
        expect(monogram('Amazon').initials).toBe('A');
        expect(monogram('Best Buy').initials).toBe('BB');
    });

    it('takes its color from the name', () => {
        // 'A' is 65 and 'B' is 66: (65 * 31 + 66) % 360 = 281.
        expect(monogram('AB').background).toBe('hsl(281 52% 42%)');
        expect(monogram('Costco').background).not.toBe(monogram('Target').background);
    });

    it('falls back to a question mark for an empty name', () => {
        expect(monogram('   ').initials).toBe('?');
    });
});
