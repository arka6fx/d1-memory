// One fact saved twice in slightly different words would take two places in a recall, and
// split its own score between them. This finds such copies. It is deliberately narrow:
// hiding a fact that differs is much worse than showing one twice.

/** Words that turn a sentence around when one copy has them and the other doesn't. */
const NEGATIONS = new Set("no not never nor without t cannot नहीं नही ना না নয় নেই".split(" "))

export function words(text: string): string[] {
  return text
    .normalize("NFC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean)
}

/**
 * Whether `short` says nothing that `long` doesn't: all its words appear in `long` in the
 * same order (so "Ana pays Ben" is not "Ben pays Ana"), and what `long` adds doesn't
 * negate it. Under five words they must be the same words.
 */
function within(short: string[], long: string[]): boolean {
  if (short.length === 0 || (short.length < 5 && short.length !== long.length)) return false
  let at = 0
  const extra: string[] = []
  for (const word of long) {
    if (word === short[at]) at++
    else extra.push(word)
  }
  return at === short.length && !extra.some((word) => NEGATIONS.has(word))
}

/**
 * For each item that is a copy of a fuller one, the id to show instead. Items are only
 * compared inside the same group, and ties go to the one listed first.
 */
export function duplicatesOf(
  items: Array<{ id: string; text: string; group: string }>,
): Map<string, string> {
  const fullest = items
    .map((item) => ({ ...item, words: words(item.text) }))
    .sort((a, b) => b.words.length - a.words.length)
  const kept: typeof fullest = []
  const out = new Map<string, string>()
  for (const item of fullest) {
    const same = kept.find((k) => k.group === item.group && within(item.words, k.words))
    if (same) out.set(item.id, same.id)
    else kept.push(item)
  }
  return out
}
