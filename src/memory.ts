import { duplicatesOf } from "./duplicates.ts"
import { markAllForgotten, markForgotten, wasForgotten } from "./forgotten.ts"
import { rrf } from "./rrf.ts"
import { scanText, type ScanReason } from "./scan.ts"
import type { D1Like, Embed, Memory, MemorySource, Recalled, VectorIndex } from "./types.ts"

export type MemoryOptions = {
  db: D1Like
  index: VectorIndex
  embed: Embed
  /** Candidates each branch brings to the fusion. Default 30. */
  candidates?: number
  /** RRF constant. Default 60. */
  k?: number
  /**
   * A small boost for recent memories, added to the fused score: weight × 0.5^(age / half-life).
   * The default weight (0.001) is worth a few ranks, so it breaks near-ties without
   * burying an old memory that matches well. 0 turns it off.
   */
  recency?: { weight: number; halfLifeDays: number }
  /**
   * Show a fact saved twice in nearly the same words once, as its fuller copy. Default
   * true.
   */
  mergeDuplicates?: boolean
  /**
   * Refuse secrets, hidden characters and obvious instructions in memories whose source is
   * "agent" or "outside" (see scanText). What the person says is never checked. Default
   * true.
   */
  scan?: boolean
  now?: () => number
  newId?: () => string
}

export type RememberInput = {
  text: string
  /** A key for facts that replace each other: a new "home_city" supersedes the old one. */
  topic?: string
  source?: MemorySource
  /** Unix ms after which recall leaves it out. */
  forgetAfter?: number
}

export type EarlierInput = RememberInput & {
  /** Unix ms when the words were said. */
  saidAt: number
}

export const MAX_MEMORY_CHARS = 4000

/** remember() refused to keep a memory. The message never holds the text. */
export class MemoryRefused extends Error {
  readonly reason: ScanReason
  constructor(reason: ScanReason) {
    super(`Memory not saved: ${reason}.`)
    this.name = "MemoryRefused"
    this.reason = reason
  }
}

type Row = {
  id: string
  owner: string
  text: string
  topic: string | null
  source: MemorySource
  forget_after: number | null
  created_at: number
  updated_at: number
}

/** Ids per index call. */
const DELETE_BATCH = 100
const ALIVE = "status = 'active' AND (forget_after IS NULL OR forget_after > ?)"
/** Words of one query that go into the keyword search: a pasted page stays a small query. */
const MAX_QUERY_WORDS = 32
const STOPWORDS = new Set(
  "a about am an and any are as at be by can could did do does for from has have how i in is it know me my of on or our please remember should so tell that the their them they this to was we were what when where which who why will with would you your".split(
    " ",
  ),
)

function toMemory(row: Row): Memory {
  return {
    id: row.id,
    owner: row.owner,
    text: row.text,
    topic: row.topic,
    source: row.source,
    forgetAfter: row.forget_after,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Words worth searching for, as an FTS5 query: each quoted (no operator injection), OR'd. */
export function ftsQuery(query: string): string | null {
  const words = query
    .normalize("NFC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
  if (words.length === 0) return null
  return [...new Set(words)]
    .slice(0, MAX_QUERY_WORDS)
    .map((w) => `"${w}"*`)
    .join(" OR ")
}

/** The first n characters, never half of an emoji. */
function firstChars(text: string, n: number): string {
  return text.length <= n ? text : Array.from(text).slice(0, n).join("")
}

/** "Home city", "home-city" and "home_city" are one topic. */
function normalizeTopic(topic: string): string {
  return topic
    .normalize("NFC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean)
    .join("_")
}

export function createMemory(options: MemoryOptions) {
  const { db, index, embed } = options
  const candidates = options.candidates ?? 30
  const k = options.k ?? 60
  const recency = options.recency ?? { weight: 0.001, halfLifeDays: 90 }
  const now = options.now ?? Date.now
  const mergeDuplicates = options.mergeDuplicates ?? true
  const scan = options.scan ?? true
  const newId = options.newId ?? (() => crypto.randomUUID())

  async function addVector(id: string, owner: string, text: string): Promise<boolean> {
    try {
      const values = await embed(text)
      if (values.length === 0) return false
      await index.upsert([{ id, values, metadata: { owner } }])
      const out = await db.prepare("UPDATE memories SET embedded = 1 WHERE id = ?").bind(id).run()
      // Forgotten while it was being embedded: the vector mustn't outlive it.
      if (out.meta.changes === 0) await dropVectors(owner, [id])
      return true
    } catch {
      return false // best effort: the memory stays, sync() retries the vector
    }
  }

  /** The statement that queues vectors for deletion, to batch with what orphans them. */
  function queueDeletes(owner: string, ids: string[], at: number) {
    return db
      .prepare(
        `INSERT OR IGNORE INTO memory_vector_deletes (id, owner, created_at)
         SELECT value, ?, ? FROM json_each(?)`,
      )
      .bind(owner, at, JSON.stringify(ids))
  }

  /** Delete queued vectors from the index. What fails stays queued for sync(). */
  async function flushDeletes(ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += DELETE_BATCH) {
      const chunk = ids.slice(i, i + DELETE_BATCH)
      try {
        await index.deleteByIds(chunk)
        await db
          .prepare("DELETE FROM memory_vector_deletes WHERE id IN (SELECT value FROM json_each(?))")
          .bind(JSON.stringify(chunk))
          .run()
      } catch {
        return
      }
    }
  }

  async function dropVectors(owner: string, ids: string[]): Promise<void> {
    await queueDeletes(owner, ids, now()).run()
    await flushDeletes(ids)
  }

  /**
   * Save a fact. Same text again is a no-op; the same topic replaces the older fact.
   * What came from outside never replaces what didn't: both are kept.
   */
  async function remember(owner: string, input: RememberInput): Promise<Memory> {
    return (await save(owner, input))!
  }

  /**
   * Save a fact read from an older message (a background job summarising past chats).
   * Returns null, saving nothing, when it would replace a memory said after it, or when
   * its topic or text was forgotten after it was said.
   */
  async function rememberEarlier(owner: string, input: EarlierInput): Promise<Memory | null> {
    if (!Number.isFinite(input.saidAt)) throw new Error("saidAt must be a time in Unix ms.")
    try {
      return await save(owner, input, input.saidAt)
    } catch (error) {
      if (error instanceof MemoryRefused) return null // one bad fact doesn't stop a batch
      throw error
    }
  }

  async function save(owner: string, input: RememberInput, saidAt?: number): Promise<Memory | null> {
    const text = firstChars(input.text.normalize("NFC").trim(), MAX_MEMORY_CHARS)
    if (!text) throw new Error("A memory needs text.")
    const source = input.source ?? "user"
    const refused = scan && source !== "user" ? scanText(`${input.topic ?? ""}\n${text}`) : null
    if (refused) throw new MemoryRefused(refused)
    const at = now()
    const named = (input.topic && normalizeTopic(input.topic)) || null
    if (saidAt !== undefined && (await wasForgotten(db, owner, named, text, saidAt))) return null

    const same = await db
      .prepare(`SELECT * FROM memories WHERE owner = ? AND text = ? AND ${ALIVE} LIMIT 1`)
      .bind(owner, text, at)
      .first<Row>()
    const own = source !== "outside"
    // Unless the person (or the agent, from them) now says what was only read outside:
    // then it's saved again as theirs, replacing the outside copy.
    const confirmed = same && own && same.source === "outside"
    if (same && !confirmed) return toMemory(same)

    const topic = named ?? (confirmed ? same.topic : null)
    const row: Row = {
      id: newId(),
      owner,
      text,
      topic,
      source,
      forget_after: input.forgetAfter ?? null,
      created_at: at,
      updated_at: at,
    }
    const sameTopic = topic
      ? (
          await db
            .prepare(
              `SELECT id, source, COALESCE(said_at, created_at) AS said
               FROM memories WHERE owner = ? AND topic = ? AND status = 'active'`,
            )
            .bind(owner, topic)
            .all<{ id: string; source: MemorySource; said: number }>()
        ).results
      : []
    const replaceable = sameTopic.filter((r) => own || r.source === "outside")
    if (saidAt !== undefined && replaceable.some((r) => r.said > saidAt)) return null
    const older = replaceable.map((r) => r.id)
    if (confirmed && !older.includes(same.id)) older.push(same.id)

    const insert = db
      .prepare(
        `INSERT INTO memories
           (id, owner, text, topic, source, forget_after, created_at, updated_at, said_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(row.id, owner, text, topic, row.source, row.forget_after, at, at, saidAt ?? null)
    const supersede = older.map((id) =>
      db
        .prepare("UPDATE memories SET status = 'superseded', replaced_by = ?, updated_at = ? WHERE id = ?")
        .bind(row.id, at, id),
    )
    const queued = older.length > 0 ? [queueDeletes(owner, older, at)] : []
    await db.batch([...supersede, insert, ...queued])
    await flushDeletes(older)

    await addVector(row.id, owner, text)
    return toMemory(row)
  }

  async function rowsByIds(owner: string, ids: string[], at: number): Promise<Map<string, Row>> {
    if (ids.length === 0) return new Map()
    // One JSON parameter: D1 takes at most 100 bound parameters a query.
    const { results } = await db
      .prepare(
        `SELECT * FROM memories
         WHERE owner = ? AND id IN (SELECT value FROM json_each(?)) AND ${ALIVE}`,
      )
      .bind(owner, JSON.stringify(ids), at)
      .all<Row>()
    return new Map(results.map((r) => [r.id, r]))
  }

  async function vectorBranch(owner: string, query: string): Promise<string[]> {
    try {
      const values = await embed(query)
      if (values.length === 0) return []
      const { matches } = await index.query(values, { topK: candidates, filter: { owner } })
      return matches.map((m) => m.id)
    } catch {
      return [] // the keyword and exact branches still answer
    }
  }

  async function keywordBranch(owner: string, query: string, at: number): Promise<string[]> {
    const match = ftsQuery(query)
    if (!match) return []
    const { results } = await db
      .prepare(
        // A word in the topic counts double.
        `SELECT m.id FROM memories_search f JOIN memories m ON m.rowid = f.rowid
         WHERE memories_search MATCH ? AND m.owner = ? AND m.${ALIVE}
         ORDER BY bm25(memories_search, 2.0, 1.0) LIMIT ?`,
      )
      .bind(match, owner, at, candidates)
      .all<{ id: string }>()
    return results.map((r) => r.id)
  }

  /**
   * A topic named exactly, or a short query (a name, a number) found verbatim. instr(),
   * not LIKE: D1 refuses a LIKE pattern over 50 bytes (17 Bengali letters are enough),
   * and there are no wildcards to escape.
   */
  async function exactBranch(owner: string, query: string, at: number): Promise<string[]> {
    const q = query.normalize("NFC").trim()
    if (!q || q.length > 60) return []
    const { results } = await db
      .prepare(
        `SELECT id FROM memories
         WHERE owner = ? AND ${ALIVE} AND (topic = ? OR instr(lower(text), lower(?)) > 0)
         ORDER BY updated_at DESC LIMIT ?`,
      )
      .bind(owner, at, normalizeTopic(q), q, candidates)
      .all<{ id: string }>()
    return results.map((r) => r.id)
  }

  /** The memories that best match a query, from all three branches, fused. */
  async function recall(owner: string, query: string, limit = 8): Promise<Recalled[]> {
    const at = now()
    const [vector, keyword, exact] = await Promise.all([
      vectorBranch(owner, query),
      keywordBranch(owner, query, at),
      exactBranch(owner, query, at),
    ])
    // The vector index can hold stale ids (a deleted or superseded memory): D1 decides.
    const rows = await rowsByIds(owner, [...new Set([...vector, ...keyword, ...exact])], at)
    // Newest first, so that of two equal copies the newer is kept. A copy from outside
    // is never merged with one of the person's own.
    const copies = mergeDuplicates
      ? duplicatesOf(
          [...rows.values()]
            .sort((a, b) => b.updated_at - a.updated_at)
            .map((r) => ({ id: r.id, text: r.text, group: r.source === "outside" ? "outside" : "own" })),
        )
      : new Map<string, string>()
    // Each list keeps a fact at its best place, under the copy that is shown.
    const merged = (ids: string[]) => [
      ...new Set(ids.filter((id) => rows.has(id)).map((id) => copies.get(id) ?? id)),
    ]
    const fused = rrf({ vector: merged(vector), keyword: merged(keyword), exact: merged(exact) }, k)
    const day = 86_400_000
    return fused
      .map((f) => {
        const row = rows.get(f.id)!
        const age = Math.max(0, at - row.updated_at) / day
        const boost = recency.weight * 0.5 ** (age / recency.halfLifeDays)
        return { ...toMemory(row), score: f.score + boost, via: f.via as Recalled["via"] }
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
  }

  /**
   * Hard-delete one memory, every earlier version it replaced, and their vectors. A newer
   * memory that replaced this one is left alone. rememberEarlier won't bring them back.
   */
  async function forget(owner: string, id: string): Promise<boolean> {
    const { results } = await db
      .prepare(
        `WITH RECURSIVE chain (id) AS (
           SELECT id FROM memories WHERE owner = ?1 AND id = ?2
           UNION
           SELECT m.id FROM chain c JOIN memories m ON m.replaced_by = c.id AND m.owner = ?1
         )
         SELECT m.id, m.topic, m.text FROM chain JOIN memories m ON m.id = chain.id`,
      )
      .bind(owner, id)
      .all<{ id: string; topic: string | null; text: string }>()
    const ids = results.map((r) => r.id)
    if (ids.length === 0) return false
    await db.batch([
      await markForgotten(db, owner, results, now()),
      queueDeletes(owner, ids, now()),
      db
        .prepare("DELETE FROM memories WHERE owner = ? AND id IN (SELECT value FROM json_each(?))")
        .bind(owner, JSON.stringify(ids)),
    ])
    await flushDeletes(ids)
    return true
  }

  /** Everything kept about one owner, replaced facts included: for an export. */
  async function exportAll(owner: string): Promise<Array<Memory & { status: string }>> {
    const { results } = await db
      .prepare("SELECT * FROM memories WHERE owner = ? ORDER BY created_at, rowid")
      .bind(owner)
      .all<Row & { status: string }>()
    return results.map((r) => ({ ...toMemory(r), status: r.status }))
  }

  /**
   * Delete every memory, marker and vector of one owner. Returns how many memories went.
   * Nothing stays in the database, except the ids of vectors the index hasn't taken the
   * delete for yet (sync() retries them). So rememberEarlier can save old facts again;
   * with `blockRestore: true`, one marker (the owner and the time) stays to stop that.
   */
  async function deleteAll(owner: string, { blockRestore = false } = {}): Promise<number> {
    const { results } = await db
      .prepare("SELECT id FROM memories WHERE owner = ?")
      .bind(owner)
      .all<{ id: string }>()
    const ids = results.map((r) => r.id)
    await db.batch([
      queueDeletes(owner, ids, now()),
      db.prepare("DELETE FROM memories WHERE owner = ?").bind(owner),
      db.prepare("DELETE FROM memory_forgotten WHERE owner = ?").bind(owner),
      ...(blockRestore ? [markAllForgotten(db, owner, now())] : []),
    ])
    await flushDeletes(ids)
    return ids.length
  }

  /**
   * Run it on a cron: retries vector deletes the index didn't take, then embeds active
   * memories that have no vector yet. Returns how many were embedded.
   */
  async function sync(limit = 50): Promise<number> {
    const waiting = await db
      .prepare("SELECT id FROM memory_vector_deletes ORDER BY created_at LIMIT ?")
      .bind(limit)
      .all<{ id: string }>()
    await flushDeletes(waiting.results.map((r) => r.id))
    const { results } = await db
      .prepare("SELECT id, owner, text FROM memories WHERE embedded = 0 AND status = 'active' LIMIT ?")
      .bind(limit)
      .all<{ id: string; owner: string; text: string }>()
    let done = 0
    for (const row of results) {
      if (await addVector(row.id, row.owner, row.text)) done++
    }
    return done
  }

  return { remember, rememberEarlier, recall, forget, exportAll, deleteAll, sync }
}
