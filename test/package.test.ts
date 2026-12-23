import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import * as source from "../src/index.ts"

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"))

// Node refuses to strip types under node_modules, so what's installed must be JavaScript,
// and it must be committed: package managers block build scripts on git dependencies.
test("the entry point is committed JavaScript, with no install script", () => {
  assert.equal(pkg.exports["."].default, "./dist/index.js")
  assert.equal(pkg.exports["."].types, "./dist/index.d.ts")
  assert.ok(pkg.files.includes("dist") && pkg.files.includes("migrations"))
  for (const script of ["prepare", "preinstall", "install", "postinstall"]) {
    assert.equal(pkg.scripts[script], undefined, script)
  }
})

test("the built entry exports what the source does", async () => {
  const built = await import(new URL(pkg.exports["."].default, new URL("../", import.meta.url)).href)
  assert.deepEqual(Object.keys(built).sort(), Object.keys(source).sort())
})
