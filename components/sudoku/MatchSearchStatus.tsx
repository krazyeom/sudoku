import React, { useEffect, useState } from 'react';
import type { SharedRoomSnapshot } from '@/lib/shared-room';
import { STAGES, searchStage } from '@/lib/matchmaking';
import type { Locale } from './types';
import styles from './duel.module.css';

const RANGES = {
  ko: ['같은 티어 · 같은 설정', '±1티어 · 같은 설정', '±2티어 · 모든 배틀 설정', '모든 티어 · 난이도 · 배틀 설정'],
  en: ['Same tier, same settings', '±1 tier, same settings', '±2 tiers, any battle mode', 'Any tier, difficulty and mode'],
};

/** Shows how long a ranked player has been searching and how wide the search is now. */
export const MatchSearchStatus: React.FC<{ snapshot: SharedRoomSnapshot; locale: Locale }> = ({ snapshot, locale }) => {
  const { waitingSince, serverNow } = snapshot;
  const [waited, setWaited] = useState(0);

  useEffect(() => {
    if (!waitingSince) return;
    const startedAt = Date.now() - (serverNow - waitingSince);
    const update = () => setWaited(Math.max(0, Date.now() - startedAt));
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [waitingSince, serverNow]);

  if (!waitingSince) return null;
  const ko = locale === 'ko';
  const stage = searchStage(waited);
  const next = STAGES[stage + 1];
  const seconds = Math.floor(waited / 1000);

  return (
    <div className={styles.search} data-testid="match-search">
      <div className={styles.searchTop}>
        <strong>{ko ? '상대를 찾는 중' : 'Finding a rival'}</strong>
        <span>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
      </div>
      <div className={styles.searchSteps} aria-hidden="true">
        {STAGES.map((entry, index) => <i key={entry.after} data-on={index <= stage} />)}
      </div>
      <span role="status">{RANGES[ko ? 'ko' : 'en'][stage]}</span>
      {next && <small>{ko ? `${next.after - seconds}초 뒤 범위를 넓힙니다` : `Widens in ${next.after - seconds}s`}</small>}
    </div>
  );
};
