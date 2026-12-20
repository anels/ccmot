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
    return merchantLogos.find(logo => logo.merchantKey === key)?.image || offerLogo || builtIn[key] || undefined;
}
