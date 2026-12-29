"use client";

import League from './League';
import AdBanner from './AdBanner';
import DailyReminder from './DailyReminder';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styles from './sudoku/sudoku.module.css';
import {
  Difficulty,
  Grid,
  Puzzle,
  generatePuzzle,
  solveSudoku,
} from '@/lib/sudoku';
import {
  type ActiveDebuff,
  type BattleMode,
  type BattleToast,
  type CompletionSummary,
  type ConfettiPiece,
  type ItemCounts,
  type Locale,
  type NoteGrid,
  type Position,
  type RecordEntry,
  type RoomAttack,
  type SavedGame,
  type SharedCompletionSummary,
  type SharedRoomState,
  type Snapshot,
  type GameMode,
  type RankProfile,
  type DailyChallengeState,
  getItemsForBattleMode,
  getRankTierInfo,
} from './sudoku/types';
import { DuelActions, DuelHud, type LiveEmote } from './sudoku/DuelHud';
import type { SharedRoomCellOccupancy, SharedRoomSnapshot, RoomRole, SharedRoomPhase, SkillId } from '@/lib/shared-room';
import { soundEffects } from './sudoku/sound';
import {
  createAiRival,
  stepAiRival,
  applyDebuffToAi,
  computeAiBattleMinimap,
  type AiRivalState,
} from './sudoku/aiRival';
import { ThemeSelector } from './sudoku/ThemeSelector';
import { THEME_STORAGE_KEY, getThemeConfig, type ThemeId } from './sudoku/theme';
import {
  STORAGE_KEY,
  RECORDS_KEY,
  ROOM_TOKEN_PREFIX,
  boardMatchesSolution,
  buildNotes,
  cloneGrid,
  cloneNotes,
  createEmptyNotesGrid,
  createEmptyOwnershipGrid,
  getConflictCells,
  getDifficultyLabel,
  hasNotes,
  isFilled,
  isPosition,
  makeClientId,
  normalizeGrid,
  normalizeHistory,
  normalizeNotesGrid,
  normalizeRecords,
  ownershipFromPuzzle,
  sanitizeRoomIdInput,
  summarizeBattle,
  toggleNote,
  cleanupNotesAfterNumber,
  computeAllCandidates,
} from './sudoku/helpers';
import {
  buildShareCardSvg,
  buildShareText,
  copyTextToClipboard,
  downloadTextFile,
  formatTime,
} from './sudoku/share';
import { SudokuBoard } from './sudoku/SudokuBoard';
import { SudokuKeypad } from './sudoku/SudokuKeypad';
import { GameControls } from './sudoku/GameControls';
import { BattlePanel } from './sudoku/BattlePanel';
import { HeaderStatus } from './sudoku/HeaderStatus';
import { RecordsPanel } from './sudoku/RecordsPanel';
import { CompletionModal } from './sudoku/CompletionModal';
import { GridIcon, TrophyIcon, SwordIcon } from './sudoku/Icons';
import { triggerHaptic } from '@/lib/haptics';
import { DEFAULT_RANK_PROFILE, calculateRpChange } from '@/lib/rankSystem';
import { generateDailyPuzzle, getTodayDateString } from '@/lib/dailySudoku';

export default function SudokuGame() {
  const [difficulty, setDifficulty] = useState<Difficulty>('medium');
  const [puzzle, setPuzzle] = useState<Puzzle>(() => generatePuzzle('medium'));
  const [board, setBoard] = useState<Grid>(() => cloneGrid(puzzle.puzzle));
  const [notes, setNotes] = useState<NoteGrid>(() => createEmptyNotesGrid());
  const [selected, setSelected] = useState<Position>(null);
  const [messageState, setMessageState] = useState<{ ko: string; en: string }>({
    ko: '빈 칸을 클릭하거나 숫자를 입력해 게임을 시작하세요.',
    en: 'Click an empty cell or enter numbers to begin.',
  });

  const setMessage = useCallback((msg: string | { ko: string; en: string }) => {
    if (typeof msg === 'string') {
      setMessageState({ ko: msg, en: msg });
    } else {
      setMessageState(msg);
    }
  }, []);

  const [history, setHistory] = useState<Snapshot[]>([]);
  const [checks, setChecks] = useState<{ row: number; col: number }[]>([]);
  const [solved, setSolved] = useState(false);
  const [showCompleteModal, setShowCompleteModal] = useState(false);
  const [confettiPieces, setConfettiPieces] = useState<ConfettiPiece[]>([]);
  const [records, setRecords] = useState<RecordEntry[]>([]);
  const [activePanel, setActivePanel] = useState<'play' | 'battle' | 'daily' | 'records'>('play');
  const [recordDifficultyFilter, setRecordDifficultyFilter] = useState<'all' | Difficulty>('all');
  const [recordSortMode, setRecordSortMode] = useState<'fastest' | 'newest' | 'oldest'>('fastest');
  const [noteMode, setNoteMode] = useState(false);
  const [autoCleanupNotes, setAutoCleanupNotes] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [items, setItems] = useState<ItemCounts>(() => getItemsForBattleMode('normal'));
  const [locale, setLocale] = useState<Locale>('ko');
  const message = messageState[locale] || messageState.ko;
  const [theme, setTheme] = useState<ThemeId>('chess');
  const [isThemeSelectorOpen, setIsThemeSelectorOpen] = useState(false);
  const [gameMode, setGameMode] = useState<GameMode>('vs_ai');
  const [aiRival, setAiRival] = useState<AiRivalState>(() => createAiRival(puzzle.puzzle));
  const [hintPreview, setHintPreview] = useState<{ row: number; col: number; value: number } | null>(null);
  const [roomInput, setRoomInput] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [completionSummary, setCompletionSummary] = useState<CompletionSummary | null>(null);
  const [sharedCompletionSummary, setSharedCompletionSummary] = useState<SharedCompletionSummary | null>(null);
  const [timerRunning, setTimerRunning] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [copyToast, setCopyToast] = useState<string | null>(null);
  const [ownership, setOwnership] = useState<SharedRoomCellOccupancy[][]>(() => ownershipFromPuzzle(puzzle.puzzle));
  const [sharedRoom, setSharedRoom] = useState<SharedRoomState | null>(null);
  const [battleMode, setBattleModeState] = useState<BattleMode>('normal');
  const [activeDebuff, setActiveDebuff] = useState<ActiveDebuff>(null);
  const [battleToast, setBattleToast] = useState<BattleToast | null>(null);
  const [sharedCountdownTick, setSharedCountdownTick] = useState(0);
  const [mistakeCooldownUntil, setMistakeCooldownUntil] = useState<number>(0);
  const [isOnline, setIsOnline] = useState<boolean>(true);

  // Ranked Tier State
  const [rankProfile, setRankProfile] = useState<RankProfile>(DEFAULT_RANK_PROFILE);
  const rankTierInfo = useMemo(() => getRankTierInfo(rankProfile.rp), [rankProfile.rp]);

  // Daily Challenge State
  const [dailyState, setDailyState] = useState<DailyChallengeState>({
    currentStreak: 0,
    bestStreak: 0,
    lastSolvedDate: null,
    records: {},
  });

  // WebRTC / WebSocket connection resilience states
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [isReconnecting, setIsReconnecting] = useState<boolean>(false);
  const [pingLatency, setPingLatency] = useState<number | null>(null);

  const sharedRoomPollRef = useRef<number | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const sharedRoomRef = useRef<SharedRoomState | null>(null);
  sharedRoomRef.current = sharedRoom;

  const pingIntervalRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef<number>(0);
  const isManuallyClosedRef = useRef<boolean>(false);
  const prevOpponentConnectedRef = useRef<boolean | null>(null);

  const timerOriginRef = useRef<number | null>(null);
  const completionSavedRef = useRef(false);
  const copyToastTimerRef = useRef<number | null>(null);
  const lastAttackIdRef = useRef<number>(0);
  const lastSnapshotSeqRef = useRef<number>(0);
  const roundKeyRef = useRef<string>('');
  const clockOffsetRef = useRef<number>(0);
  // What the player asked for; a widened quick match may use the opponent's settings instead.
  const matchPreferenceRef = useRef<{ difficulty: Difficulty; battleMode: BattleMode } | null>(null);
  const celebratedRef = useRef(false);
  const [emotes, setEmotes] = useState<LiveEmote[]>([]);
  // Moves shown locally but not yet confirmed; snapshots must not wipe them.
  const pendingMovesRef = useRef<Map<string, { value: number | null }>>(new Map());
  const moveQueueRef = useRef<Promise<void>>(Promise.resolve());
  // Socket and polling callbacks outlive renders, so they always go through the latest handlers.
  const liveRef = useRef({ handleBattleAttack, applySharedSnapshot, handleRoomGone, showEmote });
  liveRef.current = { handleBattleAttack, applySharedSnapshot, handleRoomGone, showEmote };
  const localCompletedUnitsRef = useRef<Set<string>>(new Set());
  const comboCountRef = useRef<number>(0);
  const prevSharedMatchPhaseRef = useRef<SharedRoomPhase | null>(null);
  const lastCorrectMoveTimeRef = useRef<number>(0);
  const consecutiveMistakesRef = useRef<number>(0);

  // Easter Egg refs
  const konamiSeqRef = useRef<string[]>([]);
  const tabTapCountRef = useRef<{ count: number; lastTime: number }>({ count: 0, lastTime: 0 });

  function triggerEasterEgg(type: 'konami' | 'jackpot') {
    if (type === 'konami') {
      if (soundEnabled) void soundEffects.playKonami();
      setItems((prev) => ({ ...prev, hint: prev.hint + 77, autoFill: prev.autoFill + 77 }));
      handleSelectTheme('rainbow');
      setConfettiPieces(
        Array.from({ length: 120 }, (_, index) => ({
          left: Math.random() * 100,
          delay: Math.random() * 0.8,
          duration: 2.5 + Math.random() * 2,
          size: 8 + Math.random() * 14,
          hue: Math.floor(Math.random() * 360),
          rotation: Math.random() * 360,
        }))
      );
      setBattleToast({
        id: `easter-egg-${Date.now()}`,
        type: 'combo',
        title: locale === 'ko' ? '👾 코나미 치트 코드 발동!' : '👾 KONAMI CODE ACTIVATED!',
        subtitle:
          locale === 'ko'
            ? '🌈 히든 [레인보우 아케이드] 테마 해금 & 슈퍼 아이템 +77개 보너스 지급!'
            : '🌈 Unlocked Secret [Rainbow Arcade] Theme & +77 Bonus Items!',
        timestamp: Date.now(),
      });
    } else if (type === 'jackpot') {
      if (soundEnabled) void soundEffects.playJackpot();
      setItems((prev) => ({ ...prev, hint: prev.hint + 7, autoFill: prev.autoFill + 7 }));
      setConfettiPieces(
        Array.from({ length: 77 }, (_, index) => ({
          left: Math.random() * 100,
          delay: Math.random() * 0.7,
          duration: 2.0 + Math.random() * 1.5,
          size: 7 + Math.random() * 10,
          hue: 45,
          rotation: Math.random() * 360,
        }))
      );
      setBattleToast({
        id: `jackpot-${Date.now()}`,
        type: 'combo',
        title: locale === 'ko' ? '🎰 777 럭키 잭팟!' : '🎰 777 LUCKY JACKPOT!',
        subtitle:
          locale === 'ko'
            ? '황금 코인이 쏟아집니다! 보너스 힌트 +7개 충전 완료!'
            : 'Golden coins showered! +7 Bonus Hints recharged!',
        timestamp: Date.now(),
      });
    }
  }

  // Keyboard Konami Code Listener (↑ ↑ ↓ ↓ ← → ← → B A)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const konamiCode = [
      'ArrowUp',
      'ArrowUp',
      'ArrowDown',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'ArrowLeft',
      'ArrowRight',
      'KeyB',
      'KeyA',
    ];

    function handleKeyDown(e: KeyboardEvent) {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;

      const code = e.code;
      konamiSeqRef.current.push(code);
      if (konamiSeqRef.current.length > konamiCode.length) {
        konamiSeqRef.current.shift();
      }

      if (
        konamiSeqRef.current.length === konamiCode.length &&
        konamiSeqRef.current.every((k, i) => k === konamiCode[i])
      ) {
        konamiSeqRef.current = [];
        triggerEasterEgg('konami');
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [soundEnabled, locale]);

  function handleLogoClick() {
    const now = Date.now();
    if (now - tabTapCountRef.current.lastTime < 1200) {
      tabTapCountRef.current.count += 1;
      if (tabTapCountRef.current.count >= 7) {
        tabTapCountRef.current.count = 0;
        triggerEasterEgg('jackpot');
      }
    } else {
      tabTapCountRef.current = { count: 1, lastTime: now };
    }
  }

  // Global Browser AudioContext Unlock on first user gesture
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      soundEffects.unlockAudio();
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Service Worker Registration & Online/Offline Network Listener
  useEffect(() => {
    if (typeof window === 'undefined') return;

    if ('serviceWorker' in navigator) {
      if ('caches' in window) {
        window.caches.delete('battle-sudoku-cache-v1').catch(() => {});
      }
      navigator.serviceWorker
        .register('/sw.js?v=3')
        .then((reg) => {
          reg.update().catch(() => {});
        })
        .catch(() => {});
    }

    setIsOnline(navigator.onLine);

    const handleOnline = () => {
      setIsOnline(true);
      flashToast(locale === 'ko' ? '🌐 네트워크가 다시 연결되었습니다.' : '🌐 Network reconnected.');
    };
    const handleOffline = () => {
      setIsOnline(false);
      flashToast(
        locale === 'ko'
          ? '✈️ 오프라인(비행기) 모드 감지! 네트워크 없이 솔로 플레이가 가능합니다.'
          : '✈️ Offline mode active! Playable without internet.'
      );
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [locale]);

  // Hydrate Rank Profile and Daily Challenge State from localStorage
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const savedRank = localStorage.getItem('sudoku_rank_profile');
      if (savedRank) setRankProfile(JSON.parse(savedRank));
      const savedDaily = localStorage.getItem('sudoku_daily_challenge');
      if (savedDaily) setDailyState(JSON.parse(savedDaily));
    } catch {}
  }, []);

  const fixedCells = useMemo(() => puzzle.puzzle.map((row) => row.map((cell) => cell !== null)), [puzzle]);
  const conflictCells = useMemo(() => getConflictCells(board), [board]);

  const battleSummary = useMemo(
    () => (sharedRoom?.snapshot ? summarizeBattle(sharedRoom.snapshot, sharedRoom.participantId) : null),
    [sharedRoom?.participantId, sharedRoom?.snapshot]
  );
  const sharedMatchPhase = sharedRoom?.snapshot?.phase ?? null;
  const sharedMatchIsPlaying = sharedMatchPhase === 'playing';
  const sharedMatchIsCountdown = sharedMatchPhase === 'countdown';
  const sharedMatchCountDownSeconds = useMemo(() => {
    if (!sharedRoom?.snapshot?.countdownEndsAt || !sharedMatchIsCountdown) return null;
    return Math.max(0, Math.ceil((new Date(sharedRoom.snapshot.countdownEndsAt).getTime() - Date.now() - clockOffsetRef.current) / 1000));
  }, [sharedRoom?.snapshot?.countdownEndsAt, sharedMatchIsCountdown, sharedCountdownTick]);

  const sharedRoomIsActive = Boolean(sharedRoom);
  const sharedMatchGateActive = sharedRoomIsActive && !sharedMatchIsPlaying;
  const isSpectator = sharedMatchIsPlaying && sharedRoom?.role === 'spectator';
  const sharedMatchIsLive = sharedMatchIsPlaying && !sharedRoom?.snapshot?.solved;
  const sharedBattleMiniMapGrid = sharedRoom?.snapshot?.occupancy ?? createEmptyOwnershipGrid();

  const opponentParticipant = useMemo(() => {
    if (!sharedRoom?.snapshot?.participants) return null;
    return sharedRoom.snapshot.participants.find((p) => p.id !== sharedRoom.participantId && p.role !== 'spectator') ?? null;
  }, [sharedRoom?.snapshot?.participants, sharedRoom?.participantId]);

  const opponentConnected = Boolean(opponentParticipant?.connected);

  const aiMinimap = useMemo(() => {
    if (gameMode !== 'vs_ai') return createEmptyOwnershipGrid();
    return computeAiBattleMinimap(board, aiRival.board, puzzle.puzzle);
  }, [gameMode, board, aiRival.board, puzzle.puzzle]);

  const playerProgress = useMemo(() => {
    let filled = 0;
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c < 9; c++) {
        if (puzzle.puzzle[r][c] === null && board[r][c] !== null) filled++;
      }
    }
    return Math.min(100, Math.round((filled / Math.max(1, aiRival.totalFillable)) * 100));
  }, [puzzle.puzzle, board, aiRival.totalFillable]);

  // AI Rival Game Loop (for vs_ai mode)
  useEffect(() => {
    if (gameMode !== 'vs_ai' || solved || !timerRunning) return;

    const interval = window.setInterval(() => {
      const now = Date.now();
      if (now < aiRival.stunnedUntil || now < aiRival.nextMoveTime) return;

      const { nextState, attack, solved: aiSolved } = stepAiRival(
        aiRival,
        puzzle.solution,
        battleMode,
        playerProgress
      );
      setAiRival(nextState);

      if (attack) {
        handleBattleAttack(attack, 'player');
      }

      if (aiSolved) {
        setSolved(true);
        setSharedCompletionSummary({
          difficulty,
          clueCount: puzzle.clueCount,
          elapsedSeconds,
          completedAt: new Date().toISOString(),
          completedBy: 'ai-rival-alphadoku',
          completedByRole: 'guest',
        });
      }
    }, 350);

    return () => window.clearInterval(interval);
  }, [gameMode, solved, timerRunning, aiRival, puzzle.solution, battleMode, difficulty, puzzle.clueCount, elapsedSeconds, playerProgress]);

  function flashToast(text: string) {
    setCopyToast(text);
    if (copyToastTimerRef.current !== null) {
      window.clearTimeout(copyToastTimerRef.current);
    }
    copyToastTimerRef.current = window.setTimeout(() => {
      setCopyToast(null);
      copyToastTimerRef.current = null;
    }, 2200);
  }

  function startTimerIfNeeded() {
    if (timerRunning || solved) return;
    setTimerRunning(true);
  }

  function showEmote(fromSelf: boolean, emote: number) {
    const next = { key: Date.now() + Math.random(), fromSelf, emote };
    setEmotes((cur) => [...cur.filter((e) => e.fromSelf !== fromSelf), next]);
    window.setTimeout(() => setEmotes((cur) => cur.filter((e) => e.key !== next.key)), 2400);
  }

  function showCombo(combo: number, online: boolean) {
    triggerHaptic('success');
    if (soundEnabled) void soundEffects.playCombo(combo);
    setBattleToast({
      id: `combo-${Date.now()}`,
      type: 'combo',
      title: locale === 'ko' ? `⚡ ${combo}연속 스피드 콤보!` : `⚡ ${combo}x Speed Combo!`,
      subtitle:
        battleMode !== 'off' && (combo === 3 || (combo > 3 && !online))
          ? (locale === 'ko' ? '초고속 연타! 기습 공격 발사 및 방어 쉴드 +1 충전!' : 'Super streak! Blitz attack launched & +1 Shield charged!')
          : (locale === 'ko' ? '빠른 정답 행진! 기세를 이어가세요!' : 'Fast streak! Keep up the momentum!'),
      timestamp: Date.now(),
    });
  }

  // ageMs: how long ago the server launched it. AI attacks carry no id and are always fresh.
  function handleBattleAttack(attack: RoomAttack, viewerId: string, ageMs = 0) {
    if (!attack) return;
    if (attack.id !== undefined) {
      if (attack.id <= lastAttackIdRef.current) return;
      lastAttackIdRef.current = attack.id;
      // Already over, e.g. after a page reload.
      if (ageMs >= attack.durationMs) return;
      if (attack.attackerId !== viewerId && attack.targetId !== viewerId) return;
    }

    const isAttacker = attack.attackerId === viewerId;

    if (isAttacker) {
      if (soundEnabled) {
        const hasBox = attack.units?.some((u) => u.type === 'box');
        if (hasBox) {
          void soundEffects.playBoxClear();
        } else if (attack.units && attack.units.length > 0) {
          void soundEffects.playLineClear();
        }
        void soundEffects.playAttackLaunch();
      }
      setBattleToast({
        id: `attack-${attack.timestamp}`,
        type: 'attack_launched',
        title: attack.blocked
          ? (locale === 'ko' ? '🛡️ 공격이 막혔습니다' : '🛡️ Attack Blocked')
          : (locale === 'ko' ? '⚡ 공격 성공!' : '⚡ Attack Launched!'),
        subtitle: attack.blocked
          ? (locale === 'ko' ? `상대의 쉴드가 [${attack.labelKo}]을(를) 막았습니다.` : `Rival's shield absorbed [${attack.labelEn}].`)
          : locale === 'ko'
            ? `상대에게 [${attack.labelKo}] 발동!`
            : `Inflicted [${attack.labelEn}]!`,
        timestamp: attack.timestamp,
      });
    } else {
      // Check if player has an active shield to deflect incoming debuff
      // Online shields are tracked by the server; the AI duel uses the local item.
      const online = attack.id !== undefined;
      if (online ? attack.blocked : (items.shield ?? 0) > 0) {
        if (!online) setItems((prev) => ({ ...prev, shield: Math.max(0, (prev.shield || 1) - 1) }));
        triggerHaptic('victory');
        if (soundEnabled) {
          void soundEffects.playBoxClear();
        }
        setBattleToast({
          id: `shield-${Date.now()}`,
          type: 'combo',
          title: locale === 'ko' ? '🛡️ 방어 쉴드 발동!' : '🛡️ Shield Deflected Attack!',
          subtitle:
            locale === 'ko'
              ? `쉴드가 상대방의 [${attack.labelKo}] 공격을 완벽히 차단했습니다!`
              : `Shield fully blocked opponent's [${attack.labelEn}]!`,
          timestamp: Date.now(),
        });
        return;
      }

      if (soundEnabled) {
        void soundEffects.playAttacked();
        if (attack.debuffType === 'freeze') {
          void soundEffects.playFreeze();
        }
      }
      setActiveDebuff({
        type: attack.debuffType,
        endsAt: Date.now() + attack.durationMs - ageMs,
        label: locale === 'ko' ? attack.labelKo : attack.labelEn,
        attackerId: attack.attackerId,
      });
      setBattleToast({
        id: `debuff-${attack.timestamp}`,
        type: 'attack_received',
        title: locale === 'ko' ? '🚨 상대의 기습 공격!' : '🚨 Rival Attack Hit!',
        subtitle:
          locale === 'ko'
            ? `[${attack.labelKo}] 효과 적용 중!`
            : `Suffering [${attack.labelEn}]!`,
        debuffType: attack.debuffType,
        timestamp: attack.timestamp,
      });
    }
  }

  function checkLocalUnitCompletion(r: number, c: number, updatedBoard: Grid) {
    if (solved) return;
    const completedList: string[] = [];

    // Check Row r
    const rowKey = `row-${r}`;
    if (!localCompletedUnitsRef.current.has(rowKey)) {
      let ok = true;
      for (let colIdx = 0; colIdx < 9; colIdx++) {
        if (updatedBoard[r][colIdx] !== puzzle.solution[r][colIdx]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        localCompletedUnitsRef.current.add(rowKey);
        completedList.push(locale === 'ko' ? `${r + 1}번째 행` : `Row ${r + 1}`);
      }
    }

    // Check Col c
    const colKey = `col-${c}`;
    if (!localCompletedUnitsRef.current.has(colKey)) {
      let ok = true;
      for (let rowIdx = 0; rowIdx < 9; rowIdx++) {
        if (updatedBoard[rowIdx][c] !== puzzle.solution[rowIdx][c]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        localCompletedUnitsRef.current.add(colKey);
        completedList.push(locale === 'ko' ? `${c + 1}번째 열` : `Column ${c + 1}`);
      }
    }

    // Check 3x3 Box
    const bRow = Math.floor(r / 3);
    const bCol = Math.floor(c / 3);
    const boxKey = `box-${bRow * 3 + bCol}`;
    if (!localCompletedUnitsRef.current.has(boxKey)) {
      let ok = true;
      for (let ro = bRow * 3; ro < bRow * 3 + 3; ro++) {
        for (let co = bCol * 3; co < bCol * 3 + 3; co++) {
          if (updatedBoard[ro][co] !== puzzle.solution[ro][co]) {
            ok = false;
            break;
          }
        }
        if (!ok) break;
      }
      if (ok) {
        localCompletedUnitsRef.current.add(boxKey);
        completedList.push(locale === 'ko' ? '3x3 박스' : '3x3 Box');
      }
    }

    if (completedList.length > 0) {
      if (soundEnabled) {
        const hasBox = completedList.some((it) => it.includes('3x3') || it.includes('Box'));
        if (hasBox) {
          void soundEffects.playBoxClear();
        } else {
          void soundEffects.playLineClear();
        }
      }
      setBattleToast({
        id: `unit-${Date.now()}`,
        type: 'line_cleared',
        title: locale === 'ko' ? '✨ 라인/박스 완성!' : '✨ Line/Box Completed!',
        subtitle:
          locale === 'ko'
            ? `${completedList.join(', ')} 완성 달성!`
            : `${completedList.join(', ')} Cleared!`,
        timestamp: Date.now(),
      });

      if (gameMode === 'vs_ai' && battleMode !== 'off') {
        const duration = battleMode === 'hard' ? 3600 : 2600;
        setAiRival((cur) => applyDebuffToAi(cur, duration));
        if (soundEnabled) void soundEffects.playAttackLaunch();
        flashToast(
          locale === 'ko'
            ? '⚡ 라인 완성! 알파도쿠 AI의 입력을 지연시켰습니다!'
            : '⚡ Line completed! Delayed Alphadoku AI!'
        );
      }
    }
  }

  // Debuff & Toast timers
  useEffect(() => {
    if (!activeDebuff) return;
    const remaining = activeDebuff.endsAt - Date.now();
    if (remaining <= 0) {
      setActiveDebuff(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setActiveDebuff(null);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [activeDebuff]);

  useEffect(() => {
    if (!battleToast) return;
    const timer = window.setTimeout(() => {
      setBattleToast(null);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [battleToast]);

  // Network Online/Offline & Tab Visibility Resync Listener
  useEffect(() => {
    if (typeof window === 'undefined') return;

    function handleOnline() {
      setIsOnline(true);
      flashToast(locale === 'ko' ? '🌐 네트워크가 다시 연결되었습니다.' : '🌐 Network restored.');
      if (sharedRoomRef.current) {
        initSharedWebSocket(sharedRoomRef.current.roomId, sharedRoomRef.current.participantId, true);
        void pollSharedRoom(sharedRoomRef.current.roomId, sharedRoomRef.current.participantId);
      }
    }

    function handleOffline() {
      setIsOnline(false);
      flashToast(
        locale === 'ko'
          ? '⚠️ 네트워크 연결이 끊어졌습니다. 재연결을 대기합니다.'
          : '⚠️ Network disconnected. Waiting for connection.'
      );
      closeSharedWebSocket(false);
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible' && sharedRoomRef.current) {
        const { roomId, participantId } = sharedRoomRef.current;
        void pollSharedRoom(roomId, participantId);
        if (!socketRef.current || socketRef.current.readyState !== WebSocket.OPEN) {
          initSharedWebSocket(roomId, participantId, false);
        }
      }
    }

    setIsOnline(navigator.onLine);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [locale]);

  // Opponent connection status change notification
  useEffect(() => {
    if (gameMode !== 'online' || !sharedRoom) {
      prevOpponentConnectedRef.current = null;
      return;
    }
    if (opponentParticipant) {
      if (prevOpponentConnectedRef.current === false && opponentConnected) {
        flashToast(
          locale === 'ko'
            ? '🟢 상대방이 다시 연결되었습니다! 실시간 대결을 계속합니다.'
            : '🟢 Opponent reconnected! Live duel resumed.'
        );
      } else if (prevOpponentConnectedRef.current === true && !opponentConnected) {
        flashToast(
          locale === 'ko'
            ? '🟡 상대방의 네트워크가 불안정하여 재연결 중입니다…'
            : '🟡 Opponent connection unstable, reconnecting…'
        );
      }
      prevOpponentConnectedRef.current = opponentConnected;
    } else {
      prevOpponentConnectedRef.current = null;
    }
  }, [gameMode, sharedRoom, opponentParticipant, opponentConnected, locale]);

  function captureSnapshot(): Snapshot {
    return {
      board: cloneGrid(board),
      notes: cloneNotes(notes),
      elapsedSeconds,
    };
  }

  // Shared Room Communication
  async function postSharedMessage(payload: Record<string, unknown>) {
    try {
      const response = await fetch('/api/shared-room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && data) return { data, error: null, retry: false };
      // 5xx includes the service worker's offline reply.
      return { data: null, error: String(data?.message ?? 'Request failed'), retry: response.status >= 500 };
    } catch {
      return { data: null, error: 'Network error', retry: true };
    }
  }

  function describeRoomError(error: string) {
    const messages: Record<string, [string, string]> = {
      'Room not found': ['방을 찾을 수 없습니다. 방이 종료되었거나 서버가 재시작되었습니다.', 'Room not found. It may have closed.'],
      'Quick match is private': ['참가할 수 없는 랭크 대결입니다.', 'This ranked duel is private.'],
      'Match in progress': ['대결 중에는 변경할 수 없습니다.', 'Not available during a match.'],
      'Ranked rules are fixed': ['랭크 대결의 규칙은 변경할 수 없습니다.', 'Ranked rules cannot be changed.'],
      'Host only': ['방장만 변경할 수 있습니다.', 'Only the host can do that.'],
      'Not enough energy': ['에너지가 부족합니다.', 'Not enough energy.'],
      'Opponent is immune': ['상대가 잠시 빙결 면역 상태입니다.', 'Rival is briefly immune to freeze.'],
      'Shield is full': ['쉴드가 가득 찼습니다.', 'Shields are full.'],
      'Room already solved': ['이미 끝난 대결입니다.', 'This match is over.'],
    };
    const known = messages[error] ?? ['방 동기화에 실패했습니다.', 'Failed to sync with room.'];
    return known[locale === 'ko' ? 0 : 1];
  }

  async function sendSharedMessage(payload: Record<string, unknown>) {
    const { data, error } = await postSharedMessage(payload);
    if (error) {
      setMessage(describeRoomError(error));
      if (error !== 'Too fast') flashToast(describeRoomError(error));
    }
    return data;
  }

  async function roomAction(type: string, extra: Record<string, unknown> = {}) {
    const room = sharedRoomRef.current;
    if (!room) return;
    const data = await sendSharedMessage({ type, roomId: room.roomId, participantId: room.participantId, ...extra });
    if (data?.snapshot && sharedRoomRef.current?.roomId === room.roomId) {
      liveRef.current.applySharedSnapshot(data.snapshot, room.participantId);
    }
  }

  // Moves are sent one at a time so they reach the server in the order they were played,
  // and retried through short network drops.
  function sendMove(row: number, col: number, value: number | null) {
    const room = sharedRoomRef.current;
    if (!room) return;
    const round = roundKeyRef.current;
    const key = `${row}-${col}`;
    const move = { value };
    pendingMovesRef.current.set(key, move);
    const isCurrent = () => sharedRoomRef.current?.roomId === room.roomId && roundKeyRef.current === round;

    moveQueueRef.current = moveQueueRef.current.then(async () => {
      // A newer entry for this cell supersedes this one.
      if (!isCurrent() || pendingMovesRef.current.get(key) !== move) return;
      const payload = { type: 'move', roomId: room.roomId, participantId: room.participantId, row, col, value };
      let result = await postSharedMessage(payload);
      for (let attempt = 0; result.retry && attempt < 15 && isCurrent(); attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
        result = await postSharedMessage(payload);
      }
      if (!isCurrent()) return;
      if (pendingMovesRef.current.get(key) === move) pendingMovesRef.current.delete(key);
      if (!result.data) {
        flashToast(describeRoomError(result.error ?? ''));
        void pollSharedRoom(room.roomId, room.participantId);
        return;
      }
      const { event, snapshot } = result.data;
      if (event?.combo >= 2) showCombo(event.combo, true);
      if (event?.correct === false) {
        triggerHaptic('error');
        if (soundEnabled) void soundEffects.playMistake(1);
        flashToast(locale === 'ko' ? '⚠️ 올바른 숫자가 아닙니다.' : '⚠️ Incorrect number.');
      }
      if (event?.attack) liveRef.current.handleBattleAttack(event.attack, room.participantId);
      if (snapshot) liveRef.current.applySharedSnapshot(snapshot, room.participantId);
    });
  }

  // Clears everything that belongs to the previous puzzle when a new round starts.
  function beginSharedRound(snapshot: SharedRoomSnapshot) {
    pendingMovesRef.current.clear();
    setNotes(createEmptyNotesGrid());
    setHistory([]);
    setSelected(null);
    setNoteMode(false);
    setActiveDebuff(null);
    setBattleToast(null);
    setShowCompleteModal(false);
    setConfettiPieces([]);
    setCompletionSummary(null);
    setSharedCompletionSummary(null);
    comboCountRef.current = 0;
    localCompletedUnitsRef.current.clear();
    const elapsedMs = snapshot.startedAt ? Math.max(0, snapshot.serverNow - Date.parse(snapshot.startedAt)) : 0;
    timerOriginRef.current = Date.now() - elapsedMs;
    setElapsedSeconds(Math.floor(elapsedMs / 1000));
    setTimerRunning(!snapshot.solved);
  }

  function applySharedSnapshot(snapshot: SharedRoomSnapshot, participantId?: string | null) {
    // HTTP replies and socket pushes can arrive out of order.
    if (snapshot.seq <= lastSnapshotSeqRef.current) return;
    lastSnapshotSeqRef.current = snapshot.seq;
    clockOffsetRef.current = snapshot.serverNow - Date.now();
    const viewerId = participantId ?? sharedRoom?.participantId ?? null;
    let nextPuzzle: Puzzle | null = null;
    let nextBoard: Grid | null = null;
    let nextOccupancy: SharedRoomCellOccupancy[][] = createEmptyOwnershipGrid();

    if (snapshot.phase === 'playing' && snapshot.puzzle && snapshot.board && snapshot.occupancy) {
      nextPuzzle = {
        puzzle: snapshot.puzzle,
        // Hidden by the server until the match is over.
        solution: snapshot.solution ?? Array.from({ length: 9 }, () => Array(9).fill(null)),
        clueCount: snapshot.clueCount,
        difficulty: snapshot.difficulty,
      };
      const round = `${snapshot.roomId}:${snapshot.startedAt}`;
      if (roundKeyRef.current !== round) {
        roundKeyRef.current = round;
        beginSharedRound(snapshot);
      }
      nextBoard = cloneGrid(snapshot.board);
      if (!snapshot.solved) {
        const merged = nextBoard;
        pendingMovesRef.current.forEach((move, key) => {
          const [r, c] = key.split('-').map(Number);
          merged[r][c] = move.value;
        });
      }
      nextOccupancy = snapshot.occupancy;
    } else {
      setTimerRunning(false);
      setElapsedSeconds(0);
      setShowCompleteModal(false);
      setActiveDebuff(null);
    }

    setDifficulty(snapshot.difficulty);
    if (snapshot.battleMode) {
      setBattleModeState(snapshot.battleMode);
    }
    if (nextPuzzle) setPuzzle(nextPuzzle);
    if (nextBoard) setBoard(nextBoard);
    setOwnership(nextOccupancy);
    setSolved(snapshot.phase === 'playing' ? snapshot.solved : false);
    setChecks([]);
    setHintPreview(null);

    if (snapshot.lastAttack && viewerId) {
      handleBattleAttack(snapshot.lastAttack, viewerId, snapshot.serverNow - snapshot.lastAttack.timestamp);
    }

    if (snapshot.solved) {
      setSharedCompletionSummary(
        snapshot.completedAt && snapshot.completedElapsedSeconds !== null
          ? {
              difficulty: snapshot.difficulty,
              clueCount: snapshot.clueCount,
              elapsedSeconds: snapshot.completedElapsedSeconds,
              completedAt: snapshot.completedAt,
              completedBy: snapshot.completedBy,
              completedByRole: snapshot.completedByRole,
              finishReason: snapshot.finishReason,
            }
          : null
      );
      setCompletionSummary(null);
    } else {
      setSharedCompletionSummary(null);
    }

    setSharedRoom((current) =>
      current
        ? { ...current, connected: true, role: snapshot.viewerRole, snapshot, battleMode: snapshot.battleMode ?? current.battleMode }
        : viewerId
          ? {
              roomId: snapshot.roomId,
              participantId: viewerId,
              role: snapshot.viewerRole,
              connected: true,
              snapshot,
              battleMode: snapshot.battleMode ?? 'normal',
            }
          : current
    );

    const wanted = matchPreferenceRef.current;
    if (wanted && snapshot.quickMatch && snapshot.phase === 'countdown' &&
        (wanted.difficulty !== snapshot.difficulty || wanted.battleMode !== snapshot.battleMode) &&
        sharedRoomRef.current?.snapshot?.phase !== 'countdown') {
      const level = { easy: ['쉬움', 'Easy'], medium: ['보통', 'Medium'], hard: ['어려움', 'Hard'] }[snapshot.difficulty][locale === 'ko' ? 0 : 1];
      const mode = { hard: ['상', 'Hard'], normal: ['중', 'Normal'], easy: ['하', 'Easy'], off: ['OFF', 'Off'] }[snapshot.battleMode][locale === 'ko' ? 0 : 1];
      flashToast(locale === 'ko'
        ? `상대의 설정으로 대결합니다: 난이도 ${level}, 배틀 강도 ${mode}`
        : `Playing with your rival's settings: ${level}, battle ${mode}`);
    }

    if (snapshot.phase === 'countdown') {
      setMessage(
        locale === 'ko'
          ? `상대방이 연결되었습니다. ${sharedMatchCountDownSeconds ?? 5}초 후 시작합니다!`
          : `Opponent joined. Starting in ${sharedMatchCountDownSeconds ?? 5} seconds!`
      );
    } else if (snapshot.phase === 'lobby') {
      setMessage(locale === 'ko' ? '상대방의 참가를 기다리고 있습니다.' : 'Waiting for opponent to join.');
    } else if (snapshot.phase === 'playing') {
      if (snapshot.solved) {
        const isWinner = snapshot.completedBy === viewerId;
        const role = snapshot.completedByRole;
        const roleNameKo = role === 'host' ? '방장' : role === 'guest' ? '도전자' : '상대방';
        const roleParticleKo = role === 'host' ? '이' : '가';
        const walkover = snapshot.finishReason !== 'solved';
        setMessage(
          snapshot.viewerRole === 'spectator'
            ? (locale === 'ko' ? `🏁 대결 종료! ${roleNameKo}${roleParticleKo} 승리했습니다.` : `🏁 Match over! ${role === 'host' ? 'Host' : 'Guest'} wins.`)
            : walkover
            ? isWinner
              ? (locale === 'ko' ? '🏆 승리! 상대가 대결을 포기했습니다.' : '🏆 Victory! Your rival gave up the match.')
              : (locale === 'ko' ? '💀 패배… 연결이 끊겨 기권 처리되었습니다.' : '💀 Defeated… you were disconnected for too long.')
            : locale === 'ko'
            ? isWinner
              ? '🏆 승리! 상대를 제치고 먼저 퍼즐을 풀었습니다!'
              : `💀 패배… ${roleNameKo}${roleParticleKo} 먼저 퍼즐을 완료했습니다.`
            : isWinner
              ? '🏆 Victory! You solved the puzzle first!'
              : `💀 Defeated… Opponent solved it first.`
        );
      } else {
        setMessage(
          locale === 'ko'
            ? '⚡ 대결이 시작되었습니다! 상대방보다 먼저 퍼즐을 완성하세요!'
            : '⚡ Duel has begun! Complete the puzzle before your opponent!'
        );
      }
    }
  }

  function stopSharedRoomPolling() {
    if (sharedRoomPollRef.current !== null) {
      window.clearInterval(sharedRoomPollRef.current);
      sharedRoomPollRef.current = null;
    }
  }

  function stopSharedPing() {
    if (pingIntervalRef.current !== null) {
      window.clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
  }

  function clearReconnectTimer() {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }

  function closeSharedWebSocket(manual: boolean = true) {
    if (manual) {
      isManuallyClosedRef.current = true;
      clearReconnectTimer();
      setIsReconnecting(false);
    }
    stopSharedPing();
    if (socketRef.current) {
      socketRef.current.onopen = null;
      socketRef.current.onclose = null;
      socketRef.current.onerror = null;
      socketRef.current.onmessage = null;
      socketRef.current.close();
      socketRef.current = null;
    }
    setWsConnected(false);
    setPingLatency(null);
  }

  function scheduleReconnect(roomId: string, participantId: string) {
    if (isManuallyClosedRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
    clearReconnectTimer();
    setIsReconnecting(true);

    reconnectAttemptsRef.current += 1;
    const delay = Math.min(3500, Math.max(1000, reconnectAttemptsRef.current * 800));

    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null;
      if (!isManuallyClosedRef.current && sharedRoomRef.current?.roomId === roomId) {
        initSharedWebSocket(roomId, participantId, false);
      }
    }, delay);
  }

  function initSharedWebSocket(roomId: string, participantId: string, resetAttempts: boolean = true) {
    if (typeof window === 'undefined') return;
    if (resetAttempts) {
      isManuallyClosedRef.current = false;
      reconnectAttemptsRef.current = 0;
      clearReconnectTimer();
    }
    closeSharedWebSocket(false);

    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      socketRef.current = ws;

      let unansweredSince: number | null = null;

      ws.onopen = () => {
        setWsConnected(true);
        setIsReconnecting(false);
        reconnectAttemptsRef.current = 0;
        ws.send(
          JSON.stringify({
            type: 'join_room',
            roomId,
            participantId,
          })
        );

        stopSharedPing();
        pingIntervalRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            // Measured from the unanswered ping: background tabs run this timer only once a minute.
            if (unansweredSince !== null) {
              if (Date.now() - unansweredSince > 9000) {
                try { ws.close(); } catch {}
                scheduleReconnect(roomId, participantId);
              }
              return;
            }
            unansweredSince = Date.now();
            ws.send(JSON.stringify({ type: 'ping', timestamp: Date.now() }));
          }
        }, 3200);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data));
          if (data.type === 'pong') {
            unansweredSince = null;
            if (typeof data.timestamp === 'number') {
              const latency = Math.max(1, Date.now() - data.timestamp);
              setPingLatency(latency);
            }
          } else if (data.type === 'battle_attack' && data.attack) {
            liveRef.current.handleBattleAttack(data.attack, participantId);
          } else if (data.type === 'emote') {
            liveRef.current.showEmote(data.from === participantId, data.emote);
          } else if (data.type === 'error' && ['Room not found', 'Quick match is private'].includes(data.message)) {
            liveRef.current.handleRoomGone(roomId, data.message);
          } else if (data.snapshot) {
            liveRef.current.applySharedSnapshot(data.snapshot, participantId);
          }
        } catch {
          // ignore
        }
      };

      ws.onerror = () => {
        // Will fire onclose and trigger reconnect
      };

      ws.onclose = () => {
        setWsConnected(false);
        setPingLatency(null);
        socketRef.current = null;
        stopSharedPing();
        if (!isManuallyClosedRef.current && sharedRoomRef.current?.roomId === roomId) {
          scheduleReconnect(roomId, participantId);
        }
      };
    } catch {
      scheduleReconnect(roomId, participantId);
    }
  }

  async function pollSharedRoom(roomId: string, participantId: string) {
    const query = new URLSearchParams({ roomId, participantId });
    try {
      const res = await fetch(`/api/shared-room?${query.toString()}`);
      if (sharedRoomRef.current?.roomId !== roomId) return;
      if (res.status === 404) {
        liveRef.current.handleRoomGone(roomId, 'Room not found');
        return;
      }
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      if (sharedRoomRef.current?.roomId !== roomId) return;
      if (data?.snapshot) {
        liveRef.current.applySharedSnapshot(data.snapshot, participantId);
      }
    } catch {
      // ignore
    }
  }

  function startSharedRoomPolling(roomId: string, participantId: string) {
    stopSharedRoomPolling();
    void pollSharedRoom(roomId, participantId);
    sharedRoomPollRef.current = window.setInterval(() => {
      if (socketRef.current?.readyState !== WebSocket.OPEN) void pollSharedRoom(roomId, participantId);
    }, 1500);
  }

  const connectionVersion = useRef(0);

  function quickMatch() {
    matchPreferenceRef.current = { difficulty, battleMode };
    connectSharedRoom(`room-${Math.random().toString(36).slice(2, 9)}`, difficulty, 'host', battleMode, true);
  }

  function resetSharedSession() {
    lastAttackIdRef.current = 0;
    lastSnapshotSeqRef.current = 0;
    roundKeyRef.current = '';
    pendingMovesRef.current.clear();
    moveQueueRef.current = Promise.resolve();
    setActiveDebuff(null);
    setBattleToast(null);
    setEmotes([]);
  }

  function clearRoomFromUrl() {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete('room');
    window.history.replaceState(null, '', nextUrl.toString());
  }

  // Puts the player's own saved puzzle back after a duel. Returns the puzzle now on the board.
  function restoreLocalGame(): Puzzle {
    let saved: Partial<SavedGame> = {};
    try {
      saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {};
    } catch { /* start fresh */ }
    const savedPuzzle = normalizeGrid(saved.puzzle);
    const savedSolution = normalizeGrid(saved.solution);
    const savedBoard = normalizeGrid(saved.board);
    const usable = savedPuzzle && savedSolution && savedBoard && !saved.solved;
    const savedDifficulty: Difficulty = saved.difficulty === 'easy' || saved.difficulty === 'hard' ? saved.difficulty : 'medium';
    const next: Puzzle = usable
      ? { puzzle: savedPuzzle, solution: savedSolution, difficulty: savedDifficulty, clueCount: savedPuzzle.flat().filter((cell) => cell !== null).length }
      : generatePuzzle(difficulty);

    setPuzzle(next);
    setDifficulty(next.difficulty);
    setBoard(usable ? savedBoard : cloneGrid(next.puzzle));
    setNotes((usable && normalizeNotesGrid(saved.notes)) || createEmptyNotesGrid());
    setHistory(usable ? normalizeHistory(saved.history) : []);
    setElapsedSeconds(usable && Number.isFinite(saved.elapsedSeconds) ? Math.max(0, Math.floor(saved.elapsedSeconds!)) : 0);
    setTimerRunning(false);
    setOwnership(ownershipFromPuzzle(next.puzzle));
    setAiRival(createAiRival(next.puzzle));
    setSelected(null);
    setChecks([]);
    setSolved(false);
    setShowCompleteModal(false);
    setConfettiPieces([]);
    setCompletionSummary(null);
    setSharedCompletionSummary(null);
    completionSavedRef.current = false;
    comboCountRef.current = 0;
    localCompletedUnitsRef.current.clear();
    return next;
  }

  function closeSharedSession(): Puzzle {
    connectionVersion.current++;
    stopSharedRoomPolling();
    closeSharedWebSocket();
    setSharedRoom(null);
    sharedRoomRef.current = null;
    resetSharedSession();
    clearRoomFromUrl();
    if (matchPreferenceRef.current) setBattleModeState(matchPreferenceRef.current.battleMode);
    matchPreferenceRef.current = null;
    return restoreLocalGame();
  }

  function handleRoomGone(roomId: string, reason: string) {
    if (sharedRoomRef.current?.roomId !== roomId) return;
    closeSharedSession();
    flashToast(describeRoomError(reason));
    setMessage(describeRoomError(reason));
  }

  // Leaving a live duel counts as a loss, so ask first.
  function confirmLeaveDuel() {
    if (!sharedRoom || !sharedMatchIsLive || sharedRoom.role === 'spectator') return true;
    return window.confirm(locale === 'ko' ? '지금 나가면 기권패로 처리됩니다. 나가시겠습니까?' : 'Leaving now counts as a loss. Leave anyway?');
  }

  function connectSharedRoom(
    roomId: string,
    seedDifficulty?: Difficulty,
    initialRole: RoomRole = 'spectator',
    seedBattleMode: BattleMode = battleMode,
    match = false
  ) {
    if (typeof window === 'undefined') return;
    if (!isOnline) {
      flashToast(
        locale === 'ko'
          ? '✈️ 오프라인(비행기) 모드입니다. 온라인 방 대신 솔로 퍼즐을 플레이할 수 있습니다.'
          : '✈️ Offline mode active. Solo puzzles are available.'
      );
      return;
    }
    stopSharedRoomPolling();
    closeSharedWebSocket();
    setGameMode('online');
    resetSharedSession();

    const participantKey = `${ROOM_TOKEN_PREFIX}${roomId}`;
    const participantId = window.localStorage.getItem(participantKey) ?? makeClientId('p');
    window.localStorage.setItem(participantKey, participantId);

    setSharedRoom({
      roomId,
      participantId,
      role: initialRole,
      connected: false,
      snapshot: null,
      battleMode: seedBattleMode,
    });

    const version = ++connectionVersion.current;
    const action = match ? 'quick_match' : seedDifficulty ? 'create_room' : 'join_room';
    void sendSharedMessage({
      type: action,
      roomId,
      participantId,
      difficulty: seedDifficulty,
      battleMode: seedBattleMode,
    }).then((payload) => {
      if (version !== connectionVersion.current) return;
      if (!payload?.roomId) {
        setSharedRoom(null);
        clearRoomFromUrl();
        return;
      }
      if (payload.roomId !== roomId) {
        window.localStorage.removeItem(participantKey);
        roomId = payload.roomId;
        window.localStorage.setItem(`${ROOM_TOKEN_PREFIX}${roomId}`, participantId);
        setSharedRoom(current => current && { ...current, roomId });
      }
      {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('room', payload.roomId);
        window.history.replaceState(null, '', nextUrl.toString());
        setRoomInput(payload.roomId);
      }
      if (payload.snapshot) {
        applySharedSnapshot(payload.snapshot, participantId);
      }
      initSharedWebSocket(roomId, participantId);
      startSharedRoomPolling(roomId, participantId);
    });
  }

  function handleBattleModeChange(nextMode: BattleMode) {
    if (sharedRoom) {
      void roomAction('set_battle_mode', { battleMode: nextMode });
      return;
    }
    setBattleModeState(nextMode);
    const updatedItems = getItemsForBattleMode(nextMode);
    setItems(updatedItems);
    flashToast(
      locale === 'ko'
        ? `[${nextMode.toUpperCase()}] 모드: 힌트 ${updatedItems.hint}개, 자동완성 ${updatedItems.autoFill}개 지급`
        : `[${nextMode.toUpperCase()}]: ${updatedItems.hint} hints, ${updatedItems.autoFill} auto-fills granted`
    );
  }

  function disconnectSharedRoom(): Puzzle {
    if (sharedRoom) {
      void postSharedMessage({ type: 'leave_room', roomId: sharedRoom.roomId, participantId: sharedRoom.participantId });
    }
    const next = closeSharedSession();
    setMessage(locale === 'ko' ? '방에서 퇴장했습니다.' : 'Left the room.');
    return next;
  }

  function handleGameModeChange(nextMode: GameMode) {
    if (nextMode === gameMode) return;

    // Disconnect from shared room cleanly when leaving online mode
    if (!confirmLeaveDuel()) return;
    let currentPuzzle = puzzle;
    if (sharedRoom && nextMode !== 'online') {
      currentPuzzle = disconnectSharedRoom();
    }

    // Reset battle debuffs and toasts
    setActiveDebuff(null);
    setBattleToast(null);

    setGameMode(nextMode);

    if (nextMode === 'vs_ai') {
      setAiRival(createAiRival(currentPuzzle.puzzle));
      flashToast(
        locale === 'ko'
          ? '🤖 알파도쿠 AI 대결 모드로 전환되었습니다.'
          : '🤖 Switched to vs AI Rival Mode.'
      );
    } else if (nextMode === 'solo') {
      flashToast(
        locale === 'ko'
          ? '🎮 온리 싱글 모드로 전환되었습니다. (방해 효과 해제)'
          : '🎮 Switched to Solo Puzzle Mode.'
      );
    } else if (nextMode === 'online') {
      flashToast(
        locale === 'ko'
          ? '⚔️ 온라인 1v1 대결 모드로 전환되었습니다.'
          : '⚔️ Switched to Online 1v1 Duel Mode.'
      );
    }
  }

  function handleSelectTheme(nextTheme: ThemeId) {
    setTheme(nextTheme);
    soundEffects.setTheme(nextTheme);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
      document.documentElement.setAttribute('data-theme', nextTheme);
    } catch {
      // ignore
    }
    const cfg = getThemeConfig(nextTheme);
    flashToast(
      locale === 'ko'
        ? `${cfg.icon} [${cfg.nameKo}] 테마가 적용되었습니다!`
        : `${cfg.icon} Applied [${cfg.nameEn}] theme!`
    );
  }

  // Hydration & Storage
  useEffect(() => {
    setHydrated(true);
    try {
      const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY) as ThemeId | null;
      if (savedTheme) {
        setTheme(savedTheme);
        soundEffects.setTheme(savedTheme);
        document.documentElement.setAttribute('data-theme', savedTheme);
      } else {
        setTheme('chess');
        soundEffects.setTheme('chess');
        document.documentElement.setAttribute('data-theme', 'chess');
      }
    } catch {
      // ignore
    }

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<SavedGame>;
        const savedPuzzle = normalizeGrid(saved.puzzle);
        const savedSolution = normalizeGrid(saved.solution);
        const savedBoard = normalizeGrid(saved.board);
        const savedNotes = normalizeNotesGrid(saved.notes);
        const savedHistory = normalizeHistory(saved.history);

        if (savedPuzzle && savedSolution && savedBoard && savedNotes) {
          const restDiff = saved.difficulty === 'easy' || saved.difficulty === 'medium' || saved.difficulty === 'hard'
            ? saved.difficulty
            : 'medium';

          setDifficulty(restDiff);
          setPuzzle({
            puzzle: savedPuzzle,
            solution: savedSolution,
            clueCount: savedPuzzle.flat().filter((cell) => cell !== null).length,
            difficulty: restDiff,
          });
          setAiRival(createAiRival(savedPuzzle));
          setBoard(savedBoard);
          setNotes(savedNotes);
          setHistory(savedHistory);
          setSelected(isPosition(saved.selected) ? saved.selected : null);
          setNoteMode(Boolean(saved.noteMode));
          setSoundEnabled(saved.soundEnabled ?? true);
          setItems({
            hint: Number.isInteger(saved.items?.hint) ? Math.max(0, saved.items!.hint) : 3,
            autoFill: Number.isInteger(saved.items?.autoFill) ? Math.max(0, saved.items!.autoFill) : 1,
            shield: Number.isInteger(saved.items?.shield) ? Math.max(0, saved.items!.shield!) : 1,
          });
          setElapsedSeconds(Number.isFinite(saved.elapsedSeconds) ? Math.max(0, Math.floor(saved.elapsedSeconds!)) : 0);
          setTimerRunning(Boolean(saved.timerRunning));
          setSolved(Boolean(saved.solved));
          // Already recorded before the reload.
          completionSavedRef.current = Boolean(saved.solved);
        }
      }

      const recRaw = window.localStorage.getItem(RECORDS_KEY);
      if (recRaw) {
        setRecords(normalizeRecords(JSON.parse(recRaw)));
      }
    } catch {
      // ignore corrupted save
    }
  }, []);

  // Save to LocalStorage
  useEffect(() => {
    // An online duel must not overwrite the player's own puzzle.
    if (!hydrated || sharedRoom) return;
    const payload: SavedGame = {
      difficulty,
      puzzle: puzzle.puzzle,
      solution: puzzle.solution,
      board,
      notes,
      history,
      selected,
      noteMode,
      soundEnabled,
      items,
      locale,
      elapsedSeconds,
      timerRunning,
      solved,
    };
    if (gameMode === 'daily') {
      window.localStorage.setItem('sudoku_daily_progress', JSON.stringify({ ...payload, date: getTodayDateString() }));
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    }
  }, [hydrated, difficulty, puzzle, board, notes, history, selected, noteMode, soundEnabled, items, locale, elapsedSeconds, timerRunning, solved]);

  useEffect(() => {
    if (!hydrated) return;
    window.localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  }, [hydrated, records]);

  const [premium,setPremium] = useState<boolean>();
  // URL room check
  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;
    const roomParam = new URLSearchParams(window.location.search).get('room');
    if (!roomParam && new URLSearchParams(location.search).get('daily') === '1') {
      window.history.replaceState(null,'',location.pathname);
      startDailyChallenge();
    }
    if (roomParam) {
      connectSharedRoom(roomParam, undefined, 'spectator');
    }
    return () => {
      stopSharedRoomPolling();
    };
  }, [hydrated]);

  // Timer interval
  useEffect(() => {
    if (!timerRunning) {
      timerOriginRef.current = null;
      return;
    }
    timerOriginRef.current = Date.now() - elapsedSeconds * 1000;
    const interval = window.setInterval(() => {
      if (!timerOriginRef.current) return;
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - timerOriginRef.current) / 1000)));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning]);

  // Countdown tick
  useEffect(() => {
    if (!sharedMatchIsCountdown) return;
    const interval = window.setInterval(() => setSharedCountdownTick((t) => t + 1), 1000);
    return () => window.clearInterval(interval);
  }, [sharedMatchIsCountdown]);

  // Sync match countdown and live duel start status messages
  useEffect(() => {
    if (sharedMatchIsCountdown) {
      const sec = sharedMatchCountDownSeconds ?? 5;
      setMessage(
        locale === 'ko'
          ? `상대방이 연결되었습니다. ${sec}초 후 시작합니다!`
          : `Opponent joined. Starting in ${sec} seconds!`
      );
    } else if (sharedMatchIsPlaying && !solved) {
      setMessage(
        locale === 'ko'
          ? '⚡ 대결이 시작되었습니다! 상대방보다 먼저 퍼즐을 완성하세요!'
          : '⚡ Duel has begun! Complete the puzzle before your opponent!'
      );
    }
  }, [sharedMatchIsCountdown, sharedMatchCountDownSeconds, sharedMatchIsPlaying, solved, locale]);

  // Auto-switch to Sudoku board when 1:1 match countdown begins or match starts
  useEffect(() => {
    const prevPhase = prevSharedMatchPhaseRef.current;
    prevSharedMatchPhaseRef.current = sharedMatchPhase;

    if (
      (sharedMatchPhase === 'countdown' && prevPhase !== 'countdown') ||
      (sharedMatchPhase === 'playing' && prevPhase !== 'playing' && !solved)
    ) {
      setActivePanel('play');
      triggerHaptic('success');
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      }
    }
  }, [sharedMatchPhase, solved]);

  // Tactile haptic feedback on each countdown tick
  useEffect(() => {
    if (sharedMatchIsCountdown && sharedMatchCountDownSeconds !== null) {
      triggerHaptic('note');
    }
  }, [sharedMatchIsCountdown, sharedMatchCountDownSeconds]);

  // Solved event
  useEffect(() => {
    if (!solved) {
      celebratedRef.current = false;
      return;
    }
    // Runs again on every later room update; the result must be announced only once.
    if (celebratedRef.current) return;
    celebratedRef.current = true;
    setTimerRunning(false);
    setActiveDebuff(null);
    if (sharedRoom?.role === 'spectator') return;

    const isViewerWinner =
      gameMode === 'vs_ai'
        ? sharedCompletionSummary?.completedBy !== 'ai-rival-alphadoku'
        : !sharedRoom || !sharedCompletionSummary || sharedCompletionSummary.completedBy === sharedRoom.participantId;

    if (isViewerWinner) {
      setShowCompleteModal(true);
      setConfettiPieces(
        Array.from({ length: 72 }, (_, index) => ({
          left: Math.random() * 100,
          delay: Math.random() * 0.9,
          duration: 2.2 + Math.random() * 1.9,
          size: 6 + Math.random() * 12,
          hue: [42, 112, 188, 264, 330, 16][index % 6],
          rotation: Math.random() * 360,
        }))
      );
    } else {
      setShowCompleteModal(false);
      setConfettiPieces([]);
    }

    if (soundEnabled) {
      if (
        (sharedRoom && sharedCompletionSummary && sharedCompletionSummary.completedBy !== sharedRoom.participantId) ||
        (gameMode === 'vs_ai' && sharedCompletionSummary?.completedBy === 'ai-rival-alphadoku')
      ) {
        triggerHaptic('error');
        void soundEffects.playDefeat();
      } else {
        triggerHaptic('victory');
        void soundEffects.playVictory();
      }
    } else {
      triggerHaptic(isViewerWinner ? 'victory' : 'error');
    }

    if (!sharedRoom && !completionSavedRef.current) {
      completionSavedRef.current = true;
      const newRecord: RecordEntry = {
        difficulty,
        elapsedSeconds,
        clueCount: puzzle.clueCount,
        completedAt: new Date().toISOString(),
      };
      const updated = [newRecord, ...records]
        .sort((a, b) => a.elapsedSeconds - b.elapsedSeconds || b.completedAt.localeCompare(a.completedAt))
        .slice(0, 50);

      setRecords(updated);
      setCompletionSummary({
        ...newRecord,
        rank: updated.findIndex((r) => r.completedAt === newRecord.completedAt) + 1,
        total: updated.length,
      });

      // Update Competitive Rank RP for vs_ai or battle duels
      if (gameMode === 'vs_ai') {
        const { nextProfile, diff, promoted } = calculateRpChange(rankProfile, isViewerWinner, battleMode);
        setRankProfile(nextProfile);
        try {
          localStorage.setItem('sudoku_rank_profile', JSON.stringify(nextProfile));
        } catch {}
        if (promoted) {
          flashToast(locale === 'ko' ? `🎉 [${nextProfile.tier.toUpperCase()}] 티어로 승급했습니다! (+${diff} RP)` : `🎉 Promoted to ${nextProfile.tier.toUpperCase()}! (+${diff} RP)`);
        } else if (isViewerWinner) {
          flashToast(locale === 'ko' ? `⚔️ 배틀 승리! +${diff} RP 획득` : `⚔️ Victory! +${diff} RP gained`);
        }
      }

      // Update Daily Challenge Streak
      if (gameMode === 'daily' && isViewerWinner) {
        const today = getTodayDateString();
        const prevStreak = dailyState.currentStreak;
        const alreadySolvedToday = dailyState.lastSolvedDate === today;
        const consecutive = dailyState.lastSolvedDate && Date.parse(today) - Date.parse(dailyState.lastSolvedDate) === 86400000;
        const newStreak = alreadySolvedToday ? prevStreak : consecutive ? prevStreak + 1 : 1;
        const nextDailyState: DailyChallengeState = {
          currentStreak: newStreak,
          bestStreak: Math.max(dailyState.bestStreak, newStreak),
          lastSolvedDate: today,
          records: {
            ...dailyState.records,
            [today]: {
              date: today,
              solved: true,
              timeSeconds: elapsedSeconds,
              completedAt: new Date().toISOString(),
            },
          },
        };
        setDailyState(nextDailyState);
        try {
          localStorage.setItem('sudoku_daily_challenge', JSON.stringify(nextDailyState));
        } catch {}
        flashToast(
          locale === 'ko'
            ? `📅 오늘의 챌린지 클리어! 🔥 ${newStreak}일 연속 달성!`
            : `📅 Daily Challenge Complete! 🔥 ${newStreak} day streak!`
        );
      }
    }
  }, [solved, difficulty, elapsedSeconds, puzzle.clueCount, records, soundEnabled, sharedRoom, gameMode, battleMode, rankProfile, dailyState, locale]);

  // Board Cell Interaction
  function handleCellClick(rowIndex: number, colIndex: number) {
    if (soundEnabled) void soundEffects.playCellSelect();
    if (selected?.row === rowIndex && selected?.col === colIndex) {
      setSelected(null);
      return;
    }
    setSelected({ row: rowIndex, col: colIndex });
  }

  function updateCell(value: number) {
    if (sharedMatchGateActive) {
      setMessage(locale === 'ko' ? '대결이 시작될 때까지 기다려 주세요.' : 'Please wait for the match to start.');
      return;
    }
    if (isSpectator) return;
    if (Date.now() < mistakeCooldownUntil) {
      const remainSec = Math.ceil((mistakeCooldownUntil - Date.now()) / 1000);
      flashToast(
        locale === 'ko'
          ? `⚠️ 연속 오답 페널티 적용 중! (${remainSec}초 후 입력 가능)`
          : `⚠️ Mistake cooldown active! (${remainSec}s remaining)`
      );
      return;
    }
    if (activeDebuff?.type === 'freeze') {
      setMessage(locale === 'ko' ? '보드가 얼어붙어 입력할 수 없습니다!' : 'Board is frozen! Cannot enter numbers.');
      return;
    }
    if (!selected) return;
    const { row, col } = selected;
    if (fixedCells[row][col] || solved) return;
    if (value < 1 || value > 9) return;

    // 777 Jackpot Easter Egg check (when inputting 7 repeatedly)
    if (value === 7) {
      const now = Date.now();
      if (now - tabTapCountRef.current.lastTime < 1500) {
        tabTapCountRef.current.count += 1;
        if (tabTapCountRef.current.count >= 7) {
          tabTapCountRef.current.count = 0;
          triggerEasterEgg('jackpot');
        }
      } else {
        tabTapCountRef.current = { count: 1, lastTime: now };
      }
    }

    startTimerIfNeeded();

    if (noteMode) {
      const nextNotes = toggleNote(notes, row, col, value);
      setNotes(nextNotes);
      setHistory((cur) => [...cur, captureSnapshot()].slice(-30));
      setHintPreview(null);
      if (soundEnabled) void soundEffects.playNote();
      return;
    }

    const currentValue = board[row][col];
    const currentNotes = notes[row][col];
    const nextBoard = cloneGrid(board);
    const nextNotes = cloneNotes(notes);

    if (currentValue === value && currentNotes.length === 0) {
      nextBoard[row][col] = null;
      nextNotes[row][col] = [value];
      setBoard(nextBoard);
      setNotes(nextNotes);
      setHistory((cur) => [...cur, captureSnapshot()].slice(-30));
      if (soundEnabled) void soundEffects.playNote();
      if (sharedRoom) sendMove(row, col, null);
      return;
    }

    nextBoard[row][col] = value;
    const nextNotesFinal = autoCleanupNotes
      ? cleanupNotesAfterNumber(notes, row, col, value)
      : (() => {
          const nn = cloneNotes(notes);
          nn[row][col] = [];
          return nn;
        })();

    setBoard(nextBoard);
    setNotes(nextNotesFinal);
    setHistory((cur) => [...cur, captureSnapshot()].slice(-30));
    setChecks([]);
    setHintPreview(null);

    if (sharedRoom) {
      // The server judges the move; combo and mistake feedback arrive with its reply.
      triggerHaptic('input');
      if (soundEnabled) void soundEffects.playInput(value);
      sendMove(row, col, value);
      return;
    }

    const isCorrect = value === puzzle.solution[row][col];
    const isEasy = difficulty === 'easy';
    let currentCombo = 0;

    if (isCorrect) {
      consecutiveMistakesRef.current = 0;
      const now = Date.now();
      const timeSinceLast = now - lastCorrectMoveTimeRef.current;
      lastCorrectMoveTimeRef.current = now;

      // Speed combo: if correct answer entered within 4 seconds of previous correct move
      if (timeSinceLast <= 4000 && comboCountRef.current > 0) {
        comboCountRef.current += 1;
      } else {
        comboCountRef.current = 1;
      }
      currentCombo = comboCountRef.current;

      // Bonus shield reward upon hitting 3x combo in battle modes
      if (currentCombo === 3 && gameMode !== 'solo') {
        setItems((prev) => ({ ...prev, shield: Math.min(3, (prev.shield || 0) + 1) }));
      }

      if (currentCombo >= 2) {
        showCombo(currentCombo, false);
      } else {
        triggerHaptic('input');
        if (soundEnabled) {
          if (isEasy) {
            void soundEffects.playCorrect();
          } else {
            void soundEffects.playInput(value);
          }
        }
      }
    } else {
      // Wrong answer
      comboCountRef.current = 0;

      if (isEasy) {
        // Beginner friendly: gently notify errors on Easy difficulty only
        triggerHaptic('error');
        if (soundEnabled) void soundEffects.playMistake(1);
        flashToast(
          locale === 'ko'
            ? '⚠️ 올바른 숫자가 아닙니다.'
            : '⚠️ Incorrect number.'
        );
      } else {
        // Medium & Hard: Do NOT reveal mistakes or penalize! Treat purely as user input
        triggerHaptic('input');
        if (soundEnabled) void soundEffects.playInput(value);
      }
    }

    checkLocalUnitCompletion(row, col, nextBoard);
    if (gameMode === 'vs_ai' && currentCombo >= 3 && battleMode !== 'off') {
      const duration = battleMode === 'hard' ? 3200 : 2500;
      setAiRival((cur) => applyDebuffToAi(cur, duration));
      if (soundEnabled) void soundEffects.playAttackLaunch();
      setBattleToast({
        id: `player-combo-ai-${Date.now()}`,
        type: 'attack_launched',
        title: locale === 'ko' ? '⚡ 콤보 기습 공격!' : '⚡ Combo Blitz Strike!',
        subtitle:
          locale === 'ko'
            ? `${currentCombo}연속 콤보로 알파도쿠 AI의 입력을 정지시켰습니다!`
            : `Stunned Alphadoku AI with ${currentCombo}x combo!`,
        timestamp: Date.now(),
      });
    }

    if (boardMatchesSolution(nextBoard, puzzle.solution)) {
      setSolved(true);
    }
  }

  function clearCell() {
    if (sharedMatchGateActive || isSpectator || !selected || solved || activeDebuff?.type === 'freeze') return;
    const { row, col } = selected;
    if (fixedCells[row][col]) return;

    startTimerIfNeeded();
    const nextBoard = cloneGrid(board);
    const nextNotes = cloneNotes(notes);
    nextBoard[row][col] = null;
    nextNotes[row][col] = [];

    setBoard(nextBoard);
    setNotes(nextNotes);
    setHistory((cur) => [...cur, captureSnapshot()].slice(-30));
    setHintPreview(null);

    if (soundEnabled) void soundEffects.playErase();

    if (sharedRoom) sendMove(row, col, null);
  }

  function handleFillAllCandidates() {
    triggerHaptic('note');
    const autoNotes = computeAllCandidates(board);
    setNotes(autoNotes);
    setHistory((cur) => [...cur, captureSnapshot()].slice(-30));
    flashToast(locale === 'ko' ? '📝 모든 빈 칸에 후보 메모를 채웠습니다.' : '📝 Auto-filled all candidates.');
  }

  function startDailyChallenge() {
    triggerHaptic('selection');
    const today = getTodayDateString();
    if (!confirmLeaveDuel()) return;
    if (sharedRoom) disconnectSharedRoom();
    completionSavedRef.current = false;
    setSharedCompletionSummary(null);
    setCompletionSummary(null);
    const daily = generateDailyPuzzle(today);
    setOwnership(ownershipFromPuzzle(daily.puzzle));
    let progress: Partial<SavedGame> = {};
    try {
      const saved = JSON.parse(localStorage.getItem('sudoku_daily_progress') || 'null');
      if (saved?.date === today && !saved.solved) progress = saved;
    } catch { /* Start fresh if the saved progress cannot be read. */ }
    setGameMode('daily');
    setDifficulty(daily.difficulty);
    setPuzzle(daily);
    setBoard(normalizeGrid(progress.board) ?? cloneGrid(daily.puzzle));
    setNotes(normalizeNotesGrid(progress.notes) ?? createEmptyNotesGrid());
    setHistory([]);
    setSelected(null);
    setChecks([]);
    setSolved(false);
    setShowCompleteModal(false);
    const resumedSeconds = typeof progress.elapsedSeconds === 'number' && Number.isSafeInteger(progress.elapsedSeconds)
      ? Math.max(0, progress.elapsedSeconds) : 0;
    // An already running interval survives switching puzzles and needs a new origin.
    timerOriginRef.current = Date.now() - resumedSeconds * 1000;
    setElapsedSeconds(resumedSeconds);
    setTimerRunning(true);
    setActivePanel('play');
    flashToast(
      locale === 'ko'
        ? `📅 [${today}] 오늘의 스도쿠를 시작합니다!`
        : `📅 [${today}] Daily Challenge Started!`
    );
  }

  function handleStartAiBattle(resetPuzzle: boolean = false) {
    triggerHaptic('success');
    setGameMode('vs_ai');
    if (resetPuzzle || solved || sharedCompletionSummary) {
      resetGame(difficulty);
    } else {
      setAiRival(createAiRival(puzzle.puzzle));
      setSharedCompletionSummary(null);
      setSolved(false);
    }
    setTimerRunning(true);
    setActivePanel('play');
    flashToast(
      locale === 'ko'
        ? '🤖 알파도쿠 AI 대결 시작! 수도쿠 판으로 이동했습니다.'
        : '🤖 AI Match Started! Switched to Sudoku board.'
    );
  }

  function handleUndo() {
    if (sharedMatchGateActive || sharedRoomIsActive || history.length === 0) return;
    const previous = history[history.length - 1];
    setBoard(cloneGrid(previous.board));
    setNotes(cloneNotes(previous.notes));
    setElapsedSeconds(previous.elapsedSeconds);
    setChecks([]);
    setSolved(false);
    setShowCompleteModal(false);
    setConfettiPieces([]);
    setCompletionSummary(null);
    completionSavedRef.current = false;
    setHintPreview(null);
    setHistory((cur) => cur.slice(0, -1));
    if (soundEnabled) void soundEffects.playAction('undo');
  }

  function resetGame(nextDifficulty: Difficulty = difficulty) {
    if (sharedRoom) {
      if (sharedRoom.snapshot?.solved) void roomAction('rematch');
      else void roomAction('reset_room', { difficulty: nextDifficulty });
      return;
    }

    localCompletedUnitsRef.current.clear();
    completionSavedRef.current = false;
    setActiveDebuff(null);
    setBattleToast(null);

    const nextPuzzle = generatePuzzle(nextDifficulty);
    setDifficulty(nextDifficulty);
    setPuzzle(nextPuzzle);
    setBoard(cloneGrid(nextPuzzle.puzzle));
    setNotes(createEmptyNotesGrid());
    setSelected(null);
    setHistory([]);
    setChecks([]);
    setSolved(false);
    setShowCompleteModal(false);
    setConfettiPieces([]);
    setCompletionSummary(null);
    setSharedCompletionSummary(null);
    comboCountRef.current = 0;
    lastCorrectMoveTimeRef.current = 0;
    consecutiveMistakesRef.current = 0;
    setMistakeCooldownUntil(0);
    setNoteMode(false);
    setItems(getItemsForBattleMode(battleMode));
    setAiRival(createAiRival(nextPuzzle.puzzle));
    setHintPreview(null);
    setElapsedSeconds(0);
    setTimerRunning(false);
    timerOriginRef.current = null;
    setOwnership(ownershipFromPuzzle(nextPuzzle.puzzle));
    setMessage(
      locale === 'ko'
        ? `${getDifficultyLabel(locale, nextDifficulty)} 난이도로 새 게임을 시작했습니다.`
        : `Started a new ${nextDifficulty} puzzle.`
    );
  }

  function handleHint() {
    if (sharedMatchGateActive || sharedRoomIsActive || solved || items.hint <= 0) return;
    const solvedBoard = solveSudoku(board);
    if (!solvedBoard) {
      setMessage(locale === 'ko' ? '현재 보드에 오류가 있어 힌트를 계산할 수 없습니다.' : 'Please fix conflicts first.');
      return;
    }

    let target: Position = selected;
    if (!target || fixedCells[target.row][target.col] || board[target.row][target.col] !== null) {
      target = null;
      for (let r = 0; r < 9 && !target; r++) {
        for (let c = 0; c < 9; c++) {
          if (board[r][c] === null && !fixedCells[r][c]) {
            target = { row: r, col: c };
            break;
          }
        }
      }
    }

    if (!target) return;
    const val = solvedBoard[target.row][target.col];
    if (val === null) return;

    setSelected(target);
    setHintPreview({ row: target.row, col: target.col, value: val });
    setItems((cur) => ({ ...cur, hint: Math.max(0, cur.hint - 1) }));
    if (soundEnabled) void soundEffects.playAction('hint');
    setMessage(locale === 'ko' ? `힌트: (${target.row + 1}, ${target.col + 1}) 위치는 ${val}입니다.` : `Hint: (${target.row + 1}, ${target.col + 1}) is ${val}.`);
  }

  function handleAutoFill() {
    if (sharedMatchGateActive || sharedRoomIsActive || solved || items.autoFill <= 0) return;
    const solvedBoard = solveSudoku(board);
    if (!solvedBoard) {
      setMessage(locale === 'ko' ? '현재 보드에 충돌이 있습니다. 먼저 수정해주세요.' : 'Resolve conflicts first.');
      return;
    }

    startTimerIfNeeded();
    let target: Position = selected;
    if (!target || fixedCells[target.row][target.col] || board[target.row][target.col] !== null) {
      target = null;
      for (let r = 0; r < 9 && !target; r++) {
        for (let c = 0; c < 9; c++) {
          if (board[r][c] === null && !fixedCells[r][c]) {
            target = { row: r, col: c };
            break;
          }
        }
      }
    }

    if (!target) return;
    const val = solvedBoard[target.row][target.col];
    if (val === null) return;

    const nextBoard = cloneGrid(board);
    const nextNotes = cloneNotes(notes);
    nextBoard[target.row][target.col] = val;
    nextNotes[target.row][target.col] = [];

    setBoard(nextBoard);
    setNotes(nextNotes);
    setHistory((cur) => [...cur, captureSnapshot()].slice(-30));
    setSelected(target);
    setHintPreview(null);
    setItems((cur) => ({ ...cur, autoFill: Math.max(0, cur.autoFill - 1) }));
    setChecks([]);

    if (soundEnabled) void soundEffects.playCorrect();

    if (boardMatchesSolution(nextBoard, puzzle.solution)) {
      setSolved(true);
    }
  }

  function handleCheck() {
    const wrong: { row: number; col: number }[] = [];
    const conflictList = Array.from(conflictCells).map((entry) => {
      const [r, c] = entry.split('-').map(Number);
      return { row: r, col: c };
    });

    board.forEach((row, r) => {
      row.forEach((cell, c) => {
        if (cell !== null && cell !== puzzle.solution[r][c]) {
          wrong.push({ row: r, col: c });
        }
      });
    });

    const combined = Array.from(new Map([...wrong, ...conflictList].map((it) => [`${it.row}-${it.col}`, it])).values());
    setChecks(combined);

    if (boardMatchesSolution(board, puzzle.solution)) {
      setSolved(true);
    } else if (combined.length === 0) {
      setMessage(locale === 'ko' ? '현재까지 입력한 숫자에 오류가 없습니다. 완벽해요!' : 'No conflicts found. Looking good!');
    } else {
      setMessage(locale === 'ko' ? `${combined.length}개의 칸에 오류나 중복이 있습니다.` : `${combined.length} cells have conflicts.`);
    }
  }

  // Keyboard navigation
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Leave typing (room id, nickname) and browser shortcuts alone.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select')) return;
      const key = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
        e.preventDefault();
        const cur = selected ?? { row: 0, col: 0 };
        const dRow = key === 'arrowup' ? -1 : key === 'arrowdown' ? 1 : 0;
        const dCol = key === 'arrowleft' ? -1 : key === 'arrowright' ? 1 : 0;
        setSelected({
          row: Math.max(0, Math.min(8, cur.row + dRow)),
          col: Math.max(0, Math.min(8, cur.col + dCol)),
        });
        return;
      }

      if (!selected) return;

      if (activeDebuff?.type === 'freeze') {
        if ((e.key >= '1' && e.key <= '9') || e.key === 'Backspace' || e.key === 'Delete' || e.key === '0' || key === 'h' || key === 'i') {
          e.preventDefault();
          return;
        }
      }

      if (e.key >= '1' && e.key <= '9') {
        e.preventDefault();
        updateCell(Number(e.key));
      } else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
        e.preventDefault();
        clearCell();
      } else if (e.key === 'Escape') {
        setSelected(null);
      } else if (key === 'n') {
        e.preventDefault();
        setNoteMode((cur) => !cur);
      } else if (key === 'h') {
        e.preventDefault();
        handleAutoFill();
      } else if (key === 'i') {
        e.preventDefault();
        handleHint();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  // Sharing
  async function handleShare() {
    if (!completionSummary && !sharedCompletionSummary) return;
    const summaryToShare: CompletionSummary = completionSummary ?? {
      difficulty: sharedCompletionSummary!.difficulty,
      elapsedSeconds: sharedCompletionSummary!.elapsedSeconds,
      clueCount: sharedCompletionSummary!.clueCount,
      completedAt: sharedCompletionSummary!.completedAt,
      rank: 1,
      total: 1,
    };

    const text = buildShareText(summaryToShare, locale);

    try {
      if (navigator.share) {
        const svg = buildShareCardSvg(summaryToShare, locale);
        const file = new File([svg], `sudoku-${Date.now()}.svg`, { type: 'image/svg+xml' });
        await navigator.share({ title: '배틀 스도쿠', text, files: [file] });
      } else {
        const copied = await copyTextToClipboard(text);
        flashToast(copied ? (locale === 'ko' ? '결과를 클립보드에 복사했습니다!' : 'Copied result to clipboard!') : 'Failed to copy');
      }
    } catch {
      await copyTextToClipboard(text);
      flashToast(locale === 'ko' ? '결과 텍스트를 복사했습니다!' : 'Copied result text!');
    }
  }

  const isAiDefeat = gameMode === 'vs_ai' && sharedCompletionSummary?.completedBy === 'ai-rival-alphadoku';
  const isSharedDefeat = Boolean(
    sharedRoom && sharedRoom.role !== 'spectator' && sharedCompletionSummary && sharedCompletionSummary.completedBy !== sharedRoom.participantId
  );
  const isDefeated = Boolean(solved && (isAiDefeat || isSharedDefeat));

  const defeatWinnerName = useMemo(() => {
    if (isAiDefeat) return locale === 'ko' ? '알파도쿠 AI' : 'Alphadoku AI';
    if (sharedCompletionSummary) {
      const role = sharedCompletionSummary.completedByRole;
      if (role === 'host') return locale === 'ko' ? '방장' : 'Host';
      if (role === 'guest') return locale === 'ko' ? '도전자' : 'Guest';
      return locale === 'ko' ? '상대방' : 'Opponent';
    }
    return locale === 'ko' ? '상대방' : 'Opponent';
  }, [isAiDefeat, sharedCompletionSummary, locale]);

  if (!hydrated) {
    return (
      <div className={styles.container}>
        <div style={{ textAlign: 'center', padding: '60px 0', color: '#94a3b8' }}>
          {locale === 'ko' ? '배틀 스도쿠 불러오는 중…' : 'Loading Battle Sudoku…'}
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container} data-theme={theme}>
      <League ko={locale === 'ko'} solo={gameMode === 'solo'} solved={solved} onPremium={setPremium}
        giveHint={()=>setItems(current=>({...current, hint:current.hint+1}))} />
      {/* Mobile-First Segmented Tab Navigation: Play vs Battle vs Daily vs Records */}
      <div className={styles.tabNav} role="tablist">
        <button
          type="button"
          className={`${styles.tabBtn} ${activePanel === 'play' ? styles.tabBtnActive : ''}`}
          onClick={() => {
            triggerHaptic('selection');
            setActivePanel('play');
            handleLogoClick();
          }}
        >
          <GridIcon size={16} color="currentColor" />
          <span>{locale === 'ko' ? '스도쿠' : 'Play'}</span>
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${activePanel === 'battle' ? styles.tabBtnActive : ''}`}
          onClick={() => {
            triggerHaptic('selection');
            setActivePanel('battle');
          }}
        >
          <SwordIcon size={16} color="currentColor" />
          <span>{locale === 'ko' ? '배틀' : 'Battle'}</span>
          {(gameMode === 'vs_ai' || sharedRoomIsActive) && (
            <span className={styles.tabLiveBadge}>LIVE</span>
          )}
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${activePanel === 'daily' ? styles.tabBtnActive : ''}`}
          onClick={() => {
            triggerHaptic('selection');
            setActivePanel('daily');
          }}
        >
          <span style={{ fontSize: '1rem', lineHeight: 1 }}>📅</span>
          <span>{locale === 'ko' ? '데일리' : 'Daily'}</span>
          {dailyState.currentStreak > 0 && (
            <span style={{ background: '#f59e0b', color: '#000', fontSize: '0.62rem', fontWeight: 900, padding: '1px 5px', borderRadius: '6px' }}>
              {dailyState.currentStreak}
            </span>
          )}
        </button>
        <button
          type="button"
          className={`${styles.tabBtn} ${activePanel === 'records' ? styles.tabBtnActive : ''}`}
          onClick={() => {
            triggerHaptic('selection');
            setActivePanel('records');
          }}
        >
          <TrophyIcon size={16} color="currentColor" />
          <span>{locale === 'ko' ? '기록실' : 'Records'}</span>
        </button>
      </div>

      <div className={styles.layout}>
        {/* Left Column: Game Management & Panels */}
        <aside className={`${styles.card} ${activePanel === 'battle' ? styles.cardBattleMode : ''}`}>
          {activePanel === 'play' && (
            <>
              {/* Header Status HUD */}
              <HeaderStatus
                elapsedSeconds={elapsedSeconds}
                timerRunning={timerRunning}
                noteMode={noteMode}
                soundEnabled={soundEnabled}
                locale={locale}
                isOnline={isOnline}
                currentTheme={theme}
                onToggleSound={() => {
                  setSoundEnabled((cur) => {
                    const next = !cur;
                    soundEffects.unlockAudio();
                    void soundEffects.playToggle(next);
                    flashToast(
                      locale === 'ko'
                        ? (next ? '🔊 효과음이 켜졌습니다.' : '🔇 효과음이 음소거되었습니다.')
                        : (next ? '🔊 Sound enabled.' : '🔇 Sound muted.')
                    );
                    return next;
                  });
                }}
                onToggleLocale={() => setLocale((cur) => (cur === 'ko' ? 'en' : 'ko'))}
                onOpenThemeSelector={() => setIsThemeSelectorOpen(true)}
              />

              {/* Status Message */}
              <div className={styles.statusBar}>
                <span
                  className={styles.statusIndicator}
                  onClick={handleLogoClick}
                  style={{ cursor: 'pointer' }}
                  title="Lucky Click!"
                />
                <span className={styles.statusText}>{message}</span>
              </div>

              {/* Game Action Controls */}
              <GameControls
                difficulty={difficulty}
                items={items}
                locale={locale}
                sharedRoomActive={sharedRoomIsActive}
                canUndo={history.length > 0}
                onDifficultyChange={(d) => resetGame(d)}
                onNewGame={() => resetGame(difficulty)}
                onHint={handleHint}
                onAutoFill={handleAutoFill}
                onCheck={handleCheck}
                onUndo={handleUndo}
                onAutoCandidates={handleFillAllCandidates}
                autoCleanupNotes={autoCleanupNotes}
                onToggleAutoCleanup={() => setAutoCleanupNotes((v) => !v)}
              />

              {/* Desktop-only secondary Battle preview when on Play tab */}
              <div className={styles.desktopBattleWrapper}>
                <BattlePanel
                  gameMode={gameMode}
                  onGameModeChange={handleGameModeChange}
                  sharedRoom={sharedRoom}
                  battleSummary={battleSummary}
                  playerProgress={playerProgress}
                  aiProgress={aiRival.progressPercent}
                  minimapGrid={gameMode === 'vs_ai' ? aiMinimap : sharedBattleMiniMapGrid}
                  roomInput={roomInput}
                  rankProfile={rankProfile}
                  battleMode={battleMode}
                  locale={locale}
                  isOnline={isOnline}
                  elapsedSeconds={elapsedSeconds}
                  sharedCompletionSummary={sharedCompletionSummary}
                  solved={solved}
                  wsConnected={wsConnected}
                  isReconnecting={isReconnecting}
                  pingLatency={pingLatency}
                  opponentConnected={opponentConnected}
                  onRoomInputChange={setRoomInput}
                  onBattleModeChange={handleBattleModeChange}
                  onStartAiBattle={() => handleStartAiBattle(false)}
                  onNewGame={() => {
                    resetGame(difficulty);
                    setActivePanel('play');
                  }}
                  onRestartAiBattle={() => {
                    setAiRival(createAiRival(puzzle.puzzle));
                    setSharedCompletionSummary(null);
                    setSolved(false);
                    setActivePanel('play');
                    flashToast(locale === 'ko' ? '알파도쿠 AI와의 대결을 리셋했습니다.' : 'Reset AI Rival match.');
                  }}
                  onQuickMatch={quickMatch}
                  onCreateRoom={() => {
                    const id = `room-${Math.random().toString(36).slice(2, 9)}`;
                    setRoomInput(id);
                    connectSharedRoom(id, difficulty, 'host', battleMode);
                  }}
                  onJoinRoom={() => {
                    const clean = sanitizeRoomIdInput(roomInput);
                    if (clean) connectSharedRoom(clean, undefined, 'guest', battleMode);
                  }}
                  onCopyRoomId={async () => {
                    if (sharedRoom) {
                      await copyTextToClipboard(sharedRoom.roomId);
                      flashToast(locale === 'ko' ? '방 ID를 복사했습니다!' : 'Copied Room ID!');
                    }
                  }}
                  onCopyInviteLink={async () => {
                    if (sharedRoom) {
                      const officialOrigin = window.location.origin;
                      const inviteUrl = `${officialOrigin}/?room=${encodeURIComponent(sharedRoom.roomId)}`;
                      await copyTextToClipboard(inviteUrl);
                      flashToast(locale === 'ko' ? '초대 링크를 복사했습니다!' : 'Copied Invite Link!');
                    }
                  }}
                  onDisconnectRoom={() => {
                    if (confirmLeaveDuel()) disconnectSharedRoom();
                  }}
                  onGoToBoard={() => {
                    setActivePanel('play');
                    if (typeof window !== 'undefined') {
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                  }}
                />
              </div>
            </>
          )}

          {activePanel === 'battle' && (
            <>
              <HeaderStatus
                elapsedSeconds={elapsedSeconds}
                timerRunning={timerRunning}
                noteMode={noteMode}
                soundEnabled={soundEnabled}
                locale={locale}
                isOnline={isOnline}
                currentTheme={theme}
                onToggleSound={() => {
                  setSoundEnabled((cur) => {
                    const next = !cur;
                    soundEffects.unlockAudio();
                    void soundEffects.playToggle(next);
                    return next;
                  });
                }}
                onToggleLocale={() => setLocale((cur) => (cur === 'ko' ? 'en' : 'ko'))}
                onOpenThemeSelector={() => setIsThemeSelectorOpen(true)}
              />
              <BattlePanel
                gameMode={gameMode}
                onGameModeChange={handleGameModeChange}
                sharedRoom={sharedRoom}
                battleSummary={battleSummary}
                playerProgress={playerProgress}
                aiProgress={aiRival.progressPercent}
                minimapGrid={gameMode === 'vs_ai' ? aiMinimap : sharedBattleMiniMapGrid}
                roomInput={roomInput}
                rankProfile={rankProfile}
                battleMode={battleMode}
                locale={locale}
                isOnline={isOnline}
                elapsedSeconds={elapsedSeconds}
                sharedCompletionSummary={sharedCompletionSummary}
                solved={solved}
                wsConnected={wsConnected}
                isReconnecting={isReconnecting}
                pingLatency={pingLatency}
                opponentConnected={opponentConnected}
                onRoomInputChange={setRoomInput}
                onBattleModeChange={handleBattleModeChange}
                onStartAiBattle={() => handleStartAiBattle(false)}
                onNewGame={() => {
                  resetGame(difficulty);
                  setActivePanel('play');
                }}
                onRestartAiBattle={() => {
                  setAiRival(createAiRival(puzzle.puzzle));
                  setSharedCompletionSummary(null);
                  setSolved(false);
                  setActivePanel('play');
                  flashToast(locale === 'ko' ? '알파도쿠 AI와의 대결을 리셋했습니다.' : 'Reset AI Rival match.');
                }}
                onQuickMatch={quickMatch}
                onCreateRoom={() => {
                  const id = `room-${Math.random().toString(36).slice(2, 9)}`;
                  setRoomInput(id);
                  connectSharedRoom(id, difficulty, 'host', battleMode);
                }}
                onJoinRoom={() => {
                  const clean = sanitizeRoomIdInput(roomInput);
                  if (clean) connectSharedRoom(clean, undefined, 'guest', battleMode);
                }}
                onCopyRoomId={async () => {
                  if (sharedRoom) {
                    await copyTextToClipboard(sharedRoom.roomId);
                    flashToast(locale === 'ko' ? '방 ID를 복사했습니다!' : 'Copied Room ID!');
                  }
                }}
                onCopyInviteLink={async () => {
                  if (sharedRoom) {
                    const officialOrigin = window.location.origin;
                    const inviteUrl = `${officialOrigin}/?room=${encodeURIComponent(sharedRoom.roomId)}`;
                    await copyTextToClipboard(inviteUrl);
                    flashToast(locale === 'ko' ? '초대 링크를 복사했습니다!' : 'Copied Invite Link!');
                  }
                }}
                onDisconnectRoom={() => {
                    if (confirmLeaveDuel()) disconnectSharedRoom();
                  }}
                onGoToBoard={() => {
                  setActivePanel('play');
                  if (typeof window !== 'undefined') {
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
              />
            </>
          )}

          {activePanel === 'daily' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <strong style={{ color: 'var(--text-primary, #ffffff)', fontSize: '0.88rem', letterSpacing: '0.02em', textTransform: 'uppercase' }}>
                  {locale === 'ko' ? '오늘의 스도쿠' : 'Daily Sudoku Quest'}
                </strong>
                <span style={{ fontSize: '0.72rem', color: '#38bdf8', fontWeight: 800 }}>
                  {getTodayDateString()}
                </span>
              </div>

              <DailyReminder ko={locale === 'ko'} />
              {/* Daily Streak Banner */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px', background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.15) 0%, rgba(217, 119, 6, 0.05) 100%)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '14px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <span style={{ fontSize: '2rem', lineHeight: 1 }}>🔥</span>
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <span style={{ fontSize: '1.05rem', fontWeight: 900, color: '#fde68a' }}>
                      {dailyState.currentStreak}일 연속 달성 중!
                    </span>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-muted, #94a3b8)' }}>
                      최고 기록: {dailyState.bestStreak}일 연속
                    </span>
                  </div>
                </div>
                {dailyState.lastSolvedDate === getTodayDateString() && (
                  <span style={{ background: '#22c55e', color: '#052e16', fontSize: '0.72rem', fontWeight: 800, padding: '4px 8px', borderRadius: '8px' }}>
                    오늘 완료 ✓
                  </span>
                )}
              </div>

              <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #cbd5e1)', lineHeight: 1.5, margin: 0 }}>
                {locale === 'ko'
                  ? '전 세계 모든 플레이어가 오늘 하루 동일한 스도쿠 퍼즐로 승부합니다. 매일 도전하여 연속 출석 달력 스트릭을 채워보세요!'
                  : 'All players solve the exact same daily puzzle today. Challenge daily to build your golden streak!'}
              </p>

              <button
                type="button"
                className={styles.btnPrimary}
                onClick={startDailyChallenge}
                style={{ height: '48px', fontSize: '0.92rem', gap: '8px' }}
              >
                <span>📅</span>
                <span>{locale === 'ko' ? '오늘의 챌린지 도전하기' : 'Start Today\'s Quest'}</span>
              </button>
            </div>
          )}

          {activePanel === 'records' && (
            <RecordsPanel
              records={records}
              difficultyFilter={recordDifficultyFilter}
              sortMode={recordSortMode}
              locale={locale}
              onFilterChange={setRecordDifficultyFilter}
              onSortChange={setRecordSortMode}
              onExportJson={() => {
                downloadTextFile(
                  `sudoku-records-${new Date().toISOString().slice(0, 10)}.json`,
                  JSON.stringify({ records, exportedAt: new Date().toISOString() }, null, 2),
                  'application/json'
                );
              }}
              onExportCsv={() => {
                const header = ['difficulty', 'elapsedSeconds', 'clueCount', 'completedAt'];
                const rows = records.map((r) => [r.difficulty, r.elapsedSeconds, r.clueCount, r.completedAt]);
                const csv = [header, ...rows].map((row) => row.join(',')).join('\n');
                downloadTextFile(`sudoku-records-${new Date().toISOString().slice(0, 10)}.csv`, csv, 'text/csv');
              }}
              onImportJson={() => {
                const input = window.prompt(locale === 'ko' ? 'JSON 데이터를 붙여넣으세요.' : 'Paste JSON records:');
                if (!input) return;
                try {
                  const parsed = JSON.parse(input);
                  const imported = normalizeRecords(parsed.records || parsed);
                  if (imported.length > 0) {
                    setRecords(imported);
                    flashToast(locale === 'ko' ? `${imported.length}개 기록을 불러왔습니다!` : `Imported ${imported.length} records!`);
                  }
                } catch {
                  flashToast(locale === 'ko' ? '올바른 JSON 형식이 아닙니다.' : 'Invalid JSON');
                }
              }}
              onClearRecords={() => {
                if (window.confirm(locale === 'ko' ? '모든 기록을 삭제하시겠습니까?' : 'Delete all saved records?')) {
                  setRecords([]);
                  window.localStorage.removeItem(RECORDS_KEY);
                  flashToast(locale === 'ko' ? '기록이 삭제되었습니다.' : 'All records deleted.');
                }
              }}
            />
          )}
        </aside>

        {/* Right Column: The Sudoku Board & Tactile Keypad */}
        <div className={`${styles.boardColumn} ${activePanel !== 'play' ? styles.boardHiddenMobile : ''}`}>
          {/* Live 1v1 Connection Resilience & Status Indicator Bar */}
          {gameMode === 'online' && sharedRoom && (
            <div className={styles.liveConnectionBar}>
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
                      ? (locale === 'ko' ? '내 연결 복구 중…' : 'Reconnecting…')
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
                    !opponentParticipant
                      ? styles.dotGray
                      : opponentConnected
                        ? styles.dotGreen
                        : styles.dotYellowPulse
                  }`}
                />
                <span>
                  {!opponentParticipant
                    ? (locale === 'ko' ? '상대 대기 중' : 'Waiting Rival')
                    : opponentConnected
                      ? (locale === 'ko' ? '상대 연동됨' : 'Rival Synced')
                      : (locale === 'ko' ? '상대 재접속 중…' : 'Rival Reconnecting…')}
                </span>
              </div>
            </div>
          )}

          {sharedRoom?.snapshot && sharedMatchIsPlaying && (
            <DuelHud
              snapshot={sharedRoom.snapshot}
              participantId={sharedRoom.participantId}
              clockOffset={clockOffsetRef.current}
              locale={locale}
              emotes={emotes}
              onRematch={() => void roomAction('rematch')}
            />
          )}

          <SudokuBoard
            board={board}
            notes={notes}
            fixedCells={fixedCells}
            selected={selected}
            solved={solved}
            conflictCells={conflictCells}
            checks={checks}
            hintPreview={hintPreview}
            difficulty={difficulty}
            locale={locale}
            gameMode={gameMode}
            isAiWinner={isAiDefeat}
            isDefeated={isDefeated}
            defeatWinnerName={defeatWinnerName}
            defeatByForfeit={isSharedDefeat && sharedCompletionSummary?.finishReason !== 'solved'}
            onRetry={() => resetGame(difficulty)}
            onShowDetails={() => setShowCompleteModal(true)}
            sharedMatchGateActive={sharedMatchGateActive}
            sharedMatchIsCountdown={sharedMatchIsCountdown}
            sharedMatchCountDownSeconds={sharedMatchCountDownSeconds}
            activeDebuff={activeDebuff}
            battleToast={battleToast}
            onCellClick={handleCellClick}
          />

          <SudokuKeypad
            board={board}
            noteMode={noteMode}
            disabled={sharedMatchGateActive || isSpectator || !selected || solved || activeDebuff?.type === 'freeze' || Date.now() < mistakeCooldownUntil}
            scrambleActive={activeDebuff?.type === 'scramble'}
            hideRemainingCounts={difficulty === 'hard' || battleMode === 'hard'}
            locale={locale}
            onNumberClick={updateCell}
            onClearClick={clearCell}
            onToggleNoteMode={() => setNoteMode((cur) => !cur)}
            onUndoClick={handleUndo}
            canUndo={history.length > 0 && !sharedRoomIsActive}
          />

          {sharedRoom?.snapshot && (
            <DuelActions
              snapshot={sharedRoom.snapshot}
              locale={locale}
              onSkill={(skill: SkillId) => void roomAction('skill', { skill })}
              onEmote={(emote) => void postSharedMessage({
                type: 'emote', roomId: sharedRoom.roomId, participantId: sharedRoom.participantId, emote,
              })}
            />
          )}
        </div>
      </div>

      {/* Floating Toast Notification */}
      {copyToast && <div className={styles.toastAlert}>{copyToast}</div>}

      {/* Celebration Modal */}
      <CompletionModal
        isOpen={showCompleteModal}
        completionSummary={completionSummary}
        sharedCompletionSummary={sharedCompletionSummary}
        confettiPieces={confettiPieces}
        locale={locale}
        isWinner={
          gameMode === 'vs_ai'
            ? sharedCompletionSummary?.completedBy !== 'ai-rival-alphadoku'
            : !sharedRoom || !sharedCompletionSummary || sharedCompletionSummary.completedBy === sharedRoom.participantId
        }
        winnerRole={sharedCompletionSummary?.completedByRole ?? null}
        rankTierInfo={rankTierInfo}
        gameMode={gameMode}
        streak={dailyState.currentStreak}
        onClose={() => setShowCompleteModal(false)}
        onNewGame={() => {
          setShowCompleteModal(false);
          resetGame(difficulty);
        }}
        onShare={() => void handleShare()}
      />

      {premium === false && <AdBanner />}
      {/* Theme Studio Modal */}
      <ThemeSelector
        isOpen={isThemeSelectorOpen}
        currentTheme={theme}
        locale={locale}
        onSelectTheme={handleSelectTheme}
        onClose={() => setIsThemeSelectorOpen(false)}
      />
    </div>
  );
}
