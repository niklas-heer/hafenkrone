-- Passkey-only accounts with one private, versioned save archive per account.
-- No email or other personal data: a user is an opaque id plus a display name.

CREATE TABLE users (
  id TEXT PRIMARY KEY,                    -- base64url of 16 random bytes; doubles as the WebAuthn user handle
  name TEXT NOT NULL,                     -- display name, not unique
  created_at INTEGER NOT NULL             -- Unix ms
);

CREATE TABLE credentials (
  id TEXT PRIMARY KEY,                    -- base64url credential id
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,               -- base64url COSE public key
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT,                        -- JSON array or NULL
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX credentials_user ON credentials(user_id);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,            -- hex SHA-256 of the cookie token; the raw token is never stored
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_expiry ON sessions(expires_at);

-- Short-lived, single-use WebAuthn challenges, bound to a browser by a cookie token.
CREATE TABLE challenges (
  token_hash TEXT PRIMARY KEY,            -- hex SHA-256 of the challenge cookie token
  kind TEXT NOT NULL CHECK (kind IN ('register', 'login')),
  challenge TEXT NOT NULL,
  user_id TEXT,                           -- pending user id (register only)
  name TEXT,                              -- pending display name (register only)
  expires_at INTEGER NOT NULL
);
CREATE INDEX challenges_expiry ON challenges(expires_at);

CREATE TABLE archives (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  archive TEXT NOT NULL,                  -- opaque client JSON
  updated_at INTEGER NOT NULL
);

-- Fixed-window request counters; keys are hashes, never raw IP addresses.
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);
CREATE INDEX rate_limits_window ON rate_limits(window_start);
