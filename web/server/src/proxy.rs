//! `/api/*` proxy: strips the `/api` prefix, forwards to FastAPI and exchanges
//! the httpOnly cookie for an Authorization header. Mirrors the Next proxy.

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

use crate::auth_paths::{cookie_from_header, is_api_path, is_public_path, strip_auth_cookie};
use crate::AppState;

fn unauthorized() -> Response {
    let mut response = (
        StatusCode::UNAUTHORIZED,
        Json(json!({"error": "Unauthorized"})),
    )
        .into_response();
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

fn forward_headers(headers: &HeaderMap, cookie_token: Option<&str>) -> HeaderMap {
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

    if let Some(authorization) = headers.get(header::AUTHORIZATION) {
        forwarded.insert(header::AUTHORIZATION, authorization.clone());
    } else if let Some(token) = cookie_token {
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
    let cookie_token = request
        .headers()
        .get(header::COOKIE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| cookie_from_header(Some(value)));

    let has_bearer = request.headers().contains_key(header::AUTHORIZATION);
    let path = request.uri().path().to_string();
    if is_api_path(&path) && !is_public_path(&path) && cookie_token.is_none() && !has_bearer {
        return unauthorized();
    }

    let method = request.method().clone();
    let url = format!("{}{}", state.backend_url, backend_path(request.uri()));
    let headers = forward_headers(request.headers(), cookie_token.as_deref());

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
        Err(_) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({"error": "Failed to fetch from backend"})),
            )
                .into_response()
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
