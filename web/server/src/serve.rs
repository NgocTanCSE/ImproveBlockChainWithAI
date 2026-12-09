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

//! Static file serving. There is no browser auth gate: every non-API route
//! serves the SPA shell. A stale `/login` bookmark is redirected into the
//! console so old links keep working.

use std::path::{Component, Path, PathBuf};

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;

use crate::auth_paths::{is_legacy_login_path, DASHBOARD_PATH};
use crate::AppState;

const INDEX: &str = "index.html";

fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|value| value.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("wasm") => "application/wasm",
        Some("json") => "application/json",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("map") => "application/json",
        _ => "application/octet-stream",
    }
}

fn safe_join(root: &Path, request_path: &str) -> Option<PathBuf> {
    let relative = request_path.trim_start_matches('/');
    let mut path = root.to_path_buf();
    for component in Path::new(relative).components() {
        match component {
            Component::Normal(part) => path.push(part),
            Component::CurDir => {}
            _ => return None,
        }
    }
    Some(path)
}

async fn file_response(path: PathBuf) -> Option<Response> {
    let bytes = tokio::fs::read(&path).await.ok()?;
    let mut response = Response::new(Body::from(bytes));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static(content_type(&path)),
    );
    Some(response)
}

pub async fn serve(State(state): State<AppState>, request: Request) -> Response {
    let path = request.uri().path().to_string();

    if path == "/" || is_legacy_login_path(&path) {
        return redirect(DASHBOARD_PATH);
    }

    serve_file(&state, &path).await
}

fn redirect(location: &str) -> Response {
    let mut response = StatusCode::SEE_OTHER.into_response();
    if let Ok(value) = HeaderValue::from_str(location) {
        response.headers_mut().insert(header::LOCATION, value);
    }
    response
}

async fn serve_file(state: &AppState, request_path: &str) -> Response {
    let root = Path::new(&state.dist_dir);
    let candidate = safe_join(root, request_path).unwrap_or_else(|| root.join(INDEX));

    if candidate.is_file() {
        if let Some(response) = file_response(candidate).await {
            return response;
        }
    }

    let index = root.join(INDEX);
    if let Some(response) = file_response(index).await {
        return response;
    }

    (StatusCode::NOT_FOUND, Json(json!({"error": "not found"}))).into_response()
}
