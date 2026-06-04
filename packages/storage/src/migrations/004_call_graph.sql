CREATE TABLE IF NOT EXISTS call_edges (
  id                TEXT PRIMARY KEY,
  workspace_id      TEXT NOT NULL,
  caller_symbol_id  TEXT NOT NULL REFERENCES symbols(id) ON DELETE CASCADE,
  callee_symbol_id  TEXT REFERENCES symbols(id) ON DELETE SET NULL,
  callee_name       TEXT NOT NULL,
  file_id           TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  start_line        INTEGER NOT NULL,
  start_col         INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_calls_caller ON call_edges(caller_symbol_id);
CREATE INDEX IF NOT EXISTS idx_calls_callee ON call_edges(callee_symbol_id);

CREATE TABLE IF NOT EXISTS symbol_relations (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL,
  from_symbol_id  TEXT NOT NULL REFERENCES symbols(id) ON DELETE CASCADE,
  to_symbol_id    TEXT NOT NULL REFERENCES symbols(id) ON DELETE CASCADE,
  kind            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_symrel_from ON symbol_relations(from_symbol_id);
CREATE INDEX IF NOT EXISTS idx_symrel_to ON symbol_relations(to_symbol_id);
CREATE INDEX IF NOT EXISTS idx_symrel_kind ON symbol_relations(workspace_id, kind);
