const { randomUUID } = require('crypto');
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');

const STATUSES = ['Added', 'Used', 'Awarded', 'Expired'];

// Empty, or a real calendar date as YYYY-MM-DD, optionally followed by a time.
function isOfferDate(value) {
    if (value === null || value === '') return true;
    const match = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})(T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
    if (!match) return false;
    const [year, month, day] = match.slice(1, 4).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

// Empty, a string Date.parse accepts; an ISO timestamp is the norm.
function isTimestamp(value) {
    if (value === null || value === '') return true;
    return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

// As the URL parser reads a link: tab, newline and carriage return go anywhere,
// and C0 controls and spaces go at the ends.
const linkTarget = (value) => {
    const text = value.replace(/[\t\n\r]/g, '');
    let start = 0;
    let end = text.length;
    while (start < end && text.charCodeAt(start) <= 0x20) start += 1;
    while (end > start && text.charCodeAt(end - 1) <= 0x20) end -= 1;
    return text.slice(start, end);
};

// Empty, a scheme-less link, or an http(s) URL. A stored link becomes an href
// in the app, so a script URL is refused here, including "java\nscript:".
function isOfferUrl(value) {
    if (value === null || value === '') return true;
    if (typeof value !== 'string') return false;
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(linkTarget(value));
    return !scheme || ['http', 'https'].includes(scheme[1].toLowerCase());
}

// Empty, or a png/jpeg/webp data URL under the cap. SVG can carry script, and an
// http(s) link would make the browser fetch it, so neither is accepted.
const IMAGE_DATA_URL = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const MAX_IMAGE_BYTES = 512 * 1024;
const IMAGE_PROBLEM = 'must be a png, jpeg or webp data URL no larger than 512 KiB';
function isImage(value) {
    if (value === null || value === '') return true;
    if (typeof value !== 'string') return false;
    const match = IMAGE_DATA_URL.exec(value);
    return Boolean(match) && Buffer.byteLength(match[2], 'base64') <= MAX_IMAGE_BYTES;
}

// Mirrors merchantKey() in src/lib/merchantLogo.ts: the app only matches a key
// in this exact shape, so the API refuses any other.
const normalizeMerchantKey = (value) => value.trim().toLowerCase().replace(/\s+/g, ' ');

// Today as YYYY-MM-DD in the server's local time.
function todayStamp() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// An Offer past its expiry date cannot be put on a further Card (see
// GLOSSARY.md). Enforced here so the rule holds for every client, not only
// the web UI: rows that already exist keep their status, and imports keep
// accepting such rows, since a backup may hold them.
function assertTrackable(expiryDate, offerId) {
    const day = expiryDate ? String(expiryDate).split('T')[0] : null;
    if (day && day < todayStamp()) {
        throw new HttpError(400, `offers ${offerId}: its expiry date ${day} has passed, it cannot be put on a new card`);
    }
}

// Listed parents first: import inserts in this order and clears in reverse.
// `key` is the resource's name in /api/initial-data and /api/import payloads.
// `parents` maps a foreign key field to the resource it points at.
// A `required` field may not be empty, and `checks` limits what a field holds;
// both apply to creates, updates and imports. A `requiredOnCreate` field may be
// empty in rows already stored, so their updates and imports accept that.
// `beforeDelete` is run with the id, in the same transaction as the delete.
const RESOURCES = [
    {
        key: 'cardTypes', path: 'card-types', table: 'card_types',
        columns: ['name', 'issuer', 'color', 'image'],
        required: ['name', 'color'],
        checks: { image: { test: isImage, expected: IMAGE_PROBLEM } },
        // Cards keep the look their type gave them once it is gone.
        beforeDelete: `
            UPDATE cards SET issuer = COALESCE(NULLIF(type.issuer, ''), cards.issuer),
                             color = COALESCE(NULLIF(type.color, ''), cards.color)
            FROM card_types AS type
            WHERE type.id = ? AND cards.cardTypeId = type.id`,
    },
    {
        key: 'cards', path: 'cards', table: 'cards',
        columns: ['name', 'issuer', 'last4', 'color', 'cardHolder', 'notes', 'cardTypeId'],
        required: ['name', 'issuer', 'color'],
        requiredOnCreate: ['last4'], // older cards were saved without it
        parents: { cardTypeId: 'cardTypes' },
        nullable: ['cardTypeId'],
    },
    {
        key: 'offers', path: 'offers', table: 'offers',
        columns: ['merchantName', 'description', 'terms', 'category', 'expiryDate', 'url', 'logo'],
        required: ['merchantName', 'description'],
        checks: {
            expiryDate: { test: isOfferDate, expected: 'must be a date as YYYY-MM-DD' },
            url: { test: isOfferUrl, expected: 'must be an http(s) link' },
            logo: { test: isImage, expected: IMAGE_PROBLEM },
        },
    },
    {
        key: 'trackedOffers', path: 'tracked-offers', table: 'tracked_offers',
        columns: ['offerId', 'cardId', 'status', 'dateAdded'],
        required: ['offerId', 'cardId'],
        parents: { offerId: 'offers', cardId: 'cards' },
        checks: {
            status: { test: value => STATUSES.includes(value), expected: `must be one of ${STATUSES.join(', ')}` },
            dateAdded: { test: isTimestamp, expected: 'must be a timestamp, as in 2026-01-31T00:00:00.000Z' },
        },
    },
    {
        key: 'merchantLogos', path: 'merchant-logos', table: 'merchant_logos',
        columns: ['merchantKey', 'image'],
        required: ['merchantKey', 'image'],
        checks: {
            image: { test: isImage, expected: IMAGE_PROBLEM },
            merchantKey: {
                test: value => typeof value === 'string' && value === normalizeMerchantKey(value),
                expected: 'must be a trimmed, lowercase merchant name',
            },
        },
    },
    {
        key: 'rewards', path: 'rewards', table: 'rewards',
        columns: ['cardTypeId', 'category', 'rewardValue', 'rewardUnit', 'description'],
        required: ['cardTypeId', 'category'],
        parents: { cardTypeId: 'cardTypes' },
        checks: {
            rewardValue: {
                test: value => value === null || (typeof value === 'number' && Number.isFinite(value) && value > 0),
                expected: 'must be a positive number',
            },
            rewardUnit: {
                // Empty is stored data: the app reads it as percent.
                test: value => value === null || ['', '%', 'x', 'points'].includes(value),
                expected: 'must be one of %, x, points',
            },
        },
        upsert: true,
    },
];

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

const isScalar = (value) => value === null || typeof value === 'string' || typeof value === 'number';

const isConstraint = (err) => typeof err.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT');

// Named parameters for `fields` of `resource`, taken from an untrusted object.
// `index` is the row's position in an import, to name a row that has no id.
function toParams(resource, source, fields, index) {
    const unnamed = index === undefined ? resource.key : `${resource.key}[#${index}]`;
    if (source === null || typeof source !== 'object' || Array.isArray(source)) {
        throw new HttpError(400, `${unnamed}: expected an object`);
    }
    if (typeof source.id !== 'string' || !source.id) {
        throw new HttpError(400, `${unnamed}: id is required`);
    }
    const params = { id: source.id };
    for (const field of fields) {
        const value = source[field] ?? null;
        if (!isScalar(value)) {
            throw new HttpError(400, `${resource.key}[${source.id}]: ${field} must be a string, a number or null`);
        }
        params[field] = value;
    }
    return params;
}

// Rejects `fields` of `params` that the resource does not allow, naming the row.
function validate({ key, required, checks = {} }, params, fields) {
    for (const field of fields) {
        const value = params[field];
        let problem;
        if (required.includes(field) && (value === null || value === '')) {
            problem = 'is required';
        } else if (checks[field] && !checks[field].test(value)) {
            problem = checks[field].expected;
        } else if (typeof value === 'number' && field !== 'rewardValue') {
            // Only rewardValue is numeric; SQLite text affinity would store a
            // number in a text column as '1234.0'.
            problem = 'must be text';
        }
        if (problem) {
            throw new HttpError(400, `${key}[${params.id}]: ${field} ${problem}`);
        }
    }
}

function createApp(db, { allowedOrigins, logRequests = true } = {}) {
    const app = express();
    app.use(cors({ origin: allowedOrigins }));
    // Backups exceed the 100kb default, and an export may be far larger than
    // 10mb (every offer and card type may carry a 512 KiB image), so the limit
    // must cover what GET /api/initial-data can produce.
    app.use(express.json({ limit: '200mb' }));
    if (logRequests) app.use(morgan('dev'));

    const selectAll = {};
    const insert = {};
    for (const { table, columns, upsert } of RESOURCES) {
        selectAll[table] = db.prepare(`SELECT * FROM ${table}`);
        const conflict = upsert
            ? ` ON CONFLICT(id) DO UPDATE SET ${columns.map(column => `${column} = excluded.${column}`).join(', ')}`
            : '';
        insert[table] = db.prepare(
            `INSERT INTO ${table} (id, ${columns.join(', ')}) VALUES (@id, ${columns.map(column => `@${column}`).join(', ')})${conflict}`
        );
    }

    // Inserts a new row from an untrusted object and returns what was stored.
    function create(resource, source) {
        const params = toParams(resource, source, resource.columns);
        const { required, requiredOnCreate = [] } = resource;
        validate({ ...resource, required: [...required, ...requiredOnCreate] }, params, resource.columns);
        insert[resource.table].run(params);
        return params;
    }

    // Writes `fields` of an existing row and returns how many rows changed.
    function update(resource, params, fields) {
        validate(resource, params, fields);
        const { table } = resource;
        return db
            .prepare(`UPDATE ${table} SET ${fields.map(field => `${field} = @${field}`).join(', ')} WHERE id = @id`)
            .run(params)
            .changes;
    }

    const offerById = db.prepare('SELECT * FROM offers WHERE id = ?');
    const offers = RESOURCES.find(resource => resource.key === 'offers');
    const trackedByOffer = db.prepare('SELECT * FROM tracked_offers WHERE offerId = ?');
    const trackedById = db.prepare('SELECT * FROM tracked_offers WHERE id = ?');
    const untrack = db.prepare('DELETE FROM tracked_offers WHERE id = ?');

    for (const resource of RESOURCES) {
        const { path, table, columns } = resource;

        app.get(`/api/${path}`, (req, res) => {
            res.json({ data: selectAll[table].all() });
        });

        app.post(`/api/${path}`, (req, res) => {
            if (resource.key === 'trackedOffers') {
                // Only a string can be looked up: anything else is rejected by
                // create's validation as a 400, not a bind error.
                const offerId = (req.body ?? {}).offerId;
                const target = typeof offerId === 'string' ? offerById.get(offerId) : undefined;
                if (target) assertTrackable(target.expiryDate, target.id);
            }
            try {
                res.json({ data: create(resource, req.body ?? {}) });
            } catch (err) {
                if (resource.key === 'trackedOffers' && isConstraint(err) && err.message.includes('tracked_offers.offerId')) {
                    throw new HttpError(400, 'This offer is already tracked on this card');
                }
                if (resource.key === 'merchantLogos' && isConstraint(err) && err.message.includes('merchant_logos.merchantKey')) {
                    throw new HttpError(400, 'This merchant already has a logo');
                }
                throw err;
            }
        });

        // Updates only the fields present in the body.
        app.put(`/api/${path}/:id`, (req, res) => {
            const body = req.body ?? {};
            const fields = columns.filter(column => body[column] !== undefined);
            if (fields.length === 0) {
                throw new HttpError(400, 'No updatable fields in request');
            }
            // Moving a row onto another offer or card obeys the same expiry rule
            // as creating one; POST and with-cards already enforce it.
            if (resource.key === 'trackedOffers') {
                const row = trackedById.get(req.params.id);
                if (row) {
                    const nextOfferId = fields.includes('offerId') && typeof body.offerId === 'string' ? body.offerId : row.offerId;
                    const nextCardId = fields.includes('cardId') && typeof body.cardId === 'string' ? body.cardId : row.cardId;
                    if (nextOfferId !== row.offerId || nextCardId !== row.cardId) {
                        const target = offerById.get(nextOfferId);
                        if (target) assertTrackable(target.expiryDate, target.id);
                    }
                }
            }
            const changes = update(resource, toParams(resource, { ...body, id: req.params.id }, fields), fields);
            if (changes === 0) {
                throw new HttpError(404, `${path} ${req.params.id} not found`);
            }
            res.json({ changes });
        });

        const beforeDelete = resource.beforeDelete && db.prepare(resource.beforeDelete);
        const deleteById = db.prepare(`DELETE FROM ${table} WHERE id = ?`);
        const remove = db.transaction((id) => {
            beforeDelete?.run(id);
            return deleteById.run(id).changes;
        });

        app.delete(`/api/${path}/:id`, (req, res) => {
            const changes = remove(req.params.id);
            if (changes === 0) {
                throw new HttpError(404, `${path} ${req.params.id} not found`);
            }
            res.json({ changes });
        });
    }


    // Saves an offer and the cards that track it: rows on kept cards keep their
    // status, cards without a row get one as Added, and the rows in `seenRowIds`
    // whose card is not in `cardIds` are removed. A row the caller never saw is
    // kept, so an out-of-date caller cannot delete it. Everything happens or
    // nothing does.
    const saveOfferWithCards = db.transaction((id, { offer, cardIds, isNew, seenRowIds }) => {
        if (isNew) {
            if (offerById.get(id)) {
                throw new HttpError(400, `offers ${id}: an offer with this id already exists (save it with isNew: false to update it)`);
            }
            create(offers, { ...offer, id });
        } else {
            if (!offerById.get(id)) {
                throw new HttpError(404, `offers ${id} not found`);
            }
            const fields = offers.columns.filter(column => offer[column] !== undefined);
            if (fields.length > 0) update(offers, toParams(offers, { ...offer, id }, fields), fields);
        }
        const saved = offerById.get(id);

        const wanted = new Set(cardIds);
        const seen = new Set(seenRowIds);
        for (const row of trackedByOffer.all(id)) {
            if (!wanted.delete(row.cardId) && seen.has(row.id)) untrack.run(row.id);
        }
        // Any id left in `wanted` would get a new row, which an expired offer forbids.
        if (wanted.size > 0) assertTrackable(saved.expiryDate, id);
        for (const cardId of wanted) {
            insert.tracked_offers.run({
                id: randomUUID(), offerId: id, cardId, status: 'Added', dateAdded: new Date().toISOString(),
            });
        }

        return { offer: offerById.get(id), trackedOffers: trackedByOffer.all(id) };
    });

    const isIdList = (value) => Array.isArray(value) && value.every(id => typeof id === 'string' && id);

    app.put('/api/offers/:id/with-cards', (req, res) => {
        const body = req.body ?? {};
        for (const field of ['cardIds', 'seenRowIds']) {
            if (!isIdList(body[field])) {
                throw new HttpError(400, `${field} must be an array of ids`);
            }
        }
        if (body.offer === null || typeof body.offer !== 'object' || Array.isArray(body.offer)) {
            throw new HttpError(400, 'offer must be an object');
        }
        if (typeof body.isNew !== 'boolean') {
            throw new HttpError(400, 'isNew must be true or false');
        }
        res.json({ data: saveOfferWithCards(req.params.id, body) });
    });

    app.get('/api/initial-data', (req, res) => {
        res.json(Object.fromEntries(RESOURCES.map(({ key, table }) => [key, selectAll[table].all()])));
    });

    const replaceAll = db.transaction((data) => {
        for (const { table } of [...RESOURCES].reverse()) {
            db.prepare(`DELETE FROM ${table}`).run();
        }
        // Backups written before the constraints existed can point at deleted rows
        // or repeat a card and offer pair. Those rows get the treatment the schema
        // migration gives them: the link is cleared where it is optional, otherwise
        // the row is skipped.
        const ids = {};
        const trackedPairs = new Set();
        for (const resource of RESOURCES) {
            const { key, parents = {}, nullable = [] } = resource;
            ids[key] = new Set();
            for (const [index, row] of data[key].entries()) {
                const params = toParams(resource, row, resource.columns, index);
                const dangling = Object.keys(parents).filter(field => !ids[parents[field]].has(params[field]));
                if (dangling.some(field => !nullable.includes(field))) continue;
                for (const field of dangling) params[field] = null;
                if (key === 'trackedOffers') {
                    const pair = JSON.stringify([params.offerId, params.cardId]);
                    if (trackedPairs.has(pair)) continue;
                    trackedPairs.add(pair);
                }
                // The upsert resource would silently keep the last row with a
                // repeated id; every other table refuses the duplicate.
                if (resource.upsert && ids[key].has(params.id)) {
                    throw new HttpError(400, `${key}[${params.id}]: duplicate id`);
                }
                validate(resource, params, resource.columns);
                try {
                    insert[resource.table].run(params);
                } catch (err) {
                    // The database names the column it refused, but not the row
                    if (!isConstraint(err)) throw err;
                    throw new HttpError(400, `${key}[${params.id}]: ${err.message}`);
                }
                ids[key].add(params.id);
            }
        }
    });

    // Replaces every table with the payload, or changes nothing if any row is rejected.
    app.post('/api/import', (req, res) => {
        const body = req.body;
        // express.json leaves body undefined for a non-JSON body (text/plain is
        // a CORS simple request, so a cross-site page can send one). An empty
        // object carries no table, and treating either as an empty import would
        // wipe everything.
        if (body === undefined || body === null || typeof body !== 'object' || Array.isArray(body)) {
            throw new HttpError(400, 'import expects a JSON object with the tables to import');
        }
        // Clearing the database means sending the six tables empty, as an export
        // does. A body with no table at all ({} or a typo) would wipe everything
        // by accident, so it is refused.
        if (!RESOURCES.some(({ key }) => body[key] !== undefined)) {
            throw new HttpError(400, `import carries no known table; expected one of: ${RESOURCES.map(({ key }) => key).join(', ')}`);
        }
        const data = {};
        for (const { key } of RESOURCES) {
            // Checked before defaulting: null would otherwise become [] and
            // wipe the table it names.
            if (body[key] !== undefined && !Array.isArray(body[key])) {
                throw new HttpError(400, `${key} must be an array`);
            }
            data[key] = body[key] ?? [];
        }
        // The import replaces everything, so the data it replaces gets a copy
        // first: the only recovery path for a mistaken import. It is written
        // beside the real one and rotated in only once the import has
        // succeeded, so a rejected import cannot destroy the last good copy.
        // A checkpoint folds the WAL back into the file so the copy holds
        // every write.
        let backupPath = null;
        let pendingPath = null;
        if (db.name && db.name !== ':memory:') {
            // A busy checkpoint leaves committed pages in the WAL, which the copy
            // below would miss: the recovery file would be incomplete.
            const [{ busy }] = db.pragma('wal_checkpoint(TRUNCATE)');
            if (busy) {
                throw new HttpError(500, 'Could not checkpoint the database before the backup: another connection is using it. Import cancelled.');
            }
            backupPath = `${db.name}.pre-import.bak`;
            pendingPath = `${backupPath}.tmp`;
            if (fs.existsSync(backupPath) && !fs.statSync(backupPath).isFile()) {
                throw new HttpError(500, `Could not write the pre-import backup (${backupPath}): it is not a file. Import cancelled.`);
            }
            try {
                fs.copyFileSync(db.name, pendingPath);
            } catch (err) {
                throw new HttpError(500, `Could not write the pre-import backup (${backupPath}): ${err.message}. Import cancelled.`);
            }
        }
        try {
            replaceAll(data);
        } catch (err) {
            if (pendingPath) fs.rmSync(pendingPath, { force: true });
            throw err;
        }
        if (pendingPath) {
            try {
                fs.renameSync(pendingPath, backupPath);
            } catch (err) {
                // The import itself succeeded; a stale backup is reported, not
                // turned into a failed import.
                console.error(`Could not rotate the pre-import backup (${backupPath}):`, err);
            }
        }
        res.json({ message: 'Import successful' });
    });

    // Express identifies an error handler by its four parameters.
    app.use((err, req, res, _next) => {
        const status = err.status || (isConstraint(err) ? 400 : 500);
        if (status >= 500) {
            // The detail goes to the log. An HttpError's message is written for the
            // person, so it is kept; anything else could name paths or SQL and is hidden.
            console.error(err);
            res.status(500).json({ error: err instanceof HttpError ? err.message : 'Internal server error' });
            return;
        }
        res.status(status).json({ error: err.message });
    });

    return app;
}

module.exports = { createApp, isOfferUrl };
