/**
 * Reciprocal rank fusion: merge ranked lists by summing 1 / (k + rank) for every list an
 * item appears in. It needs no score calibration between lists (a cosine similarity and a
 * BM25 score aren't comparable), and items found by several lists rise to the top.
 * k = 60 is the value from the original paper (Cormack et al., 2009).
 */
export declare function rrf<T extends string>(lists: Record<string, readonly T[]>, k?: number): Array<{
    id: T;
    score: number;
    via: string[];
}>;
