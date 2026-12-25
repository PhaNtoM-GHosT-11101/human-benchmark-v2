use std::net::SocketAddr;
use std::sync::Arc;

use axum::{
    extract::{ConnectInfo, Request, State},
    http::{HeaderMap, Method, StatusCode},
    middleware::{self, Next},
    response::Response,
    routing::{get, post},
    Router,
};
use tower_http::{
    compression::CompressionLayer,
    cors::{Any, CorsLayer},
    trace::TraceLayer,
};

use crate::assets::static_handler;
use crate::auth::{extract_bearer_token, hash_token};
use crate::db::{find_user_by_token_hash, UserRecord};
use crate::error::AppError;
use crate::state::AppState;

pub mod admin;
pub mod auth;
pub mod community;
pub mod daily;
pub mod games;
pub mod health;
pub mod profile;
pub mod ws;

pub fn build_router(state: Arc<AppState>) -> Router {
    let cors = if state.config.cors_origin == "*" {
        CorsLayer::new()
            .allow_origin(Any)
            .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
            .allow_headers(Any)
    } else {
        CorsLayer::permissive()
    };

    let api = Router::new()
        .route("/health", get(health::health_check))
        .route("/metrics", get(health::metrics))
        .route("/config/public", get(health::public_config))
        .route("/auth/guest", post(auth::guest_session))
        .route("/auth/enter", post(auth::quick_enter))
        .route("/auth/google", post(auth::google_login))
        .route("/auth/register", post(auth::register))
        .route("/auth/login", post(auth::login))
        .route("/auth/me", get(auth::me))
        .route("/community", get(community::get_community))
        .route("/community/poll", post(community::vote_poll))
        .route("/games", get(games::list_games))
        .route("/stats/{game_id}", get(games::game_distribution))
        .route("/challenges/start", post(games::start_challenge))
        .route("/runs", post(games::submit_run))
        .route("/daily", get(daily::get_daily_challenge))
        .route("/daily/submit", post(daily::submit_daily))
        .route("/daily/leaderboard", get(daily::daily_leaderboard))
        .route("/leaderboard", get(profile::leaderboard))
        .route("/profile", get(profile::get_profile))
        .route("/analytics/visit", post(admin::record_visit))
        .route("/admin/overview", get(admin::admin_overview))
        .route("/admin/purge-demo", post(admin::admin_purge_demo))
        .layer(middleware::from_fn_with_state(state.clone(), rate_limit_mw));

    Router::new()
        .nest("/api", api)
        .route("/ads.txt", get(health::ads_txt))
        .route("/robots.txt", get(health::robots_txt))
        .route("/sitemap.xml", get(health::sitemap_xml))
        .route("/ws/pulse", get(ws::pulse_ws))
        .fallback(static_handler)
        .with_state(state)
        .layer(middleware::from_fn(security_headers_mw))
        .layer(CompressionLayer::new())
        .layer(cors)
        .layer(TraceLayer::new_for_http())
}

async fn security_headers_mw(req: Request, next: Next) -> Response {
    let mut resp = next.run(req).await;
    let headers = resp.headers_mut();
    headers.insert("x-content-type-options", "nosniff".parse().unwrap());
    headers.insert("x-frame-options", "SAMEORIGIN".parse().unwrap());
    headers.insert("referrer-policy", "strict-origin-when-cross-origin".parse().unwrap());
    headers.insert(
        "permissions-policy",
        "camera=(), microphone=(), geolocation=()".parse().unwrap(),
    );
    headers.insert(
        "cross-origin-opener-policy",
        "same-origin-allow-popups".parse().unwrap(),
    );
    headers.insert(
        "strict-transport-security",
        "max-age=31536000; includeSubDomains".parse().unwrap(),
    );
    resp
}

async fn rate_limit_mw(
    State(state): State<Arc<AppState>>,
    req: Request,
    next: Next,
) -> Result<Response, AppError> {
    let ip = req
        .headers()
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(',').next().unwrap_or("anon").trim().to_string())
        .or_else(|| {
            req.extensions()
                .get::<ConnectInfo<SocketAddr>>()
                .map(|ci| ci.0.ip().to_string())
        })
        .unwrap_or_else(|| "local".to_string());

    let is_mutation = req.method() != Method::GET && req.method() != Method::HEAD;
    let bucket_key = if is_mutation {
        format!("w:{ip}")
    } else {
        format!("r:{ip}")
    };
    let (cap, rate) = if is_mutation {
        (60.0, 15.0)
    } else {
        (500.0, 200.0)
    };

    if !state.check_rate_limit(&bucket_key, cap, rate) {
        return Err(AppError::too_many_requests());
    }
    let _ = StatusCode::OK;
    Ok(next.run(req).await)
}

pub async fn resolve_optional_user(
    state: &Arc<AppState>,
    headers: &HeaderMap,
) -> Result<Option<UserRecord>, AppError> {
    let Some(raw_token) = extract_bearer_token(headers) else {
        return Ok(None);
    };
    let token_hash = hash_token(&raw_token);
    let db = state.db.clone();
    tokio::task::spawn_blocking(move || db.with_reader(|c| find_user_by_token_hash(c, &token_hash)))
        .await?
}
