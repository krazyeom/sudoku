import React from 'react';
import styles from './sudoku.module.css';
import type { BattleMode, BattleSummary, GameMode, Locale, SharedCompletionSummary, SharedRoomState, RankProfile } from './types';
import { getRankTierInfo } from './types';
import type { SharedRoomCellOccupancy } from '@/lib/shared-room';
import { formatTime } from './share';
import {
  SoloIcon,
  BotIcon,
  SwordIcon,
  NetworkIcon,
  PlaneIcon,
  TrophyIcon,
  TimerIcon,
  PlayIcon,
} from './Icons';
import { MatchSearchStatus } from './MatchSearchStatus';
import { triggerHaptic } from '@/lib/haptics';

interface BattlePanelProps {
  gameMode: GameMode;
  onGameModeChange: (mode: GameMode) => void;
  sharedRoom: SharedRoomState | null;
  battleSummary: BattleSummary | null;
  playerProgress?: number;
  aiProgress?: number;
  minimapGrid: SharedRoomCellOccupancy[][];
  roomInput: string;
  rankProfile?: RankProfile;
  battleMode: BattleMode;
  locale: Locale;
  isOnline?: boolean;
  elapsedSeconds?: number;
  sharedCompletionSummary?: SharedCompletionSummary | null;
  solved?: boolean;
  wsConnected?: boolean;
  isReconnecting?: boolean;
  pingLatency?: number | null;
  opponentConnected?: boolean;
  onRoomInputChange: (val: string) => void;
  onBattleModeChange: (mode: BattleMode) => void;
  onQuickMatch: () => void;
  onCreateRoom: () => void;
  onJoinRoom: () => void;
  onCopyRoomId: () => void;
  onCopyInviteLink: () => void;
  onDisconnectRoom: () => void;
  onStartAiBattle?: () => void;
  onRestartAiBattle?: () => void;
  onNewGame?: () => void;
  onGoToBoard?: () => void;
}

const BATTLE_MODES: {
  id: BattleMode;
  labelKo: string;
  labelEn: string;
  badge: string;
  descKo: string;
  descEn: string;
}[] = [
  {
    id: 'hard',
    labelKo: '상',
    labelEn: 'Hard',
    badge: 'HARD',
    descKo: '빙결(입력 잠금 2.5s) • 키패드 대혼란(5.5s) • 짙은 먹물 테러(5s) • 글리치 지진(3.8s) (힌트 1개, 오토필 0개)',
    descEn: 'Freeze (Input lock 2.5s) • Keypad Chaos (5.5s) • Heavy Ink (5s) • Glitch Quake (3.8s) (1 Hint, 0 Auto-fill)',
  },
  {
    id: 'normal',
    labelKo: '중',
    labelEn: 'Normal',
    badge: 'NORMAL',
    descKo: '키패드 셔플(4s) • 잉크 블러(3.8s) • 보드 지진(3.2s) (힌트 2개, 오토필 1개)',
    descEn: 'Keypad Shuffle (4s) • Ink Blur (3.8s) • Board Quake (3.2s) (2 Hints, 1 Auto-fill)',
  },
  {
    id: 'easy',
    labelKo: '하',
    labelEn: 'Easy',
    badge: 'EASY',
    descKo: '안개 스모크(2.8s) • 미세 진동(2.2s) (힌트 3개, 오토필 2개)',
    descEn: 'Smoke Mist (2.8s) • Mild Vibration (2.2s) (3 Hints, 2 Auto-fills)',
  },
  {
    id: 'off',
    labelKo: '끄기',
    labelEn: 'Off',
    badge: 'OFF',
    descKo: '방해 기믹 없는 순수 퍼즐 스피드런 대결 (힌트 3개, 오토필 1개)',
    descEn: 'Pure Classic Sudoku Speedrun Duel (3 Hints, 1 Auto-fill)',
  },
];

export const BattlePanel: React.FC<BattlePanelProps> = ({
  gameMode,
  onGameModeChange,
  sharedRoom,
  battleSummary,
  playerProgress = 0,
  aiProgress = 0,
  minimapGrid,
  roomInput,
  rankProfile,
  battleMode,
  locale,
  isOnline = true,
  elapsedSeconds = 0,
  sharedCompletionSummary = null,
  solved = false,
  wsConnected = false,
  isReconnecting = false,
  pingLatency = null,
  opponentConnected = false,
  onRoomInputChange,
  onBattleModeChange,
  onQuickMatch,
  onCreateRoom,
  onJoinRoom,
  onCopyRoomId,
  onCopyInviteLink,
  onDisconnectRoom,
  onStartAiBattle,
  onRestartAiBattle,
  onNewGame,
  onGoToBoard,
}) => {
  const currentModeInfo = BATTLE_MODES.find((m) => m.id === battleMode) ?? BATTLE_MODES[1];
  const roomSnapshot = sharedRoom?.snapshot;
  const canChangeMode = !sharedRoom || (sharedRoom.role === 'host' && !roomSnapshot?.quickMatch &&
    (roomSnapshot?.phase === 'lobby' || Boolean(roomSnapshot?.solved)));
  const tierInfo = getRankTierInfo(rankProfile?.rp ?? 150);

  const isAiWinner =
    gameMode === 'vs_ai' &&
    ((sharedCompletionSummary && sharedCompletionSummary.completedBy === 'ai-rival-alphadoku') ||
      aiProgress >= 100);

  const isPlayerWinner =
    gameMode === 'vs_ai' &&
    ((sharedCompletionSummary && sharedCompletionSummary.completedBy !== 'ai-rival-alphadoku') ||
      playerProgress >= 100 ||
      (solved && !isAiWinner));

  const isAiMatchFinished = isAiWinner || isPlayerWinner;

  return (
    <div className={styles.battleContainer}>
      {/* Competitive Rank Tier HUD */}
      {rankProfile && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', background: 'linear-gradient(180deg, #161b26 0%, #0e121a 100%)', border: '1px solid var(--border-subtle, #1e2433)', borderRadius: '12px', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <span style={{ fontSize: '1.8rem', lineHeight: 1 }}>{tierInfo.badge}</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ color: tierInfo.color, fontWeight: 900, fontSize: '0.92rem' }}>{tierInfo.nameKo}</span>
                <span style={{ color: '#38bdf8', fontSize: '0.78rem', fontWeight: 800 }}>{rankProfile.rp} RP</span>
              </div>
              <span style={{ fontSize: '0.68rem', color: 'var(--text-muted, #94a3b8)' }}>
                {rankProfile.wins}승 {rankProfile.losses}패 {rankProfile.winStreak >= 2 ? `🔥 ${rankProfile.winStreak}연승!` : ''}
              </span>
            </div>
          </div>
          {tierInfo.nextTier && (
            <span style={{ fontSize: '0.65rem', color: '#94a3b8', background: 'rgba(255,255,255,0.05)', padding: '3px 8px', borderRadius: '6px', textAlign: 'right' }}>
              다음: {tierInfo.nextTier}
            </span>
          )}
        </div>
      )}

      {/* Game Mode Selector Bar */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <strong style={{ color: 'var(--text-primary, #ffffff)', fontSize: '0.82rem', letterSpacing: '0.02em', textTransform: 'uppercase' }}>
            {locale === 'ko' ? '게임 모드 선택' : 'Select Game Mode'}
          </strong>
          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted, #71717c)' }}>
            {gameMode === 'solo'
              ? locale === 'ko' ? '싱글' : 'Solo'
              : gameMode === 'vs_ai'
                ? locale === 'ko' ? 'AI 대결' : 'vs AI'
                : locale === 'ko' ? '온라인 1v1' : 'Online'}
          </span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '6px' }}>
          <button
            type="button"
            className={`${styles.modeBtn} ${gameMode === 'solo' ? styles.modeBtnActive : ''}`}
            onClick={() => {
              triggerHaptic('selection');
              onGameModeChange('solo');
            }}
          >
            <SoloIcon size={14} color="currentColor" />
            <span style={{ marginLeft: '4px' }}>{locale === 'ko' ? '싱글' : 'Solo'}</span>
          </button>
          <button
            type="button"
            className={`${styles.modeBtn} ${gameMode === 'vs_ai' ? styles.modeBtnActive : ''}`}
            onClick={() => {
              triggerHaptic('selection');
              if (gameMode === 'vs_ai' && onStartAiBattle) {
                onStartAiBattle();
              } else {
                onGameModeChange('vs_ai');
              }
            }}
          >
            <BotIcon size={14} color="currentColor" />
            <span style={{ marginLeft: '4px' }}>{locale === 'ko' ? 'vs AI' : 'vs AI'}</span>
          </button>
          <button
            type="button"
            className={`${styles.modeBtn} ${gameMode === 'online' ? styles.modeBtnActive : ''}`}
            onClick={() => {
              triggerHaptic('selection');
              onGameModeChange('online');
            }}
          >
            <SwordIcon size={14} color="currentColor" />
            <span style={{ marginLeft: '4px' }}>{locale === 'ko' ? '1v1 배틀' : '1v1'}</span>
          </button>
        </div>
      </div>

      <div style={{ height: '1px', background: 'var(--border-subtle, #242429)', margin: '2px 0' }} />

      {/* Solo Mode View */}
      {gameMode === 'solo' && (
        <div
          style={{
            padding: '12px',
            background: 'var(--bg-tertiary, #18181c)',
            border: '1px solid var(--border-subtle, #242429)',
            borderRadius: 'var(--radius-btn, 6px)',
            fontSize: '0.78rem',
            color: 'var(--text-secondary, #a1a1ab)',
            minHeight: '70px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
          }}
        >
          <div style={{ fontWeight: 700, color: 'var(--text-primary, #ffffff)', marginBottom: '3px' }}>
            {locale === 'ko' ? '온리 싱글 퍼즐 모드' : 'Classic Solo Mode'}
          </div>
          <p style={{ margin: 0, color: 'var(--text-muted, #71717c)', fontSize: '0.72rem', lineHeight: 1.4 }}>
            {locale === 'ko'
              ? '방해 기믹 없이 차분하게 두뇌 트레이닝과 기록 단축에 집중하는 모드입니다.'
              : 'Focus on pure Sudoku puzzle solving and speedrunning without attacks.'}
          </p>

          <div
            style={{
              marginTop: '10px',
              padding: '6px 10px',
              background: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.2)',
              borderRadius: 'var(--radius-sm, 4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '0.72rem',
            }}
          >
            <span style={{ color: 'var(--text-muted, #71717c)' }}>{locale === 'ko' ? '기믹 공격' : 'Attacks'}</span>
            <span style={{ color: '#10b981', fontWeight: 700 }}>
              {locale === 'ko' ? '비활성화 (평화 모드)' : 'Disabled (Peaceful)'}
            </span>
          </div>

          {onNewGame && (
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={onNewGame}
              style={{ marginTop: '10px', width: '100%', padding: '8px 12px' }}
            >
              <span>{locale === 'ko' ? '새 싱글 퍼즐 시작' : 'Start New Solo Puzzle'}</span>
            </button>
          )}
        </div>
      )}

      {/* VS Computer AI Mode View */}
      {gameMode === 'vs_ai' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Battle Mode Level Selector */}
          <div className={styles.battleModeSection}>
            <div className={styles.battleModeHeader}>
              <span className={styles.battleModeTitle}>
                {locale === 'ko' ? 'AI 배틀 난이도' : 'AI Battle Level'}
              </span>
              <span className={styles.battleModeBadge}>{currentModeInfo.badge}</span>
            </div>

            <div className={styles.battleModeSegment}>
              {BATTLE_MODES.map((mode) => {
                const isSelected = battleMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    className={`${styles.modeBtn} ${isSelected ? styles.modeBtnActive : ''}`}
                    onClick={() => {
                      triggerHaptic('selection');
                      onBattleModeChange(mode.id);
                    }}
                    title={locale === 'ko' ? mode.descKo : mode.descEn}
                  >
                    <span>{locale === 'ko' ? mode.labelKo : mode.labelEn}</span>
                  </button>
                );
              })}
            </div>
            <div className={styles.battleModeDesc}>
              {locale === 'ko' ? currentModeInfo.descKo : currentModeInfo.descEn}
            </div>
          </div>

          {/* Main Primary Action: Start AI Battle / Go to Sudoku Board */}
          {onStartAiBattle && (
            <button
              type="button"
              className={styles.btnPrimary}
              onClick={() => {
                triggerHaptic('success');
                onStartAiBattle();
              }}
              style={{
                width: '100%',
                padding: '12px 16px',
                fontSize: '0.92rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                background: 'linear-gradient(135deg, #0ea5e9 0%, #2563eb 100%)',
                boxShadow: '0 4px 14px rgba(14, 165, 233, 0.35)',
                borderRadius: '8px',
                cursor: 'pointer',
              }}
            >
              <PlayIcon size={18} color="#ffffff" />
              <span>
                {locale === 'ko'
                  ? (isAiMatchFinished
                      ? '⚡ AI 대결 새 게임 시작 (수도쿠 판으로 이동)'
                      : playerProgress === 0 && aiProgress === 0
                        ? '⚡ AI 대결 시작 (수도쿠 판으로 이동)'
                        : '🎮 수도쿠 판으로 이동하여 대결 계속')
                  : (isAiMatchFinished
                      ? '⚡ Start New AI Match (Go to Board)'
                      : playerProgress === 0 && aiProgress === 0
                        ? '⚡ Start AI Match (Go to Board)'
                        : '🎮 Go to Board & Continue Duel')}
              </span>
            </button>
          )}

          {/* AI Rival Duel Progress */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div className={styles.battleDuelPills}>
              <span className={styles.playerPillSelf}>
                {locale === 'ko' ? '나' : 'You'}: {playerProgress}%
              </span>
              <span style={{ color: 'var(--text-muted, #71717c)', fontWeight: 700 }}>VS</span>
              <span className={styles.playerPillOther}>
                {locale === 'ko' ? '알파도쿠 AI' : 'Alphadoku AI'}: {aiProgress}%
              </span>
            </div>

            {/* Progress Bar */}
            <div className={styles.battleProgressBar}>
              <div
                className={styles.barSelf}
                style={{ width: `${Math.min(50, playerProgress / 2)}%` }}
              />
              <div
                className={styles.barOther}
                style={{ width: `${Math.min(50, aiProgress / 2)}%` }}
              />
            </div>

            {/* 9x9 Minimap */}
            <div className={styles.minimapGrid} aria-label="AI Battle Minimap">
              {minimapGrid.flatMap((row, r) =>
                row.map((cell, c) => {
                  const cellClass =
                    cell === 'clue'
                      ? styles.miniCellClue
                      : cell === 'self'
                        ? styles.miniCellSelf
                        : cell === 'other'
                          ? styles.miniCellOther
                          : cell === 'both'
                            ? styles.miniCellBoth
                            : styles.miniCellEmpty;

                  return <span key={`${r}-${c}`} className={`${styles.miniCell} ${cellClass}`} />;
                })
              )}
            </div>

            {/* Match Finished: Dedicated Result Card in Left-Bottom */}
            {isAiWinner && (
              <div className={styles.aiResultCard}>
                <div className={styles.aiResultHeader}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <BotIcon size={18} color="#f43f5e" />
                    <div>
                      <div className={styles.aiResultTitle}>
                        {locale === 'ko' ? '알파도쿠 AI 승리!' : 'Alphadoku AI Wins!'}
                      </div>
                      <div className={styles.aiResultSubtitle}>
                        {locale === 'ko'
                          ? 'AI가 먼저 퍼즐을 완성했습니다.'
                          : 'AI finished the puzzle first.'}
                      </div>
                    </div>
                  </div>
                  <span className={styles.aiResultBadgeDefeat}>
                    {locale === 'ko' ? '패배' : 'DEFEAT'}
                  </span>
                </div>

                <div className={styles.aiResultStatsGrid}>
                  <div className={styles.aiResultStatItem}>
                    <span className={styles.aiResultStatLabel}>
                      {locale === 'ko' ? '소요 시간' : 'Time'}
                    </span>
                    <strong className={styles.aiResultStatVal}>
                      {formatTime(elapsedSeconds)}
                    </strong>
                  </div>
                  <div className={styles.aiResultStatItem}>
                    <span className={styles.aiResultStatLabel}>
                      {locale === 'ko' ? '내 완성도' : 'My Progress'}
                    </span>
                    <strong className={styles.aiResultStatVal}>
                      {playerProgress}%
                    </strong>
                  </div>
                  <div className={styles.aiResultStatItem}>
                    <span className={styles.aiResultStatLabel}>
                      {locale === 'ko' ? 'AI 완성도' : 'AI Progress'}
                    </span>
                    <strong className={styles.aiResultStatVal} style={{ color: '#38bdf8' }}>
                      100%
                    </strong>
                  </div>
                  <div className={styles.aiResultStatItem}>
                    <span className={styles.aiResultStatLabel}>
                      {locale === 'ko' ? '배틀 모드' : 'Battle Mode'}
                    </span>
                    <strong className={styles.aiResultStatVal}>
                      {currentModeInfo.badge}
                    </strong>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '4px' }}>
                  {onRestartAiBattle && (
                    <button
                      type="button"
                      className={styles.btnPrimary}
                      onClick={onRestartAiBattle}
                      style={{ height: '38px', minHeight: '38px', fontSize: '0.78rem' }}
                    >
                      <span>{locale === 'ko' ? 'AI 재대결' : 'Rematch AI'}</span>
                    </button>
                  )}
                  {onNewGame && (
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={onNewGame}
                      style={{ height: '38px', minHeight: '38px', fontSize: '0.78rem' }}
                    >
                      <span>{locale === 'ko' ? '새 퍼즐' : 'New Duel'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {isPlayerWinner && (
              <div className={`${styles.aiResultCard} ${styles.aiResultCardWin}`}>
                <div className={styles.aiResultHeader}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <TrophyIcon size={18} color="#10b981" />
                    <div>
                      <div className={styles.aiResultTitle}>
                        {locale === 'ko' ? '플레이어 승리!' : 'Player Victorious!'}
                      </div>
                      <div className={styles.aiResultSubtitle}>
                        {locale === 'ko'
                          ? 'AI보다 먼저 퍼즐을 완성했습니다!'
                          : 'You solved the puzzle before AI!'}
                      </div>
                    </div>
                  </div>
                  <span className={styles.aiResultBadgeVictory}>
                    {locale === 'ko' ? '승리' : 'VICTORY'}
                  </span>
                </div>

                <div className={styles.aiResultStatsGrid}>
                  <div className={styles.aiResultStatItem}>
                    <span className={styles.aiResultStatLabel}>
                      {locale === 'ko' ? '소요 시간' : 'Time'}
                    </span>
                    <strong className={styles.aiResultStatVal}>
                      {formatTime(elapsedSeconds)}
                    </strong>
                  </div>
                  <div className={styles.aiResultStatItem}>
                    <span className={styles.aiResultStatLabel}>
                      {locale === 'ko' ? '내 완성도' : 'My Progress'}
                    </span>
                    <strong className={styles.aiResultStatVal} style={{ color: '#10b981' }}>
                      100%
                    </strong>
                  </div>
                  <div className={styles.aiResultStatItem}>
                    <span className={styles.aiResultStatLabel}>
                      {locale === 'ko' ? 'AI 완성도' : 'AI Progress'}
                    </span>
                    <strong className={styles.aiResultStatVal}>
                      {aiProgress}%
                    </strong>
                  </div>
                  <div className={styles.aiResultStatItem}>
                    <span className={styles.aiResultStatLabel}>
                      {locale === 'ko' ? '배틀 모드' : 'Battle Mode'}
                    </span>
                    <strong className={styles.aiResultStatVal}>
                      {currentModeInfo.badge}
                    </strong>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '4px' }}>
                  {onRestartAiBattle && (
                    <button
                      type="button"
                      className={styles.btnSecondary}
                      onClick={onRestartAiBattle}
                      style={{ height: '38px', minHeight: '38px', fontSize: '0.78rem' }}
                    >
                      <span>{locale === 'ko' ? 'AI 재대결' : 'Rematch AI'}</span>
                    </button>
                  )}
                  {onNewGame && (
                    <button
                      type="button"
                      className={styles.btnPrimary}
                      onClick={onNewGame}
                      style={{ height: '38px', minHeight: '38px', fontSize: '0.78rem' }}
                    >
                      <span>{locale === 'ko' ? '다음 퍼즐' : 'Next Puzzle'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {!isAiMatchFinished && onRestartAiBattle && (
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={onRestartAiBattle}
                style={{ marginTop: '2px' }}
              >
                <span>{locale === 'ko' ? 'AI 대결 재시작' : 'Restart AI Match'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Online 1v1 Battle View */}
      {gameMode === 'online' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div className={styles.battleHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <NetworkIcon size={16} color="var(--accent-primary, #ffffff)" />
              <strong style={{ color: 'var(--text-primary, #ffffff)', fontSize: '0.86rem' }}>
                {locale === 'ko' ? '온라인 1v1 대결' : 'Online 1v1 Duel'}
              </strong>
            </div>
            {sharedRoom && (
              <span className={styles.badge}>
                {sharedRoom.role === 'host'
                  ? locale === 'ko' ? '방장' : 'Host'
                  : sharedRoom.role === 'guest'
                    ? locale === 'ko' ? '참가자' : 'Challenger'
                    : locale === 'ko' ? '관전자' : 'Spectator'}
              </span>
            )}
          </div>

          {/* Battle Mode Level Selector */}
          <div className={styles.battleModeSection}>
            <div className={styles.battleModeHeader}>
              <span className={styles.battleModeTitle}>
                {locale === 'ko' ? '배틀 모드 강도' : 'Battle Level'}
              </span>
              <span className={styles.battleModeBadge}>{currentModeInfo.badge}</span>
            </div>

            <div className={styles.battleModeSegment}>
              {BATTLE_MODES.map((mode) => {
                const isSelected = battleMode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    className={`${styles.modeBtn} ${isSelected ? styles.modeBtnActive : ''}`}
                    onClick={() => {
                      if (canChangeMode) {
                        triggerHaptic('selection');
                        onBattleModeChange(mode.id);
                      }
                    }}
                    disabled={!canChangeMode}
                    title={locale === 'ko' ? mode.descKo : mode.descEn}
                  >
                    <span>{locale === 'ko' ? mode.labelKo : mode.labelEn}</span>
                  </button>
                );
              })}
            </div>
            <div className={styles.battleModeDesc}>
              {locale === 'ko' ? currentModeInfo.descKo : currentModeInfo.descEn}
            </div>
          </div>

          {sharedRoom ? (
            /* Active Room Details */
            <>
              {/* Real-time Connection Status HUD */}
              <div className={styles.liveConnectionBar} style={{ margin: '0 0 6px 0' }}>
                <div className={styles.liveStatusItem}>
                  <span
                    className={`${styles.statusDot} ${
                      !isOnline
                        ? styles.dotRed
                        : isReconnecting
                          ? styles.dotYellowPulse
                          : wsConnected
                            ? styles.dotGreen
                            : styles.dotYellowPulse
                    }`}
                  />
                  <span>
                    {!isOnline
                      ? (locale === 'ko' ? '오프라인' : 'Offline')
                      : isReconnecting
                        ? (locale === 'ko' ? '재연결 시도 중…' : 'Reconnecting…')
                        : wsConnected
                          ? (locale === 'ko' ? '내 연결 정상' : 'You Online')
                          : (locale === 'ko' ? '연결 중…' : 'Connecting…')}
                  </span>
                  {wsConnected && pingLatency !== null && (
                    <span style={{ opacity: 0.7, fontSize: '0.65rem' }}>({pingLatency}ms)</span>
                  )}
                </div>

                <div className={styles.liveStatusDivider} />

                <div className={styles.liveStatusItem}>
                  <span
                    className={`${styles.statusDot} ${
                      !sharedRoom.snapshot?.participants?.some((p) => p.id !== sharedRoom.participantId)
                        ? styles.dotGray
                        : opponentConnected
                          ? styles.dotGreen
                          : styles.dotYellowPulse
                    }`}
                  />
                  <span>
                    {!sharedRoom.snapshot?.participants?.some((p) => p.id !== sharedRoom.participantId)
                      ? (locale === 'ko' ? '상대 대기 중' : 'Waiting Rival')
                      : opponentConnected
                        ? (locale === 'ko' ? '상대 연동됨' : 'Rival Synced')
                        : (locale === 'ko' ? '상대 재접속 중…' : 'Rival Reconnecting…')}
                  </span>
                </div>
              </div>

              {onGoToBoard && (
                <button
                  type="button"
                  className={styles.btnPrimary}
                  onClick={() => {
                    triggerHaptic('success');
                    onGoToBoard();
                  }}
                  style={{
                    width: '100%',
                    padding: '11px 16px',
                    fontSize: '0.88rem',
                    fontWeight: 800,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    background: 'linear-gradient(135deg, #0ea5e9 0%, #2563eb 100%)',
                    boxShadow: '0 4px 14px rgba(14, 165, 233, 0.35)',
                    borderRadius: '8px',
                    cursor: 'pointer',
                  }}
                >
                  <PlayIcon size={16} color="#ffffff" />
                  <span>
                    {locale === 'ko'
                      ? sharedRoom.snapshot?.phase === 'countdown'
                        ? '⚡ 카운트다운 진행 중! (스도쿠 판으로 이동)'
                        : sharedRoom.snapshot?.phase === 'playing'
                          ? '🎮 스도쿠 판으로 이동하여 대결 계속'
                          : '🎮 스도쿠 판으로 이동'
                      : sharedRoom.snapshot?.phase === 'countdown'
                        ? '⚡ Countdown in Progress! (Go to Board)'
                        : sharedRoom.snapshot?.phase === 'playing'
                          ? '🎮 Go to Board & Continue Duel'
                          : '🎮 Go to Sudoku Board'}
                  </span>
                </button>
              )}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                  <span className={styles.badge} style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {sharedRoom.snapshot?.quickMatch ? (locale === 'ko' ? '랭크 대결' : 'Ranked') : `#${sharedRoom.roomId}`}
                  </span>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    style={{ padding: '4px 8px', fontSize: '0.72rem' }}
                    hidden={sharedRoom.snapshot?.quickMatch}
                    onClick={onCopyRoomId}
                    title={locale === 'ko' ? '방 ID 복사' : 'Copy Room ID'}
                  >
                    ID
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    style={{ padding: '4px 8px', fontSize: '0.72rem' }}
                    hidden={sharedRoom.snapshot?.quickMatch}
                    onClick={onCopyInviteLink}
                    title={locale === 'ko' ? '초대 링크 복사' : 'Copy Invite Link'}
                  >
                    Link
                  </button>
                  <button
                    type="button"
                    className={styles.btnSecondary}
                    style={{ borderColor: 'rgba(244, 63, 94, 0.3)', color: '#fb7185' }}
                    onClick={onDisconnectRoom}
                    title={locale === 'ko' ? '방 나가기' : 'Leave Room'}
                  >
                    ✕
                  </button>
                </div>
              </div>

              {sharedRoom.snapshot && <MatchSearchStatus snapshot={sharedRoom.snapshot} locale={locale} />}

              {/* Duel Progress & Minimap */}
              {battleSummary && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div className={styles.battleDuelPills}>
                    <span className={styles.playerPillSelf}>
                      {locale === 'ko' ? '나' : 'You'}: {battleSummary.selfProgress}%
                    </span>
                    <span style={{ color: 'var(--text-muted, #71717c)' }}>VS</span>
                    <span className={styles.playerPillOther}>
                      {locale === 'ko' ? '상대' : 'Rival'}: {battleSummary.otherProgress}%
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div className={styles.battleProgressBar}>
                    <div
                      className={styles.barSelf}
                      style={{ width: `${battleSummary.selfProgress / 2}%` }}
                    />
                    <div
                      className={styles.barOther}
                      style={{ width: `${battleSummary.otherProgress / 2}%` }}
                    />
                  </div>

                  {/* 9x9 Minimap */}
                  <div className={styles.minimapGrid} aria-label="Battle Minimap">
                    {minimapGrid.flatMap((row, r) =>
                      row.map((cell, c) => {
                        const cellClass =
                          cell === 'clue'
                            ? styles.miniCellClue
                            : cell === 'self'
                              ? styles.miniCellSelf
                              : cell === 'other'
                                ? styles.miniCellOther
                                : cell === 'both'
                                  ? styles.miniCellBoth
                                  : styles.miniCellEmpty;

                        return <span key={`${r}-${c}`} className={`${styles.miniCell} ${cellClass}`} />;
                      })
                    )}
                  </div>
                </div>
              )}
            </>
          ) : !isOnline ? (
            /* Offline Notice */
            <div
              style={{
                padding: '12px',
                background: 'rgba(245, 158, 11, 0.08)',
                border: '1px solid rgba(245, 158, 11, 0.2)',
                borderRadius: 'var(--radius-btn, 6px)',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                fontSize: '0.78rem',
                color: '#fbbf24',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}>
                <PlaneIcon size={14} color="#fbbf24" />
                <span>{locale === 'ko' ? '오프라인 모드' : 'Offline Mode'}</span>
              </div>
              <p style={{ margin: 0, color: 'var(--text-secondary, #a1a1ab)', fontSize: '0.72rem', lineHeight: 1.4 }}>
                {locale === 'ko'
                  ? '현재 네트워크에 연결되어 있지 않습니다. 싱글 및 AI 대결 모드는 오프라인에서 완전하게 플레이 가능합니다.'
                  : 'You are currently offline. Solo and vs AI modes work 100% without internet.'}
              </p>
            </div>
          ) : (
            /* Create or Join Room UI */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                className={styles.btnPrimary}
                onClick={onQuickMatch}
              >
                {locale === 'ko' ? '빠른 매칭 · 1대1' : 'Quick match · 1v1'}
              </button>
              <small>{locale === 'ko' ? '같은 조건의 상대부터 찾고, 기다리는 동안 범위를 넓힙니다.' : 'Starts with identical settings and widens the search while you wait.'}</small>
              <button
                type="button"
                className={styles.btnSecondary}
                onClick={onCreateRoom}
              >
                <SwordIcon size={14} color="currentColor" />
                <span>{locale === 'ko' ? '친구 초대 방 만들기' : 'Create invite room'}</span>
              </button>

              <div className={styles.battleRoomInputRow}>
                <input
                  type="text"
                  className={styles.roomInput}
                  onKeyDown={(event) => { if (event.key === 'Enter' && roomInput.trim()) onJoinRoom(); }}
                  placeholder={locale === 'ko' ? '방 ID 또는 링크 입력' : 'Enter Room ID / Link'}
                  value={roomInput}
                  onChange={(e) => onRoomInputChange(e.target.value)}
                />
                <button
                  type="button"
                  className={styles.btnSecondary}
                  onClick={onJoinRoom}
                  disabled={!roomInput.trim()}
                >
                  <span>{locale === 'ko' ? '참가' : 'Join'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
