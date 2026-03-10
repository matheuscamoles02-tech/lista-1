DROP TABLE IF EXISTS groups;
DROP TABLE IF EXISTS settings;

CREATE TABLE groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  title TEXT,
  username TEXT,
  invite_link TEXT,
  joined_at INTEGER NOT NULL,
  status TEXT DEFAULT 'active', -- active, invalid, paused
  next_column_index INTEGER DEFAULT 1,
  failure_count INTEGER DEFAULT 0
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

-- Index for faster queries on status/joined_at
CREATE INDEX idx_groups_status_joined_at ON groups(status, joined_at);

CREATE TABLE IF NOT EXISTS pending_vips (
    user_id TEXT PRIMARY KEY,
    plan_days INTEGER,
    status TEXT DEFAULT 'pending', -- pending, paid, completed
    external_id TEXT, -- SyncPay Transaction ID
    pix_code TEXT, -- Copy-Paste Code
    created_at INTEGER
);
