import adidas from '../assets/brands/adidas.svg';
import applePay from '../assets/brands/applepay.svg';
import burgerKing from '../assets/brands/burgerking.svg';
import ebay from '../assets/brands/ebay.svg';
import groupon from '../assets/brands/groupon.svg';
import mcdonalds from '../assets/brands/mcdonalds.svg';
import starbucks from '../assets/brands/starbucks.svg';
import uberEats from '../assets/brands/ubereats.svg';
import uniqlo from '../assets/brands/uniqlo.svg';

/**
 * Built-in merchant pictures, keyed by `merchantKey()`. Add one line per
 * brand, with its SVG under src/assets/brands.
 */
export const BRAND_LOGOS: Record<string, string> = {
    adidas,
    'adidas.com': adidas,
    'apple pay': applePay,
    'burger king': burgerKing,
    ebay,
    groupon,
    "mcdonald's": mcdonalds,
    starbucks,
    'uber eats': uberEats,
    uniqlo,
};
