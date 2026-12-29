import React from 'react';
import styles from './sudoku.module.css';
import type {
  CompletionSummary,
  ConfettiPiece,
  Locale,
  SharedCompletionSummary,
  RoomRole,
  RankTierInfo,
} from './types';
import { formatTime } from './share';
import { getDifficultyLabel } from './helpers';
import { TrophyIcon, SwordIcon, PlayIcon, ShareIcon } from './Icons';
import { triggerHaptic } from '@/lib/haptics';
import { VictoryShareCard } from './VictoryShareCard';

interface CompletionModalProps {
  isOpen: boolean;
  completionSummary: CompletionSummary | null;
  sharedCompletionSummary: SharedCompletionSummary | null;
  confettiPieces: ConfettiPiece[];
  locale: Locale;
  isWinner?: boolean;
  winnerRole?: RoomRole | null;
  rankTierInfo?: RankTierInfo;
  gameMode?: string;
  streak?: number;
  onClose: () => void;
  onNewGame: () => void;
  onShare: () => void;
}

export const CompletionModal: React.FC<CompletionModalProps> = ({
  isOpen,
  completionSummary,
  sharedCompletionSummary,
  confettiPieces,
  locale,
  isWinner = true,
  winnerRole,
  rankTierInfo,
  gameMode = 'solo',
  streak = 0,
  onClose,
  onNewGame,
  onShare,
}) => {
  if (!isOpen) return null;

  const isShared = Boolean(sharedCompletionSummary);
  const diff = sharedCompletionSummary?.difficulty ?? completionSummary?.difficulty ?? 'medium';
  const elapsed = sharedCompletionSummary?.elapsedSeconds ?? completionSummary?.elapsedSeconds ?? 0;
  const userWon = !isShared || isWinner;

  const isAiRival = sharedCompletionSummary?.completedBy === 'ai-rival-alphadoku';
  const role = sharedCompletionSummary?.completedByRole ?? winnerRole;
  const roleNameKo = isAiRival ? '알파도쿠 AI' : role === 'host' ? '방장' : role === 'guest' ? '도전자' : '상대방';
  const roleParticleKo = isAiRival ? '가' : role === 'host' ? '이' : '가';
  const roleSubjectKo = `${roleNameKo}${roleParticleKo}`;
  const roleSubjectEn = isAiRival ? 'Alphadoku AI' : role === 'host' ? 'Host' : role === 'guest' ? 'Guest' : 'Opponent';

  return (
    <div className={styles.modalOverlay} role="dialog" aria-modal="true" onClick={onClose}>
      {/* Confetti Layer - only displayed when victorious */}
      {userWon && (
        <div className={styles.confettiContainer} aria-hidden="true">
          {confettiPieces.map((piece, index) => (
            <span
              key={index}
              className={styles.confettiPiece}
              style={{
                left: `${piece.left}%`,
                animationDelay: `${piece.delay}s`,
                animationDuration: `${piece.duration}s`,
                width: `${piece.size}px`,
                height: `${piece.size * 0.5}px`,
                background: `hsl(${piece.hue} 85% 60%)`,
                transform: `rotate(${piece.rotation}deg)`,
              }}
            />
          ))}
        </div>
      )}

      {/* Modal Dialog Card */}
      <div className={styles.modalDialog} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalIcon}>
          {isShared ? (
            userWon ? <SwordIcon size={42} color="var(--accent-primary, #ffffff)" /> : <span style={{ fontSize: '2.5rem' }}>💀</span>
          ) : (
            <TrophyIcon size={42} color="var(--accent-primary, #ffffff)" />
          )}
        </div>

        <h3 className={styles.modalTitle}>
          {isShared
            ? userWon
              ? locale === 'ko'
                ? '전투에서 승리했습니다!'
                : 'Duel Victorious!'
              : locale === 'ko'
                ? '전투에서 패배했습니다…'
                : 'Defeated in Duel…'
            : locale === 'ko'
              ? '퍼즐 클리어 완료!'
              : 'Puzzle Complete!'}
        </h3>

        <p className={styles.modalSubtitle}>
          {isShared && userWon && sharedCompletionSummary?.finishReason && sharedCompletionSummary.finishReason !== 'solved'
            ? (locale === 'ko' ? '상대가 대결을 포기하여 승리했습니다!' : 'Your rival gave up the match. You win!')
            : isShared
            ? userWon
              ? locale === 'ko'
                ? `${roleSubjectKo} 퍼즐을 먼저 풀어 승리를 거머쥐었습니다!`
                : `${roleSubjectEn} completed the puzzle first and claimed victory!`
              : locale === 'ko'
                ? `${roleSubjectKo} 퍼즐을 먼저 완성했습니다. 다음 대결에서 설욕하세요!`
                : `${roleSubjectEn} finished the puzzle first. Better luck next time!`
            : locale === 'ko'
              ? '모든 숫자를 오류 없이 완벽하게 채웠습니다.'
              : 'All numbers have been placed accurately without conflicts.'}
        </p>

        {/* SNS Victory Graphic Card */}
        {userWon && (
          <div style={{ margin: '8px 0 16px 0', width: '100%' }}>
            <VictoryShareCard
              difficulty={diff}
              elapsedSeconds={elapsed}
              locale={locale}
              rankTierInfo={rankTierInfo}
              gameMode={gameMode}
              streak={streak}
            />
          </div>
        )}

        {/* Summary Card */}
        <div className={styles.summaryBox}>
          <div className={styles.summaryRow}>
            <span className={styles.summaryLabel}>{locale === 'ko' ? '난이도' : 'Difficulty'}</span>
            <span className={styles.summaryValue}>{getDifficultyLabel(locale, diff)}</span>
          </div>
          <div className={styles.summaryRow}>
            <span className={styles.summaryLabel}>{locale === 'ko' ? '소요 시간' : 'Time Taken'}</span>
            <span className={styles.summaryValue} style={{ color: 'var(--accent-primary, #ffffff)' }}>
              {formatTime(elapsed)}
            </span>
          </div>
          {completionSummary && (
            <div className={styles.summaryRow}>
              <span className={styles.summaryLabel}>{locale === 'ko' ? '내 랭킹' : 'Personal Rank'}</span>
              <span className={styles.summaryValue} style={{ color: '#38bdf8' }}>
                #{completionSummary.rank} / {completionSummary.total}
              </span>
            </div>
          )}
        </div>

        {/* Modal Buttons */}
        <div className={styles.modalActions}>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={() => {
              triggerHaptic('selection');
              onNewGame();
            }}
          >
            <PlayIcon size={16} color="currentColor" />
            <span>{locale === 'ko' ? '새 게임 시작' : 'Play Again'}</span>
          </button>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => {
                triggerHaptic('selection');
                onShare();
              }}
            >
              <ShareIcon size={16} color="currentColor" />
              <span>{locale === 'ko' ? '기록 공유' : 'Share'}</span>
            </button>
            <button
              type="button"
              className={styles.btnSecondary}
              onClick={() => {
                triggerHaptic('selection');
                onClose();
              }}
            >
              <span>{locale === 'ko' ? '보드 보기' : 'View Board'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
