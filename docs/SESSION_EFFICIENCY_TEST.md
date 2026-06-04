# Session efficiency test

Measure how much context CodeMap returns vs a naive “read a bunch of files” approach.

## Prerequisites

```bash
pnpm install && pnpm build
pnpm codemap index .
```

## Automated benchmark (local)

```bash
pnpm session:efficiency
# or: node scripts/session-efficiency.mjs /path/to/repo
```

Prints per-task tables: baseline vs `get_task_context` (snippets on/off, tight budget) vs `search_code`.

## New Cursor session (MCP)

1. **New chat** (fresh session — no prior file reads).
2. Confirm MCP: Settings → MCP → `codemap` connected.
3. `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "codemap": {
      "command": "node",
      "args": ["/Users/macuser/Works/personal/codemaper/packages/cli/dist/cli.js", "mcp"],
      "env": {
        "CODEMAP_WORKSPACE": "/Users/macuser/Works/personal/codemaper"
      }
    }
  }
}
```

4. **First tool call only** — paste this as your first message:

```
Use codemap_status, then get_task_context for:
"How does getTaskContext apply token budget?"

Report: meta.estimatedTokens, files.length, symbols.length, meta.truncated.
Do NOT read source files until after you show the context pack.
```

5. **Compare** — then ask the agent to explain the feature using only the context pack. Note how many extra `read_file` calls it needs (ideally few).

6. **Tight budget test:**

```
get_task_context({
  task: "token budget packer",
  token_budget: 800,
  include_snippets: true
})
```

Expect `meta.truncated: true` and smaller `estimatedTokens`.

7. **Search-only task:**

```
search_code({ query: "applyTokenBudget", mode: "hybrid", limit: 10 })
```

## What “saved” means

| Metric | Where |
|--------|--------|
| `meta.estimatedTokens` | Per `get_task_context` response (not stored) |
| `meta.truncated` | Budget packer removed snippets/files |
| Agent summaries | Stored in DB; reuse via `include_summaries: true` |

## Success criteria (MVP)

- `get_task_context` **&lt; 40%** estimated tokens vs reading 12 random `.ts` files under `packages/` (benchmark script).
- Agent completes the task with **≤ 3** follow-up file reads after the context pack.
- Tight `token_budget` keeps `estimatedTokens` under the limit.
