import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Database,
  Eye,
  Gamepad2,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { BellCurveChart } from '../components/BellCurveChart';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { ParticipantChart } from '../components/ParticipantChart';
import { DISCIPLINE_META } from '../games/registry';
import { fetchAdminOverview, fetchDistribution, purgeDemoPlayers } from '../lib/api';
import { formatRawMetric } from '../lib/scoring';
import type {
  AdminOverview,
  GameCatalogItem,
  GameId,
  GameTelemetryResponse,
  PublicAdConfig,
  UserRecord,
} from '../types/api';

const ADMIN_SESSION_KEY = 'hb2_admin_token';

interface AdminPageProps {
  games: GameCatalogItem[];
  user: UserRecord | null;
  publicConfig: PublicAdConfig | null;
  onGoogleAuthenticated: (user: UserRecord) => void;
}

function formatRelative(tsMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function formatUptime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ${sec % 60}s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h}h ${m}m`;
}

export function AdminPage({ games, user, publicConfig, onGoogleAuthenticated }: AdminPageProps) {
  const [token, setToken] = useState<string>(() => {
    try {
      return sessionStorage.getItem(ADMIN_SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [tokenInput, setTokenInput] = useState('');
  const [showTokenFallback, setShowTokenFallback] = useState(false);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [purging, setPurging] = useState(false);
  const [purgeMsg, setPurgeMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [showDemo, setShowDemo] = useState(false);
  const [playerQuery, setPlayerQuery] = useState('');
  const [activityFilter, setActivityFilter] = useState<'all' | 'visit' | 'run' | 'daily' | 'poll'>('all');
  const [selectedGameId, setSelectedGameId] = useState<GameId | ''>('');
  const [gameTelemetry, setGameTelemetry] = useState<GameTelemetryResponse | null>(null);
  const [gameTelemetryLoading, setGameTelemetryLoading] = useState(false);
  const [gameTelemetryError, setGameTelemetryError] = useState<string | null>(null);

  const loadOverview = useCallback(async (tok?: string, silentOnAuthMiss = false) => {
    setLoading(true);
    if (!silentOnAuthMiss) setError(null);
    try {
      const overview = await fetchAdminOverview(tok);
      setData(overview);
      setError(null);
      if (tok) {
        try {
          sessionStorage.setItem(ADMIN_SESSION_KEY, tok);
        } catch {
          // ignore storage failure
        }
      }
    } catch (err) {
      const e = err as Error & { status?: number };
      if (!silentOnAuthMiss) {
        setError(e.message || 'Unable to unlock admin console');
      } else if (e.status === 403 && user?.has_google) {
        setError(e.message);
      }
      if (e.status === 401 || e.status === 403) {
        setData(null);
        if (tok) {
          setToken('');
          try {
            sessionStorage.removeItem(ADMIN_SESSION_KEY);
          } catch {
            // ignore
          }
        }
      }
    } finally {
      setLoading(false);
    }
  }, [user?.has_google]);

  // Auto-unlock when already signed in with authorized Google account or stored token
  useEffect(() => {
    if (token) {
      void loadOverview(token, false);
    } else if (user?.has_google) {
      void loadOverview(undefined, true);
    }
  }, [token, user?.id, user?.has_google, loadOverview]);

  useEffect(() => {
    if (!autoRefresh || !data) return;
    const timer = window.setInterval(() => {
      void loadOverview(token || undefined, true);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [token, autoRefresh, data, loadOverview]);

  const handleUnlock = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = tokenInput.trim();
    if (!cleaned) return;
    setToken(cleaned);
    setTokenInput('');
  };

  const handleLock = () => {
    setToken('');
    setData(null);
    setError(null);
    try {
      sessionStorage.removeItem(ADMIN_SESSION_KEY);
    } catch {
      // ignore
    }
  };

  // Default to the most-played real game once overview loads
  useEffect(() => {
    if (!data || selectedGameId) return;
    const sorted = [...data.game_stats].sort((a, b) => b.real_runs - a.real_runs);
    const firstId = (sorted[0]?.game_id || games[0]?.id || 'reaction_time') as GameId;
    setSelectedGameId(firstId);
  }, [data, games, selectedGameId]);

  // Load real per-game distribution, player chart & age stats whenever selection or overview refreshes
  useEffect(() => {
    if (!data || !selectedGameId) return;
    let cancelled = false;
    setGameTelemetryLoading(true);
    setGameTelemetryError(null);
    void fetchDistribution(selectedGameId)
      .then((res) => {
        if (!cancelled) setGameTelemetry(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setGameTelemetry(null);
          setGameTelemetryError(err instanceof Error ? err.message : 'Failed loading game graph');
        }
      })
      .finally(() => {
        if (!cancelled) setGameTelemetryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [data?.generated_at_ms, selectedGameId]);

  const activeGame = useMemo(
    () => games.find((g) => g.id === selectedGameId),
    [games, selectedGameId]
  );

  const maxAgeRuns = useMemo(() => {
    if (!gameTelemetry || gameTelemetry.age_stats.length === 0) return 1;
    return Math.max(1, ...gameTelemetry.age_stats.map((a) => a.runs));
  }, [gameTelemetry]);

  const handlePurgeDemo = async () => {
    if (!data || data.summary.demo_players_in_db === 0) return;
    const ok = window.confirm(
      `Permanently delete ${data.summary.demo_players_in_db} seeded demo accounts and their runs from SQLite and Turso? Real players will not be touched.`
    );
    if (!ok) return;
    setPurging(true);
    setPurgeMsg(null);
    try {
      const res = await purgeDemoPlayers(token || undefined);
      setPurgeMsg(`Removed ${res.purged_players} demo accounts.`);
      await loadOverview(token || undefined, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed removing demo accounts');
    } finally {
      setPurging(false);
    }
  };

  const filteredPlayers = useMemo(() => {
    if (!data) return [];
    const q = playerQuery.trim().toLowerCase();
    return data.players.filter((p) => {
      if (!showDemo && p.is_demo) return false;
      if (!q) return true;
      const hay = `${p.display_name} ${p.username || ''} ${p.email || ''} ${p.account_type} ${p.bracket}`.toLowerCase();
      return hay.includes(q);
    });
  }, [data, showDemo, playerQuery]);

  const filteredActivity = useMemo(() => {
    if (!data) return [];
    return data.recent_activity.filter((item) =>
      activityFilter === 'all' ? true : item.kind === activityFilter
    );
  }, [data, activityFilter]);

  const dailyMax = useMemo(() => {
    if (!data || data.daily_traffic.length === 0) return 1;
    return Math.max(
      1,
      ...data.daily_traffic.map((d) => Math.max(d.page_views, d.real_runs, d.unique_visitors))
    );
  }, [data]);

  const maxGameRuns = useMemo(() => {
    if (!data || data.game_stats.length === 0) return 1;
    return Math.max(1, ...data.game_stats.map((g) => (showDemo ? g.total_runs : g.real_runs)));
  }, [data, showDemo]);

  if (!data) {
    return (
      <div className="max-w-md mx-auto py-12 animate-stage-enter">
        <div className="rounded-3xl border-[3px] border-[#0E0D0B] bg-[#FFF6E5] text-[#0E0D0B] p-6 sm:p-8 shadow-[7px_7px_0px_#D9FF00] space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#0E0D0B] text-[#D9FF00] flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display font-extrabold text-xl text-[#0E0D0B]">
                Admin Telemetry Console
              </h1>
              <p className="text-xs text-[#0E0D0B]/70">
                Sign in with your authorized Google account.
              </p>
            </div>
          </div>

          {publicConfig?.google_client_id ? (
            <div className="space-y-2.5">
              <GoogleSignInButton
                clientId={publicConfig.google_client_id}
                onAuthenticated={(u) => {
                  onGoogleAuthenticated(u);
                  setError(null);
                  void loadOverview(undefined, false);
                }}
                onError={(msg) => setError(msg)}
              />
              {user?.has_google && user.email && (
                <p className="text-[11px] font-mono-tabular text-center text-[#0E0D0B]/65">
                  Currently signed in as <strong>{user.email}</strong>
                </p>
              )}
            </div>
          ) : (
            <p className="text-xs font-mono-tabular text-[#0E0D0B]/70">
              Google Sign-In is not configured on this server; use the fallback token below.
            </p>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[#FF4D2E] border-2 border-[#0E0D0B] text-xs font-bold text-[#FFF6E5]">
              {error}
            </div>
          )}

          <div className="pt-2 border-t border-[#0E0D0B]/15 space-y-3">
            <button
              type="button"
              onClick={() => setShowTokenFallback((v) => !v)}
              className="text-[11px] font-mono-tabular font-bold underline text-[#2E5BFF] cursor-pointer"
            >
              {showTokenFallback ? 'Hide fallback ADMIN_TOKEN' : 'Have an ADMIN_TOKEN? Use token instead'}
            </button>

            {showTokenFallback && (
              <form onSubmit={handleUnlock} className="space-y-2.5">
                <input
                  type="password"
                  required
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste ADMIN_TOKEN"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border-2 border-[#0E0D0B] text-base sm:text-sm font-mono-tabular text-[#0E0D0B] focus:outline-none focus:ring-2 focus:ring-[#2E5BFF]"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 btn-primary text-xs cursor-pointer disabled:opacity-50"
                >
                  {loading ? 'Verifying...' : 'Unlock with Token →'}
                </button>
              </form>
            )}
          </div>

          <p className="text-[11px] font-mono-tabular text-[#0E0D0B]/60 leading-relaxed">
            Access is verified server-side against Google&apos;s signed ID token. Not indexed by search engines.
          </p>
        </div>
      </div>
    );
  }

  const { summary } = data;

  return (
    <div className="space-y-6 animate-stage-enter">
      {/* Header */}
      <div className="rounded-3xl p-5 bg-[#FFF6E5] text-[#0E0D0B] border-[2.5px] border-[#0E0D0B] shadow-[6px_6px_0px_#D9FF00] flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#0E0D0B] text-[#D9FF00] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display font-extrabold text-xl text-[#0E0D0B]">
              Admin Telemetry Console
            </h1>
            <p className="text-xs font-mono-tabular text-[#0E0D0B]/70 mt-0.5">
              {user?.email ? `${user.email} · ` : ''}Updated {formatRelative(data.generated_at_ms)} · Uptime{' '}
              {formatUptime(summary.uptime_sec)} ·{' '}
              <span className="font-extrabold text-[#2E5BFF]">{summary.active_ws} live WS</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-3 py-2 rounded-xl border-2 border-[#0E0D0B] font-mono-tabular text-[11px] font-extrabold cursor-pointer transition ${
              autoRefresh ? 'bg-[#3DFFAE] text-[#0E0D0B]' : 'bg-white text-[#0E0D0B]/70'
            }`}
          >
            AUTO 15s: {autoRefresh ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => void loadOverview(token || undefined, false)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-[#D9FF00] border-2 border-[#0E0D0B] font-mono-tabular text-[11px] font-extrabold text-[#0E0D0B] cursor-pointer transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> REFRESH
          </button>
          {token && (
            <button
              type="button"
              onClick={handleLock}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0E0D0B] text-[#FFF6E5] hover:bg-[#FF4D2E] border-2 border-[#0E0D0B] font-mono-tabular text-[11px] font-extrabold cursor-pointer transition"
            >
              <LogOut className="w-3.5 h-3.5" /> LOCK
            </button>
          )}
        </div>
      </div>

      {/* Legacy Demo Cleanup Banner */}
      {summary.demo_players_in_db > 0 && (
        <div className="rounded-2xl border-2 border-[#FF73E6] bg-[#FF73E6]/15 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs font-mono-tabular text-[#FFF6E5]">
          <div>
            <strong>{summary.demo_players_in_db} old seeded demo accounts</strong> are hidden from all public leaderboards &amp; stats, and still exist in your database.
          </div>
          <button
            type="button"
            disabled={purging}
            onClick={() => void handlePurgeDemo()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FF4D2E] hover:bg-[#FF4D2E]/85 text-[#FFF6E5] border-2 border-[#0E0D0B] font-extrabold cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {purging ? 'Removing...' : `Delete ${summary.demo_players_in_db} Demo Accounts`}
          </button>
        </div>
      )}

      {purgeMsg && (
        <div className="rounded-2xl border-2 border-[#3DFFAE] bg-[#3DFFAE]/15 px-4 py-2.5 text-xs font-mono-tabular font-bold text-[#3DFFAE]">
          {purgeMsg}
        </div>
      )}

      {/* Ephemeral DB Notice */}
      {!summary.turso_enabled && (
        <div className="rounded-2xl border-2 border-[#FF4D2E] bg-[#FF4D2E]/15 px-4 py-3 flex items-start gap-2.5 text-xs font-mono-tabular text-[#FFF6E5]">
          <AlertTriangle className="w-4 h-4 text-[#FF4D2E] shrink-0 mt-0.5" />
          <div>
            <strong>Storage mode: {summary.storage_mode} (ephemeral).</strong> Configure{' '}
            <code className="text-[#D9FF00]">TURSO_DATABASE_URL</code> and{' '}
            <code className="text-[#D9FF00]">TURSO_AUTH_TOKEN</code> in Render so visitor counts, players, and scores survive restarts/redeploys.
          </div>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border-2 border-[#FFF6E5]/15 bg-[#181612] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase text-[#FFF6E5]/60">
            <Eye className="w-3.5 h-3.5 text-[#D9FF00]" /> Unique Visitors
          </div>
          <div className="font-mono-tabular font-extrabold text-3xl text-[#D9FF00]">
            {summary.unique_visitors}
          </div>
          <div className="text-[11px] font-mono-tabular text-[#3DFFAE]">
            {summary.unique_visitors_24h} in last 24h
          </div>
        </div>

        <div className="rounded-2xl border-2 border-[#FFF6E5]/15 bg-[#181612] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase text-[#FFF6E5]/60">
            <Activity className="w-3.5 h-3.5 text-[#3DFFAE]" /> Page Views
          </div>
          <div className="font-mono-tabular font-extrabold text-3xl text-[#3DFFAE]">
            {summary.total_page_views}
          </div>
          <div className="text-[11px] font-mono-tabular text-[#FFF6E5]/65">
            {summary.page_views_24h} last 24h · {summary.bot_page_views} bot
          </div>
        </div>

        <div className="rounded-2xl border-2 border-[#FFF6E5]/15 bg-[#181612] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase text-[#FFF6E5]/60">
            <Users className="w-3.5 h-3.5 text-[#FF73E6]" /> Real Players
          </div>
          <div className="font-mono-tabular font-extrabold text-3xl text-[#FF73E6]">
            {summary.real_players}
          </div>
          <div className="text-[11px] font-mono-tabular text-[#FFF6E5]/65">
            {summary.real_named_players} named · {summary.real_registered_players} accts
          </div>
        </div>

        <div className="rounded-2xl border-2 border-[#FFF6E5]/15 bg-[#181612] p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular uppercase text-[#FFF6E5]/60">
            <Gamepad2 className="w-3.5 h-3.5 text-[#00D4FF]" /> Real Game Runs
          </div>
          <div className="font-mono-tabular font-extrabold text-3xl text-[#00D4FF]">
            {summary.real_runs}
          </div>
          <div className="text-[11px] font-mono-tabular text-[#FFF6E5]/65">
            {summary.real_daily_entries} real dailies · {summary.storage_mode}
          </div>
        </div>
      </div>

      {/* 14-Day Traffic & Runs Chart */}
      <section className="rounded-3xl border-[2.5px] border-[#0E0D0B] bg-[#181612] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-extrabold text-lg text-[#FFF6E5]">
              14-Day Traffic &amp; Real Runs (UTC)
            </h2>
            <p className="text-[11px] font-mono-tabular text-[#FFF6E5]/60">
              Page views (lime), unique visitors (mint), real game runs (pink).
            </p>
          </div>
          <div className="flex items-center gap-3 text-[10px] font-mono-tabular">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#D9FF00]" />Views</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#3DFFAE]" />Visitors</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-[#FF73E6]" />Real Runs</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div
            className="min-w-[560px] grid gap-1.5 items-end h-40 pt-4"
            style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}
          >
            {data.daily_traffic.map((d) => {
              const vH = d.page_views > 0 ? Math.max(6, (d.page_views / dailyMax) * 100) : 0;
              const uH = d.unique_visitors > 0 ? Math.max(6, (d.unique_visitors / dailyMax) * 100) : 0;
              const rH = d.real_runs > 0 ? Math.max(6, (d.real_runs / dailyMax) * 100) : 0;
              return (
                <div
                  key={d.day}
                  className="flex flex-col items-center gap-1.5 h-full justify-end"
                  title={`${d.day}: ${d.page_views} views, ${d.unique_visitors} unique, ${d.real_runs} real runs, ${d.new_players} new players`}
                >
                  <div className="flex items-end gap-0.5 h-28 w-full justify-center">
                    <div className="w-2 rounded-t-sm bg-[#D9FF00]" style={{ height: `${vH}%` }} />
                    <div className="w-2 rounded-t-sm bg-[#3DFFAE]" style={{ height: `${uH}%` }} />
                    <div className="w-2 rounded-t-sm bg-[#FF73E6]" style={{ height: `${rH}%` }} />
                  </div>
                  <span className="text-[9px] font-mono-tabular text-[#FFF6E5]/55">
                    {d.day.slice(5)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Per-Game Graphs Explorer */}
      <section
        id="admin-game-graphs"
        className="rounded-3xl border-[2.5px] border-[#0E0D0B] bg-[#181612] p-5 sm:p-6 shadow-[6px_6px_0px_#00D4FF] space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#00D4FF] border-2 border-[#0E0D0B] flex items-center justify-center text-[#0E0D0B] shrink-0">
              <BarChart3 className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div>
              <h2 className="font-display font-extrabold text-lg text-[#FFF6E5] leading-tight">
                Game Graphs
              </h2>
              <p className="text-[11px] font-mono-tabular text-[#FFF6E5]/60">
                Real-player distribution, rankings &amp; age brackets for any game.
              </p>
            </div>
          </div>

          <select
            aria-label="Select game to inspect graphs"
            value={selectedGameId}
            onChange={(e) => setSelectedGameId(e.target.value as GameId)}
            className="px-3 py-2 rounded-xl bg-[#0E0D0B] border-2 border-[#FFF6E5]/20 text-xs font-mono-tabular font-bold text-[#FFF6E5] focus:outline-none focus:border-[#00D4FF] cursor-pointer"
          >
            {data.game_stats.map((g) => (
              <option key={g.game_id} value={g.game_id}>
                {g.game_name} ({g.real_runs} real runs)
              </option>
            ))}
          </select>
        </div>

        {/* Quick-pick pills for all games */}
        <div className="flex flex-wrap gap-1.5">
          {data.game_stats.map((g) => {
            const active = selectedGameId === g.game_id;
            const meta = DISCIPLINE_META[g.game_id as GameId];
            return (
              <button
                key={g.game_id}
                type="button"
                onClick={() => setSelectedGameId(g.game_id as GameId)}
                className={`px-2.5 py-1.5 rounded-xl border font-mono-tabular text-[11px] font-extrabold cursor-pointer transition inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#D9FF00] text-[#0E0D0B] border-[#0E0D0B] shadow-[2px_2px_0px_#0E0D0B]'
                    : 'bg-[#0E0D0B] text-[#FFF6E5]/75 border-[#FFF6E5]/15 hover:border-[#00D4FF] hover:text-[#FFF6E5]'
                }`}
              >
                <span>{meta?.plainTitle ?? g.game_name}</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[9px] ${
                    active ? 'bg-[#0E0D0B] text-[#D9FF00]' : 'bg-[#FFF6E5]/10 text-[#00D4FF]'
                  }`}
                >
                  {g.real_runs}
                </span>
              </button>
            );
          })}
        </div>

        {gameTelemetryError && (
          <div className="px-3.5 py-2.5 rounded-xl bg-[#FF4D2E]/20 border border-[#FF4D2E] text-xs font-mono-tabular text-[#FFF6E5]">
            {gameTelemetryError}
          </div>
        )}

        {gameTelemetryLoading && !gameTelemetry ? (
          <div className="py-10 text-center text-xs font-mono-tabular text-[#00D4FF]">
            Loading game graphs...
          </div>
        ) : gameTelemetry ? (
          <div className="space-y-5">
            {/* Per-game summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono-tabular">
              <div className="rounded-2xl bg-[#0E0D0B] border border-[#FFF6E5]/10 p-3">
                <div className="text-[10px] uppercase text-[#FFF6E5]/55">Real Runs</div>
                <div className="text-xl font-extrabold text-[#00D4FF]">{gameTelemetry.real_runs}</div>
              </div>
              <div className="rounded-2xl bg-[#0E0D0B] border border-[#FFF6E5]/10 p-3">
                <div className="text-[10px] uppercase text-[#FFF6E5]/55">Unique Players</div>
                <div className="text-xl font-extrabold text-[#FF73E6]">{gameTelemetry.unique_players}</div>
              </div>
              <div className="rounded-2xl bg-[#0E0D0B] border border-[#FFF6E5]/10 p-3">
                <div className="text-[10px] uppercase text-[#FFF6E5]/55">Real Mean</div>
                <div className="text-xl font-extrabold text-[#D9FF00]">
                  {gameTelemetry.real_runs > 0
                    ? formatRawMetric(gameTelemetry.mean, gameTelemetry.unit)
                    : '—'}
                </div>
              </div>
              <div className="rounded-2xl bg-[#0E0D0B] border border-[#FFF6E5]/10 p-3">
                <div className="text-[10px] uppercase text-[#FFF6E5]/55">Real Median</div>
                <div className="text-xl font-extrabold text-[#3DFFAE]">
                  {gameTelemetry.real_runs > 0
                    ? formatRawMetric(gameTelemetry.median, gameTelemetry.unit)
                    : '—'}
                </div>
              </div>
            </div>

            {/* Real Player Beeswarm / Distribution Curve */}
            <div className="rounded-2xl bg-[#0E0D0B] border border-[#FFF6E5]/10 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display font-extrabold text-sm text-[#FFF6E5]">
                  {activeGame ? DISCIPLINE_META[activeGame.id]?.plainTitle ?? activeGame.name : selectedGameId} — Score Distribution
                </h3>
                <span className="text-[10px] font-mono-tabular text-[#FFF6E5]/55">
                  {gameTelemetry.real_runs >= 15
                    ? 'Density curve + player dots'
                    : `${gameTelemetry.real_runs}/15 real runs before density curve overlay`}
                </span>
              </div>
              <BellCurveChart
                distribution={gameTelemetry}
                players={gameTelemetry.players}
                accentColor={activeGame ? DISCIPLINE_META[activeGame.id]?.accentHex === '#0E0D0B' ? '#D9FF00' : DISCIPLINE_META[activeGame.id]?.accentHex : '#D9FF00'}
              />
            </div>

            {/* Player Rankings Bar Chart */}
            {gameTelemetry.players.length > 0 && (
              <ParticipantChart
                rows={gameTelemetry.players}
                selectedGame={selectedGameId}
                activeGame={activeGame}
              />
            )}

            {/* Age Bracket Breakdown */}
            {gameTelemetry.age_stats.length > 0 && (
              <div className="rounded-2xl bg-[#0E0D0B] border border-[#FFF6E5]/10 p-4 space-y-3">
                <h3 className="font-display font-extrabold text-sm text-[#FFF6E5]">
                  Age Bracket Breakdown
                </h3>
                <div className="space-y-2 font-mono-tabular text-xs">
                  {gameTelemetry.age_stats.map((a) => {
                    const pct = Math.max(6, (a.runs / maxAgeRuns) * 100);
                    return (
                      <div key={a.bracket} className="grid grid-cols-12 items-center gap-2">
                        <span className="col-span-2 text-[#FFF6E5]/80 font-bold">{a.bracket}</span>
                        <div className="col-span-6 h-5 rounded-lg bg-[#181612] border border-[#FFF6E5]/10 overflow-hidden p-0.5">
                          <div
                            className="h-full rounded-md bg-[#FF73E6]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="col-span-4 text-right text-[11px] text-[#FFF6E5]/80 whitespace-nowrap">
                          {formatRawMetric(a.avg_raw_value, gameTelemetry.unit)}{' '}
                          <span className="text-[#FFF6E5]/45">({a.runs}r)</span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </section>

      {/* Top Pages, Referrers & Games */}
      <div className="grid lg:grid-cols-3 gap-5">
        <div className="rounded-3xl border-2 border-[#FFF6E5]/15 bg-[#181612] p-5 space-y-3">
          <h3 className="font-display font-extrabold text-base text-[#FFF6E5]">Top Pages</h3>
          {data.top_paths.length === 0 ? (
            <p className="text-xs font-mono-tabular text-[#FFF6E5]/50">No visits logged yet.</p>
          ) : (
            <div className="space-y-2 text-xs font-mono-tabular">
              {data.top_paths.map((p) => (
                <div key={p.path} className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#0E0D0B]">
                  <span className="truncate text-[#FFF6E5]">{p.path}</span>
                  <span className="shrink-0 text-[#D9FF00] font-bold">
                    {p.views} <span className="text-[#FFF6E5]/45">({p.unique_visitors}u)</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-3xl border-2 border-[#FFF6E5]/15 bg-[#181612] p-5 space-y-3">
          <h3 className="font-display font-extrabold text-base text-[#FFF6E5]">Traffic Sources</h3>
          {data.top_referrers.length === 0 ? (
            <p className="text-xs font-mono-tabular text-[#FFF6E5]/50">No referrers logged yet.</p>
          ) : (
            <div className="space-y-2 text-xs font-mono-tabular">
              {data.top_referrers.map((r) => (
                <div key={r.referrer} className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#0E0D0B]">
                  <span className="truncate text-[#FFF6E5]" title={r.referrer}>{r.referrer}</span>
                  <span className="shrink-0 text-[#3DFFAE] font-bold">{r.views}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-3xl border-2 border-[#FFF6E5]/15 bg-[#181612] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display font-extrabold text-base text-[#FFF6E5]">Game Popularity</h3>
            <span className="text-[10px] font-mono-tabular text-[#FFF6E5]/55">
              {showDemo ? 'Total' : 'Real'} runs
            </span>
          </div>
          <div className="space-y-2 text-[11px] font-mono-tabular max-h-64 overflow-y-auto pr-1">
            {data.game_stats.map((g) => {
              const count = showDemo ? g.total_runs : g.real_runs;
              const pct = count > 0 ? Math.max(5, (count / maxGameRuns) * 100) : 0;
              const isSelected = selectedGameId === g.game_id;
              return (
                <button
                  key={g.game_id}
                  type="button"
                  onClick={() => {
                    setSelectedGameId(g.game_id as GameId);
                    document.getElementById('admin-game-graphs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                  className={`w-full text-left space-y-1 p-1.5 -mx-1.5 rounded-lg transition cursor-pointer ${
                    isSelected ? 'bg-[#00D4FF]/15 ring-1 ring-[#00D4FF]/50' : 'hover:bg-[#FFF6E5]/[0.04]'
                  }`}
                >
                  <div className="flex justify-between gap-2">
                    <span className="truncate text-[#FFF6E5]/90">{g.game_name}</span>
                    <span className="text-[#00D4FF] font-bold shrink-0">{count}</span>
                  </div>
                  <div className="h-2 rounded bg-[#0E0D0B] overflow-hidden">
                    <div className="h-full bg-[#00D4FF] rounded" style={{ width: `${pct}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Players Table */}
      <section className="rounded-3xl border-2 border-[#FFF6E5]/15 bg-[#181612] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-[#D9FF00]" />
            <h2 className="font-display font-extrabold text-lg text-[#FFF6E5]">
              Players ({filteredPlayers.length})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#FFF6E5]/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={playerQuery}
                onChange={(e) => setPlayerQuery(e.target.value)}
                placeholder="Search name, email, handle..."
                className="pl-8 pr-3 py-1.5 rounded-xl bg-[#0E0D0B] border border-[#FFF6E5]/20 text-xs font-mono-tabular text-[#FFF6E5] focus:outline-none focus:border-[#D9FF00]"
              />
            </div>

            {summary.demo_players_in_db > 0 && (
              <button
                type="button"
                onClick={() => setShowDemo((v) => !v)}
                className={`px-3 py-1.5 rounded-xl border font-mono-tabular text-[11px] font-extrabold cursor-pointer transition ${
                  showDemo
                    ? 'bg-[#FF73E6] text-[#0E0D0B] border-[#0E0D0B]'
                    : 'bg-[#0E0D0B] text-[#FFF6E5]/80 border-[#FFF6E5]/20 hover:border-[#D9FF00]'
                }`}
              >
                {showDemo ? 'Showing Demo + Real' : `Real Only (Hide ${summary.demo_players_in_db} Demo)`}
              </button>
            )}
          </div>
        </div>

        {filteredPlayers.length === 0 ? (
          <div className="py-8 text-center text-xs font-mono-tabular text-[#FFF6E5]/55">
            No players match this filter yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs font-mono-tabular">
              <thead>
                <tr className="text-left uppercase tracking-wider text-[#FFF6E5]/55 border-b border-[#FFF6E5]/15">
                  <th className="pb-2.5 pr-3">Player</th>
                  <th className="pb-2.5 pr-3">Type</th>
                  <th className="pb-2.5 pr-3 hidden md:table-cell">Email</th>
                  <th className="pb-2.5 pr-3">Age</th>
                  <th className="pb-2.5 pr-3 text-right">Runs</th>
                  <th className="pb-2.5 pr-3 text-right">Daily</th>
                  <th className="pb-2.5 pr-3 text-right">Index</th>
                  <th className="pb-2.5 text-right">Last Seen</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#FFF6E5]/10">
                {filteredPlayers.map((p) => (
                  <tr key={p.id} className="hover:bg-[#FFF6E5]/[0.03]">
                    <td className="py-2.5 pr-3 text-[#FFF6E5] font-semibold">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: `hsl(${p.avatar_hue}, 82%, 62%)` }}
                        />
                        <span>{p.display_name}</span>
                        {p.username && <span className="text-[#FFF6E5]/45">@{p.username}</span>}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                          p.is_demo
                            ? 'bg-[#FFF6E5]/10 text-[#FFF6E5]/55'
                            : p.account_type === 'google' || p.account_type === 'registered'
                            ? 'bg-[#3DFFAE]/20 text-[#3DFFAE]'
                            : p.account_type === 'named'
                            ? 'bg-[#D9FF00]/20 text-[#D9FF00]'
                            : 'bg-[#2E5BFF]/25 text-[#FFF6E5]/80'
                        }`}
                      >
                        {p.account_type}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 hidden md:table-cell text-[#FFF6E5]/65">
                      {p.email || '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-[#FFF6E5]/70">
                      {p.age ? `${p.age}y` : '—'}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-bold text-[#00D4FF]">{p.runs}</td>
                    <td className="py-2.5 pr-3 text-right text-[#FFF6E5]/75">{p.daily_entries}</td>
                    <td className="py-2.5 pr-3 text-right font-extrabold text-[#D9FF00]">{p.neuro_index}</td>
                    <td className="py-2.5 text-right text-[#FFF6E5]/55 whitespace-nowrap">
                      {formatRelative(p.last_seen_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Unified Live Activity Timeline */}
      <section className="rounded-3xl border-2 border-[#FFF6E5]/15 bg-[#181612] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display font-extrabold text-lg text-[#FFF6E5]">
            Recent Activity ({filteredActivity.length})
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'visit', 'run', 'daily', 'poll'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setActivityFilter(k)}
                className={`px-2.5 py-1 rounded-lg font-mono-tabular text-[11px] font-extrabold uppercase cursor-pointer transition ${
                  activityFilter === k
                    ? 'bg-[#D9FF00] text-[#0E0D0B]'
                    : 'bg-[#0E0D0B] text-[#FFF6E5]/65 hover:text-white'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5 max-h-96 overflow-y-auto pr-1 font-mono-tabular text-xs">
          {filteredActivity.length === 0 ? (
            <div className="py-6 text-center text-[#FFF6E5]/50">No events yet.</div>
          ) : (
            filteredActivity.map((item, idx) => (
              <div
                key={`${item.kind}-${item.timestamp_ms}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#0E0D0B] border border-[#FFF6E5]/10"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase shrink-0 ${
                      item.kind === 'visit'
                        ? 'bg-[#D9FF00]/20 text-[#D9FF00]'
                        : item.kind === 'run'
                        ? 'bg-[#3DFFAE]/20 text-[#3DFFAE]'
                        : item.kind === 'daily'
                        ? 'bg-[#FF73E6]/20 text-[#FF73E6]'
                        : 'bg-[#00D4FF]/20 text-[#00D4FF]'
                    }`}
                  >
                    {item.kind}
                  </span>
                  <span className="font-bold text-[#FFF6E5] truncate">{item.actor}</span>
                  <span className="text-[#FFF6E5]/70 truncate">{item.detail}</span>
                </div>
                <div className="flex items-center gap-3 shrink-0 text-[10px]">
                  <span className="text-[#FFF6E5]/45 max-w-[160px] truncate">{item.meta}</span>
                  <span className="text-[#FFF6E5]/55">{formatRelative(item.timestamp_ms)}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
