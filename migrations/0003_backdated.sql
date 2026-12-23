-- When a memory's words were said, for one saved later from an old message. NULL: when saved.
ALTER TABLE memories ADD COLUMN said_at INTEGER;

-- What was forgotten, without the words: salted hashes, so that re-reading an older message
-- doesn't bring it back. All three of salt and the hashes NULL: everything was forgotten.
CREATE TABLE IF NOT EXISTS memory_forgotten (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  salt TEXT,
  topic_hash TEXT,
  text_hash TEXT,
  forgotten_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS memory_forgotten_owner ON memory_forgotten (owner, forgotten_at);
