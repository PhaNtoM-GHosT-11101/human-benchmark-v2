import { useEffect, useState } from 'react';
import { Award, Flame, ShieldCheck, Trophy, User } from 'lucide-react';
import { RadarChart } from '../components/RadarChart';
import { displayTitle } from '../games/registry';
import { fetchProfile } from '../lib/api';
import { formatRawMetric, rankColor } from '../lib/scoring';
import type { GameCatalogItem, ProfileResponse } from '../types/api';

interface ProfilePageProps {
  games: GameCatalogItem[];
  onNavigate: (path: string) => void;
  onOpenAuth: () => void;
  refreshTick: number;
}

export function ProfilePage({ games, onNavigate, onOpenAuth, refreshTick }: ProfilePageProps) {
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    void fetchProfile()
      .then(setProfile)
      .catch(() => setProfile(null))
      .finally(() => setLoading(false));
  }, [refreshTick]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto arena-stage rounded-3xl p-12 text-center font-mono-tabular text-xs text-[#D9FF00]">
        Loading neural telemetry profile...
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="max-w-2xl mx-auto rounded-3xl bg-[#FFF6E5] text-[#0E0D0B] border-[3px] border-[#0E0D0B] shadow-[6px_6px_0px_#D9FF00] p-12 text-center space-y-4">
        <p className="text-sm font-bold">Complete any benchmark to initialize your profile.</p>
        <button onClick={() => onNavigate('/')} className="px-5 py-2.5 btn-primary text-xs cursor-pointer">
          Back Home
        </button>
      </div>
    );
  }

  const bestMap = new Map(profile.best_scores.map((b) => [b.game_id, b]));
  const gameLookup = new Map(games.map((g) => [g.id, g]));

  const reflexPb = bestMap.get('reaction_time')?.best_raw_value;
  const typingPb = bestMap.get('typing_speed')?.best_raw_value;
  const chimpPb = bestMap.get('chimp_test')?.best_raw_value;
  const badges = [
    {
      title: 'Sub-185ms Reflex',
      unlocked: reflexPb !== undefined && reflexPb <= 185,
      hint: 'Average < 185ms in Reaction Time',
    },
    {
      title: '90+ WPM Flow',
      unlocked: typingPb !== undefined && typingPb >= 90,
      hint: 'Hit 90+ net WPM in Typing Speed',
    },
    {
      title: 'Primate Savant',
      unlocked: chimpPb !== undefined && chimpPb >= 11,
      hint: 'Reach 11+ numbers in Chimp Test',
    },
    {
      title: 'Daily S-Rank',
      unlocked: profile.recent_daily.some((d) => d.total_score >= 92),
      hint: 'Score 92+ in Daily Calibration',
    },
    {
      title: '3-Day Streak',
      unlocked: profile.longest_streak >= 3,
      hint: 'Complete 3 consecutive UTC Dailies',
    },
    {
      title: 'Full Spectrum',
      unlocked: profile.neuro_profile.disciplines_completed >= 14,
      hint: 'Record runs in all 14 disciplines',
    },
  ];

  // Sparkline across recent runs normalized scores (chronological)
  const sparkScores = [...profile.recent_runs].reverse().map((r) => r.normalized_score);

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-stage-enter">
      <div className="rounded-3xl p-6 bg-[#181612] border-[2.5px] border-[#0E0D0B] shadow-[7px_7px_0px_#D9FF00] grid lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center gap-3.5">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center border-[2.5px] border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B]"
              style={{ backgroundColor: `hsl(${profile.user.avatar_hue}, 82%, 58%)` }}
            >
              <User className="w-6 h-6 text-[#0E0D0B] stroke-[2.5]" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display font-extrabold text-2xl text-[#FFF6E5]">
                  {profile.user.display_name}
                </h1>
                {profile.user.age !== null && (
                  <span className="px-2 py-0.5 rounded-lg bg-[#D9FF00] text-[#0E0D0B] border-2 border-[#0E0D0B] text-xs font-mono-tabular font-extrabold">
                    Age {profile.user.age}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 text-xs text-[#D9FF00] font-mono-tabular font-bold mt-0.5">
                <span>{profile.user.username ? `@${profile.user.username}` : 'Quick Player'}</span>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="underline text-[#FF73E6] cursor-pointer"
                >
                  Edit Name / Age
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 font-mono-tabular">
            <div className="rounded-2xl bg-[#FFF6E5] text-[#0E0D0B] border-2 border-[#0E0D0B] p-3">
              <div className="text-[10px] uppercase font-bold text-[#0E0D0B]/60">Neuro-Index</div>
              <div className="text-2xl font-display font-extrabold text-[#2E5BFF]">
                {profile.neuro_profile.neuro_index}
              </div>
              <div className="text-xs font-extrabold text-[#0E0D0B]">{profile.neuro_profile.tier}</div>
            </div>

            <div className="rounded-2xl bg-[#D9FF00] text-[#0E0D0B] border-2 border-[#0E0D0B] p-3">
              <div className="text-[10px] uppercase font-bold text-[#0E0D0B]/70">Daily Streak</div>
              <div className="text-2xl font-display font-extrabold flex items-center gap-1">
                <Flame className="w-4 h-4 fill-[#FF4D2E] text-[#FF4D2E]" /> {profile.current_streak}d
              </div>
              <div className="text-xs font-bold text-[#0E0D0B]/70">Best {profile.longest_streak}d</div>
            </div>

            <div className="rounded-2xl bg-[#FF73E6] text-[#0E0D0B] border-2 border-[#0E0D0B] p-3">
              <div className="text-[10px] uppercase font-bold text-[#0E0D0B]/70">Completed</div>
              <div className="text-2xl font-display font-extrabold">
                {profile.neuro_profile.disciplines_completed}/14
              </div>
              <div className="text-xs font-bold text-[#0E0D0B]/70">{profile.total_daily_completed} dailies</div>
            </div>
          </div>

          {sparkScores.length >= 2 && (
            <div className="rounded-2xl bg-[#0E0D0B] border-2 border-[#FFF6E5]/15 p-3.5 flex items-center justify-between gap-4">
              <span className="text-[11px] font-mono-tabular font-bold text-[#FFF6E5]/75">
                Recent Score Trend ({sparkScores.length} runs)
              </span>
              <svg width="160" height="28" className="overflow-visible">
                <polyline
                  fill="none"
                  stroke="#D9FF00"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={sparkScores
                    .map((v, i) => {
                      const x = (i / Math.max(sparkScores.length - 1, 1)) * 160;
                      const y = 26 - (Math.max(0, Math.min(100, v)) / 100) * 24;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(' ')}
                />
              </svg>
            </div>
          )}

          {profile.user.is_guest && (
            <button
              onClick={onOpenAuth}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D9FF00] text-[#0E0D0B] border-2 border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B] font-display font-extrabold text-xs cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" /> Save Account Handle
            </button>
          )}
        </div>

        <div className="lg:col-span-5">
          <RadarChart pillars={profile.neuro_profile.pillars} size={250} />
        </div>
      </div>

      {/* Achievement Milestones */}
      <div className="rounded-3xl p-5 sm:p-6 bg-[#FFF6E5] text-[#0E0D0B] border-[2.5px] border-[#0E0D0B] shadow-[6px_6px_0px_#FF73E6] space-y-3">
        <h2 className="font-display font-extrabold text-base text-[#0E0D0B] flex items-center gap-2">
          <Award className="w-4 h-4 stroke-[2.5]" /> Calibration Milestones
        </h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {badges.map((b) => (
            <div
              key={b.title}
              className={`rounded-2xl p-3.5 border-2 border-[#0E0D0B] transition ${
                b.unlocked
                  ? 'bg-[#D9FF00] text-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B]'
                  : 'bg-white/60 text-[#0E0D0B]/55'
              }`}
            >
              <div className="font-display font-extrabold text-xs flex items-center justify-between gap-2">
                <span>{b.title}</span>
                <span
                  className={`text-[10px] font-mono-tabular px-1.5 py-0.5 rounded uppercase border ${
                    b.unlocked
                      ? 'bg-[#0E0D0B] text-[#D9FF00] border-[#0E0D0B]'
                      : 'border-[#0E0D0B]/20 text-[#0E0D0B]/50'
                  }`}
                >
                  {b.unlocked ? 'Unlocked' : 'Locked'}
                </span>
              </div>
              <div className="text-[11px] font-medium opacity-80 mt-1">{b.hint}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="arena-stage rounded-3xl p-5 sm:p-6 space-y-3">
        <h2 className="font-display font-extrabold text-base text-[#FFF6E5] flex items-center gap-2">
          <Trophy className="w-4 h-4 text-[#D9FF00]" /> Personal Bests
        </h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {games.map((g) => {
            const pb = bestMap.get(g.id);
            return (
              <button
                key={g.id}
                onClick={() => onNavigate(`/play/${g.slug}`)}
                className="text-left rounded-2xl bg-[#FFF6E5] text-[#0E0D0B] hover:bg-[#D9FF00] border-2 border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B] p-3.5 flex items-center justify-between transition cursor-pointer font-mono-tabular"
              >
                <div>
                  <div className="font-display font-extrabold text-xs text-[#0E0D0B]">{displayTitle(g)}</div>
                  <div className="text-[11px] text-[#0E0D0B]/60">{pb ? `${pb.run_count} runs` : 'Unplayed'}</div>
                </div>
                <div className="text-right">
                  <div className="font-extrabold text-xs text-[#2E5BFF]">
                    {pb ? formatRawMetric(pb.best_raw_value, g.unit) : '—'}
                  </div>
                  {pb && <div className="text-[10px] font-bold text-[#0E0D0B]/70">{pb.best_normalized_score.toFixed(1)} pts</div>}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {profile.recent_runs.length > 0 && (
        <div className="arena-stage rounded-3xl p-5 sm:p-6 space-y-3">
          <h2 className="font-display font-extrabold text-base text-[#FFF6E5]">Recent Telemetry</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono-tabular">
              <thead>
                <tr className="text-left text-[#FFF6E5]/55 border-b-2 border-[#FFF6E5]/15">
                  <th className="pb-2">Discipline</th>
                  <th className="pb-2">Mode</th>
                  <th className="pb-2 text-right">Metric</th>
                  <th className="pb-2 text-right">Score</th>
                  <th className="pb-2 text-right">Percentile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFF6E5]/10">
                {profile.recent_runs.map((run) => {
                  const g = gameLookup.get(run.game_id);
                  return (
                    <tr key={run.id}>
                      <td className="py-2.5 font-semibold text-[#FFF6E5]">{displayTitle(run.game_id)}</td>
                      <td className="py-2.5 uppercase text-[#FFF6E5]/55">{run.mode}</td>
                      <td className="py-2.5 text-right text-[#FFF6E5]/85">
                        {g ? formatRawMetric(run.raw_value, g.unit) : run.raw_value}
                      </td>
                      <td className="py-2.5 text-right font-extrabold text-[#D9FF00]">
                        {run.normalized_score.toFixed(1)}
                      </td>
                      <td className="py-2.5 text-right">
                        <span className={`px-2 py-0.5 rounded-md border-2 font-extrabold ${rankColor(run.normalized_score >= 92 ? 'S' : run.normalized_score >= 84 ? 'A' : 'B')}`}>
                          {run.percentile.toFixed(1)}th
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
