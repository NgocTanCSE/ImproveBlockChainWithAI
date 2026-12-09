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

//! Service identity for the axum tier.
//!
//! The browser never logs in and never holds a token. Instead this process
//! authenticates to FastAPI once with the configured service account and
//! caches the JWT, refreshing it shortly before expiry. If no service account
//! is configured (the explicit `AUTH_DISABLED` local mode) requests are
//! forwarded without an Authorization header and FastAPI decides.

use std::time::{Duration, Instant};

use tokio::sync::RwLock;

const REFRESH_MARGIN: Duration = Duration::from_secs(300);

#[derive(Clone)]
struct CachedToken {
    value: String,
    refresh_at: Instant,
}

pub struct ServiceAuth {
    username: Option<String>,
    password: Option<String>,
    cached: std::sync::Arc<RwLock<Option<CachedToken>>>,
}

impl Clone for ServiceAuth {
    fn clone(&self) -> Self {
        Self {
            username: self.username.clone(),
            password: self.password.clone(),
            cached: self.cached.clone(),
        }
    }
}

impl ServiceAuth {
    /// Explicit constructor for tests and embedders.
    pub fn new(username: Option<String>, password: Option<String>) -> Self {
        Self {
            username,
            password,
            cached: std::sync::Arc::new(RwLock::new(None)),
        }
    }

    pub fn from_env() -> Self {
        let username = std::env::var("SERVICE_USERNAME")
            .ok()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        let password = std::env::var("SERVICE_PASSWORD")
            .ok()
            .filter(|value| !value.is_empty());
        Self {
            username,
            password,
            cached: std::sync::Arc::new(RwLock::new(None)),
        }
    }

    pub fn configured(&self) -> bool {
        self.username.is_some() && self.password.is_some()
    }

    /// Return a usable bearer token, refreshing the cache when needed.
    ///
    /// `Ok(None)` means "no service account configured" (dev no-auth mode), not
    /// a failure. `Err` means credentials are configured but login failed; the
    /// caller must surface that instead of silently serving unauthenticated
    /// requests.
    pub async fn bearer(
        &self,
        http: &reqwest::Client,
        backend_url: &str,
    ) -> Result<Option<String>, String> {
        if !self.configured() {
            return Ok(None);
        }

        if let Some(cached) = self.cached.read().await.as_ref() {
            if Instant::now() < cached.refresh_at {
                return Ok(Some(cached.value.clone()));
            }
        }

        let mut guard = self.cached.write().await;
        // Another request may have refreshed while we waited for the lock.
        if let Some(cached) = guard.as_ref() {
            if Instant::now() < cached.refresh_at {
                return Ok(Some(cached.value.clone()));
            }
        }

        let username = self.username.clone().unwrap_or_default();
        let password = self.password.clone().unwrap_or_default();
        let form = [("username", username), ("password", password)];
        let response = http
            .post(format!("{backend_url}/auth/login"))
            .form(&form)
            .send()
            .await
            .map_err(|_| "service authentication unreachable".to_string())?;

        if !response.status().is_success() {
            return Err(format!(
                "service authentication failed (HTTP {})",
                response.status().as_u16()
            ));
        }

        let payload: serde_json::Value = response
            .json()
            .await
            .map_err(|_| "service authentication returned invalid JSON".to_string())?;
        let token = payload
            .get("access_token")
            .and_then(|value| value.as_str())
            .filter(|value| !value.is_empty())
            .ok_or_else(|| "service authentication returned no token".to_string())?;

        let ttl = payload
            .get("expires_in")
            .and_then(|value| value.as_u64())
            .map(Duration::from_secs)
            .unwrap_or(Duration::from_secs(3600));
        let refresh_at = Instant::now()
            + ttl
                .saturating_sub(REFRESH_MARGIN)
                .max(Duration::from_secs(30));

        *guard = Some(CachedToken {
            value: token.to_string(),
            refresh_at,
        });
        Ok(Some(token.to_string()))
    }
}
