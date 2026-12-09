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

//! `/api/*` proxy: strips the `/api` prefix, forwards to FastAPI and attaches
//! the service identity's bearer token. The browser has no login and no token;
//! a stale `sentinel_token` cookie from an older build is dropped.

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

use crate::auth_paths::strip_auth_cookie;
use crate::AppState;

fn bad_gateway(message: &str) -> Response {
    let mut response = (StatusCode::BAD_GATEWAY, Json(json!({"error": message}))).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

/// Per-request budget. Long-running operations get their own budget; everything
/// else fails fast rather than holding a browser connection open for a minute.
fn timeout_for(path: &str) -> std::time::Duration {
    // Lab runs seed and scan a bounded universe: seconds to minutes, not 30s.
    if path.starts_with("/ops/lab/") {
        return std::time::Duration::from_secs(180);
    }
    if path.starts_with("/assistant/") {
        return std::time::Duration::from_secs(60);
    }
    std::time::Duration::from_secs(30)
}

fn backend_path(uri: &axum::http::Uri) -> String {
    let path = uri.path();
    let stripped = path.strip_prefix("/api").unwrap_or(path);
    let query = uri
        .query()
        .map(|value| format!("?{value}"))
        .unwrap_or_default();
    format!("/{}{}", stripped.trim_start_matches('/'), query)
}

fn forward_headers(headers: &HeaderMap, bearer: Option<&str>) -> HeaderMap {
    let mut forwarded = HeaderMap::new();
    for name in [
        header::ACCEPT,
        header::CONTENT_TYPE,
        header::ORIGIN,
        header::REFERER,
    ] {
        if let Some(value) = headers.get(&name) {
            forwarded.insert(name, value.clone());
        }
    }

    // The service identity wins over any client-supplied Authorization header:
    // the browser is not allowed to impersonate another principal.
    if let Some(token) = bearer {
        if let Ok(value) = HeaderValue::from_str(&format!("Bearer {token}")) {
            forwarded.insert(header::AUTHORIZATION, value);
        }
    }

    let remaining_cookies =
        strip_auth_cookie(headers.get(header::COOKIE).and_then(|v| v.to_str().ok()));
    if !remaining_cookies.is_empty() {
        if let Ok(value) = HeaderValue::from_str(&remaining_cookies) {
            forwarded.insert(header::COOKIE, value);
        }
    }
    forwarded
}

pub async fn proxy(State(state): State<AppState>, request: Request) -> Response {
    let bearer = match state.service.bearer(&state.http, &state.backend_url).await {
        Ok(token) => token,
        Err(message) => {
            // Configured service credentials but login failed: fail closed with a
            // visible error instead of forwarding an anonymous request.
            return bad_gateway(&format!("Service authentication error: {message}"));
        }
    };

    let method = request.method().clone();
    let path = backend_path(request.uri());
    let url = format!("{}{}", state.backend_url, path);
    let headers = forward_headers(request.headers(), bearer.as_deref());

    let body = match axum::body::to_bytes(request.into_body(), 8 * 1024 * 1024).await {
        Ok(bytes) => bytes,
        Err(_) => return (StatusCode::BAD_REQUEST, "request body too large").into_response(),
    };

    let mut builder = state
        .http
        .request(method.clone(), &url)
        .timeout(timeout_for(&path))
        .headers(headers);
    if method != Method::GET && method != Method::HEAD {
        builder = builder.body(body);
    }

    let upstream = match builder.send().await {
        Ok(response) => response,
        Err(error) => {
            // Distinguish a timeout from a hard connection failure: the UI copy
            // and the operator's next step differ.
            let message = if error.is_timeout() {
                format!(
                    "Backend timed out after {}s on {path}",
                    timeout_for(&path).as_secs()
                )
            } else {
                format!("Failed to fetch from backend: {error}")
            };
            return bad_gateway(&message);
        }
    };

    let status = upstream.status();
    let content_type = upstream.headers().get(header::CONTENT_TYPE).cloned();
    let bytes = match upstream.bytes().await {
        Ok(bytes) => bytes,
        Err(_) => return StatusCode::BAD_GATEWAY.into_response(),
    };

    let mut response = Response::new(Body::from(bytes));
    *response.status_mut() = status;
    if let Some(content_type) = content_type {
        response
            .headers_mut()
            .insert(header::CONTENT_TYPE, content_type);
    }
    response
}
