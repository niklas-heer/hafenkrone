-- Preserve public access on rollout. Only the designated owner can close it.
CREATE TABLE admission (
  slot INTEGER PRIMARY KEY CHECK (slot = 1),
  closed INTEGER NOT NULL CHECK (closed IN (0,1))
);
INSERT INTO admission VALUES (1, 0);
CREATE TABLE invitations (
  id TEXT PRIMARY KEY NOT NULL,
  label TEXT NOT NULL,
  code_hash TEXT UNIQUE,
  guest_hash TEXT UNIQUE,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  redeemed INTEGER,
  revoked INTEGER,
  registered INTEGER,
  user_id TEXT UNIQUE REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX invitations_created ON invitations(created);
