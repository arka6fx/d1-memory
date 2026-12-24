-- A lesson about a tool or app: its key ("calendar"). NULL: an ordinary memory.
ALTER TABLE memories ADD COLUMN lesson_for TEXT;
-- Who and which day a memory is about, for recall's filters.
ALTER TABLE memories ADD COLUMN person TEXT;
ALTER TABLE memories ADD COLUMN about_date TEXT;

CREATE INDEX IF NOT EXISTS memories_lessons ON memories (owner, lesson_for)
  WHERE lesson_for IS NOT NULL;
