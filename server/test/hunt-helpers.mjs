// Shared helpers for the repro tests. Not a test file (name does not match *.test.*).
import { createRequire } from 'node:module';
import path from 'node:path';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const serverRequire = createRequire(path.resolve(here, '../../server/index.js'));
export const request = serverRequire('supertest');
export const { openDatabase } = serverRequire('./db');
export const { createApp } = serverRequire('./app');
export const Database = serverRequire('better-sqlite3');
export const CLI = path.resolve(here, '../../cli/ccmot.mjs');

export const pad = (n) => String(n).padStart(2, '0');
export const stamp = (offsetDays) => {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const cardType = { id: 't1', name: 'Gold', issuer: 'Amex', color: '#52525B', image: null };
export const card = { id: 'c1', name: 'Gold', issuer: 'Amex', last4: '1234', color: '#52525B', cardTypeId: 't1' };
export const offer = { id: 'o1', merchantName: 'Best Buy', description: 'Spend $100, get $20', terms: '', category: 'Shopping', expiryDate: '2099-01-31', url: 'https://example.com/o1', logo: null };
export const tracked = { id: 'x1', offerId: 'o1', cardId: 'c1', status: 'Added', dateAdded: '2029-12-01T00:00:00.000Z' };
export const reward = { id: 'r1', cardTypeId: 't1', category: 'Dining', rewardValue: 4, rewardUnit: '%', description: '' };
export const backup = () => ({ cardTypes: [cardType], cards: [card], offers: [offer], trackedOffers: [tracked], merchantLogos: [], rewards: [reward] });

// A real HTTP server on port 0 over a database, for the CLI tests. The database
// it opened itself is closed with the server; a caller-supplied one is not.
export async function startServer(supplied) {
    const db = supplied ?? openDatabase(':memory:');
    const httpServer = createServer(createApp(db, { logRequests: false }));
    await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${httpServer.address().port}/api`;
    return {
        base,
        db,
        async post(resource, body) {
            const res = await fetch(`${base}/${resource}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
            return { status: res.status, json: await res.json() };
        },
        close() {
            httpServer.closeAllConnections();
            httpServer.close();
            if (!supplied) db.close();
        },
    };
}

// Runs the CLI as a real process, the way an agent would.
export const run = (args, url, timeoutMs) =>
    spawnNode([CLI, ...args, ...(url === undefined ? [] : ['--api-url', url])], timeoutMs);

// Async: the server lives in this process, and a synchronous wait would block
// the event loop the child's request needs.
export async function spawnNode(args, timeoutMs = 15000) {
    const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    const code = await new Promise((resolve) => child.on('close', (status) => { clearTimeout(timer); resolve(status); }));
    return { code, stdout, stderr };
}
