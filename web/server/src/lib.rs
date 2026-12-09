// Copyright 2026 Blockchain AI Sentinel contributors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

//! Sentinel web server: SPA + `/api` proxy to FastAPI.
//!
//! Contract: tasks/plan-fe-rust.md. There is no browser login. The axum tier
//! authenticates to FastAPI with a service identity (`SERVICE_USERNAME` /
//! `SERVICE_PASSWORD`) and attaches the bearer token when proxying `/api/*`.

use axum::routing::{any, get};
use axum::{Json, Router};
use serde_json::json;

pub mod auth_paths;
pub mod proxy;
pub mod serve;
pub mod service_token;

pub use auth_paths::strip_auth_cookie;
pub use service_token::ServiceAuth;

#[derive(Clone)]
pub struct AppState {
    pub backend_url: String,
    pub dist_dir: String,
    pub production: bool,
    pub service: ServiceAuth,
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
            service: ServiceAuth::from_env(),
            // No global timeout: the proxy sets a per-request budget instead, so
            // a long Lab run (30-180s) is not cut off while a dashboard poll still
            // fails fast. See `proxy::timeout_for`.
            http: reqwest::Client::builder()
                .connect_timeout(std::time::Duration::from_secs(10))
                .build()
                .expect("reqwest client"),
        }
    }
}

async fn healthz() -> Json<serde_json::Value> {
    Json(json!({"status": "operational", "service": "sentinel-web"}))
}

pub fn app(state: AppState) -> Router {
    Router::new()
        .route("/healthz", get(healthz))
        .route("/api/{*path}", any(proxy::proxy))
        .fallback(serve::serve)
        .with_state(state)
}
