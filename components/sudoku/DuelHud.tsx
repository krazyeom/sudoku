import React, { useEffect, useState } from 'react';
import styles from './duel.module.css';
import type { Locale } from './types';
import type { DuelPlayer, SharedRoomSnapshot, SkillId } from '@/lib/shared-room';
import { triggerHaptic } from '@/lib/haptics';

export const EMOTES = ['👍', '😂', '🔥', '😱', '👏', '🥱'];
export type LiveEmote = { key: number; fromSelf: boolean; emote: number };

const MAX_ENERGY = 6;
const SKILLS: { id: SkillId; icon: string; cost: number; ko: string; en: string }[] = [
  { id: 'shield', icon: '🛡️', cost: 2, ko: '쉴드', en: 'Shield' },
  { id: 'ink', icon: '🐙', cost: 2, ko: '먹물', en: 'Ink' },
  { id: 'scramble', icon: '🔀', cost: 3, ko: '교란', en: 'Hack' },
  { id: 'freeze', icon: '❄️', cost: 4, ko: '빙결', en: 'Freeze' },
];

interface HudProps {
  snapshot: SharedRoomSnapshot;
  participantId: string;
  /** Server clock minus local clock, in ms. */
  clockOffset: number;
  locale: Locale;
  emotes: LiveEmote[];
  onRematch: () => void;
}

function Side({ player, label, isSelf, total, emote }: {
  player?: DuelPlayer; label: string; isSelf: boolean; total: number; emote?: LiveEmote;
}) {
  const percent = player ? Math.min(100, Math.round((player.filled / Math.max(1, total)) * 100)) : 0;
  return (
    <div className={`${styles.side} ${isSelf ? styles.sideSelf : styles.sideRival}`}>
      <div className={styles.name}>
        <span className={styles.nameText}>{player?.avatar} {player?.name ?? label}</span>
        {player && player.shield > 0 && <span>🛡️{player.shield}</span>}
      </div>
      <div className={styles.track}>
        <div className={styles.fill} style={{ width: `${percent}%` }} />
      </div>
      <small>{percent}%</small>
      {emote && <span key={emote.key} className={styles.bubble}>{EMOTES[emote.emote]}</span>}
    </div>
  );
}

export const DuelHud: React.FC<HudProps> = ({ snapshot, participantId, clockOffset, locale, emotes, onRematch }) => {
  const ko = locale === 'ko';
  const spectating = snapshot.viewerRole === 'spectator';
  const left = snapshot.players.find((p) => (spectating ? p.role === 'host' : p.id === participantId));
  const right = snapshot.players.find((p) => p !== left);
  const [, tick] = useState(0);
  const deadline = right?.forfeitAt ?? null;

  useEffect(() => {
    if (deadline === null) return;
    const timer = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);

  const secondsLeft = deadline === null ? null : Math.max(0, Math.ceil((deadline - Date.now() - clockOffset) / 1000));

  return (
    <div className={styles.hud} data-testid="duel-hud">
      <div className={styles.versus}>
        <Side player={left} label={spectating ? (ko ? '방장' : 'Host') : (ko ? '나' : 'You')} isSelf
          total={snapshot.fillableCells} emote={emotes.find((e) => e.fromSelf)} />
        <strong className={styles.score} aria-label={ko ? '시리즈 전적' : 'Series score'}>
          {left?.wins ?? 0} : {right?.wins ?? 0}
        </strong>
        <Side player={right} label={right ? (spectating ? (ko ? '참가자' : 'Guest') : (ko ? '상대' : 'Rival')) : (ko ? '대기 중' : 'Waiting')} isSelf={false}
          total={snapshot.fillableCells} emote={emotes.find((e) => !e.fromSelf)} />
      </div>

      {secondsLeft !== null && (
        <div className={styles.notice} role="status">
          {ko ? `상대 연결 끊김 · ${secondsLeft}초 안에 돌아오지 않으면 승리` : `Rival disconnected · you win in ${secondsLeft}s`}
        </div>
      )}

      {snapshot.solved && !spectating && (
        <div className={styles.rematch}>
          <span>
            {!right
              ? (ko ? '상대가 방을 나갔습니다.' : 'Your rival left.')
              : left?.wantsRematch
                ? (ko ? '재대결 신청함 · 상대의 수락을 기다리는 중' : 'Rematch requested · waiting for your rival')
                : right.wantsRematch
                  ? (ko ? '상대가 재대결을 신청했습니다!' : 'Your rival wants a rematch!')
                  : (ko ? '한 판 더 하시겠습니까?' : 'One more round?')}
          </span>
          <button type="button" disabled={left?.wantsRematch} onClick={() => { triggerHaptic('success'); onRematch(); }}>
            {!right ? (ko ? '새 상대 기다리기' : 'Wait for a new rival')
              : right.wantsRematch ? (ko ? '재대결 수락' : 'Accept') : (ko ? '재대결' : 'Rematch')}
          </button>
        </div>
      )}
    </div>
  );
};

interface ActionsProps {
  snapshot: SharedRoomSnapshot;
  locale: Locale;
  onSkill: (skill: SkillId) => void;
  onEmote: (emote: number) => void;
}

export const DuelActions: React.FC<ActionsProps> = ({ snapshot, locale, onSkill, onEmote }) => {
  const ko = locale === 'ko';
  if (snapshot.viewerRole === 'spectator' || snapshot.phase !== 'playing') return null;
  const energy = snapshot.self?.energy ?? 0;

  return (
    <div className={styles.actions}>
      {snapshot.battleMode !== 'off' && !snapshot.solved && (
        <>
          <div className={styles.energy} role="meter" aria-valuemin={0} aria-valuemax={MAX_ENERGY} aria-valuenow={energy}
            aria-label={ko ? '스킬 에너지' : 'Skill energy'}
            title={ko ? '줄·박스 완성과 콤보로 충전됩니다. 8칸 이상 뒤처지면 1칸 더 받습니다.' : 'Charge with lines, boxes and combos. Trailing by 8 cells earns 1 extra.'}>
            <span>⚡</span>
            {Array.from({ length: MAX_ENERGY }, (_, i) => <i key={i} className={i < energy ? styles.pipOn : styles.pip} />)}
          </div>
          <div className={styles.skills}>
            {SKILLS.map((skill) => (
              <button key={skill.id} type="button" className={styles.skill}
                disabled={energy < skill.cost || (skill.id === 'shield' && (snapshot.self?.shield ?? 0) >= 3)}
                onClick={() => { triggerHaptic('success'); onSkill(skill.id); }}>
                <span>{skill.icon} {ko ? skill.ko : skill.en}</span>
                <small>⚡{skill.cost}</small>
              </button>
            ))}
          </div>
        </>
      )}
      <div className={styles.emotes}>
        {EMOTES.map((emote, i) => (
          <button key={emote} type="button" onClick={() => onEmote(i)} aria-label={`${ko ? '이모트' : 'Emote'} ${emote}`}>{emote}</button>
        ))}
      </div>
    </div>
  );
};
