import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyRoomMove,
  applySkill,
  buildViewerSnapshot,
  createRoomState,
  disconnectParticipant,
  leaveRoom,
  maskSnapshot,
  registerParticipant,
  requestRematch,
  setBattleMode,
  tickRoom,
} from '../lib/shared-room.js';

const puzzle = [
  [5, 3, null, null, 7, null, null, null, null],
  [6, null, null, 1, 9, 5, null, null, null],
  [null, 9, 8, null, null, null, null, 6, null],
  [8, null, null, null, 6, null, null, null, 3],
  [4, null, null, 8, null, 3, null, null, 1],
  [7, null, null, null, 2, null, null, null, 6],
  [null, 6, null, null, null, null, 2, 8, null],
  [null, null, null, 4, 1, 9, null, null, 5],
  [null, null, null, null, 8, null, null, 7, 9],
];

const solution = [
  [5, 3, 4, 6, 7, 8, 9, 1, 2],
  [6, 7, 2, 1, 9, 5, 3, 4, 8],
  [1, 9, 8, 3, 4, 2, 5, 6, 7],
  [8, 5, 9, 7, 6, 1, 4, 2, 3],
  [4, 2, 6, 8, 5, 3, 7, 9, 1],
  [7, 1, 3, 9, 2, 4, 8, 5, 6],
  [9, 6, 1, 5, 3, 7, 2, 8, 4],
  [2, 8, 7, 4, 1, 9, 6, 3, 5],
  [3, 4, 5, 2, 8, 6, 1, 7, 9],
];

test('shared room stays hidden in lobby and countdown, then reveals the board when playing', () => {
  const room = createRoomState({ roomId: 'room-0', difficulty: 'medium', puzzle, solution, hostId: 'host-token' });
  const host = registerParticipant(room, 'host-token');
  const hostLobby = buildViewerSnapshot(room, 'host-token');

  assert.equal(host.role, 'host');
  assert.equal(room.phase, 'lobby');
  assert.equal(hostLobby.phase, 'lobby');
  assert.equal(hostLobby.board, null);
  assert.equal(hostLobby.puzzle, null);
  assert.equal(hostLobby.solution, null);

  const guest = registerParticipant(room, 'guest-token');
  const hostCountdown = buildViewerSnapshot(room, 'host-token');
  const guestCountdown = buildViewerSnapshot(room, 'guest-token');

  assert.equal(guest.role, 'guest');
  assert.equal(room.phase, 'countdown');
  assert.equal(hostCountdown.phase, 'countdown');
  assert.equal(guestCountdown.phase, 'countdown');
  assert.equal(hostCountdown.board, null);
  assert.equal(guestCountdown.board, null);
  assert.equal(hostCountdown.puzzle, null);
  assert.equal(guestCountdown.solution, null);

  room.countdownEndsAt = new Date(Date.now() - 1).toISOString();
  const hostPlaying = buildViewerSnapshot(room, 'host-token');
  const guestPlaying = buildViewerSnapshot(room, 'guest-token');

  assert.equal(room.phase, 'playing');
  assert.equal(hostPlaying.phase, 'playing');
  assert.equal(guestPlaying.phase, 'playing');
  assert.equal(hostPlaying.board[0][0], 5);
  assert.equal(guestPlaying.board[0][0], 5);
  assert.equal(hostPlaying.occupancy[0][0], 'clue');
  assert.equal(guestPlaying.occupancy[0][0], 'clue');
});

test('shared room snapshots hide other player numbers but keep clues visible', () => {
  const room = createRoomState({ roomId: 'room-1', difficulty: 'medium', puzzle, solution, hostId: 'host-token' });
  const host = registerParticipant(room, 'host-token');
  const guest = registerParticipant(room, 'guest-token');

  assert.equal(host.role, 'host');
  assert.equal(guest.role, 'guest');

  room.phase = 'playing';
  room.startedAt = new Date().toISOString();
  room.countdownEndsAt = room.startedAt;

  applyRoomMove(room, 'host-token', { row: 0, col: 2, value: 4 });

  const hostSnapshot = buildViewerSnapshot(room, 'host-token');
  const guestSnapshot = buildViewerSnapshot(room, 'guest-token');

  assert.equal(hostSnapshot.board[0][2], 4);
  assert.equal(hostSnapshot.occupancy[0][2], 'self');
  assert.equal(guestSnapshot.board[0][2], null);
  assert.equal(guestSnapshot.occupancy[0][2], 'other');
  assert.equal(guestSnapshot.board[0][0], 5);
  assert.equal(guestSnapshot.occupancy[0][0], 'clue');
});

test('shared room keeps both players numbers in the same cell and marks overlap', () => {
  const room = createRoomState({ roomId: 'room-3', difficulty: 'medium', puzzle, solution, hostId: 'host-token' });
  registerParticipant(room, 'host-token');
  registerParticipant(room, 'guest-token');

  room.phase = 'playing';
  room.startedAt = new Date().toISOString();
  room.countdownEndsAt = room.startedAt;

  applyRoomMove(room, 'host-token', { row: 0, col: 2, value: 4 });
  applyRoomMove(room, 'guest-token', { row: 0, col: 2, value: 9 });

  const hostSnapshot = buildViewerSnapshot(room, 'host-token');
  const guestSnapshot = buildViewerSnapshot(room, 'guest-token');

  assert.equal(room.filledCells, 1);
  assert.equal(hostSnapshot.board[0][2], 4);
  assert.equal(guestSnapshot.board[0][2], 9);
  assert.equal(hostSnapshot.occupancy[0][2], 'both');
  assert.equal(guestSnapshot.occupancy[0][2], 'both');

  applyRoomMove(room, 'guest-token', { row: 0, col: 2, value: null });
  const afterClearHostSnapshot = buildViewerSnapshot(room, 'host-token');

  assert.equal(afterClearHostSnapshot.board[0][2], 4);
  assert.equal(afterClearHostSnapshot.occupancy[0][2], 'self');
});

test('shared room completion is broadcast to both players', () => {
  const solvedPuzzle = solution.map((row) => row.slice());
  solvedPuzzle[0][0] = null;
  const room = createRoomState({ roomId: 'room-4', difficulty: 'medium', puzzle: solvedPuzzle, solution, hostId: 'host-token' });
  registerParticipant(room, 'host-token');
  registerParticipant(room, 'guest-token');

  room.phase = 'playing';
  room.startedAt = new Date().toISOString();
  room.countdownEndsAt = room.startedAt;

  const result = applyRoomMove(room, 'host-token', { row: 0, col: 0, value: 5 });
  assert.equal(result.solved, true);
  assert.equal(room.solved, true);
  assert.equal(room.completedBy, 'host-token');
  assert.equal(room.completedByRole, 'host');
  assert.equal(typeof room.completedAt, 'string');
  assert.equal(typeof room.completedElapsedSeconds, 'number');

  const hostSnapshot = buildViewerSnapshot(room, 'host-token');
  const guestSnapshot = buildViewerSnapshot(room, 'guest-token');

  assert.equal(hostSnapshot.solved, true);
  assert.equal(guestSnapshot.solved, true);
  assert.equal(hostSnapshot.completedAt, guestSnapshot.completedAt);
  assert.equal(hostSnapshot.completedBy, 'host-token');
  assert.equal(guestSnapshot.completedBy, 'host-token');
  assert.equal(hostSnapshot.completedElapsedSeconds, guestSnapshot.completedElapsedSeconds);
  assert.equal(hostSnapshot.board[0][0], 5);
  assert.equal(guestSnapshot.board[0][0], null);
});

test('shared room generates attack debuff when row, col, or box is completed in battle modes', () => {
  // Setup a puzzle where row 0 only needs col 8 to complete, but row 8 has an empty cell
  const almostRow0Puzzle = solution.map((r) => r.slice());
  almostRow0Puzzle[0][8] = null;
  almostRow0Puzzle[8][8] = null;

  const room = createRoomState({
    roomId: 'room-battle-hard',
    difficulty: 'medium',
    puzzle: almostRow0Puzzle,
    solution,
    hostId: 'host-token',
    battleMode: 'hard',
  });
  registerParticipant(room, 'host-token');
  registerParticipant(room, 'guest-token');

  room.phase = 'playing';
  room.startedAt = new Date().toISOString();
  room.countdownEndsAt = room.startedAt;

  // Filling incorrect number does NOT trigger attack
  const wrongMove = applyRoomMove(room, 'host-token', { row: 0, col: 8, value: 7 });
  assert.equal(wrongMove.completedUnits.length, 0);
  assert.equal(wrongMove.attack, null);

  // Clearing cell does not trigger attack
  applyRoomMove(room, 'host-token', { row: 0, col: 8, value: null });

  // Filling the correct number completes row 0, col 8, and box 2!
  const correctVal = solution[0][8]; // 2
  const moveResult = applyRoomMove(room, 'host-token', { row: 0, col: 8, value: correctVal });

  assert.ok(moveResult.completedUnits.length > 0);
  assert.ok(moveResult.attack !== null);
  assert.equal(moveResult.attack.attackerId, 'host-token');
  assert.equal(moveResult.attack.battleMode, 'hard');
  assert.ok(['freeze', 'scramble', 'blind', 'quake'].includes(moveResult.attack.debuffType));
  assert.ok(moveResult.attack.durationMs > 0);

  // Clearing and refilling does NOT re-trigger attack for already completed units (anti-spam protection)
  applyRoomMove(room, 'host-token', { row: 0, col: 8, value: null });
  const repeatMove = applyRoomMove(room, 'host-token', { row: 0, col: 8, value: correctVal });
  assert.equal(repeatMove.completedUnits.length, 0);
  assert.equal(repeatMove.attack, null);
});

test('battleMode "off" does not produce attack debuffs', () => {
  const almostRow0Puzzle = solution.map((r) => r.slice());
  almostRow0Puzzle[0][8] = null;
  almostRow0Puzzle[8][8] = null;

  const room = createRoomState({
    roomId: 'room-battle-off',
    difficulty: 'medium',
    puzzle: almostRow0Puzzle,
    solution,
    hostId: 'host-token',
    battleMode: 'off',
  });
  registerParticipant(room, 'host-token');
  registerParticipant(room, 'guest-token');

  room.phase = 'playing';
  room.startedAt = new Date().toISOString();
  room.countdownEndsAt = room.startedAt;

  const result = applyRoomMove(room, 'host-token', { row: 0, col: 8, value: solution[0][8] });
  assert.ok(result.completedUnits.length > 0);
  assert.equal(result.attack, null); // attack is suppressed in 'off' mode
});

test('setBattleMode correctly updates room state and snapshot', () => {
  const room = createRoomState({ roomId: 'room-mode-test', hostId: 'host-token' });
  assert.equal(room.battleMode, 'normal');

  setBattleMode(room, 'hard');
  assert.equal(room.battleMode, 'hard');

  const snapshot = buildViewerSnapshot(room, 'host-token');
  assert.equal(snapshot.battleMode, 'hard');

  setBattleMode(room, 'off');
  assert.equal(room.battleMode, 'off');
});

// Cells far enough apart that filling them completes no row, column or box.
const openCells = (room) => {
  const cells = [];
  room.puzzle.forEach((row, r) => row.forEach((cell, c) => { if (cell === null) cells.push([r, c]); }));
  return cells;
};

function startDuel(options = {}) {
  const room = createRoomState({ roomId: `duel-${Math.random()}`, difficulty: 'medium', puzzle, solution, hostId: 'host-token', ...options });
  registerParticipant(room, 'guest-token');
  room.phase = 'playing';
  room.startedAt = new Date().toISOString();
  return room;
}

const play = (room, id, [row, col], extra = {}) => applyRoomMove(room, id, { row, col, value: solution[row][col], ...extra });

test('combo is counted by the server and strikes at 3, not on every hit', () => {
  const room = startDuel();
  const [a, b, c, d] = [[0, 2], [2, 0], [3, 1], [4, 2]];
  assert.equal(play(room, 'host-token', a).attack, null);
  assert.equal(play(room, 'host-token', b).combo, 2);
  const strike = play(room, 'host-token', c);
  assert.equal(strike.attack.debuffType, 'mist');
  assert.ok(strike.attack.labelKo.includes('3연속'));
  assert.equal(play(room, 'host-token', d).attack, null);
});

test('forged combos, wrong digits and refills earn nothing', () => {
  const room = startDuel({ battleMode: 'hard' });
  const wrong = applyRoomMove(room, 'host-token', { row: 0, col: 2, value: 1, combo: 9 });
  assert.equal(wrong.attack, null);
  assert.equal(wrong.correct, null, 'medium does not reveal mistakes');
  for (let i = 0; i < 6; i += 1) {
    applyRoomMove(room, 'host-token', { row: 0, col: 2, value: null });
    assert.ok(play(room, 'host-token', [0, 2]).combo <= 1);
  }
});

test('shield blocks one attack and is used up', () => {
  const room = startDuel();
  room.players.set('host-token', { energy: 6, shield: 0, combo: 0, lastCorrectAt: 0, correctCells: new Set(), freezeUntil: 0 });
  const first = applySkill(room, 'host-token', 'ink');
  const second = applySkill(room, 'host-token', 'ink');
  assert.equal(first.blocked, true);
  assert.equal(second.blocked, false);
  assert.equal(second.targetId, 'guest-token');
  assert.ok(second.id > first.id);
  assert.equal(buildViewerSnapshot(room, 'host-token').self.energy, 2);
  assert.throws(() => applySkill(room, 'host-token', 'freeze'), /energy/);
  assert.throws(() => applySkill(room, 'host-token', 'constructor'), /Unknown skill/);
});

test('freeze cannot be chained', () => {
  const room = startDuel();
  buildViewerSnapshot(room, 'host-token');
  room.players.get('guest-token').shield = 0;
  room.players.get('host-token').energy = 6;
  assert.equal(applySkill(room, 'host-token', 'freeze').debuffType, 'freeze');
  room.players.get('host-token').energy = 6;
  assert.throws(() => applySkill(room, 'host-token', 'freeze'), /immune/);
  assert.equal(room.players.get('host-token').energy, 6);
});

test('energy charges on completed units, with a bonus when far behind', () => {
  const room = startDuel();
  buildViewerSnapshot(room, 'host-token');
  const row0 = openCells(room).filter(([r]) => r === 0);
  row0.forEach((cell) => { room.players.get('host-token').lastCorrectAt = 0; play(room, 'host-token', cell); });
  assert.equal(room.players.get('host-token').energy, 3);

  openCells(room).filter(([r]) => r >= 4).slice(0, 20).forEach(([row, col]) => {
    applyRoomMove(room, 'host-token', { row, col, value: solution[row][col] % 9 + 1 });
  });
  row0.forEach((cell) => { buildViewerSnapshot(room, 'guest-token'); room.players.get('guest-token').lastCorrectAt = 0; play(room, 'guest-token', cell); });
  assert.equal(room.players.get('guest-token').energy, 4);
});

test('leaving a live duel forfeits it and frees the seat', () => {
  const room = startDuel();
  leaveRoom(room, 'host-token');
  assert.equal(room.solved, true);
  assert.equal(room.completedBy, 'guest-token');
  assert.equal(room.finishReason, 'forfeit');
  assert.equal(room.participants.get('guest-token').role, 'host');
  assert.equal(registerParticipant(room, 'third-token').role, 'guest');
});

test('a dropped player loses after the grace period, unless both dropped', () => {
  const room = startDuel();
  disconnectParticipant(room, 'guest-token');
  assert.equal(tickRoom(room, Date.now() + 59000), false);
  assert.equal(room.solved, false);
  disconnectParticipant(room, 'host-token');
  tickRoom(room, Date.now() + 120000);
  assert.equal(room.solved, false);
  registerParticipant(room, 'host-token');
  assert.equal(tickRoom(room, Date.now() + 61000), true);
  assert.equal(room.completedBy, 'host-token');
  assert.equal(room.finishReason, 'disconnect');
});

test('rematch needs both players and keeps the series score', () => {
  const room = startDuel();
  assert.throws(() => requestRematch(room, 'host-token'), /in progress/);
  openCells(room).forEach((cell) => play(room, 'host-token', cell));
  assert.equal(room.solved, true);
  requestRematch(room, 'guest-token');
  assert.equal(room.solved, true);
  assert.equal(buildViewerSnapshot(room, 'host-token').players.find((p) => p.id === 'guest-token').wantsRematch, true);
  requestRematch(room, 'host-token');
  assert.equal(room.phase, 'countdown');
  assert.equal(room.solved, false);
  assert.equal(room.lastAttack, null);
  assert.equal(buildViewerSnapshot(room, 'host-token').players.find((p) => p.id === 'host-token').wins, 1);
  leaveRoom(room, 'guest-token');
});

test('live snapshots hide the solution and other players\' ids', () => {
  const room = startDuel();
  play(room, 'host-token', [0, 2]);
  applySkill(room, 'host-token', 'ink');
  const view = maskSnapshot(room, 'guest-token', buildViewerSnapshot(room, 'guest-token'));
  assert.equal(view.solution, null);
  assert.ok(!JSON.stringify(view).includes('host-token'));
  assert.ok(view.participants.some((p) => p.id === 'guest-token'));
  leaveRoom(room, 'guest-token');
  assert.ok(buildViewerSnapshot(room, 'host-token').solution);
});

test('1:1 match starts 5-second countdown when second player joins', () => {
  const room = createRoomState({
    roomId: 'room-countdown-test',
    difficulty: 'medium',
    puzzle,
    solution,
    hostId: 'host-player',
  });
  registerParticipant(room, 'host-player');
  assert.equal(room.phase, 'lobby');
  assert.equal(room.countdownEndsAt, null);

  // Second player joins -> triggers countdown
  registerParticipant(room, 'guest-player');
  assert.equal(room.phase, 'countdown');
  assert.ok(room.countdownEndsAt);
  const diff = new Date(room.countdownEndsAt).getTime() - Date.now();
  assert.ok(diff > 4000 && diff <= 5500, `Countdown should be approximately 5 seconds, got ${diff}ms`);
});


