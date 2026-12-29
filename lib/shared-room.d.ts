import type { Difficulty, Grid } from './sudoku';

export type RoomRole = 'host' | 'guest' | 'spectator';

export type RoomParticipant = {
  id: string;
  role: RoomRole;
  connected: boolean;
  joinedAt: string;
  lastSeenAt?: string | null;
};

export type SharedRoomCellOccupancy = 'clue' | 'self' | 'other' | 'both' | 'empty';
export type SharedRoomPhase = 'lobby' | 'countdown' | 'playing';

export type BattleMode = 'hard' | 'normal' | 'easy' | 'off';
export type DebuffType = 'freeze' | 'scramble' | 'blind' | 'quake' | 'mist';

export type CompletedUnit = {
  type: 'row' | 'col' | 'box';
  index: number;
  key: string;
};

export type SkillId = 'shield' | 'ink' | 'scramble' | 'freeze';
export type FinishReason = 'solved' | 'forfeit' | 'disconnect';

export type DuelPlayer = {
  id: string;
  role: RoomRole;
  connected: boolean;
  wins: number;
  shield: number;
  filled: number;
  wantsRematch: boolean;
  forfeitAt: number | null;
  name?: string;
  avatar?: string;
};

export type RoomAttack = {
  /** Set for online duels; AI attacks have none. */
  id?: number;
  targetId?: string;
  blocked?: boolean;
  attackerId: string;
  attackerRole: RoomRole;
  debuffType: DebuffType;
  durationMs: number;
  labelKo: string;
  labelEn: string;
  units: CompletedUnit[];
  battleMode: BattleMode;
  timestamp: number;
};

export type SharedRoomSnapshot = {
  quickMatch?: boolean;
  /** Server time (ms) when the lone ranked player started searching. */
  waitingSince?: number | null;
  seq: number;
  serverNow: number;
  finishReason: FinishReason | null;
  fillableCells: number;
  self: { energy: number; shield: number } | null;
  players: DuelPlayer[];
  roomId: string;
  difficulty: Difficulty;
  clueCount: number;
  phase: SharedRoomPhase;
  battleMode: BattleMode;
  lastAttack: RoomAttack | null;
  countdownEndsAt: string | null;
  startedAt: string | null;
  puzzle: Grid | null;
  solution: Grid | null;
  board: Grid | null;
  occupancy: SharedRoomCellOccupancy[][] | null;
  solved: boolean;
  completedAt: string | null;
  completedBy: string | null;
  completedByRole: RoomRole | null;
  completedElapsedSeconds: number | null;
  viewerRole: RoomRole;
  participants: RoomParticipant[];
  updatedAt: string;
};

export type SharedRoomState = {
  roomId: string;
  difficulty: Difficulty;
  puzzle: Grid;
  solution: Grid;
  clueCount: number;
  phase: SharedRoomPhase;
  battleMode: BattleMode;
  completedUnits: Map<string, Set<string>>;
  lastAttack: RoomAttack | null;
  countdownEndsAt: string | null;
  startedAt: string | null;
  cells: Array<Array<{ value: number | null; ownerId: string | null; kind: 'clue' | 'move' | 'empty'; claims: Array<{ participantId: string; value: number }> }>>;
  participants: Map<string, RoomParticipant>;
  solved: boolean;
  completedAt: string | null;
  completedBy: string | null;
  completedByRole: RoomRole | null;
  completedElapsedSeconds: number | null;
  filledCells: number;
  fillableCells: number;
  createdAt: string;
  updatedAt: string;
};

export type SharedRoomMove = { row: number; col: number; value: number | null };

export declare function createRoomState(options?: {
  roomId?: string;
  hostId?: string;
  difficulty?: Difficulty;
  puzzle?: Grid;
  solution?: Grid;
  battleMode?: BattleMode;
}): SharedRoomState;

export declare function registerParticipant(room: SharedRoomState, participantId: string): RoomParticipant;
export declare function disconnectParticipant(room: SharedRoomState, participantId: string): void;
export declare function resetRoom(
  room: SharedRoomState,
  options?: { difficulty?: Difficulty; puzzle?: Grid; solution?: Grid; battleMode?: BattleMode },
): void;
export declare function setBattleMode(room: SharedRoomState, battleMode: BattleMode): BattleMode;
export declare function applyRoomMove(room: SharedRoomState, participantId: string, move: SharedRoomMove): {
  type: 'cell-updated' | 'cell-cleared';
  row: number;
  col: number;
  value?: number | null;
  ownerId: string;
  solved?: boolean;
  completedAt?: string | null;
  completedBy?: string | null;
  completedByRole?: RoomRole | null;
  completedElapsedSeconds?: number | null;
  completedUnits?: CompletedUnit[];
  combo: number;
  correct: boolean | null;
  attack?: RoomAttack | null;
};
export declare function buildViewerSnapshot(room: SharedRoomState, participantId?: string | null): SharedRoomSnapshot;
export declare function touchParticipant(room: SharedRoomState, participantId: string): boolean;
export declare function leaveRoom(room: SharedRoomState, participantId: string): void;
export declare function tickRoom(room: SharedRoomState, now?: number): boolean;
export declare function isMatchLive(room: SharedRoomState): boolean;
export declare function requestRematch(room: SharedRoomState, participantId: string): void;
export declare function applySkill(room: SharedRoomState, participantId: string, skill: SkillId): RoomAttack | null;
export declare function maskId(room: SharedRoomState, viewerId: string | null, id: string | null): string | null;
export declare function maskAttack(room: SharedRoomState, viewerId: string | null, attack: RoomAttack | null): RoomAttack | null;
export declare function maskSnapshot(room: SharedRoomState, viewerId: string | null, snapshot: SharedRoomSnapshot): SharedRoomSnapshot;
