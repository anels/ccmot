import React, { useState } from 'react';
import { cn } from '../lib/utils';
import { monogram } from '../lib/monogram';

interface EntityThumbProps {
    name: string;
    image?: string;
    /** Size and shape classes, e.g. "w-8 h-8 rounded-md text-xs". */
    className?: string;
}

/** A row's picture: the stored image, or a stable monogram when it has none. */
export const EntityThumb: React.FC<EntityThumbProps> = ({ name, image, className }) => {
    const label = name.trim() || '?';
    // The server checks the data URL's shape, not that it decodes, so a broken
    // image falls back to the monogram instead of the browser's broken icon.
    const [failedImage, setFailedImage] = useState<string>();

    if (image && image !== failedImage) {
        return (
            <img
                src={image}
                alt={`${label} logo`}
                onError={() => setFailedImage(image)}
                className={cn('object-cover', className)}
            />
        );
    }

    const { initials, background } = monogram(label);
    return (
        <div
            className={cn('flex items-center justify-center font-semibold text-white select-none', className)}
            style={{ backgroundColor: background }}
            aria-hidden
        >
            {initials}
        </div>
    );
};
