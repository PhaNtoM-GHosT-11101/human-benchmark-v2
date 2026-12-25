# Public Deployment, Cloud Database, Gmail Login & Monetization Guide

Human Benchmark v2 is compiled into a **single native Rust binary** (`human-benchmark-v2`) containing the API server, fast local SQLite WAL cache, optional **Turso (`libsql`) persistent cloud sync**, **Google Sign-In**, and the embedded responsive React + PWA frontend (ready for Windows, Linux, Android, iOS, and tablets).

---

## 1. Zero-Cost Full-Stack Cloud Deployment (Render Free + Turso Free)

Because Render's free web service has an ephemeral container filesystem, pair it with **Turso's free tier** so users, scores, daily streaks, and polls persist permanently across restarts and deploys while local SQLite WAL keeps reads instantaneous:

### A. Generate a Turso **Database** Auth Token (Important)
> Use a **database-scoped token**, NOT an organization/API token.
1. Open your Turso dashboard → select your database → **Create Token** (or run `turso db tokens create <db-name>`).
2. Save the database URL (`libsql://...turso.io`) and the database token.

### B. Deploy Free on Render (`Dockerfile`)
1. Push your fork/repo (`PhaNtoM-GHosT-11101/human-benchmark-v2`) to GitHub.
2. In Render → **New + → Blueprint** (uses [`render.yaml`](../render.yaml)) or **Web Service** → connect `PhaNtoM-GHosT-11101/human-benchmark-v2` on the **Free** plan (**Docker** runtime).
3. Add/confirm these environment variables in Render:
   ```env
   HOST=0.0.0.0
   PORT=8080
   DATABASE_PATH=/tmp/human-benchmark-v2.db
   APP_SECRET=replace-with-random-64-hex-chars
   SEED_DEMO=1
   TURSO_DATABASE_URL=libsql://your-db-name.turso.io
   TURSO_AUTH_TOKEN=your-turso-database-auth-token
   ```
   On startup, Human Benchmark v2 creates/migrates remote Turso tables, hydrates the local SQLite WAL cache in `/tmp`, and syncs every run, poll vote, and session to Turso in the background.

*(Alternative hosts: Koyeb free tier, Oracle Cloud Always Free ARM VM, or Fly.io with a `/data` volume.)*

---

## 2. Enabling Gmail / Google Sign-In (Free)

1. Open [Google Cloud Console](https://console.cloud.google.com/) → **APIs & Services → Credentials**.
2. Configure **OAuth consent screen** (External, add your app name and support email).
3. Click **Create Credentials → OAuth client ID → Web application**:
   - **Authorized JavaScript origins**: add `https://your-live-domain` (and `http://localhost:8080` for local testing).
4. Copy the **Client ID** (`...apps.googleusercontent.com`) and set:
   ```env
   GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   ```
5. Restart the server — 1-tap Gmail Sign-In activates automatically on Home and in the Auth modal.

---

## 3. Enabling Google AdSense (Zero Recompile Required)

Human Benchmark v2 includes policy-safe, zero-CLS ad placements (`Home`, `Post-Run Result Scorecard`, and `Global Standings`) that automatically stay hidden during active distraction-free Focus Mode gameplay.

Built-in compliance routes are already included:
- `/privacy` — Privacy Policy (disclosing session storage & Google AdSense cookies)
- `/terms` — Terms of Service
- `/advertise` — Ad placement overview
- `/ads.txt` — Dynamically served authorized sellers file
- `/robots.txt` — Crawler index policy

### Steps to Go Live with AdSense
1. Deploy Human Benchmark v2 to your custom public domain with HTTPS.
2. Open Google AdSense → **Sites → Add site** and enter your domain.
3. Paste your Publisher ID & Slot IDs as environment variables and restart the server:
   ```env
   ADS_ENABLED=1
   ADSENSE_CLIENT=ca-pub-XXXXXXXXXXXXXXXX
   ADSENSE_SLOT_HOME=1234567890
   ADSENSE_SLOT_RESULT=2345678901
   ADSENSE_SLOT_BOARD=3456789012
   CONTACT_EMAIL=your-email@example.com
   ```
4. Verify `https://your-domain.com/ads.txt` immediately outputs your `google.com, pub-..., DIRECT, f08c47fec0942fa0` record.

---

## 4. Direct Sponsorships (Optional Alternative)

Before or alongside AdSense, you can display a clean native sponsor card across all ad placements via environment variables:
```env
SPONSOR_NAME=Your Brand Name
SPONSOR_TAGLINE=Short 1-line sponsor description
SPONSOR_URL=https://sponsor.example.com
```

---

## 5. Private Admin Telemetry Dashboard (`/admin`)

Visit `https://your-domain/admin` to inspect unique visitors, page views, bot vs human traffic, traffic sources, 14-day activity charts, game popularity, real vs seeded demo players, and a live activity timeline.

Sign in with **Google** using the verified email configured in `ADMIN_EMAIL` (default: `aditya.on.windows10@gmail.com`; supports comma-separated emails, or set to `off` to disable). Optionally set `ADMIN_TOKEN` as a CLI/fallback secret:
```env
ADMIN_EMAIL=aditya.on.windows10@gmail.com
ADMIN_TOKEN=optional-fallback-random-secret
SEED_DEMO=0
```
The `/admin` route is disallowed in `/robots.txt`, marked `noindex, nofollow`, and excluded from `/sitemap.xml`. All public leaderboards, histograms, and community pools exclude legacy seeded demo accounts automatically, and `/admin` includes a one-click button to delete any remaining seeded demo accounts from SQLite and Turso.
