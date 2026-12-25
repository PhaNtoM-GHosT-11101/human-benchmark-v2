# API Reference

Base URL: `http://localhost:8080/api` (and WebSocket `ws://localhost:8080/ws/pulse`)

Authentication uses either `Authorization: Bearer <token>` or `X-HB2-Token: <token>`. Endpoints that mutate scores auto-provision a guest session if no token is provided.

---

## Health & Telemetry

### `GET /api/health`
Returns service uptime, active WebSocket connections, and total recorded runs.
```json
{
  "status": "ok",
  "service": "human-benchmark-v2",
  "version": "1.0.0",
  "uptime_sec": 42,
  "active_connections": 3,
  "total_runs": 128,
  "storage_mode": "sqlite-wal-mmap"
}
```

### `GET /api/metrics`
Prometheus-compatible metrics exposition (`hb2_uptime_seconds`, `hb2_active_ws`, `hb2_total_runs`, `hb2_active_challenge_nonces`).

### `GET /api/config/public`
Returns runtime configuration (`ads_enabled`, `adsense_client`, `slots`, `direct_sponsor`, `contact_email`, `google_client_id`, `turso_enabled`).

### `GET /ads.txt` & `GET /robots.txt`
Root plain-text publisher verification (auto-derived from `ADSENSE_CLIENT` or explicit `ADS_TXT_CONTENT`) and crawler directives.

---

## Authentication

### `POST /api/auth/guest`
Provisions (or validates existing) guest session token.

### `POST /api/auth/enter`
Quick Name & Age player onboarding or identity update (preserves current session runs and votes, or issues a new session token).
```json
{
  "display_name": "Aditya",
  "age": 22
}
```

### `POST /api/auth/register`
Upgrades current guest/quick session (preserving all scores, age, poll votes & streaks) or creates a new account.
```json
{
  "username": "neural_ace",
  "password": "your-strong-password",
  "display_name": "Neural Ace",
  "age": 22
}
```

### `POST /api/auth/login`
Authenticates an existing account and merges any active guest session runs into it.
```json
{
  "username": "neural_ace",
  "password": "your-strong-password"
}
```

### `POST /api/auth/google`
Verifies a Google Identity Services ID token (RS256 against Google JWKS when `GOOGLE_CLIENT_ID` is set), links or creates the player profile by Google `sub`/email, merges any active guest session runs, and issues a persistent session token.
```json
{
  "credential": "<google-id-token>",
  "age": 22
}
```

### `GET /api/auth/me`
Returns the current `UserRecord` or `null`.

---

## Disciplines & Ranked Runs

### `GET /api/games`
Lists all 14 disciplines with specs, global live run counts, and the authenticated user's personal bests.

### `GET /api/stats/{game_id}`
Returns the 60-bin population histogram (`bins`, `mean`, `median`, `real_runs`), plus `user_recent_runs` (if authenticated) and `age_stats` breakdown by age bracket.

### `GET /api/community`
Returns live community summary counts (`total_players`, `total_runs`, `total_daily_entries`, `avg_neuro_index`), current community poll results (`user_vote` + option percentages), `age_brackets` comparison statistics, and `recent_runs` activity feed.

### `POST /api/community/poll`
Records or updates the player's vote in the active community poll (`option_id`) tagged with their age bracket and broadcasts a WebSocket pulse update.
```json
{
  "option_id": "memory"
}
```

### `POST /api/challenges/start`
Requests an HMAC-signed single-use challenge token before starting a ranked run.
```json
{
  "game_id": "reaction_time",
  "mode": "ranked"
}
```

### `POST /api/runs`
Submits a completed run for verification, normalization, percentile calculation, and PB tracking.
```json
{
  "challenge_token": "...",
  "game_id": "reaction_time",
  "mode": "ranked",
  "raw_value": 184.5,
  "duration_ms": 6200,
  "metadata": { "trials": [182, 190, 179, 186, 185] }
}
```

---

## Daily Calibration Gauntlet

### `GET /api/daily?day=YYYY-MM-DD`
Fetches today's (or an archive day's) deterministic 5-round challenge geometry, user completion status if already played, and streak statistics.

### `POST /api/daily/submit`
Submits raw guesses across all 5 perceptual rounds. Server authoritatively computes round scores, `0–100` composite score, rank grade, and emoji grid. One ranked submission allowed per UTC day per user.
```json
{
  "day_utc": "2026-12-15",
  "count_guess": 44,
  "track_guess_y": 0.482,
  "angle_guess_deg": 127.5,
  "tempo_tap_intervals_ms": [545.2, 540.8, 549.1, 543.0],
  "split_guess_pct": 38.0,
  "duration_ms": 48200
}
```

### `GET /api/daily/leaderboard?day=YYYY-MM-DD`
Returns top 50 Daily Gauntlet scores for the specified UTC day.

---

## Leaderboards & Profiles

### `GET /api/leaderboard?game=overall&limit=50`
Returns top players ordered by composite `Neuro-Index` (`game=overall`) or raw precision metric (`game=<slug>`).

### `GET /api/profile?username=<optional>`
Returns full `NeuroProfile` (5-pillar radar scores + composite `neuro_index`), personal bests across all 14 disciplines, daily streaks, and recent 25 telemetry runs.

---

## Real-Time Pulse WebSocket

### `WS /ws/pulse`
Streams JSON frames:
- `{"type":"stats","active_users":4,"total_runs":152}`
- `{"type":"pulse","kind":"personal_best","player":"Neural Ace","game_id":"reaction_time","game_name":"Hyper-Reflex","headline":"178 ms (Top 4.2%)","badge":"S","timestamp_ms":1765740000000}`
