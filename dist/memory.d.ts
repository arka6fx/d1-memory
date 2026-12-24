import { type ScanReason } from "./scan.ts";
import type { D1Like, Embed, Memory, MemorySource, Recalled, VectorIndex } from "./types.ts";
export type MemoryOptions = {
    db: D1Like;
    index: VectorIndex;
    embed: Embed;
    /** Candidates each branch brings to the fusion. Default 30. */
    candidates?: number;
    /** RRF constant. Default 60. */
    k?: number;
    /**
     * A small boost for recent memories, added to the fused score: weight × 0.5^(age / half-life).
     * The default weight (0.001) is worth a few ranks, so it breaks near-ties without
     * burying an old memory that matches well. 0 turns it off.
     */
    recency?: {
        weight: number;
        halfLifeDays: number;
    };
    /**
     * Show a fact saved twice in nearly the same words once, as its fuller copy. Default
     * true.
     */
    mergeDuplicates?: boolean;
    /**
     * Refuse secrets, hidden characters and obvious instructions in memories whose source is
     * "agent" or "outside" (see scanText). What the person says is never checked. Default
     * true.
     */
    scan?: boolean;
    now?: () => number;
    newId?: () => string;
};
export type RememberInput = {
    text: string;
    /** A key for facts that replace each other: a new "home_city" supersedes the old one. */
    topic?: string;
    source?: MemorySource;
    /** Unix ms after which recall leaves it out. */
    forgetAfter?: number;
    /** Who it is about, for recall's person filter. */
    person?: string;
    /** Which day it is about ("2026-11-03"), for recall's date filter. */
    date?: string;
};
export type EarlierInput = RememberInput & {
    /** Unix ms when the words were said. */
    saidAt: number;
};
export type LessonInput = {
    /** The tool or app it is about ("calendar"). */
    tool: string;
    text: string;
    /** Never "outside": a lesson steers the next tool call. Default "agent". */
    source?: Exclude<MemorySource, "outside">;
};
export type RecallFilters = {
    person?: string;
    date?: string;
    /** What the app knows. A filter whose value isn't exactly one of these is ignored. */
    known?: {
        people?: readonly string[];
        dates?: readonly string[];
    };
};
export declare const MAX_MEMORY_CHARS = 4000;
/** Lessons kept for each tool. */
export declare const LESSONS_PER_TOOL = 3;
/** remember() refused to keep a memory. The message never holds the text. */
export declare class MemoryRefused extends Error {
    readonly reason: ScanReason;
    constructor(reason: ScanReason);
}
/** Words worth searching for, as an FTS5 query: each quoted (no operator injection), OR'd. */
export declare function ftsQuery(query: string): string | null;
export declare function createMemory(options: MemoryOptions): {
    remember: (owner: string, input: RememberInput) => Promise<Memory>;
    rememberEarlier: (owner: string, input: EarlierInput) => Promise<Memory | null>;
    rememberLesson: (owner: string, input: LessonInput) => Promise<Memory>;
    lessons: (owner: string, tool: string) => Promise<Memory[]>;
    recall: (owner: string, query: string, limit?: number, filters?: RecallFilters) => Promise<Recalled[]>;
    forget: (owner: string, id: string) => Promise<boolean>;
    exportAll: (owner: string) => Promise<Array<Memory & {
        status: string;
    }>>;
    deleteAll: (owner: string, { blockRestore }?: {
        blockRestore?: boolean | undefined;
    }) => Promise<number>;
    sync: (limit?: number) => Promise<number>;
};
