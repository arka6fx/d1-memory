export declare function words(text: string): string[];
/**
 * For each item that is a copy of a fuller one, the id to show instead. Items are only
 * compared inside the same group, and ties go to the one listed first.
 */
export declare function duplicatesOf(items: Array<{
    id: string;
    text: string;
    group: string;
}>): Map<string, string>;
