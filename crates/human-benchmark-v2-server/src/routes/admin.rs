use std::net::SocketAddr;
use std::sync::{atomic::Ordering, Arc};

use axum::{
    extract::{ConnectInfo, State},
    http::{header, HeaderMap, StatusCode},
    Json,
};
use chrono::Utc;
use serde::{Deserialize, Serialize};

use crate::db::{
    load_admin_overview, purge_demo_users, record_page_view, remote_insert_page_view_stmt,
    AdminOverview, NewPageViewParams,
};
use crate::error::AppError;
use crate::routes::resolve_optional_user;
use crate::state::AppState;

#[derive(Deserialize)]
pub struct VisitPayload {
    pub path: String,
    pub visitor_id: Option<String>,
    pub referrer: Option<String>,
}

#[derive(Serialize)]
pub struct VisitResponse {
    pub recorded: bool,
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let ha = blake3::hash(a);
    let hb = blake3::hash(b);
    let mut diff = 0u8;
    for (x, y) in ha.as_bytes().iter().zip(hb.as_bytes().iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn is_bot_ua(ua: &str) -> bool {
    let lower = ua.to_ascii_lowercase();
    [
        "bot",
        "spider",
        "crawl",
        "slurp",
        "headless",
        "curl/",
        "wget/",
        "python-requests",
        "uptime",
        "healthcheck",
        "render/",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

fn sanitize_path(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let path_only = trimmed.split(['?', '#']).next().unwrap_or("/");
    let normalized = if path_only.starts_with('/') {
        path_only.to_string()
    } else {
        format!("/{path_only}")
    };
    if normalized.starts_with("/admin")
        || normalized.starts_with("/api")
        || normalized.starts_with("/ws")
    {
        return None;
    }
    Some(normalized.chars().take(120).collect())
}

fn sanitize_referrer(raw: Option<&str>, current_host: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(host) = current_host {
        let host_clean = host.trim().to_ascii_lowercase();
        let ref_lower = trimmed.to_ascii_lowercase();
        if !host_clean.is_empty()
            && (ref_lower.starts_with(&format!("https://{host_clean}"))
                || ref_lower.starts_with(&format!("http://{host_clean}")))
        {
            return None;
        }
    }
    Some(trimmed.chars().take(180).collect())
}

fn sanitize_visitor_id(
    raw: Option<&str>,
    user_id: Option<&str>,
    ua: &str,
    headers: &HeaderMap,
    secret: &str,
) -> String {
    if let Some(v) = raw.map(str::trim).filter(|s| s.len() >= 8 && s.len() <= 64)
        && v.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return v.to_string();
    }
    if let Some(uid) = user_id {
        return blake3::hash(format!("u:{uid}:{secret}").as_bytes())
            .to_hex()
            .chars()
            .take(24)
            .collect();
    }
    let forwarded = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(',').next().unwrap_or("").trim().to_string())
        .unwrap_or_default();
    blake3::hash(format!("v:{forwarded}:{ua}:{secret}").as_bytes())
        .to_hex()
        .chars()
        .take(24)
        .collect()
}

pub async fn record_visit(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(payload): Json<VisitPayload>,
) -> Result<Json<VisitResponse>, AppError> {
    let Some(path) = sanitize_path(&payload.path) else {
        return Ok(Json(VisitResponse { recorded: false }));
    };

    let ua = headers
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.chars().take(160).collect::<String>())
        .unwrap_or_default();
    let is_bot = is_bot_ua(&ua);

    let host = headers
        .get("x-forwarded-host")
        .or_else(|| headers.get(header::HOST))
        .and_then(|v| v.to_str().ok());
    let referrer = sanitize_referrer(payload.referrer.as_deref(), host);
    let user = resolve_optional_user(&state, &headers).await?;
    let user_id = user.map(|u| u.id);
    let visitor_id = sanitize_visitor_id(
        payload.visitor_id.as_deref(),
        user_id.as_deref(),
        &ua,
        &headers,
        &state.config.app_secret,
    );

    let db = state.db.clone();
    let ua_opt = if ua.is_empty() { None } else { Some(ua) };
    let remote_stmts = tokio::task::spawn_blocking(move || {
        db.with_writer(|conn| {
            let id = record_page_view(
                conn,
                &NewPageViewParams {
                    visitor_id: &visitor_id,
                    user_id: user_id.as_deref(),
                    path: &path,
                    referrer: referrer.as_deref(),
                    user_agent: ua_opt.as_deref(),
                    is_bot,
                },
            )?;
            remote_insert_page_view_stmt(conn, &id)
        })
    })
    .await??;

    state.spawn_remote_sync(remote_stmts);

    Ok(Json(VisitResponse { recorded: true }))
}

fn email_allowed(email: &str, allowed_csv: &str) -> bool {
    let target = email.trim().to_ascii_lowercase();
    allowed_csv
        .split(',')
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .any(|allowed| allowed == target)
}

async fn require_admin(state: &Arc<AppState>, headers: &HeaderMap) -> Result<(), AppError> {
    let configured_token = state
        .config
        .admin_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let configured_email = state
        .config
        .admin_email
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if configured_token.is_none() && configured_email.is_none() {
        return Err(AppError::forbidden(
            "admin_disabled",
            "Admin dashboard is disabled until ADMIN_EMAIL or ADMIN_TOKEN is configured.",
        ));
    }

    // Path A: fallback constant-time x-admin-token header
    if let Some(expected) = configured_token
        && let Some(provided) = headers
            .get("x-admin-token")
            .and_then(|v| v.to_str().ok())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        && constant_time_eq(provided.as_bytes(), expected.as_bytes())
    {
        return Ok(());
    }

    // Path B: Google-verified session matching ADMIN_EMAIL
    let maybe_user = resolve_optional_user(state, headers).await?;
    if let Some(ref user) = maybe_user
        && user.has_google
        && let Some(ref email) = user.email
    {
        if let Some(allowed) = configured_email
            && email_allowed(email, allowed)
        {
            return Ok(());
        }
        return Err(AppError::forbidden(
            "admin_forbidden",
            "This Google account is not authorized for the admin console.",
        ));
    }

    Err(AppError::unauthorized(
        "Sign in with your authorized Google account to access /admin.",
    ))
}

#[derive(Serialize)]
pub struct PurgeDemoResponse {
    pub purged_players: usize,
}

fn check_admin_rate_limit(
    state: &AppState,
    headers: &HeaderMap,
    connect_info: Option<&axum::extract::Extension<ConnectInfo<SocketAddr>>>,
) -> Result<(), AppError> {
    let ip = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(',').next().unwrap_or("anon").trim().to_string())
        .or_else(|| connect_info.map(|ci| ci.0.ip().to_string()))
        .unwrap_or_else(|| "local".to_string());

    if !state.check_rate_limit(&format!("adm:{ip}"), 15.0, 2.0) {
        return Err(AppError::too_many_requests());
    }
    Ok(())
}

pub async fn admin_overview(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    connect_info: Option<axum::extract::Extension<ConnectInfo<SocketAddr>>>,
) -> Result<(StatusCode, Json<AdminOverview>), AppError> {
    check_admin_rate_limit(&state, &headers, connect_info.as_ref())?;
    require_admin(&state, &headers).await?;

    let active_ws = state.active_ws.load(Ordering::Relaxed);
    let uptime_sec = (Utc::now().timestamp_millis() - state.started_at_ms).max(0) / 1000;
    let turso_enabled = state.turso.is_some();
    let db = state.db.clone();

    let overview = tokio::task::spawn_blocking(move || {
        db.with_reader(|conn| load_admin_overview(conn, active_ws, uptime_sec, turso_enabled))
    })
    .await??;

    Ok((StatusCode::OK, Json(overview)))
}

pub async fn admin_purge_demo(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    connect_info: Option<axum::extract::Extension<ConnectInfo<SocketAddr>>>,
) -> Result<Json<PurgeDemoResponse>, AppError> {
    check_admin_rate_limit(&state, &headers, connect_info.as_ref())?;
    require_admin(&state, &headers).await?;

    let db = state.db.clone();
    let (purged_players, remote_stmts) =
        tokio::task::spawn_blocking(move || db.with_writer(purge_demo_users)).await??;
    state.spawn_remote_sync(remote_stmts);

    Ok(Json(PurgeDemoResponse { purged_players }))
}
