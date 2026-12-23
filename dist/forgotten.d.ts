import type { D1Like, D1Statement } from "./types.ts";
/** The statement that marks these memories as forgotten at `at`. */
export declare function markForgotten(db: D1Like, owner: string, memories: Array<{
    topic: string | null;
    text: string;
}>, at: number): Promise<D1Statement>;
/** The statement that marks everything as forgotten at `at`. */
export declare function markAllForgotten(db: D1Like, owner: string, at: number): D1Statement;
/** Whether this topic or text was forgotten at or after `saidAt`. */
export declare function wasForgotten(db: D1Like, owner: string, topic: string | null, text: string, saidAt: number): Promise<boolean>;
