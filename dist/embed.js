/**
 * Embeddings from Workers AI. The default model, bge-base-en-v1.5, gives 768 dimensions:
 * create the Vectorize index with `--dimensions=768 --metric=cosine`.
 * Returns [] on failure, so a memory is still saved and sync() adds its vector later.
 */
export function workersAiEmbed(ai, model = "@cf/baai/bge-base-en-v1.5") {
    return async (text) => {
        try {
            const out = (await ai.run(model, { text: [text] }));
            return out.data?.[0] ?? [];
        }
        catch {
            return [];
        }
    };
}
