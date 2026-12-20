import { useStore } from '../lib/store';
import { BRAND_LOGOS } from '../lib/brandLogos';
import { resolveMerchantLogo } from '../lib/merchantLogo';
import type { Offer } from '../types';

/** The picture one offer shows: shared merchant logo, its own, or a built-in. */
export function useMerchantLogo(offer: Pick<Offer, 'merchantName' | 'logo'>): string | undefined {
    const merchantLogos = useStore(state => state.merchantLogos);
    return resolveMerchantLogo(offer.merchantName, merchantLogos, offer.logo, BRAND_LOGOS);
}
