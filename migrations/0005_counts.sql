-- Anonymous daily totals for the Hafenamt. One row adds up page loads and holds no identifier.
CREATE TABLE play_counts (
  day TEXT NOT NULL,                      -- UTC YYYY-MM-DD
  action TEXT NOT NULL,                   -- a name from src/site-events.ts
  who TEXT NOT NULL CHECK (who IN ('guest', 'captain', 'owner', 'unknown')),
  hits INTEGER NOT NULL,
  PRIMARY KEY (day, action, who)
) WITHOUT ROWID;
