//! Scaffold: proves axum + trunk build in this environment.
//! Real routing/cookies/proxy is R1's job (tasks/plan-fe-rust.md).

use std::net::SocketAddr;

use axum::routing::get;
use axum::{Json, Router};
use serde_json::json;

pub const COOKIE_NAME: &str = "sentinel_token";

#[derive(Clone)]
pub struct AppState {
    pub backend_url: String,
    pub dist_dir: String,
    pub production: bool,
}

impl AppState {
    pub fn from_env() -> Self {
        Self {
            backend_url: std::env::var("BACKEND_URL")
                .unwrap_or_else(|_| "http://127.0.0.1:8000".into()),
            dist_dir: std::env::var("WEB_DIST_DIR").unwrap_or_else(|_| "dist".into()),
            production: std::env::var("APP_ENV").map(|v| v == "production").unwrap_or(false),
        }
    }

    pub fn cookie_header(&self, token: &str) -> String {
        let mut cookie = format!("{COOKIE_NAME}={token}; Path=/; Max-Age=3600; HttpOnly; SameSite=Lax");
        if self.production {
            cookie.push_str("; Secure");
        }
        cookie
    }
}

async fn healthz() -> Json<serde_json::Value> {
    Json(json!({"status": "operational", "service": "sentinel-web"}))
}

pub fn app() -> Router {
    Router::new().route("/healthz", get(healthz))
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let listener = tokio::net::TcpListener::bind("0.0.0.0:3001").await?;
    eprintln!("server listening on 0.0.0.0:3001");
    axum::serve(listener, app()).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cookie_is_httponly_and_secure_in_production() {
        let prod = AppState { backend_url: String::new(), dist_dir: String::new(), production: true };
        let cookie = prod.cookie_header("tok");
        assert!(cookie.contains("HttpOnly"));
        assert!(cookie.contains("Secure"));
        assert!(cookie.starts_with("sentinel_token="));
    }

    #[test]
    fn cookie_is_not_secure_outside_production() {
        let dev = AppState { backend_url: String::new(), dist_dir: String::new(), production: false };
        assert!(!dev.cookie_header("tok").contains("Secure"));
    }

    #[tokio::test]
    async fn healthz_responds() {
        use tower::ServiceExt;
        let response = app().oneshot(http::Request::builder().uri("/healthz").body(axum::body::Body::empty()).unwrap()).await.unwrap();
        assert_eq!(response.status(), 200);
    }
}
