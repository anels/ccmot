# CCMOT

CCMOT is a local, single-person tracker for credit card offers: the catalog of offers on record, which cards are tracking each one, and how far every tracked offer has got towards paying out.

A Vite + React frontend talks to a small Express + SQLite backend on the same machine. All state lives in the database; the browser holds a copy and writes through the API. A CLI (`cli/ccmot.mjs`) lets coding agents read and update the same data over the HTTP API.

## Features

**Dashboard.** Active tracked offers grouped by category, with every recorded reward ranked best first beside them (within its unit: percent against percent, multiplier against multiplier, points against points), plus Used, Awarded and Expired history. Search matches merchants, descriptions, terms, categories and card names. One click exports the wallet (the offers still waiting to be used, and every recorded reward, ranked best first) as JSON.

**Offers.** The catalog: merchant, description, terms, category, expiry date and an optional link, tracked or not. An offer may carry the link to the offer itself, which the dashboard, catalog and offer list show as an *Open offer* link. Saving an offer picks exactly which cards track it, in one transaction. Past its expiry date an offer keeps the cards it is already on but takes no new ones.

**Cards.** The wallet: issuer, last four digits, holder, notes and a color per card. Card Types carry the shared look (issuer and color) and the per-category rewards of a product; editing a type restyles every card of it, and deleting a type leaves each card looking as the type made it.

**Settings.** Full backup export and import. An import replaces everything in one transaction, so it applies completely or not at all, and writes a `.pre-import.bak` copy of the database next to it first. Light, dark or system theme.

## Quick start

```bash
npm run setup   # installs the root and server packages
npm run dev:all
```

- Frontend: http://localhost:5173
- Backend: http://127.0.0.1:3001 (API under `/api`)
- Database: `~/.ccmot/database.sqlite`, created on first run. Wipe the file to reset all data.

Other scripts: `npm run setup` (install both packages), `npm run dev` (frontend only), `npm run server` (backend only), `npm run build`, `npm run preview`, `npm run lint`, `npm test`.

## CLI for coding agents

Coding agents read and update CCMOT data through the CLI, a thin client over the HTTP API that never touches the SQLite database. Commands, exit codes and rules: [AGENTS.md](./AGENTS.md).

## Configuration

| Variable | Used by | Default |
|---|---|---|
| `VITE_API_URL` | frontend | `http://localhost:3001/api` |
| `CCMOT_DB_PATH` | backend | `~/.ccmot/database.sqlite` |
| `CCMOT_HOST` | backend | `127.0.0.1` |
| `CCMOT_ALLOWED_ORIGINS` | backend | Vite dev and preview origins on localhost and 127.0.0.1 |

The backend port is fixed at 3001. The API has no authentication, so keep `CCMOT_HOST` on the loopback unless the network is trusted.

## Testing

`npm test` runs every suite with vitest: the server's API, migration and startup tests (`server/test/`), the frontend's pure logic and API client (`src/**/*.test.ts`), and the CLI (`cli/cli.test.mjs`). Keep it green before every commit.

## Documentation

- [AGENTS.md](./AGENTS.md): starting the server and using the CLI.
- [CLAUDE.md](./CLAUDE.md): the architecture map, conventions and gotchas behind code changes.
- [src/TECH_DOC.md](./src/TECH_DOC.md): the technical reference: data model, API, frontend data flow, CLI.
- [GLOSSARY.md](./GLOSSARY.md): the domain terms. Use them in code and UI text.
