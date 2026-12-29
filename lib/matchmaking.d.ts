export type MatchEntry = { account: string; tier: string; battleMode: string; difficulty: string; since: number };
export declare const STAGES: Array<{ after: number; tierGap: number; anyMode: boolean; anyDifficulty: boolean }>;
export declare function searchStage(waitedMs: number): number;
export declare function canMatch(a: MatchEntry, b: MatchEntry, now?: number): boolean;
export declare function findPairs<T extends MatchEntry>(waiting: T[], now?: number): Array<[T, T]>;
