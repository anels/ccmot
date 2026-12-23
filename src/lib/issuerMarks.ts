import type { CardIssuer } from '../types';
import amex from '../assets/issuers/americanexpress.svg';
import chase from '../assets/issuers/chase.svg';
import bankOfAmerica from '../assets/issuers/bankofamerica.svg';

/**
 * Issuer marks bundled with the app (Simple Icons, CC0). An issuer that is
 * missing falls back to its name as text.
 */
// No prototype: an issuer named 'constructor' must fall back to text, not to
// Object's member.
export const ISSUER_MARKS: Partial<Record<CardIssuer, string>> = Object.assign(Object.create(null), {
    Amex: amex,
    Chase: chase,
    'Bank of America': bankOfAmerica,
});
