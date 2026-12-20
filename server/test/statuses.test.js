import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (relative) => fs.readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');
// The quoted values of the first match: an array for STATUSES, a union for OfferStatus.
const statuses = (text, pattern) => (pattern.exec(text)[1].match(/'[^']+'/g) || []).map(value => value.slice(1, -1));

describe('the status list', () => {
    it('is the same in the server, the frontend types and the CLI', () => {
        const server = statuses(read('../../server/app.js'), /const STATUSES = \[([^\]]+)\]/);
        const types = statuses(read('../../src/types.ts'), /export type OfferStatus = ([^;]+);/);
        const cli = statuses(read('../../cli/ccmot.mjs'), /const STATUSES = \[([^\]]+)\]/);

        expect(server).toHaveLength(4);
        expect(types).toEqual(server);
        expect(cli).toEqual(server);
    });
});
