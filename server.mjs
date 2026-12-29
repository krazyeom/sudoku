import { openLeague } from './lib/league.mjs';
import { reminders } from './lib/reminders.mjs';
import { commerce } from './lib/commerce.mjs';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import next from 'next';
import { WebSocketServer } from 'ws';
import { canMatch, findPairs } from './lib/matchmaking.js';
import {
  applyRoomMove,
  applySkill,
  buildViewerSnapshot,
  createRoomState,
  disconnectParticipant,
  isMatchLive,
  leaveRoom,
  maskAttack,
  maskId,
  maskSnapshot,
  registerParticipant,
  requestRematch,
  resetRoom,
  setBattleMode,
  tickRoom,
  touchParticipant,
} from './lib/shared-room.js';

const dev = process.env.NODE_ENV !== 'production';
const port = Number.parseInt(process.env.PORT ?? '6767', 10);
const app = next({ dev, hostname: '0.0.0.0', port });
const handle = app.getRequestHandler();

const rooms = new Map();
const socketState = new Map();

// Room ids that were merged into another room, so clients still using the old id keep working.
const movedRooms = new Map();
const MATCH_IDLE_MS = 15_000;

// The matchmaking entry for a ranked room with one player looking for an opponent, or null.
function searchEntry(room) {
  if (!room.quickMatch || room.phase !== 'lobby' || room.participants.size !== 1) {
    room.waitingSince = null;
    return null;
  }
  room.waitingSince ??= Date.now();
  const [player] = room.participants.values();
  if (!player.connected || Date.now() - Date.parse(player.lastSeenAt) >= MATCH_IDLE_MS) return null;
  const account = room.accounts.get(player.id);
  return { room, playerId: player.id, account, tier: league.tier(account), battleMode: room.battleMode, difficulty: room.difficulty, since: room.waitingSince };
}

function seatPlayer(room, participantId, account) {
  room.accounts.set(participantId, account);
  registerParticipant(room, participantId);
  touchParticipant(room, participantId);
  syncRoom(room);
}

function matchWaitingPlayers() {
  for (const room of rooms.values()) {
    if (!room.quickMatch || room.phase !== 'lobby' || room.participants.size < 2) continue;
    // An opponent who vanished before the start must not block the player who is still here.
    for (const player of [...room.participants.values()]) {
      if (room.participants.size > 1 && !player.connected && Date.now() - Date.parse(player.lastSeenAt) >= MATCH_IDLE_MS) leave(room, player.id);
    }
  }
  const waiting = [...rooms.values()].map(searchEntry).filter(Boolean);
  for (const [host, guest] of findPairs(waiting)) {
    rooms.delete(guest.room.roomId);
    movedRooms.set(guest.room.roomId, host.room.roomId);
    for (const [socket, state] of socketState) {
      if (state.roomId === guest.room.roomId) attachSocket(socket, host.room.roomId, state.participantId);
    }
    seatPlayer(host.room, guest.playerId, guest.account);
  }
}

setInterval(() => {
  const cutoff = Date.now() - 30 * 60_000;
  for (const [id, room] of rooms) {
    if (![...room.participants.values()].some(p => Date.parse(p.lastSeenAt ?? p.joinedAt) > cutoff)) rooms.delete(id);
  }
  for (const id of movedRooms.keys()) if (!getRoom(id)) movedRooms.delete(id);
}, 60_000).unref();

function send(socket, payload) {
  if (socket.readyState !== 1) return;
  socket.send(JSON.stringify(payload));
}

// The payload is built per viewer because other players' ids are secret.
function broadcast(room, build) {
  for (const [socket, state] of socketState.entries()) {
    if (state.roomId === room.roomId) send(socket, build(state.participantId));
  }
}

function snapshotFor(room, participantId) {
  const snapshot = buildViewerSnapshot(room, participantId);
  if (room.quickMatch) {
    for (const player of snapshot.players) {
      const profile = league.player(room.accounts.get(player.id));
      if (profile) Object.assign(player, { name: profile.name, avatar: profile.avatar });
    }
  }
  searchEntry(room);
  return { ...maskSnapshot(room, participantId, snapshot), quickMatch: !!room.quickMatch, waitingSince: room.waitingSince ?? null };
}

function normalizeDifficulty(value) {
  return value === 'easy' || value === 'hard' ? value : 'medium';
}

function normalizeBattleMode(value) {
  return ['hard', 'normal', 'easy', 'off'].includes(value) ? value : 'normal';
}

function getRoom(roomId) {
  let id = roomId;
  while (movedRooms.has(id)) id = movedRooms.get(id);
  return rooms.get(id) ?? null;
}

function attachSocket(socket, roomId, participantId) {
  socketState.set(socket, { roomId, participantId });
}

function syncRoom(room) {
  broadcast(room, (viewerId) => ({ type: 'room_snapshot', snapshot: snapshotFor(room, viewerId) }));
}

await app.prepare();
const league = openLeague(process.env.LEAGUE_DB || 'league.sqlite');
const shop = commerce(league);
const dailyPush = reminders(process.env.PUSH_DB || 'reminders.sqlite');
setInterval(() => dailyPush.tick().catch(console.error), 20000).unref();

function authorize(room, participantId, req) {
  if (!room?.quickMatch) return;
  const owner = room.accounts.get(participantId);
  if (!owner || owner !== league.identify(req)) throw new Error('Quick match is private');
}

function score(room) {
  if (!room.quickMatch || !room.solved || room.scored) return;
  room.scored = true;
  const winner = room.accounts.get(room.completedBy);
  const loser = [...room.accounts.values()].find(id => id !== winner);
  try {
    league.settle(winner, loser, room.battleMode);
  } catch (error) {
    console.error('league settle failed', error);
  }
}

function hasOtherSocket(socket, roomId, participantId) {
  for (const [other, state] of socketState) {
    if (other !== socket && other.readyState === 1 && state.roomId === roomId && state.participantId === participantId) return true;
  }
  return false;
}

function leave(room, participantId) {
  if (!room.participants.has(participantId)) return;
  leaveRoom(room, participantId);
  score(room);
  room.accounts?.delete(participantId);
  for (const [socket, state] of socketState) {
    if (state.roomId === room.roomId && state.participantId === participantId) {
      socketState.set(socket, { roomId: null, participantId: null });
    }
  }
  if (room.participants.size === 0) rooms.delete(room.roomId);
  else syncRoom(room);
}

const lastEmoteAt = new WeakMap();

// Every in-room action, shared by HTTP and WebSocket so both follow the same rules.
function performAction(room, participantId, message) {
  const participant = room.participants.get(participantId);
  if (!participant) throw new Error('Unknown participant');
  touchParticipant(room, participantId);
  const announce = (attack) => {
    if (attack) broadcast(room, (viewerId) => ({ type: 'battle_attack', attack: maskAttack(room, viewerId, attack) }));
  };
  const requireSetup = () => {
    if (participant.role !== 'host') throw new Error('Host only');
    if (room.quickMatch) throw new Error('Ranked rules are fixed');
    if (room.phase === 'countdown' || isMatchLive(room)) throw new Error('Match in progress');
  };
  let result;

  switch (message.type) {
    case 'move': {
      const event = applyRoomMove(room, participantId, { row: message.row, col: message.col, value: message.value });
      score(room);
      announce(event.attack);
      // Only the player who moved gets the event: it contains the digit they entered.
      result = { type: 'room_event', event: {
        ...event,
        completedBy: maskId(room, participantId, event.completedBy),
        attack: maskAttack(room, participantId, event.attack),
      } };
      break;
    }
    case 'skill':
      announce(applySkill(room, participantId, message.skill));
      result = { type: 'skill_used' };
      break;
    case 'emote': {
      if (participant.role === 'spectator' || !Number.isInteger(message.emote) || message.emote < 0 || message.emote > 5) throw new Error('Invalid emote');
      if (Date.now() - (lastEmoteAt.get(participant) ?? 0) < 1500) throw new Error('Too fast');
      lastEmoteAt.set(participant, Date.now());
      broadcast(room, (viewerId) => ({ type: 'emote', from: maskId(room, viewerId, participantId), emote: message.emote }));
      return { type: 'emote_sent' };
    }
    case 'rematch':
      requestRematch(room, participantId);
      if (!room.solved) room.scored = false;
      result = { type: 'rematch_requested' };
      break;
    case 'set_battle_mode':
      requireSetup();
      setBattleMode(room, normalizeBattleMode(message.battleMode));
      result = { type: 'battle_mode_changed', battleMode: room.battleMode };
      break;
    case 'reset_room':
      requireSetup();
      resetRoom(room, { difficulty: normalizeDifficulty(message.difficulty) });
      result = { type: 'room_reset' };
      break;
    default:
      throw new Error(`Unknown message type: ${message.type}`);
  }
  syncRoom(room);
  return result;
}

setInterval(() => {
  for (const room of rooms.values()) {
    if (!tickRoom(room)) continue;
    score(room);
    syncRoom(room);
  }
  matchWaitingPlayers();
}, 1000).unref();

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw new Error("Request too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const publisher = process.env.NEXT_PUBLIC_ADSENSE_CLIENT;
  if (url.pathname === '/ads.txt' && /^ca-pub-\d{16}$/.test(publisher ?? '')) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`google.com, ${publisher.slice(3)}, DIRECT, f08c47fec0942fa0\n`);
    return;
  }
  if (url.pathname === '/api/reminders') {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'GET') return sendJson(res, 200, { publicKey:dailyPush.publicKey });
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return sendJson(res,405,{});
    try {
      return sendJson(res,200,dailyPush.configure(await readJsonBody(req)));
    } catch { return sendJson(res,400,{error:'Invalid subscription'}); }
  }
  if (url.pathname === '/api/league' || url.pathname === '/api/stripe') {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      if (url.pathname === '/api/stripe') {
        await shop.webhook(req);
        return sendJson(res, 200, { received:true });
      }
      if (req.method !== 'GET' && (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')) throw new Error('Invalid request');
      const body = req.method === 'POST' ? await readJsonBody(req) : {};
      const id = league.identify(req, res);
      if (body.action === 'claim') league.claim(id);
      if (body.action === 'spend' && !league.spend(id)) throw new Error('No hints');
      if (body.action === 'profile') league.customize(id, body.name, body.avatar);
      if (body.action === 'checkout') return sendJson(res, 200, { url:await shop.checkout(id) });
      if (body.action === 'verify') await shop.verify(id, body.session);
      return sendJson(res, 200, { ...league.view(id), checkout:shop.enabled });
    } catch (error) {
      return sendJson(res, 400, {error:'Request failed'});
    }
  }
  if (url.pathname === '/api/shared-room') {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      if (req.method === 'GET') {
        const roomId = url.searchParams.get('roomId')?.trim() ?? '';
        const participantId = url.searchParams.get('participantId')?.trim() ?? '';
        const room = roomId ? getRoom(roomId) : null;
        if (!room) {
          sendJson(res, 404, { type: 'error', message: 'Room not found' });
          return;
        }
        authorize(room, participantId, req);
        if (touchParticipant(room, participantId)) syncRoom(room);
        sendJson(res, 200, {
          type: 'room_snapshot',
          roomId: room.roomId,
          participantId,
          snapshot: snapshotFor(room, participantId),
        });
        return;
      }

      if (req.method === 'POST') {
        const message = await readJsonBody(req);
        const action = message?.type;
        if (action !== 'create_room' && action !== 'quick_match') authorize(getRoom(message.roomId?.trim()), message.participantId?.trim(), req);
        if (action === 'create_room' || action === 'quick_match') {
          const difficulty = normalizeDifficulty(message.difficulty);
          const battleMode = normalizeBattleMode(message.battleMode);
          const roomId = typeof message.roomId === 'string' && message.roomId.trim() ? message.roomId.trim() : randomUUID();
          const participantId = typeof message.participantId === 'string' && message.participantId.trim() ? message.participantId.trim() : randomUUID();
          const account = action === 'quick_match' ? league.identify(req, res) : null;
          if (account) {
            const newcomer = { account, tier: league.tier(account), battleMode, difficulty, since: Date.now() };
            const match = [...rooms.values()].map(searchEntry).find((entry) => entry && canMatch(entry, newcomer))?.room;
            if (match) {
              seatPlayer(match, participantId, account);
              sendJson(res, 200, { type: 'room_joined', roomId: match.roomId, participantId, snapshot: snapshotFor(match, participantId) });
              return;
            }
          }
          if (getRoom(roomId)) throw new Error('Room already exists');
          const room = createRoomState({ roomId, difficulty, hostId: participantId, battleMode });
          room.quickMatch = Boolean(account);
          if (account) room.accounts = new Map([[participantId, account]]);
          room.onStateChange = () => syncRoom(room);
          touchParticipant(room, participantId);
          rooms.set(room.roomId, room);
          sendJson(res, 200, {
            type: 'room_created',
            roomId: room.roomId,
            participantId,
            snapshot: snapshotFor(room, participantId),
          });
          return;
        }

        if (action === 'join_room') {
          const roomId = typeof message.roomId === 'string' && message.roomId.trim() ? message.roomId.trim() : '';
          const room = getRoom(roomId);
          if (!room) throw new Error('Room not found');
          const participantId = typeof message.participantId === 'string' && message.participantId.trim() ? message.participantId.trim() : randomUUID();
          const participant = registerParticipant(room, participantId);
          touchParticipant(room, participant.id);
          syncRoom(room);
          sendJson(res, 200, {
            type: 'room_joined',
            roomId: room.roomId,
            participantId: participant.id,
            snapshot: snapshotFor(room, participant.id),
          });
          return;
        }

        if (action === 'request_snapshot') {
          const roomId = typeof message.roomId === 'string' && message.roomId.trim() ? message.roomId.trim() : '';
          const participantId = typeof message.participantId === 'string' && message.participantId.trim() ? message.participantId.trim() : '';
          const room = roomId ? getRoom(roomId) : null;
          if (!room) throw new Error('Not in a room');
          touchParticipant(room, participantId);
          sendJson(res, 200, {
            type: 'room_snapshot',
            roomId: room.roomId,
            participantId,
            snapshot: snapshotFor(room, participantId),
          });
          return;
        }

        const roomId = typeof message.roomId === 'string' ? message.roomId.trim() : '';
        const participantId = typeof message.participantId === 'string' ? message.participantId.trim() : '';
        const room = roomId ? getRoom(roomId) : null;

        if (action === 'leave_room') {
          if (room) leave(room, participantId);
          sendJson(res, 200, { type: 'left_room', roomId, participantId });
          return;
        }

        if (!room) throw new Error('Room not found');
        const result = performAction(room, participantId, message);
        sendJson(res, 200, { ...result, roomId, participantId, snapshot: snapshotFor(room, participantId) });
        return;
      }

      sendJson(res, 405, { type: 'error', message: 'Method not allowed' });
    } catch (error) {
      sendJson(res, 400, { type: 'error', message: error instanceof Error ? error.message : 'Unknown error' });
    }
    return;
  }
  handle(req, res);
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });

// Protocol-level pings are answered by the browser even when a background tab's timers are throttled.
const alive = new WeakSet();
setInterval(() => {
  for (const socket of wss.clients) {
    if (!alive.has(socket)) { socket.terminate(); continue; }
    alive.delete(socket);
    socket.ping();
  }
}, 6000).unref();

wss.on('connection', (socket, request) => {
  alive.add(socket);
  socket.on('pong', () => {
    alive.add(socket);
    const { roomId, participantId } = socketState.get(socket) ?? {};
    const room = getRoom(roomId);
    if (room && touchParticipant(room, participantId)) syncRoom(room);
  });
  socketState.set(socket, { roomId: null, participantId: null });

  socket.on('error', (error) => {
    console.error('ws socket error', error);
  });

  socket.on('message', (raw) => {
    let message;
    try {
      message = JSON.parse(String(raw));
    } catch {
      send(socket, { type: 'error', message: 'Invalid JSON' });
      return;
    }

    const current = socketState.get(socket) ?? { roomId: null, participantId: null };

    try {
      if (message.type === 'ping') {
        const room = current.roomId ? getRoom(current.roomId) : null;
        if (room && current.participantId) {
          touchParticipant(room, current.participantId);
        }
        send(socket, {
          type: 'pong',
          timestamp: message.timestamp ?? Date.now(),
          serverTime: Date.now(),
        });
        return;
      }

      if (message.type === 'create_room') {
        const difficulty = normalizeDifficulty(message.difficulty);
        const battleMode = normalizeBattleMode(message.battleMode);
        const roomId = typeof message.roomId === 'string' && message.roomId.trim() ? message.roomId.trim() : randomUUID();
        const participantId =
          typeof message.participantId === 'string' && message.participantId.trim() ? message.participantId.trim() : randomUUID();
        if (getRoom(roomId)) throw new Error('Room already exists');
        const room = createRoomState({ roomId, difficulty, hostId: participantId, battleMode });
        room.onStateChange = () => syncRoom(room);
        rooms.set(room.roomId, room);
        attachSocket(socket, room.roomId, participantId);
        send(socket, {
          type: 'room_created',
          roomId: room.roomId,
          participantId,
          snapshot: snapshotFor(room, participantId),
        });
        return;
      }

      if (message.type === 'join_room') {
        const roomId = typeof message.roomId === 'string' && message.roomId.trim() ? message.roomId.trim() : '';
        const room = getRoom(roomId);
        if (!room) throw new Error('Room not found');
        const participantId =
          typeof message.participantId === 'string' && message.participantId.trim() ? message.participantId.trim() : randomUUID();
        authorize(room, participantId, request);
        const participant = registerParticipant(room, participantId);
        touchParticipant(room, participant.id);
        attachSocket(socket, room.roomId, participant.id);
        send(socket, {
          type: 'room_joined',
          roomId: room.roomId,
          participantId: participant.id,
          snapshot: snapshotFor(room, participant.id),
        });
        syncRoom(room);
        return;
      }

      if (message.type === 'request_snapshot') {
        const room = current.roomId ? getRoom(current.roomId) : null;
        if (!room) throw new Error('Not in a room');
        send(socket, {
          type: 'room_snapshot',
          snapshot: snapshotFor(room, current.participantId),
        });
        return;
      }

      const room = current.roomId ? getRoom(current.roomId) : null;
      if (message.type === 'leave_room') {
        if (room) leave(room, current.participantId);
        socketState.set(socket, { roomId: null, participantId: null });
        send(socket, { type: 'left_room' });
        return;
      }
      if (!room) throw new Error('Not in a room');
      send(socket, performAction(room, current.participantId, message));
    } catch (error) {
      send(socket, { type: 'error', message: error instanceof Error ? error.message : 'Unknown error' });
    }
  });

  socket.on('close', () => {
    const current = socketState.get(socket);
    if (current?.roomId && current.participantId) {
      const room = getRoom(current.roomId);
      // A reconnecting client may already have a newer socket open.
      if (room && !hasOtherSocket(socket, current.roomId, current.participantId)) {
        disconnectParticipant(room, current.participantId);
        syncRoom(room);
      }
    }
    socketState.delete(socket);
  });
});

server.listen(port, '0.0.0.0', () => {
  console.log(`> Sudoku server ready on http://0.0.0.0:${port}`);
});
