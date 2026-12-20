const MAX_EDGE = 512;
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not read that image'));
        image.src = src;
    });
}

/**
 * Read a picked file as a small WebP data URL, longest edge 512 px. The server
 * accepts only png, jpeg or webp data URLs, so anything else is refused here.
 */
export async function readImageFile(file: File): Promise<string> {
    if (!ACCEPTED.includes(file.type)) throw new Error('Pick a png, jpeg or webp image');

    const source = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error('Could not read that file'));
        reader.readAsDataURL(file);
    });

    const image = await loadImage(source);
    const scale = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));

    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not process that image');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', 0.85);
}
