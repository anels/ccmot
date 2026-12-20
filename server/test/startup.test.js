import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const entry = fileURLToPath(new URL('../index.js', import.meta.url));

describe('server startup', () => {
    it('exits with an error when it cannot listen', () => {
        // 192.0.2.1 is reserved for documentation, so no machine can bind it.
        const result = spawnSync(process.execPath, [entry], {
            env: { ...process.env, CCMOT_DB_PATH: ':memory:', CCMOT_HOST: '192.0.2.1' },
            encoding: 'utf8',
            timeout: 10_000,
        });

        expect(result.status).toBe(1);
        expect(result.stderr).toContain('EADDRNOTAVAIL');
        expect(result.stdout).not.toContain('API server is running');
    }, 15_000);
});
