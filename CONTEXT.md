# CodeMap — Project Context

## What this is

**CodeMap MCP** is a local-first context engine for AI coding agents. It indexes repositories into a **Turso / libSQL** knowledge graph and exposes MCP tools so agents retrieve **task-relevant** files and symbols instead of reading entire trees.

CodeMap does **not** edit code. The repository remains the source of truth.

## Problem we solve

Agents waste tokens re-reading files, rediscovering structure, and losing cross-task context. CodeMap provides structured queries: symbols, references, call graph, dependencies, and **`get_task_context(task)`** as the primary entry point.

## Architecture (one paragraph)

Filesystem → debounced watcher → indexer orchestrator → **language adapters** (native tooling per language) → normalized facts → **Turso (libSQL)** → graph engine + context composer → **MCP server** / CLI → agents.

## Key documents

| Topic | Path |
|-------|------|
| System design | [docs/01-architecture.md](docs/01-architecture.md) |
| Schema | [docs/02-database-schema.md](docs/02-database-schema.md) |
| MCP tools | [docs/03-mcp-tools.md](docs/03-mcp-tools.md) |
| Adapters | [docs/04-language-adapters.md](docs/04-language-adapters.md) |
| Incremental index | [docs/05-incremental-indexing.md](docs/05-incremental-indexing.md) |
| Dependency graph | [docs/06-dependency-graph.md](docs/06-dependency-graph.md) |
| Task context algorithm | [docs/07-task-context.md](docs/07-task-context.md) |
| Internal API | [docs/08-api-design.md](docs/08-api-design.md) |
| CLI | [docs/09-cli-design.md](docs/09-cli-design.md) |
| MVP roadmap | [docs/10-mvp-roadmap.md](docs/10-mvp-roadmap.md) |
| Agent summaries ADR | [docs/adr/005-agent-summaries.md](docs/adr/005-agent-summaries.md) |

## Normalized facts (adapter contract)

All languages emit: **Symbol**, **Definition**, **Reference**, **Import**, **Export**, **CallEdge**, **DependencyEdge**.

## MVP scope

- Runtime: TypeScript / Node 22+
- DB: Turso / libSQL via `@libsql/client` (local `file:` or remote `libsql://`)
- First adapter: TypeScript (Compiler API)
- MCP: `get_task_context` + core navigation tools
- Python: Pyright LSP for symbols, AST for imports; Go: go/packages when toolchain present; multi-workspace daemon + Unix socket RPC
- **Agent-written summaries** — agents persist notes via `set_symbol_summary`; CodeMap stores and returns them (never auto-generates text)

## Non-goals (MVP)

- CodeMap generating or calling LLMs for symbol summaries

Cloud index, editing source, replacing IDE LSP, semantic embeddings.

## Terminology

| Term | Meaning |
|------|---------|
| Workspace | One registered repo root + its `.codemap/index.db` |
| Adapter | Language-specific analyzer implementing normalized events |
| Closure | Files re-indexed when a dependency changes |
| Context pack | Bounded JSON returned by `get_task_context` |
