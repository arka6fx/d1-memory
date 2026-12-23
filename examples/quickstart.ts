// Runs on your machine, no Cloudflare account: `node examples/quickstart.ts`.
// SQLite stands in for D1, an in-memory list for Vectorize, and a toy function for the
// embedding model (it only knows a few related words).
import { createMemory } from "../src/index.ts"
import { conceptEmbed, memoryIndex, sqliteD1 } from "../test/fakes.ts"

const memory = createMemory({ db: sqliteD1(), index: memoryIndex(), embed: conceptEmbed })

await memory.remember("ana", { text: "Usual coffee order is an oat latte" })
await memory.remember("ana", { text: "Lives in Pune", topic: "home city" })
await memory.remember("ana", { text: "Moved to Bengaluru", topic: "home city" })
await memory.remember("ana", { text: "Has a dentist appointment on Thursday" })

for (const question of ["what coffee do I like?", "home city", "anything about my teeth?"]) {
  const [best] = await memory.recall("ana", question)
  console.log(`${question} -> ${best?.text} (${best?.via.join(", ")})`)
}
