import type { MerchantLogo } from '../types';

/** The stable key a merchant's offers share: trimmed, lowercased, one space between words. */
export const merchantKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * What a merchant's offers show: the shared logo, then this offer's own, then a
 * built-in one, then nothing (the caller falls back to a monogram).
 */
export function resolveMerchantLogo(
    name: string,
    merchantLogos: MerchantLogo[],
    offerLogo?: string,
    builtIn: Record<string, string> = {},
): string | undefined {
    const key = merchantKey(name);
    // An own key only: 'constructor' must not resolve to Object's member.
    const mark = Object.hasOwn(builtIn, key) ? builtIn[key] : undefined;
    return merchantLogos.find(logo => logo.merchantKey === key)?.image || offerLogo || mark || undefined;
}
