# Changelog

## Unreleased

Upgrading: apply migration 0005 **before** deploying the new code. To use the filters,
also create the Vectorize metadata indexes for `person` and `date` (see the README) before
saving memories that have them: the index leaves out vectors written earlier. If you go back
to 0.2.0 after saving lessons, its `recall` will return them as ordinary memories.

### Added

- Lessons per tool: `rememberLesson` and `lessons`, the newest three for each tool, never
  part of `recall`.
- `person` and `date` on a memory, and `recall` filters that apply only when the value is
  exactly one the app passes as known.

### Changed

- A `Memory` now has `tool`, `person` and `date` (null when unset).
- The same words about a different person or date are a separate memory.

## 0.2.0

Upgrading: apply migrations 0002 to 0004 **before** deploying the new code
(`npx wrangler d1 migrations apply <database> --remote`). They only add. 0004 indexes every
existing memory, so on a large database run it when writes are quiet. Deleting from the new
keyword indexes uses FTS5 secure-delete, so a copy of the database needs SQLite 3.42 or
later to be written to.

### Fixed

- `recall` failed on a query longer than 48 bytes (D1's limit on `LIKE` patterns) and when its
  searches returned more than 98 different memories (D1's limit on bound parameters).
- A memory from outside content could replace what the person had said on the same topic.
- `forget` left every earlier version of a memory in the database.
- A vector delete that failed was never retried.
- Hindi, Bengali and other words with combining marks were split apart or dropped from
  keyword search.
- A long memory could be cut through the middle of an emoji.
- A git install could not be imported from Node or typechecked: the package now ships the
  built `dist/`, and its `migrations/`.

### Added

- `rememberEarlier` for facts read from old messages: it doesn't replace newer ones or
  bring back forgotten ones.
- Keyword search covers the topic and matches English plurals and verb forms.
- A fact saved twice is shown once in `recall` (`mergeDuplicates`).
- Secrets, hidden characters and obvious injected instructions are refused in `agent` and
  `outside` memories (`scan`, `scanText`, `MemoryRefused`).

### Changed

- **`remember` can now throw `MemoryRefused`** for `agent` and `outside` sources.
- Topics are compared without case or punctuation: `Home-City` and `home city` are both
  `home_city`. A topic stored by 0.1.0 with punctuation in it (`home-city`) no longer
  matches a new one; rename those rows if you have any.
- `deleteAll` leaves no row. Pass `{ blockRestore: true }` to keep one marker (owner and
  time) that stops `rememberEarlier` restoring older facts.
- `deleteAll` no longer throws when the vector index is down; the deletes are queued for
  `sync`.

## 0.1.0

First release.
