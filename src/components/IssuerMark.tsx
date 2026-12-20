import React from 'react';
import type { CardIssuer } from '../types';
import { ISSUER_MARKS } from '../lib/issuerMarks';
import { cn } from '../lib/utils';

interface IssuerMarkProps {
    issuer: CardIssuer;
    /** Size classes for the square mark, e.g. "h-4 w-4". */
    className?: string;
}

/**
 * An issuer's mark, painted in the surrounding text color. An issuer with no
 * bundled mark keeps its name as text.
 */
export const IssuerMark: React.FC<IssuerMarkProps> = ({ issuer, className }) => {
    const mark = ISSUER_MARKS[issuer];
    if (!mark) {
        return <span className={cn('font-semibold tracking-wider uppercase', className)}>{issuer}</span>;
    }

    return (
        <span
            role="img"
            aria-label={issuer}
            className={cn('inline-block bg-current', className)}
            style={{
                maskImage: `url(${mark})`,
                maskSize: 'contain',
                maskRepeat: 'no-repeat',
                maskPosition: 'center',
                WebkitMaskImage: `url(${mark})`,
                WebkitMaskSize: 'contain',
                WebkitMaskRepeat: 'no-repeat',
                WebkitMaskPosition: 'center',
            }}
        />
    );
};
