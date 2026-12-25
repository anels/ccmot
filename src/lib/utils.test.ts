import { describe, expect, it } from 'vitest';
import type { CardType, CreditCard } from '../types';
import { formatReward, getReadableTextColor, isSafeOfferUrl, offerHref, parseOfferDate, resolveCards } from './utils';

describe('getReadableTextColor', () => {
    const DARK = '#0A0A0A';
    const LIGHT = '#FFFFFF';

    it.each([
        ['#000000', LIGHT], ['#0A4F89', LIGHT], ['#FF0000', LIGHT], ['#0000FF', LIGHT],
        ['#FFFFFF', DARK], ['#FFEB3B', DARK], ['#00FFFF', DARK],
        // A gray's luminance is its own channel value: 159, then the threshold of 160.
        ['#9F9F9F', LIGHT], ['#A0A0A0', DARK],
        ['#fff', DARK], ['#000', LIGHT],
    ])('puts readable text on %s', (background, text) => {
        expect(getReadableTextColor(background)).toBe(text);
    });

    it.each([undefined, '', '#12345', '#GGGGGG'])('falls back to white text for %s', (background) => {
        expect(getReadableTextColor(background)).toBe(LIGHT);
    });
});

describe('offerHref', () => {
    it('keeps a full link and gives a scheme-less one https', () => {
        expect(offerHref('https://a.example/x')).toBe('https://a.example/x');
        expect(offerHref('HTTP://a.example')).toBe('HTTP://a.example');
        expect(offerHref(' www.a.example ')).toBe('https://www.a.example');
    });
});

describe('formatReward', () => {
    it('writes each unit its own way', () => {
        expect([formatReward(5, '%'), formatReward(4, 'x'), formatReward(3, 'points')]).toEqual(['5%', '4x', '3 pts']);
    });

    it('shows an unknown unit as it is', () => {
        expect(formatReward(2, 'miles' as never)).toBe('2 miles');
    });
});

describe('isSafeOfferUrl', () => {
    it('allows http(s) and scheme-less links', () => {
        expect(['https://a.example', 'http://a.example', 'www.a.example/x'].map(isSafeOfferUrl)).toEqual([true, true, true]);
    });

    it('refuses a script URL and an empty link', () => {
        expect(['javascript:alert(1)', 'JavaScript:alert(1)', 'data:text/html,x', ''].map(isSafeOfferUrl)).toEqual([false, false, false, false]);
    });

    it('refuses a scheme split by a newline or tab, or behind a control character', () => {
        expect(['java\nscript:alert(1)', 'java\tscript:alert(1)', '\u0001javascript:alert(1)'].map(isSafeOfferUrl)).toEqual([false, false, false]);
    });
});

describe('parseOfferDate', () => {
    it('reads a date as local midnight', () => {
        const date = parseOfferDate('2030-01-31');

        expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([2030, 0, 31, 0]);
    });

    it('ignores the time part of an ISO string', () => {
        const date = parseOfferDate('2030-01-31T23:59:59.000Z');

        expect([date.getFullYear(), date.getMonth(), date.getDate()]).toEqual([2030, 0, 31]);
    });

    it('returns an invalid date for an empty string', () => {
        expect(Number.isNaN(parseOfferDate('').getTime())).toBe(true);
    });
});

describe('resolveCards', () => {
    const type: CardType = { id: 't1', name: 'Gold', issuer: 'Amex', color: '#B8860B' };
    const card: CreditCard = { id: 'c1', name: 'My Gold', issuer: 'Chase', last4: '1234', color: '#000000', cardHolder: 'A', cardTypeId: 't1' };

    it('takes issuer and color from the card type and keeps the rest', () => {
        expect(resolveCards([card], [type])).toEqual([{ ...card, issuer: 'Amex', color: '#B8860B' }]);
    });

    it('takes the picture from the card type', () => {
        const withImage = { ...type, image: 'data:image/png;base64,iVBORw0KGgo=' };

        expect(resolveCards([card], [withImage])[0].image).toBe(withImage.image);
    });

    it('keeps the values of a card that its type leaves empty', () => {
        const blank = { ...type, issuer: '' as never, color: '' };

        expect(resolveCards([card], [blank])).toEqual([card]);
    });

    it('keeps the values of a card without a type', () => {
        const untyped = { ...card, cardTypeId: undefined };

        expect(resolveCards([untyped], [type])).toEqual([untyped]);
    });

    it('keeps the values of a card whose type no longer exists', () => {
        expect(resolveCards([card], [])).toEqual([card]);
    });
});
