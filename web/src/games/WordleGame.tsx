import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Copy, Delete, RotateCcw } from 'lucide-react';
import type { GameCompletion } from './ReactionTimeGame';
import {
  buildWordleShareText,
  evaluateGuess,
  MAX_GUESSES,
  pickDailyWord,
  pickRandomWord,
  utcDayString,
  WORD_LENGTH,
  WORDLE_WORDS,
  wordleScore,
  type EvaluatedGuess,
  type LetterState,
  type WordleMode,
} from './wordleWords';
import { isValidWordleGuess } from './wordleDictionary';
import { soundEngine } from '../lib/audio';

interface Props {
  onBeginRun: () => Promise<void>;
  onComplete: (res: GameCompletion) => void;
}

const KEYBOARD_ROWS: readonly (readonly string[])[] = [
  ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
  ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
  ['ENTER', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', 'BACK'],
];

const STATE_PRIORITY: Record<LetterState, number> = {
  absent: 1,
  present: 2,
  correct: 3,
};

function tileClasses(state?: LetterState, hasLetter?: boolean): string {
  if (state === 'correct') {
    return 'bg-[#3DFFAE] text-[#0E0D0B] border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B]';
  }
  if (state === 'present') {
    return 'bg-[#FFB800] text-[#0E0D0B] border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B]';
  }
  if (state === 'absent') {
    return 'bg-[#2B2721] text-[#FFF6E5]/60 border-[#0E0D0B]';
  }
  if (hasLetter) {
    return 'bg-[#FFF6E5] text-[#0E0D0B] border-[#D9FF00] shadow-[2px_2px_0px_#D9FF00] scale-[1.03]';
  }
  return 'bg-[#14120F] text-[#FFF6E5] border-[#FFF6E5]/20';
}

function keyClasses(state?: LetterState, isWide?: boolean): string {
  const width = isWide ? 'px-2.5 sm:px-3.5 text-[11px] sm:text-xs' : 'min-w-[26px] sm:min-w-[36px] text-xs sm:text-sm';
  const base = `${width} h-11 sm:h-12 rounded-xl border-2 font-mono-tabular font-extrabold flex items-center justify-center transition active:translate-y-[1px] cursor-pointer select-none`;
  if (state === 'correct') {
    return `${base} bg-[#3DFFAE] text-[#0E0D0B] border-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B]`;
  }
  if (state === 'present') {
    return `${base} bg-[#FFB800] text-[#0E0D0B] border-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B]`;
  }
  if (state === 'absent') {
    return `${base} bg-[#221E18] text-[#FFF6E5]/35 border-[#0E0D0B]`;
  }
  return `${base} bg-[#FFF6E5] text-[#0E0D0B] border-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B] hover:bg-[#D9FF00]`;
}

export function WordleGame({ onBeginRun, onComplete }: Props) {
  const [mode, setMode] = useState<WordleMode>('random');
  const [dayUtc] = useState<string>(() => utcDayString());
  const [target, setTarget] = useState<string>(() => pickRandomWord());
  const [rows, setRows] = useState<EvaluatedGuess[]>([]);
  const [current, setCurrent] = useState<string>('');
  const [status, setStatus] = useState<'playing' | 'won' | 'lost'>('playing');
  const [notice, setNotice] = useState<string | null>(null);
  const [isShaking, setIsShaking] = useState(false);
  const [copied, setCopied] = useState(false);

  const startedRef = useRef(false);
  const startMsRef = useRef<number>(0);
  const finalDurationRef = useRef<number>(0);
  const noticeTimerRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);

  const triggerShake = useCallback(() => {
    setIsShaking(false);
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
    }
    window.requestAnimationFrame(() => setIsShaking(true));
    shakeTimerRef.current = window.setTimeout(() => setIsShaking(false), 320);
  }, []);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
    };
  }, []);

  const ensureStarted = useCallback(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    startMsRef.current = performance.now();
    void onBeginRun().catch(() => {
      startedRef.current = false;
    });
  }, [onBeginRun]);

  const resetRound = useCallback((nextMode: WordleMode, exclude?: string) => {
    setMode(nextMode);
    setTarget(nextMode === 'daily' ? pickDailyWord(dayUtc) : pickRandomWord(exclude));
    setRows([]);
    setCurrent('');
    setStatus('playing');
    setNotice(null);
    setIsShaking(false);
    setCopied(false);
    startedRef.current = false;
    startMsRef.current = 0;
    finalDurationRef.current = 0;
  }, [dayUtc]);

  const keyStates = useMemo(() => {
    const map = new Map<string, LetterState>();
    for (const row of rows) {
      for (let i = 0; i < WORD_LENGTH; i++) {
        const ch = row.guess[i];
        const st = row.states[i];
        const prev = map.get(ch);
        if (!prev || STATE_PRIORITY[st] > STATE_PRIORITY[prev]) {
          map.set(ch, st);
        }
      }
    }
    return map;
  }, [rows]);

  const finalScore = useMemo(() => {
    if (status === 'playing') return 0;
    return wordleScore(status === 'won', rows.length, rows);
  }, [rows, status]);

  const handleSaveResult = useCallback(() => {
    if (status === 'playing') return;
    onComplete({
      rawValue: finalScore,
      durationMs: Math.round(finalDurationRef.current || Math.max(1500, performance.now() - startMsRef.current)),
      metadata: {
        target,
        guesses: rows.map((r) => r.guess),
        solved: status === 'won',
        attempts: rows.length,
        mode,
        day_utc: mode === 'daily' ? dayUtc : undefined,
      },
    });
  }, [dayUtc, finalScore, mode, onComplete, rows, status, target]);

  const handleSubmitGuess = useCallback(() => {
    if (status !== 'playing') {
      handleSaveResult();
      return;
    }
    if (current.length < WORD_LENGTH) {
      showNotice(`Need ${WORD_LENGTH} letters`);
      triggerShake();
      return;
    }
    if (!isValidWordleGuess(current)) {
      showNotice('Not in word list');
      triggerShake();
      soundEngine.error();
      return;
    }

    ensureStarted();
    const states = evaluateGuess(current, target);
    const nextRows = [...rows, { guess: current, states }];
    setRows(nextRows);
    setCurrent('');

    const solved = states.every((s) => s === 'correct');
    if (solved) {
      finalDurationRef.current = Math.max(0, performance.now() - startMsRef.current);
      setStatus('won');
      soundEngine.fanfare(nextRows.length <= 3);
    } else if (nextRows.length >= MAX_GUESSES) {
      finalDurationRef.current = Math.max(0, performance.now() - startMsRef.current);
      setStatus('lost');
      soundEngine.error();
    } else if (states.some((s) => s === 'correct')) {
      soundEngine.chime(2, 0.14);
    } else {
      soundEngine.tick(520, 0.045, 0.035);
    }
  }, [current, ensureStarted, handleSaveResult, rows, showNotice, status, target, triggerShake]);

  const handleKeyPress = useCallback(
    (rawKey: string) => {
      if (rawKey === 'ENTER') {
        handleSubmitGuess();
        return;
      }
      if (status !== 'playing') return;

      if (rawKey === 'BACK') {
        setCurrent((prev) => prev.slice(0, -1));
        return;
      }
      if (/^[A-Z]$/.test(rawKey) && current.length < WORD_LENGTH) {
        ensureStarted();
        setCurrent((prev) => (prev.length < WORD_LENGTH ? prev + rawKey : prev));
      }
    },
    [current.length, ensureStarted, handleSubmitGuess, status]
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const el = event.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) {
        return;
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        handleKeyPress('ENTER');
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        handleKeyPress('BACK');
      } else if (/^[a-zA-Z]$/.test(event.key)) {
        handleKeyPress(event.key.toUpperCase());
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleKeyPress]);

  const handleCopyShare = async () => {
    const text = buildWordleShareText({
      solved: status === 'won',
      attempts: rows.length,
      score: finalScore,
      mode,
      dayUtc,
      rows,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showNotice('Copy failed — select manually');
    }
  };

  return (
    <div className="arena-stage rounded-3xl p-4 sm:p-6 space-y-5">
      {/* Top Mode & Info Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => resetRound('random', target)}
            className={`px-3 py-1.5 rounded-xl border-2 border-[#0E0D0B] font-mono-tabular text-xs font-extrabold transition cursor-pointer ${
              mode === 'random'
                ? 'bg-[#D9FF00] text-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B]'
                : 'bg-[#221E18] text-[#FFF6E5]/75 hover:bg-[#2F2A22]'
            }`}
          >
            Random
          </button>
          <button
            type="button"
            onClick={() => resetRound('daily')}
            className={`px-3 py-1.5 rounded-xl border-2 border-[#0E0D0B] font-mono-tabular text-xs font-extrabold transition cursor-pointer ${
              mode === 'daily'
                ? 'bg-[#3DFFAE] text-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B]'
                : 'bg-[#221E18] text-[#FFF6E5]/75 hover:bg-[#2F2A22]'
            }`}
          >
            Daily Word
          </button>
        </div>

        <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-[#FFF6E5]/75">
          <span className="px-2.5 py-1 rounded-lg bg-[#0E0D0B] border border-[#FFF6E5]/15">
            {WORDLE_WORDS.length} Common Words
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#0E0D0B] border border-[#FFF6E5]/15">
            Guess {Math.min(rows.length + (status === 'playing' ? 1 : 0), MAX_GUESSES)}/{MAX_GUESSES}
          </span>
        </div>
      </div>

      {/* Instructions / Inline Status */}
      <div className="min-h-[28px] flex items-center justify-center">
        {notice ? (
          <span className="px-3 py-1 rounded-xl bg-[#FF4D2E] text-[#FFF6E5] border-2 border-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B] font-mono-tabular text-xs font-extrabold">
            {notice}
          </span>
        ) : status === 'playing' ? (
          <p className="text-xs font-mono-tabular text-[#FFF6E5]/65 text-center">
            Enter a valid 5-letter English word · <span className="text-[#3DFFAE] font-bold">Green</span> exact ·{' '}
            <span className="text-[#FFB800] font-bold">Amber</span> wrong spot · Answers from{' '}
            {WORDLE_WORDS.length} common English words
          </p>
        ) : null}
      </div>

      {/* 6x5 Wordle Grid */}
      <div className="flex flex-col items-center gap-2">
        {Array.from({ length: MAX_GUESSES }).map((_, rowIdx) => {
          const submitted = rows[rowIdx];
          const isActive = status === 'playing' && rowIdx === rows.length;
          return (
            <div
              key={rowIdx}
              className={`grid grid-cols-5 gap-2 ${isActive && isShaking ? 'animate-shake' : ''}`}
            >
              {Array.from({ length: WORD_LENGTH }).map((__, colIdx) => {
                const letter = submitted
                  ? submitted.guess[colIdx]
                  : isActive
                  ? current[colIdx] ?? ''
                  : '';
                const state = submitted ? submitted.states[colIdx] : undefined;
                return (
                  <div
                    key={colIdx}
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border-[2.5px] flex items-center justify-center font-display font-extrabold text-xl sm:text-2xl uppercase transition-all ${tileClasses(
                      state,
                      Boolean(letter)
                    )}`}
                  >
                    {letter}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {/* Completion Banner (stays visible so players see the answer & can copy grid before saving) */}
      {status !== 'playing' && (
        <div
          className={`rounded-2xl p-4 border-[2.5px] border-[#0E0D0B] shadow-[4px_4px_0px_#0E0D0B] flex flex-wrap items-center justify-between gap-3 ${
            status === 'won' ? 'bg-[#3DFFAE] text-[#0E0D0B]' : 'bg-[#FFF6E5] text-[#0E0D0B]'
          }`}
        >
          <div className="space-y-0.5">
            <div className="font-display font-extrabold text-base sm:text-lg">
              {status === 'won'
                ? `Solved in ${rows.length}/${MAX_GUESSES} · ${finalScore} pts`
                : `Out of guesses · Answer: ${target} · ${finalScore} pts`}
            </div>
            <div className="text-xs font-mono-tabular opacity-80">
              {mode === 'daily' ? `Daily Word (${dayUtc})` : 'Random Word'} · Press Enter to save score &amp; view rankings
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyShare()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white text-[#0E0D0B] border-2 border-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B] font-mono-tabular text-xs font-extrabold cursor-pointer hover:bg-[#D9FF00]"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied Grid' : 'Copy Grid'}
            </button>

            {mode === 'random' && (
              <button
                type="button"
                onClick={() => resetRound('random', target)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#221E18] text-[#FFF6E5] border-2 border-[#0E0D0B] font-mono-tabular text-xs font-extrabold cursor-pointer hover:bg-[#0E0D0B]"
              >
                <RotateCcw className="w-3.5 h-3.5" /> New Word
              </button>
            )}

            <button
              type="button"
              onClick={handleSaveResult}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0E0D0B] text-[#D9FF00] border-2 border-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B] font-display text-xs font-extrabold cursor-pointer hover:bg-[#2E5BFF] hover:text-[#FFF6E5]"
            >
              Save &amp; View Results <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* On-Screen QWERTY Keyboard */}
      <div className="flex flex-col items-center gap-1.5 pt-1">
        {KEYBOARD_ROWS.map((row, rowIdx) => (
          <div key={rowIdx} className="flex items-center justify-center gap-1 sm:gap-1.5">
            {row.map((key) => {
              const isWide = key === 'ENTER' || key === 'BACK';
              const st = isWide ? undefined : keyStates.get(key);
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleKeyPress(key)}
                  aria-label={key === 'BACK' ? 'Backspace' : key}
                  className={keyClasses(st, isWide)}
                >
                  {key === 'BACK' ? <Delete className="w-4 h-4" /> : key}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
