import { useEffect } from 'react';
import { ArrowRight, RotateCcw, Sparkles } from 'lucide-react';
import { displayTitle } from '../games/registry';
import { launchConfetti } from '../lib/fx';
import { formatRawMetric, rankColor } from '../lib/scoring';
import type {
  GameAgeStat,
  GameCatalogItem,
  PublicAdConfig,
  RecentRunRow,
  SubmitRunResponse,
} from '../types/api';
import { AdSlot } from './AdSlot';
import { AnimatedNumber } from './AnimatedNumber';
import { BellCurveChart } from './BellCurveChart';

interface ResultModalProps {
  game: GameCatalogItem;
  result: SubmitRunResponse;
  recentRuns?: RecentRunRow[];
  ageStat?: GameAgeStat;
  publicConfig?: PublicAdConfig | null;
  onNavigate?: (path: string) => void;
  onRetry: () => void;
  onNextGame?: () => void;
  nextGameLabel?: string;
}

export function ResultModal({
  game,
  result,
  recentRuns = [],
  ageStat,
  publicConfig = null,
  onNavigate,
  onRetry,
  onNextGame,
  nextGameLabel,
}: ResultModalProps) {
  const topPercent = Math.max(0.1, 100 - result.percentile);
  const decimals = game.unit === 'pts' ? 1 : 0;

  useEffect(() => {
    if (result.is_personal_best || result.normalized_score >= 84) {
      launchConfetti();
    }
  }, [result.run_id, result.is_personal_best, result.normalized_score]);

  return (
    <div className="rounded-3xl border-[3px] border-[#0E0D0B] bg-[#FFF6E5] text-[#0E0D0B] p-6 sm:p-8 shadow-[8px_8px_0px_#D9FF00] animate-pop-in space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-1.5">
            <span className="px-2.5 py-0.5 rounded-lg bg-[#0E0D0B] text-[#D9FF00] font-mono-tabular text-xs font-extrabold uppercase">
              {displayTitle(game)}
            </span>
            {result.is_personal_best && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-mono-tabular font-extrabold bg-[#FF4D2E] text-[#FFF6E5] border-2 border-[#0E0D0B]">
                <Sparkles className="w-3 h-3" /> NEW RECORD!
              </span>
            )}
          </div>
          <div className="flex items-baseline gap-3">
            <span className="text-5xl sm:text-6xl font-display font-extrabold font-mono-tabular text-[#0E0D0B]">
              <AnimatedNumber value={result.raw_value} decimals={decimals} />{' '}
              <span className="text-xl font-bold text-[#0E0D0B]/60">{game.unit}</span>
            </span>
          </div>
          {ageStat && (
            <div className="text-xs font-mono-tabular font-bold text-[#0E0D0B]/70 mt-1">
              Your Age Group ({ageStat.bracket}) Avg:{' '}
              <span className="text-[#2E5BFF]">
                {formatRawMetric(ageStat.avg_raw_value, game.unit)}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right font-mono-tabular">
            <div className="text-[11px] font-bold uppercase text-[#0E0D0B]/60">Standing</div>
            <div className="text-xl font-extrabold text-[#2E5BFF]">
              Top <AnimatedNumber value={topPercent} decimals={1} suffix="%" />
            </div>
          </div>
          <div
            className={`w-16 h-16 rounded-2xl border-[3px] border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B] flex items-center justify-center font-display font-extrabold text-3xl ${rankColor(
              result.rank_grade
            )}`}
          >
            {result.rank_grade}
          </div>
        </div>
      </div>

      {recentRuns.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 font-mono-tabular text-[11px]">
          <span className="font-extrabold uppercase text-[#0E0D0B]/65 mr-1">History:</span>
          {recentRuns.slice(0, 5).map((r, idx) => (
            <span
              key={r.id}
              className={`px-2.5 py-1 rounded-lg border-2 border-[#0E0D0B] font-bold ${
                idx === 0 ? 'bg-[#D9FF00] text-[#0E0D0B]' : 'bg-white text-[#0E0D0B]/80'
              }`}
            >
              {formatRawMetric(r.raw_value, game.unit)}
            </span>
          ))}
        </div>
      )}

      <div className="rounded-2xl bg-[#0E0D0B] text-[#FFF6E5] border-2 border-[#0E0D0B] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular text-zinc-400 mb-2">
          <span>
            Population Curve ({result.distribution.real_runs}{' '}
            {result.distribution.real_runs === 1 ? 'real run' : 'real runs'})
          </span>
          <span>
            {result.distribution.real_runs > 0
              ? `Median ${result.distribution.median} ${game.unit} · Mean ${result.distribution.mean} ${game.unit} · Neuro-Index ${result.neuro_profile.neuro_index}`
              : `Neuro-Index ${result.neuro_profile.neuro_index}`}
          </span>
        </div>
        <BellCurveChart distribution={result.distribution} userValue={result.raw_value} accentColor="#D9FF00" />
        {result.distribution.real_runs < 3 && (
          <div className="mt-2 text-[10px] font-mono-tabular text-[#FFF6E5]/55 text-center">
            Built purely from real player runs — share this link to sharpen the distribution curve.
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onRetry}
          className="px-7 py-3 btn-primary text-sm inline-flex items-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" /> Play Again
        </button>

        {onNextGame && (
          <button
            onClick={onNextGame}
            className="px-5 py-3 rounded-xl bg-[#2E5BFF] hover:bg-[#4770FF] text-[#FFF6E5] border-2 border-[#0E0D0B] shadow-[4px_4px_0px_#0E0D0B] font-display font-extrabold text-xs inline-flex items-center gap-2 cursor-pointer transition"
          >
            {nextGameLabel ?? 'Next Game'} <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>

      <AdSlot placement="result" config={publicConfig} onNavigate={onNavigate} />
    </div>
  );
}
