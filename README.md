# Human Benchmark v2

**High-Velocity Cognitive Telemetry & Daily Perceptual Calibration Arena**

[**Play Live →**](https://human-benchmark-v2.onrender.com) · [**Daily Challenge →**](https://human-benchmark-v2.onrender.com/daily) · [**Public Leaderboard & Chart →**](https://human-benchmark-v2.onrender.com/leaderboard)

Human Benchmark v2 unifies raw cognitive & motor hardware benchmarks (inspired by *Human Benchmark*) with daily psychophysical calibration challenges (inspired by *Perceptle*) inside a single **compiled native Rust executable** backed by SQLite WAL, optional persistent **Turso** sync, an O(1) in-memory percentile histogram engine, WebSocket live telemetry, Google Sign-In, and a zero-bloat React + TypeScript + WebAudio PWA frontend.

---

## Core Abstract Vision

Traditional cognitive test sites feel clinical and static; modern daily puzzles feel fun and viral, yet lack scientific depth and persistent performance telemetry. **Human Benchmark v2** fuses both worlds into a cohesive human calibration loop:

1. **Daily Calibration Gauntlet (`/daily`)**: Every UTC day (`YYYY-MM-DD`) generates a deterministic 5-round perceptual gauntlet (*Dot Swarm, Ball Track, Angle Match, Beat Tempo, Line Split*). Every player worldwide receives the exact same challenge geometry, with animated ground-truth reveals, authoritative server grading (`0–100` precision index, `S+ / S / A / B / C / D` rank), daily streaks, and spoiler-free emoji scorecard sharing.
2. **3-Minute Cognitive Brain Sprint (`/combine`)**: Chain 5 core Human Benchmark disciplines (*Reaction Time → Aim Trainer → Chimp Test → Number Memory → Typing Speed*) into one seamless gauntlet producing a unified Cognitive Tier & Radar Report.
3. **Distraction-Free Focus Arena (`/play/:slug`)**: Launch any of the 14 cognitive or perceptual tests inside a focused fullscreen studio workspace free from bottom pill walls or footer noise, backed by instant previous-run history and age-group medians.
4. **Name & Age Participation + Live Community Poll**: Visitors enter directly with their **Name & Age** (or register a password-protected handle via Argon2id), unlock live **Community Poll** voting, track benchmarks by **Age Bracket** (`<18`, `18-24`, `25-34`, `35-44`, `45+`), and see real-time pool statistics update across WebSockets (`SEED_DEMO=1` initializes baseline community telemetry on an empty DB).
5. **Unified Neuro-Index (0–1000) & 5-Axis Cognitive Radar**: Combines personal bests across five pillars (*Reflex, Precision, Memory, Perception, Flow*) into an evolving radar profile and progression tier (*Initiate → Operative → Tactician → Prodigy → Savant → Apex*).

---

## All 14 Disciplines

### Cognitive & Motor Suite (9)
| Discipline | Slug | Pillar | Metric | Description |
| :--- | :--- | :--- | :--- | :--- |
| **Hyper-Reflex** | `reaction_time` | Reflex | `ms` | 5-trial `performance.now()` visual reflex protocol with false-start detection |
| **Precision Aim** | `aim_trainer` | Precision | `ms/target` | 30-target acquisition speed and cursor accuracy benchmark |
| **Signal Sequence** | `sequence_memory` | Memory | `level` | Harmonic pentatonic light-and-tone pattern recall |
| **Grid Matrix** | `visual_memory` | Memory | `level` | Expanding spatial square matrix memorization (3 lives) |
| **Primate Recall** | `chimp_test` | Memory | `numbers` | Classic mask-after-first-tap working memory chimp benchmark |
| **Digit Horizon** | `number_memory` | Memory | `digits` | Progressive digit string recall under timed exposure |
| **Lexicon Pulse** | `verbal_memory` | Flow | `score` | High-speed `SEEN` vs `NEW` vocabulary classification (`S`/`N` hotkeys) |
| **Velocity Keys** | `typing_speed` | Flow | `WPM` | Real-time net WPM and accuracy calibration over curated passages |
| **Wordle** | `wordle` | Flow | `pts` | 6-guess 5-letter word puzzle drawn from 100 common Indian-English words (Random & Daily modes) |

### Perceptual & Psychophysical Lab (5)
| Discipline | Slug | Pillar | Metric | Description |
| :--- | :--- | :--- | :--- | :--- |
| **Swarm Count** | `percept_count` | Perception | `pts` | Flashed dot-cluster numerosity governed by Weber's Law |
| **Ghost Trajectory** | `percept_track` | Perception | `pts` | Occluded ballistic motion extrapolation (`dt = 1/120` physics parity) |
| **Vector Lock** | `percept_angle` | Precision | `pts` | Angular orientation matching against flanking decoy bias rays |
| **Pulse Metronome** | `percept_tempo` | Flow | `pts` | Audible/visual beat cue followed by silent continuation tapping |
| **Chroma Split** | `percept_split` | Precision | `pts` | Unmarked span proportion slicing without ruler guides |

---

## Performance & Architecture

- **Compiled Native Executable**: Written in **Rust** (`axum`, `tokio`, `rusqlite` bundled SQLite, `dashmap`, `argon2`, `blake3`, `tower-http`, `rust-embed`). Builds into a **single zero-dependency binary** containing both API server and Brotli/Gzip-served SPA assets.
- **SQLite WAL + Memory-Mapped I/O**: Concurrent non-blocking reader pool + serialized WAL writer with `mmap_size = 256MB` and `synchronous = NORMAL`.
- **O(1) Live Percentile Histograms**: In-memory 60-bin histograms initialized with calibrated psychophysical priors + hydrated from SQLite on boot deliver instant global percentiles and population bell curves without table scans.
- **Anti-Cheat Integrity**:
  - Single-use HMAC-SHA256 challenge tokens prevent fabricated/replayed runs and enforce physical minimum human durations.
  - Daily Calibration rounds are scored **authoritatively on the server** from raw user guesses against deterministic UTC geometry.
- **Real-Time Global Pulse**: Native WebSocket (`/ws/pulse`) streams live runs, personal bests, and online user counts across clients.
- **Zero-Asset Procedural WebAudio**: All harmonic chimes, clicks, metronome beats, and victory chords are synthesized directly via WebAudio API (`0 KB` audio download).

---

## Quick Start

### Prerequisites
- **Rust** (1.85+ / Edition 2024) & Cargo
- **Node.js** (20+) & npm

### 1. Build & Run as One Native Executable
```bash
git clone https://github.com/PhaNtoM-GHosT-11101/human-benchmark-v2.git
cd human-benchmark-v2
./scripts/build.sh
PORT=8080 ./target/release/human-benchmark-v2
```
Open **http://localhost:8080** — the Rust executable serves everything (API, WebSocket, and SPA).

### 2. Development Mode (Hot Reload)
```bash
./scripts/dev.sh
```
- Rust backend runs on `http://127.0.0.1:8080`
- Vite dev server runs on `http://127.0.0.1:5173` (proxying `/api` and `/ws` automatically)

### 3. Docker Deployment
```bash
docker compose up --build
```

### 4. Run Tests & Checks
```bash
make test
```

---

## Repository Structure

```text
human-benchmark-v2/
├── crates/
│   ├── human-benchmark-v2-core/     # Shared Rust domain specs, Mulberry32 PRNG, daily generator, psychophysical scoring, histograms
│   └── human-benchmark-v2-server/   # Axum HTTP + WebSocket server, SQLite WAL + Turso sync, Google Sign-In, Argon2id auth, SPA embed
├── render.yaml                      # One-click Render Free Docker Blueprint
├── web/                             # React 19 + TypeScript + Vite + Tailwind CSS v4 PWA frontend & 14 interactive game engines
├── docs/                            # Architecture, API Reference, Psychophysics Scoring Science, Deployment & Contributing Guide
├── scripts/                         # Build & dev scripts
├── Dockerfile                       # Multi-stage minimal container image
└── docker-compose.yml
```

---

## Documentation Index

- **[Architecture Deep Dive](docs/ARCHITECTURE.md)** — Backend design, SQLite WAL tuning, O(1) histograms, anti-cheat pipeline
- **[REST & WebSocket API Reference](docs/API.md)** — Complete endpoint contracts and curl examples
- **[Public Deployment & Ad Monetization](docs/DEPLOYMENT.md)** — Public cloud hosting, `/ads.txt`, Privacy/Terms & Google AdSense setup
- **[Psychophysics & Scoring Science](docs/SCORING_SCIENCE.md)** — Mathematical formulas behind every metric, curve, and Neuro-Index
- **[Contributing Guide](docs/CONTRIBUTING.md)** — How to add new cognitive/perceptual disciplines and submit PRs

---

## License

MIT License — see [LICENSE](LICENSE).
