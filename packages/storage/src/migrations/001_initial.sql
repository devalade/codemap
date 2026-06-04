CREATE TABLE IF NOT EXISTS schema_migrations (
  version     INTEGER PRIMARY KEY,
  applied_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workspaces (
  id              TEXT PRIMARY KEY,
  root_path       TEXT NOT NULL UNIQUE,
  name            TEXT,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  index_version   INTEGER NOT NULL DEFAULT 1,
  last_full_scan_at TEXT,
  status          TEXT NOT NULL DEFAULT 'idle'
);

CREATE TABLE IF NOT EXISTS files (
  id              TEXT PRIMARY KEY,
  workspace_id    TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  path            TEXT NOT NULL,
  language        TEXT,
  content_hash    TEXT NOT NULL,
  size_bytes      INTEGER NOT NULL,
  mtime_ns        INTEGER NOT NULL,
  indexed_at      TEXT,
  analysis_status TEXT NOT NULL DEFAULT 'pending',
  analysis_error  TEXT,
  UNIQUE (workspace_id, path)
);

CREATE INDEX IF NOT EXISTS idx_files_workspace ON files(workspace_id);
CREATE INDEX IF NOT EXISTS idx_files_hash ON files(workspace_id, content_hash);
CREATE INDEX IF NOT EXISTS idx_files_status ON files(workspace_id, analysis_status);

CREATE TABLE IF NOT EXISTS symbols (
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
  content_hash    TEXT,
  metadata_json   TEXT
);

CREATE INDEX IF NOT EXISTS idx_symbols_file ON symbols(file_id);
CREATE INDEX IF NOT EXISTS idx_symbols_name ON symbols(workspace_id, name);
CREATE INDEX IF NOT EXISTS idx_symbols_qname ON symbols(workspace_id, qualified_name);

CREATE TABLE IF NOT EXISTS index_jobs (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL,
  job_type      TEXT NOT NULL,
  payload_json  TEXT,
  status        TEXT NOT NULL,
  priority      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  started_at    TEXT,
  finished_at   TEXT,
  error         TEXT
);
