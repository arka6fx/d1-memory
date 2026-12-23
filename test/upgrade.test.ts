import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { test } from "node:test"

const folder = new URL("../migrations/", import.meta.url)
const [first, ...later] = readdirSync(folder)
  .sort()
  .map((name) => readFileSync(new URL(name, folder), "utf8"))

test("memories saved on 0.1.0 are searchable after the new migrations", () => {
  const db = new DatabaseSync(":memory:")
  db.exec(first!)
  db.exec(`INSERT INTO memories (id, owner, text, topic, created_at, updated_at)
           VALUES ('a', 'ana', 'Allergy: shellfish', NULL, 1, 1), ('b', 'ana', 'Café visits', NULL, 1, 1)`)
  for (const sql of later) db.exec(sql)
  const found = () =>
    db.prepare("SELECT count(*) AS n FROM memories_search WHERE memories_search MATCH 'allergies OR cafe'").get()?.n
  assert.equal(found(), 2)
  db.exec("DELETE FROM memories")
  assert.equal(found(), 0)
  for (const table of ["memories_fts", "memories_search"]) {
    db.exec(`INSERT INTO ${table} (${table}) VALUES ('integrity-check')`)
  }
})
