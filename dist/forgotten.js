// What a person forgot, kept without its words. Each marker has its own salt and holds
// SHA-256 hashes of the memory's topic and text. That hides them from a casual read, but
// someone with the database can still test a guess against a marker.
const plain = (text) => text
    .normalize("NFC")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!?।\s]+$/u, "");
async function hash(salt, value) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}\0${value}`));
    return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
const INSERT = `INSERT INTO memory_forgotten (id, owner, salt, topic_hash, text_hash, forgotten_at)`;
/** The statement that marks these memories as forgotten at `at`. */
export async function markForgotten(db, owner, memories, at) {
    const markers = await Promise.all(memories.map(async ({ topic, text }) => {
        const salt = crypto.randomUUID();
        return [crypto.randomUUID(), salt, topic && (await hash(salt, topic)), await hash(salt, plain(text))];
    }));
    return db
        .prepare(`${INSERT}
       SELECT json_extract(value, '$[0]'), ?, json_extract(value, '$[1]'),
         json_extract(value, '$[2]'), json_extract(value, '$[3]'), ? FROM json_each(?)`)
        .bind(owner, at, JSON.stringify(markers));
}
/** The statement that marks everything as forgotten at `at`. */
export function markAllForgotten(db, owner, at) {
    return db
        .prepare(`${INSERT} VALUES (?, ?, NULL, NULL, NULL, ?)`)
        .bind(crypto.randomUUID(), owner, at);
}
/** Whether this topic or text was forgotten at or after `saidAt`. */
export async function wasForgotten(db, owner, topic, text, saidAt) {
    const { results } = await db
        .prepare("SELECT salt, topic_hash, text_hash FROM memory_forgotten WHERE owner = ? AND forgotten_at >= ?")
        .bind(owner, saidAt)
        .all();
    for (const marker of results) {
        if (marker.salt === null)
            return true;
        if (topic && marker.topic_hash === (await hash(marker.salt, topic)))
            return true;
        if (marker.text_hash === (await hash(marker.salt, plain(text))))
            return true;
    }
    return false;
}
