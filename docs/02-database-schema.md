# Database Schema

**Turso / libSQL** via `@libsql/client`. Default deployment uses a local `file:.codemap/index.db`; production may use remote `libsql://` URLs or embedded replicas with sync. Schema version tracked in `schema_migrations`. All timestamps ISO-8601 UTC.

## Entity relationship (conceptual)

```mermaid
erDiagram
  workspaces ||--o{ files : contains
  files ||--o{ symbols : defines
  symbols ||--o{ symbol_definitions : has
  symbols ||--o{ references : targeted_by
  files ||--o{ imports : has
  symbols ||--o{ exports : exposes
  symbols ||--o{ call_edges : caller
  symbols ||--o{ call_edges : callee
  files ||--o{ file_dependencies : from
  files ||--o{ file_dependencies : to
  symbols ||--o| summaries : optional
```

## Core tables

### `workspaces`

```sql
CREATE TABLE workspaces (
  id            TEXT PRIMARY KEY,  -- uuid
  root_path     TEXT NOT NULL UNIQUE,
  name          TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  index_version INTEGER NOT NULL DEFAULT 1,
  last_full_scan_at TEXT,
  status        TEXT NOT NULL DEFAULT 'idle'  -- idle | indexing | stale | error
);
```

### `files`

```sql
CREATE TABLE files (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  path            TEXT NOT NULL,          -- posix-relative to root
  language        TEXT,
  content_hash    TEXT NOT NULL,          -- blake3 hex
  size_bytes      INTEGER NOT NULL,
  mtime_ns        INTEGER NOT NULL,
  indexed_at      TEXT,
  analysis_status TEXT NOT NULL DEFAULT 'pending',  -- pending | ok | error | skipped
  analysis_error  TEXT,
  UNIQUE (workspace_id, path)
);

CREATE INDEX idx_files_workspace ON files(workspace_id);
CREATE INDEX idx_files_hash ON files(workspace_id, content_hash);
CREATE INDEX idx_files_status ON files(workspace_id, analysis_status);
```

### `symbols`

```sql
CREATE TABLE symbols (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  file_id         TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL,
  name            TEXT NOT NULL,
  qualified_name  TEXT NOT NULL,
  start_line      INTEGER NOT NULL,
  start_col       INTEGER NOT NULL,
  end_line        INTEGER NOT NULL,
  end_col         INTEGER NOT NULL,
  start_byte      INTEGER,
  end_byte        INTEGER,
  signature       TEXT,
  visibility      TEXT,
  content_hash    TEXT,                   -- hash of symbol source slice
  metadata_json   TEXT
);

CREATE INDEX idx_symbols_file ON symbols(file_id);
CREATE INDEX idx_symbols_name ON symbols(workspace_id, name);
CREATE INDEX idx_symbols_qname ON symbols(workspace_id, qualified_name);
CREATE INDEX idx_symbols_kind ON symbols(workspace_id, kind);
```

### `symbol_aliases` (ID stability on refactor)

```sql
CREATE TABLE symbol_aliases (
  old_symbol_id TEXT NOT NULL,
  new_symbol_id TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  PRIMARY KEY (old_symbol_id, new_symbol_id)
);
```

### `definitions`

```sql
CREATE TABLE definitions (
  symbol_id   TEXT PRIMARY KEY REFERENCES symbols(id) ON DELETE CASCADE,
  file_id     TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  start_line  INTEGER NOT NULL,
  start_col   INTEGER NOT NULL,
  end_line    INTEGER NOT NULL,
  end_col     INTEGER NOT NULL,
  is_alias    INTEGER NOT NULL DEFAULT 0
);
```

### `references`

```sql
CREATE TABLE references (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL,
  to_symbol_id    TEXT NOT NULL REFERENCES symbols(id) ON DELETE CASCADE,
  from_file_id    TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  from_symbol_id  TEXT REFERENCES symbols(id) ON DELETE SET NULL,
  start_line      INTEGER NOT NULL,
  start_col       INTEGER NOT NULL,
  end_line        INTEGER NOT NULL,
  end_col         INTEGER NOT NULL,
  kind            TEXT NOT NULL
);

CREATE INDEX idx_refs_to_symbol ON references(to_symbol_id);
CREATE INDEX idx_refs_from_file ON references(from_file_id);
CREATE INDEX idx_refs_from_symbol ON references(from_symbol_id);
```

### `imports`

```sql
CREATE TABLE imports (
  id                TEXT PRIMARY KEY,
  file_id           TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  module_specifier  TEXT NOT NULL,
  resolved_file_id  TEXT REFERENCES files(id) ON DELETE SET NULL,
  start_line        INTEGER NOT NULL,
  start_col         INTEGER NOT NULL,
  named_bindings_json TEXT,  -- ["foo","bar"] or null
  is_type_only      INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_imports_file ON imports(file_id);
CREATE INDEX idx_imports_resolved ON imports(resolved_file_id);
```

### `exports`

```sql
CREATE TABLE exports (
  id           TEXT PRIMARY KEY,
  file_id      TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  symbol_id    TEXT NOT NULL REFERENCES symbols(id) ON DELETE CASCADE,
  export_name  TEXT NOT NULL,
  is_reexport  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_exports_symbol ON exports(symbol_id);
CREATE INDEX idx_exports_file ON exports(file_id);
```

### `call_edges`

```sql
CREATE TABLE call_edges (
  id                TEXT PRIMARY KEY,
  workspace_id      TEXT NOT NULL,
  caller_symbol_id  TEXT NOT NULL REFERENCES symbols(id) ON DELETE CASCADE,
  callee_symbol_id  TEXT REFERENCES symbols(id) ON DELETE SET NULL,
  callee_name       TEXT NOT NULL,
  file_id           TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  start_line        INTEGER NOT NULL,
  start_col         INTEGER NOT NULL
);

CREATE INDEX idx_calls_caller ON call_edges(caller_symbol_id);
CREATE INDEX idx_calls_callee ON call_edges(callee_symbol_id);
CREATE INDEX idx_calls_name ON call_edges(workspace_id, callee_name);
```

### `file_dependencies`

```sql
CREATE TABLE file_dependencies (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  from_file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  to_file_id   TEXT REFERENCES files(id) ON DELETE SET NULL,
  to_module    TEXT NOT NULL,
  kind         TEXT NOT NULL
);

CREATE INDEX idx_fdep_from ON file_dependencies(from_file_id);
CREATE INDEX idx_fdep_to ON file_dependencies(to_file_id);
```

### `workspace_edges` (optional materialized module graph)

```sql
CREATE TABLE workspace_edges (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  from_node    TEXT NOT NULL,  -- file_id or module key
  to_node      TEXT NOT NULL,
  edge_type    TEXT NOT NULL,
  weight       REAL NOT NULL DEFAULT 1.0
);

CREATE INDEX idx_ws_edges_from ON workspace_edges(workspace_id, from_node);
CREATE INDEX idx_ws_edges_to ON workspace_edges(workspace_id, to_node);
```

## Agent-written summaries

CodeMap **does not** generate summary text. The coding agent writes summaries after reading source; MCP `set_symbol_summary` persists them here for reuse across sessions.

```sql
CREATE TABLE summaries (
  symbol_id       TEXT PRIMARY KEY REFERENCES symbols(id) ON DELETE CASCADE,
  summary_text    TEXT NOT NULL,
  content_hash    TEXT,            -- anchor at write time; used for staleness detection
  source          TEXT NOT NULL DEFAULT 'agent',
  updated_at      TEXT NOT NULL
);

CREATE INDEX idx_summaries_hash ON summaries(content_hash);
```

| Column | Purpose |
|--------|---------|
| `content_hash` | Hash of symbol `content_hash` or definition source slice when the agent wrote the summary |
| `source` | Provenance label (default `agent`) |
| `updated_at` | ISO timestamp of last write |

On read, CodeMap compares `content_hash` to the current anchor and sets `stale: true` when they differ so the agent can refresh.

## Indexing metadata

```sql
CREATE TABLE index_jobs (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL,
  job_type      TEXT NOT NULL,  -- full | file | project | summary
  payload_json  TEXT,
  status        TEXT NOT NULL,  -- queued | running | done | failed
  priority      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  started_at    TEXT,
  finished_at   TEXT,
  error         TEXT
);

CREATE TABLE schema_migrations (
  version     INTEGER PRIMARY KEY,
  applied_at  TEXT NOT NULL
);
```

## FTS for lexical search (MVP)

```sql
CREATE VIRTUAL TABLE symbol_fts USING fts5(
  symbol_id UNINDEXED,
  qualified_name,
  name,
  signature,
  content='symbols',
  content_rowid='rowid'
);
```

Sync triggers maintain FTS on symbol insert/update/delete.

## Transaction boundaries

| Operation | Scope |
|-----------|--------|
| Single file re-index | DELETE symbols/edges for `file_id` → INSERT new facts → COMMIT |
| Batch of N files | One transaction per batch (N ≤ 32 default) |
| Full rebuild | DROP derived tables / truncate → scan → COMMIT per batch |

## Storage estimates

Rough guide: **~2–5 KB per symbol** with edges; 100k symbols ≈ 200–500 MB. Prune `analysis_error` files from hot paths; vacuum weekly via CLI.

## libSQL / Turso path (future)

Same schema; optional Turso sync includes `summaries` (agent notes) alongside index data—not required for MVP local-only stance.
