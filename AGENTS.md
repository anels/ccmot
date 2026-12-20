# AGENTS.md

CCMOT is a personal credit card offer tracker: an Express + better-sqlite3 server, a React/Vite frontend, and a CLI for coding agents. Domain terms are in [GLOSSARY.md](./GLOSSARY.md); conventions and gotchas for code changes are in [CLAUDE.md](./CLAUDE.md).

## For coding agents (Claude Code, Codex, ...)

When you need to read or change CCMOT data (card types, cards, offers, tracked offers, rewards), use the CLI. It talks to the HTTP API only; it never reads or writes the SQLite database directly, and there is intentionally no MCP server.

**1. Start the server first** (the CLI needs it running):

```bash
npm run setup && npm run server   # from the repo root; the API is on http://127.0.0.1:3001
# a private dataset: CCMOT_DB_PATH=/path/to/data.sqlite npm run server
```

The port is fixed at 3001. If a server is already running there, leave it running; a second start fails with the port taken.

**2. Use the CLI** (`node cli/ccmot.mjs`; installable globally as `ccmot` with `npm link` from the repo root):

```bash
# reads
node cli/ccmot.mjs list <card-types|cards|offers|tracked-offers|merchant-logos|rewards> [--query text] [--status Added|Used|Awarded|Expired] [--expiring-within days]
node cli/ccmot.mjs summary [--within days]   # expiring-soon tracked offers, status counts (matching the app: a stored Added row past its expiry counts as Expired), best rewards
node cli/ccmot.mjs export [--out file]       # full data as JSON, the same shape the import takes
node cli/ccmot.mjs fields                    # the fields each write command accepts

# writes (all accept --dry-run to preview the request without sending it)
node cli/ccmot.mjs add <resource> --field value ...
node cli/ccmot.mjs update <resource> <id, name or last4> --field value ...
node cli/ccmot.mjs track "offer name" --card "card name | id | last4"   # the server refuses this for an offer whose expiry date has passed
node cli/ccmot.mjs set-status <tracked-offer id, or its offer's name> Added|Used|Awarded|Expired
node cli/ccmot.mjs remove <resource> <id, name or last4> --yes   # refuses without --yes
```

Targets resolve as follows: a UUID always means the row with that id; otherwise offers match merchant or description substring, cards match name, last4 or holder substring, card types match exact name, tracked offers match their offer's merchant substring, and rewards are addressed by id only.

**Output and exit codes.** JSON on stdout, errors on stderr. Exit codes: `0` ok, `1` the API rejected the request (server validation passed through), `2` not found or ambiguous (stderr lists the candidates), `3` bad usage (unknown command, resource, status, flag or value, or a destructive command without `--yes`), `4` server unreachable (the message says to start the server).

**Rules.**
- Never touch a `.sqlite` file from agent scripts; every read and write goes through the CLI.
- The CLI targets `http://localhost:3001/api` by default; override with `--api-url` or `CCMOT_API_URL`.
- Reward values are formatted the way the UI does it: percent and multiplier with a `%`/`x` suffix, points as `pts` (see `formatReward` in `src/lib/utils.ts`).
- For code changes, run `npm test` from the repo root and get it green before committing (CLAUDE.md has the rest of the conventions).
