//! Login/logout handlers: browser keeps an httpOnly cookie, backend gets a form.

use axum::extract::State;
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Deserialize;
use serde_json::json;

use crate::auth_paths::{AUTH_COOKIE_MAX_AGE_SECONDS, AUTH_COOKIE_NAME};
use crate::AppState;

#[derive(Deserialize)]
pub struct LoginBody {
    pub username: Option<String>,
    pub password: Option<String>,
}

fn generic_401() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({"error": "Invalid username or password"})),
    )
        .into_response()
}

pub async fn login(State(state): State<AppState>, Json(body): Json<LoginBody>) -> Response {
    let username = body.username.unwrap_or_default().trim().to_string();
    let password = body.password.unwrap_or_default();
    if username.is_empty() || password.is_empty() {
        return generic_401();
    }

    let form = [("username", username), ("password", password)];
    let response = match state
        .http
        .post(format!("{}/auth/login", state.backend_url))
        .form(&form)
        .send()
        .await
    {
        Ok(response) => response,
        Err(_) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({"error": "Authentication service unavailable"})),
            )
                .into_response()
        }
    };

    if !response.status().is_success() {
        // Never echo backend detail: login failures stay generic.
        return generic_401();
    }

    let payload: serde_json::Value = match response.json().await {
        Ok(value) => value,
        Err(_) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(json!({"error": "Authentication service returned an invalid response"})),
            )
                .into_response()
        }
    };

    let token = payload
        .get("access_token")
        .and_then(|value| value.as_str())
        .unwrap_or_default();
    if token.is_empty() {
        return (
            StatusCode::BAD_GATEWAY,
            Json(json!({"error": "Authentication service returned no token"})),
        )
            .into_response();
    }

    let mut response = Json(json!({
        "user": payload.get("user").cloned().unwrap_or(serde_json::Value::Null),
        "token_type": "bearer",
        "expires_in": AUTH_COOKIE_MAX_AGE_SECONDS,
    }))
    .into_response();

    if let Ok(cookie) = HeaderValue::from_str(&state.cookie_header(token)) {
        response.headers_mut().append(header::SET_COOKIE, cookie);
    }
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

pub async fn logout(State(state): State<AppState>) -> Response {
    let mut cookie = format!("{AUTH_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax");
    if state.production {
        cookie.push_str("; Secure");
    }
    let mut response = StatusCode::NO_CONTENT.into_response();
    if let Ok(value) = HeaderValue::from_str(&cookie) {
        response.headers_mut().append(header::SET_COOKIE, value);
    }
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
