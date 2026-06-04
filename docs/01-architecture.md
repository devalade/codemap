# High-Level Architecture

## System context

```mermaid
flowchart TB
  subgraph repo [Repository - source of truth]
    SRC[Source files]
  end

  subgraph codemap [CodeMap - local process]
    W[File watcher]
    Q[Work queue]
    I[Indexer orchestrator]
    LA[Language adapters]
    DB[(SQLite / libSQL)]
    G[Graph engine]
    C[Context composer]
    MCP[MCP server]
    CLI[CLI]
  end

  subgraph agents [AI agents - unchanged workflow]
    CC[Claude Code]
    CX[Codex / Cursor]
    OC[OpenCode]
  end

  SRC --> W
  W --> Q
  Q --> I
  I --> LA
  LA --> DB
  DB --> G
  G --> C
  C --> MCP
  MCP --> CC
  MCP --> CX
  MCP --> OC
  CLI --> I
  CLI --> DB
```

## Component responsibilities

| Component | Responsibility |
|-----------|----------------|
| **Workspace registry** | Maps repo roots → index DB paths, config, adapter set |
| **File watcher** | Debounced FS events; respects `.gitignore` / `.codemapignore` |
| **Work queue** | Prioritized jobs: full scan, file patch, symbol repair |
| **Indexer orchestrator** | Schedules adapter runs, merges normalized facts, transactional writes |
| **Language adapters** | Pluggable analyzers (TS API, Pyright, gopls, etc.) → normalized schema |
| **Storage layer** | SQLite with WAL; migrations; content-addressed blobs for hashes |
| **Graph engine** | In-memory views + SQL traversals for refs, imports, calls, deps |
| **Context composer** | Ranks and packs symbols/files for token budgets |
| **MCP server** | stdio/HTTP transport; tool handlers; auth none (local) |
| **CLI** | `index`, `status`, `doctor`, `query` for humans and CI |

## Process model

**Single daemon per machine (recommended MVP):**

- One `codemapd` process holds watchers for all registered workspaces.
- Each workspace has an isolated DB file: `.codemap/index.db` (configurable).
- MCP server can be embedded in daemon or spawned per IDE session (stdio).

**Alternative (Phase 2):** library mode — embed indexer in IDE extension without daemon.

## Data flow: indexing

1. **Discover** files under root (git-aware ignore).
2. **Classify** by language / adapter affinity (extension, shebang, `package.json`, `go.mod`).
3. **Analyze** via adapter → stream of `NormalizedEvent` records.
4. **Upsert** files, symbols, edges in one transaction per file batch.
5. **Mark stale** agent-written summaries when symbol source anchor changes (read-time `stale` flag).

## Data flow: agent query

1. Agent calls `get_task_context(task)` (or granular tools).
2. MCP handler resolves workspace from env (`CODEMAP_WORKSPACE`) or tool arg.
3. **Context composer** runs retrieval pipeline (see [07-task-context.md](07-task-context.md)).
4. Response: structured JSON (files, snippets, graph slice, warnings)—not raw repo dump.

## Deployment topology

```
~/.codemap/
  config.toml          # global defaults
  daemon.sock          # optional IPC
  logs/

<repo>/.codemap/
  index.db             # workspace index
  meta.json            # schema version, last full scan
  lock                 # single-writer
```

## Technology choices (MVP)

| Layer | Choice | Rationale |
|-------|--------|-----------|
| Runtime | **TypeScript (Node 22+)** | MCP SDK maturity; TS adapter first-class |
| DB | **SQLite** (better-sqlite3 or libSQL) | Local, zero ops, portable |
| IPC | stdio MCP + optional Unix socket for CLI→daemon | Simple IDE integration |
| File watch | `@parcel/watcher` or `chokidar` | Cross-platform |
| Future indexer hot path | Rust sidecar (optional) | CPU-heavy repos |

## Security and trust boundary

- CodeMap runs with user permissions; reads repo only.
- No network egress required for core indexing.
- Agent-written summaries are stored locally; no LLM calls from CodeMap.
- MCP binds localhost only if HTTP transport is enabled.

## Failure modes

| Failure | Behavior |
|---------|----------|
| Adapter crash on one file | Log, mark file `analysis_error`, continue batch |
| Corrupt DB | `codemap doctor --rebuild` from repo |
| Stale index | `stale` flag on workspace; MCP tools return warning + best-effort data |
| Missing adapter for language | File indexed as opaque blob; structural edges from imports only (tree-sitter fallback Phase 2) |

## Extension points

- **Adapter plugin manifest** — versioned capability flags
- **Embedding provider** — Phase 3 semantic search
- **Summary store** — MCP write/read for agent-persisted symbol notes (implemented)
- **VCS hook** — optional post-commit incremental hint

## Non-goals (MVP)

- Editing or patching source files
- Replacing LSP in the IDE
- Cloud-hosted index
- Multi-repo federation (listed as future)
