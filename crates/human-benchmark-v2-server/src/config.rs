use rand::RngCore;
use serde::Serialize;
use std::env;

#[derive(Debug, Clone, Default, Serialize)]
pub struct AdSlotsConfig {
    pub home: Option<String>,
    pub result: Option<String>,
    pub board: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct DirectSponsorConfig {
    pub name: String,
    pub tagline: String,
    pub url: String,
}

#[derive(Debug, Clone)]
pub struct AdConfig {
    pub ads_enabled: bool,
    pub adsense_client: Option<String>,
    pub slots: AdSlotsConfig,
    pub ads_txt_content: Option<String>,
    pub direct_sponsor: Option<DirectSponsorConfig>,
    pub contact_email: String,
}

impl Default for AdConfig {
    fn default() -> Self {
        Self {
            ads_enabled: true,
            adsense_client: None,
            slots: AdSlotsConfig::default(),
            ads_txt_content: None,
            direct_sponsor: None,
            contact_email: "contact@humanbenchmarkv2.app".to_string(),
        }
    }
}

impl AdConfig {
    pub fn from_env() -> Self {
        let opt_env = |key: &str| {
            env::var(key)
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        };

        let ads_enabled = env::var("ADS_ENABLED")
            .map(|v| v != "0" && !v.eq_ignore_ascii_case("false"))
            .unwrap_or(true);
        let adsense_client = opt_env("ADSENSE_CLIENT");
        let slots = AdSlotsConfig {
            home: opt_env("ADSENSE_SLOT_HOME"),
            result: opt_env("ADSENSE_SLOT_RESULT"),
            board: opt_env("ADSENSE_SLOT_BOARD"),
        };
        let ads_txt_content = opt_env("ADS_TXT_CONTENT");

        let direct_sponsor = match (opt_env("SPONSOR_NAME"), opt_env("SPONSOR_URL")) {
            (Some(name), Some(url)) => Some(DirectSponsorConfig {
                name,
                tagline: opt_env("SPONSOR_TAGLINE")
                    .unwrap_or_else(|| "Featured brain & productivity partner".to_string()),
                url,
            }),
            _ => None,
        };

        let contact_email =
            opt_env("CONTACT_EMAIL").unwrap_or_else(|| "contact@humanbenchmarkv2.app".to_string());

        Self {
            ads_enabled,
            adsense_client,
            slots,
            ads_txt_content,
            direct_sponsor,
            contact_email,
        }
    }

    pub fn resolved_ads_txt(&self) -> String {
        if let Some(custom) = &self.ads_txt_content {
            return format!("{}\n", custom.trim());
        }
        if let Some(client) = &self.adsense_client {
            let pub_id = client.strip_prefix("ca-").unwrap_or(client.as_str());
            return format!("google.com, {pub_id}, DIRECT, f08c47fec0942fa0\n");
        }
        "# Configure ADSENSE_CLIENT or ADS_TXT_CONTENT environment variables to serve your publisher record.\n".to_string()
    }
}

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub database_path: String,
    pub app_secret: String,
    pub cors_origin: String,
    pub seed_demo: bool,
    pub turso_url: Option<String>,
    pub turso_token: Option<String>,
    pub google_client_id: Option<String>,
    pub public_base_url: Option<String>,
    pub google_site_verification: Option<String>,
    pub admin_token: Option<String>,
    pub admin_email: Option<String>,
    pub ads: AdConfig,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let opt_env = |key: &str| {
            env::var(key)
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        };
        let host = env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let port = env::var("PORT")
            .ok()
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(8080);
        let database_path =
            env::var("DATABASE_PATH").unwrap_or_else(|_| "human-benchmark-v2.db".to_string());
        let app_secret = env::var("APP_SECRET").unwrap_or_else(|_| {
            let mut bytes = [0u8; 32];
            rand::thread_rng().fill_bytes(&mut bytes);
            hex::encode(bytes)
        });
        let cors_origin = env::var("CORS_ORIGIN").unwrap_or_else(|_| "*".to_string());
        let seed_demo = env::var("SEED_DEMO")
            .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
            .unwrap_or(false);
        let turso_url = opt_env("TURSO_DATABASE_URL");
        let turso_token = opt_env("TURSO_AUTH_TOKEN");
        let google_client_id = opt_env("GOOGLE_CLIENT_ID");
        let public_base_url = opt_env("PUBLIC_BASE_URL")
            .map(|u| u.trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty());
        let google_site_verification = opt_env("GOOGLE_SITE_VERIFICATION");
        let admin_token = opt_env("ADMIN_TOKEN");
        let admin_email = match env::var("ADMIN_EMAIL") {
            Ok(raw) => {
                let t = raw.trim().to_string();
                if t.is_empty() || t.eq_ignore_ascii_case("off") || t.eq_ignore_ascii_case("none") {
                    None
                } else {
                    Some(t)
                }
            }
            Err(_) => Some("aditya.on.windows10@gmail.com".to_string()),
        };

        Self {
            host,
            port,
            database_path,
            app_secret,
            cors_origin,
            seed_demo,
            turso_url,
            turso_token,
            google_client_id,
            public_base_url,
            google_site_verification,
            admin_token,
            admin_email,
            ads: AdConfig::from_env(),
        }
    }
}
