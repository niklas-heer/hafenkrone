-- Provision the owner's existing passkey account out of band. Names are not unique.
CREATE TABLE harbor_admin (
  slot INTEGER PRIMARY KEY CHECK (slot = 1),
  user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE playtest (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  sharing INTEGER NOT NULL DEFAULT 0 CHECK(sharing IN (0,1)),
  feedback TEXT CHECK(length(feedback) <= 1000),
  feedback_at INTEGER
);

CREATE TABLE play_days (
  user_id TEXT NOT NULL REFERENCES playtest(user_id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  saves INTEGER NOT NULL,
  sample TEXT NOT NULL,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX play_days_age ON play_days(day);
CREATE INDEX users_by_age ON users(created_at, id);
