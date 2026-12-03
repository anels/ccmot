# AGENTS.md

CCMOT is a personal credit card offer tracker: an Express + better-sqlite3 server, a React/Vite frontend, and a CLI for coding agents.

## For coding agents (Claude Code, Codex, ...)

When you need to read or change CCMOT data (card types, cards, offers, tracked offers, rewards), use the CLI. It talks to the HTTP API only; it never reads or writes the SQLite database directly, and there is intentionally no MCP server.

**1. Start the server first** (the CLI needs it running):

```bash
npm install && npm run server   # from the repo root; http://localhost:3001
# overrides: CCMOT_DB_PATH=/path/to/data.sqlite PORT=3100 npm run server
```

**2. Use the CLI** (`node cli/ccmot.mjs`, installable globally as `ccmot`):

```bash
# reads
node cli/ccmot.mjs list <card-types|cards|offers|tracked|rewards> [--query text] [--status Added|Used|Awarded|Expired]
node cli/ccmot.mjs summary                 # dashboard numbers + expiring-soon
node cli/ccmot.mjs export                  # full import shape (backup/migration)
node cli/ccmot.mjs fields <resource>       # fields each write command accepts

# writes (all accept --dry-run to preview the request without sending it)
node cli/ccmot.mjs add <resource> --name "..." --field value ...
node cli/ccmot.mjs update <resource> <id-or-name> --field value ...
node cli/ccmot.mjs track "offer name" --card "card name | id | last4"
node cli/ccmot.mjs set-status "offer name or id" Added|Used|Awarded|Expired
node cli/ccmot.mjs remove <resource> <id-or-name> --yes   # refuses without --yes
```

**Output and exit codes.** JSON on stdout, errors on stderr. Exit codes: `0` ok, `1` invalid input (server validation passed through), `2` ambiguous name (stderr lists the candidates), `3` usage error (unknown command/resource/status, or a destructive command without `--yes`), `4` server unreachable ("Start the server first").

**Rules.**
- Never touch `server/data.sqlite` (or any `.sqlite` file) from agent scripts; every read and write goes through the CLI.
- Reward values are formatted the way the UI does it: percent and multiplier with a `%`/`x` suffix, points as `pts` (see `formatReward` in `src/lib/utils.ts`).
- For code changes, run `npx vitest run` from the repo root and get it green before committing.
