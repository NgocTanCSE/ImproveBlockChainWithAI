//! Sentinel web server: SPA + auth cookies + `/api` proxy to FastAPI.
//!
//! Contract: tasks/plan-fe-rust.md. The browser never holds the token; the
//! login handler stores it in an httpOnly cookie and the proxy exchanges it for
//! `Authorization: Bearer` on the way to the backend.

use std::net::SocketAddr;

use axum::routing::{any, get, post};
use axum::{Json, Router};
use serde_json::json;

pub mod auth;
pub mod auth_paths;
pub mod proxy;
pub mod serve;

pub use auth_paths::{strip_auth_cookie, AUTH_COOKIE_MAX_AGE_SECONDS, AUTH_COOKIE_NAME};

#[derive(Clone)]
pub struct AppState {
    pub backend_url: String,
    pub dist_dir: String,
    pub production: bool,
    pub http: reqwest::Client,
}

impl AppState {
    pub fn from_env() -> Self {
        Self {
            backend_url: std::env::var("BACKEND_URL")
                .unwrap_or_else(|_| "http://127.0.0.1:8000".into())
                .trim_end_matches('/')
                .to_string(),
            dist_dir: std::env::var("WEB_DIST_DIR").unwrap_or_else(|_| "dist".into()),
            production: std::env::var("APP_ENV")
                .map(|value| value == "production")
                .unwrap_or(false),
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(30))
                .build()
                .expect("reqwest client"),
        }
    }

    pub fn cookie_header(&self, token: &str) -> String {
        let mut cookie = format!(
            "{AUTH_COOKIE_NAME}={token}; Path=/; Max-Age={AUTH_COOKIE_MAX_AGE_SECONDS}; \
             HttpOnly; SameSite=Lax"
        );
        if self.production {
            cookie.push_str("; Secure");
        }
        cookie
    }
}

async fn healthz() -> Json<serde_json::Value> {
    Json(json!({"status": "operational", "service": "sentinel-web"}))
}

pub fn app(state: AppState) -> Router {
    Router::new()
        .route("/healthz", get(healthz))
        .route("/api/auth/login", post(auth::login))
        .route("/api/auth/logout", post(auth::logout))
        .route("/auth/login", post(auth::login))
        .route("/auth/logout", post(auth::logout))
        .route("/api/{*path}", any(proxy::proxy))
        .fallback(serve::serve)
        .with_state(state)
}
