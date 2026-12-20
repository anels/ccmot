import type { CardIssuer } from '../types';
import amex from '../assets/issuers/americanexpress.svg';
import chase from '../assets/issuers/chase.svg';
import bankOfAmerica from '../assets/issuers/bankofamerica.svg';

/**
 * Issuer marks bundled with the app (Simple Icons, CC0). An issuer that is
 * missing falls back to its name as text.
 */
export const ISSUER_MARKS: Partial<Record<CardIssuer, string>> = {
    Amex: amex,
    Chase: chase,
    'Bank of America': bankOfAmerica,
};
