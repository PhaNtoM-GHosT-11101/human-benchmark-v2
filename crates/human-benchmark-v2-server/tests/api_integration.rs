use axum::{
    body::Body,
    http::{Method, Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use tower::ServiceExt;

use human_benchmark_v2_core::daily::generate_daily;
use human_benchmark_v2_server::config::{AdConfig, AdSlotsConfig, AppConfig};
use human_benchmark_v2_server::routes::build_router;
use human_benchmark_v2_server::state::AppState;

async fn test_app() -> (axum::Router, String) {
    let secret = "integration-test-secret-key".to_string();
    let cfg = AppConfig {
        host: "127.0.0.1".to_string(),
        port: 0,
        database_path: ":memory:".to_string(),
        app_secret: secret.clone(),
        cors_origin: "*".to_string(),
        seed_demo: false,
        turso_url: None,
        turso_token: None,
        google_client_id: None,
        public_base_url: None,
        google_site_verification: None,
        admin_token: None,
        admin_email: None,
        ads: AdConfig::default(),
    };
    let state = AppState::build(cfg).await.expect("in-memory state");
    (build_router(state), secret)
}

async fn json_request(
    app: &axum::Router,
    method: Method,
    uri: &str,
    token: Option<&str>,
    body: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(tok) = token {
        builder = builder.header("authorization", format!("Bearer {tok}"));
    }
    let req = if let Some(b) = body {
        builder
            .header("content-type", "application/json")
            .body(Body::from(b.to_string()))
            .unwrap()
    } else {
        builder.body(Body::empty()).unwrap()
    };

    let resp = app.clone().oneshot(req).await.unwrap();
    let status = resp.status();
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let val = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, val)
}

#[tokio::test]
async fn full_stack_api_flow_and_anticheat() {
    let (app, secret) = test_app().await;

    // 1. Health check
    let (status, health) = json_request(&app, Method::GET, "/api/health", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(health["status"], "ok");

    // 2. Guest provisioning
    let (status, guest_resp) =
        json_request(&app, Method::POST, "/api/auth/guest", None, None).await;
    assert_eq!(status, StatusCode::OK);
    let guest_token = guest_resp["token"].as_str().unwrap().to_string();
    assert_eq!(guest_resp["user"]["is_guest"], true);

    // 3. List all 13 games
    let (status, games) = json_request(&app, Method::GET, "/api/games", Some(&guest_token), None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(games.as_array().unwrap().len(), 13);

    // 4. Start challenge & test anti-cheat timing rejection
    let (status, start) = json_request(
        &app,
        Method::POST,
        "/api/challenges/start",
        Some(&guest_token),
        Some(json!({ "game_id": "reaction_time", "mode": "ranked" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let challenge_token = start["challenge_token"].as_str().unwrap().to_string();

    // Immediate submission violates reaction_time min_duration_ms (4000ms)
    let (status, _) = json_request(
        &app,
        Method::POST,
        "/api/runs",
        Some(&guest_token),
        Some(json!({
            "challenge_token": challenge_token,
            "game_id": "reaction_time",
            "mode": "ranked",
            "raw_value": 182.0,
            "duration_ms": 4200
        })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    // 5. Tampered signature challenge rejected
    let (status, _) = json_request(
        &app,
        Method::POST,
        "/api/runs",
        Some(&guest_token),
        Some(json!({
            "challenge_token": "fake|reaction_time|1700000000000|123|deadbeef",
            "game_id": "reaction_time",
            "mode": "ranked",
            "raw_value": 182.0,
            "duration_ms": 5000
        })),
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    // 6. Valid challenge with backdated issued_at (simulating real 5s run) -> accepted!
    let parts: Vec<&str> = challenge_token.split('|').collect();
    let old_ts = chrono::Utc::now().timestamp_millis() - 5000;
    use hmac::{Hmac, Mac};
    use sha2::Sha256;
    let payload = format!("{}|{}|{}|{}", parts[0], parts[1], old_ts, parts[3]);
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).unwrap();
    mac.update(payload.as_bytes());
    let sig = hex::encode(mac.finalize().into_bytes());
    let valid_token = format!("{payload}|{sig}");

    let (status, run_resp) = json_request(
        &app,
        Method::POST,
        "/api/runs",
        Some(&guest_token),
        Some(json!({
            "challenge_token": valid_token,
            "game_id": "reaction_time",
            "mode": "ranked",
            "raw_value": 185.0,
            "duration_ms": 5000,
            "metadata": { "trials": [180, 190, 185, 188, 182] }
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(run_resp["is_personal_best"], true);
    assert_eq!(run_resp["percentile"], 50.0);
    assert_eq!(run_resp["distribution"]["real_runs"], 1);
    assert_eq!(run_resp["distribution"]["mean"], 185.0);
    assert_eq!(run_resp["distribution"]["median"], 185.0);
    assert_eq!(run_resp["unique_players"], 1);
    assert_eq!(run_resp["players"].as_array().unwrap().len(), 1);

    // 6.5 Quick Name & Age entry updates player identity before run/poll participation
    let (status, enter_resp) = json_request(
        &app,
        Method::POST,
        "/api/auth/enter",
        Some(&guest_token),
        Some(json!({ "display_name": "Aditya", "age": 22 })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(enter_resp["user"]["display_name"], "Aditya");
    assert_eq!(enter_resp["user"]["age"], 22);

    // 6.6 Vote in community poll and verify live tally & age bracket telemetry update
    let (status, poll_resp) = json_request(
        &app,
        Method::POST,
        "/api/community/poll",
        Some(&guest_token),
        Some(json!({ "option_id": "memory" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(poll_resp["poll"]["total_votes"], 1);
    assert_eq!(poll_resp["poll"]["user_vote"], "memory");

    // 6.7 Inspect per-game stats including personal history & age group stats
    let (status, stat_resp) = json_request(
        &app,
        Method::GET,
        "/api/stats/reaction_time",
        Some(&guest_token),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(stat_resp["user_recent_runs"].as_array().unwrap().len(), 1);
    assert_eq!(stat_resp["age_stats"][0]["bracket"], "18-24");
    assert_eq!(stat_resp["unique_players"], 1);
    assert_eq!(stat_resp["players"][0]["display_name"], "Aditya");

    // Replay of same challenge token is rejected
    let (status, _) = json_request(
        &app,
        Method::POST,
        "/api/runs",
        Some(&guest_token),
        Some(json!({
            "challenge_token": valid_token,
            "game_id": "reaction_time",
            "mode": "ranked",
            "raw_value": 170.0,
            "duration_ms": 5000
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CONFLICT);

    // 7. Daily challenge fetch + authoritative grading + duplicate daily lock
    let (status, daily) =
        json_request(&app, Method::GET, "/api/daily", Some(&guest_token), None).await;
    assert_eq!(status, StatusCode::OK);
    let day = daily["challenge"]["day_utc"].as_str().unwrap().to_string();
    let (_, truth) = generate_daily(&day, &secret);

    let (status, dsub) = json_request(
        &app,
        Method::POST,
        "/api/daily/submit",
        Some(&guest_token),
        Some(json!({
            "day_utc": day,
            "count_guess": truth.count_actual,
            "track_guess_y": truth.track_impact_y,
            "angle_guess_deg": truth.angle_actual_deg,
            "tempo_tap_intervals_ms": [truth.tempo_period_ms, truth.tempo_period_ms, truth.tempo_period_ms, truth.tempo_period_ms],
            "split_guess_pct": truth.split_actual_pct,
            "duration_ms": 40000
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(dsub["evaluation"]["total_score"], 100.0);
    assert_eq!(dsub["evaluation"]["rank_grade"], "S+");
    assert_eq!(dsub["current_streak"], 1);

    // 8. Register account seamlessly upgrades guest & preserves runs, age, poll vote & daily streak!
    let (status, reg) = json_request(
        &app,
        Method::POST,
        "/api/auth/register",
        Some(&guest_token),
        Some(json!({
            "username": "neural_ace",
            "password": "strongpassword123",
            "display_name": "Neural Ace"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let user_token = reg["token"].as_str().unwrap().to_string();
    assert_eq!(reg["user"]["is_guest"], false);
    assert_eq!(reg["user"]["username"], "neural_ace");
    assert_eq!(reg["user"]["age"], 22);

    let (status, comm_after) =
        json_request(&app, Method::GET, "/api/community", Some(&user_token), None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(comm_after["poll"]["total_votes"], 1);
    assert_eq!(comm_after["poll"]["user_vote"], "memory");

    let (status, profile) =
        json_request(&app, Method::GET, "/api/profile", Some(&user_token), None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(profile["total_daily_completed"], 1);
    assert_eq!(profile["best_scores"].as_array().unwrap().len(), 6); // 1 reaction + 5 daily perceptual runs
}

#[tokio::test]
async fn seeded_community_provides_initial_baseline() {
    let cfg = AppConfig {
        host: "127.0.0.1".to_string(),
        port: 0,
        database_path: ":memory:".to_string(),
        app_secret: "seeded-test-secret".to_string(),
        cors_origin: "*".to_string(),
        seed_demo: true,
        turso_url: None,
        turso_token: None,
        google_client_id: None,
        public_base_url: None,
        google_site_verification: None,
        admin_token: None,
        admin_email: None,
        ads: AdConfig::default(),
    };
    let state = AppState::build(cfg).await.expect("seeded in-memory state");
    let app = build_router(state);

    let (status, comm) = json_request(&app, Method::GET, "/api/community", None, None).await;
    assert_eq!(status, StatusCode::OK);
    // Demo rows are intentionally excluded from public community & leaderboard views
    assert_eq!(comm["summary"]["total_players"], 0);
    assert_eq!(comm["summary"]["total_runs"], 0);
    assert_eq!(comm["poll"]["total_votes"], 0);
    assert!(comm["recent_runs"].as_array().unwrap().is_empty());

    let (status, lb) =
        json_request(&app, Method::GET, "/api/leaderboard?game=overall", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(lb.as_array().unwrap().is_empty());

    let (status, pub_cfg) =
        json_request(&app, Method::GET, "/api/config/public", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(pub_cfg["ads_enabled"], true);
}

#[tokio::test]
async fn ads_txt_and_public_config_reflect_env_overrides() {
    let ads = AdConfig {
        adsense_client: Some("ca-pub-1234567890123456".to_string()),
        slots: AdSlotsConfig {
            home: Some("111222333".to_string()),
            ..Default::default()
        },
        ..Default::default()
    };
    let cfg = AppConfig {
        host: "127.0.0.1".to_string(),
        port: 0,
        database_path: ":memory:".to_string(),
        app_secret: "ads-test-secret".to_string(),
        cors_origin: "*".to_string(),
        seed_demo: false,
        turso_url: None,
        turso_token: None,
        google_client_id: Some("demo-client.apps.googleusercontent.com".to_string()),
        public_base_url: Some("https://humanbenchmarkv2.example.com".to_string()),
        google_site_verification: Some("verify-token-demo".to_string()),
        admin_token: None,
        admin_email: None,
        ads,
    };
    let app = build_router(AppState::build(cfg).await.expect("ads state"));

    let (status, pub_cfg) =
        json_request(&app, Method::GET, "/api/config/public", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(pub_cfg["adsense_client"], "ca-pub-1234567890123456");
    assert_eq!(pub_cfg["slots"]["home"], "111222333");
    assert_eq!(
        pub_cfg["google_client_id"],
        "demo-client.apps.googleusercontent.com"
    );
    assert_eq!(pub_cfg["turso_enabled"], false);

    let req = Request::builder().method(Method::GET).uri("/ads.txt").body(Body::empty()).unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = String::from_utf8(resp.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap();
    assert!(body.contains("google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0"));

    // Verify /sitemap.xml & /robots.txt & per-route SEO injection
    let req = Request::builder().method(Method::GET).uri("/sitemap.xml").body(Body::empty()).unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let sm = String::from_utf8(resp.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap();
    assert!(sm.contains("https://humanbenchmarkv2.example.com/play/reaction_time"));

    let req = Request::builder().method(Method::GET).uri("/robots.txt").body(Body::empty()).unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let robots = String::from_utf8(resp.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap();
    assert!(robots.contains("Sitemap: https://humanbenchmarkv2.example.com/sitemap.xml"));
    assert!(robots.contains("Disallow: /admin"));

    let req = Request::builder().method(Method::GET).uri("/play/reaction_time").body(Body::empty()).unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let html = String::from_utf8(resp.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap();
    assert!(html.contains("Reaction Time Test"));
    assert!(html.contains("application/ld+json"));
    assert!(html.contains("https://humanbenchmarkv2.example.com/og-card.png"));
    assert!(html.contains("verify-token-demo"));

    let req = Request::builder().method(Method::GET).uri("/og-card.png").body(Body::empty()).unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(resp.headers().get("x-content-type-options").unwrap(), "nosniff");

    // Reject empty/unverified Google token cleanly without 500
    let (status, err) = json_request(
        &app,
        Method::POST,
        "/api/auth/google",
        None,
        Some(json!({ "credential": "not-a-valid-jwt" })),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(err["error"]["code"], "unauthorized");
}

#[tokio::test]
async fn admin_console_security_and_visit_tracking() {
    // 1. Disabled when ADMIN_TOKEN is unset
    let (disabled_app, _) = test_app().await;
    let req = Request::builder()
        .method(Method::GET)
        .uri("/api/admin/overview")
        .header("x-admin-token", "anything")
        .body(Body::empty())
        .unwrap();
    let resp = disabled_app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);

    // 2. Enabled with ADMIN_TOKEN
    let cfg = AppConfig {
        host: "127.0.0.1".to_string(),
        port: 0,
        database_path: ":memory:".to_string(),
        app_secret: "admin-test-secret".to_string(),
        cors_origin: "*".to_string(),
        seed_demo: true,
        turso_url: None,
        turso_token: None,
        google_client_id: None,
        public_base_url: Some("https://human-benchmark-v2.onrender.com".to_string()),
        google_site_verification: None,
        admin_token: Some("super-secret-admin-token".to_string()),
        admin_email: Some("aditya.on.windows10@gmail.com".to_string()),
        ads: AdConfig::default(),
    };
    let state = AppState::build(cfg).await.expect("admin state");
    // Seed a Google-verified admin session and a non-admin Google session directly
    let (admin_google_tok, other_google_tok) = state
        .db
        .with_writer(|conn| {
            let (u1, _) = human_benchmark_v2_server::db::login_or_register_google_user(
                conn,
                "gsub_admin_1",
                "aditya.on.windows10@gmail.com",
                Some("Aditya Admin"),
                None,
                None,
            )?;
            let (raw1, hash1) = human_benchmark_v2_server::auth::generate_token();
            human_benchmark_v2_server::db::create_session(conn, &u1.id, &hash1)?;

            let (u2, _) = human_benchmark_v2_server::db::login_or_register_google_user(
                conn,
                "gsub_other_2",
                "random@gmail.com",
                Some("Random"),
                None,
                None,
            )?;
            let (raw2, hash2) = human_benchmark_v2_server::auth::generate_token();
            human_benchmark_v2_server::db::create_session(conn, &u2.id, &hash2)?;
            Ok((raw1, raw2))
        })
        .unwrap();
    let app = build_router(state);

    // Non-admin Google user -> 403
    let (status, _) = json_request(
        &app,
        Method::GET,
        "/api/admin/overview",
        Some(&other_google_tok),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::FORBIDDEN);

    // Authorized Google user -> 200 (no x-admin-token needed!)
    let (status, g_body) = json_request(
        &app,
        Method::GET,
        "/api/admin/overview",
        Some(&admin_google_tok),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(g_body["summary"]["demo_players_in_db"], 14);

    // Missing/wrong token -> 401
    let (status, _) = json_request(&app, Method::GET, "/api/admin/overview", None, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let req = Request::builder()
        .method(Method::GET)
        .uri("/api/admin/overview")
        .header("x-admin-token", "wrong-token")
        .body(Body::empty())
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);

    // Record real visits (and verify /admin is ignored)
    let (status, v1) = json_request(
        &app,
        Method::POST,
        "/api/analytics/visit",
        None,
        Some(json!({ "path": "/", "visitor_id": "visitor_abc_123", "referrer": "https://linkedin.com/" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(v1["recorded"], true);

    let (status, v2) = json_request(
        &app,
        Method::POST,
        "/api/analytics/visit",
        None,
        Some(json!({ "path": "/leaderboard", "visitor_id": "visitor_abc_123" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(v2["recorded"], true);

    let (status, v_admin) = json_request(
        &app,
        Method::POST,
        "/api/analytics/visit",
        None,
        Some(json!({ "path": "/admin", "visitor_id": "visitor_abc_123" })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(v_admin["recorded"], false);

    // Valid bot visit should not inflate human counts
    let req = Request::builder()
        .method(Method::POST)
        .uri("/api/analytics/visit")
        .header("content-type", "application/json")
        .header("user-agent", "Googlebot/2.1")
        .body(Body::from(json!({ "path": "/", "visitor_id": "bot_visitor_1" }).to_string()))
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    // Add a real named player
    let (status, _) = json_request(
        &app,
        Method::POST,
        "/api/auth/enter",
        None,
        Some(json!({ "display_name": "Riya", "age": 21 })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);

    // Authorized overview check
    let req = Request::builder()
        .method(Method::GET)
        .uri("/api/admin/overview")
        .header("x-admin-token", "super-secret-admin-token")
        .body(Body::empty())
        .unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = serde_json::from_slice::<Value>(
        &resp.into_body().collect().await.unwrap().to_bytes(),
    )
    .unwrap();
    assert_eq!(body["summary"]["unique_visitors"], 1);
    assert_eq!(body["summary"]["total_page_views"], 2);
    assert_eq!(body["summary"]["bot_page_views"], 1);
    assert_eq!(body["summary"]["real_players"], 3); // Aditya Admin + Random + Riya
    assert_eq!(body["summary"]["real_named_players"], 3);
    assert_eq!(body["summary"]["demo_players_in_db"], 14);
    assert!(body["summary"]["total_players"].as_i64().unwrap() >= 17);
    assert_eq!(body["daily_traffic"].as_array().unwrap().len(), 14);
    assert!(!body["game_stats"].as_array().unwrap().is_empty());
    assert!(!body["recent_activity"].as_array().unwrap().is_empty());

    // Purge demo players -> removes exactly the 14 seeded accounts and leaves all 3 real users untouched
    let (status, purge) = json_request(
        &app,
        Method::POST,
        "/api/admin/purge-demo",
        Some(&admin_google_tok),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(purge["purged_players"], 14);

    let (status, after) = json_request(
        &app,
        Method::GET,
        "/api/admin/overview",
        Some(&admin_google_tok),
        None,
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(after["summary"]["demo_players_in_db"], 0);
    assert_eq!(after["summary"]["real_players"], 3);

    // /admin HTML must be noindex, nofollow
    let req = Request::builder().method(Method::GET).uri("/admin").body(Body::empty()).unwrap();
    let resp = app.clone().oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let html = String::from_utf8(resp.into_body().collect().await.unwrap().to_bytes().to_vec()).unwrap();
    assert!(html.contains("noindex, nofollow"));
}
