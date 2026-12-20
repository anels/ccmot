export type CardIssuer = 'Amex' | 'Chase' | 'Citi' | 'Bank of America' | 'US Bank' | 'Other';

export interface CreditCard {
    id: string;
    name: string;
    issuer: CardIssuer;
    last4: string;
    color: string; // Hex code for card background
    cardHolder?: string;
    notes?: string;
    cardTypeId?: string;
    /** The card type's picture, filled in for display by resolveCards. */
    image?: string;
}

export interface Offer {
    id: string;
    merchantName: string;
    description: string; // e.g., "Spend $50, get $10 back"
    terms: string; // Detailed terms
    expiryDate: string; // ISO Date string
    category: Category;
    url?: string;
    /** The merchant's logo, as an image data URL. */
    logo?: string;
}

export type OfferCategory = 'Travel' | 'Dining' | 'Shopping' | 'Entertainment' | 'Service' | 'Grocery Stores' | 'Gas/EV charging' | 'TV, Internet & Streaming Services' | 'Home Utilities' | 'Other';


/** A built-in category or one of the person's own. */
export type Category = OfferCategory | (string & {});

export type OfferStatus = 'Added' | 'Used' | 'Awarded' | 'Expired';

export interface TrackedOffer {
    id: string;
    offerId: string;
    cardId: string;
    status: OfferStatus;
    dateAdded: string; // ISO Date string
}

export type AppData = {
    cards: CreditCard[];
    offers: Offer[];
    trackedOffers: TrackedOffer[];
    cardTypes: CardType[];
    merchantLogos: MerchantLogo[];
    rewards: Reward[];
};

/** One picture for every offer of a merchant, keyed by its normalized name. */
export interface MerchantLogo {
    id: string;
    merchantKey: string;
    image: string;
}

export interface CardType {
    id: string;
    name: string;
    issuer: CardIssuer;
    color: string;
    /** Card art, as an image data URL. */
    image?: string;
}

export interface Reward {
    id: string;
    cardTypeId: string;
    category: Category;
    rewardValue: number;
    rewardUnit: '%' | 'x' | 'points';
    description: string;
}
