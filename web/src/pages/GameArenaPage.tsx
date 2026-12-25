import { useEffect, useRef, useState } from 'react';
import { AimTrainerGame } from '../games/AimTrainerGame';
import { ChimpTestGame } from '../games/ChimpTestGame';
import { NumberMemoryGame } from '../games/NumberMemoryGame';
import { PerceptAngleGame } from '../games/PerceptAngleGame';
import { PerceptCountGame } from '../games/PerceptCountGame';
import { PerceptSplitGame } from '../games/PerceptSplitGame';
import { PerceptTempoGame } from '../games/PerceptTempoGame';
import { PerceptTrackGame } from '../games/PerceptTrackGame';
import { ReactionTimeGame, type GameCompletion } from '../games/ReactionTimeGame';
import { SequenceMemoryGame } from '../games/SequenceMemoryGame';
import { TypingSpeedGame } from '../games/TypingSpeedGame';
import { VerbalMemoryGame } from '../games/VerbalMemoryGame';
import { VisualMemoryGame } from '../games/VisualMemoryGame';
import { WordleGame } from '../games/WordleGame';
import { DISCIPLINE_META, displayTitle } from '../games/registry';
import { fetchDistribution, startChallenge, submitRun } from '../lib/api';
import { soundEngine } from '../lib/audio';
import { ageBracket, formatRawMetric } from '../lib/scoring';
import type {
  GameCatalogItem,
  GameTelemetryResponse,
  PublicAdConfig,
  SubmitRunResponse,
  UserRecord,
} from '../types/api';
import { ResultModal } from '../components/ResultModal';

interface GameArenaPageProps {
  game: GameCatalogItem;
  allGames: GameCatalogItem[];
  user: UserRecord | null;
  publicConfig: PublicAdConfig | null;
  onNavigate: (path: string) => void;
  onRunRecorded: () => Promise<void>;
}

export function GameArenaPage({
  game,
  allGames,
  user,
  publicConfig,
  onNavigate,
  onRunRecorded,
}: GameArenaPageProps) {
  const [runKey, setRunKey] = useState(0);
  const [result, setResult] = useState<SubmitRunResponse | null>(null);
  const [telemetry, setTelemetry] = useState<GameTelemetryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const challengeTokenRef = useRef<string | null>(null);

  useEffect(() => {
    setResult(null);
    setError(null);
    challengeTokenRef.current = null;
    setRunKey((k) => k + 1);
    void fetchDistribution(game.id)
      .then(setTelemetry)
      .catch(() => {});
  }, [game.id]);

  const handleBeginRun = async () => {
    setError(null);
    const resp = await startChallenge(game.id, 'ranked');
    challengeTokenRef.current = resp.challenge_token;
  };

  const handleComplete = async (res: GameCompletion) => {
    setSubmitting(true);
    setError(null);
    try {
      let token = challengeTokenRef.current;
      if (!token) {
        const started = await startChallenge(game.id, 'ranked');
        token = started.challenge_token;
      }
      const submitted = await submitRun({
        challenge_token: token,
        game_id: game.id,
        mode: 'ranked',
        raw_value: res.rawValue,
        duration_ms: res.durationMs,
        metadata: res.metadata,
      });
      challengeTokenRef.current = null;
      setResult(submitted);
      void fetchDistribution(game.id).then(setTelemetry).catch(() => {});
      soundEngine.fanfare(submitted.normalized_score >= 84);
      await onRunRecorded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed recording run');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetry = () => {
    setResult(null);
    setError(null);
    challengeTokenRef.current = null;
    setRunKey((k) => k + 1);
  };

  const meta = DISCIPLINE_META[game.id];
  const currentIdx = allGames.findIndex((g) => g.id === game.id);
  const nextGame = allGames.length > 1 ? allGames[(currentIdx + 1) % allGames.length] : null;
  const userGroup = ageBracket(user?.age);
  const bracketStat = telemetry?.age_stats.find((s) => s.bracket === userGroup);
  const recentRuns = telemetry?.user_recent_runs ?? [];

  const renderGame = () => {
    switch (game.id) {
      case 'reaction_time':
        return <ReactionTimeGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'aim_trainer':
        return <AimTrainerGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'sequence_memory':
        return <SequenceMemoryGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'visual_memory':
        return <VisualMemoryGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'chimp_test':
        return <ChimpTestGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'number_memory':
        return <NumberMemoryGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'verbal_memory':
        return <VerbalMemoryGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'typing_speed':
        return <TypingSpeedGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'wordle':
        return <WordleGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'percept_count':
        return <PerceptCountGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'percept_track':
        return <PerceptTrackGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'percept_angle':
        return <PerceptAngleGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'percept_tempo':
        return <PerceptTempoGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      case 'percept_split':
        return <PerceptSplitGame key={runKey} onBeginRun={handleBeginRun} onComplete={handleComplete} />;
      default:
        return null;
    }
  };

  return (
    <div className="w-full space-y-4 animate-stage-enter">
      {/* Quiet, Low-Contrast Studio Header (Zero Visual Distraction During Play) */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display font-extrabold text-xl text-[#FFF6E5] tracking-tight">
            {meta.plainTitle}
          </h1>
          <span className="text-[10px] font-mono-tabular font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#221E18] text-[#FFF6E5]/70 border border-[#FFF6E5]/15">
            {meta.codename}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono-tabular text-[#FFF6E5]/70">
          {game.personal_best && (
            <span>
              Best:{' '}
              <strong className="text-[#D9FF00]">
                {formatRawMetric(game.personal_best.best_raw_value, game.unit)}
              </strong>
            </span>
          )}
          {recentRuns.length > 0 && (
            <span>
              Last:{' '}
              <strong className="text-[#3DFFAE]">
                {formatRawMetric(recentRuns[0].raw_value, game.unit)}
              </strong>
            </span>
          )}
          {bracketStat && (
            <span>
              Age {bracketStat.bracket} Avg:{' '}
              <strong className="text-[#FF73E6]">
                {formatRawMetric(bracketStat.avg_raw_value, game.unit)}
              </strong>
            </span>
          )}
          {telemetry && telemetry.real_runs > 0 && (
            <span>
              Pool Median:{' '}
              <strong className="text-[#FFF6E5]">
                {telemetry.median} {game.unit}
              </strong>{' '}
              <span className="text-[#FFF6E5]/45">({telemetry.real_runs})</span>
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-[#FF4D2E] border-[2.5px] border-[#0E0D0B] shadow-[4px_4px_0px_#0E0D0B] text-xs font-mono-tabular font-bold text-[#FFF6E5] flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            onClick={handleRetry}
            className="px-3 py-1 rounded-xl bg-[#FFF6E5] text-[#0E0D0B] border-2 border-[#0E0D0B] font-extrabold cursor-pointer shrink-0"
          >
            Reset
          </button>
        </div>
      )}

      {submitting ? (
        <div className="arena-stage rounded-3xl p-16 text-center font-mono-tabular text-xs font-bold text-[#D9FF00]">
          Recording verified telemetry...
        </div>
      ) : result ? (
        <ResultModal
          game={game}
          result={result}
          recentRuns={recentRuns}
          ageStat={bracketStat}
          publicConfig={publicConfig}
          onNavigate={onNavigate}
          onRetry={handleRetry}
          onNextGame={nextGame ? () => onNavigate(`/play/${nextGame.slug}`) : undefined}
          nextGameLabel={nextGame ? `Next: ${displayTitle(nextGame)}` : undefined}
        />
      ) : (
        renderGame()
      )}
    </div>
  );
}
