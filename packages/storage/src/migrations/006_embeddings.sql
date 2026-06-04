CREATE TABLE IF NOT EXISTS symbol_embeddings (
  symbol_id     TEXT NOT NULL PRIMARY KEY REFERENCES symbols(id) ON DELETE CASCADE,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  model         TEXT NOT NULL,
  dims          INTEGER NOT NULL,
  vector        BLOB NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_symbol_embeddings_ws ON symbol_embeddings(workspace_id);
