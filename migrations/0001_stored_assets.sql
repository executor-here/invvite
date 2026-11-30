-- Invvite Cloudflare D1 binary asset vault (chunked <= 512KB per row to stay well under D1's 2MB row limit)
CREATE TABLE IF NOT EXISTS stored_assets (
  key TEXT PRIMARY KEY NOT NULL,
  content_type TEXT NOT NULL,
  byte_length INTEGER NOT NULL,
  chunk_count INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS stored_assets_created_at_idx ON stored_assets(created_at);

CREATE TABLE IF NOT EXISTS stored_asset_chunks (
  key TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (key, chunk_index),
  FOREIGN KEY (key) REFERENCES stored_assets(key) ON DELETE CASCADE
);
