use std::sync::{atomic::Ordering, Arc};

use axum::{
    extract::State,
    http::{header, HeaderMap},
    response::{IntoResponse, Response},
    Json,
};
use chrono::Utc;
use human_benchmark_v2_core::games::GameId;
use serde::Serialize;

use crate::config::{AdSlotsConfig, DirectSponsorConfig};
use crate::state::AppState;

#[derive(Serialize)]
pub struct PublicConfigResponse {
    pub ads_enabled: bool,
    pub adsense_client: Option<String>,
    pub slots: AdSlotsConfig,
    pub direct_sponsor: Option<DirectSponsorConfig>,
    pub contact_email: String,
    pub google_client_id: Option<String>,
    pub turso_enabled: bool,
}

pub async fn public_config(State(state): State<Arc<AppState>>) -> Json<PublicConfigResponse> {
    let ads = &state.config.ads;
    Json(PublicConfigResponse {
        ads_enabled: ads.ads_enabled,
        adsense_client: ads.adsense_client.clone(),
        slots: ads.slots.clone(),
        direct_sponsor: ads.direct_sponsor.clone(),
        contact_email: ads.contact_email.clone(),
        google_client_id: state.config.google_client_id.clone(),
        turso_enabled: state.turso.is_some(),
    })
}

pub async fn ads_txt(State(state): State<Arc<AppState>>) -> Response {
    (
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        state.config.ads.resolved_ads_txt(),
    )
        .into_response()
}

pub fn resolve_base_url(headers: &HeaderMap, configured: Option<&str>) -> String {
    if let Some(base) = configured {
        return base.trim_end_matches('/').to_string();
    }
    let host = headers
        .get("x-forwarded-host")
        .or_else(|| headers.get(header::HOST))
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("human-benchmark-v2.onrender.com");
    let proto = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if host.starts_with("localhost") || host.starts_with("127.0.0.1") {
                "http"
            } else {
                "https"
            }
        });
    format!("{proto}://{host}")
}

pub async fn robots_txt(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let base = resolve_base_url(&headers, state.config.public_base_url.as_deref());
    (
        [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
        format!("User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /ws/\nDisallow: /admin\n\nSitemap: {base}/sitemap.xml\n"),
    )
        .into_response()
}

pub async fn sitemap_xml(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    let base = resolve_base_url(&headers, state.config.public_base_url.as_deref());
    let today = Utc::now().format("%Y-%m-%d").to_string();

    let mut urls = vec![
        (format!("{base}/"), "daily", "1.0"),
        (format!("{base}/daily"), "daily", "0.9"),
        (format!("{base}/combine"), "weekly", "0.9"),
        (format!("{base}/leaderboard"), "daily", "0.9"),
        (format!("{base}/archive"), "daily", "0.7"),
    ];
    for gid in GameId::ALL {
        urls.push((format!("{base}/play/{}", gid.as_str()), "weekly", "0.85"));
    }
    urls.push((format!("{base}/advertise"), "monthly", "0.5"));
    urls.push((format!("{base}/privacy"), "monthly", "0.3"));
    urls.push((format!("{base}/terms"), "monthly", "0.3"));

    let mut body = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n",
    );
    for (loc, freq, prio) in urls {
        body.push_str(&format!(
            "  <url>\n    <loc>{loc}</loc>\n    <lastmod>{today}</lastmod>\n    <changefreq>{freq}</changefreq>\n    <priority>{prio}</priority>\n  </url>\n"
        ));
    }
    body.push_str("</urlset>\n");

    (
        [(header::CONTENT_TYPE, "application/xml; charset=utf-8")],
        body,
    )
        .into_response()
}

#[derive(Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub service: &'static str,
    pub version: &'static str,
    pub uptime_sec: i64,
    pub active_connections: usize,
    pub total_runs: u64,
    pub storage_mode: &'static str,
}

pub async fn health_check(State(state): State<Arc<AppState>>) -> Json<HealthResponse> {
    let uptime_sec = (Utc::now().timestamp_millis() - state.started_at_ms).max(0) / 1000;
    Json(HealthResponse {
        status: "ok",
        service: "human-benchmark-v2",
        version: env!("CARGO_PKG_VERSION"),
        uptime_sec,
        active_connections: state.active_ws.load(Ordering::Relaxed),
        total_runs: state.total_runs.load(Ordering::Relaxed),
        storage_mode: if state.turso.is_some() {
            "turso+sqlite-wal"
        } else {
            "sqlite-wal-mmap"
        },
    })
}

pub async fn metrics(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let uptime = (Utc::now().timestamp_millis() - state.started_at_ms).max(0) / 1000;
    let active = state.active_ws.load(Ordering::Relaxed);
    let runs = state.total_runs.load(Ordering::Relaxed);
    let nonces = state.used_nonces.len();

    format!(
        "# HELP hb2_uptime_seconds Server uptime in seconds\n\
         # TYPE hb2_uptime_seconds gauge\n\
         hb2_uptime_seconds {uptime}\n\
         # HELP hb2_active_ws Active WebSocket pulse subscribers\n\
         # TYPE hb2_active_ws gauge\n\
         hb2_active_ws {active}\n\
         # HELP hb2_total_runs Total validated game runs recorded\n\
         # TYPE hb2_total_runs counter\n\
         hb2_total_runs {runs}\n\
         # HELP hb2_active_challenge_nonces Tracked nonces in anti-replay cache\n\
         # TYPE hb2_active_challenge_nonces gauge\n\
         hb2_active_challenge_nonces {nonces}\n"
    )
}
