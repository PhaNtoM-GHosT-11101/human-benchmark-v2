import type {
  AdminOverview,
  CommunitySnapshot,
  DailyFetchResponse,
  DailyLeaderboardEntry,
  DailySubmitResponse,
  GameCatalogItem,
  GameId,
  GameTelemetryResponse,
  GlobalLeaderboardEntry,
  ProfileResponse,
  PublicAdConfig,
  StartChallengeResponse,
  SubmitRunResponse,
  UserRecord,
} from '../types/api';

const TOKEN_KEY = 'hb2_auth_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage failure
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = data?.error?.message ?? `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

export async function ensureGuestSession(): Promise<{ user: UserRecord; token: string }> {
  const res = await request<{ user: UserRecord; token: string }>('/api/auth/guest', {
    method: 'POST',
  });
  setStoredToken(res.token);
  return res;
}

export async function quickEnterPlayer(
  displayName: string,
  age: number
): Promise<{ user: UserRecord; token: string }> {
  const res = await request<{ user: UserRecord; token: string }>('/api/auth/enter', {
    method: 'POST',
    body: JSON.stringify({ display_name: displayName, age }),
  });
  setStoredToken(res.token);
  return res;
}

export async function registerAccount(
  username: string,
  password: string,
  displayName?: string,
  age?: number
): Promise<{ user: UserRecord; token: string }> {
  const res = await request<{ user: UserRecord; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username,
      password,
      display_name: displayName || undefined,
      age: age ?? undefined,
    }),
  });
  setStoredToken(res.token);
  return res;
}

export async function loginAccount(
  username: string,
  password: string
): Promise<{ user: UserRecord; token: string }> {
  const res = await request<{ user: UserRecord; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
  setStoredToken(res.token);
  return res;
}

export async function googleLogin(
  credential: string,
  age?: number
): Promise<{ user: UserRecord; token: string }> {
  const res = await request<{ user: UserRecord; token: string }>('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential, age: age ?? undefined }),
  });
  setStoredToken(res.token);
  return res;
}

export async function fetchGames(): Promise<GameCatalogItem[]> {
  return request<GameCatalogItem[]>('/api/games');
}

export async function fetchDistribution(gameId: GameId): Promise<GameTelemetryResponse> {
  return request<GameTelemetryResponse>(`/api/stats/${gameId}`);
}

export async function fetchCommunity(): Promise<CommunitySnapshot> {
  return request<CommunitySnapshot>('/api/community');
}

export async function votePoll(
  optionId: string,
  pollId?: string
): Promise<CommunitySnapshot & { guest_token: string | null }> {
  const res = await request<CommunitySnapshot & { guest_token: string | null }>('/api/community/poll', {
    method: 'POST',
    body: JSON.stringify({ option_id: optionId, poll_id: pollId }),
  });
  if (res.guest_token) {
    setStoredToken(res.guest_token);
  }
  return res;
}

export async function startChallenge(
  gameId: GameId,
  mode: 'ranked' | 'practice' = 'ranked'
): Promise<StartChallengeResponse> {
  return request<StartChallengeResponse>('/api/challenges/start', {
    method: 'POST',
    body: JSON.stringify({ game_id: gameId, mode }),
  });
}

export async function submitRun(payload: {
  challenge_token: string;
  game_id: GameId;
  mode?: 'ranked' | 'practice';
  raw_value: number;
  duration_ms: number;
  metadata?: Record<string, unknown>;
}): Promise<SubmitRunResponse> {
  const res = await request<SubmitRunResponse>('/api/runs', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.guest_token) {
    setStoredToken(res.guest_token);
  }
  return res;
}

export async function fetchDaily(day?: string): Promise<DailyFetchResponse> {
  const qs = day ? `?day=${encodeURIComponent(day)}` : '';
  return request<DailyFetchResponse>(`/api/daily${qs}`);
}

export async function submitDaily(payload: {
  day_utc: string;
  count_guess: number;
  track_guess_y: number;
  angle_guess_deg: number;
  tempo_tap_intervals_ms: number[];
  split_guess_pct: number;
  duration_ms: number;
}): Promise<DailySubmitResponse> {
  const res = await request<DailySubmitResponse>('/api/daily/submit', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  if (res.guest_token) {
    setStoredToken(res.guest_token);
  }
  return res;
}

export async function fetchDailyLeaderboard(day?: string): Promise<DailyLeaderboardEntry[]> {
  const qs = day ? `?day=${encodeURIComponent(day)}` : '';
  return request<DailyLeaderboardEntry[]>(`/api/daily/leaderboard${qs}`);
}

export async function fetchLeaderboard(game: string = 'overall'): Promise<GlobalLeaderboardEntry[]> {
  return request<GlobalLeaderboardEntry[]>(`/api/leaderboard?game=${encodeURIComponent(game)}`);
}

export async function fetchProfile(username?: string): Promise<ProfileResponse> {
  const qs = username ? `?username=${encodeURIComponent(username)}` : '';
  return request<ProfileResponse>(`/api/profile${qs}`);
}

export async function fetchPublicConfig(): Promise<PublicAdConfig> {
  return request<PublicAdConfig>('/api/config/public');
}

const VISITOR_KEY = 'hb2_vid';

export function getVisitorId(): string {
  try {
    const existing = localStorage.getItem(VISITOR_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(VISITOR_KEY, generated);
    return generated;
  } catch {
    return `v_${Date.now().toString(36)}`;
  }
}

export function recordPageView(path: string): void {
  if (!path || path.startsWith('/admin') || path.startsWith('/api')) return;
  const token = getStoredToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  void fetch('/api/analytics/visit', {
    method: 'POST',
    headers,
    keepalive: true,
    body: JSON.stringify({
      path,
      visitor_id: getVisitorId(),
      referrer: typeof document !== 'undefined' ? document.referrer || undefined : undefined,
    }),
  }).catch(() => {});
}

export async function fetchAdminOverview(adminToken?: string): Promise<AdminOverview> {
  const headers: Record<string, string> = {};
  const bearer = getStoredToken();
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  if (adminToken && adminToken.trim()) headers['x-admin-token'] = adminToken.trim();

  const res = await fetch('/api/admin/overview', {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = data?.error?.message ?? `Request failed (${res.status})`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as AdminOverview;
}

export async function purgeDemoPlayers(adminToken?: string): Promise<{ purged_players: number }> {
  const headers: Record<string, string> = {};
  const bearer = getStoredToken();
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  if (adminToken && adminToken.trim()) headers['x-admin-token'] = adminToken.trim();

  const res = await fetch('/api/admin/purge-demo', {
    method: 'POST',
    headers,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = data?.error?.message ?? `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as { purged_players: number };
}
