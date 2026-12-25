import { useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { formatRawMetric } from '../lib/scoring';
import type { GameCatalogItem, GlobalLeaderboardEntry } from '../types/api';

interface ParticipantChartProps {
  rows: GlobalLeaderboardEntry[];
  selectedGame: string;
  activeGame?: GameCatalogItem;
}

const BAR_COLORS = ['#D9FF00', '#3DFFAE', '#FF73E6', '#00D4FF', '#2E5BFF', '#FF4D2E'];

export function ParticipantChart({ rows, selectedGame, activeGame }: ParticipantChartProps) {
  const [metric, setMetric] = useState<'score' | 'runs'>('score');

  const chartRows = useMemo(() => {
    const sorted = [...rows].sort((a, b) =>
      metric === 'runs' ? b.runs - a.runs || b.score - a.score : b.score - a.score || b.runs - a.runs
    );
    return sorted.slice(0, 15);
  }, [rows, metric]);

  const maxValue = useMemo(() => {
    if (chartRows.length === 0) return 1;
    const rawMax = Math.max(
      ...chartRows.map((r) => (metric === 'runs' ? r.runs : r.score))
    );
    return rawMax > 0 ? rawMax : 1;
  }, [chartRows, metric]);

  if (chartRows.length === 0) return null;

  const isOverall = selectedGame === 'overall';

  return (
    <section className="rounded-3xl border-[2.5px] border-[#0E0D0B] bg-[#181612] text-[#FFF6E5] p-5 sm:p-6 shadow-[6px_6px_0px_#3DFFAE] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#3DFFAE] border-2 border-[#0E0D0B] flex items-center justify-center text-[#0E0D0B] shrink-0">
            <BarChart3 className="w-4 h-4 stroke-[2.5]" />
          </div>
          <div>
            <h2 className="font-display font-extrabold text-base sm:text-lg text-[#FFF6E5] leading-tight">
              Participants Chart
            </h2>
            <p className="text-[11px] font-mono-tabular text-[#FFF6E5]/60">
              Top {chartRows.length} players in{' '}
              {isOverall ? 'Overall Neuro-Index' : activeGame?.short_name || selectedGame}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-[#0E0D0B] p-1 rounded-xl border border-[#FFF6E5]/15">
          <button
            type="button"
            onClick={() => setMetric('score')}
            className={`px-3 py-1 rounded-lg font-mono-tabular text-[11px] font-extrabold cursor-pointer transition ${
              metric === 'score'
                ? 'bg-[#D9FF00] text-[#0E0D0B]'
                : 'text-[#FFF6E5]/65 hover:text-white'
            }`}
          >
            {isOverall ? 'BY INDEX' : 'BY SCORE'}
          </button>
          <button
            type="button"
            onClick={() => setMetric('runs')}
            className={`px-3 py-1 rounded-lg font-mono-tabular text-[11px] font-extrabold cursor-pointer transition ${
              metric === 'runs'
                ? 'bg-[#3DFFAE] text-[#0E0D0B]'
                : 'text-[#FFF6E5]/65 hover:text-white'
            }`}
          >
            BY RUNS
          </button>
        </div>
      </div>

      <div className="space-y-2.5" role="img" aria-label="Horizontal bar chart of participating players">
        {chartRows.map((entry, idx) => {
          const val = metric === 'runs' ? entry.runs : entry.score;
          const pct = Math.max(4, Math.min(100, (val / maxValue) * 100));
          const barColor = BAR_COLORS[idx % BAR_COLORS.length];
          const label =
            metric === 'runs'
              ? `${entry.runs} ${entry.runs === 1 ? 'run' : 'runs'}`
              : isOverall
              ? `${Math.round(entry.score)}`
              : activeGame
              ? `${formatRawMetric(entry.raw_value, activeGame.unit)} (${entry.score.toFixed(0)})`
              : entry.score.toFixed(1);

          return (
            <div
              key={`${entry.rank}-${entry.display_name}-${idx}`}
              className="grid grid-cols-12 items-center gap-2 sm:gap-3 font-mono-tabular text-xs"
            >
              <div className="col-span-4 sm:col-span-3 flex items-center gap-1.5 min-w-0">
                <span className="text-[10px] font-extrabold text-[#FFF6E5]/45 w-5 shrink-0">
                  #{idx + 1}
                </span>
                <span
                  className="w-2.5 h-2.5 rounded-full border border-[#0E0D0B] shrink-0"
                  style={{ backgroundColor: `hsl(${entry.avatar_hue}, 82%, 62%)` }}
                />
                <span className="font-semibold text-[#FFF6E5] truncate" title={entry.display_name}>
                  {entry.display_name}
                </span>
              </div>

              <div className="col-span-5 sm:col-span-7 h-6 rounded-lg bg-[#0E0D0B] border border-[#FFF6E5]/10 p-0.5 overflow-hidden">
                <div
                  className="h-full rounded-md transition-all duration-500 flex items-center justify-end pr-1.5"
                  style={{ width: `${pct}%`, backgroundColor: barColor }}
                  title={`${entry.display_name}: ${label}`}
                >
                  {pct >= 28 && entry.age && (
                    <span className="hidden sm:inline text-[9px] font-extrabold text-[#0E0D0B]/80">
                      {entry.age}y
                    </span>
                  )}
                </div>
              </div>

              <div className="col-span-3 sm:col-span-2 text-right font-extrabold text-[#D9FF00] text-[11px] sm:text-xs whitespace-nowrap truncate">
                {label}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
