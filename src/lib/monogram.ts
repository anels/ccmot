/** A stable monogram for a name: initials plus a color derived from it. */
export function monogram(name: string): { initials: string; background: string } {
    const words = name.trim().split(/\s+/).filter(Boolean);
    // A whole code point: [0] would split an astral character into a surrogate.
    const first = (word = '') => [...word][0] ?? '';
    const initials = (words.length > 1 ? first(words[0]) + first(words[1]) : first(words[0]) || '?').toUpperCase();

    let hash = 0;
    for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % 360;

    return { initials, background: `hsl(${hash} 52% 42%)` };
}
