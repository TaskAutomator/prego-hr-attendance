CREATE TABLE IF NOT EXISTS users (
  username_key TEXT PRIMARY KEY,
  display_username TEXT NOT NULL,
  employee_label TEXT NOT NULL DEFAULT '',
  kdf_salt TEXT NOT NULL,
  kdf_iterations INTEGER NOT NULL DEFAULT 210000,
  server_salt TEXT NOT NULL,
  auth_hash TEXT NOT NULL,
  auto_lock_min INTEGER NOT NULL DEFAULT 15,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  lock_until INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vaults (
  username_key TEXT PRIMARY KEY REFERENCES users(username_key) ON DELETE CASCADE,
  encrypted_config TEXT,
  encrypted_checkins TEXT,
  encrypted_range TEXT,
  encrypted_timeline TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
