CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('improvement', 'complaint')),
  subject TEXT NOT NULL CHECK (length(subject) BETWEEN 3 AND 120),
  message TEXT NOT NULL CHECK (length(message) BETWEEN 10 AND 3000),
  email TEXT NOT NULL DEFAULT '' CHECK (length(email) <= 254),
  language TEXT NOT NULL CHECK (language IN ('eu', 'es')),
  fingerprint TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS feedback_created_at ON feedback(created_at DESC);

CREATE TABLE IF NOT EXISTS feedback_rate_limits (
  bucket TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (bucket, window_start)
);
