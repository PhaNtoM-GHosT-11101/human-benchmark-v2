use human_benchmark_v2_core::daily::{current_utc_day, evaluate_daily, generate_daily, DailySubmissionPayload};
use human_benchmark_v2_core::games::GameId;
use human_benchmark_v2_core::scoring::normalize_game_score;
use chrono::{Duration, Utc};
use rusqlite::{params, Connection};
use uuid::Uuid;

use crate::db::{
    age_bracket, cast_poll_vote, record_game_run, save_daily_attempt, NewDailyAttemptParams,
    NewRunParams, POLL_ID_MAIN,
};
use crate::error::AppError;

struct DemoPlayer {
    username: &'static str,
    display_name: &'static str,
    age: i64,
    hue: i64,
    skill: f64, // -1.0 (casual) .. +1.2 (pro)
    poll_choice: &'static str,
}

pub const DEMO_USERNAMES: &[&str] = &[
    "aarav_v",
    "maya_lin",
    "kenji_k",
    "elena_r",
    "chloe_b",
    "samir_p",
    "priya_n",
    "marcus_t",
    "devon_c",
    "nora_w",
    "lucas_m",
    "hana_s",
    "tariq_z",
    "claire_d",
];

const DEMO_PLAYERS: &[DemoPlayer] = &[
    DemoPlayer { username: "aarav_v", display_name: "Aarav", age: 21, hue: 195, skill: 1.05, poll_choice: "reflex" },
    DemoPlayer { username: "maya_lin", display_name: "Maya", age: 27, hue: 330, skill: 0.9, poll_choice: "memory" },
    DemoPlayer { username: "kenji_k", display_name: "Kenji", age: 19, hue: 78, skill: 1.15, poll_choice: "verbal" },
    DemoPlayer { username: "elena_r", display_name: "Elena", age: 31, hue: 262, skill: 0.65, poll_choice: "perceptual" },
    DemoPlayer { username: "chloe_b", display_name: "Chloe", age: 16, hue: 48, skill: 0.72, poll_choice: "reflex" },
    DemoPlayer { username: "samir_p", display_name: "Samir", age: 38, hue: 145, skill: 0.5, poll_choice: "memory" },
    DemoPlayer { username: "priya_n", display_name: "Priya", age: 24, hue: 12, skill: 0.85, poll_choice: "perceptual" },
    DemoPlayer { username: "marcus_t", display_name: "Marcus", age: 46, hue: 220, skill: 0.35, poll_choice: "sprint" },
    DemoPlayer { username: "devon_c", display_name: "Devon", age: 22, hue: 295, skill: 0.25, poll_choice: "memory" },
    DemoPlayer { username: "nora_w", display_name: "Nora", age: 34, hue: 168, skill: 0.78, poll_choice: "verbal" },
    DemoPlayer { username: "lucas_m", display_name: "Lucas", age: 17, hue: 92, skill: 0.45, poll_choice: "reflex" },
    DemoPlayer { username: "hana_s", display_name: "Hana", age: 41, hue: 350, skill: 0.58, poll_choice: "perceptual" },
    DemoPlayer { username: "tariq_z", display_name: "Tariq", age: 29, hue: 205, skill: -0.15, poll_choice: "memory" },
    DemoPlayer { username: "claire_d", display_name: "Claire", age: 51, hue: 40, skill: 0.12, poll_choice: "sprint" },
];

fn synthetic_raw_value(gid: GameId, skill: f64, idx: usize, run_offset: usize) -> f64 {
    let spec = gid.spec();
    let jitter = (((idx * 37 + run_offset * 19 + gid.as_str().len() * 13) % 100) as f64 - 50.0) / 100.0;
    let combined = skill + jitter * 0.45 - (run_offset as f64) * 0.14;
    let val = if spec.higher_is_better {
        spec.prior_mean + combined * spec.prior_std
    } else {
        spec.prior_mean - combined * spec.prior_std
    };
    val.clamp(spec.min_plausible_raw + 1.0, spec.max_plausible_raw - 1.0)
}

/// Populates starter community telemetry, leaderboard standings, age brackets,
/// daily records, and community poll votes when initializing a blank database.
pub fn seed_if_empty(conn: &mut Connection, app_secret: &str) -> Result<bool, AppError> {
    let existing_users: i64 = conn.query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))?;
    if existing_users > 0 {
        return Ok(false);
    }

    let now_ms = Utc::now().timestamp_millis();
    let today_utc = current_utc_day();
    let yesterday_utc = (Utc::now().date_naive() - Duration::days(1))
        .format("%Y-%m-%d")
        .to_string();

    for (idx, p) in DEMO_PLAYERS.iter().enumerate() {
        let user_id = Uuid::new_v4().to_string();
        let created_at = now_ms - ((14 - idx as i64) * 3_600_000);
        let last_seen_at = now_ms - ((idx as i64 + 1) * 420_000);

        conn.execute(
            "INSERT INTO users (id, username, display_name, age, password_hash, avatar_hue, is_guest, created_at, last_seen_at)
             VALUES (?1, ?2, ?3, ?4, NULL, ?5, 0, ?6, ?7)",
            params![user_id, p.username, p.display_name, p.age, p.hue, created_at, last_seen_at],
        )?;

        cast_poll_vote(
            conn,
            &user_id,
            POLL_ID_MAIN,
            p.poll_choice,
            age_bracket(Some(p.age)),
        )?;

        for &gid in GameId::ALL.iter() {
            // Seed 2 historical runs for flagship human benchmark games and 1 run for perceptual games
            let repeats = if idx < 8 { 2 } else { 1 };
            for rep in 0..repeats {
                let raw = synthetic_raw_value(gid, p.skill, idx, rep);
                let norm = normalize_game_score(gid, raw);
                let pct = (norm * 0.96).clamp(5.0, 99.2);
                let _ = record_game_run(
                    conn,
                    &NewRunParams {
                        user_id: &user_id,
                        game_id: gid,
                        mode: "ranked",
                        raw_value: (raw * 10.0).round() / 10.0,
                        normalized_score: norm,
                        percentile: (pct * 10.0).round() / 10.0,
                        metadata_json: "{\"seeded\":true}",
                    },
                )?;
            }
        }

        // Seed Daily Calibration submissions across today & yesterday
        for (day_idx, day_str) in [&today_utc, &yesterday_utc].iter().enumerate() {
            if day_idx == 0 && idx % 3 == 2 {
                continue; // Leave natural spread of daily participation today
            }
            let (_, truth) = generate_daily(day_str, app_secret);
            let err_scale = (1.15 - p.skill * 0.55).clamp(0.18, 1.35);
            let sign = if idx % 2 == 0 { 1.0 } else { -1.0 };

            let count_guess = (truth.count_actual + sign * 4.5 * err_scale)
                .round()
                .clamp(5.0, 150.0);
            let track_guess_y = (truth.track_impact_y + sign * 0.045 * err_scale).clamp(0.08, 0.92);
            let angle_guess_deg = (truth.angle_actual_deg + sign * 6.0 * err_scale + 360.0) % 360.0;
            let tap_ms = (truth.tempo_period_ms + sign * 18.0 * err_scale).clamp(180.0, 1500.0);
            let split_guess_pct = (truth.split_actual_pct + sign * 2.8 * err_scale).clamp(2.0, 98.0);

            let eval = evaluate_daily(
                day_str,
                app_secret,
                &DailySubmissionPayload {
                    day_utc: (*day_str).clone(),
                    count_guess,
                    track_guess_y,
                    angle_guess_deg,
                    tempo_tap_intervals_ms: vec![tap_ms, tap_ms + 4.0, tap_ms - 3.0, tap_ms + 2.0],
                    split_guess_pct,
                    duration_ms: 28_000 + (idx as i64) * 1400,
                },
            );
            let rounds_json = serde_json::to_string(&eval.rounds).unwrap_or_else(|_| "[]".into());
            let _ = save_daily_attempt(
                conn,
                &NewDailyAttemptParams {
                    user_id: &user_id,
                    day_utc: day_str,
                    total_score: eval.total_score,
                    rank_grade: &eval.rank_grade,
                    round_scores_json: &rounds_json,
                    emoji_grid: &eval.emoji_grid,
                    duration_ms: 28_000 + (idx as i64) * 1400,
                },
            );
        }
    }

    // Spread run timestamps across the past few hours for a natural activity feed order
    let mut stmt = conn.prepare("SELECT id FROM game_runs ORDER BY rowid DESC LIMIT 40")?;
    let ids: Vec<String> = stmt
        .query_map([], |r| r.get(0))?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);
    for (i, id) in ids.into_iter().enumerate() {
        let ts = now_ms - (i as i64 + 1) * 180_000;
        conn.execute(
            "UPDATE game_runs SET created_at = ?1 WHERE id = ?2",
            params![ts, id],
        )?;
    }

    Ok(true)
}
