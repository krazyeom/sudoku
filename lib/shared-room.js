const { generatePuzzle } = require('./sudoku.js');

const countdownTimers = new Map();
const ACTIVE_PARTICIPANT_TTL_MS = 15000;
const FORFEIT_GRACE_MS = 60000;
const COMBO_WINDOW_MS = 4500;
const FREEZE_IMMUNITY_MS = 4000;
const MAX_ENERGY = 6;
const MAX_SHIELD = 3;
const COMEBACK_GAP = 8;
const START_SHIELD = { hard: 1, normal: 1, easy: 2, off: 0 };
const SKILLS = {
  shield: { cost: 2 },
  ink: { cost: 2, debuffType: 'blind', durationMs: 4000, labelKo: '먹물 투척', labelEn: 'Ink Bomb' },
  scramble: { cost: 3, debuffType: 'scramble', durationMs: 5000, labelKo: '키패드 교란', labelEn: 'Keypad Hack' },
  freeze: { cost: 4, debuffType: 'freeze', durationMs: 3000, labelKo: '절대 영도', labelEn: 'Absolute Zero' },
};
let snapshotSeq = 0;

function cloneGrid(grid) {
  return grid.map((row) => [...row]);
}

function createCell(value, ownerId, kind, claims = []) {
  return { value, ownerId, kind, claims };
}

function makeId(prefix) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  let suffix = '';
  for (let index = 0; index < 8; index += 1) {
    suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `${prefix}-${suffix}`;
}

function createEmptyCells() {
  return Array.from({ length: 9 }, () =>
    Array.from({ length: 9 }, () => createCell(null, null, 'empty', [])),
  );
}

function getCellClaims(cell) {
  return Array.isArray(cell.claims) ? cell.claims : [];
}

function syncCellFromClaims(cell) {
  if (cell.kind === 'clue') return;
  const claims = getCellClaims(cell);
  if (claims.length === 0) {
    cell.value = null;
    cell.ownerId = null;
    cell.kind = 'empty';
    cell.claims = [];
    return;
  }
  const latest = claims[claims.length - 1];
  cell.value = latest.value;
  cell.ownerId = latest.participantId;
  cell.kind = 'move';
}

function setCellClaim(cell, participantId, value) {
  const claims = getCellClaims(cell).filter((claim) => claim.participantId !== participantId);
  claims.push({ participantId, value });
  cell.claims = claims;
  syncCellFromClaims(cell);
}

function clearCellClaim(cell, participantId) {
  const before = getCellClaims(cell).length;
  const claims = getCellClaims(cell).filter((claim) => claim.participantId !== participantId);
  cell.claims = claims;
  syncCellFromClaims(cell);
  return before > 0 && claims.length === 0;
}

function elapsedSecondsSince(isoTime) {
  if (!isoTime) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(isoTime).getTime()) / 1000));
}

function isActivePlayer(participant) {
  return Boolean(participant) && participant.role !== 'spectator';
}

function opponentOf(room, participantId) {
  for (const participant of room.participants.values()) {
    if (isActivePlayer(participant) && participant.id !== participantId) return participant;
  }
  return null;
}

// Per-round battle resources. Everything that affects the opponent is decided here, never by the client.
function getPlayer(room, participantId) {
  let player = room.players.get(participantId);
  if (!player) {
    player = {
      energy: room.battleMode === 'off' ? 0 : 2,
      shield: START_SHIELD[room.battleMode] ?? 1,
      combo: 0,
      lastCorrectAt: 0,
      correctCells: new Set(),
      freezeUntil: 0,
    };
    room.players.set(participantId, player);
  }
  return player;
}

function countFilled(room, participantId) {
  let filled = 0;
  for (const row of room.cells) {
    for (const cell of row) {
      if (cell.kind !== 'clue' && getCellClaims(cell).some((claim) => claim.participantId === participantId)) filled += 1;
    }
  }
  return filled;
}

function gainEnergy(room, participantId, amount) {
  if (room.battleMode === 'off') return;
  const player = getPlayer(room, participantId);
  const opponent = opponentOf(room, participantId);
  const behind = opponent && countFilled(room, opponent.id) - countFilled(room, participantId) >= COMEBACK_GAP;
  player.energy = Math.min(MAX_ENERGY, player.energy + amount + (behind ? 1 : 0));
}

function launchAttack(room, attacker, info, units = []) {
  const target = opponentOf(room, attacker.id);
  if (!target) return null;
  const now = Date.now();
  const defender = getPlayer(room, target.id);
  let effect = info;
  if (info.debuffType === 'freeze' && now < defender.freezeUntil + FREEZE_IMMUNITY_MS) {
    effect = { debuffType: 'quake', durationMs: 2400, labelKo: '글리치 지진', labelEn: 'Glitch Quake' };
  }
  const blocked = defender.shield > 0;
  if (blocked) defender.shield -= 1;
  else if (effect.debuffType === 'freeze') defender.freezeUntil = now + effect.durationMs;

  room.attackSeq += 1;
  room.lastAttack = {
    id: room.attackSeq,
    attackerId: attacker.id,
    attackerRole: attacker.role,
    targetId: target.id,
    debuffType: effect.debuffType,
    durationMs: effect.durationMs,
    labelKo: effect.labelKo,
    labelEn: effect.labelEn,
    units,
    blocked,
    battleMode: room.battleMode,
    timestamp: now,
  };
  return room.lastAttack;
}

function markRoomCompleted(room, participantId, reason = 'solved') {
  if (room.solved) return;
  room.finishReason = reason;
  room.rematch.clear();
  room.series.set(participantId, (room.series.get(participantId) ?? 0) + 1);
  const participant = room.participants.get(participantId);
  room.solved = true;
  room.completedAt = new Date().toISOString();
  room.completedBy = participantId;
  room.completedByRole = participant?.role ?? null;
  room.completedElapsedSeconds = elapsedSecondsSince(room.startedAt);
}

function countFillableCells(puzzle) {
  return puzzle.flat().filter((cell) => cell === null).length;
}

function isViewerSolved(room, participantId) {
  if (room.phase !== 'playing' || !participantId) return false;
  for (let row = 0; row < 9; row += 1) {
    for (let col = 0; col < 9; col += 1) {
      const cell = room.cells[row][col];
      if (cell.kind === 'clue') continue;
      const claim = getCellClaims(cell).find((entry) => entry.participantId === participantId);
      if (!claim || claim.value !== room.solution[row][col]) return false;
    }
  }
  return true;
}

function getConnectedActiveCount(room) {
  const now = Date.now();
  let activeCount = 0;
  for (const participant of room.participants.values()) {
    if (participant.connected && participant.lastSeenAt) {
      const lastSeenAt = new Date(participant.lastSeenAt).getTime();
      if (Number.isFinite(lastSeenAt) && now - lastSeenAt > ACTIVE_PARTICIPANT_TTL_MS) {
        participant.connected = false;
        participant.disconnectedAt = now;
      }
    }
    if (participant.connected && participant.role !== 'spectator') {
      activeCount += 1;
    }
  }
  return activeCount;
}

function clearCountdownTimer(roomId) {
  const timer = countdownTimers.get(roomId);
  if (timer) {
    clearTimeout(timer);
    countdownTimers.delete(roomId);
  }
}

function notifyRoom(room) {
  if (typeof room.onStateChange === 'function') {
    room.onStateChange(room);
  }
}

function startCountdown(room) {
  clearCountdownTimer(room.roomId);
  const now = new Date().toISOString();
  room.phase = 'countdown';
  room.countdownEndsAt = new Date(Date.now() + 5000).toISOString();
  room.startedAt = null;
  room.updatedAt = now;
  notifyRoom(room);

  const timer = setTimeout(() => {
    countdownTimers.delete(room.roomId);
    const activeRoom = room;
    if (!activeRoom || activeRoom.phase !== 'countdown') return;
    if (getConnectedActiveCount(activeRoom) < 2) {
      refreshRoomPhase(activeRoom);
      return;
    }
    const countdownEndsAt = activeRoom.countdownEndsAt ? new Date(activeRoom.countdownEndsAt).getTime() : 0;
    if (Date.now() < countdownEndsAt) {
      const delay = Math.max(0, countdownEndsAt - Date.now());
      countdownTimers.set(activeRoom.roomId, setTimeout(() => {
        countdownTimers.delete(activeRoom.roomId);
        refreshRoomPhase(activeRoom);
      }, delay));
      return;
    }
    startPlaying(activeRoom);
    notifyRoom(activeRoom);
  }, 5000);

  countdownTimers.set(room.roomId, timer);
}

function startPlaying(room) {
  clearCountdownTimer(room.roomId);
  room.phase = 'playing';
  if (!room.startedAt) {
    room.players.clear();
    room.startedAt = new Date().toISOString();
  }
  room.countdownEndsAt = room.countdownEndsAt ?? room.startedAt;
  room.updatedAt = new Date().toISOString();
  notifyRoom(room);
}

function resetToLobby(room) {
  clearCountdownTimer(room.roomId);
  room.phase = 'lobby';
  room.countdownEndsAt = null;
  room.startedAt = null;
  room.updatedAt = new Date().toISOString();
  notifyRoom(room);
}

function refreshRoomPhase(room) {
  const activeCount = getConnectedActiveCount(room);
  if (room.phase === 'playing') {
    return;
  }
  if (room.phase === 'countdown') {
    if (activeCount < 2) {
      resetToLobby(room);
      return;
    }
    const countdownEndsAt = room.countdownEndsAt ? new Date(room.countdownEndsAt).getTime() : 0;
    if (Date.now() >= countdownEndsAt) {
      startPlaying(room);
    }
    return;
  }
  if (activeCount >= 2) {
    startCountdown(room);
  }
}

function computeOwnerRole(room, participantId) {
  if (!participantId) return 'spectator';
  const participant = room.participants.get(participantId);
  if (!participant) return 'spectator';
  return participant.role;
}

function createRoomState(options = {}) {
  const puzzleData = options.puzzle && options.solution
    ? {
        puzzle: cloneGrid(options.puzzle),
        solution: cloneGrid(options.solution),
        clueCount: options.puzzle.flat().filter((cell) => cell !== null).length,
        difficulty: options.difficulty ?? 'medium',
      }
    : generatePuzzle(options.difficulty ?? 'medium');

  const roomId = options.roomId ?? makeId('room');
  const hostId = options.hostId ?? makeId('p');
  const cells = createEmptyCells();
  let filledCells = 0;

  for (let row = 0; row < 9; row += 1) {
    for (let col = 0; col < 9; col += 1) {
      const value = puzzleData.puzzle[row][col];
      if (value === null) continue;
      cells[row][col] = createCell(value, 'system', 'clue');
    }
  }

  const room = {
    roomId,
    difficulty: puzzleData.difficulty,
    puzzle: puzzleData.puzzle,
    solution: puzzleData.solution,
    clueCount: puzzleData.clueCount,
    cells,
    participants: new Map(),
    phase: 'lobby',
    countdownEndsAt: null,
    startedAt: null,
    solved: false,
    completedAt: null,
    completedBy: null,
    completedByRole: null,
    completedElapsedSeconds: null,
    filledCells,
    fillableCells: countFillableCells(puzzleData.puzzle),
    battleMode: options.battleMode ?? 'normal',
    completedUnits: new Map(),
    lastAttack: null,
    attackSeq: 0,
    players: new Map(),
    series: new Map(),
    rematch: new Set(),
    aliases: new Map(),
    finishReason: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  room.participants.set(hostId, {
    id: hostId,
    role: 'host',
    connected: true,
    connectedAt: Date.now(),
    disconnectedAt: null,
    joinedAt: new Date().toISOString(),
  });

  return room;
}

// Returns true when the participant had been away and is now back.
function touchParticipant(room, participantId) {
  const participant = room.participants.get(participantId);
  if (!participant) return false;
  const returned = !participant.connected;
  if (returned) participant.connectedAt = Date.now();
  participant.connected = true;
  participant.disconnectedAt = null;
  participant.lastSeenAt = new Date().toISOString();
  return returned;
}

function registerParticipant(room, participantId) {
  const existing = room.participants.get(participantId);
  if (existing) {
    touchParticipant(room, participantId);
    refreshRoomPhase(room);
    return existing;
  }

  const roleCounts = Array.from(room.participants.values()).reduce(
    (counts, participant) => {
      if (participant.role === 'host') counts.host += 1;
      else if (participant.role === 'guest') counts.guest += 1;
      return counts;
    },
    { host: 0, guest: 0 },
  );

  const role = roleCounts.guest === 0 && roleCounts.host > 0 ? 'guest' : roleCounts.host === 0 ? 'host' : 'spectator';
  const participant = {
    id: participantId,
    role,
    connected: true,
    connectedAt: Date.now(),
    disconnectedAt: null,
    joinedAt: new Date().toISOString(),
    lastSeenAt: new Date().toISOString(),
  };
  room.participants.set(participantId, participant);
  refreshRoomPhase(room);
  return participant;
}

function disconnectParticipant(room, participantId) {
  const participant = room.participants.get(participantId);
  if (!participant) return;
  if (participant.connected) participant.disconnectedAt = Date.now();
  participant.connected = false;
  participant.lastSeenAt = new Date().toISOString();
  refreshRoomPhase(room);
}

function isMatchLive(room) {
  return room.phase === 'playing' && !room.solved;
}

// Leaving for good: a player who quits a live match loses it, and the seat is freed for someone else.
function leaveRoom(room, participantId) {
  const participant = room.participants.get(participantId);
  if (!participant) return;
  if (isActivePlayer(participant) && isMatchLive(room)) {
    const opponent = opponentOf(room, participantId);
    if (opponent) markRoomCompleted(room, opponent.id, 'forfeit');
  }
  room.participants.delete(participantId);
  room.rematch.delete(participantId);
  room.series.delete(participantId);
  if (participant.role === 'host') {
    const guest = [...room.participants.values()].find((entry) => entry.role === 'guest');
    if (guest) guest.role = 'host';
  }
  room.updatedAt = new Date().toISOString();
  refreshRoomPhase(room);
}

function forfeitDeadline(room, participant) {
  if (!isMatchLive(room) || !isActivePlayer(participant) || participant.connected || !participant.disconnectedAt) return null;
  const opponent = opponentOf(room, participant.id);
  if (!opponent?.connected) return null;
  // If both dropped, whoever returns first still has to wait the full grace period.
  return Math.max(participant.disconnectedAt, opponent.connectedAt ?? 0) + FORFEIT_GRACE_MS;
}

// Called periodically. Returns true when clients need a new snapshot.
function tickRoom(room, now = Date.now()) {
  const presence = () => [...room.participants.values()].map((entry) => entry.connected).join();
  const before = presence();
  getConnectedActiveCount(room);
  let changed = before !== presence();
  for (const participant of room.participants.values()) {
    const deadline = forfeitDeadline(room, participant);
    if (deadline !== null && now >= deadline) {
      markRoomCompleted(room, opponentOf(room, participant.id).id, 'disconnect');
      changed = true;
    }
  }
  return changed;
}

// Both connected players must agree. A player left alone goes back to waiting for a new opponent.
function requestRematch(room, participantId) {
  if (!room.solved) throw new Error('Match in progress');
  if (!isActivePlayer(room.participants.get(participantId))) throw new Error('Spectator cannot edit the room');
  room.rematch.add(participantId);
  const waiting = [...room.participants.values()].filter(
    (entry) => isActivePlayer(entry) && entry.connected && !room.rematch.has(entry.id),
  );
  if (waiting.length === 0) resetRoom(room);
}

function applySkill(room, participantId, skillId) {
  const participant = room.participants.get(participantId);
  if (!isActivePlayer(participant)) throw new Error('Spectator cannot edit the room');
  if (!isMatchLive(room)) throw new Error('Room is not ready yet');
  if (room.battleMode === 'off') throw new Error('Skills are disabled');
  if (!Object.hasOwn(SKILLS, skillId)) throw new Error('Unknown skill');
  const skill = SKILLS[skillId];
  const player = getPlayer(room, participantId);
  if (player.energy < skill.cost) throw new Error('Not enough energy');

  if (skillId === 'shield') {
    if (player.shield >= MAX_SHIELD) throw new Error('Shield is full');
    player.energy -= skill.cost;
    player.shield += 1;
    return null;
  }
  const opponent = opponentOf(room, participantId);
  if (!opponent) throw new Error('No opponent');
  if (skillId === 'freeze' && Date.now() < getPlayer(room, opponent.id).freezeUntil + FREEZE_IMMUNITY_MS) {
    throw new Error('Opponent is immune');
  }
  player.energy -= skill.cost;
  const durationMs = room.battleMode === 'easy' ? Math.round(skill.durationMs * 0.7) : skill.durationMs;
  return launchAttack(room, participant, { ...skill, durationMs });
}

function resetRoom(room, options = {}) {
  const nextPuzzle = options.puzzle && options.solution
    ? {
        puzzle: cloneGrid(options.puzzle),
        solution: cloneGrid(options.solution),
        clueCount: options.puzzle.flat().filter((cell) => cell !== null).length,
        difficulty: options.difficulty ?? room.difficulty,
      }
    : generatePuzzle(options.difficulty ?? room.difficulty);

  room.difficulty = nextPuzzle.difficulty;
  room.puzzle = nextPuzzle.puzzle;
  room.solution = nextPuzzle.solution;
  room.clueCount = nextPuzzle.clueCount;
  room.cells = createEmptyCells();
  room.filledCells = 0;
  room.fillableCells = countFillableCells(nextPuzzle.puzzle);
  room.completedUnits = new Map();
  room.lastAttack = null;
  room.players.clear();
  room.rematch.clear();
  room.finishReason = null;
  if (options.battleMode) {
    room.battleMode = options.battleMode;
  }
  room.solved = false;
  room.completedAt = null;
  room.completedBy = null;
  room.completedByRole = null;
  room.completedElapsedSeconds = null;
  room.updatedAt = new Date().toISOString();

  for (let row = 0; row < 9; row += 1) {
    for (let col = 0; col < 9; col += 1) {
      const value = nextPuzzle.puzzle[row][col];
      if (value === null) continue;
      room.cells[row][col] = createCell(value, 'system', 'clue', []);
    }
  }

  resetToLobby(room);
  refreshRoomPhase(room);
}

function getParticipantCellValue(cell, participantId) {
  if (cell.kind === 'clue') return cell.value;
  const claims = getCellClaims(cell);
  const selfClaim = claims.find((entry) => entry.participantId === participantId);
  return selfClaim ? selfClaim.value : null;
}

function checkUnitsCompleted(room, participantId, row, col) {
  if (room.phase !== 'playing' || !participantId) return [];
  const newlyCompleted = [];
  if (!room.completedUnits) {
    room.completedUnits = new Map();
  }
  let userUnits = room.completedUnits.get(participantId);
  if (!userUnits) {
    userUnits = new Set();
    room.completedUnits.set(participantId, userUnits);
  }

  // 1. Check Row
  const rowKey = `row-${row}`;
  if (!userUnits.has(rowKey)) {
    let rowOk = true;
    for (let c = 0; c < 9; c += 1) {
      const val = getParticipantCellValue(room.cells[row][c], participantId);
      if (val !== room.solution[row][c]) {
        rowOk = false;
        break;
      }
    }
    if (rowOk) {
      userUnits.add(rowKey);
      newlyCompleted.push({ type: 'row', index: row, key: rowKey });
    }
  }

  // 2. Check Col
  const colKey = `col-${col}`;
  if (!userUnits.has(colKey)) {
    let colOk = true;
    for (let r = 0; r < 9; r += 1) {
      const val = getParticipantCellValue(room.cells[r][col], participantId);
      if (val !== room.solution[r][col]) {
        colOk = false;
        break;
      }
    }
    if (colOk) {
      userUnits.add(colKey);
      newlyCompleted.push({ type: 'col', index: col, key: colKey });
    }
  }

  // 3. Check 3x3 Box
  const boxRow = Math.floor(row / 3);
  const boxCol = Math.floor(col / 3);
  const boxIndex = boxRow * 3 + boxCol;
  const boxKey = `box-${boxIndex}`;
  if (!userUnits.has(boxKey)) {
    let boxOk = true;
    const rStart = boxRow * 3;
    const cStart = boxCol * 3;
    for (let r = rStart; r < rStart + 3; r += 1) {
      for (let c = cStart; c < cStart + 3; c += 1) {
        const val = getParticipantCellValue(room.cells[r][c], participantId);
        if (val !== room.solution[r][c]) {
          boxOk = false;
          break;
        }
      }
      if (!boxOk) break;
    }
    if (boxOk) {
      userUnits.add(boxKey);
      newlyCompleted.push({ type: 'box', index: boxIndex, key: boxKey });
    }
  }

  return newlyCompleted;
}

function pickDebuffForBattle(battleMode, units) {
  if (!battleMode || battleMode === 'off') return null;
  const unit = units[0];
  if (battleMode === 'easy') {
    if (unit?.type === 'box') {
      return { debuffType: 'mist', durationMs: 2800, labelKo: '안개 스모크', labelEn: 'Smoke Mist' };
    }
    return { debuffType: 'quake', durationMs: 2200, labelKo: '미세 진동', labelEn: 'Mild Quake' };
  }
  if (battleMode === 'normal') {
    if (unit?.type === 'box') {
      return { debuffType: 'scramble', durationMs: 4000, labelKo: '키패드 셔플', labelEn: 'Keypad Shuffle' };
    }
    if (unit?.type === 'row') {
      return { debuffType: 'blind', durationMs: 3800, labelKo: '잉크 블러', labelEn: 'Ink Blur' };
    }
    return { debuffType: 'quake', durationMs: 3200, labelKo: '보드 지진', labelEn: 'Board Quake' };
  }
  // hard
  if (unit?.type === 'box') {
    return { debuffType: 'freeze', durationMs: 2500, labelKo: '빙결 (입력 잠금)', labelEn: 'Freeze (Input Lock)' };
  }
  if (unit?.type === 'row') {
    return { debuffType: 'scramble', durationMs: 5500, labelKo: '키패드 대혼란', labelEn: 'Keypad Chaos' };
  }
  if (unit?.type === 'col') {
    return { debuffType: 'blind', durationMs: 5000, labelKo: '먹물 테러', labelEn: 'Ink Splatter' };
  }
  return { debuffType: 'quake', durationMs: 3800, labelKo: '글리치 지진', labelEn: 'Glitch Quake' };
}

function setBattleMode(room, battleMode) {
  const validModes = ['hard', 'normal', 'easy', 'off'];
  room.battleMode = validModes.includes(battleMode) ? battleMode : 'normal';
  room.updatedAt = new Date().toISOString();
  notifyRoom(room);
  return room.battleMode;
}

function applyRoomMove(room, participantId, move) {
  if (room.phase !== 'playing') {
    throw new Error('Room is not ready yet');
  }
  if (room.solved) {
    throw new Error('Room already solved');
  }

  const participant = room.participants.get(participantId);
  if (!participant) {
    throw new Error('Unknown participant');
  }
  if (participant.role === 'spectator') {
    throw new Error('Spectator cannot edit the room');
  }

  const { row, col, value } = move;
  const cell = Number.isInteger(row) && Number.isInteger(col) ? room.cells[row]?.[col] : null;
  if (!cell) {
    throw new Error('Invalid cell');
  }
  if (cell.kind === 'clue') {
    throw new Error('Cannot edit a clue cell');
  }

  if (value === null) {
    const hadClaims = getCellClaims(cell).length;
    const removedLastClaim = clearCellClaim(cell, participantId);
    if (hadClaims > 0 && removedLastClaim) {
      room.filledCells -= 1;
    }
    room.updatedAt = new Date().toISOString();
    const solved = isViewerSolved(room, participantId);
    if (solved) markRoomCompleted(room, participantId);
    return {
      type: 'cell-cleared',
      row,
      col,
      ownerId: participantId,
      solved: room.solved,
      completedAt: room.completedAt,
      completedBy: room.completedBy,
      completedByRole: room.completedByRole,
      completedElapsedSeconds: room.completedElapsedSeconds,
      completedUnits: [],
      combo: 0,
      correct: null,
      attack: null,
    };
  }

  if (!Number.isInteger(value) || value < 1 || value > 9) {
    throw new Error('Invalid value');
  }

  const hadClaims = getCellClaims(cell).length;
  setCellClaim(cell, participantId, value);
  if (hadClaims === 0) room.filledCells += 1;
  room.updatedAt = new Date().toISOString();

  const completedUnits = checkUnitsCompleted(room, participantId, row, col);
  const player = getPlayer(room, participantId);
  const correct = value === room.solution[row][col];
  const cellKey = `${row}-${col}`;
  let combo = 0;
  if (!correct) {
    player.combo = 0;
  } else if (!player.correctCells.has(cellKey)) {
    // Each cell counts once, so erasing and refilling cannot farm combos.
    const now = Date.now();
    player.correctCells.add(cellKey);
    player.combo = now - player.lastCorrectAt <= COMBO_WINDOW_MS ? player.combo + 1 : 1;
    player.lastCorrectAt = now;
    combo = player.combo;
  }
  // Attack on 3, 5, 8, 11… rather than on every hit, which used to lock the opponent out.
  const comboStrike = combo === 3 || (combo >= 5 && (combo - 5) % 3 === 0);
  if (combo === 3 && room.battleMode !== 'off') player.shield = Math.min(MAX_SHIELD, player.shield + 1);
  if (completedUnits.length > 0) gainEnergy(room, participantId, completedUnits.length);
  if (comboStrike) gainEnergy(room, participantId, 1);

  let attack = null;
  if (completedUnits.length > 0 && room.battleMode !== 'off') {
    const debuffInfo = pickDebuffForBattle(room.battleMode, completedUnits);
    if (debuffInfo) attack = launchAttack(room, participant, debuffInfo, completedUnits);
  } else if (comboStrike && room.battleMode !== 'off') {
    const isSuper = combo >= 5;
    let debuffType = 'quake';
    let durationMs = 2400;
    if (room.battleMode === 'hard') {
      debuffType = isSuper ? 'freeze' : 'scramble';
      durationMs = isSuper ? 3000 : 4200;
    } else if (room.battleMode === 'normal') {
      debuffType = isSuper ? 'scramble' : 'mist';
      durationMs = isSuper ? 3800 : 3200;
    }
    attack = launchAttack(room, participant, {
      debuffType,
      durationMs,
      labelKo: `${combo}연속 정답 기습 공격!`,
      labelEn: `${combo}x Combo Surprise Blitz!`,
    });
  }

  const solved = isViewerSolved(room, participantId);
  if (solved) markRoomCompleted(room, participantId);

  return {
    type: 'cell-updated',
    row,
    col,
    value,
    ownerId: participantId,
    solved: room.solved,
    completedAt: room.completedAt,
    completedBy: room.completedBy,
    completedByRole: room.completedByRole,
    completedElapsedSeconds: room.completedElapsedSeconds,
    completedUnits,
    combo,
    // Medium and hard never reveal mistakes.
    correct: room.difficulty === 'easy' ? correct : null,
    attack,
  };
}

function buildViewerSnapshot(room, participantId = null) {
  refreshRoomPhase(room);
  const viewerRole = computeOwnerRole(room, participantId);
  const isPlaying = room.phase === 'playing';
  const board = isPlaying
    ? room.cells.map((row, rowIndex) =>
        row.map((cell, colIndex) => {
          if (cell.kind === 'clue') return cell.value;
          const selfClaim = participantId ? getCellClaims(cell).find((entry) => entry.participantId === participantId) : null;
          if (selfClaim) return selfClaim.value;
          return null;
        }),
      )
    : null;
  const occupancy = isPlaying
    ? room.cells.map((row) =>
        row.map((cell) => {
          if (cell.kind === 'clue') return 'clue';
          const claims = getCellClaims(cell);
          if (claims.length === 0) return 'empty';
          const selfClaim = participantId ? claims.find((entry) => entry.participantId === participantId) : null;
          const otherClaims = claims.filter((entry) => entry.participantId !== participantId);
          if (selfClaim && otherClaims.length > 0) return 'both';
          if (selfClaim) return 'self';
          return 'other';
        }),
      )
    : null;

  const viewer = room.participants.get(participantId);
  const viewerPlayer = isPlaying && isActivePlayer(viewer) ? getPlayer(room, participantId) : null;
  snapshotSeq += 1;

  return {
    seq: snapshotSeq,
    serverNow: Date.now(),
    finishReason: room.finishReason,
    fillableCells: room.fillableCells,
    self: viewerPlayer ? { energy: viewerPlayer.energy, shield: viewerPlayer.shield } : null,
    players: Array.from(room.participants.values()).filter(isActivePlayer).map((participant) => ({
      id: participant.id,
      role: participant.role,
      connected: participant.connected,
      wins: room.series.get(participant.id) ?? 0,
      shield: isPlaying ? getPlayer(room, participant.id).shield : 0,
      filled: isPlaying ? countFilled(room, participant.id) : 0,
      wantsRematch: room.rematch.has(participant.id),
      forfeitAt: forfeitDeadline(room, participant),
    })),
    roomId: room.roomId,
    difficulty: room.difficulty,
    clueCount: room.clueCount,
    phase: room.phase,
    battleMode: room.battleMode ?? 'normal',
    lastAttack: room.lastAttack ?? null,
    countdownEndsAt: room.countdownEndsAt,
    startedAt: room.startedAt,
    puzzle: isPlaying ? cloneGrid(room.puzzle) : null,
    // Never sent while the match is live: it would be readable in the browser's network tab.
    solution: isPlaying && room.solved ? cloneGrid(room.solution) : null,
    board,
    occupancy,
    solved: room.solved,
    completedAt: room.completedAt,
    completedBy: room.completedBy,
    completedByRole: room.completedByRole,
    completedElapsedSeconds: room.completedElapsedSeconds,
    viewerRole,
    participants: Array.from(room.participants.values()).map((participant) => ({
      id: participant.id,
      role: participant.role,
      connected: participant.connected,
      joinedAt: participant.joinedAt,
      lastSeenAt: participant.lastSeenAt ?? null,
    })),
    updatedAt: room.updatedAt,
  };
}

// Participant ids double as credentials, so viewers only ever see their own.
function maskId(room, viewerId, id) {
  if (!id || id === viewerId) return id ?? null;
  if (!room.aliases.has(id)) room.aliases.set(id, `player-${room.aliases.size + 1}`);
  return room.aliases.get(id);
}

function maskAttack(room, viewerId, attack) {
  return attack && {
    ...attack,
    attackerId: maskId(room, viewerId, attack.attackerId),
    targetId: maskId(room, viewerId, attack.targetId),
  };
}

function maskSnapshot(room, viewerId, snapshot) {
  const mask = (entry) => ({ ...entry, id: maskId(room, viewerId, entry.id) });
  return {
    ...snapshot,
    completedBy: maskId(room, viewerId, snapshot.completedBy),
    lastAttack: maskAttack(room, viewerId, snapshot.lastAttack),
    participants: snapshot.participants.map(mask),
    players: snapshot.players.map(mask),
  };
}

module.exports = {
  touchParticipant,
  leaveRoom,
  tickRoom,
  isMatchLive,
  requestRematch,
  applySkill,
  maskId,
  maskAttack,
  maskSnapshot,
  createRoomState,
  registerParticipant,
  disconnectParticipant,
  resetRoom,
  applyRoomMove,
  buildViewerSnapshot,
  setBattleMode,
};
