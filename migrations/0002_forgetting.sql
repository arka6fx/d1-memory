-- Vectors waiting to be deleted: written in the same transaction as the rows go, and
-- cleared once the index has taken the delete. Without it, a failed delete loses the id.
CREATE TABLE IF NOT EXISTS memory_vector_deletes (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- To walk from a memory to the ones it replaced.
CREATE INDEX IF NOT EXISTS memories_replaced_by ON memories (replaced_by)
  WHERE replaced_by IS NOT NULL;

-- A deleted memory's words leave the keyword index at once, not at some later merge.
INSERT INTO memories_fts (memories_fts, rank) VALUES ('secure-delete', 1);
