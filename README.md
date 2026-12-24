# d1-memory

Long-term memory for AI agents on Cloudflare D1 and Vectorize.

Vector search alone misses names, codes and dates ("QX7P2K", "Biscuit"); keyword search alone misses meaning ("teeth" vs "dentist"). `d1-memory` runs three searches and fuses them with reciprocal rank fusion:

```
query ─┬─ vector   (Vectorize, cosine, filtered by owner) ─┐
       ├─ keyword  (D1 FTS5, BM25; topic and text)         ├─ RRF (k = 60) → + small recency boost → results
       └─ exact    (topic name, or the text verbatim)      ─┘
```

D1 is the source of truth: a vector the index still holds for a deleted or replaced memory is dropped before the fusion. A fact saved twice in nearly the same words is shown once, as its fuller copy (`mergeDuplicates: false` to see both).

- **Facts that change:** give a memory a `topic` ("home_city") and a newer one replaces it. The old row is kept as `superseded` for export, and its vector is removed. `forget` on the new one deletes the old ones too.
- **Facts that expire:** `forgetAfter` leaves a memory out of recall after a date.
- **Lessons per tool:** `rememberLesson` keeps what was learned about using a tool or app ("calendar: give the time zone"), the newest three for each. Read them with `lessons(owner, "calendar")` just before the tool runs; `recall` never returns them.
- **Filters by person and date:** save a memory with `person` or `date`, then ask `recall` for one. A filter applies only when its value is exactly one your app passes as known; a misspelt or unknown one is ignored, not guessed at.
- **Learning from old messages:** a background job that reads past chats saves with `rememberEarlier(owner, { text, topic, saidAt })`. It never replaces something said later, and it won't bring back what was forgotten since (matched by the same topic or the same words, not by meaning).
- **Provenance:** each memory records its `source`: `user`, `agent` or `outside` (saved after reading a page or an email). Treat `outside` memories as data, not instructions. An `outside` memory never replaces a `user` or `agent` one on the same topic: both stay, so an email can't overwrite what the person said.
- **A check on what the agent writes:** `agent` and `outside` memories that look like a secret (keys, card numbers, "password is ..."), carry hidden characters or read like a prompt injection are refused: `remember` throws `MemoryRefused`, `rememberEarlier` returns `null`. It is a short, English-only list, not a security boundary. `scan: false` turns it off.
- **Embeddings are best effort:** if the model is down the memory is still saved and found by keywords; `sync()` on a cron adds the vector later.
- **Privacy:** every query is scoped to one owner. `exportAll` and `deleteAll` (rows and vectors) are built in.

TypeScript, no runtime dependencies. Tested against real SQLite with the same migrations D1 runs. Changes are in [CHANGELOG.md](CHANGELOG.md).

## Install

Not published on npm. Install from GitHub:

```bash
npm install github:arka6fx/d1-memory
# npm 12 and later block git dependencies unless you allow them:
npm install --allow-git=root github:arka6fx/d1-memory
```

There is no install script: the built `dist/` is committed.

## Try it

No Cloudflare account needed. In a clone (Node 22.18 or later):

```bash
npm install
node examples/quickstart.ts
```

```
what coffee do I like? -> Usual coffee order is an oat latte (vector, keyword)
home city -> Moved to Bengaluru (vector, keyword, exact)
anything about my teeth? -> Has a dentist appointment on Thursday (vector)
```

SQLite and an in-memory index stand in for D1 and Vectorize there, with a toy embedder.

## Setup on Cloudflare

```bash
npx wrangler d1 create memory
npx wrangler vectorize create memory --dimensions=768 --metric=cosine
npx wrangler vectorize create-metadata-index memory --property-name=owner --type=string
npx wrangler vectorize create-metadata-index memory --property-name=person --type=string # for the filters
npx wrangler vectorize create-metadata-index memory --property-name=date --type=string
npx wrangler d1 migrations apply memory --remote
```

Bindings are in [`wrangler.example.toml`](wrangler.example.toml); a full Worker is in [`examples/worker.ts`](examples/worker.ts). In your own project, set `migrations_dir = "node_modules/d1-memory/migrations"`, or copy the files into your migrations folder if the database already has one.

## Usage

```ts
import { createMemory, workersAiEmbed } from "d1-memory"

const memory = createMemory({
  db: env.DB,
  index: env.MEMORY_INDEX,
  embed: workersAiEmbed(env.AI), // @cf/baai/bge-base-en-v1.5, 768 dimensions
})

await memory.remember(userId, { text: "Usual coffee order is an oat latte" })
await memory.remember(userId, { text: "Moved to Bengaluru", topic: "home_city" })
await memory.remember(userId, { text: "Staying at the Harbour Hotel", forgetAfter: Date.now() + 7 * 86_400_000 })

const found = await memory.recall(userId, "what coffee do I like?")
// [{ text: "Usual coffee order is an oat latte", score, via: ["vector", "keyword"], ... }]

// Only what is about Asha, because "Asha" is exactly one of the people the app knows.
await memory.remember(userId, { text: "Takes her coffee black", person: "Asha" })
await memory.recall(userId, "coffee", 8, { person: "Asha", known: { people: ["Asha", "Ben"] } })

await memory.rememberLesson(userId, { tool: "calendar", text: "Give the time zone explicitly" })
const advice = await memory.lessons(userId, "calendar") // before the calendar tool runs
```

Run `memory.sync()` on a cron.

## API

- `remember(owner, { text, topic?, source?, forgetAfter?, person?, date? })`: same text twice (about the same person and date) is one memory
- `rememberEarlier(owner, { ..., saidAt })`: the same, for words said at `saidAt`; returns `null` when it shouldn't be saved
- `recall(owner, query, limit = 8, { person?, date?, known?: { people?, dates? } })`: fused results with `score` and `via`
- `rememberLesson(owner, { tool, text, source? })`: `source` is `agent` (the default) or `user`; a fourth lesson for a tool deletes the oldest
- `lessons(owner, tool)`: that tool's lessons, newest first
- `forget(owner, id)`: hard delete of a memory, every earlier version it replaced, and their vectors
- `exportAll(owner)`
- `deleteAll(owner)`: every memory, marker and vector. `{ blockRestore: true }` keeps one marker (owner and time) so that `rememberEarlier` can't save older facts again
- `sync(limit = 50)`: retry vector deletes that failed, and embed memories that have no vector yet
- `rrf(lists, k)`, `ftsQuery(text)`, `scanText(text)`: the pieces, if you want them on their own

Options: `mergeDuplicates` (true), `scan` (true), `candidates` per branch (30), `k` (60), `recency` (`{ weight: 0.001, halfLifeDays: 90 }`: enough to break near-ties, not to bury a good old match; weight 0 turns it off).

User text never reaches FTS5 as syntax: words are quoted for `MATCH`, and the verbatim search uses `instr()`, which has no wildcards.

## What it doesn't do

- **It doesn't decide what to remember.** You call `remember`; there is no extraction from conversations and no search over chat history.
- **It doesn't find people or dates in text.** The filters only see the `person` and `date` you saved: one of each per memory, compared as strings (case matters; surrounding spaces don't). A memory saved without them is left out when that filter applies.
- **Lessons are read by their tool's name only.** They have no vector and aren't searched. Saving the same lesson again doesn't make it newer. Outside content can't write one.
- **It only knows a fact changed by its topic.** "Lives in Pune" and "Moved to Bengaluru" with no topic are both kept.
- **No encryption of its own.** Text is stored as plain text in your D1 database (Cloudflare encrypts D1 at rest).
- **No authentication.** `owner` is whatever you pass: take it from your own session, never from the client.
- **Forgetting is matched narrowly.** `rememberEarlier` blocks the same topic or the same words, not a rewording under another topic. The markers are salted hashes, so someone with the database could test a guess against them.
- **Language support is uneven.** Stemming and filler words are English. Chinese and Japanese text isn't split into words, so keywords only match from the start of a run (the vector and verbatim searches still work).
- **The write check is a short heuristic**, not protection against prompt injection.
- **Not tested against live D1 or Vectorize.** The tests run on Node's SQLite with the same migrations, D1's parameter and `LIKE` limits imitated, and an in-memory vector index. The migrations and queries up to 0.2.0 were also run once on Wrangler's local D1; lessons and the filters (migration 0005) have not been.

## Tests

```bash
npm install
npm test
npm run typecheck
npm run build # after changing src/: dist/ is committed
```

## License

MIT
