export type LetterState = 'correct' | 'present' | 'absent';
export type WordleMode = 'random' | 'daily';

/**
 * 100 common, proper 5-letter English words widely used in everyday India.
 * Strictly unique, uppercase A-Z, singular (no cheap -S plurals).
 */
export const WORDLE_WORDS: readonly string[] = [
  // Everyday food, kitchen & basics (22)
  'APPLE',
  'MANGO',
  'DRINK',
  'TASTE',
  'SUGAR',
  'BREAD',
  'WATER',
  'JUICE',
  'LEMON',
  'ONION',
  'ROUND',
  'THING',
  'FRUIT',
  'SWEET',
  'LATER',
  'LUNCH',
  'CREAM',
  'HONEY',
  'GREAT',
  'GLASS',
  'PLATE',
  'SPOON',
  // Travel, places & daily life (15)
  'GROUP',
  'TRAIN',
  'METRO',
  'BREAK',
  'RIGHT',
  'TIGER',
  'DRIVE',
  'STATE',
  'RIVER',
  'OCEAN',
  'BEACH',
  'WORLD',
  'STORE',
  'HOUSE',
  'PLACE',
  // Common actions & household items (13)
  'PARTY',
  'CLOSE',
  'START',
  'EARLY',
  'TABLE',
  'CHAIR',
  'CLOCK',
  'SHIRT',
  'WATCH',
  'PHONE',
  'RADIO',
  'FRAME',
  'LIGHT',
  // Study, work & mind (16)
  'STUDY',
  'CLASS',
  'LEARN',
  'THINK',
  'SOLVE',
  'CHECK',
  'SKILL',
  'BRAIN',
  'SMART',
  'FOCUS',
  'SPEED',
  'POWER',
  'GUIDE',
  'EMAIL',
  'MONEY',
  'PAPER',
  // Games, arts & everyday objects (10)
  'CHESS',
  'MATCH',
  'SCORE',
  'SOUND',
  'MUSIC',
  'DANCE',
  'STAGE',
  'MOVIE',
  'STORY',
  'BOARD',
  // Nature, colors & feel (14)
  'NIGHT',
  'DREAM',
  'GREEN',
  'BLACK',
  'WHITE',
  'BROWN',
  'PLANT',
  'CLOUD',
  'EARTH',
  'STONE',
  'FRESH',
  'CLEAN',
  'QUIET',
  'SPACE',
  // People & qualities (10)
  'SMILE',
  'HAPPY',
  'PEACE',
  'TRUST',
  'PRIDE',
  'BRAVE',
  'HEART',
  'VOICE',
  'MAGIC',
  'FIRST',
];

export const MAX_GUESSES = 6;
export const WORD_LENGTH = 5;

export interface EvaluatedGuess {
  guess: string;
  states: LetterState[];
}

/**
 * Official two-pass Wordle evaluation so duplicate letters are scored accurately:
 * Pass 1 marks exact green matches and decrements remaining target counts.
 * Pass 2 marks yellow matches only while target letter counts remain > 0.
 */
export function evaluateGuess(guess: string, target: string): LetterState[] {
  const g = guess.toUpperCase();
  const t = target.toUpperCase();
  const states: LetterState[] = Array(WORD_LENGTH).fill('absent');
  const remaining = new Map<string, number>();

  for (let i = 0; i < WORD_LENGTH; i++) {
    if (g[i] === t[i]) {
      states[i] = 'correct';
    } else {
      remaining.set(t[i], (remaining.get(t[i]) ?? 0) + 1);
    }
  }

  for (let i = 0; i < WORD_LENGTH; i++) {
    if (states[i] === 'correct') continue;
    const count = remaining.get(g[i]) ?? 0;
    if (count > 0) {
      states[i] = 'present';
      remaining.set(g[i], count - 1);
    }
  }

  return states;
}

/**
 * Calibrated 0–100 score:
 * - Solved in 1..6 guesses => 100 / 92 / 82 / 70 / 56 / 42 pts
 * - Unsolved => up to 24 pts based on unique green letter positions discovered
 */
export function wordleScore(
  solved: boolean,
  attempts: number,
  rows: EvaluatedGuess[]
): number {
  if (solved) {
    switch (attempts) {
      case 1:
        return 100;
      case 2:
        return 92;
      case 3:
        return 82;
      case 4:
        return 70;
      case 5:
        return 56;
      default:
        return 42;
    }
  }

  const greenPositions = new Set<number>();
  for (const row of rows) {
    row.states.forEach((state, idx) => {
      if (state === 'correct') {
        greenPositions.add(idx);
      }
    });
  }
  return Math.min(24, greenPositions.size * 6);
}

export function utcDayString(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** Deterministic daily word pick shared globally per UTC date. */
export function pickDailyWord(dayUtc: string = utcDayString()): string {
  let hash = 2166136261;
  const input = `hb2-wordle:${dayUtc}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = (hash >>> 0) % WORDLE_WORDS.length;
  return WORDLE_WORDS[index];
}

export function pickRandomWord(exclude?: string): string {
  if (WORDLE_WORDS.length <= 1) return WORDLE_WORDS[0];
  let pick = WORDLE_WORDS[Math.floor(Math.random() * WORDLE_WORDS.length)];
  if (exclude && pick === exclude) {
    const idx = WORDLE_WORDS.indexOf(pick);
    pick = WORDLE_WORDS[(idx + 1 + Math.floor(Math.random() * (WORDLE_WORDS.length - 1))) % WORDLE_WORDS.length];
  }
  return pick;
}

export function buildEmojiGrid(rows: EvaluatedGuess[]): string {
  return rows
    .map((row) =>
      row.states
        .map((s) => (s === 'correct' ? '🟩' : s === 'present' ? '🟨' : '⬛'))
        .join('')
    )
    .join('\n');
}

export function buildWordleShareText(params: {
  solved: boolean;
  attempts: number;
  score: number;
  mode: WordleMode;
  dayUtc?: string;
  rows: EvaluatedGuess[];
}): string {
  const label = params.mode === 'daily' ? `Daily (${params.dayUtc ?? utcDayString()})` : 'Random';
  const tries = params.solved ? `${params.attempts}/${MAX_GUESSES}` : `X/${MAX_GUESSES}`;
  return [
    `Human Benchmark v2 — Wordle [${label}] ${tries} · ${params.score} pts`,
    '',
    buildEmojiGrid(params.rows),
    '',
    'https://human-benchmark-v2.onrender.com/play/wordle',
  ].join('\n');
}
