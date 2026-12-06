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
    let url = format!("{}{}", state.backend_url, backend_path(request.uri()));
    let headers = forward_headers(request.headers(), bearer.as_deref());

    let body = match axum::body::to_bytes(request.into_body(), 8 * 1024 * 1024).await {
        Ok(bytes) => bytes,
        Err(_) => return (StatusCode::BAD_REQUEST, "request body too large").into_response(),
    };

    let mut builder = state.http.request(method.clone(), &url).headers(headers);
    if method != Method::GET && method != Method::HEAD {
        builder = builder.body(body);
    }

    let upstream = match builder.send().await {
        Ok(response) => response,
        Err(_) => return bad_gateway("Failed to fetch from backend"),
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
