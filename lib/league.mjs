import Database from 'libsql';
import { randomUUID } from 'node:crypto';
import { calculateRpChange, getRankTierInfo } from './rankSystem.js';

export function calendar(now = Date.now()) {
  const day = Math.floor((now + 9 * 3600000) / 86400000);
  return { day, week: Math.floor((day + 3) / 7) };
}

export function openLeague(path) {
  const db = new Database(path);
  db.exec(`CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY, name TEXT, avatar TEXT DEFAULT '🧩', rp INTEGER DEFAULT 150,
    wins INTEGER DEFAULT 0, losses INTEGER DEFAULT 0, winStreak INTEGER DEFAULT 0,
    week INTEGER DEFAULT 0, weekly INTEGER DEFAULT 0, lastDay INTEGER DEFAULT 0,
    streak INTEGER DEFAULT 0, best INTEGER DEFAULT 0, hints INTEGER DEFAULT 0,
    premium INTEGER DEFAULT 0);
    CREATE INDEX IF NOT EXISTS leaders ON players(rp DESC);
    CREATE INDEX IF NOT EXISTS weekly ON players(week, weekly DESC);`);
  const player = id => db.prepare('SELECT * FROM players WHERE id=?').get(id);
  function identify(req, res) {
    let id = req.headers.cookie?.match(/(?:^|; *)duel=([a-f0-9-]{36})(?:;|$)/)?.[1];
    if (!id || !player(id)) {
      if (!res) return null;
      id = randomUUID();
      db.prepare('INSERT INTO players(id,name) VALUES(?,?)').run(id, `Player ${randomUUID().slice(0,6)}`);
      res.setHeader('Set-Cookie', `duel=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
    }
    return id;
  }
  function claim(id, now) {
    const { day } = calendar(now);
    const p = player(id);
    if (p.lastDay >= day) return;
    const streak = p.lastDay === day - 1 ? p.streak + 1 : 1;
    db.prepare('UPDATE players SET lastDay=?,streak=?,best=max(best,?),hints=hints+? WHERE id=?')
      .run(day, streak, streak, streak % 7 === 0 ? 3 : 1, id);
  }
  const settle = db.transaction((winner, loser, mode, now) => {
    if (winner === loser) throw new Error('Duplicate player');
    const { week } = calendar(now);
    for (const id of [winner, loser]) {
      const p = player(id);
      const { nextProfile: next } = calculateRpChange({...p, tier:getRankTierInfo(p.rp).tier}, id === winner, mode);
      db.prepare(`UPDATE players SET rp=?,wins=?,losses=?,winStreak=?,weekly=?,week=? WHERE id=?`)
        .run(next.rp,next.wins,next.losses,next.winStreak,(p.week === week ? p.weekly : 0) + Number(id === winner),week,id);
    }
  });
  function view(id, now) {
    const {day, week} = calendar(now);
    const {id: secret, ...p} = player(id);
    const fields = 'name,avatar,rp,wins,weekly';
    return { ...p, tier:getRankTierInfo(p.rp).nameKo, claimed:p.lastDay === day,
      streak:p.lastDay < day-1 ? 0 : p.streak, weekly:p.week === week ? p.weekly : 0,
      global:db.prepare(`SELECT ${fields} FROM players WHERE wins+losses>0 ORDER BY rp DESC,wins DESC LIMIT 20`).all(),
      leaders:db.prepare(`SELECT ${fields} FROM players WHERE week=? AND weekly>0 ORDER BY weekly DESC,rp DESC LIMIT 20`).all(week) };
  }
  function customize(id, name, avatar) {
    const p = player(id);
    const unlocked = ['🧩','🐱','🐼',p.wins && '⚔️',p.best >= 3 && '🔥',p.wins >= 10 && '👑'];
    if (typeof name !== 'string' || !/^[\p{L}\p{N}_ -]{1,16}$/u.test(name.trim()) || !avatar || !unlocked.includes(avatar)) throw new Error('Invalid profile');
    db.prepare('UPDATE players SET name=?,avatar=? WHERE id=?').run(name.trim(),avatar,id);
  }
  return { identify, player, claim, view, settle, customize,
    tier:id => getRankTierInfo(player(id).rp).tier,
    spend:id => db.prepare('UPDATE players SET hints=hints-1 WHERE id=? AND hints>0').run(id).changes,
    upgrade:id => db.prepare('UPDATE players SET premium=1 WHERE id=?').run(id) };
}
