# CodeMap MCP

Local context engine for AI coding agents. CodeMap indexes repositories into a structured knowledge graph (stored in **Turso / libSQL**) and serves **minimal, task-relevant context** over MCP—without modifying source code.

## Status

Go adapter, background daemon, task keyword expansion, and MCP setup docs. TypeScript, Python, and Go are indexed.

```bash
pnpm install
pnpm build
pnpm codemap init .
pnpm codemap index .
pnpm codemap status
pnpm codemap context "add password reset"
pnpm codemap search "WorkspaceService"
pnpm codemap watch   # incremental re-index on save
pnpm codemap doctor --repair
codemap daemon start .
```

See [`docs/MCP_SETUP.md`](docs/MCP_SETUP.md) for Cursor/Claude integration. Architecture and roadmap: [`docs/`](docs/).

## Database (Turso)

Default: local libSQL file at `.codemap/index.db` (`file:` URL).

Remote Turso:

```bash
export TURSO_DATABASE_URL="libsql://your-db.turso.io"
export TURSO_AUTH_TOKEN="..."
codemap index .
```

Embedded replica (local + sync):

```bash
export CODEMAP_DB_URL="file:.codemap/index.db"
export CODEMAP_DB_SYNC_URL="$TURSO_DATABASE_URL"
export CODEMAP_DB_SYNC_TOKEN="$TURSO_AUTH_TOKEN"
```

## Quick links

| Document | Contents |
|----------|----------|
| [Architecture](docs/01-architecture.md) | System design, components, data flow |
| [Database](docs/02-database-schema.md) | SQLite schema, indexes, migrations |
| [MCP Tools](docs/03-mcp-tools.md) | Tool definitions and contracts |
| [Language Adapters](docs/04-language-adapters.md) | Normalized schema, adapter protocol |
| [Incremental Indexing](docs/05-incremental-indexing.md) | Watchers, dirty queues, partial re-index |
| [Dependency Graph](docs/06-dependency-graph.md) | Graph model, queries, persistence |
| [Task Context](docs/07-task-context.md) | `get_task_context` retrieval algorithm |
| [API](docs/08-api-design.md) | Internal programmatic API |
| [CLI](docs/09-cli-design.md) | Operator and CI commands |
| [Roadmap](docs/10-mvp-roadmap.md) | Phased delivery plan |

## Principles

- **Local-first** — index and store on disk; no cloud required
- **Repository is source of truth** — observe only; never edit project files
- **Token-efficient** — agents query the graph instead of re-reading trees
- **Incremental** — re-analyze changed files, not full repos
- **Language-agnostic surface** — native tooling per language, one normalized schema

## Vision

CodeMap is **not** a coding agent. It is infrastructure that Claude Code, Codex CLI, OpenCode, Cursor, and other MCP clients use to understand large codebases cheaply and quickly.
