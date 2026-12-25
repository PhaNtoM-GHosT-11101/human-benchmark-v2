use std::collections::HashMap;
use std::sync::Arc;

use human_benchmark_v2_core::games::{GameId, GameSpec};
use human_benchmark_v2_core::histogram::DistributionReport;
use human_benchmark_v2_core::scoring::{normalize_game_score, rank_grade, NeuroProfile};
use axum::{
    extract::{Path, State},
    http::HeaderMap,
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::challenge::{issue_challenge_token, verify_and_consume_challenge};
use crate::db::{
    count_game_unique_players, load_game_age_stats, load_game_leaderboard, load_user_bests,
    load_user_game_history, load_user_neuro_profile, record_game_run, BestScoreRow, GameAgeStat,
    GlobalLeaderboardEntry, NewRunParams, RecentRunRow,
};
use crate::error::AppError;
use crate::routes::auth::ensure_actor;
use crate::routes::resolve_optional_user;
use crate::state::{AppState, PulseEvent};

#[derive(Serialize)]
pub struct GameCatalogItem {
    #[serde(flatten)]
    pub spec: GameSpec,
    pub global_runs: u64,
    pub personal_best: Option<BestScoreRow>,
}

#[derive(Deserialize)]
pub struct StartChallengeRequest {
    pub game_id: GameId,
    pub mode: Option<String>,
}

#[derive(Serialize)]
pub struct StartChallengeResponse {
    pub challenge_token: String,
    pub challenge_id: String,
    pub game_id: GameId,
    pub mode: String,
    pub issued_at_ms: i64,
    pub seed: u32,
}

#[derive(Deserialize)]
pub struct SubmitRunRequest {
    pub challenge_token: String,
    pub game_id: GameId,
    pub mode: Option<String>,
    pub raw_value: f64,
    pub duration_ms: i64,
    pub metadata: Option<serde_json::Value>,
}

#[derive(Serialize)]
pub struct SubmitRunResponse {
    pub run_id: String,
    pub game_id: GameId,
    pub raw_value: f64,
    pub normalized_score: f64,
    pub percentile: f64,
    pub rank_grade: String,
    pub is_personal_best: bool,
    pub previous_best: Option<f64>,
    pub neuro_profile: NeuroProfile,
    pub distribution: DistributionReport,
    pub unique_players: usize,
    pub players: Vec<GlobalLeaderboardEntry>,
    pub guest_token: Option<String>,
}

pub async fn list_games(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Result<Json<Vec<GameCatalogItem>>, AppError> {
    let user = resolve_optional_user(&state, &headers).await?;
    let bests_map: HashMap<GameId, BestScoreRow> = if let Some(u) = user {
        let db = state.db.clone();
        let uid = u.id;
        let list = tokio::task::spawn_blocking(move || db.with_reader(|c| load_user_bests(c, &uid)))
            .await??;
        list.into_iter().map(|b| (b.game_id, b)).collect()
    } else {
        HashMap::new()
    };

    let mut items = Vec::with_capacity(GameId::ALL.len());
    for gid in GameId::ALL {
        let global_runs = state
            .histograms
            .get(&gid)
            .and_then(|l| l.read().ok().map(|h| h.real_runs))
            .unwrap_or(0);
        items.push(GameCatalogItem {
            spec: gid.spec(),
            global_runs,
            personal_best: bests_map.get(&gid).cloned(),
        });
    }

    Ok(Json(items))
}

#[derive(Serialize)]
pub struct GameTelemetryResponse {
    #[serde(flatten)]
    pub distribution: DistributionReport,
    pub unique_players: usize,
    pub players: Vec<GlobalLeaderboardEntry>,
    pub user_recent_runs: Vec<RecentRunRow>,
    pub age_stats: Vec<GameAgeStat>,
}

pub async fn game_distribution(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Path(game_slug): Path<String>,
) -> Result<Json<GameTelemetryResponse>, AppError> {
    let game_id = GameId::parse(&game_slug)
        .ok_or_else(|| AppError::not_found(format!("Unknown discipline '{game_slug}'")))?;
    let report = state
        .histograms
        .get(&game_id)
        .ok_or_else(|| AppError::internal("Missing histogram"))?
        .read()
        .map_err(|_| AppError::internal("Histogram read lock poisoned"))?
        .report();

    let user = resolve_optional_user(&state, &headers).await?;
    let uid = user.map(|u| u.id);
    let db = state.db.clone();
    let (user_recent_runs, age_stats, unique_players, players) = tokio::task::spawn_blocking(move || {
        db.with_reader(|conn| {
            let hist = match uid.as_deref() {
                Some(id) => load_user_game_history(conn, id, game_id, 8)?,
                None => Vec::new(),
            };
            let ages = load_game_age_stats(conn, game_id)?;
            let count = count_game_unique_players(conn, game_id)?;
            let board = load_game_leaderboard(conn, game_id, 30)?;
            Ok((hist, ages, count, board))
        })
    })
    .await??;

    Ok(Json(GameTelemetryResponse {
        distribution: report,
        unique_players,
        players,
        user_recent_runs,
        age_stats,
    }))
}

pub async fn start_challenge(
    State(state): State<Arc<AppState>>,
    Json(req): Json<StartChallengeRequest>,
) -> Json<StartChallengeResponse> {
    let mode = req
        .mode
        .filter(|m| m == "ranked" || m == "practice" || m == "daily")
        .unwrap_or_else(|| "ranked".to_string());
    let (challenge_token, challenge_id, issued_at_ms, seed) =
        issue_challenge_token(&state.config.app_secret, req.game_id);

    Json(StartChallengeResponse {
        challenge_token,
        challenge_id,
        game_id: req.game_id,
        mode,
        issued_at_ms,
        seed,
    })
}

pub async fn submit_run(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(req): Json<SubmitRunRequest>,
) -> Result<Json<SubmitRunResponse>, AppError> {
    let _verified = verify_and_consume_challenge(
        &state.config.app_secret,
        &state.used_nonces,
        &req.challenge_token,
        req.game_id,
        req.raw_value,
        req.duration_ms,
    )?;

    let mode = req
        .mode
        .filter(|m| m == "ranked" || m == "practice")
        .unwrap_or_else(|| "ranked".to_string());

    let (actor, new_guest_token) = ensure_actor(&state, &headers).await?;

    let normalized_score = normalize_game_score(req.game_id, req.raw_value);
    let grade = rank_grade(normalized_score).to_string();
    let percentile = state.record_histogram(req.game_id, req.raw_value);

    let metadata_json = req
        .metadata
        .map(|v| v.to_string())
        .unwrap_or_else(|| "{}".to_string());

    let db = state.db.clone();
    let uid = actor.id.clone();
    let gid = req.game_id;
    let raw = req.raw_value;
    let mode_clone = mode.clone();
    let ((run_id, is_pb, prev_best), neuro_profile, unique_players, players, remote_stmts) =
        tokio::task::spawn_blocking(move || {
            db.with_writer(|conn| {
                let res = record_game_run(
                    conn,
                    &NewRunParams {
                        user_id: &uid,
                        game_id: gid,
                        mode: &mode_clone,
                        raw_value: raw,
                        normalized_score,
                        percentile,
                        metadata_json: &metadata_json,
                    },
                )?;
                let prof = load_user_neuro_profile(conn, &uid)?;
                let count = count_game_unique_players(conn, gid)?;
                let board = load_game_leaderboard(conn, gid, 30)?;
                let stmts = crate::db::remote_upsert_run_stmts(conn, &res.0, &uid, gid)?;
                Ok((res, prof, count, board, stmts))
            })
        })
        .await??;

    state.spawn_remote_sync(remote_stmts);

    let distribution = state
        .histograms
        .get(&req.game_id)
        .and_then(|l| l.read().ok().map(|h| h.report()))
        .ok_or_else(|| AppError::internal("Histogram unavailable"))?;

    let spec = req.game_id.spec();
    let formatted_raw = if spec.unit == "ms" || spec.unit == "ms/target" {
        format!("{:.0} {}", req.raw_value, spec.unit)
    } else if spec.unit == "pts" {
        format!("{:.1} {}", req.raw_value, spec.unit)
    } else {
        format!("{:.0} {}", req.raw_value, spec.unit)
    };

    state.emit_pulse(PulseEvent {
        kind: if is_pb {
            "personal_best".to_string()
        } else {
            "run".to_string()
        },
        player: actor.display_name,
        game_id: spec.slug.to_string(),
        game_name: spec.name.to_string(),
        headline: format!("{formatted_raw} (Top {:.1}%)", (100.0 - percentile).max(0.1)),
        badge: grade.clone(),
        timestamp_ms: Utc::now().timestamp_millis(),
    });

    Ok(Json(SubmitRunResponse {
        run_id,
        game_id: req.game_id,
        raw_value: req.raw_value,
        normalized_score,
        percentile,
        rank_grade: grade,
        is_personal_best: is_pb,
        previous_best: prev_best,
        neuro_profile,
        distribution,
        unique_players,
        players,
        guest_token: new_guest_token,
    }))
}
