export type ScanReason = "secret" | "hidden" | "instruction";
/** Why this text shouldn't be kept as a memory, or null. */
export declare function scanText(text: string): ScanReason | null;
