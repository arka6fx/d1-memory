import type { Embed } from "./types.ts";
/** The part of the Workers AI binding this helper uses. */
export interface AiLike {
    run(model: string, input: {
        text: string[];
    }): Promise<unknown>;
}
/**
 * Embeddings from Workers AI. The default model, bge-base-en-v1.5, gives 768 dimensions:
 * create the Vectorize index with `--dimensions=768 --metric=cosine`.
 * Returns [] on failure, so a memory is still saved and sync() adds its vector later.
 */
export declare function workersAiEmbed(ai: AiLike, model?: string): Embed;
