CREATE VIRTUAL TABLE IF NOT EXISTS symbol_fts USING fts5(
  symbol_id UNINDEXED,
  qualified_name,
  name,
  signature
);
