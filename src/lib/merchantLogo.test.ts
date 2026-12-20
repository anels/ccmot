import { describe, expect, it } from 'vitest';
import { merchantKey, resolveMerchantLogo } from './merchantLogo';
import type { MerchantLogo } from '../types';

const shared = (merchantKey: string, image: string): MerchantLogo => ({ id: merchantKey, merchantKey, image });

describe('merchantKey', () => {
    it('ignores case, edges and repeated spaces', () => {
        expect(merchantKey('  Potbelly ')).toBe('potbelly');
        expect(merchantKey('Best   Buy')).toBe('best buy');
        expect(merchantKey('BEST BUY')).toBe(merchantKey('best buy'));
    });
});

describe('resolveMerchantLogo', () => {
    const logos = [shared('potbelly', 'shared')];

    it('prefers the merchant logo, then the offer logo, then the built-in', () => {
        expect(resolveMerchantLogo(' Potbelly', logos, 'own', { potbelly: 'built-in' })).toBe('shared');
        expect(resolveMerchantLogo('Chipotle', logos, 'own', { chipotle: 'built-in' })).toBe('own');
        expect(resolveMerchantLogo('Chipotle', logos, '', { chipotle: 'built-in' })).toBe('built-in');
        expect(resolveMerchantLogo('Chipotle', logos)).toBeUndefined();
    });
});
