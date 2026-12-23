-- The keyword index, again: the topic is searched too, English plurals and verb forms match
-- ("allergies" finds "allergy"), and combining marks stay inside words (Hindi, Bengali and
-- other scripts). memories_fts from 0001 is no longer read; it stays so that the previous
-- version of the code still works.
CREATE VIRTUAL TABLE IF NOT EXISTS memories_search USING fts5(
  topic,
  text,
  content = 'memories',
  content_rowid = 'rowid',
  tokenize = "porter unicode61 remove_diacritics 2 categories 'L* M* N* Co'"
);
INSERT INTO memories_search (memories_search, rank) VALUES ('secure-delete', 1);
INSERT INTO memories_search (memories_search) VALUES ('rebuild');

CREATE TRIGGER IF NOT EXISTS memories_search_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_search (rowid, topic, text) VALUES (new.rowid, new.topic, new.text);
END;
CREATE TRIGGER IF NOT EXISTS memories_search_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_search (memories_search, rowid, topic, text)
  VALUES ('delete', old.rowid, old.topic, old.text);
END;
CREATE TRIGGER IF NOT EXISTS memories_search_au AFTER UPDATE OF topic, text ON memories BEGIN
  INSERT INTO memories_search (memories_search, rowid, topic, text)
  VALUES ('delete', old.rowid, old.topic, old.text);
  INSERT INTO memories_search (rowid, topic, text) VALUES (new.rowid, new.topic, new.text);
END;
