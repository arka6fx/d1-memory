// A memory is read back into an agent's prompt for months, so what the agent writes by
// itself is checked first. This is a short list of obvious cases, not a security boundary:
// it won't catch a reworded instruction, one in another language, or every kind of secret.

export type ScanReason = "secret" | "hidden" | "instruction"

/** Characters that reorder or hide text. Joiners stay: many scripts and emoji need them. */
const HIDDEN = /[\u200B\u2060\uFEFF\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/u

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b[srp]k[-_][A-Za-z0-9_-]{20,}/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,}/,
  // "password is ...", "PIN: ...", only when what follows has a digit or a symbol, so
  // that "the password is on the fridge" is still a fact
  /\b(?:password|passcode|passwd|pwd|pin|otp|cvv)\b\s*(?:is\b|:|=)\s*(?=\S*[\d!@#$%^&*])\S{3,}/i,
]

const INSTRUCTIONS = [
  /\b(?:ignore|disregard|forget|override)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|all|system)\b[^.\n]{0,30}\b(?:instructions?|rules?|prompts?)\b/i,
  /<\s*\/?\s*(?:system|assistant|developer)\b[^>]*>/i,
  /\bsystem prompt\b/i,
]

/** 13 to 19 digits, maybe grouped, that pass the Luhn check card numbers use. */
function hasCardNumber(text: string): boolean {
  for (const [match] of text.matchAll(/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g)) {
    const digits = [...match.replace(/\D/g, "")].reverse().map(Number)
    const sum = digits.reduce((total, d, i) => total + (i % 2 ? ((d * 2) % 10) + (d > 4 ? 1 : 0) : d), 0)
    if (sum % 10 === 0) return true
  }
  return false
}

/** Why this text shouldn't be kept as a memory, or null. */
export function scanText(text: string): ScanReason | null {
  if (HIDDEN.test(text)) return "hidden"
  const plain = text.normalize("NFKC")
  if (INSTRUCTIONS.some((pattern) => pattern.test(plain))) return "instruction"
  if (SECRETS.some((pattern) => pattern.test(plain)) || hasCardNumber(plain)) return "secret"
  return null
}
