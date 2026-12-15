-- Each opt-in applies to one browser profile and one guest or account slot.
CREATE TABLE recorders (
  digest TEXT PRIMARY KEY NOT NULL,
  alias TEXT NOT NULL UNIQUE,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  worlds INTEGER NOT NULL CHECK (worlds IN (0,1)),
  touched INTEGER NOT NULL
);
CREATE INDEX recorders_user ON recorders(user_id);
CREATE INDEX recorders_age ON recorders(touched);
CREATE TABLE play_sessions (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL REFERENCES recorders(digest) ON DELETE CASCADE,
  started INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  stats TEXT NOT NULL
);
CREATE INDEX play_sessions_owner ON play_sessions(owner,updated);
CREATE INDEX play_sessions_age ON play_sessions(updated);
CREATE TABLE play_packets (
  session TEXT NOT NULL REFERENCES play_sessions(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  size INTEGER NOT NULL,
  events TEXT NOT NULL,
  PRIMARY KEY(session,seq)
);
-- One current example per recorder. Never read or overwrite the cloud save.
CREATE TABLE play_worlds (
  owner TEXT PRIMARY KEY NOT NULL REFERENCES recorders(digest) ON DELETE CASCADE,
  session TEXT NOT NULL REFERENCES play_sessions(id) ON DELETE CASCADE,
  updated INTEGER NOT NULL,
  archive TEXT NOT NULL
);
CREATE INDEX play_worlds_age ON play_worlds(updated);
