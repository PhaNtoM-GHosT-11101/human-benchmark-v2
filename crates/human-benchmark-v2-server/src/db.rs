use std::collections::HashMap;
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Mutex,
};

use human_benchmark_v2_core::games::GameId;
use human_benchmark_v2_core::scoring::{compute_neuro_profile, NeuroProfile};
use chrono::{NaiveDate, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::error::AppError;
use crate::turso::{HranaArg, RemoteStmt, TursoClient};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserRecord {
    pub id: String,
    pub username: Option<String>,
    pub display_name: String,
    pub age: Option<i64>,
    pub email: Option<String>,
    pub has_google: bool,
    pub avatar_hue: i64,
    pub is_guest: bool,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BestScoreRow {
    pub game_id: GameId,
    pub best_raw_value: f64,
    pub best_normalized_score: f64,
    pub run_count: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecentRunRow {
    pub id: String,
    pub game_id: GameId,
    pub mode: String,
    pub raw_value: f64,
    pub normalized_score: f64,
    pub percentile: f64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DailyAttemptRow {
    pub id: String,
    pub day_utc: String,
    pub total_score: f64,
    pub rank_grade: String,
    pub round_scores_json: String,
    pub emoji_grid: String,
    pub duration_ms: i64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DailyLeaderboardEntry {
    pub rank: usize,
    pub display_name: String,
    pub username: Option<String>,
    pub age: Option<i64>,
    pub avatar_hue: i64,
    pub total_score: f64,
    pub rank_grade: String,
    pub emoji_grid: String,
    pub duration_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GlobalLeaderboardEntry {
    pub rank: usize,
    pub display_name: String,
    pub username: Option<String>,
    pub age: Option<i64>,
    pub avatar_hue: i64,
    pub score: f64,
    pub raw_value: f64,
    pub tier: String,
    pub runs: i64,
}

pub const POLL_ID_MAIN: &str = "hardest_skill";

pub const POLL_OPTIONS: &[(&str, &str)] = &[
    ("reflex", "Reaction Speed & Aim"),
    ("memory", "Visual, Chimp & Number Memory"),
    ("verbal", "Verbal Deck & Fast Typing"),
    ("perceptual", "Dot Swarm, Angle & Beat Tempo"),
    ("sprint", "5-Test Brain Sprint Endurance"),
];

pub fn age_bracket(age: Option<i64>) -> &'static str {
    match age {
        Some(a) if a < 18 => "<18",
        Some(18..=24) => "18-24",
        Some(25..=34) => "25-34",
        Some(35..=44) => "35-44",
        Some(a) if a >= 45 => "45+",
        _ => "Unknown",
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PollOptionStat {
    pub id: String,
    pub label: String,
    pub votes: i64,
    pub pct: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommunityPoll {
    pub poll_id: String,
    pub question: String,
    pub total_votes: i64,
    pub user_vote: Option<String>,
    pub options: Vec<PollOptionStat>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgeBracketStat {
    pub bracket: String,
    pub players: i64,
    pub total_runs: i64,
    pub avg_score: f64,
    pub avg_reaction_ms: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameAgeStat {
    pub bracket: String,
    pub runs: i64,
    pub avg_raw_value: f64,
    pub avg_score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommunityRunFeedItem {
    pub run_id: String,
    pub player: String,
    pub age: Option<i64>,
    pub avatar_hue: i64,
    pub game_id: GameId,
    pub game_name: String,
    pub raw_value: f64,
    pub unit: String,
    pub normalized_score: f64,
    pub percentile: f64,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommunitySummary {
    pub total_players: i64,
    pub total_runs: i64,
    pub total_daily_entries: i64,
    pub avg_neuro_index: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommunitySnapshot {
    pub summary: CommunitySummary,
    pub poll: CommunityPoll,
    pub age_brackets: Vec<AgeBracketStat>,
    pub recent_runs: Vec<CommunityRunFeedItem>,
}

pub struct DbPool {
    writer: Mutex<Connection>,
    readers: Vec<Mutex<Connection>>,
    rr: AtomicUsize,
}

impl DbPool {
    pub fn open(path: &str) -> Result<Self, rusqlite::Error> {
        let is_memory = path == ":memory:" || path.starts_with("file::memory:");
        let writer = Connection::open(path)?;
        configure_conn(&writer, is_memory)?;
        run_migrations(&writer)?;

        let mut readers = Vec::new();
        if !is_memory {
            for _ in 0..4 {
                let conn = Connection::open(path)?;
                configure_conn(&conn, false)?;
                readers.push(Mutex::new(conn));
            }
        }

        Ok(Self {
            writer: Mutex::new(writer),
            readers,
            rr: AtomicUsize::new(0),
        })
    }

    pub fn with_writer<F, T>(&self, f: F) -> Result<T, AppError>
    where
        F: FnOnce(&mut Connection) -> Result<T, AppError>,
    {
        let mut guard = self
            .writer
            .lock()
            .map_err(|_| AppError::internal("Database writer mutex poisoned"))?;
        f(&mut guard)
    }

    pub fn with_reader<F, T>(&self, f: F) -> Result<T, AppError>
    where
        F: FnOnce(&Connection) -> Result<T, AppError>,
    {
        if self.readers.is_empty() {
            let guard = self
                .writer
                .lock()
                .map_err(|_| AppError::internal("Database mutex poisoned"))?;
            return f(&guard);
        }
        let idx = self.rr.fetch_add(1, Ordering::Relaxed) % self.readers.len();
        let guard = self.readers[idx]
            .lock()
            .map_err(|_| AppError::internal("Database reader mutex poisoned"))?;
        f(&guard)
    }
}

fn configure_conn(conn: &Connection, is_memory: bool) -> Result<(), rusqlite::Error> {
    conn.busy_timeout(std::time::Duration::from_millis(5000))?;
    if !is_memory {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "mmap_size", 268_435_456_i64)?;
        conn.pragma_update(None, "cache_size", -32_000_i64)?;
    }
    conn.pragma_update(None, "foreign_keys", "ON")?;
    Ok(())
}

fn run_migrations(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            username TEXT UNIQUE COLLATE NOCASE,
            display_name TEXT NOT NULL,
            age INTEGER,
            email TEXT UNIQUE COLLATE NOCASE,
            google_sub TEXT UNIQUE,
            password_hash TEXT,
            avatar_hue INTEGER NOT NULL,
            is_guest INTEGER NOT NULL DEFAULT 1,
            created_at INTEGER NOT NULL,
            last_seen_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

        CREATE TABLE IF NOT EXISTS game_runs (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            game_id TEXT NOT NULL,
            mode TEXT NOT NULL,
            raw_value REAL NOT NULL,
            normalized_score REAL NOT NULL,
            percentile REAL NOT NULL,
            metadata_json TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_runs_game_norm ON game_runs(game_id, normalized_score DESC);
        CREATE INDEX IF NOT EXISTS idx_runs_user_game ON game_runs(user_id, game_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_runs_created ON game_runs(created_at DESC);

        CREATE TABLE IF NOT EXISTS user_best_scores (
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            game_id TEXT NOT NULL,
            best_raw_value REAL NOT NULL,
            best_normalized_score REAL NOT NULL,
            run_count INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (user_id, game_id)
        );
        CREATE INDEX IF NOT EXISTS idx_best_game_score ON user_best_scores(game_id, best_normalized_score DESC);

        CREATE TABLE IF NOT EXISTS daily_attempts (
            id TEXT PRIMARY KEY,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            day_utc TEXT NOT NULL,
            total_score REAL NOT NULL,
            rank_grade TEXT NOT NULL,
            round_scores_json TEXT NOT NULL,
            emoji_grid TEXT NOT NULL,
            duration_ms INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            UNIQUE(user_id, day_utc)
        );
        CREATE INDEX IF NOT EXISTS idx_daily_day_score ON daily_attempts(day_utc, total_score DESC);

        CREATE TABLE IF NOT EXISTS poll_votes (
            poll_id TEXT NOT NULL,
            user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            option_id TEXT NOT NULL,
            age_bracket TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (poll_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_poll_votes_poll ON poll_votes(poll_id, option_id);

        CREATE TABLE IF NOT EXISTS page_views (
            id TEXT PRIMARY KEY,
            visitor_id TEXT NOT NULL,
            user_id TEXT,
            path TEXT NOT NULL,
            referrer TEXT,
            user_agent TEXT,
            is_bot INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_page_views_path ON page_views(path);
        CREATE INDEX IF NOT EXISTS idx_page_views_visitor ON page_views(visitor_id);
        "#,
    )?;

    // Backfill newer columns safely on upgrades from older databases
    let mut existing_cols = std::collections::HashSet::new();
    {
        let mut stmt = conn.prepare("PRAGMA table_info(users)")?;
        let cols = stmt.query_map([], |r| r.get::<_, String>(1))?;
        for c in cols.flatten() {
            existing_cols.insert(c);
        }
    }
    if !existing_cols.contains("age") {
        conn.execute("ALTER TABLE users ADD COLUMN age INTEGER", [])?;
    }
    if !existing_cols.contains("email") {
        conn.execute("ALTER TABLE users ADD COLUMN email TEXT", [])?;
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users(email) WHERE email IS NOT NULL", [])?;
    }
    if !existing_cols.contains("google_sub") {
        conn.execute("ALTER TABLE users ADD COLUMN google_sub TEXT", [])?;
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub) WHERE google_sub IS NOT NULL", [])?;
    }
    Ok(())
}

pub fn load_all_run_values(conn: &Connection) -> Result<Vec<(GameId, f64)>, AppError> {
    let sql = format!(
        "SELECT r.game_id, r.raw_value FROM game_runs r JOIN users u ON u.id = r.user_id WHERE {}",
        demo_users_not_in_sql("u.username")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |r| {
        let slug: String = r.get(0)?;
        let val: f64 = r.get(1)?;
        Ok((slug, val))
    })?;
    let mut out = Vec::new();
    for item in rows {
        let (slug, val) = item?;
        if let Some(g) = GameId::parse(&slug) {
            out.push((g, val));
        }
    }
    Ok(out)
}

pub fn create_guest_user(conn: &mut Connection) -> Result<UserRecord, AppError> {
    let id = Uuid::new_v4().to_string();
    let short = &id[..6].to_uppercase();
    let display_name = format!("Guest-{short}");
    let avatar_hue = (rand::random::<u16>() % 360) as i64;
    let now = Utc::now().timestamp_millis();

    conn.execute(
        "INSERT INTO users (id, username, display_name, age, password_hash, avatar_hue, is_guest, created_at, last_seen_at)
         VALUES (?1, NULL, ?2, NULL, NULL, ?3, 1, ?4, ?4)",
        params![id, display_name, avatar_hue, now],
    )?;

    Ok(UserRecord {
        id,
        username: None,
        display_name,
        age: None,
        email: None,
        has_google: false,
        avatar_hue,
        is_guest: true,
        created_at: now,
    })
}

pub fn create_quick_user(
    conn: &mut Connection,
    display_name: &str,
    age: i64,
) -> Result<UserRecord, AppError> {
    let id = Uuid::new_v4().to_string();
    let avatar_hue = (rand::random::<u16>() % 360) as i64;
    let now = Utc::now().timestamp_millis();

    conn.execute(
        "INSERT INTO users (id, username, display_name, age, password_hash, avatar_hue, is_guest, created_at, last_seen_at)
         VALUES (?1, NULL, ?2, ?3, NULL, ?4, 1, ?5, ?5)",
        params![id, display_name, age, avatar_hue, now],
    )?;

    Ok(UserRecord {
        id,
        username: None,
        display_name: display_name.to_string(),
        age: Some(age),
        email: None,
        has_google: false,
        avatar_hue,
        is_guest: true,
        created_at: now,
    })
}

fn map_user_row(row: &rusqlite::Row<'_>) -> Result<UserRecord, rusqlite::Error> {
    let gsub: Option<String> = row.get(5)?;
    Ok(UserRecord {
        id: row.get(0)?,
        username: row.get(1)?,
        display_name: row.get(2)?,
        age: row.get(3)?,
        email: row.get(4)?,
        has_google: gsub.is_some(),
        avatar_hue: row.get(6)?,
        is_guest: row.get::<_, i64>(7)? == 1,
        created_at: row.get(8)?,
    })
}

pub fn update_user_identity(
    conn: &mut Connection,
    user_id: &str,
    display_name: &str,
    age: i64,
) -> Result<UserRecord, AppError> {
    let now = Utc::now().timestamp_millis();
    conn.execute(
        "UPDATE users SET display_name = ?1, age = ?2, last_seen_at = ?3 WHERE id = ?4",
        params![display_name, age, now, user_id],
    )?;
    conn.execute(
        "UPDATE poll_votes SET age_bracket = ?1 WHERE user_id = ?2",
        params![age_bracket(Some(age)), user_id],
    )?;
    conn.query_row(
        "SELECT id, username, display_name, age, email, google_sub, avatar_hue, is_guest, created_at FROM users WHERE id = ?1",
        params![user_id],
        map_user_row,
    )
    .map_err(AppError::from)
}

pub fn create_session(conn: &mut Connection, user_id: &str, token_hash: &str) -> Result<i64, AppError> {
    let now = Utc::now().timestamp_millis();
    let expires_at = now + 90 * 24 * 60 * 60 * 1000;
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)",
        params![token_hash, user_id, expires_at, now],
    )?;
    Ok(expires_at)
}

pub fn find_user_by_token_hash(
    conn: &Connection,
    token_hash: &str,
) -> Result<Option<UserRecord>, AppError> {
    let now = Utc::now().timestamp_millis();
    conn.query_row(
        "SELECT u.id, u.username, u.display_name, u.age, u.email, u.google_sub, u.avatar_hue, u.is_guest, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?1 AND s.expires_at > ?2",
        params![token_hash, now],
        map_user_row,
    )
    .optional()
    .map_err(AppError::from)
}

pub fn find_user_by_username(
    conn: &Connection,
    username: &str,
) -> Result<Option<(UserRecord, Option<String>)>, AppError> {
    conn.query_row(
        "SELECT id, username, display_name, age, email, google_sub, avatar_hue, is_guest, created_at, password_hash
         FROM users WHERE username = ?1",
        params![username],
        |row| {
            let user = map_user_row(row)?;
            let pass_hash: Option<String> = row.get(9)?;
            Ok((user, pass_hash))
        },
    )
    .optional()
    .map_err(AppError::from)
}

pub fn login_or_register_google_user(
    conn: &mut Connection,
    google_sub: &str,
    email: &str,
    name: Option<&str>,
    age_override: Option<i64>,
    current_guest_id: Option<&str>,
) -> Result<(UserRecord, Option<String>), AppError> {
    let now = Utc::now().timestamp_millis();
    let existing: Option<UserRecord> = conn
        .query_row(
            "SELECT id, username, display_name, age, email, google_sub, avatar_hue, is_guest, created_at
             FROM users WHERE google_sub = ?1 OR email = ?2 LIMIT 1",
            params![google_sub, email],
            map_user_row,
        )
        .optional()?;

    if let Some(found) = existing {
        conn.execute(
            "UPDATE users SET google_sub = COALESCE(google_sub, ?1), email = COALESCE(email, ?2), age = COALESCE(?3, age), last_seen_at = ?4 WHERE id = ?5",
            params![google_sub, email, age_override, now, found.id],
        )?;
        let merged_guest = match current_guest_id {
            Some(gid) if gid != found.id => {
                let is_g: Option<i64> = conn
                    .query_row("SELECT is_guest FROM users WHERE id = ?1", params![gid], |r| r.get(0))
                    .optional()?;
                if is_g == Some(1) {
                    let _ = merge_guest_into_user(conn, gid, &found.id);
                    Some(gid.to_string())
                } else {
                    None
                }
            }
            _ => None,
        };
        let refreshed = conn.query_row(
            "SELECT id, username, display_name, age, email, google_sub, avatar_hue, is_guest, created_at FROM users WHERE id = ?1",
            params![found.id],
            map_user_row,
        )?;
        return Ok((refreshed, merged_guest));
    }

    let fallback_name = name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(32).collect::<String>())
        .unwrap_or_else(|| email.split('@').next().unwrap_or("Player").chars().take(32).collect());

    if let Some(gid) = current_guest_id {
        let guest_row: Option<(i64, String, Option<i64>)> = conn
            .query_row(
                "SELECT is_guest, display_name, age FROM users WHERE id = ?1",
                params![gid],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        if let Some((1, cur_name, cur_age)) = guest_row {
            let final_name = if cur_name.starts_with("Guest-") {
                fallback_name
            } else {
                cur_name
            };
            let final_age = age_override.or(cur_age);
            conn.execute(
                "UPDATE users SET display_name = ?1, age = ?2, email = ?3, google_sub = ?4, is_guest = 0, last_seen_at = ?5 WHERE id = ?6",
                params![final_name, final_age, email, google_sub, now, gid],
            )?;
            let upgraded = conn.query_row(
                "SELECT id, username, display_name, age, email, google_sub, avatar_hue, is_guest, created_at FROM users WHERE id = ?1",
                params![gid],
                map_user_row,
            )?;
            return Ok((upgraded, None));
        }
    }

    let id = Uuid::new_v4().to_string();
    let avatar_hue = (rand::random::<u16>() % 360) as i64;
    conn.execute(
        "INSERT INTO users (id, username, display_name, age, email, google_sub, password_hash, avatar_hue, is_guest, created_at, last_seen_at)
         VALUES (?1, NULL, ?2, ?3, ?4, ?5, NULL, ?6, 0, ?7, ?7)",
        params![id, fallback_name, age_override, email, google_sub, avatar_hue, now],
    )?;
    let created = conn.query_row(
        "SELECT id, username, display_name, age, email, google_sub, avatar_hue, is_guest, created_at FROM users WHERE id = ?1",
        params![id],
        map_user_row,
    )?;
    Ok((created, None))
}

pub struct NewRunParams<'a> {
    pub user_id: &'a str,
    pub game_id: GameId,
    pub mode: &'a str,
    pub raw_value: f64,
    pub normalized_score: f64,
    pub percentile: f64,
    pub metadata_json: &'a str,
}

pub fn record_game_run(
    conn: &mut Connection,
    input: &NewRunParams<'_>,
) -> Result<(String, bool, Option<f64>), AppError> {
    let user_id = input.user_id;
    let game_id = input.game_id;
    let mode = input.mode;
    let raw_value = input.raw_value;
    let normalized_score = input.normalized_score;
    let percentile = input.percentile;
    let metadata_json = input.metadata_json;
    let run_id = Uuid::new_v4().to_string();
    let now = Utc::now().timestamp_millis();
    let slug = game_id.as_str();
    let higher_is_better = game_id.spec().higher_is_better;

    let tx = conn.transaction()?;

    tx.execute(
        "INSERT INTO game_runs (id, user_id, game_id, mode, raw_value, normalized_score, percentile, metadata_json, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![run_id, user_id, slug, mode, raw_value, normalized_score, percentile, metadata_json, now],
    )?;

    let existing: Option<(f64, f64, i64)> = tx
        .query_row(
            "SELECT best_raw_value, best_normalized_score, run_count FROM user_best_scores
             WHERE user_id = ?1 AND game_id = ?2",
            params![user_id, slug],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;

    let (is_pb, prev_best) = match existing {
        None => {
            tx.execute(
                "INSERT INTO user_best_scores (user_id, game_id, best_raw_value, best_normalized_score, run_count, updated_at)
                 VALUES (?1, ?2, ?3, ?4, 1, ?5)",
                params![user_id, slug, raw_value, normalized_score, now],
            )?;
            (true, None)
        }
        Some((prev_raw, prev_norm, count)) => {
            let beat = if higher_is_better {
                raw_value > prev_raw
            } else {
                raw_value < prev_raw
            };
            let new_raw = if beat { raw_value } else { prev_raw };
            let new_norm = if beat { normalized_score } else { prev_norm.max(normalized_score) };
            tx.execute(
                "UPDATE user_best_scores
                 SET best_raw_value = ?1, best_normalized_score = ?2, run_count = ?3, updated_at = ?4
                 WHERE user_id = ?5 AND game_id = ?6",
                params![new_raw, new_norm, count + 1, now, user_id, slug],
            )?;
            (beat, Some(prev_raw))
        }
    };

    tx.execute(
        "UPDATE users SET last_seen_at = ?1 WHERE id = ?2",
        params![now, user_id],
    )?;

    tx.commit()?;
    Ok((run_id, is_pb, prev_best))
}

pub fn load_user_bests(conn: &Connection, user_id: &str) -> Result<Vec<BestScoreRow>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT game_id, best_raw_value, best_normalized_score, run_count, updated_at
         FROM user_best_scores WHERE user_id = ?1",
    )?;
    let rows = stmt.query_map(params![user_id], |r| {
        let slug: String = r.get(0)?;
        Ok((
            slug,
            r.get::<_, f64>(1)?,
            r.get::<_, f64>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, i64>(4)?,
        ))
    })?;

    let mut out = Vec::new();
    for item in rows {
        let (slug, raw, norm, count, updated) = item?;
        if let Some(game_id) = GameId::parse(&slug) {
            out.push(BestScoreRow {
                game_id,
                best_raw_value: raw,
                best_normalized_score: norm,
                run_count: count,
                updated_at: updated,
            });
        }
    }
    Ok(out)
}

pub fn load_user_neuro_profile(conn: &Connection, user_id: &str) -> Result<NeuroProfile, AppError> {
    let bests = load_user_bests(conn, user_id)?;
    let mut map = HashMap::new();
    for b in bests {
        map.insert(b.game_id, b.best_normalized_score);
    }
    Ok(compute_neuro_profile(&map))
}

pub fn load_recent_runs(
    conn: &Connection,
    user_id: &str,
    limit: i64,
) -> Result<Vec<RecentRunRow>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, game_id, mode, raw_value, normalized_score, percentile, created_at
         FROM game_runs WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2",
    )?;
    let rows = stmt.query_map(params![user_id, limit], |r| {
        let slug: String = r.get(1)?;
        Ok((
            r.get::<_, String>(0)?,
            slug,
            r.get::<_, String>(2)?,
            r.get::<_, f64>(3)?,
            r.get::<_, f64>(4)?,
            r.get::<_, f64>(5)?,
            r.get::<_, i64>(6)?,
        ))
    })?;
    let mut out = Vec::new();
    for item in rows {
        let (id, slug, mode, raw_value, normalized_score, percentile, created_at) = item?;
        if let Some(game_id) = GameId::parse(&slug) {
            out.push(RecentRunRow {
                id,
                game_id,
                mode,
                raw_value,
                normalized_score,
                percentile,
                created_at,
            });
        }
    }
    Ok(out)
}

pub struct NewDailyAttemptParams<'a> {
    pub user_id: &'a str,
    pub day_utc: &'a str,
    pub total_score: f64,
    pub rank_grade: &'a str,
    pub round_scores_json: &'a str,
    pub emoji_grid: &'a str,
    pub duration_ms: i64,
}

pub fn save_daily_attempt(
    conn: &mut Connection,
    input: &NewDailyAttemptParams<'_>,
) -> Result<DailyAttemptRow, AppError> {
    let user_id = input.user_id;
    let day_utc = input.day_utc;
    let total_score = input.total_score;
    let rank_grade = input.rank_grade;
    let round_scores_json = input.round_scores_json;
    let emoji_grid = input.emoji_grid;
    let duration_ms = input.duration_ms;
    let existing: Option<String> = conn
        .query_row(
            "SELECT id FROM daily_attempts WHERE user_id = ?1 AND day_utc = ?2",
            params![user_id, day_utc],
            |r| r.get(0),
        )
        .optional()?;
    if existing.is_some() {
        return Err(AppError::conflict(
            "daily_already_completed",
            format!("You have already completed Daily Calibration for {day_utc}."),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let now = Utc::now().timestamp_millis();
    conn.execute(
        "INSERT INTO daily_attempts (id, user_id, day_utc, total_score, rank_grade, round_scores_json, emoji_grid, duration_ms, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
        params![
            id,
            user_id,
            day_utc,
            total_score,
            rank_grade,
            round_scores_json,
            emoji_grid,
            duration_ms,
            now
        ],
    )?;

    Ok(DailyAttemptRow {
        id,
        day_utc: day_utc.to_string(),
        total_score,
        rank_grade: rank_grade.to_string(),
        round_scores_json: round_scores_json.to_string(),
        emoji_grid: emoji_grid.to_string(),
        duration_ms,
        created_at: now,
    })
}

pub fn get_daily_attempt(
    conn: &Connection,
    user_id: &str,
    day_utc: &str,
) -> Result<Option<DailyAttemptRow>, AppError> {
    conn.query_row(
        "SELECT id, day_utc, total_score, rank_grade, round_scores_json, emoji_grid, duration_ms, created_at
         FROM daily_attempts WHERE user_id = ?1 AND day_utc = ?2",
        params![user_id, day_utc],
        |r| {
            Ok(DailyAttemptRow {
                id: r.get(0)?,
                day_utc: r.get(1)?,
                total_score: r.get(2)?,
                rank_grade: r.get(3)?,
                round_scores_json: r.get(4)?,
                emoji_grid: r.get(5)?,
                duration_ms: r.get(6)?,
                created_at: r.get(7)?,
            })
        },
    )
    .optional()
    .map_err(AppError::from)
}

pub fn compute_user_daily_streak(conn: &Connection, user_id: &str) -> Result<(u32, u32, usize), AppError> {
    let mut stmt = conn.prepare(
        "SELECT day_utc FROM daily_attempts WHERE user_id = ?1 ORDER BY day_utc DESC",
    )?;
    let days: Vec<NaiveDate> = stmt
        .query_map(params![user_id], |r| r.get::<_, String>(0))?
        .filter_map(|res| res.ok())
        .filter_map(|s| NaiveDate::parse_from_str(&s, "%Y-%m-%d").ok())
        .collect();

    if days.is_empty() {
        return Ok((0, 0, 0));
    }

    let total = days.len();
    let today = Utc::now().date_naive();
    let yesterday = today - chrono::Duration::days(1);

    let mut current_streak = 0_u32;
    if days[0] == today || days[0] == yesterday {
        current_streak = 1;
        for w in days.windows(2) {
            if w[0] - w[1] == chrono::Duration::days(1) {
                current_streak += 1;
            } else {
                break;
            }
        }
    }

    let mut longest = 1_u32;
    let mut run = 1_u32;
    for w in days.windows(2) {
        if w[0] - w[1] == chrono::Duration::days(1) {
            run += 1;
            longest = longest.max(run);
        } else if w[0] != w[1] {
            run = 1;
        }
    }

    Ok((current_streak, longest, total))
}

pub fn load_daily_leaderboard(
    conn: &Connection,
    day_utc: &str,
    limit: i64,
) -> Result<Vec<DailyLeaderboardEntry>, AppError> {
    let sql = format!(
        "SELECT u.display_name, u.username, u.age, u.avatar_hue, d.total_score, d.rank_grade, d.emoji_grid, d.duration_ms
         FROM daily_attempts d
         JOIN users u ON u.id = d.user_id
         WHERE d.day_utc = ?1 AND {}
         ORDER BY d.total_score DESC, d.duration_ms ASC
         LIMIT ?2",
        demo_users_not_in_sql("u.username")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![day_utc, limit], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, Option<String>>(1)?,
            r.get::<_, Option<i64>>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, f64>(4)?,
            r.get::<_, String>(5)?,
            r.get::<_, String>(6)?,
            r.get::<_, i64>(7)?,
        ))
    })?;
    let mut out = Vec::new();
    for (idx, row) in rows.enumerate() {
        let (display_name, username, age, avatar_hue, total_score, rank_grade, emoji_grid, duration_ms) =
            row?;
        out.push(DailyLeaderboardEntry {
            rank: idx + 1,
            display_name,
            username,
            age,
            avatar_hue,
            total_score,
            rank_grade,
            emoji_grid,
            duration_ms,
        });
    }
    Ok(out)
}

pub fn count_game_unique_players(conn: &Connection, game_id: GameId) -> Result<usize, AppError> {
    let sql = format!(
        "SELECT COUNT(DISTINCT b.user_id)
         FROM user_best_scores b
         JOIN users u ON u.id = b.user_id
         WHERE b.game_id = ?1 AND {}",
        demo_users_not_in_sql("u.username")
    );
    let count: i64 = conn.query_row(&sql, params![game_id.as_str()], |r| r.get(0))?;
    Ok(count.max(0) as usize)
}

pub fn load_game_leaderboard(
    conn: &Connection,
    game_id: GameId,
    limit: i64,
) -> Result<Vec<GlobalLeaderboardEntry>, AppError> {
    let spec = game_id.spec();
    let order = if spec.higher_is_better {
        "DESC"
    } else {
        "ASC"
    };
    let sql = format!(
        "SELECT u.display_name, u.username, u.age, u.avatar_hue, b.best_normalized_score, b.best_raw_value, b.run_count
         FROM user_best_scores b
         JOIN users u ON u.id = b.user_id
         WHERE b.game_id = ?1 AND {}
         ORDER BY b.best_raw_value {order}, b.updated_at ASC
         LIMIT ?2",
        demo_users_not_in_sql("u.username")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![spec.slug, limit], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, Option<String>>(1)?,
            r.get::<_, Option<i64>>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, f64>(4)?,
            r.get::<_, f64>(5)?,
            r.get::<_, i64>(6)?,
        ))
    })?;
    let mut out = Vec::new();
    for (idx, row) in rows.enumerate() {
        let (display_name, username, age, avatar_hue, score, raw_value, runs) = row?;
        let tier = human_benchmark_v2_core::scoring::rank_grade(score).to_string();
        out.push(GlobalLeaderboardEntry {
            rank: idx + 1,
            display_name,
            username,
            age,
            avatar_hue,
            score,
            raw_value,
            tier,
            runs,
        });
    }
    Ok(out)
}

pub fn load_overall_leaderboard(
    conn: &Connection,
    limit: usize,
) -> Result<Vec<GlobalLeaderboardEntry>, AppError> {
    let sql = format!(
        "SELECT u.id, u.display_name, u.username, u.age, u.avatar_hue, b.game_id, b.best_normalized_score, b.run_count
         FROM user_best_scores b
         JOIN users u ON u.id = b.user_id
         WHERE {}",
        demo_users_not_in_sql("u.username")
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<String>>(2)?,
            r.get::<_, Option<i64>>(3)?,
            r.get::<_, i64>(4)?,
            r.get::<_, String>(5)?,
            r.get::<_, f64>(6)?,
            r.get::<_, i64>(7)?,
        ))
    })?;

    struct Acc {
        display_name: String,
        username: Option<String>,
        age: Option<i64>,
        avatar_hue: i64,
        scores: HashMap<GameId, f64>,
        total_runs: i64,
    }
    let mut users_acc: HashMap<String, Acc> = HashMap::new();
    for row in rows {
        let (uid, display_name, username, age, avatar_hue, slug, norm, runs) = row?;
        if let Some(gid) = GameId::parse(&slug) {
            let entry = users_acc.entry(uid).or_insert_with(|| Acc {
                display_name,
                username,
                age,
                avatar_hue,
                scores: HashMap::new(),
                total_runs: 0,
            });
            entry.scores.insert(gid, norm);
            entry.total_runs += runs;
        }
    }

    struct RankedUserRow {
        neuro_index: u32,
        display_name: String,
        username: Option<String>,
        age: Option<i64>,
        avatar_hue: i64,
        tier: String,
        runs: i64,
        completed: usize,
    }

    let mut ranked: Vec<RankedUserRow> = users_acc
        .into_values()
        .map(|acc| {
            let prof = compute_neuro_profile(&acc.scores);
            RankedUserRow {
                neuro_index: prof.neuro_index,
                display_name: acc.display_name,
                username: acc.username,
                age: acc.age,
                avatar_hue: acc.avatar_hue,
                tier: prof.tier,
                runs: acc.total_runs,
                completed: prof.disciplines_completed,
            }
        })
        .collect();

    ranked.sort_by(|a, b| b.neuro_index.cmp(&a.neuro_index).then_with(|| b.runs.cmp(&a.runs)));
    ranked.truncate(limit);

    Ok(ranked
        .into_iter()
        .enumerate()
        .map(|(i, row)| GlobalLeaderboardEntry {
            rank: i + 1,
            display_name: row.display_name,
            username: row.username,
            age: row.age,
            avatar_hue: row.avatar_hue,
            score: row.neuro_index as f64,
            raw_value: row.completed as f64,
            tier: row.tier,
            runs: row.runs,
        })
        .collect())
}

pub fn merge_guest_into_user(
    conn: &mut Connection,
    guest_user_id: &str,
    target_user_id: &str,
) -> Result<(), AppError> {
    if guest_user_id == target_user_id {
        return Ok(());
    }
    let tx = conn.transaction()?;

    tx.execute(
        "UPDATE users SET age = COALESCE(age, (SELECT age FROM users WHERE id = ?2)) WHERE id = ?1",
        params![target_user_id, guest_user_id],
    )?;

    tx.execute(
        "UPDATE OR IGNORE poll_votes SET user_id = ?1 WHERE user_id = ?2",
        params![target_user_id, guest_user_id],
    )?;
    tx.execute(
        "DELETE FROM poll_votes WHERE user_id = ?1",
        params![guest_user_id],
    )?;

    tx.execute(
        "UPDATE game_runs SET user_id = ?1 WHERE user_id = ?2",
        params![target_user_id, guest_user_id],
    )?;

    // Move daily attempts where target hasn't already played that UTC day
    tx.execute(
        "UPDATE OR IGNORE daily_attempts SET user_id = ?1 WHERE user_id = ?2",
        params![target_user_id, guest_user_id],
    )?;
    tx.execute(
        "DELETE FROM daily_attempts WHERE user_id = ?1",
        params![guest_user_id],
    )?;

    // Recompute best scores for target from merged game_runs
    tx.execute(
        "DELETE FROM user_best_scores WHERE user_id = ?1",
        params![target_user_id],
    )?;

    let mut stmt = tx.prepare(
        "SELECT game_id, raw_value, normalized_score, created_at FROM game_runs WHERE user_id = ?1",
    )?;
    let rows: Vec<(String, f64, f64, i64)> = stmt
        .query_map(params![target_user_id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    let mut agg: HashMap<String, (f64, f64, i64, i64)> = HashMap::new();
    for (slug, raw, norm, ts) in rows {
        if let Some(gid) = GameId::parse(&slug) {
            let higher = gid.spec().higher_is_better;
            agg.entry(slug)
                .and_modify(|e| {
                    let beat = if higher { raw > e.0 } else { raw < e.0 };
                    if beat {
                        e.0 = raw;
                        e.1 = norm;
                    }
                    e.2 += 1;
                    e.3 = e.3.max(ts);
                })
                .or_insert((raw, norm, 1, ts));
        }
    }

    for (slug, (raw, norm, count, ts)) in agg {
        tx.execute(
            "INSERT INTO user_best_scores (user_id, game_id, best_raw_value, best_normalized_score, run_count, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![target_user_id, slug, raw, norm, count, ts],
        )?;
    }

    tx.execute("DELETE FROM users WHERE id = ?1 AND is_guest = 1", params![guest_user_id])?;
    tx.commit()?;
    Ok(())
}

pub fn cast_poll_vote(
    conn: &mut Connection,
    user_id: &str,
    poll_id: &str,
    option_id: &str,
    bracket: &str,
) -> Result<(), AppError> {
    let now = Utc::now().timestamp_millis();
    conn.execute(
        "INSERT INTO poll_votes (poll_id, user_id, option_id, age_bracket, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(poll_id, user_id) DO UPDATE SET
           option_id = excluded.option_id,
           age_bracket = excluded.age_bracket,
           updated_at = excluded.updated_at",
        params![poll_id, user_id, option_id, bracket, now],
    )?;
    Ok(())
}

pub fn load_user_game_history(
    conn: &Connection,
    user_id: &str,
    game_id: GameId,
    limit: i64,
) -> Result<Vec<RecentRunRow>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, game_id, mode, raw_value, normalized_score, percentile, created_at
         FROM game_runs WHERE user_id = ?1 AND game_id = ?2 ORDER BY created_at DESC LIMIT ?3",
    )?;
    let rows = stmt.query_map(params![user_id, game_id.as_str(), limit], |r| {
        Ok(RecentRunRow {
            id: r.get(0)?,
            game_id,
            mode: r.get(2)?,
            raw_value: r.get(3)?,
            normalized_score: r.get(4)?,
            percentile: r.get(5)?,
            created_at: r.get(6)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn load_game_age_stats(conn: &Connection, game_id: GameId) -> Result<Vec<GameAgeStat>, AppError> {
    let sql = format!(
        "SELECT u.age, r.raw_value, r.normalized_score
         FROM game_runs r
         JOIN users u ON u.id = r.user_id
         WHERE r.game_id = ?1 AND u.age IS NOT NULL AND {}",
        demo_users_not_in_sql("u.username")
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut buckets: HashMap<&'static str, (i64, f64, f64)> = HashMap::new();
    let rows = stmt.query_map(params![game_id.as_str()], |r| {
        Ok((r.get::<_, Option<i64>>(0)?, r.get::<_, f64>(1)?, r.get::<_, f64>(2)?))
    })?;
    for row in rows {
        let (age, raw, norm) = row?;
        let br = age_bracket(age);
        buckets
            .entry(br)
            .and_modify(|e| {
                e.0 += 1;
                e.1 += raw;
                e.2 += norm;
            })
            .or_insert((1, raw, norm));
    }

    let order = ["<18", "18-24", "25-34", "35-44", "45+"];
    Ok(order
        .iter()
        .filter_map(|&br| {
            buckets.get(br).map(|&(runs, raw_sum, norm_sum)| GameAgeStat {
                bracket: br.to_string(),
                runs,
                avg_raw_value: ((raw_sum / runs as f64) * 10.0).round() / 10.0,
                avg_score: ((norm_sum / runs as f64) * 10.0).round() / 10.0,
            })
        })
        .collect())
}

pub fn load_community_snapshot(
    conn: &Connection,
    user_id: Option<&str>,
) -> Result<CommunitySnapshot, AppError> {
    let not_demo = demo_users_not_in_sql("username");
    let not_demo_u = demo_users_not_in_sql("u.username");
    let total_players: i64 = conn.query_row(
        &format!(
            "SELECT COUNT(*) FROM users WHERE ({not_demo}) AND (is_guest = 0 OR age IS NOT NULL OR EXISTS (SELECT 1 FROM game_runs g WHERE g.user_id = users.id))"
        ),
        [],
        |r| r.get(0),
    )?;
    let total_runs: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM game_runs r JOIN users u ON u.id = r.user_id WHERE {not_demo_u}"),
        [],
        |r| r.get(0),
    )?;
    let total_daily_entries: i64 = conn.query_row(
        &format!("SELECT COUNT(*) FROM daily_attempts d JOIN users u ON u.id = d.user_id WHERE {not_demo_u}"),
        [],
        |r| r.get(0),
    )?;

    let leaderboard = load_overall_leaderboard(conn, 100)?;
    let avg_neuro_index = if leaderboard.is_empty() {
        0.0
    } else {
        let sum: f64 = leaderboard.iter().map(|e| e.score).sum();
        (sum / leaderboard.len() as f64).round()
    };

    // Poll breakdown (real players only)
    let mut vote_counts: HashMap<String, i64> = HashMap::new();
    let poll_sql = format!(
        "SELECT p.option_id, COUNT(*) FROM poll_votes p JOIN users u ON u.id = p.user_id WHERE p.poll_id = ?1 AND {not_demo_u} GROUP BY p.option_id"
    );
    let mut stmt = conn.prepare(&poll_sql)?;
    let vrows = stmt.query_map(params![POLL_ID_MAIN], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
    })?;
    let mut total_votes = 0_i64;
    for r in vrows {
        let (opt, cnt) = r?;
        total_votes += cnt;
        vote_counts.insert(opt, cnt);
    }
    drop(stmt);

    let user_vote: Option<String> = match user_id {
        Some(uid) => conn
            .query_row(
                "SELECT option_id FROM poll_votes WHERE poll_id = ?1 AND user_id = ?2",
                params![POLL_ID_MAIN, uid],
                |r| r.get(0),
            )
            .optional()?,
        None => None,
    };

    let options = POLL_OPTIONS
        .iter()
        .map(|&(id, label)| {
            let votes = *vote_counts.get(id).unwrap_or(&0);
            let pct = if total_votes > 0 {
                ((votes as f64 / total_votes as f64) * 1000.0).round() / 10.0
            } else {
                0.0
            };
            PollOptionStat {
                id: id.to_string(),
                label: label.to_string(),
                votes,
                pct,
            }
        })
        .collect();

    let poll = CommunityPoll {
        poll_id: POLL_ID_MAIN.to_string(),
        question: "Which benchmark pushes your brain the hardest?".to_string(),
        total_votes,
        user_vote,
        options,
    };

    // Age bracket population breakdown
    struct BrAcc {
        players: i64,
        runs: i64,
        score_sum: f64,
        rx_sum: f64,
        rx_cnt: i64,
    }
    let mut br_map: HashMap<&'static str, BrAcc> = HashMap::new();
    let age_sql = format!("SELECT age FROM users WHERE age IS NOT NULL AND {not_demo}");
    let mut p_stmt = conn.prepare(&age_sql)?;
    let ages = p_stmt.query_map([], |r| r.get::<_, i64>(0))?;
    for a in ages.flatten() {
        let br = age_bracket(Some(a));
        br_map
            .entry(br)
            .and_modify(|e| e.players += 1)
            .or_insert(BrAcc {
                players: 1,
                runs: 0,
                score_sum: 0.0,
                rx_sum: 0.0,
                rx_cnt: 0,
            });
    }
    drop(p_stmt);

    let r_sql = format!(
        "SELECT u.age, r.game_id, r.raw_value, r.normalized_score
         FROM game_runs r
         JOIN users u ON u.id = r.user_id
         WHERE u.age IS NOT NULL AND {not_demo_u}"
    );
    let mut r_stmt = conn.prepare(&r_sql)?;
    let r_rows = r_stmt.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, f64>(2)?,
            r.get::<_, f64>(3)?,
        ))
    })?;
    for row in r_rows {
        let (age, slug, raw, norm) = row?;
        let br = age_bracket(Some(age));
        let entry = br_map.entry(br).or_insert(BrAcc {
            players: 0,
            runs: 0,
            score_sum: 0.0,
            rx_sum: 0.0,
            rx_cnt: 0,
        });
        entry.runs += 1;
        entry.score_sum += norm;
        if slug == "reaction_time" {
            entry.rx_sum += raw;
            entry.rx_cnt += 1;
        }
    }
    drop(r_stmt);

    let age_brackets = ["<18", "18-24", "25-34", "35-44", "45+"]
        .iter()
        .map(|&br| {
            if let Some(acc) = br_map.get(br) {
                AgeBracketStat {
                    bracket: br.to_string(),
                    players: acc.players,
                    total_runs: acc.runs,
                    avg_score: if acc.runs > 0 {
                        ((acc.score_sum / acc.runs as f64) * 10.0).round() / 10.0
                    } else {
                        0.0
                    },
                    avg_reaction_ms: if acc.rx_cnt > 0 {
                        Some((acc.rx_sum / acc.rx_cnt as f64).round())
                    } else {
                        None
                    },
                }
            } else {
                AgeBracketStat {
                    bracket: br.to_string(),
                    players: 0,
                    total_runs: 0,
                    avg_score: 0.0,
                    avg_reaction_ms: None,
                }
            }
        })
        .collect();

    // Latest runs feed across real community players
    let feed_sql = format!(
        "SELECT r.id, u.display_name, u.age, u.avatar_hue, r.game_id, r.raw_value, r.normalized_score, r.percentile, r.created_at
         FROM game_runs r
         JOIN users u ON u.id = r.user_id
         WHERE {not_demo_u}
         ORDER BY r.created_at DESC
         LIMIT 12"
    );
    let mut feed_stmt = conn.prepare(&feed_sql)?;
    let feed_rows = feed_stmt.query_map([], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, Option<i64>>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, String>(4)?,
            r.get::<_, f64>(5)?,
            r.get::<_, f64>(6)?,
            r.get::<_, f64>(7)?,
            r.get::<_, i64>(8)?,
        ))
    })?;
    let mut recent_runs = Vec::new();
    for item in feed_rows {
        let (run_id, player, age, avatar_hue, slug, raw_value, normalized_score, percentile, created_at) =
            item?;
        if let Some(game_id) = GameId::parse(&slug) {
            let spec = game_id.spec();
            recent_runs.push(CommunityRunFeedItem {
                run_id,
                player,
                age,
                avatar_hue,
                game_id,
                game_name: spec.short_name.to_string(),
                raw_value,
                unit: spec.unit.to_string(),
                normalized_score,
                percentile,
                created_at,
            });
        }
    }

    Ok(CommunitySnapshot {
        summary: CommunitySummary {
            total_players,
            total_runs,
            total_daily_entries,
            avg_neuro_index,
        },
        poll,
        age_brackets,
        recent_runs,
    })
}

pub fn remote_upsert_user_stmts(conn: &Connection, user_id: &str) -> Result<Vec<RemoteStmt>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, username, display_name, age, email, google_sub, password_hash, avatar_hue, is_guest, created_at, last_seen_at
         FROM users WHERE id = ?1",
    )?;
    let row = stmt
        .query_row(params![user_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<i64>>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, i64>(7)?,
                r.get::<_, i64>(8)?,
                r.get::<_, i64>(9)?,
                r.get::<_, i64>(10)?,
            ))
        })
        .optional()?;
    let Some((id, username, display_name, age, email, google_sub, password_hash, avatar_hue, is_guest, created_at, last_seen_at)) = row else {
        return Ok(Vec::new());
    };
    Ok(vec![RemoteStmt::new(
        "INSERT INTO users (id, username, display_name, age, email, google_sub, password_hash, avatar_hue, is_guest, created_at, last_seen_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(id) DO UPDATE SET
           username = excluded.username,
           display_name = excluded.display_name,
           age = excluded.age,
           email = excluded.email,
           google_sub = excluded.google_sub,
           password_hash = excluded.password_hash,
           is_guest = excluded.is_guest,
           last_seen_at = excluded.last_seen_at",
        vec![
            HranaArg::text(id),
            HranaArg::opt_text(username.as_deref()),
            HranaArg::text(display_name),
            HranaArg::opt_int(age),
            HranaArg::opt_text(email.as_deref()),
            HranaArg::opt_text(google_sub.as_deref()),
            HranaArg::opt_text(password_hash.as_deref()),
            HranaArg::int(avatar_hue),
            HranaArg::int(is_guest),
            HranaArg::int(created_at),
            HranaArg::int(last_seen_at),
        ],
    )])
}

pub fn remote_upsert_session_stmt(conn: &Connection, token_hash: &str) -> Result<Vec<RemoteStmt>, AppError> {
    let row = conn
        .query_row(
            "SELECT token_hash, user_id, expires_at, created_at FROM sessions WHERE token_hash = ?1",
            params![token_hash],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?, r.get::<_, i64>(3)?)),
        )
        .optional()?;
    let Some((th, uid, exp, cat)) = row else {
        return Ok(Vec::new());
    };
    Ok(vec![RemoteStmt::new(
        "INSERT OR REPLACE INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)",
        vec![HranaArg::text(th), HranaArg::text(uid), HranaArg::int(exp), HranaArg::int(cat)],
    )])
}

pub fn remote_upsert_run_stmts(conn: &Connection, run_id: &str, user_id: &str, game_id: GameId) -> Result<Vec<RemoteStmt>, AppError> {
    let mut out = remote_upsert_user_stmts(conn, user_id)?;
    if let Some((id, uid, slug, mode, raw, norm, pct, meta, cat)) = conn
        .query_row(
            "SELECT id, user_id, game_id, mode, raw_value, normalized_score, percentile, metadata_json, created_at FROM game_runs WHERE id = ?1",
            params![run_id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, f64>(4)?, r.get::<_, f64>(5)?, r.get::<_, f64>(6)?, r.get::<_, String>(7)?, r.get::<_, i64>(8)?)),
        )
        .optional()?
    {
        out.push(RemoteStmt::new(
            "INSERT OR REPLACE INTO game_runs (id, user_id, game_id, mode, raw_value, normalized_score, percentile, metadata_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            vec![HranaArg::text(id), HranaArg::text(uid), HranaArg::text(slug), HranaArg::text(mode), HranaArg::float(raw), HranaArg::float(norm), HranaArg::float(pct), HranaArg::text(meta), HranaArg::int(cat)],
        ));
    }
    if let Some((uid, slug, braw, bnorm, cnt, upd)) = conn
        .query_row(
            "SELECT user_id, game_id, best_raw_value, best_normalized_score, run_count, updated_at FROM user_best_scores WHERE user_id = ?1 AND game_id = ?2",
            params![user_id, game_id.as_str()],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, f64>(2)?, r.get::<_, f64>(3)?, r.get::<_, i64>(4)?, r.get::<_, i64>(5)?)),
        )
        .optional()?
    {
        out.push(RemoteStmt::new(
            "INSERT OR REPLACE INTO user_best_scores (user_id, game_id, best_raw_value, best_normalized_score, run_count, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            vec![HranaArg::text(uid), HranaArg::text(slug), HranaArg::float(braw), HranaArg::float(bnorm), HranaArg::int(cnt), HranaArg::int(upd)],
        ));
    }
    Ok(out)
}

pub fn remote_upsert_daily_stmts(conn: &Connection, daily_id: &str, user_id: &str) -> Result<Vec<RemoteStmt>, AppError> {
    let mut out = remote_upsert_user_stmts(conn, user_id)?;
    if let Some((id, uid, day, total, grade, rounds, emoji, dur, cat)) = conn
        .query_row(
            "SELECT id, user_id, day_utc, total_score, rank_grade, round_scores_json, emoji_grid, duration_ms, created_at FROM daily_attempts WHERE id = ?1",
            params![daily_id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, f64>(3)?, r.get::<_, String>(4)?, r.get::<_, String>(5)?, r.get::<_, String>(6)?, r.get::<_, i64>(7)?, r.get::<_, i64>(8)?)),
        )
        .optional()?
    {
        out.push(RemoteStmt::new(
            "INSERT OR REPLACE INTO daily_attempts (id, user_id, day_utc, total_score, rank_grade, round_scores_json, emoji_grid, duration_ms, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            vec![HranaArg::text(id), HranaArg::text(uid), HranaArg::text(day), HranaArg::float(total), HranaArg::text(grade), HranaArg::text(rounds), HranaArg::text(emoji), HranaArg::int(dur), HranaArg::int(cat)],
        ));
    }
    Ok(out)
}

pub fn remote_upsert_poll_stmts(conn: &Connection, poll_id: &str, user_id: &str) -> Result<Vec<RemoteStmt>, AppError> {
    let mut out = remote_upsert_user_stmts(conn, user_id)?;
    if let Some((pid, uid, opt, br, upd)) = conn
        .query_row(
            "SELECT poll_id, user_id, option_id, age_bracket, updated_at FROM poll_votes WHERE poll_id = ?1 AND user_id = ?2",
            params![poll_id, user_id],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, i64>(4)?)),
        )
        .optional()?
    {
        out.push(RemoteStmt::new(
            "INSERT OR REPLACE INTO poll_votes (poll_id, user_id, option_id, age_bracket, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            vec![HranaArg::text(pid), HranaArg::text(uid), HranaArg::text(opt), HranaArg::text(br), HranaArg::int(upd)],
        ));
    }
    Ok(out)
}

pub fn remote_merge_user_stmts(conn: &Connection, target_id: &str, guest_id: &str) -> Result<Vec<RemoteStmt>, AppError> {
    let mut out = remote_upsert_user_stmts(conn, target_id)?;
    out.push(RemoteStmt::new(
        "UPDATE OR IGNORE poll_votes SET user_id = ?1 WHERE user_id = ?2",
        vec![HranaArg::text(target_id), HranaArg::text(guest_id)],
    ));
    out.push(RemoteStmt::new(
        "DELETE FROM poll_votes WHERE user_id = ?1",
        vec![HranaArg::text(guest_id)],
    ));
    out.push(RemoteStmt::new(
        "UPDATE game_runs SET user_id = ?1 WHERE user_id = ?2",
        vec![HranaArg::text(target_id), HranaArg::text(guest_id)],
    ));
    out.push(RemoteStmt::new(
        "UPDATE OR IGNORE daily_attempts SET user_id = ?1 WHERE user_id = ?2",
        vec![HranaArg::text(target_id), HranaArg::text(guest_id)],
    ));
    out.push(RemoteStmt::new(
        "DELETE FROM daily_attempts WHERE user_id = ?1",
        vec![HranaArg::text(guest_id)],
    ));
    out.push(RemoteStmt::new(
        "DELETE FROM user_best_scores WHERE user_id = ?1",
        vec![HranaArg::text(target_id)],
    ));
    let mut stmt = conn.prepare(
        "SELECT game_id, best_raw_value, best_normalized_score, run_count, updated_at FROM user_best_scores WHERE user_id = ?1",
    )?;
    let bests = stmt.query_map(params![target_id], |r| {
        Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?, r.get::<_, f64>(2)?, r.get::<_, i64>(3)?, r.get::<_, i64>(4)?))
    })?;
    for b in bests.flatten() {
        out.push(RemoteStmt::new(
            "INSERT OR REPLACE INTO user_best_scores (user_id, game_id, best_raw_value, best_normalized_score, run_count, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            vec![HranaArg::text(target_id), HranaArg::text(b.0), HranaArg::float(b.1), HranaArg::float(b.2), HranaArg::int(b.3), HranaArg::int(b.4)],
        ));
    }
    out.push(RemoteStmt::new(
        "DELETE FROM users WHERE id = ?1 AND is_guest = 1",
        vec![HranaArg::text(guest_id)],
    ));
    Ok(out)
}

pub async fn ensure_remote_schema(turso: &TursoClient) -> Result<(), String> {
    let stmts = vec![
        RemoteStmt::new(
            "CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT UNIQUE COLLATE NOCASE,
                display_name TEXT NOT NULL,
                age INTEGER,
                email TEXT UNIQUE COLLATE NOCASE,
                google_sub TEXT UNIQUE,
                password_hash TEXT,
                avatar_hue INTEGER NOT NULL,
                is_guest INTEGER NOT NULL DEFAULT 1,
                created_at INTEGER NOT NULL,
                last_seen_at INTEGER NOT NULL
            )",
            Vec::new(),
        ),
        RemoteStmt::new(
            "CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                expires_at INTEGER NOT NULL,
                created_at INTEGER NOT NULL
            )",
            Vec::new(),
        ),
        RemoteStmt::new(
            "CREATE TABLE IF NOT EXISTS game_runs (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                game_id TEXT NOT NULL,
                mode TEXT NOT NULL,
                raw_value REAL NOT NULL,
                normalized_score REAL NOT NULL,
                percentile REAL NOT NULL,
                metadata_json TEXT NOT NULL,
                created_at INTEGER NOT NULL
            )",
            Vec::new(),
        ),
        RemoteStmt::new(
            "CREATE TABLE IF NOT EXISTS user_best_scores (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                game_id TEXT NOT NULL,
                best_raw_value REAL NOT NULL,
                best_normalized_score REAL NOT NULL,
                run_count INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (user_id, game_id)
            )",
            Vec::new(),
        ),
        RemoteStmt::new(
            "CREATE TABLE IF NOT EXISTS daily_attempts (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                day_utc TEXT NOT NULL,
                total_score REAL NOT NULL,
                rank_grade TEXT NOT NULL,
                round_scores_json TEXT NOT NULL,
                emoji_grid TEXT NOT NULL,
                duration_ms INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                UNIQUE(user_id, day_utc)
            )",
            Vec::new(),
        ),
        RemoteStmt::new(
            "CREATE TABLE IF NOT EXISTS poll_votes (
                poll_id TEXT NOT NULL,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                option_id TEXT NOT NULL,
                age_bracket TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (poll_id, user_id)
            )",
            Vec::new(),
        ),
        RemoteStmt::new(
            "CREATE TABLE IF NOT EXISTS page_views (
                id TEXT PRIMARY KEY,
                visitor_id TEXT NOT NULL,
                user_id TEXT,
                path TEXT NOT NULL,
                referrer TEXT,
                user_agent TEXT,
                is_bot INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            )",
            Vec::new(),
        ),
    ];
    turso.execute_batch(stmts).await?;
    turso.execute_ignore_alter("ALTER TABLE users ADD COLUMN email TEXT").await;
    turso.execute_ignore_alter("ALTER TABLE users ADD COLUMN google_sub TEXT").await;
    Ok(())
}

pub async fn hydrate_local_from_turso(turso: &TursoClient, db: &DbPool) -> Result<bool, String> {
    let count_res = turso.query_one("SELECT COUNT(*) FROM users", Vec::new()).await?;
    let count = count_res
        .rows
        .first()
        .and_then(|r| r.first())
        .and_then(|c| c.as_i64())
        .unwrap_or(0);
    if count == 0 {
        return Ok(false);
    }

    let queries = vec![
        RemoteStmt::new(
            "SELECT id, username, display_name, age, email, google_sub, password_hash, avatar_hue, is_guest, created_at, last_seen_at FROM users",
            Vec::new(),
        ),
        RemoteStmt::new("SELECT token_hash, user_id, expires_at, created_at FROM sessions", Vec::new()),
        RemoteStmt::new(
            "SELECT id, user_id, game_id, mode, raw_value, normalized_score, percentile, metadata_json, created_at FROM game_runs",
            Vec::new(),
        ),
        RemoteStmt::new(
            "SELECT user_id, game_id, best_raw_value, best_normalized_score, run_count, updated_at FROM user_best_scores",
            Vec::new(),
        ),
        RemoteStmt::new(
            "SELECT id, user_id, day_utc, total_score, rank_grade, round_scores_json, emoji_grid, duration_ms, created_at FROM daily_attempts",
            Vec::new(),
        ),
        RemoteStmt::new("SELECT poll_id, user_id, option_id, age_bracket, updated_at FROM poll_votes", Vec::new()),
        RemoteStmt::new(
            "SELECT id, visitor_id, user_id, path, referrer, user_agent, is_bot, created_at FROM page_views ORDER BY created_at DESC LIMIT 5000",
            Vec::new(),
        ),
    ];
    let results = turso.execute_batch(queries).await?;
    let users_rows = results.first().and_then(|x| x.as_ref()).map(|q| q.rows.clone()).unwrap_or_default();
    let sess_rows = results.get(1).and_then(|x| x.as_ref()).map(|q| q.rows.clone()).unwrap_or_default();
    let run_rows = results.get(2).and_then(|x| x.as_ref()).map(|q| q.rows.clone()).unwrap_or_default();
    let best_rows = results.get(3).and_then(|x| x.as_ref()).map(|q| q.rows.clone()).unwrap_or_default();
    let daily_rows = results.get(4).and_then(|x| x.as_ref()).map(|q| q.rows.clone()).unwrap_or_default();
    let poll_rows = results.get(5).and_then(|x| x.as_ref()).map(|q| q.rows.clone()).unwrap_or_default();
    let view_rows = results.get(6).and_then(|x| x.as_ref()).map(|q| q.rows.clone()).unwrap_or_default();

    db.with_writer(|conn| {
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM page_views", [])?;
        tx.execute("DELETE FROM poll_votes", [])?;
        tx.execute("DELETE FROM daily_attempts", [])?;
        tx.execute("DELETE FROM user_best_scores", [])?;
        tx.execute("DELETE FROM game_runs", [])?;
        tx.execute("DELETE FROM sessions", [])?;
        tx.execute("DELETE FROM users", [])?;

        for r in users_rows {
            if r.len() < 11 { continue; }
            tx.execute(
                "INSERT INTO users (id, username, display_name, age, email, google_sub, password_hash, avatar_hue, is_guest, created_at, last_seen_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![
                    r[0].as_str().unwrap_or_default(),
                    r[1].as_str(),
                    r[2].as_str().unwrap_or_default(),
                    r[3].as_i64(),
                    r[4].as_str(),
                    r[5].as_str(),
                    r[6].as_str(),
                    r[7].as_i64().unwrap_or(180),
                    r[8].as_i64().unwrap_or(1),
                    r[9].as_i64().unwrap_or(0),
                    r[10].as_i64().unwrap_or(0),
                ],
            )?;
        }
        for r in sess_rows {
            if r.len() < 4 { continue; }
            tx.execute(
                "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![
                    r[0].as_str().unwrap_or_default(),
                    r[1].as_str().unwrap_or_default(),
                    r[2].as_i64().unwrap_or(0),
                    r[3].as_i64().unwrap_or(0),
                ],
            )?;
        }
        for r in run_rows {
            if r.len() < 9 { continue; }
            tx.execute(
                "INSERT INTO game_runs (id, user_id, game_id, mode, raw_value, normalized_score, percentile, metadata_json, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    r[0].as_str().unwrap_or_default(),
                    r[1].as_str().unwrap_or_default(),
                    r[2].as_str().unwrap_or_default(),
                    r[3].as_str().unwrap_or_else(|| "ranked".to_string()),
                    r[4].as_f64().unwrap_or(0.0),
                    r[5].as_f64().unwrap_or(0.0),
                    r[6].as_f64().unwrap_or(50.0),
                    r[7].as_str().unwrap_or_else(|| "{}".to_string()),
                    r[8].as_i64().unwrap_or(0),
                ],
            )?;
        }
        for r in best_rows {
            if r.len() < 6 { continue; }
            tx.execute(
                "INSERT INTO user_best_scores (user_id, game_id, best_raw_value, best_normalized_score, run_count, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    r[0].as_str().unwrap_or_default(),
                    r[1].as_str().unwrap_or_default(),
                    r[2].as_f64().unwrap_or(0.0),
                    r[3].as_f64().unwrap_or(0.0),
                    r[4].as_i64().unwrap_or(1),
                    r[5].as_i64().unwrap_or(0),
                ],
            )?;
        }
        for r in daily_rows {
            if r.len() < 9 { continue; }
            tx.execute(
                "INSERT INTO daily_attempts (id, user_id, day_utc, total_score, rank_grade, round_scores_json, emoji_grid, duration_ms, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    r[0].as_str().unwrap_or_default(),
                    r[1].as_str().unwrap_or_default(),
                    r[2].as_str().unwrap_or_default(),
                    r[3].as_f64().unwrap_or(0.0),
                    r[4].as_str().unwrap_or_default(),
                    r[5].as_str().unwrap_or_else(|| "[]".to_string()),
                    r[6].as_str().unwrap_or_default(),
                    r[7].as_i64().unwrap_or(0),
                    r[8].as_i64().unwrap_or(0),
                ],
            )?;
        }
        for r in poll_rows {
            if r.len() < 5 { continue; }
            tx.execute(
                "INSERT INTO poll_votes (poll_id, user_id, option_id, age_bracket, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    r[0].as_str().unwrap_or_default(),
                    r[1].as_str().unwrap_or_default(),
                    r[2].as_str().unwrap_or_default(),
                    r[3].as_str().unwrap_or_else(|| "Unknown".to_string()),
                    r[4].as_i64().unwrap_or(0),
                ],
            )?;
        }
        for r in view_rows {
            if r.len() < 8 { continue; }
            tx.execute(
                "INSERT INTO page_views (id, visitor_id, user_id, path, referrer, user_agent, is_bot, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    r[0].as_str().unwrap_or_default(),
                    r[1].as_str().unwrap_or_default(),
                    r[2].as_str(),
                    r[3].as_str().unwrap_or_else(|| "/".to_string()),
                    r[4].as_str(),
                    r[5].as_str(),
                    r[6].as_i64().unwrap_or(0),
                    r[7].as_i64().unwrap_or(0),
                ],
            )?;
        }
        tx.commit()?;
        Ok(())
    })
    .map_err(|e| format!("Local hydration failed: {e:?}"))?;

    Ok(true)
}

pub async fn push_all_local_to_turso(turso: &TursoClient, db: &DbPool) -> Result<(), String> {
    let stmts: Vec<RemoteStmt> = db
        .with_reader(|conn| {
            let mut list = Vec::new();
            let mut u_stmt = conn.prepare(
                "SELECT id, username, display_name, age, email, google_sub, password_hash, avatar_hue, is_guest, created_at, last_seen_at FROM users",
            )?;
            let u_rows = u_stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, String>(2)?,
                    r.get::<_, Option<i64>>(3)?, r.get::<_, Option<String>>(4)?, r.get::<_, Option<String>>(5)?,
                    r.get::<_, Option<String>>(6)?, r.get::<_, i64>(7)?, r.get::<_, i64>(8)?,
                    r.get::<_, i64>(9)?, r.get::<_, i64>(10)?,
                ))
            })?;
            for r in u_rows.flatten() {
                list.push(RemoteStmt::new(
                    "INSERT OR REPLACE INTO users (id, username, display_name, age, email, google_sub, password_hash, avatar_hue, is_guest, created_at, last_seen_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                    vec![
                        HranaArg::text(r.0), HranaArg::opt_text(r.1.as_deref()), HranaArg::text(r.2),
                        HranaArg::opt_int(r.3), HranaArg::opt_text(r.4.as_deref()), HranaArg::opt_text(r.5.as_deref()),
                        HranaArg::opt_text(r.6.as_deref()), HranaArg::int(r.7), HranaArg::int(r.8),
                        HranaArg::int(r.9), HranaArg::int(r.10),
                    ],
                ));
            }

            let mut r_stmt = conn.prepare(
                "SELECT id, user_id, game_id, mode, raw_value, normalized_score, percentile, metadata_json, created_at FROM game_runs",
            )?;
            let r_rows = r_stmt.query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, f64>(4)?, r.get::<_, f64>(5)?, r.get::<_, f64>(6)?, r.get::<_, String>(7)?, r.get::<_, i64>(8)?))
            })?;
            for r in r_rows.flatten() {
                list.push(RemoteStmt::new(
                    "INSERT OR REPLACE INTO game_runs (id, user_id, game_id, mode, raw_value, normalized_score, percentile, metadata_json, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                    vec![HranaArg::text(r.0), HranaArg::text(r.1), HranaArg::text(r.2), HranaArg::text(r.3), HranaArg::float(r.4), HranaArg::float(r.5), HranaArg::float(r.6), HranaArg::text(r.7), HranaArg::int(r.8)],
                ));
            }

            let mut b_stmt = conn.prepare(
                "SELECT user_id, game_id, best_raw_value, best_normalized_score, run_count, updated_at FROM user_best_scores",
            )?;
            let b_rows = b_stmt.query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, f64>(2)?, r.get::<_, f64>(3)?, r.get::<_, i64>(4)?, r.get::<_, i64>(5)?))
            })?;
            for r in b_rows.flatten() {
                list.push(RemoteStmt::new(
                    "INSERT OR REPLACE INTO user_best_scores (user_id, game_id, best_raw_value, best_normalized_score, run_count, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    vec![HranaArg::text(r.0), HranaArg::text(r.1), HranaArg::float(r.2), HranaArg::float(r.3), HranaArg::int(r.4), HranaArg::int(r.5)],
                ));
            }

            let mut d_stmt = conn.prepare(
                "SELECT id, user_id, day_utc, total_score, rank_grade, round_scores_json, emoji_grid, duration_ms, created_at FROM daily_attempts",
            )?;
            let d_rows = d_stmt.query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, f64>(3)?, r.get::<_, String>(4)?, r.get::<_, String>(5)?, r.get::<_, String>(6)?, r.get::<_, i64>(7)?, r.get::<_, i64>(8)?))
            })?;
            for r in d_rows.flatten() {
                list.push(RemoteStmt::new(
                    "INSERT OR REPLACE INTO daily_attempts (id, user_id, day_utc, total_score, rank_grade, round_scores_json, emoji_grid, duration_ms, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                    vec![HranaArg::text(r.0), HranaArg::text(r.1), HranaArg::text(r.2), HranaArg::float(r.3), HranaArg::text(r.4), HranaArg::text(r.5), HranaArg::text(r.6), HranaArg::int(r.7), HranaArg::int(r.8)],
                ));
            }

            let mut p_stmt = conn.prepare("SELECT poll_id, user_id, option_id, age_bracket, updated_at FROM poll_votes")?;
            let p_rows = p_stmt.query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?, r.get::<_, i64>(4)?))
            })?;
            for r in p_rows.flatten() {
                list.push(RemoteStmt::new(
                    "INSERT OR REPLACE INTO poll_votes (poll_id, user_id, option_id, age_bracket, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)",
                    vec![HranaArg::text(r.0), HranaArg::text(r.1), HranaArg::text(r.2), HranaArg::text(r.3), HranaArg::int(r.4)],
                ));
            }

            let mut v_stmt = conn.prepare(
                "SELECT id, visitor_id, user_id, path, referrer, user_agent, is_bot, created_at FROM page_views",
            )?;
            let v_rows = v_stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?,
                    r.get::<_, String>(3)?, r.get::<_, Option<String>>(4)?, r.get::<_, Option<String>>(5)?,
                    r.get::<_, i64>(6)?, r.get::<_, i64>(7)?,
                ))
            })?;
            for r in v_rows.flatten() {
                list.push(RemoteStmt::new(
                    "INSERT OR REPLACE INTO page_views (id, visitor_id, user_id, path, referrer, user_agent, is_bot, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    vec![
                        HranaArg::text(r.0), HranaArg::text(r.1), HranaArg::opt_text(r.2.as_deref()),
                        HranaArg::text(r.3), HranaArg::opt_text(r.4.as_deref()), HranaArg::opt_text(r.5.as_deref()),
                        HranaArg::int(r.6), HranaArg::int(r.7),
                    ],
                ));
            }

            Ok(list)
        })
        .map_err(|e| format!("Failed exporting local DB for Turso seed: {e:?}"))?;

    for chunk in stmts.chunks(80) {
        turso.execute_batch(chunk.to_vec()).await?;
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminSummary {
    pub unique_visitors: i64,
    pub unique_visitors_24h: i64,
    pub total_page_views: i64,
    pub page_views_24h: i64,
    pub bot_page_views: i64,
    pub total_players: i64,
    pub real_players: i64,
    pub demo_players_in_db: i64,
    pub real_named_players: i64,
    pub real_registered_players: i64,
    pub total_runs: i64,
    pub real_runs: i64,
    pub total_daily_entries: i64,
    pub real_daily_entries: i64,
    pub total_poll_votes: i64,
    pub active_ws: usize,
    pub uptime_sec: i64,
    pub storage_mode: &'static str,
    pub turso_enabled: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminDailyPoint {
    pub day: String,
    pub page_views: i64,
    pub unique_visitors: i64,
    pub real_runs: i64,
    pub new_players: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminPathStat {
    pub path: String,
    pub views: i64,
    pub unique_visitors: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminReferrerStat {
    pub referrer: String,
    pub views: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminGameStat {
    pub game_id: String,
    pub game_name: String,
    pub total_runs: i64,
    pub real_runs: i64,
    pub unique_players: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminPlayerRow {
    pub id: String,
    pub display_name: String,
    pub username: Option<String>,
    pub email: Option<String>,
    pub age: Option<i64>,
    pub bracket: String,
    pub avatar_hue: i64,
    pub account_type: String,
    pub is_demo: bool,
    pub runs: i64,
    pub daily_entries: i64,
    pub neuro_index: u32,
    pub tier: String,
    pub created_at: i64,
    pub last_seen_at: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminActivityItem {
    pub kind: String,
    pub actor: String,
    pub detail: String,
    pub meta: String,
    pub timestamp_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct AdminOverview {
    pub generated_at_ms: i64,
    pub summary: AdminSummary,
    pub daily_traffic: Vec<AdminDailyPoint>,
    pub top_paths: Vec<AdminPathStat>,
    pub top_referrers: Vec<AdminReferrerStat>,
    pub game_stats: Vec<AdminGameStat>,
    pub players: Vec<AdminPlayerRow>,
    pub recent_activity: Vec<AdminActivityItem>,
}

pub struct NewPageViewParams<'a> {
    pub visitor_id: &'a str,
    pub user_id: Option<&'a str>,
    pub path: &'a str,
    pub referrer: Option<&'a str>,
    pub user_agent: Option<&'a str>,
    pub is_bot: bool,
}

pub fn record_page_view(
    conn: &mut Connection,
    input: &NewPageViewParams<'_>,
) -> Result<String, AppError> {
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().timestamp_millis();
    conn.execute(
        "INSERT INTO page_views (id, visitor_id, user_id, path, referrer, user_agent, is_bot, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        params![
            id,
            input.visitor_id,
            input.user_id,
            input.path,
            input.referrer,
            input.user_agent,
            if input.is_bot { 1_i64 } else { 0_i64 },
            now,
        ],
    )?;
    Ok(id)
}

pub fn remote_insert_page_view_stmt(conn: &Connection, id: &str) -> Result<Vec<RemoteStmt>, AppError> {
    let row = conn
        .query_row(
            "SELECT id, visitor_id, user_id, path, referrer, user_agent, is_bot, created_at
             FROM page_views WHERE id = ?1",
            params![id],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<String>>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, Option<String>>(4)?,
                    r.get::<_, Option<String>>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, i64>(7)?,
                ))
            },
        )
        .optional()?;
    let Some(r) = row else {
        return Ok(Vec::new());
    };
    Ok(vec![RemoteStmt::new(
        "INSERT OR REPLACE INTO page_views (id, visitor_id, user_id, path, referrer, user_agent, is_bot, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        vec![
            HranaArg::text(r.0),
            HranaArg::text(r.1),
            HranaArg::opt_text(r.2.as_deref()),
            HranaArg::text(r.3),
            HranaArg::opt_text(r.4.as_deref()),
            HranaArg::opt_text(r.5.as_deref()),
            HranaArg::int(r.6),
            HranaArg::int(r.7),
        ],
    )])
}

fn demo_users_not_in_sql(col: &str) -> String {
    let list = crate::seed::DEMO_USERNAMES
        .iter()
        .map(|u| format!("'{u}'"))
        .collect::<Vec<_>>()
        .join(",");
    format!("lower(COALESCE({col}, '')) NOT IN ({list})")
}

fn demo_users_in_sql(col: &str) -> String {
    let list = crate::seed::DEMO_USERNAMES
        .iter()
        .map(|u| format!("'{u}'"))
        .collect::<Vec<_>>()
        .join(",");
    format!("lower(COALESCE({col}, '')) IN ({list})")
}

pub fn purge_demo_users(conn: &mut Connection) -> Result<(usize, Vec<RemoteStmt>), AppError> {
    let sql = format!(
        "SELECT id FROM users WHERE {} AND email IS NULL AND google_sub IS NULL AND password_hash IS NULL",
        demo_users_in_sql("username")
    );
    let mut stmt = conn.prepare(&sql)?;
    let ids: Vec<String> = stmt
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    if ids.is_empty() {
        return Ok((0, Vec::new()));
    }

    let tx = conn.transaction()?;
    let mut remote_stmts = Vec::new();
    for id in &ids {
        tx.execute("DELETE FROM poll_votes WHERE user_id = ?1", params![id])?;
        tx.execute("DELETE FROM daily_attempts WHERE user_id = ?1", params![id])?;
        tx.execute("DELETE FROM user_best_scores WHERE user_id = ?1", params![id])?;
        tx.execute("DELETE FROM game_runs WHERE user_id = ?1", params![id])?;
        tx.execute("DELETE FROM sessions WHERE user_id = ?1", params![id])?;
        tx.execute("DELETE FROM users WHERE id = ?1", params![id])?;

        remote_stmts.push(RemoteStmt::new(
            "DELETE FROM poll_votes WHERE user_id = ?1",
            vec![HranaArg::text(id)],
        ));
        remote_stmts.push(RemoteStmt::new(
            "DELETE FROM daily_attempts WHERE user_id = ?1",
            vec![HranaArg::text(id)],
        ));
        remote_stmts.push(RemoteStmt::new(
            "DELETE FROM user_best_scores WHERE user_id = ?1",
            vec![HranaArg::text(id)],
        ));
        remote_stmts.push(RemoteStmt::new(
            "DELETE FROM game_runs WHERE user_id = ?1",
            vec![HranaArg::text(id)],
        ));
        remote_stmts.push(RemoteStmt::new(
            "DELETE FROM sessions WHERE user_id = ?1",
            vec![HranaArg::text(id)],
        ));
        remote_stmts.push(RemoteStmt::new(
            "DELETE FROM users WHERE id = ?1",
            vec![HranaArg::text(id)],
        ));
    }
    tx.commit()?;
    Ok((ids.len(), remote_stmts))
}

fn is_demo_username(username: Option<&str>) -> bool {
    username
        .map(|u| {
            let lower = u.to_ascii_lowercase();
            crate::seed::DEMO_USERNAMES.contains(&lower.as_str())
        })
        .unwrap_or(false)
}

fn utc_day_from_ms(ts_ms: i64) -> String {
    chrono::DateTime::from_timestamp_millis(ts_ms)
        .map(|dt| dt.format("%Y-%m-%d").to_string())
        .unwrap_or_else(|| Utc::now().format("%Y-%m-%d").to_string())
}

pub fn load_admin_overview(
    conn: &Connection,
    active_ws: usize,
    uptime_sec: i64,
    turso_enabled: bool,
) -> Result<AdminOverview, AppError> {
    let now_ms = Utc::now().timestamp_millis();
    let day_ago_ms = now_ms - 86_400_000;

    // 1. Page view aggregates (excluding bots from primary counts)
    let total_page_views: i64 =
        conn.query_row("SELECT COUNT(*) FROM page_views WHERE is_bot = 0", [], |r| r.get(0))?;
    let page_views_24h: i64 = conn.query_row(
        "SELECT COUNT(*) FROM page_views WHERE is_bot = 0 AND created_at >= ?1",
        params![day_ago_ms],
        |r| r.get(0),
    )?;
    let bot_page_views: i64 =
        conn.query_row("SELECT COUNT(*) FROM page_views WHERE is_bot = 1", [], |r| r.get(0))?;
    let unique_visitors: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT visitor_id) FROM page_views WHERE is_bot = 0",
        [],
        |r| r.get(0),
    )?;
    let unique_visitors_24h: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT visitor_id) FROM page_views WHERE is_bot = 0 AND created_at >= ?1",
        params![day_ago_ms],
        |r| r.get(0),
    )?;

    // 2. Load users and classify demo vs real
    let mut demo_ids = std::collections::HashSet::<String>::new();
    struct RawUser {
        id: String,
        username: Option<String>,
        display_name: String,
        age: Option<i64>,
        email: Option<String>,
        has_google: bool,
        avatar_hue: i64,
        is_guest: bool,
        created_at: i64,
        last_seen_at: i64,
        is_demo: bool,
    }
    let mut raw_users = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, username, display_name, age, email, google_sub, avatar_hue, is_guest, created_at, last_seen_at
             FROM users ORDER BY last_seen_at DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            let username: Option<String> = r.get(1)?;
            let gsub: Option<String> = r.get(5)?;
            Ok(RawUser {
                id: r.get(0)?,
                is_demo: is_demo_username(username.as_deref()),
                username,
                display_name: r.get(2)?,
                age: r.get(3)?,
                email: r.get(4)?,
                has_google: gsub.is_some(),
                avatar_hue: r.get(6)?,
                is_guest: r.get::<_, i64>(7)? == 1,
                created_at: r.get(8)?,
                last_seen_at: r.get(9)?,
            })
        })?;
        for u in rows {
            let u = u?;
            if u.is_demo {
                demo_ids.insert(u.id.clone());
            }
            raw_users.push(u);
        }
    }

    let user_names: HashMap<String, String> = raw_users
        .iter()
        .map(|u| (u.id.clone(), u.display_name.clone()))
        .collect();

    let total_players = raw_users.len() as i64;
    let real_players = raw_users.iter().filter(|u| !u.is_demo).count() as i64;
    let real_named_players = raw_users
        .iter()
        .filter(|u| !u.is_demo && (u.age.is_some() || !u.display_name.starts_with("Guest-")))
        .count() as i64;
    let real_registered_players = raw_users
        .iter()
        .filter(|u| !u.is_demo && (!u.is_guest || u.has_google))
        .count() as i64;

    // 3. Best scores & run counts per user & per game
    let mut user_scores: HashMap<String, HashMap<GameId, f64>> = HashMap::new();
    let mut user_runs: HashMap<String, i64> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT user_id, game_id, best_normalized_score, run_count FROM user_best_scores",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, f64>(2)?,
                r.get::<_, i64>(3)?,
            ))
        })?;
        for item in rows {
            let (uid, slug, norm, count) = item?;
            if let Some(gid) = GameId::parse(&slug) {
                user_scores.entry(uid.clone()).or_default().insert(gid, norm);
            }
            *user_runs.entry(uid).or_insert(0) += count;
        }
    }

    let mut user_daily: HashMap<String, i64> = HashMap::new();
    let mut total_daily_entries: i64 = 0;
    let mut real_daily_entries: i64 = 0;
    {
        let mut stmt = conn.prepare("SELECT user_id FROM daily_attempts")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        for item in rows {
            let uid = item?;
            total_daily_entries += 1;
            if !demo_ids.contains(&uid) {
                real_daily_entries += 1;
            }
            *user_daily.entry(uid).or_insert(0) += 1;
        }
    }

    let total_poll_votes: i64 =
        conn.query_row("SELECT COUNT(*) FROM poll_votes", [], |r| r.get(0))?;

    // Game stats + daily real runs
    let mut total_runs: i64 = 0;
    let mut real_runs: i64 = 0;
    let mut game_total: HashMap<GameId, i64> = HashMap::new();
    let mut game_real: HashMap<GameId, i64> = HashMap::new();
    let mut game_players: HashMap<GameId, std::collections::HashSet<String>> = HashMap::new();
    let mut daily_real_runs_map: HashMap<String, i64> = HashMap::new();
    {
        let mut stmt = conn.prepare("SELECT user_id, game_id, created_at FROM game_runs")?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for item in rows {
            let (uid, slug, ts) = item?;
            total_runs += 1;
            let is_demo = demo_ids.contains(&uid);
            if !is_demo {
                real_runs += 1;
                *daily_real_runs_map.entry(utc_day_from_ms(ts)).or_insert(0) += 1;
            }
            if let Some(gid) = GameId::parse(&slug) {
                *game_total.entry(gid).or_insert(0) += 1;
                if !is_demo {
                    *game_real.entry(gid).or_insert(0) += 1;
                }
                game_players.entry(gid).or_default().insert(uid);
            }
        }
    }

    let mut game_stats: Vec<AdminGameStat> = GameId::ALL
        .iter()
        .map(|&gid| AdminGameStat {
            game_id: gid.as_str().to_string(),
            game_name: gid.spec().name.to_string(),
            total_runs: *game_total.get(&gid).unwrap_or(&0),
            real_runs: *game_real.get(&gid).unwrap_or(&0),
            unique_players: game_players.get(&gid).map(|s| s.len() as i64).unwrap_or(0),
        })
        .collect();
    game_stats.sort_by(|a, b| {
        b.real_runs
            .cmp(&a.real_runs)
            .then_with(|| b.total_runs.cmp(&a.total_runs))
    });

    // 4. Daily traffic over last 14 UTC days
    let today = Utc::now().date_naive();
    let mut day_keys = Vec::with_capacity(14);
    for offset in (0..14).rev() {
        let d = today - chrono::Duration::days(offset);
        day_keys.push(d.format("%Y-%m-%d").to_string());
    }
    let window_start_ms = (today - chrono::Duration::days(13))
        .and_hms_opt(0, 0, 0)
        .map(|dt| dt.and_utc().timestamp_millis())
        .unwrap_or(0);

    let mut daily_views: HashMap<String, i64> = HashMap::new();
    let mut daily_visitors: HashMap<String, std::collections::HashSet<String>> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT visitor_id, created_at FROM page_views WHERE is_bot = 0 AND created_at >= ?1",
        )?;
        let rows = stmt.query_map(params![window_start_ms], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?;
        for item in rows {
            let (vid, ts) = item?;
            let day = utc_day_from_ms(ts);
            *daily_views.entry(day.clone()).or_insert(0) += 1;
            daily_visitors.entry(day).or_default().insert(vid);
        }
    }

    let mut daily_new_players: HashMap<String, i64> = HashMap::new();
    for u in &raw_users {
        if !u.is_demo && u.created_at >= window_start_ms {
            *daily_new_players.entry(utc_day_from_ms(u.created_at)).or_insert(0) += 1;
        }
    }

    let daily_traffic = day_keys
        .into_iter()
        .map(|day| AdminDailyPoint {
            page_views: *daily_views.get(&day).unwrap_or(&0),
            unique_visitors: daily_visitors.get(&day).map(|s| s.len() as i64).unwrap_or(0),
            real_runs: *daily_real_runs_map.get(&day).unwrap_or(&0),
            new_players: *daily_new_players.get(&day).unwrap_or(&0),
            day,
        })
        .collect();

    // 5. Top paths & referrers
    let mut top_paths = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT path, COUNT(*) AS views, COUNT(DISTINCT visitor_id) AS uniq
             FROM page_views WHERE is_bot = 0
             GROUP BY path ORDER BY views DESC LIMIT 12",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(AdminPathStat {
                path: r.get(0)?,
                views: r.get(1)?,
                unique_visitors: r.get(2)?,
            })
        })?;
        for row in rows {
            top_paths.push(row?);
        }
    }

    let mut top_referrers = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT COALESCE(NULLIF(referrer, ''), 'Direct / Share') AS ref_src, COUNT(*) AS views
             FROM page_views WHERE is_bot = 0
             GROUP BY ref_src ORDER BY views DESC LIMIT 10",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(AdminReferrerStat {
                referrer: r.get(0)?,
                views: r.get(1)?,
            })
        })?;
        for row in rows {
            top_referrers.push(row?);
        }
    }

    // 6. Players list (up to 200, real players first then demo)
    let mut players: Vec<AdminPlayerRow> = raw_users
        .into_iter()
        .map(|u| {
            let scores = user_scores.get(&u.id);
            let prof = match scores {
                Some(m) => compute_neuro_profile(m),
                None => compute_neuro_profile(&HashMap::new()),
            };
            let account_type = if u.is_demo {
                "demo"
            } else if u.has_google {
                "google"
            } else if !u.is_guest {
                "registered"
            } else if u.age.is_some() || !u.display_name.starts_with("Guest-") {
                "named"
            } else {
                "guest"
            };
            AdminPlayerRow {
                bracket: age_bracket(u.age).to_string(),
                runs: *user_runs.get(&u.id).unwrap_or(&0),
                daily_entries: *user_daily.get(&u.id).unwrap_or(&0),
                neuro_index: prof.neuro_index,
                tier: prof.tier,
                id: u.id,
                display_name: u.display_name,
                username: u.username,
                email: u.email,
                age: u.age,
                avatar_hue: u.avatar_hue,
                account_type: account_type.to_string(),
                is_demo: u.is_demo,
                created_at: u.created_at,
                last_seen_at: u.last_seen_at,
            }
        })
        .collect();
    players.sort_by(|a, b| {
        a.is_demo
            .cmp(&b.is_demo)
            .then_with(|| b.last_seen_at.cmp(&a.last_seen_at))
    });
    players.truncate(200);

    // 7. Unified recent activity feed (latest 80 items)
    let mut recent_activity = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT visitor_id, user_id, path, referrer, is_bot, created_at
             FROM page_views ORDER BY created_at DESC LIMIT 30",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, Option<String>>(3)?,
                r.get::<_, i64>(4)?,
                r.get::<_, i64>(5)?,
            ))
        })?;
        for item in rows {
            let (vid, uid, path, referrer, is_bot, ts) = item?;
            let actor = uid
                .as_deref()
                .and_then(|id| user_names.get(id))
                .cloned()
                .unwrap_or_else(|| format!("Visitor {}", &vid[..vid.len().min(6)]));
            let meta = if is_bot == 1 {
                "bot".to_string()
            } else {
                referrer.unwrap_or_else(|| "direct".to_string())
            };
            recent_activity.push(AdminActivityItem {
                kind: "visit".to_string(),
                actor,
                detail: format!("Visited {path}"),
                meta,
                timestamp_ms: ts,
            });
        }
    }
    {
        let mut stmt = conn.prepare(
            "SELECT u.display_name, u.username, r.game_id, r.raw_value, r.percentile, r.created_at
             FROM game_runs r JOIN users u ON u.id = r.user_id
             ORDER BY r.created_at DESC LIMIT 30",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, f64>(3)?,
                r.get::<_, f64>(4)?,
                r.get::<_, i64>(5)?,
            ))
        })?;
        for item in rows {
            let (name, username, slug, raw, pct, ts) = item?;
            let demo_tag = if is_demo_username(username.as_deref()) {
                "demo"
            } else {
                "real"
            };
            let (gname, unit) = GameId::parse(&slug)
                .map(|g| (g.spec().name, g.spec().unit))
                .unwrap_or(("Unknown", ""));
            recent_activity.push(AdminActivityItem {
                kind: "run".to_string(),
                actor: name,
                detail: format!("{gname}: {:.1} {unit}", raw),
                meta: format!("Top {:.0}% · {demo_tag}", (100.0 - pct).max(0.1)),
                timestamp_ms: ts,
            });
        }
    }
    {
        let mut stmt = conn.prepare(
            "SELECT u.display_name, u.username, d.day_utc, d.total_score, d.rank_grade, d.created_at
             FROM daily_attempts d JOIN users u ON u.id = d.user_id
             ORDER BY d.created_at DESC LIMIT 15",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, f64>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, i64>(5)?,
            ))
        })?;
        for item in rows {
            let (name, username, day, score, grade, ts) = item?;
            let demo_tag = if is_demo_username(username.as_deref()) {
                "demo"
            } else {
                "real"
            };
            recent_activity.push(AdminActivityItem {
                kind: "daily".to_string(),
                actor: name,
                detail: format!("Daily {day}: {score:.1} ({grade})"),
                meta: demo_tag.to_string(),
                timestamp_ms: ts,
            });
        }
    }
    {
        let mut stmt = conn.prepare(
            "SELECT u.display_name, u.username, p.option_id, p.age_bracket, p.updated_at
             FROM poll_votes p JOIN users u ON u.id = p.user_id
             ORDER BY p.updated_at DESC LIMIT 15",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, Option<String>>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, i64>(4)?,
            ))
        })?;
        for item in rows {
            let (name, username, opt_id, br, ts) = item?;
            let demo_tag = if is_demo_username(username.as_deref()) {
                "demo"
            } else {
                "real"
            };
            recent_activity.push(AdminActivityItem {
                kind: "poll".to_string(),
                actor: name,
                detail: format!("Voted: {opt_id} ({br})"),
                meta: demo_tag.to_string(),
                timestamp_ms: ts,
            });
        }
    }
    recent_activity.sort_by_key(|a| std::cmp::Reverse(a.timestamp_ms));
    recent_activity.truncate(80);

    Ok(AdminOverview {
        generated_at_ms: now_ms,
        summary: AdminSummary {
            unique_visitors,
            unique_visitors_24h,
            total_page_views,
            page_views_24h,
            bot_page_views,
            total_players,
            real_players,
            demo_players_in_db: demo_ids.len() as i64,
            real_named_players,
            real_registered_players,
            total_runs,
            real_runs,
            total_daily_entries,
            real_daily_entries,
            total_poll_votes,
            active_ws,
            uptime_sec,
            storage_mode: if turso_enabled {
                "turso+sqlite-wal"
            } else {
                "sqlite-wal-mmap"
            },
            turso_enabled,
        },
        daily_traffic,
        top_paths,
        top_referrers,
        game_stats,
        players,
        recent_activity,
    })
}
