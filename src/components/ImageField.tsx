import React, { useRef, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { readImageFile } from '../lib/image';
import { cn } from '../lib/utils';

interface ImageFieldProps {
    label: string;
    value?: string;
    onChange: (value: string | undefined) => void;
    hint?: string;
    /** Preview size and shape, e.g. "w-24 aspect-[1.586]". */
    previewClassName?: string;
}

/** Pick, preview or clear one image. The file is resized before it is stored. */
export const ImageField: React.FC<ImageFieldProps> = ({ label, value, onChange, hint, previewClassName }) => {
    const input = useRef<HTMLInputElement>(null);
    const [error, setError] = useState<string | null>(null);

    const pick = async (file: File | undefined) => {
        if (!file) return;
        setError(null);
        try {
            onChange(await readImageFile(file));
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not read that image');
        } finally {
            // Picking the same file again should still fire a change.
            if (input.current) input.current.value = '';
        }
    };

    return (
        <div>
            <label className="block text-xs font-medium uppercase tracking-wider text-muted-foreground mb-1.5">{label}</label>
            <div className="flex items-center gap-3">
                <div
                    className={cn(
                        'rounded-md border border-border bg-muted/40 overflow-hidden flex items-center justify-center text-muted-foreground shrink-0',
                        previewClassName ?? 'w-16 h-16',
                    )}
                >
                    {value
                        ? <img src={value} alt="" className="w-full h-full object-cover" />
                        : <ImageIcon className="w-5 h-5" />}
                </div>
                <div className="flex flex-col items-start gap-1 min-w-0">
                    <div className="flex items-center gap-2">
                        <input
                            ref={input}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => pick(e.target.files?.[0])}
                        />
                        <button
                            type="button"
                            onClick={() => input.current?.click()}
                            className="h-8 px-2.5 border border-border bg-card rounded-md hover:bg-accent transition-colors text-xs font-medium"
                        >
                            {value ? 'Change image' : 'Choose image'}
                        </button>
                        {value && (
                            <button
                                type="button"
                                onClick={() => onChange(undefined)}
                                className="h-8 px-2.5 rounded-md text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                            >
                                Remove
                            </button>
                        )}
                    </div>
                    {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
                    {error && <span className="text-[11px] text-destructive">{error}</span>}
                </div>
            </div>
        </div>
    );
};
