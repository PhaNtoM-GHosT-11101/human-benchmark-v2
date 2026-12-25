import { useState, type FormEvent } from 'react';
import { ArrowRight, Flame, Play, Search, Sparkles, UserCheck, X, Zap } from 'lucide-react';
import { AdSlot } from '../components/AdSlot';
import { CardArtwork } from '../components/CardArtwork';
import { CommunityPulseSection } from '../components/CommunityPulseSection';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { DISCIPLINE_META, PILLAR_STYLES } from '../games/registry';
import { ageBracket, formatRawMetric } from '../lib/scoring';
import type {
  CommunitySnapshot,
  DailyFetchResponse,
  GameCatalogItem,
  Pillar,
  ProfileResponse,
  PublicAdConfig,
  UserRecord,
} from '../types/api';

interface HomePageProps {
  games: GameCatalogItem[];
  daily: DailyFetchResponse | null;
  user: UserRecord | null;
  profile: ProfileResponse | null;
  community: CommunitySnapshot | null;
  publicConfig: PublicAdConfig | null;
  onQuickEnter: (displayName: string, age: number) => Promise<void>;
  onGoogleAuthenticated?: (user: UserRecord) => void;
  onCommunityUpdated: (next: CommunitySnapshot) => void;
  onNavigate: (path: string) => void;
  onOpenAuth: () => void;
}

export function HomePage({
  games,
  daily,
  user,
  profile,
  community,
  publicConfig,
  onQuickEnter,
  onGoogleAuthenticated,
  onCommunityUpdated,
  onNavigate,
  onOpenAuth,
}: HomePageProps) {
  const [tab, setTab] = useState<'all' | 'cognitive' | 'perceptual'>('all');
  const [pillarFilter, setPillarFilter] = useState<'all' | Pillar>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickName, setQuickName] = useState('');
  const [quickAge, setQuickAge] = useState('');
  const [entering, setEntering] = useState(false);
  const [enterError, setEnterError] = useState<string | null>(null);

  const cognitive = games.filter((g) => g.category === 'cognitive');
  const perceptual = games.filter((g) => g.category === 'perceptual');
  const baseCategory = tab === 'cognitive' ? cognitive : tab === 'perceptual' ? perceptual : games;
  const trimmedQ = searchQuery.trim().toLowerCase();
  const shown = baseCategory.filter((g) => {
    if (pillarFilter !== 'all' && g.pillar !== pillarFilter) return false;
    if (!trimmedQ) return true;
    const meta = DISCIPLINE_META[g.id];
    const hay = `${meta.plainTitle} ${meta.codename} ${meta.howToPlay} ${g.pillar} ${g.unit} ${g.slug}`.toLowerCase();
    return hay.includes(trimmedQ);
  });

  const neuro = profile?.neuro_profile;
  const recentRuns = profile?.recent_runs ?? [];
  const xpProgress = (neuro?.neuro_index ?? 0) % 100;
  const needsOnboarding = !user || user.age === null;
  const bracket = ageBracket(user?.age);

  const handleInlineEnter = async (e: FormEvent) => {
    e.preventDefault();
    setEnterError(null);
    const parsedAge = Number(quickAge);
    if (quickName.trim().length < 2) {
      setEnterError('Please enter at least 2 characters for your name.');
      return;
    }
    if (!Number.isFinite(parsedAge) || parsedAge < 5 || parsedAge > 120) {
      setEnterError('Please enter an age between 5 and 120.');
      return;
    }
    setEntering(true);
    try {
      await onQuickEnter(quickName.trim(), Math.round(parsedAge));
    } catch (err) {
      setEnterError(err instanceof Error ? err.message : 'Failed joining arena');
    } finally {
      setEntering(false);
    }
  };

  return (
    <div className="space-y-10 animate-stage-enter">
      {/* Clean Live Pool Telemetry Bar */}
      <div className="rounded-2xl border-2 border-[#FFF6E5]/15 bg-[#161410] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono-tabular">
        <div className="flex flex-wrap items-center gap-4 text-[#FFF6E5]/80">
          <span className="inline-flex items-center gap-1.5 font-extrabold text-[#3DFFAE]">
            <span className="w-2 h-2 rounded-full bg-[#3DFFAE] animate-pulse" />
            LIVE POOL
          </span>
          <span>
            <strong className="text-[#FFF6E5]">{community?.summary.total_players ?? 0}</strong> players
          </span>
          <span>
            <strong className="text-[#D9FF00]">{community?.summary.total_runs ?? 0}</strong> verified runs
          </span>
          <span>
            Daily #{daily?.challenge.challenge_number ?? '—'}:{' '}
            <strong className="text-[#FFF6E5]">{daily?.participants_today ?? 0}</strong> entries
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenAuth}
          className="text-xs font-bold text-[#D9FF00] hover:underline cursor-pointer"
        >
          {user?.age ? `${user.display_name} · ${user.age}y (${bracket})` : 'Set Name & Age →'}
        </button>
      </div>

      {/* Focused Editorial Hero + Player Performance Summary */}
      <section className="grid lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-3xl border-[3px] border-[#0E0D0B] bg-[#FFF6E5] text-[#0E0D0B] p-5 sm:p-9 shadow-[7px_7px_0px_#D9FF00] flex flex-col justify-between gap-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#FF4D2E] text-[#FFF6E5] border-2 border-[#0E0D0B] text-xs font-mono-tabular font-extrabold uppercase">
              DAILY #{daily?.challenge.challenge_number ?? '—'} LIVE
            </span>
            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#D9FF00] text-[#0E0D0B] border-2 border-[#0E0D0B] text-xs font-mono-tabular font-extrabold">
              <Flame className="w-3.5 h-3.5 fill-[#FF4D2E] text-[#FF4D2E]" />{' '}
              {daily?.current_streak ?? 0}D STREAK
            </span>
          </div>

          <div className="space-y-2.5">
            <h1 className="font-display font-extrabold text-3xl sm:text-5xl leading-[1.06] tracking-tight text-[#0E0D0B]">
              Benchmark your brain. Beat every{' '}
              <span className="font-serif-funk italic font-normal text-4xl sm:text-6xl text-[#2E5BFF]">
                millisecond.
              </span>
            </h1>
            <p className="text-sm sm:text-base font-medium text-[#0E0D0B]/75 max-w-xl">
              Compare your reaction latency, visual memory, and perceptual accuracy across 14 real-time drills and live age brackets.
            </p>
          </div>

          {/* Frictionless Name & Age Login Bar for New Visitors */}
          {needsOnboarding ? (
            <form
              onSubmit={handleInlineEnter}
              className="rounded-2xl bg-[#F3E9D2] border-2 border-[#0E0D0B] p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between text-[11px] font-mono-tabular font-extrabold uppercase text-[#0E0D0B]/75">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-[#2E5BFF]" /> Enter with your Name &amp; Age to join rankings &amp; polls
                </span>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="underline text-[#2E5BFF] cursor-pointer"
                >
                  Have a password?
                </button>
              </div>
              <div className="grid sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={32}
                  value={quickName}
                  onChange={(e) => setQuickName(e.target.value)}
                  placeholder="Your Name (e.g. Aditya)"
                  className="sm:col-span-6 px-3.5 py-2.5 rounded-xl bg-white border-2 border-[#0E0D0B] text-base sm:text-xs font-semibold text-[#0E0D0B] placeholder:text-[#0E0D0B]/40 focus:outline-none"
                />
                <input
                  type="number"
                  required
                  min={5}
                  max={120}
                  value={quickAge}
                  onChange={(e) => setQuickAge(e.target.value)}
                  placeholder="Age"
                  className="sm:col-span-2 px-3 py-2.5 rounded-xl bg-white border-2 border-[#0E0D0B] text-base sm:text-xs font-mono-tabular font-bold text-[#0E0D0B] placeholder:text-[#0E0D0B]/40 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={entering}
                  className="sm:col-span-4 py-2.5 px-4 rounded-xl bg-[#0E0D0B] hover:bg-[#2E5BFF] text-[#D9FF00] hover:text-white border-2 border-[#0E0D0B] font-display font-extrabold text-xs cursor-pointer transition disabled:opacity-50"
                >
                  {entering ? 'Joining...' : 'Join Arena →'}
                </button>
              </div>
              <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-t border-[#0E0D0B]/15">
                <span className="text-[11px] font-mono-tabular font-bold text-[#0E0D0B]/65">
                  Or sign up / sign in with Gmail:
                </span>
                {publicConfig?.google_client_id && onGoogleAuthenticated ? (
                  <GoogleSignInButton
                    clientId={publicConfig.google_client_id}
                    onAuthenticated={onGoogleAuthenticated}
                    onError={(msg) => setEnterError(msg)}
                  />
                ) : (
                  <button
                    type="button"
                    onClick={onOpenAuth}
                    className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-[#D9FF00] border-2 border-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B] text-xs font-display font-extrabold text-[#0E0D0B] cursor-pointer transition"
                  >
                    <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                      <path fill="#34A853" d="M12 24c3.3 0 6.08-1.09 8.11-2.96l-3.88-3.05c-1.09.73-2.48 1.16-4.23 1.16-3.25 0-6-2.2-6.98-5.15H1.01v3.14C3.03 21.15 7.21 24 12 24Z" />
                      <path fill="#FBBC05" d="M5.02 14c-.25-.73-.39-1.52-.39-2.32s.14-1.59.39-2.32V6.22H1.01C.37 7.5 0 8.95 0 11.68s.37 4.18 1.01 5.46l4.01-3.14Z" />
                      <path fill="#EA4335" d="M12 4.75c1.8 0 3.41.62 4.68 1.83l3.51-3.51C18.07 1.19 15.3 0 12 0 7.21 0 3.03 2.85 1.01 7.01l4.01 3.14C6 6.95 8.75 4.75 12 4.75Z" />
                    </svg>
                    Continue with Gmail
                  </button>
                )}
              </div>
              {enterError && (
                <div className="text-xs font-bold text-[#FF4D2E]">{enterError}</div>
              )}
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                onClick={() => onNavigate('/daily')}
                className="px-6 py-3.5 btn-hot text-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-[#FFF6E5]" />
                {daily?.completed
                  ? `Daily Score: ${daily.completed.total_score.toFixed(1)}`
                  : 'Play Daily Challenge'}
              </button>

              <button
                onClick={() => onNavigate('/combine')}
                className="px-6 py-3.5 btn-primary text-sm inline-flex items-center gap-2 cursor-pointer"
              >
                <Zap className="w-4 h-4 fill-[#0E0D0B]" /> 5-Test Brain Sprint
              </button>

              <button
                onClick={() => onNavigate('/archive')}
                className="px-4 py-3.5 rounded-xl border-2 border-[#0E0D0B] bg-white hover:bg-[#3DFFAE] text-[#0E0D0B] font-mono-tabular font-extrabold text-xs shadow-[3px_3px_0px_#0E0D0B] transition cursor-pointer"
              >
                ARCHIVE
              </button>
            </div>
          )}

          {needsOnboarding && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => onNavigate('/daily')}
                className="px-5 py-3 btn-hot text-xs inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-[#FFF6E5]" /> Play Daily #{daily?.challenge.challenge_number ?? '—'}
              </button>
              <button
                onClick={() => onNavigate('/combine')}
                className="px-5 py-3 btn-primary text-xs inline-flex items-center gap-2 cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5 fill-[#0E0D0B]" /> 5-Test Brain Sprint
              </button>
            </div>
          )}
        </div>

        {/* Right: Your Performance + Recent Runs History */}
        <div className="lg:col-span-5 rounded-3xl border-[3px] border-[#0E0D0B] bg-[#2E5BFF] text-[#FFF6E5] p-6 sm:p-7 shadow-[7px_7px_0px_#FF73E6] flex flex-col justify-between gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-[#0E0D0B] text-[#D9FF00] font-mono-tabular text-xs font-extrabold uppercase flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5" />
                {user?.display_name ?? 'Guest'}
              </span>
              {user?.age && (
                <span className="px-2 py-1 rounded-lg bg-[#FFF6E5] text-[#0E0D0B] border-2 border-[#0E0D0B] font-mono-tabular text-[11px] font-extrabold">
                  {user.age}y · {bracket}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {!user?.has_google && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="px-2 py-1 rounded-lg bg-[#FFF6E5] hover:bg-[#D9FF00] text-[#0E0D0B] border-2 border-[#0E0D0B] font-mono-tabular text-[10px] font-extrabold cursor-pointer transition"
                >
                  Connect Gmail
                </button>
              )}
              <button
                type="button"
                onClick={onOpenAuth}
                className="font-mono-tabular text-[11px] font-bold underline text-[#FFF6E5]/85 hover:text-[#D9FF00] cursor-pointer"
              >
                Edit
              </button>
            </div>
          </div>

          <div className="flex items-baseline justify-between gap-4">
            <div>
              <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#FFF6E5]/75">
                Your Neuro-Index
              </div>
              <div className="flex items-baseline gap-2.5">
                <span className="font-display font-extrabold text-5xl font-mono-tabular text-[#D9FF00]">
                  {neuro?.neuro_index ?? 0}
                </span>
                <span className="font-serif-funk italic text-2xl text-[#FFF6E5]">
                  {neuro?.tier ?? 'Initiate'}
                </span>
              </div>
            </div>
            <div className="text-right font-mono-tabular">
              <div className="text-xs font-extrabold">{neuro?.disciplines_completed ?? 0} / 14</div>
              <div className="text-[10px] text-[#FFF6E5]/70">TESTS DONE</div>
            </div>
          </div>

          <div className="h-3 rounded-lg bg-[#0E0D0B] border border-[#0E0D0B] p-0.5">
            <div
              className="h-full rounded-sm bg-[#3DFFAE] transition-all duration-500"
              style={{ width: `${Math.max(8, xpProgress)}%` }}
            />
          </div>

          {/* Previous Personal Runs OR Live Community Averages */}
          <div className="rounded-2xl bg-[#0E0D0B] border-2 border-[#0E0D0B] p-3.5 space-y-2">
            <div className="flex items-center justify-between text-[10px] font-mono-tabular uppercase tracking-wider text-[#FFF6E5]/60 font-bold">
              <span>
                {recentRuns.length > 0 ? 'Your Recent Activity' : 'Community Baselines To Beat'}
              </span>
              <span>{recentRuns.length > 0 ? `${recentRuns.length} saved` : 'Live Data'}</span>
            </div>

            {recentRuns.length > 0 ? (
              <div className="space-y-1.5">
                {recentRuns.slice(0, 3).map((run) => {
                  const meta = DISCIPLINE_META[run.game_id];
                  const g = games.find((x) => x.id === run.game_id);
                  return (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => onNavigate(`/play/${run.game_id}`)}
                      className="w-full flex items-center justify-between text-xs font-mono-tabular px-2.5 py-1.5 rounded-lg bg-[#1A1814] hover:bg-[#27231C] transition cursor-pointer"
                    >
                      <span className="font-bold text-[#FFF6E5]">{meta.plainTitle}</span>
                      <span className="text-[#D9FF00] font-extrabold">
                        {g ? formatRawMetric(run.raw_value, g.unit) : run.raw_value} · Top{' '}
                        {Math.max(0.1, 100 - run.percentile).toFixed(0)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-1.5 text-xs font-mono-tabular">
                <div className="flex justify-between px-2 py-1 rounded bg-[#1A1814]">
                  <span className="text-[#FFF6E5]/75">Pool Avg Neuro-Index</span>
                  <span className="font-extrabold text-[#D9FF00]">
                    {community && community.summary.avg_neuro_index > 0
                      ? `${Math.round(community.summary.avg_neuro_index)} pts`
                      : '—'}
                  </span>
                </div>
                <div className="flex justify-between px-2 py-1 rounded bg-[#1A1814]">
                  <span className="text-[#FFF6E5]/75">Real Players</span>
                  <span className="font-extrabold text-[#3DFFAE]">
                    {community?.summary.total_players ?? 0}
                  </span>
                </div>
                <div className="flex justify-between px-2 py-1 rounded bg-[#1A1814]">
                  <span className="text-[#FFF6E5]/75">Verified Real Runs</span>
                  <span className="font-extrabold text-[#FF73E6]">
                    {community?.summary.total_runs ?? 0}
                  </span>
                </div>
              </div>
            )}
          </div>

          <button
            onClick={() => onNavigate('/profile')}
            className="w-full py-2.5 rounded-xl bg-[#FFF6E5] hover:bg-[#D9FF00] text-[#0E0D0B] border-2 border-[#0E0D0B] shadow-[3px_3px_0px_#0E0D0B] font-mono-tabular text-xs font-extrabold uppercase cursor-pointer transition"
          >
            View Full Stats &amp; Radar →
          </button>
        </div>
      </section>

      {/* Non-intrusive Policy-Safe Ad Slot right below Hero (Zero active-game interference) */}
      <AdSlot placement="home" config={publicConfig} onNavigate={onNavigate} />

      {/* Searchable, Filterable 3-Column Game Grid */}
      <section className="space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#D9FF00] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tests: reaction, aim, chimp, typing, memory..."
              aria-label="Search cognitive benchmarks"
              className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-[#171512] border-2 border-[#FFF6E5]/25 focus:border-[#D9FF00] text-base sm:text-xs font-mono-tabular text-[#FFF6E5] placeholder:text-[#FFF6E5]/45 focus:outline-none transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#FFF6E5]/60 hover:text-[#D9FF00] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['all', `All Tests (${games.length})`],
                ['cognitive', `Human Benchmark (${cognitive.length})`],
                ['perceptual', `Perceptual Lab (${perceptual.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`px-3.5 py-2 rounded-xl font-mono-tabular text-xs font-extrabold border-2 transition cursor-pointer ${
                  tab === id
                    ? 'bg-[#D9FF00] text-[#0E0D0B] border-[#0E0D0B] shadow-[3px_3px_0px_#FF73E6]'
                    : 'bg-[#171512] text-[#FFF6E5] border-[#FFF6E5]/25 hover:border-[#FFF6E5]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Cognitive Pillar Quick Chips */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPillarFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-mono-tabular text-[11px] font-bold border transition cursor-pointer ${
                pillarFilter === 'all'
                  ? 'bg-[#FFF6E5] text-[#0E0D0B] border-[#0E0D0B]'
                  : 'bg-[#171512] text-[#FFF6E5]/70 border-[#FFF6E5]/15 hover:border-[#FFF6E5]/40'
              }`}
            >
              All Pillars
            </button>
            {(['reflex', 'memory', 'precision', 'perception', 'flow'] as const).map((p) => {
              const st = PILLAR_STYLES[p];
              const active = pillarFilter === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPillarFilter(active ? 'all' : p)}
                  className={`px-2.5 py-1 rounded-lg font-mono-tabular text-[11px] font-extrabold border transition cursor-pointer ${
                    active ? `${st.color} shadow-[2px_2px_0px_#FFF6E5]` : 'bg-[#171512] text-[#FFF6E5]/70 border-[#FFF6E5]/15 hover:border-[#FFF6E5]/40'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>

          <span className="font-mono-tabular text-[11px] text-[#FFF6E5]/55">
            Showing {shown.length} of {games.length} · Focus Mode
          </span>
        </div>

        {shown.length === 0 ? (
          <div className="arena-stage rounded-3xl p-8 text-center space-y-3">
            <div className="font-display font-extrabold text-lg text-[#FFF6E5]">
              No benchmark matched &ldquo;{searchQuery}&rdquo;
            </div>
            <p className="text-xs text-[#FFF6E5]/65">
              Try searching &ldquo;reaction&rdquo;, &ldquo;aim&rdquo;, &ldquo;typing&rdquo;, &ldquo;memory&rdquo;, or reset filters.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setTab('all');
                setPillarFilter('all');
              }}
              className="px-4 py-2 btn-primary text-xs cursor-pointer"
            >
              Show All {games.length} Benchmarks
            </button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {shown.map((game) => {
            const meta = DISCIPLINE_META[game.id];
            return (
              <button
                key={game.id}
                onClick={() => onNavigate(`/play/${game.slug}`)}
                style={{ boxShadow: `5px 5px 0px ${meta.bgHex}` }}
                className="group rounded-3xl p-5 text-left border-[2.5px] border-[#0E0D0B] bg-[#FFF6E5] text-[#0E0D0B] hover:-translate-y-1 transition-all duration-150 flex flex-col justify-between gap-4 min-h-[196px] cursor-pointer"
              >
                <div className="flex items-start justify-between gap-3">
                  <div
                    style={{ backgroundColor: meta.bgHex }}
                    className="w-14 h-14 rounded-2xl border-2 border-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B] flex items-center justify-center group-hover:scale-105 transition-transform shrink-0"
                  >
                    <CardArtwork id={game.id} inkText={meta.inkText} />
                  </div>

                  <span className="px-2.5 py-1 rounded-lg border-2 border-[#0E0D0B] bg-[#F3E9D2] text-[#0E0D0B] text-[10px] font-mono-tabular font-extrabold uppercase tracking-wider">
                    {meta.codename}
                  </span>
                </div>

                <div className="space-y-1">
                  <h3 className="font-display font-extrabold text-xl tracking-tight text-[#0E0D0B]">
                    {meta.plainTitle}
                  </h3>
                  <p className="text-xs font-medium text-[#0E0D0B]/70 leading-relaxed line-clamp-2">
                    {meta.howToPlay}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t-2 border-[#0E0D0B]/10 font-mono-tabular text-[11px] font-bold">
                  {game.personal_best ? (
                    <span className="text-[#2E5BFF] font-extrabold">
                      Best: {formatRawMetric(game.personal_best.best_raw_value, game.unit)} ·{' '}
                      {game.personal_best.run_count} runs
                    </span>
                  ) : game.global_runs > 0 ? (
                    <span className="text-[#0E0D0B]/60">
                      {game.global_runs} real {game.global_runs === 1 ? 'run' : 'runs'}
                    </span>
                  ) : (
                    <span className="text-[#0E0D0B]/55">
                      No runs yet · be first
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1 font-extrabold text-[#0E0D0B] group-hover:translate-x-1 transition-transform">
                    Play <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
          </div>
        )}
      </section>

      {/* Interactive Community Poll & Age Bracket Data Pool */}
      <CommunityPulseSection
        community={community}
        user={user}
        onCommunityUpdated={onCommunityUpdated}
        onNavigate={onNavigate}
        onOpenAuth={onOpenAuth}
      />

      {/* Searchable Reference & FAQ Guide for Cognitive Benchmarks */}
      <section className="rounded-3xl border-2 border-[#FFF6E5]/15 bg-[#15130F] p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-extrabold text-lg sm:text-xl text-[#FFF6E5]">
              About Human Benchmark v2 &amp; Cognitive Norms
            </h2>
            <p className="text-xs text-[#FFF6E5]/65 mt-0.5">
              Science-backed reaction time, working memory, typing speed, and perceptual precision benchmarks.
            </p>
          </div>
          <a
            href="/sitemap.xml"
            className="text-[11px] font-mono-tabular font-bold text-[#3DFFAE] hover:underline"
          >
            Indexed Sitemap →
          </a>
        </div>

        <div className="grid md:grid-cols-2 gap-4 text-xs leading-relaxed">
          <div className="rounded-2xl bg-[#0E0D0B] border border-[#FFF6E5]/12 p-4 space-y-1.5">
            <h3 className="font-display font-extrabold text-sm text-[#D9FF00]">
              What is a good human reaction time score?
            </h3>
            <p className="text-[#FFF6E5]/75">
              Most adults average <strong>240–270 ms</strong> on visual reaction tests. Sub-<strong>200 ms</strong> ranks near the top tier for FPS gamers and sprinters, while audio cues typically fire 20–40 ms faster than visual flashes.
            </p>
          </div>
          <div className="rounded-2xl bg-[#0E0D0B] border border-[#FFF6E5]/12 p-4 space-y-1.5">
            <h3 className="font-display font-extrabold text-sm text-[#3DFFAE]">
              How do Chimp Test &amp; Working Memory work?
            </h3>
            <p className="text-[#FFF6E5]/75">
              Adult short-term span averages around 7 digits (Number Memory) and 8–9 items on masked Chimp grids. Practiced players reach 11+ items using rapid spatial chunking.
            </p>
          </div>
          <div className="rounded-2xl bg-[#0E0D0B] border border-[#FFF6E5]/12 p-4 space-y-1.5">
            <h3 className="font-display font-extrabold text-sm text-[#FF73E6]">
              How is the 0–1000 Neuro-Index calculated?
            </h3>
            <p className="text-[#FFF6E5]/75">
              Every test maps raw performance onto a calibrated 0–100 curve across five pillars (<strong>Reflex, Memory, Precision, Perception, Flow</strong>) and combines them with breadth across all 14 benchmarks.
            </p>
          </div>
          <div className="rounded-2xl bg-[#0E0D0B] border border-[#FFF6E5]/12 p-4 space-y-1.5">
            <h3 className="font-display font-extrabold text-sm text-[#00D4FF]">
              Why compare across age brackets (&lt;18 to 45+)?
            </h3>
            <p className="text-[#FFF6E5]/75">
              Simple motor latency shifts gently with age while vocabulary recognition and perceptual estimation stay sharp well into adulthood. Tag your age or Gmail account to track your peer cohort live.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
