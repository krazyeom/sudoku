import React from 'react';
import styles from './SudokuDuelLogo.module.css';

// One 3×3 sudoku box whose diagonals form the X of a duel: blue is you, coral is your rival.
// Keep in step with scripts/generate-icons.mjs, which draws the same mark for the app icons.
const CELLS = ['self', 'empty', 'rival', 'empty', 'center', 'empty', 'rival', 'empty', 'self'] as const;

export default function SudokuDuelLogo() {
  return (
    <div className={styles.logo}>
      <svg className={styles.mark} viewBox="0 0 56 56" aria-hidden="true">
        {CELLS.map((kind, index) => (
          <rect key={index} className={styles[kind]} x={(index % 3) * 20} y={Math.floor(index / 3) * 20} width="16" height="16" rx="4" />
        ))}
      </svg>
      <span className={styles.wordmark}>Sudoku <span>Duel</span></span>
    </div>
  );
}
