CREATE TABLE IF NOT EXISTS summaries (
  symbol_id       TEXT PRIMARY KEY REFERENCES symbols(id) ON DELETE CASCADE,
  summary_text    TEXT NOT NULL,
  content_hash    TEXT,
  source          TEXT NOT NULL DEFAULT 'agent',
  updated_at      TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_summaries_hash ON summaries(content_hash);
