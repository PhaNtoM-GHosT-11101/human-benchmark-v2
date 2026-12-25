use std::sync::Arc;

use axum::{
    body::Body,
    extract::State,
    http::{header, HeaderMap, StatusCode, Uri},
    response::{IntoResponse, Response},
};
use human_benchmark_v2_core::games::GameId;
use rust_embed::Embed;
use serde_json::json;

use crate::routes::health::resolve_base_url;
use crate::state::AppState;

#[derive(Embed)]
#[folder = "../../web/dist"]
struct StaticAssets;

struct SeoMeta {
    title: String,
    description: String,
    keywords: String,
    canonical_path: String,
}

fn plain_game_name(id: GameId) -> &'static str {
    match id {
        GameId::ReactionTime => "Reaction Time Test",
        GameId::AimTrainer => "Aim Trainer Test",
        GameId::TypingSpeed => "Typing Speed Test (WPM)",
        GameId::VerbalMemory => "Verbal Memory Test",
        GameId::Wordle => "Wordle (5-Letter Word Game)",
        GameId::ChimpTest => "Chimp Test",
        GameId::VisualMemory => "Visual Memory Test",
        GameId::SequenceMemory => "Sequence Memory Test",
        GameId::NumberMemory => "Number Memory Test",
        GameId::PerceptCount => "Dot Swarm Estimation Test",
        GameId::PerceptTrack => "Ball Track Extrapolation Test",
        GameId::PerceptAngle => "Angle Match Perceptual Test",
        GameId::PerceptTempo => "Beat Tempo Rhythm Test",
        GameId::PerceptSplit => "Line Split Precision Test",
    }
}

fn seo_for_path(path: &str) -> SeoMeta {
    if let Some(slug) = path.strip_prefix("/play/")
        && let Some(gid) = GameId::parse(slug)
    {
        let spec = gid.spec();
        let friendly = plain_game_name(gid);
        return SeoMeta {
            title: format!("{friendly} — Human Benchmark v2"),
            description: format!(
                "Play {friendly} on Human Benchmark v2. {} Global pool average: {:.0} {}. Instant percentile curve & age-bracket rankings.",
                spec.tagline, spec.prior_mean, spec.unit
            ),
            keywords: format!(
                "{}, {}, human benchmark v2, cognitive test, brain benchmark, age bracket percentile",
                friendly.to_lowercase(),
                spec.slug.replace('_', " ")
            ),
            canonical_path: format!("/play/{}", spec.slug),
        };
    }

    match path {
        "/daily" => SeoMeta {
            title: "Daily 5-Round Brain Challenge — Human Benchmark v2".to_string(),
            description: "Play today's global deterministic 5-round perceptual challenge across Dot Swarm, Ball Track, Angle Match, Beat Tempo, and Line Split.".to_string(),
            keywords: "daily brain test, perceptle daily challenge, human benchmark v2 daily, cognitive puzzle".to_string(),
            canonical_path: "/daily".to_string(),
        },
        "/combine" => SeoMeta {
            title: "5-Test Brain Sprint — Human Benchmark v2".to_string(),
            description: "Complete a continuous 3-minute cognitive gauntlet: Reaction Time, Aim Trainer, Chimp Test, Number Memory, and Typing Speed.".to_string(),
            keywords: "brain sprint, cognitive gauntlet, human benchmark combine, neuro index".to_string(),
            canonical_path: "/combine".to_string(),
        },
        "/leaderboard" => SeoMeta {
            title: "Global Standings & Age Bracket Rankings — Human Benchmark v2".to_string(),
            description: "Explore live global rankings, Neuro-Index scores, and age-bracket brain benchmarks from <18 to 45+.".to_string(),
            keywords: "human benchmark leaderboard, reaction time by age, global brain rankings".to_string(),
            canonical_path: "/leaderboard".to_string(),
        },
        "/archive" => SeoMeta {
            title: "Daily Challenge Archive — Human Benchmark v2".to_string(),
            description: "Replay past UTC Daily Perceptual Calibration gauntlets and beat historical scores.".to_string(),
            keywords: "daily challenge archive, perceptual puzzle archive, human benchmark v2".to_string(),
            canonical_path: "/archive".to_string(),
        },
        "/admin" => SeoMeta {
            title: "Admin Telemetry — Human Benchmark v2".to_string(),
            description: "Private administrator analytics console.".to_string(),
            keywords: "admin".to_string(),
            canonical_path: "/admin".to_string(),
        },
        "/advertise" => SeoMeta {
            title: "Advertise & Sponsorships — Human Benchmark v2".to_string(),
            description: "AdSense configuration, /ads.txt verification, and distraction-free sponsorship placements on Human Benchmark v2.".to_string(),
            keywords: "advertise human benchmark v2, cognitive platform sponsorship".to_string(),
            canonical_path: "/advertise".to_string(),
        },
        "/privacy" => SeoMeta {
            title: "Privacy Policy — Human Benchmark v2".to_string(),
            description: "Privacy practices, local storage, Google Sign-In, and advertising disclosures for Human Benchmark v2.".to_string(),
            keywords: "human benchmark v2 privacy policy".to_string(),
            canonical_path: "/privacy".to_string(),
        },
        "/terms" => SeoMeta {
            title: "Terms of Service — Human Benchmark v2".to_string(),
            description: "Fair play verification, telemetry integrity, and terms of use for Human Benchmark v2.".to_string(),
            keywords: "human benchmark v2 terms".to_string(),
            canonical_path: "/terms".to_string(),
        },
        _ => SeoMeta {
            title: "Human Benchmark v2 — Reaction Time, Aim, Memory & Brain Tests".to_string(),
            description: "Benchmark your reaction time in milliseconds, aim trainer precision, chimp memory, typing WPM, visual memory, and daily brain challenges across global age brackets.".to_string(),
            keywords: "human benchmark, human benchmark v2, reaction time test, aim trainer, chimp test, typing speed test, visual memory test, number memory, sequence memory, verbal memory, perceptle, brain age test".to_string(),
            canonical_path: "/".to_string(),
        },
    }
}

fn escape_html_attr(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn replace_tag_or_attr(html: &str, prefix: &str, suffix: &str, replacement: &str) -> String {
    if let Some(start) = html.find(prefix)
        && let Some(rel_end) = html[start + prefix.len()..].find(suffix)
    {
        let end = start + prefix.len() + rel_end;
        let mut out = String::with_capacity(html.len() + replacement.len());
        out.push_str(&html[..start + prefix.len()]);
        out.push_str(replacement);
        out.push_str(&html[end..]);
        return out;
    }
    html.to_string()
}

fn render_seo_html(
    raw_bytes: &[u8],
    base_url: &str,
    path: &str,
    site_verification: Option<&str>,
) -> Vec<u8> {
    let Ok(mut html) = String::from_utf8(raw_bytes.to_vec()) else {
        return raw_bytes.to_vec();
    };

    let meta = seo_for_path(path);
    let canonical = if meta.canonical_path == "/" {
        format!("{base_url}/")
    } else {
        format!("{base_url}{}", meta.canonical_path)
    };
    let esc_title = escape_html_attr(&meta.title);
    let esc_desc = escape_html_attr(&meta.description);
    let esc_kw = escape_html_attr(&meta.keywords);
    let esc_canon = escape_html_attr(&canonical);

    html = replace_tag_or_attr(&html, "<title>", "</title>", &esc_title);
    html = replace_tag_or_attr(
        &html,
        "<meta name=\"description\" content=\"",
        "\"",
        &esc_desc,
    );
    html = replace_tag_or_attr(
        &html,
        "<meta property=\"og:title\" content=\"",
        "\"",
        &esc_title,
    );
    html = replace_tag_or_attr(
        &html,
        "<meta property=\"og:description\" content=\"",
        "\"",
        &esc_desc,
    );
    html = replace_tag_or_attr(
        &html,
        "<meta name=\"twitter:title\" content=\"",
        "\"",
        &esc_title,
    );
    html = replace_tag_or_attr(
        &html,
        "<meta name=\"twitter:description\" content=\"",
        "\"",
        &esc_desc,
    );

    let json_ld = json!({
        "@context": "https://schema.org",
        "@graph": [
            {
                "@type": "WebApplication",
                "name": "Human Benchmark v2",
                "url": format!("{base_url}/"),
                "applicationCategory": "GameApplication",
                "operatingSystem": "Web, Windows, Linux, Android, iOS",
                "offers": {
                    "@type": "Offer",
                    "price": "0",
                    "priceCurrency": "USD"
                },
                "description": meta.description
            },
            {
                "@type": "FAQPage",
                "mainEntity": [
                    {
                        "@type": "Question",
                        "name": "What is a good average human reaction time?",
                        "acceptedAnswer": {
                            "@type": "Answer",
                            "text": "The average human visual reaction time sits around 240 to 270 ms, while competitive gamers and trained sprinters often score between 155 and 205 ms."
                        }
                    },
                    {
                        "@type": "Question",
                        "name": "What tests are included in Human Benchmark v2?",
                        "acceptedAnswer": {
                            "@type": "Answer",
                            "text": "Human Benchmark v2 features 14 interactive disciplines: Reaction Time, Aim Trainer, Chimp Test, Visual Memory, Number Memory, Sequence Memory, Verbal Memory, Typing Speed, Wordle, plus 5 daily perceptual challenges (Dot Swarm, Ball Track, Angle Match, Beat Tempo, and Line Split)."
                        }
                    },
                    {
                        "@type": "Question",
                        "name": "How are scores normalized across tests and age brackets?",
                        "acceptedAnswer": {
                            "@type": "Answer",
                            "text": "Every raw metric is calibrated onto a 0 to 100 scale and aggregated into a 0 to 1000 Neuro-Index across five cognitive pillars: Reflex, Memory, Precision, Perception, and Flow, segmented into live age brackets from <18 to 45+."
                        }
                    }
                ]
            }
        ]
    });

    let og_image = escape_html_attr(&format!("{base_url}/og-card.png"));
    let verification_tag = site_verification
        .map(|code| {
            format!(
                "<meta name=\"google-site-verification\" content=\"{}\" />\n    ",
                escape_html_attr(code)
            )
        })
        .unwrap_or_default();

    let robots_content = if path == "/admin" || path.starts_with("/admin/") {
        "noindex, nofollow"
    } else {
        "index, follow, max-image-preview:large"
    };
    let seo_head_extra = format!(
        "{verification_tag}<link rel=\"canonical\" href=\"{esc_canon}\" />\n    \
         <meta name=\"robots\" content=\"{robots_content}\" />\n    \
         <meta name=\"keywords\" content=\"{esc_kw}\" />\n    \
         <meta property=\"og:site_name\" content=\"Human Benchmark v2\" />\n    \
         <meta property=\"og:url\" content=\"{esc_canon}\" />\n    \
         <meta property=\"og:image\" content=\"{og_image}\" />\n    \
         <meta property=\"og:image:width\" content=\"1200\" />\n    \
         <meta property=\"og:image:height\" content=\"630\" />\n    \
         <meta name=\"twitter:image\" content=\"{og_image}\" />\n    \
         <script type=\"application/ld+json\">{}</script>\n  </head>",
        json_ld
    );
    html = html.replacen("</head>", &seo_head_extra, 1);

    let crawler_fallback = "<noscript><main><h1>Human Benchmark v2</h1><p>Measure your reaction time, aim trainer speed, chimp memory, typing speed WPM, Wordle, visual memory, number memory, sequence memory, verbal memory, and daily perceptual challenges.</p><ul><li><a href=\"/play/reaction_time\">Reaction Time Test</a></li><li><a href=\"/play/aim_trainer\">Aim Trainer Test</a></li><li><a href=\"/play/typing_speed\">Typing Speed Test</a></li><li><a href=\"/play/wordle\">Wordle</a></li><li><a href=\"/play/chimp_test\">Chimp Test</a></li><li><a href=\"/play/visual_memory\">Visual Memory Test</a></li><li><a href=\"/play/number_memory\">Number Memory Test</a></li><li><a href=\"/play/sequence_memory\">Sequence Memory Test</a></li><li><a href=\"/play/verbal_memory\">Verbal Memory Test</a></li><li><a href=\"/daily\">Daily Challenge</a></li><li><a href=\"/leaderboard\">Global Standings</a></li></ul></main></noscript></body>";
    html = html.replacen("</body>", crawler_fallback, 1);

    html.into_bytes()
}

pub async fn static_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    uri: Uri,
) -> Response {
    let raw_path = uri.path();
    let trimmed = raw_path.trim_start_matches('/');
    let requested = if trimmed.is_empty() { "index.html" } else { trimmed };

    if requested != "index.html"
        && let Some(content) = StaticAssets::get(requested)
    {
        return serve_embedded(requested, content.data.into_owned());
    }

    // SPA / route-aware SEO fallback (skip /api/* and /ws/*)
    if !requested.starts_with("api/")
        && !requested.starts_with("ws/")
        && let Some(index) = StaticAssets::get("index.html")
    {
        let base_url = resolve_base_url(&headers, state.config.public_base_url.as_deref());
        let body = render_seo_html(
            &index.data,
            &base_url,
            raw_path,
            state.config.google_site_verification.as_deref(),
        );
        return serve_embedded("index.html", body);
    }

    (StatusCode::NOT_FOUND, "Not Found").into_response()
}

fn serve_embedded(path: &str, bytes: Vec<u8>) -> Response {
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    let cache = if path.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime.as_ref())
        .header(header::CACHE_CONTROL, cache)
        .body(Body::from(bytes))
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Asset error").into_response())
}
