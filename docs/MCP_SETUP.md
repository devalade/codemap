# MCP Setup

Connect CodeMap to AI coding agents via the Model Context Protocol (stdio).

## Build

```bash
pnpm install && pnpm build
```

## Cursor

Add to `.cursor/mcp.json` (or Cursor Settings → MCP):

```json
{
  "mcpServers": {
    "codemap": {
      "command": "node",
      "args": ["/absolute/path/to/codemaper/packages/cli/dist/cli.js", "mcp"],
      "env": {
        "CODEMAP_WORKSPACE": "${workspaceFolder}"
      }
    }
  }
}
```

Or after global install:

```json
{
  "mcpServers": {
    "codemap": {
      "command": "codemap",
      "args": ["mcp"],
      "env": { "CODEMAP_WORKSPACE": "${workspaceFolder}" }
    }
  }
}
```

## Claude Code / Codex CLI

```json
{
  "mcpServers": {
    "codemap": {
      "type": "stdio",
      "command": "node",
      "args": ["/path/to/codemaper/packages/cli/dist/cli.js", "mcp"],
      "env": { "CODEMAP_WORKSPACE": "/path/to/your/repo" }
    }
  }
}
```

## First-time workspace setup

In the project root:

```bash
codemap init .
codemap index .
# optional: multi-workspace background indexing (Unix socket RPC)
codemap daemon start .
codemap workspace add /path/to/other-repo
codemap daemon status
```

## Daemon integration

When `codemap daemon start` is running, the MCP server automatically:

1. Registers `CODEMAP_WORKSPACE` with the daemon (`workspace.add`)
2. Keeps the index fresh via background watch
3. Reports `daemon.connected` / `daemon.watching` in `codemap_status`

Disable with `CODEMAP_USE_DAEMON=0`.

## Primary tool

Use **`get_task_context`** at the start of each task with a natural-language description:

```
get_task_context({ "task": "Add password reset flow" })
```

## Other tools

| Tool | Use |
|------|-----|
| `search_code` | Symbol FTS + semantic hybrid (`mode`: lexical/semantic/hybrid) |
| `get_symbol` | Resolve symbol by name (optional stored summary) |
| `set_symbol_summary` | Agent writes a summary after reading code |
| `delete_symbol_summary` | Clear a stored summary |
| `get_definition` | Definition location |
| `get_call_hierarchy` | Callers / callees |
| `find_implementation` | Classes implementing an interface |
| `find_dependents` | Symbols that depend on target |
| `get_related_files` | Import graph neighbors |
| `codemap_status` | Index health |
| `refresh_index` | Full or partial re-index (`wait: false` returns immediately) |

## Agent-written summaries

CodeMap is a **store**, not a summarizer. The agent reads code (via `get_symbol`, snippets in `get_task_context`, or the repo), writes a short note, and persists it:

```
# 1. Read
get_symbol({ "name": "auth.resetPassword" })

# 2. Write (agent-authored text only)
set_symbol_summary({
  "name": "auth.resetPassword",
  "summary": "Validates token, updates hash, clears session."
})

# 3. Reuse in later tasks
get_task_context({ "task": "password reset", "include_summaries": true })
```

| Field | Meaning |
|-------|---------|
| `summary.text` | What the agent stored |
| `summary.stale` | `true` if symbol source changed since write — refresh with another `set_symbol_summary` |
| `content_hash` (write opt.) | Anchor for staleness; defaults to symbol source hash |

Clear with `delete_symbol_summary`. See [docs/03-mcp-tools.md](03-mcp-tools.md) for full contracts.

## Turso remote (optional)

```bash
export TURSO_DATABASE_URL="libsql://your-db.turso.io"
export TURSO_AUTH_TOKEN="..."
codemap index .
```

## Task keyword expansion

Copy `codemap.keywords.toml.example` to `.codemap/keywords.toml` to map task phrases to search tokens.
