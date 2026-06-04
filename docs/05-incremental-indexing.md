# Incremental Indexing Strategy

## Objectives

- Re-analyze **only affected files** and their dependency closure when possible.
- Keep symbol graph, references, and dependency edges consistent.
- Avoid full-repo scans except on initial open or explicit rebuild.
- Complete typical single-file update in **< 500 ms** for medium TS files (warm language server).

## Triggers

| Trigger | Action |
|---------|--------|
| File created / modified / deleted | Enqueue `file` job |
| Git checkout / merge (optional hook) | Mark workspace `stale`, enqueue closure scan |
| Config change (`tsconfig`, `go.mod`) | Enqueue `project` job |
| Manual `codemap index` | `full` or `incremental` based on flags |
| MCP tool detects stale metadata | Background refresh + return cached |

## Pipeline stages

```mermaid
stateDiagram-v2
  [*] --> Debounce
  Debounce --> Coalesce
  Coalesce --> Plan
  Plan --> Analyze
  Analyze --> Merge
  Merge --> GraphUpdate
  GraphUpdate --> [*]
```

### 1. Debounce (50–300 ms configurable)

Collapse rapid saves (format-on-save, multi-tab). Key: `(workspace_id, path)`.

### 2. Coalesce

Merge duplicate paths; if delete + recreate, treat as modify.

### 3. Plan (impact analysis)

Given changed file set `Δ`:

```
closure(Δ) = Δ ∪ importers(Δ) ∪ reexport_chain(Δ)
```

- **Imports-only languages / partial adapter:** re-analyze `Δ` only.
- **TypeScript with project service:** add files that **import** changed modules (query `file_dependencies` reverse edges).
- **Go:** invalidate package ID; expand to all files in same package.
- Cap closure size (default **64 files**); overflow → mark workspace `stale` and schedule background full incremental.

### 4. Analyze

For each file in planned set:

1. Compute `content_hash`; skip if hash unchanged and `analysis_status = ok`.
2. Run adapter `analyzeFile`.
3. On delete: tombstone remove file row and cascade edges.

### 5. Merge (per file transaction)

```sql
BEGIN;
  DELETE FROM symbols WHERE file_id = ?;
  DELETE FROM references WHERE from_file_id = ? OR to_symbol_id IN (...);
  DELETE FROM call_edges WHERE file_id = ?;
  DELETE FROM imports WHERE file_id = ?;
  -- insert new normalized rows
  UPDATE files SET content_hash = ?, indexed_at = ?, analysis_status = 'ok';
COMMIT;
```

### 6. Graph update

- Rebuild `workspace_edges` slice for touched `file_id` nodes only.
- Invalidate in-memory adjacency cache keys `workspace_id:file_id`.
- Agent summaries remain in `summaries`; reads expose `stale: true` when `content_hash` ≠ current symbol anchor (agent may call `set_symbol_summary` to refresh).

## Initial index (cold start)

1. Walk filesystem with gitignore rules.
2. Insert all `files` as `pending`.
3. Priority queue: entrypoints first (`main`, `index`, routes), then BFS by import graph.
4. Progress reported in `workspaces.status` and CLI/MCP.

## Concurrency model

- **One writer per workspace DB** (file lock `.codemap/lock`).
- Multiple readers during MCP queries (SQLite WAL).
- Adapter pool: max **2 concurrent** language server analyses per workspace to limit RAM.

## Ordering and priorities

| Priority | Job type |
|----------|----------|
| 10 | User-triggered `get_task_context` blocking refresh |
| 5 | MCP explicit `refresh` |
| 3 | FS change on open editor path (if known via LSP bridge Phase 2) |
| 1 | Background FS changes |
| 0 | Full scan chunks |

## Failure recovery

- **Partial failure:** file stays `analysis_error`; graph retains last good snapshot for that file with `stale_file: true` in MCP responses.
- **Crash mid-transaction:** WAL rollback; job retried.
- **Schema migration:** block indexer; run migrations; resume.

## Ignore rules

Load order: `.codemapignore` > `.gitignore` > defaults (`node_modules`, `dist`, `.git`, vendor).

## Metrics (observability)

Per workspace counters:

- `files_indexed`, `files_pending`, `avg_analyze_ms`, `queue_depth`, `last_incremental_at`

Exposed via `codemap status --json` and MCP `codemap_status` tool.

## Config knobs (`codemap.config.toml`)

```toml
[index]
debounce_ms = 150
max_closure_files = 64
batch_size = 16
skip_unchanged_hash = true

[watch]
enabled = true
poll_interval_ms = 0  # 0 = native watcher only
```

## Comparison: full vs incremental

| Aspect | Full | Incremental |
|--------|------|-------------|
| When | First open, rebuild flag | Normal saves |
| Files touched | All | Δ + closure |
| Summaries | Bulk invalidate | Per changed symbol |
| Duration | Minutes on large repo | Sub-second to seconds |
