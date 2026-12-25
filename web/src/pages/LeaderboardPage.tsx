import { useEffect, useState } from 'react';
import { Trophy } from 'lucide-react';
import { AdSlot } from '../components/AdSlot';
import { ParticipantChart } from '../components/ParticipantChart';
import { displayTitle } from '../games/registry';
import { fetchLeaderboard } from '../lib/api';
import { ageBracket, formatRawMetric, rankColor } from '../lib/scoring';
import type { GameCatalogItem, GlobalLeaderboardEntry, PublicAdConfig } from '../types/api';

interface LeaderboardPageProps {
  games: GameCatalogItem[];
  publicConfig: PublicAdConfig | null;
  onNavigate: (path: string) => void;
}

export function LeaderboardPage({ games, publicConfig, onNavigate }: LeaderboardPageProps) {
  const [selected, setSelected] = useState<string>('overall');
  const [bracketFilter, setBracketFilter] = useState<string>('ALL');
  const [rows, setRows] = useState<GlobalLeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    void fetchLeaderboard(selected)
      .then(setRows)
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [selected]);

  const activeGame = games.find((g) => g.slug === selected);
  const filteredRows =
    bracketFilter === 'ALL'
      ? rows
      : rows.filter((r) => ageBracket(r.age) === bracketFilter);

  return (
    <div className="max-w-4xl mx-auto space-y-5 animate-stage-enter">
      <div className="rounded-3xl p-5 bg-[#FFF6E5] text-[#0E0D0B] border-[2.5px] border-[#0E0D0B] shadow-[6px_6px_0px_#D9FF00] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#D9FF00] border-2 border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B] flex items-center justify-center text-[#0E0D0B]">
            <Trophy className="w-5 h-5 stroke-[2.5]" />
          </div>
          <div>
            <h1 className="font-display font-extrabold text-xl text-[#0E0D0B] tracking-tight">
              Global Standings
            </h1>
            <p className="text-xs font-medium text-[#0E0D0B]/70 mt-0.5">
              Filter by game and age bracket across verified runs.
            </p>
          </div>
        </div>

        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          className="px-4 py-2.5 rounded-xl bg-white border-2 border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B] text-xs font-mono-tabular font-bold text-[#0E0D0B] focus:outline-none cursor-pointer"
        >
          <option value="overall">Overall Neuro-Index</option>
          {games.map((g) => (
            <option key={g.id} value={g.slug}>
              {displayTitle(g)} ({g.unit})
            </option>
          ))}
        </select>
      </div>

      {/* Age Bracket Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {(['ALL', '<18', '18-24', '25-34', '35-44', '45+'] as const).map((br) => (
          <button
            key={br}
            type="button"
            onClick={() => setBracketFilter(br)}
            className={`px-3.5 py-1.5 rounded-xl font-mono-tabular text-xs font-extrabold border-2 transition cursor-pointer ${
              bracketFilter === br
                ? 'bg-[#D9FF00] text-[#0E0D0B] border-[#0E0D0B] shadow-[2px_2px_0px_#FF73E6]'
                : 'bg-[#171512] text-[#FFF6E5]/80 border-[#FFF6E5]/20 hover:border-[#FFF6E5]'
            }`}
          >
            {br === 'ALL' ? 'All Ages' : `Age ${br}`}
          </button>
        ))}
      </div>

      {!loading && filteredRows.length > 0 && (
        <ParticipantChart rows={filteredRows} selectedGame={selected} activeGame={activeGame} />
      )}

      <div className="arena-stage rounded-3xl p-5 sm:p-6">
        {loading ? (
          <div className="py-12 text-center font-mono-tabular text-xs text-[#D9FF00]">Loading standings...</div>
        ) : filteredRows.length === 0 ? (
          <div className="py-12 text-center font-mono-tabular text-xs text-[#FFF6E5]/60">
            No ranked runs recorded in this filter yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono-tabular">
              <thead>
                <tr className="text-left uppercase tracking-wider text-[#FFF6E5]/55 border-b-2 border-[#FFF6E5]/15">
                  <th className="pb-3 pr-2">#</th>
                  <th className="pb-3 pr-2">Player</th>
                  <th className="pb-3 pr-3">Age</th>
                  <th className="pb-3 pr-2">Tier</th>
                  <th className="pb-3 pr-2 hidden sm:table-cell text-right">{selected === 'overall' ? 'Tests' : 'Best'}</th>
                  <th className="pb-3 pr-2 text-right hidden sm:table-cell">Runs</th>
                  <th className="pb-3 text-right">{selected === 'overall' ? 'Index' : 'Score'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFF6E5]/10">
                {filteredRows.map((r, idx) => (
                  <tr key={`${r.rank}-${r.display_name}`} className="hover:bg-[#FFF6E5]/[0.04]">
                    <td className="py-3 pr-2 font-extrabold text-[#D9FF00]">
                      {bracketFilter === 'ALL' ? r.rank : idx + 1}
                    </td>
                    <td className="py-3 pr-2 text-[#FFF6E5] font-semibold">
                      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-[#0E0D0B] shrink-0"
                          style={{ backgroundColor: `hsl(${r.avatar_hue}, 82%, 62%)` }}
                        />
                        <span className="truncate max-w-[96px] sm:max-w-none">{r.display_name}</span>
                        {r.username && <span className="hidden sm:inline text-[#FFF6E5]/50">@{r.username}</span>}
                      </div>
                    </td>
                    <td className="py-3 pr-3 text-[#FFF6E5]/70 whitespace-nowrap">
                      {r.age ? `${r.age}y` : '—'}
                    </td>
                    <td className="py-3 pr-2">
                      <span
                        className={`px-2 py-0.5 rounded-md border-2 font-extrabold whitespace-nowrap ${
                          selected === 'overall'
                            ? 'border-[#0E0D0B] bg-[#3DFFAE] text-[#0E0D0B]'
                            : rankColor(r.tier)
                        }`}
                      >
                        {r.tier}
                      </span>
                    </td>
                    <td className="py-3 pr-2 hidden sm:table-cell text-right text-[#FFF6E5]/85 whitespace-nowrap">
                      {selected === 'overall'
                        ? `${Math.round(r.raw_value)}/13`
                        : activeGame
                        ? formatRawMetric(r.raw_value, activeGame.unit)
                        : r.raw_value}
                    </td>
                    <td className="py-3 pr-2 text-right text-[#FFF6E5]/55 hidden sm:table-cell">{r.runs}</td>
                    <td className="py-3 text-right font-extrabold text-[#D9FF00] text-sm whitespace-nowrap">
                      {selected === 'overall' ? Math.round(r.score) : r.score.toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <AdSlot placement="board" config={publicConfig} onNavigate={onNavigate} />
    </div>
  );
}
