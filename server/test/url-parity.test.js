import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { isSafeOfferUrl } from '../../src/lib/utils';

const require = createRequire(import.meta.url);
const { isOfferUrl } = require('../app');

// One list for both sides: the server decides what may be stored, the app decides
// whether a stored link becomes an href. For a non-empty string they must agree,
// or a link is stored but never shown, or shown without being checked.
const LINKS = [
    'https://a.example',
    'http://a.example/x?y=1',
    'HTTPS://A.EXAMPLE',
    'www.a.example',
    '//a.example',
    '/relative/path',
    'mailto:x@y.example',
    'ftp://a.example',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'data:text/html,x',
    'vbscript:x',
    'java\nscript:alert(1)',
    'java\tscript:alert(1)',
    '\u0001javascript:alert(1)',
    ' https://a.example ',
];

describe('URL safety', () => {
    it.each(LINKS.map(link => [link]))('agrees on %j', (link) => {
        expect(isOfferUrl(link)).toBe(isSafeOfferUrl(link));
    });

    it('reads an empty link as an empty field, which is never an href', () => {
        // Not drift: an empty link is a valid empty field, and there is nothing to open.
        expect(isOfferUrl('')).toBe(true);
        expect(isSafeOfferUrl('')).toBe(false);
    });
});
