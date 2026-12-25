import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Volume2, VolumeX } from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { Navbar } from './components/Navbar';
import { SearchModal } from './components/SearchModal';
import { displayTitle } from './games/registry';
import {
  ensureGuestSession,
  fetchCommunity,
  fetchDaily,
  fetchGames,
  fetchProfile,
  fetchPublicConfig,
  quickEnterPlayer,
  recordPageView,
} from './lib/api';
import { soundEngine } from './lib/audio';
import { ageBracket } from './lib/scoring';
import { AdminPage } from './pages/AdminPage';
import { ArchivePage } from './pages/ArchivePage';
import { CombinePage } from './pages/CombinePage';
import { DailyPage } from './pages/DailyPage';
import { GameArenaPage } from './pages/GameArenaPage';
import { HomePage } from './pages/HomePage';
import { LeaderboardPage } from './pages/LeaderboardPage';
import { LegalPage } from './pages/LegalPage';
import { ProfilePage } from './pages/ProfilePage';
import type {
  CommunitySnapshot,
  DailyFetchResponse,
  GameCatalogItem,
  ProfileResponse,
  PublicAdConfig,
  UserRecord,
} from './types/api';

function currentFullLocation(): string {
  return `${window.location.pathname || '/'}${window.location.search || ''}`;
}

export function App() {
  const [locationStr, setLocationStr] = useState<string>(() => currentFullLocation());
  const [user, setUser] = useState<UserRecord | null>(null);
  const [games, setGames] = useState<GameCatalogItem[]>([]);
  const [booting, setBooting] = useState(true);
  const [daily, setDaily] = useState<DailyFetchResponse | null>(null);
  const [profileData, setProfileData] = useState<ProfileResponse | null>(null);
  const [community, setCommunity] = useState<CommunitySnapshot | null>(null);
  const [publicConfig, setPublicConfig] = useState<PublicAdConfig | null>(null);
  const [muted, setMuted] = useState<boolean>(() => soundEngine.isMuted());
  const [authOpen, setAuthOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [authTab, setAuthTab] = useState<'enter' | 'register' | 'login'>('enter');
  const [profileRefreshTick, setProfileRefreshTick] = useState(0);

  const navigate = useCallback((nextPath: string) => {
    if (nextPath !== currentFullLocation()) {
      window.history.pushState({}, '', nextPath);
    }
    setLocationStr(nextPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPop = () => setLocationStr(currentFullLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const loadAppData = useCallback(async () => {
    try {
      const [gList, dResp, comm, pubCfg] = await Promise.all([
        fetchGames(),
        fetchDaily(),
        fetchCommunity().catch(() => null),
        fetchPublicConfig().catch(() => null),
      ]);
      setGames(gList);
      setDaily(dResp);
      if (comm) setCommunity(comm);
      if (pubCfg) setPublicConfig(pubCfg);
    } catch {
      // handled gracefully
    } finally {
      setBooting(false);
    }
    try {
      const prof = await fetchProfile();
      setProfileData(prof);
      setUser(prof.user);
    } catch {
      // guest with no active token yet
    }
  }, []);

  useEffect(() => {
    void ensureGuestSession()
      .then((res) => setUser(res.user))
      .finally(() => void loadAppData());
  }, [loadAppData]);

  // Real-time community feed & stats sync via /ws/pulse
  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/pulse`);
    let debounceTimer: number | null = null;
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string);
        if (msg?.type === 'pulse') {
          if (debounceTimer) window.clearTimeout(debounceTimer);
          debounceTimer = window.setTimeout(() => {
            void fetchCommunity().then(setCommunity).catch(() => {});
          }, 400);
        }
      } catch {
        // ignore parse errors
      }
    };
    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      ws.close();
    };
  }, []);

  const toggleMute = () => {
    const next = !muted;
    soundEngine.setMuted(next);
    setMuted(next);
  };

  const refreshAfterRun = async () => {
    setProfileRefreshTick((t) => t + 1);
    await loadAppData();
  };

  const handleQuickEnter = async (displayName: string, age: number) => {
    const res = await quickEnterPlayer(displayName, age);
    setUser(res.user);
    await loadAppData();
  };

  const openAuthModal = (tab: 'enter' | 'register' | 'login' = 'enter') => {
    setAuthTab(tab);
    setAuthOpen(true);
  };

  const [pathname, searchPart] = locationStr.split('?');
  const searchParams = new URLSearchParams(searchPart || '');
  const requestedDay = searchParams.get('day');
  const activeGameSlug = pathname.startsWith('/play/') ? pathname.slice('/play/'.length) : null;
  const activeGame = activeGameSlug ? games.find((g) => g.slug === activeGameSlug) : null;
  const isFocusArena = Boolean(activeGame);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      const inInput = tag === 'input' || tag === 'textarea' || tag === 'select';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (!inInput && e.key === '/' && !isFocusArena) {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFocusArena]);

  useEffect(() => {
    if (pathname === '/admin') return;
    recordPageView(pathname || '/');
  }, [pathname]);

  useEffect(() => {
    if (activeGame) {
      document.title = `${displayTitle(activeGame)} — Human Benchmark v2`;
    } else if (pathname === '/admin') {
      document.title = 'Admin Telemetry — Human Benchmark v2';
    } else if (pathname === '/daily') {
      document.title = 'Daily 5-Round Challenge — Human Benchmark v2';
    } else if (pathname === '/combine') {
      document.title = '5-Test Brain Sprint — Human Benchmark v2';
    } else if (pathname === '/leaderboard') {
      document.title = 'Global Leaderboard & Age Brackets — Human Benchmark v2';
    } else if (pathname === '/archive') {
      document.title = 'Daily Archive — Human Benchmark v2';
    } else if (pathname === '/advertise') {
      document.title = 'Advertise & AdSense Setup — Human Benchmark v2';
    } else if (pathname === '/privacy') {
      document.title = 'Privacy Policy — Human Benchmark v2';
    } else if (pathname === '/terms') {
      document.title = 'Terms of Service — Human Benchmark v2';
    } else {
      document.title = 'Human Benchmark v2 — Reaction Time, Aim, Memory & Brain Tests';
    }
  }, [pathname, activeGame]);

  return (
    <div className="min-h-screen flex flex-col hb2-bg">
      {isFocusArena && activeGame ? (
        /* Ultra-Clean Distraction-Free Focus Header during Gameplay */
        <header className="sticky top-0 z-40 border-b border-[#FFF6E5]/10 bg-[#0E0D0B]/95 backdrop-blur-md">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
            <button
              onClick={() => onFocusNavigate('/', navigate)}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#1A1814] hover:bg-[#27231C] border border-[#FFF6E5]/15 text-xs font-mono-tabular font-bold text-[#FFF6E5] cursor-pointer transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Exit to Arcade
            </button>

            <div className="hidden sm:flex items-center gap-2">
              <select
                value={activeGame.slug}
                onChange={(e) => navigate(`/play/${e.target.value}`)}
                aria-label="Switch benchmark test"
                className="px-3 py-1 rounded-xl bg-[#161410] border border-[#FFF6E5]/20 text-xs font-mono-tabular font-bold text-[#D9FF00] focus:outline-none cursor-pointer"
              >
                {games.map((g) => (
                  <option key={g.id} value={g.slug}>
                    {displayTitle(g)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={toggleMute}
                title={muted ? 'Unmute synth audio' : 'Mute synth audio'}
                className="p-1.5 rounded-lg border border-[#FFF6E5]/20 bg-[#1A1814] text-[#FFF6E5] hover:border-[#D9FF00] transition cursor-pointer"
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[#D9FF00]" />}
              </button>

              {user && (
                <button
                  onClick={() => openAuthModal('enter')}
                  className="px-2.5 py-1 rounded-lg border border-[#FFF6E5]/20 bg-[#1A1814] text-[11px] font-mono-tabular font-bold text-[#FFF6E5]/85 cursor-pointer hover:border-[#D9FF00]"
                >
                  {user.display_name}
                  {user.age ? ` · ${user.age}y (${ageBracket(user.age)})` : ''}
                </button>
              )}
            </div>
          </div>
        </header>
      ) : (
        <Navbar
          currentPath={pathname}
          onNavigate={navigate}
          user={user}
          challengeNumber={daily?.challenge.challenge_number}
          muted={muted}
          onToggleMute={toggleMute}
          onOpenAuth={() => openAuthModal(user?.age ? 'register' : 'enter')}
          onOpenSearch={() => setSearchOpen(true)}
        />
      )}

      <main
        className={`flex-1 w-full mx-auto px-4 sm:px-6 ${
          isFocusArena ? 'max-w-4xl py-5 sm:py-6 flex flex-col justify-center' : 'max-w-6xl py-8'
        }`}
      >
        {booting && games.length === 0 ? (
          <div className="max-w-lg mx-auto py-24 text-center font-mono-tabular text-xs font-bold text-[#D9FF00]">
            Initializing...
          </div>
        ) : pathname === '/admin' ? (
          <AdminPage
            games={games}
            user={user}
            publicConfig={publicConfig}
            onGoogleAuthenticated={(u) => {
              setUser(u);
              void refreshAfterRun();
            }}
          />
        ) : pathname === '/daily' ? (
          <DailyPage
            requestedDay={requestedDay}
            todayDaily={daily}
            onRefreshDaily={refreshAfterRun}
            onNavigate={navigate}
          />
        ) : pathname === '/archive' ? (
          <ArchivePage todayUtc={daily?.challenge.day_utc} onNavigate={navigate} />
        ) : pathname === '/combine' ? (
          <CombinePage games={games} onRunRecorded={refreshAfterRun} onNavigate={navigate} />
        ) : pathname === '/leaderboard' ? (
          <LeaderboardPage games={games} publicConfig={publicConfig} onNavigate={navigate} />
        ) : pathname === '/privacy' || pathname === '/terms' || pathname === '/advertise' ? (
          <LegalPage
            mode={pathname === '/privacy' ? 'privacy' : pathname === '/terms' ? 'terms' : 'advertise'}
            config={publicConfig}
            onNavigate={navigate}
          />
        ) : pathname === '/profile' ? (
          <ProfilePage
            games={games}
            onNavigate={navigate}
            onOpenAuth={() => openAuthModal('enter')}
            refreshTick={profileRefreshTick}
          />
        ) : activeGame ? (
          <GameArenaPage
            game={activeGame}
            allGames={games}
            user={user}
            publicConfig={publicConfig}
            onNavigate={navigate}
            onRunRecorded={refreshAfterRun}
          />
        ) : (
          <HomePage
            games={games}
            daily={daily}
            user={user}
            profile={profileData}
            community={community}
            publicConfig={publicConfig}
            onQuickEnter={handleQuickEnter}
            onGoogleAuthenticated={(u) => {
              setUser(u);
              void refreshAfterRun();
            }}
            onCommunityUpdated={setCommunity}
            onNavigate={navigate}
            onOpenAuth={() => openAuthModal('enter')}
          />
        )}
      </main>

      {!isFocusArena && (
        <footer className="py-7 border-t border-[#FFF6E5]/10 text-center text-[11px] font-mono-tabular text-[#FFF6E5]/55 space-y-2">
          <div className="flex flex-wrap items-center justify-center gap-4">
            <button onClick={() => navigate('/privacy')} className="hover:text-[#D9FF00] cursor-pointer">
              Privacy Policy
            </button>
            <span>·</span>
            <button onClick={() => navigate('/terms')} className="hover:text-[#D9FF00] cursor-pointer">
              Terms
            </button>
            <span>·</span>
            <button onClick={() => navigate('/advertise')} className="hover:text-[#D9FF00] cursor-pointer">
              Advertise &amp; AdSense Setup
            </button>
            <span>·</span>
            <a href="/sitemap.xml" className="hover:text-[#D9FF00]">
              Sitemap
            </a>
          </div>
          <div className="text-[#FFF6E5]/40">
            Human Benchmark v2 · Built with Rust + {publicConfig?.turso_enabled ? 'Turso + SQLite WAL' : 'SQLite WAL'}
          </div>
        </footer>
      )}

      <SearchModal
        open={searchOpen}
        games={games}
        onClose={() => setSearchOpen(false)}
        onNavigate={navigate}
      />

      <AuthModal
        open={authOpen}
        initialTab={authTab}
        currentUser={user}
        googleClientId={publicConfig?.google_client_id}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={(u) => {
          setUser(u);
          void refreshAfterRun();
        }}
      />
    </div>
  );
}

function onFocusNavigate(path: string, nav: (p: string) => void) {
  nav(path);
}

export default App;
