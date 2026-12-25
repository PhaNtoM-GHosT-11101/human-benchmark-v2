# Architecture Deep Dive

Human Benchmark v2 is engineered around **sub-millisecond backend latency**, **single-binary deployability**, and **deterministic psychophysical integrity**.

## 1. Crate & Workspace Layout

- **`human-benchmark-v2-core`** (`crates/human-benchmark-v2-core`): Pure synchronous library crate with zero I/O dependencies. Contains:
  - `games`: Metadata, units, optimization direction (`higher_is_better`), physical telemetry plausibility limits, and population prior parameters for all 14 disciplines.
  - `prng`: SHA-256 + `Mulberry32` deterministic generator matching client-side TypeScript arithmetic bit-for-bit.
  - `daily`: Deterministic UTC daily 5-round gauntlet generator (`generate_daily`) and authoritative server-side grader (`evaluate_daily`) + fixed-timestep ballistic trajectory simulator (`dt = 1/120s`).
  - `scoring`: Continuous psychophysical precision formulas, universal `0–100` normalization curves, grade mapping (`S+` to `D`), and 5-pillar `NeuroProfile` / `Neuro-Index` computation.
  - `histogram`: 60-bin O(1) percentile & bell-curve density tracker combining calibrated scientific baseline priors with live empirical `game_runs` data.

- **`human-benchmark-v2-server`** (`crates/human-benchmark-v2-server`): Asynchronous HTTP/WebSocket runtime built on `tokio` and `axum` (compiles binary `human-benchmark-v2`):
  - **Storage (`db.rs`)**: Bundled SQLite 3 configured with:
    - `journal_mode = WAL`
    - `synchronous = NORMAL`
    - `mmap_size = 268435456` (256 MB)
    - `cache_size = -32000` (32 MB)
    - Dedicated write mutex + 4-connection round-robin read pool, dispatched via `tokio::task::spawn_blocking` so Tokio worker threads never stall.
  - **In-Memory Hot Paths (`state.rs`)**:
    - `histograms`: `HashMap<GameId, RwLock<GameHistogram>>` hydrated from SQLite on boot; updates & percentile lookups take sub-microsecond time in memory.
    - `used_nonces`: `DashMap<String, i64>` preventing replay of single-use challenge tokens.
    - `rate_limits`: Lock-free token bucket per client key (`80` burst, `25/sec` refill).
    - `pulse_tx`: `tokio::sync::broadcast` channel streaming live runs & personal bests to `/ws/pulse` WebSocket subscribers.
  - **Authentication & Identity (`auth.rs`, `seed.rs`)**:
    - Visitors can jump in via **Name & Age** (`/api/auth/enter`) or automatic guest session tokens (`BLAKE3`-hashed in `sessions`).
    - Registering or logging into a permanent account hashes passwords with **Argon2id** and transactionally migrates all runs, age metadata, poll votes, personal bests, and daily streaks via `merge_guest_into_user`.
    - When starting with an empty SQLite database (`SEED_DEMO=1`, enabled by default), `seed::seed_if_empty` initializes baseline players across age brackets, historical runs, daily entries, and community poll votes so histograms and rankings start populated and continuously update as real users play.
  - **Embedded Assets (`assets.rs`)**:
    - `rust-embed` packs `web/dist/` directly into the compiled release executable with immutable caching on hashed Vite assets and SPA fallback routing.

## 2. Anti-Cheat & Telemetry Integrity Pipeline

```text
Client                   Human Benchmark v2 Server
  │                                  │
  ├─ POST /api/challenges/start ────▶│ Issues HMAC-SHA256(id|game|ts|seed)
  │◀── challenge_token ──────────────┤
  │                                  │
  │  [User plays test in browser]    │
  │                                  │
  ├─ POST /api/runs ────────────────▶│ 1. Verify HMAC signature (constant-time)
  │  (token, raw_value, duration)    │ 2. Check TTL <= 30 min
  │                                  │ 3. Enforce elapsed >= min_duration_ms
  │                                  │ 4. Enforce human bounds [min, max]
  │                                  │ 5. Consume challenge nonce atomically
  │◀── percentile + curve + PB ──────┤ 6. Persist SQLite + update histogram + WS pulse
```

For **Daily Calibration (`POST /api/daily/submit`)**, the server does **not** trust client-computed scores: the client submits raw guesses (`count_guess`, `track_guess_y`, `angle_guess_deg`, `tempo_tap_intervals_ms`, `split_guess_pct`), and the server regenerates the day's ground truth from `APP_SECRET + day_utc` and scores every round authoritatively.
