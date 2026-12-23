#!/usr/bin/env node
// CCMOT CLI. A thin client over the local API: nothing here touches SQLite.
// Output is JSON; errors go to stderr as JSON. Exit codes: 0 ok, 1 the API
// rejected the request, 2 not found or ambiguous, 3 bad usage, 4 server
// unreachable.

import { randomUUID } from 'node:crypto';
import { realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const RESOURCES = ['card-types', 'cards', 'offers', 'tracked-offers', 'merchant-logos', 'rewards'];

// Only own keys count: 'constructor' or '__proto__' must not resolve as resources.
const resourceAlias = (name) => (Object.hasOwn(ALIASES, name) ? ALIASES[name] : undefined);

const ALIASES = {
    cards: 'cards',
    offers: 'offers',
    rewards: 'rewards',
    'card-types': 'card-types',
    cardtypes: 'card-types',
    'merchant-logos': 'merchant-logos',
    merchantlogos: 'merchant-logos',
    merchants: 'merchant-logos',
    tracked: 'tracked-offers',
    'tracked-offers': 'tracked-offers',
    trackedoffers: 'tracked-offers',
};

// Mirrors the RESOURCES table in server/app.js, so --help can name the fields.
const FIELDS = {
    'card-types': ['name', 'issuer', 'color', 'image'],
    cards: ['name', 'issuer', 'last4', 'color', 'cardHolder', 'notes', 'cardTypeId'],
    offers: ['merchantName', 'description', 'terms', 'category', 'expiryDate', 'url', 'logo'],
    'tracked-offers': ['offerId', 'cardId', 'status', 'dateAdded'],
    'merchant-logos': ['merchantKey', 'image'],
    rewards: ['cardTypeId', 'category', 'rewardValue', 'rewardUnit', 'description'],
};

const STATUSES = ['Added', 'Used', 'Awarded', 'Expired'];

// Flags that take a value. Anything else after -- is treated as boolean, and
// an unrecognised name is a usage error: a typo like --dryrun must never be
// silently ignored on a write command.
const VALUE_FLAGS = new Set([
    'api-url', 'out', 'query', 'status', 'expiring-within', 'within', 'card', 'offer', 'id',
    ...Object.values(FIELDS).flat(),
]);
const BOOLEAN_FLAGS = new Set(['help', 'dry-run', 'yes']);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

class NotFoundError extends Error { }
class UnreachableError extends Error { }
class ExitError extends Error {
    constructor(message, code) {
        super(message);
        this.exitCode = code;
    }
}

// A single exit path: fail() throws, the top-level catch prints the error
// once and exits after the write has flushed (buffered stderr can otherwise
// be dropped on Windows pipes). The guard keeps a double print impossible.
let exiting = false;
function failNow(message, code) {
    if (exiting) return;
    exiting = true;
    process.stderr.write(`${JSON.stringify({ error: message, code })}\n`, () => process.exit(code));
}

function fail(message, code) {
    throw new ExitError(message, code);
}

function parseArgs(argv) {
    const positional = [];
    // No prototype: a flag named __proto__ must become an ordinary key so the
    // unknown-flag check can see it.
    const flags = Object.create(null);
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg.startsWith('--')) {
            const name = arg.slice(2);
            const next = argv[i + 1];
            if (VALUE_FLAGS.has(name)) {
                // A value may start with -- ("--description", "--5% off"); only
                // a further known flag means the value is missing.
                const looksLikeFlag = next !== undefined && next.startsWith('--')
                    && (VALUE_FLAGS.has(next.slice(2)) || BOOLEAN_FLAGS.has(next.slice(2)));
                if (next === undefined || looksLikeFlag) {
                    fail(`--${name} needs a value`, 3);
                }
                flags[name] = next;
                i += 1;
            } else {
                flags[name] = true;
            }
        } else {
            positional.push(arg);
        }
    }
    return { positional, flags };
}

async function api(base, method, path, body) {
    let res;
    let text;
    try {
        res = await fetch(`${base}${path}`, {
            method,
            headers: body === undefined ? {} : { 'content-type': 'application/json' },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(15000),
        });
        // The body is read inside the same mapping: its timeout is the same
        // transport failure, not an API rejection.
        text = await res.text();
    } catch (err) {
        const detail = err && err.name === 'TimeoutError'
            ? 'it did not respond within 15s'
            : 'it refused the connection';
        throw new UnreachableError(`Cannot reach the CCMOT API at ${base}: ${detail}. Start the server first: npm run server`);
    }
    let parsed = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* a non-JSON error page */ }
    if (!res.ok) {
        const error = new Error((parsed && parsed.error) || `the API returned HTTP ${res.status}`);
        error.status = res.status;
        throw error;
    }
    if (parsed === null) {
        throw new UnreachableError(`Cannot reach the CCMOT API at ${base}: it answered with a body that is not JSON. Start the server first: npm run server`);
    }
    return parsed;
}

function collectFields(resource, flags) {
    const body = {};
    for (const field of FIELDS[resource]) {
        const value = flags[field];
        if (value === undefined) continue;
        body[field] = field === 'rewardValue' ? Number(value) : value;
    }
    return body;
}

// Number('') is 0, so an empty flag value would silently mean "today".
function numberOfDays(value, flag) {
    if (String(value).trim() === '') fail(`${flag} needs a number of days`, 3);
    const days = Number(value);
    if (!Number.isFinite(days) || days < 0) fail(`${flag} needs a number of days`, 3);
    return days;
}

function statusFilter(flags) {
    const status = flags.status;
    if (status === undefined) return undefined;
    if (!STATUSES.includes(status)) {
        fail(`--status must be one of ${STATUSES.join(', ')}`, 3);
    }
    return status;
}

// Mirrors parseOfferDate in src/lib/utils.ts: local midnight, never UTC.
function daysLeft(expiryDate, today = new Date()) {
    if (!expiryDate) return null;
    const [year, month, day] = expiryDate.split('T')[0].split('-').map(Number);
    const expiry = new Date(year, month - 1, day);
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    return Math.round((expiry - start) / 86400000);
}

// Mirrors the app: an empty unit reads as percent.
function formatReward(value, unit) {
    const normalized = unit || '%';
    if (normalized === '%' || normalized === 'x') return `${value}${normalized}`;
    return `${value} ${normalized === 'points' ? 'pts' : normalized}`;
}

async function resolveOne(base, resource, target) {
    const rows = (await api(base, 'GET', `/${resource}`)).data;
    // An id is an id whatever its shape: the server accepts non-UUID ids on
    // import and the CLI's own --id can create them. UUIDs match in any case.
    const byId = rows.find((row) => row.id === target)
        ?? (UUID_RE.test(target)
            ? rows.find((row) => row.id.toLowerCase() === target.toLowerCase())
            : undefined);
    if (byId) return byId;
    if (UUID_RE.test(target)) {
        throw new NotFoundError(`${resource} ${target} not found`);
    }

    let candidates = [];
    const needle = target.toLowerCase();
    if (resource === 'cards') {
        candidates = rows.filter((row) =>
            row.name.toLowerCase() === needle
            || (row.last4 && row.last4 === target)
            || (row.cardHolder && row.cardHolder.toLowerCase().includes(needle)));
    } else if (resource === 'offers') {
        candidates = rows.filter((row) =>
            row.merchantName.toLowerCase().includes(needle)
            || (row.description && row.description.toLowerCase().includes(needle)));
    } else if (resource === 'card-types') {
        candidates = rows.filter((row) => row.name.toLowerCase() === needle);
    } else if (resource === 'tracked-offers') {
        const offers = (await api(base, 'GET', '/offers')).data;
        const merchant = new Map(offers.map((row) => [row.id, row.merchantName]));
        candidates = rows.filter((row) => (merchant.get(row.offerId) || '').toLowerCase().includes(needle));
    } else if (resource === 'merchant-logos') {
        const key = target.trim().toLowerCase().replace(/\s+/g, ' ');
        candidates = rows.filter((row) => row.merchantKey === key);
    } else {
        // rewards have no human-readable unique name; address them by id.
        throw new NotFoundError('rewards are addressed by id; run "ccmot list rewards" to find one');
    }

    if (candidates.length === 0) {
        throw new NotFoundError(`no ${resource} matches "${target}"`);
    }
    if (candidates.length > 1) {
        const listed = candidates.map((row) => ({ id: row.id, label: row.merchantName || row.name || row.last4 || row.id }));
        throw new NotFoundError(`"${target}" matches ${candidates.length} ${resource}; pick one: ${JSON.stringify(listed)}`);
    }
    return candidates[0];
}

async function cmdList(base, resource, flags) {
    let rows = (await api(base, 'GET', `/${resource}`)).data;
    const query = flags.query;
    if (query !== undefined) {
        const needle = String(query).toLowerCase();
        rows = rows.filter((row) => Object.values(row).some((value) =>
            typeof value === 'string' && value.toLowerCase().includes(needle)));
    }
    const status = statusFilter(flags);
    if (status !== undefined) {
        if (resource !== 'tracked-offers') fail('--status only applies to tracked offers', 3);
        rows = rows.filter((row) => row.status === status);
    }
    if (flags['expiring-within'] !== undefined) {
        if (resource !== 'offers') fail('--expiring-within only applies to offers', 3);
        const within = numberOfDays(flags['expiring-within'], '--expiring-within');
        rows = rows.filter((row) => {
            const days = daysLeft(row.expiryDate);
            return days !== null && days >= 0 && days <= within;
        });
    }
    return rows;
}

async function cmdSummary(base, flags) {
    const within = flags.within !== undefined ? numberOfDays(flags.within, '--within') : 7;

    const data = await api(base, 'GET', '/initial-data');
    const cards = new Map(data.cards.map((row) => [row.id, row]));
    const offers = new Map(data.offers.map((row) => [row.id, row]));

    const trackedByStatus = Object.fromEntries(STATUSES.map(status => [status, 0]));
    const expiringSoon = [];
    for (const row of data.trackedOffers) {
        const offer = offers.get(row.offerId);
        // Counts match what the app shows: a stored Added row whose offer is
        // past its expiry date displays as Expired.
        let status = row.status;
        if (status === 'Added' && offer) {
            const days = daysLeft(offer.expiryDate);
            if (days !== null && days < 0) status = 'Expired';
        }
        trackedByStatus[status] = (trackedByStatus[status] ?? 0) + 1;
        // Only an offer still open can be expiring soon: a stored Expired row
        // stays Expired whatever its date, as getTrackedOfferState has it.
        if (status !== 'Added') continue;
        const days = offer ? daysLeft(offer.expiryDate) : null;
        if (offer && days !== null && days >= 0 && days <= within) {
            const card = cards.get(row.cardId);
            expiringSoon.push({
                trackedId: row.id, offerId: offer.id, merchantName: offer.merchantName,
                description: offer.description, expiryDate: offer.expiryDate, daysLeft: days,
                card: card ? (card.last4 || card.name) : null, status: row.status,
            });
        }
    }
    expiringSoon.sort((a, b) => a.daysLeft - b.daysLeft);

    const types = new Map(data.cardTypes.map((row) => [row.id, row]));
    const best = new Map();
    for (const row of data.rewards) {
        const key = `${row.category}|${row.rewardUnit || '%'}`;
        const current = best.get(key);
        if (!current || row.rewardValue > current.rewardValue) best.set(key, row);
    }
    const bestRewards = [...best.values()]
        .map((row) => ({
            category: row.category,
            reward: formatReward(row.rewardValue, row.rewardUnit),
            cardType: (types.get(row.cardTypeId) || {}).name || null,
            cardTypeId: row.cardTypeId,
        }))
        .sort((a, b) => a.category.localeCompare(b.category));

    return { expiringSoon, trackedByStatus, bestRewards };
}

async function cmdExport(base, flags) {
    const data = await api(base, 'GET', '/initial-data');
    if (flags.out !== undefined) {
        writeFileSync(flags.out, `${JSON.stringify(data, null, 2)}\n`);
        return { savedTo: flags.out };
    }
    return data;
}

async function cmdAdd(base, resource, flags) {
    const body = collectFields(resource, flags);
    if (Object.keys(body).length === 0) fail(`nothing to add; pass one of: ${FIELDS[resource].join(', ')}`, 3);
    if (resource === 'rewards' && body.rewardValue !== undefined && !Number.isFinite(body.rewardValue)) {
        fail('rewardValue must be a number', 3);
    }
    body.id = flags.id !== undefined && flags.id !== true ? flags.id : randomUUID();
    if (flags['dry-run']) return { dryRun: true, method: 'POST', url: `${base}/${resource}`, body };
    const data = await api(base, 'POST', `/${resource}`, body);
    return data.data;
}

async function cmdUpdate(base, resource, target, flags) {
    const body = collectFields(resource, flags);
    if (Object.keys(body).length === 0) fail(`nothing to update; pass one of: ${FIELDS[resource].join(', ')}`, 3);
    if (resource === 'rewards' && body.rewardValue !== undefined && !Number.isFinite(body.rewardValue)) {
        fail('rewardValue must be a number', 3);
    }
    const row = await resolveOne(base, resource, target);
    if (flags['dry-run']) return { dryRun: true, method: 'PUT', url: `${base}/${resource}/${encodeURIComponent(row.id)}`, body };
    await api(base, 'PUT', `/${resource}/${encodeURIComponent(row.id)}`, body);
    return { id: row.id, updated: Object.keys(body) };
}

async function cmdTrack(base, flags) {
    if (flags.card === undefined || flags.card === true) fail('track needs --card <id, name or last4>', 3);
    const offer = await resolveOne(base, 'offers', flags.offer);
    const card = await resolveOne(base, 'cards', flags.card);
    const body = {
        id: flags.id !== undefined && flags.id !== true ? flags.id : randomUUID(),
        offerId: offer.id, cardId: card.id, status: 'Added', dateAdded: new Date().toISOString(),
    };
    if (flags['dry-run']) return { dryRun: true, method: 'POST', url: `${base}/tracked-offers`, body };
    const data = await api(base, 'POST', '/tracked-offers', body);
    return data.data;
}

async function cmdSetStatus(base, target, status, flags) {
    if (!STATUSES.includes(status)) fail(`status must be one of ${STATUSES.join(', ')}`, 3);
    const row = await resolveOne(base, 'tracked-offers', target);
    if (flags['dry-run']) return { dryRun: true, method: 'PUT', url: `${base}/tracked-offers/${encodeURIComponent(row.id)}`, body: { status } };
    await api(base, 'PUT', `/tracked-offers/${encodeURIComponent(row.id)}`, { status });
    return { id: row.id, status };
}

async function cmdRemove(base, resource, target, flags) {
    if (!flags.yes) fail('remove needs --yes; nothing was deleted', 3);
    const row = await resolveOne(base, resource, target);
    if (flags['dry-run']) return { dryRun: true, method: 'DELETE', url: `${base}/${resource}/${encodeURIComponent(row.id)}` };
    await api(base, 'DELETE', `/${resource}/${encodeURIComponent(row.id)}`);
    return { id: row.id, deleted: true };
}

function print(result) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

const HELP = `ccmot - read and update CCMOT data over the local API.

Usage:
  ccmot <command> [arguments] [flags]

Commands:
  list <resource> [--query text] [--status s] [--expiring-within days]
      List cards, card-types, offers, tracked-offers, merchant-logos or rewards as JSON.
  summary [--within days]
      Expiring-soon tracked offers (default 7 days), status counts, best rewards.
  export [--out file]
      Full data as JSON, the same shape the import takes.
  add <resource> --field value...
      Create a row. Fields: see "ccmot fields".
  update <resource> <id, name or last4> --field value...
      Update only the fields passed. Offers match by merchant name, cards by
      name or last4.
  track <offer> --card <card>
      Track an offer on a card. Both accept ids or human-readable names.
  set-status <tracked> <Added|Used|Awarded|Expired>
      Change a tracked offer's status.
  remove <resource> <id, name or last4> --yes
      Delete a row. The explicit --yes is required.
  fields
      Show the fields each resource takes.

Global flags:
  --api-url url     Base URL of the API (default from CCMOT_API_URL,
                    then http://localhost:3001/api)
  --dry-run         Print the request a write would make; send nothing.
  --help            This text.

Exit codes: 0 ok, 1 the API rejected the request, 2 not found or ambiguous,
3 bad usage, 4 the server is unreachable.`;

const FIELD_HELP = `Fields per resource (camelCase, as the API stores them):
  cards          name, issuer, last4, color, cardHolder, notes, cardTypeId
  card-types     name, issuer, color, image
  offers         merchantName, description, terms, category, expiryDate, url, logo
  tracked-offers offerId, cardId, status, dateAdded
  merchant-logos merchantKey, image
  rewards        cardTypeId, category, rewardValue, rewardUnit, description
Tracked offer status is one of: ${STATUSES.join(', ')}.`;

async function main(argv) {
    const { positional, flags } = parseArgs(argv);
    if (positional.length === 0 || positional[0] === 'help' || flags.help !== undefined) {
        process.stdout.write(`${HELP}\n`);
        return;
    }
    const [command, ...rest] = positional;

    for (const name of Object.keys(flags)) {
        if (!VALUE_FLAGS.has(name) && !BOOLEAN_FLAGS.has(name)) {
            fail(`unknown flag --${name}; run ccmot --help or ccmot fields`, 3);
        }
    }

    if (command === 'fields') {
        process.stdout.write(`${FIELD_HELP}\n`);
        return;
    }

    const base = (flags['api-url'] !== undefined && flags['api-url'] !== true
        ? flags['api-url']
        : process.env.CCMOT_API_URL || 'http://localhost:3001/api').replace(/\/$/, '');

    if (command === 'list') {
        const resource = resourceAlias(rest[0]);
        if (!resource) fail(`unknown resource "${rest[0]}"; one of: ${RESOURCES.join(', ')}`, 3);
        print(await cmdList(base, resource, flags));
        return;
    }
    if (command === 'summary') {
        print(await cmdSummary(base, flags));
        return;
    }
    if (command === 'export') {
        print(await cmdExport(base, flags));
        return;
    }
    if (command === 'add') {
        const resource = resourceAlias(rest[0]);
        if (!resource) fail(`unknown resource "${rest[0]}"; one of: ${RESOURCES.join(', ')}`, 3);
        print(await cmdAdd(base, resource, flags));
        return;
    }
    if (command === 'update') {
        const resource = resourceAlias(rest[0]);
        if (!resource || !rest[1]) fail('usage: ccmot update <resource> <id, name or last4> --field value...', 3);
        print(await cmdUpdate(base, resource, rest[1], flags));
        return;
    }
    if (command === 'track') {
        if (rest[0] === undefined) fail('usage: ccmot track <offer> --card <card>', 3);
        flags.offer = rest[0];
        print(await cmdTrack(base, flags));
        return;
    }
    if (command === 'set-status') {
        if (rest.length < 2) fail('usage: ccmot set-status <tracked> <Added|Used|Awarded|Expired>', 3);
        print(await cmdSetStatus(base, rest[0], rest[1], flags));
        return;
    }
    if (command === 'remove') {
        const resource = resourceAlias(rest[0]);
        if (!resource || !rest[1]) fail('usage: ccmot remove <resource> <id, name or last4> --yes', 3);
        print(await cmdRemove(base, resource, rest[1], flags));
        return;
    }
    fail(`unknown command "${command}"; run ccmot --help`, 3);
}

function isMainScript() {
    if (!process.argv[1]) return false;
    try {
        // Compare real paths: through an npm bin symlink, argv[1] is the link,
        // not this file.
        return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
    } catch {
        return false;
    }
}

if (isMainScript()) {
    main(process.argv.slice(2)).catch((err) => {
        if (err instanceof UnreachableError) failNow(err.message, 4);
        else if (err instanceof NotFoundError) failNow(err.message, 2);
        else if (err instanceof ExitError) failNow(err.message, err.exitCode);
        else failNow(err.message, 1);
    });
}
