CREATE TABLE IF NOT EXISTS online_sessions (
  id TEXT NOT NULL PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('launcher', 'game')),
  expires INTEGER NOT NULL CHECK (expires > 0)
);
CREATE INDEX IF NOT EXISTS online_sessions_expires_status ON online_sessions (expires, status);
