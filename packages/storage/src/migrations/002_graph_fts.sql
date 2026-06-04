CREATE TABLE IF NOT EXISTS imports (
  id                TEXT PRIMARY KEY,
  file_id           TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  module_specifier  TEXT NOT NULL,
  resolved_file_id  TEXT REFERENCES files(id) ON DELETE SET NULL,
  start_line        INTEGER NOT NULL DEFAULT 0,
  start_col         INTEGER NOT NULL DEFAULT 0,
  named_bindings_json TEXT,
  is_type_only      INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_imports_file ON imports(file_id);
CREATE INDEX IF NOT EXISTS idx_imports_resolved ON imports(resolved_file_id);

CREATE TABLE IF NOT EXISTS file_dependencies (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  from_file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  to_file_id   TEXT REFERENCES files(id) ON DELETE SET NULL,
  to_module    TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'import'
);

CREATE INDEX IF NOT EXISTS idx_fdep_from ON file_dependencies(from_file_id);
CREATE INDEX IF NOT EXISTS idx_fdep_to ON file_dependencies(to_file_id);

