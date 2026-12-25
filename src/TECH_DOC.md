# Technical Documentation

CCMOT is a local, single-user credit card offer tracker. A React frontend holds a copy of the data and writes through a small Express API backed by SQLite. Nothing is stored in the browser beyond the theme choice; the database is the only source of truth.

## Stack

| Layer | What |
|---|---|
| Frontend | React 19, TypeScript, Vite 7, Tailwind CSS v4, Zustand 5, React Router 7, date-fns, lucide-react |
| Backend | Node.js (CommonJS), Express, better-sqlite3, cors, morgan |
| CLI | a dependency-free Node script over the HTTP API (`cli/ccmot.mjs`) |
| Tests | vitest 5 over `server/test/`, `src/**/*.test.ts` and `cli/*.test.mjs` |

## Data model

Six tables, camelCase columns end to end (database, API, frontend types). `?` marks a nullable column.

| Table | Columns |
|---|---|
| `card_types` | id, name, issuer, color, image? |
| `cards` | id, name, issuer, last4, color, cardHolder?, notes?, cardTypeId? |
| `offers` | id, merchantName, description, terms?, category, expiryDate?, url?, logo? |
| `tracked_offers` | id, offerId, cardId, status, dateAdded; UNIQUE (offerId, cardId) |
| `merchant_logos` | id, merchantKey, image; UNIQUE (merchantKey) |
| `rewards` | id, cardTypeId, category, rewardValue, rewardUnit, description? |

`card_types.image` and `offers.logo` hold optional png/jpeg/webp data URLs (card art and merchant logo). `tracked_offers.status` is one of `Added`, `Used`, `Awarded`, `Expired` (the `STATUSES` array in `server/app.js`, mirrored by `OfferStatus` in `src/types.ts` and by the CLI's own `STATUSES` in `cli/ccmot.mjs`; `server/test/statuses.test.js` fails when they differ). `rewards.rewardUnit` is one of `%`, `x`, `points`. Row ids are client-generated UUIDs.

Foreign keys and cascades:

- Deleting a card or an offer deletes its tracked offers.
- Deleting a card type deletes its rewards. Its `beforeDelete` hook first copies the type's issuer and color onto its cards, so each card keeps the look the type gave it; `ON DELETE SET NULL` then clears `cardTypeId`.
- The import path applies the same treatment to backups that predate the constraints: a dangling link is cleared where it is optional, otherwise the row is skipped.

Schema versions: the version is stored in `PRAGMA user_version`. `server/db.js` runs pending migrations from the `MIGRATIONS` array on startup; to change the schema, append a new function, never edit an existing one. A file-backed database is copied to `<path>.v<n>.bak` before a migration runs. Version 1 rebuilt pre-versioning databases with the constraints above; version 2 added `card_types.image` and `offers.logo`; version 3 added `merchant_logos`, one picture per normalized merchant name.

## API

The backend serves `/api` on `127.0.0.1:3001` (host overridable with `CCMOT_HOST`, port fixed at 3001). CORS is limited to `CCMOT_ALLOWED_ORIGINS`; request bodies are capped at 200 MB, high enough that an export with images can be imported back. There is no authentication, so the loopback binding is the security boundary.

| Method and path | Purpose |
|---|---|
| `GET /api/initial-data` | every table in one response, keyed `cardTypes`, `cards`, `offers`, `trackedOffers`, `merchantLogos`, `rewards` |
| `GET /api/<resource>` | list rows |
| `POST /api/<resource>` | create; returns the stored row |
| `PUT /api/<resource>/:id` | update only the fields present in the body; 404 for an unknown id |
| `DELETE /api/<resource>/:id` | delete, with the cascade rules above |
| `PUT /api/offers/:id/with-cards` | save an offer and its tracked rows in one transaction |
| `POST /api/import` | replace every table with the payload, or change nothing |

`<resource>` paths: `card-types`, `cards`, `offers`, `tracked-offers`, `merchant-logos`, `rewards`.

**Saving an offer with its cards.** The body is `{ offer, cardIds, isNew, seenRowIds }`. Rows on kept cards keep their status, cards without a row get one as `Added`, and rows in `seenRowIds` whose card is no longer wanted are removed. A row the caller never saw is kept, so an out-of-date caller cannot delete another client's row. Everything happens or nothing does.

**Validation.** The `RESOURCES` table in `server/app.js` declares each resource's columns, required fields, value checks and delete hooks; the CRUD routes are generated from it. Required fields and checks apply to creates, updates and imports. A card's `last4` is required on create only, because rows stored before that rule may lack it. An offer's `expiryDate` must be null, empty, or a real calendar date as `YYYY-MM-DD`, optionally followed by a time of day (`T`, `HH:MM`, an optional `:SS` with fractional seconds, and an optional `Z` or `±HH:MM` offset). An `image` or `logo` must be null, empty, or a png/jpeg/webp data URL no larger than 512 KiB (SVG and links are refused). An offer past its expiry date cannot gain a new tracked offer: `POST /api/tracked-offers` and the with-cards endpoint answer 400, while rows that already exist keep their status and imports still accept them. A rejected import changes nothing and names the offending row.

**Errors.** `{ "error": "..." }` with 400 for validation and constraint failures, 404 for an unknown id, 500 otherwise. Request logging (morgan) records requests, never bodies.

## Frontend

**State.** `src/lib/store.ts` is a Zustand store holding all five collections plus `isLoading` and `error`. Every write takes one path: send the request, apply the local change only after the server accepts it, and on failure report in `error` and reload from the server in case the data was stale. Actions resolve `{ ok: true }` or `{ ok: false, error }` and never reject; a form closes or clears only when `ok`. `importData` leaves its error to its caller, because a lost response can follow a saved import. `initialize()` runs once on mount from `App.tsx` via `GET /api/initial-data`.

**Decoding.** `src/api/client.ts` fetches and decodes: a null column becomes an absent field, except `cardHolder`, `notes`, `terms`, `expiryDate` and a reward's `description`, which become `''`. An empty offer category reads as `Shopping` and an empty reward unit as `%`.

**Display vs stored cards.** A card with a `cardTypeId` shows its type's issuer and color. Components render `useCards()` (`src/hooks/useCards.ts`), which resolves the type; `useStore().cards` holds the stored values and is for writes and export only.

**Derived state, kept pure.** `src/lib/lifecycle.ts` decides what a tracked offer is now and what may be done with it: an `Added` offer past its date shows as `Expired` and takes no new cards, a `Used` one moves to `Awarded`, `Used` and `Awarded` never expire, and both can go back to `Added`. An expired offer can still be marked `Used`, in case the purchase was in time. `src/lib/dashboard.ts` builds everything the dashboard renders (`buildDashboardView`) and the wallet export (`buildOffersExport`); `Dashboard.tsx` only renders them.

**Dialogs.** `DialogShell` (`src/components/DialogShell.tsx`) is the one overlay and panel behind `Modal`, `ConfirmDialog` and `AlertDialog`: it uses `src/hooks/useDialogLayer.ts` for the body scroll-lock and Escape to the topmost dialog, traps focus, and carries `role`, `aria-modal`, `aria-labelledby` and `aria-describedby`. `AlertDialog` is an `alertdialog`.

**Theme.** `src/hooks/theme-provider.tsx` stores light, dark or system in localStorage under `vite-ui-theme`.

**Backups.** `src/lib/backup.ts` (`upgradeBackup`) runs only on the Settings import path: it reads legacy field names, fills what older backups left out and trims category names, then sends the result to `/api/import`. The server rejects what is left invalid.

## CLI

`cli/ccmot.mjs` is a thin client over the API: `list`, `summary`, `export`, `add`, `update`, `track`, `set-status`, `remove`, `fields`. JSON on stdout, errors on stderr; exit codes `0` ok, `1` the API rejected the request, `2` not found or ambiguous, `3` bad usage, `4` server unreachable. It never opens the database, and there is intentionally no MCP server. Commands, resolution rules and exit codes: [AGENTS.md](../AGENTS.md).

Two frontend conventions are mirrored there on purpose: `formatReward` (percent and multiplier with a suffix, points as `pts`) and local-midnight date handling. Change them together with `src/lib/utils.ts`.

## Configuration

| Variable | Effect |
|---|---|
| `VITE_API_URL` | the frontend's API base URL (default `http://localhost:3001/api`) |
| `CCMOT_DB_PATH` | the SQLite file (default `~/.ccmot/database.sqlite`) |
| `CCMOT_HOST` | the interface the backend binds (default `127.0.0.1`) |
| `CCMOT_ALLOWED_ORIGINS` | comma-separated browser origins allowed by CORS |

The port is fixed at 3001.

## Testing

`npm test` runs one vitest pass over all suites:

- `server/test/api.test.js`: CRUD, validation, the with-cards transaction, cascades and import, against an in-memory database through supertest.
- `server/test/migration.test.js`: legacy databases rebuild into version 1 without losing valid rows.
- `server/test/startup.test.js`: a failed listen is reported, not claimed as running.
- `server/test/statuses.test.js`: the status list is the same in the server, the frontend types and the CLI.
- `server/test/frontend-contract.test.js`: the app's own store and API client against the real API.
- `src/lib/*.test.ts` and `src/api/client.test.ts`: the pure derivations (dashboard, lifecycle, backup upgrade, store behavior, utilities) and the client's decoding.
- `src/components/*.test.tsx` and `src/hooks/*.test.tsx`: forms, dialogs and the backup import, in jsdom.
- `cli/cli.test.mjs`: the CLI against a real server process on an in-memory database.

Keep the whole suite green before every commit.

## Extending the schema

Adding a column or resource touches, in order:

1. `server/db.js`: append a migration to `MIGRATIONS`.
2. `server/app.js`: the `RESOURCES` entry (columns, required fields, checks, parents, delete hooks).
3. `src/types.ts` (and `STATUSES` in `server/app.js` together with `OfferStatus` if statuses changed).
4. `src/api/client.ts`: decode defaults if the new column is nullable text.
5. The CLI's mirrored field help in `cli/ccmot.mjs`.
6. Tests in `server/test/` and the relevant frontend suite.
