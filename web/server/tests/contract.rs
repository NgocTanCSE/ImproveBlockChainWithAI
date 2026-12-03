//! Contract tests for the axum frontend server: cookie attributes, proxy Bearer
//! injection, method/query/body forwarding, 303/401 matrix, 502 on outage.

use axum::body::Body;
use axum::http::{header, Request, StatusCode};
use axum::routing::{any, post};
use axum::{Json, Router};
use serde_json::json;
use tower::ServiceExt;

use server::{app, AppState};

async fn mock_backend() -> String {
    let router = Router::new()
        .route(
            "/auth/login",
            post(|headers: axum::http::HeaderMap, body: String| async move {
                if headers
                    .get(header::CONTENT_TYPE)
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or_default()
                    .contains("x-www-form-urlencoded")
                    && body.contains("username=alice")
                    && body.contains("password=secret")
                {
                    (
                        StatusCode::OK,
                        Json(json!({
                            "access_token": "tok-123",
                            "token_type": "bearer",
                            "expires_in": 86400,
                            "user": {"username": "alice", "role": "admin"}
                        })),
                    )
                } else {
                    (
                        StatusCode::UNAUTHORIZED,
                        Json(json!({"detail": "bad credentials"})),
                    )
                }
            }),
        )
        .fallback(any(|request: Request<Body>| async move {
            // Echo what reached the backend so the test can assert forwarding.
            let path = request.uri().path().to_string();
            let query = request.uri().query().unwrap_or_default().to_string();
            let method = request.method().to_string();
            let auth = request
                .headers()
                .get(header::AUTHORIZATION)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let cookie = request
                .headers()
                .get(header::COOKIE)
                .and_then(|v| v.to_str().ok())
                .unwrap_or("")
                .to_string();
            let body = axum::body::to_bytes(request.into_body(), 1024 * 1024)
                .await
                .unwrap_or_default();
            Json(json!({
                "method": method,
                "path": path,
                "query": query,
                "authorization": auth,
                "cookie": cookie,
                "body": String::from_utf8_lossy(&body),
            }))
        }))
        .with_state(());

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    format!("http://{addr}")
}

fn state(backend: String) -> AppState {
    AppState {
        backend_url: backend,
        dist_dir: test_dist_dir(),
        production: false,
        http: reqwest::Client::new(),
    }
}

/// Minimal `web/dist` so static-serving paths can be asserted without trunk.
fn test_dist_dir() -> String {
    let dir = std::env::temp_dir().join(format!("sentinel-test-dist-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(
        dir.join("index.html"),
        "<!doctype html><html><body><div id=\"app\"></div></body></html>",
    )
    .unwrap();
    std::fs::write(dir.join("app.css"), "body{color:#fff}").unwrap();
    dir.display().to_string()
}

fn request(method: &str, path: &str, cookie: Option<&str>) -> Request<Body> {
    let mut builder = Request::builder().method(method).uri(path);
    if let Some(cookie) = cookie {
        builder = builder.header(header::COOKIE, cookie);
    }
    builder.body(Body::empty()).unwrap()
}

#[tokio::test]
async fn login_sets_httponly_cookie_and_strips_token() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"username":"alice","password":"secret"}"#))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
    let set_cookie = response
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_string();
    assert!(
        set_cookie.contains("sentinel_token=tok-123"),
        "{set_cookie}"
    );
    assert!(set_cookie.contains("HttpOnly"), "{set_cookie}");
    assert!(set_cookie.contains("SameSite=Lax"), "{set_cookie}");

    let body = axum::body::to_bytes(response.into_body(), 1024 * 1024)
        .await
        .unwrap();
    let text = String::from_utf8_lossy(&body);
    assert!(!text.contains("tok-123"), "token leaked to browser: {text}");
    assert!(text.contains("alice"));
}

#[tokio::test]
async fn login_backend_failure_is_generic_401() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"username":"alice","password":"wrong"}"#))
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    let body = axum::body::to_bytes(response.into_body(), 1024 * 1024)
        .await
        .unwrap();
    assert!(!String::from_utf8_lossy(&body).contains("bad credentials"));
}

#[tokio::test]
async fn proxy_injects_bearer_and_strips_auth_cookie() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(request(
            "GET",
            "/api/wallets?limit=5",
            Some("keep=1; sentinel_token=tok-123"),
        ))
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
    let body = axum::body::to_bytes(response.into_body(), 1024 * 1024)
        .await
        .unwrap();
    let payload: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(payload["authorization"], "Bearer tok-123");
    assert_eq!(payload["cookie"], "keep=1");
    assert_eq!(payload["path"], "/wallets");
    assert_eq!(payload["query"], "limit=5");
    assert_eq!(payload["method"], "GET");
}

#[tokio::test]
async fn proxy_forwards_method_and_body() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/y?a=1")
                .header(header::COOKIE, "sentinel_token=tok-123")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"x":1}"#))
                .unwrap(),
        )
        .await
        .unwrap();

    let body = axum::body::to_bytes(response.into_body(), 1024 * 1024)
        .await
        .unwrap();
    let payload: serde_json::Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(payload["method"], "POST");
    assert_eq!(payload["path"], "/y");
    assert_eq!(payload["query"], "a=1");
    assert_eq!(payload["body"], r#"{"x":1}"#);
}

#[tokio::test]
async fn api_without_cookie_is_json_401() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(request("GET", "/api/wallets", None))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn html_without_cookie_redirects_to_login() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(request("GET", "/reporting/dashboard", None))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    assert_eq!(
        response
            .headers()
            .get(header::LOCATION)
            .and_then(|v| v.to_str().ok()),
        Some("/login?next=%2Freporting%2Fdashboard")
    );
}

#[tokio::test]
async fn proxy_backend_down_returns_502() {
    // Reserve a port then drop the listener so nothing is listening there.
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    drop(listener);
    let response = app(state(format!("http://{addr}")))
        .oneshot(request("GET", "/api/wallets", Some("sentinel_token=tok")))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::BAD_GATEWAY);
}

#[tokio::test]
async fn html_with_cookie_serves_spa_shell() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(request(
            "GET",
            "/reporting/dashboard",
            Some("sentinel_token=tok-123"),
        ))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let body = axum::body::to_bytes(response.into_body(), 1024 * 1024)
        .await
        .unwrap();
    assert!(String::from_utf8_lossy(&body).contains("id=\"app\""));
}

#[tokio::test]
async fn public_asset_is_served_without_cookie() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(request("GET", "/app.css", None))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(
        response
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok()),
        Some("text/css; charset=utf-8")
    );
}

#[tokio::test]
async fn healthz_is_public() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(request("GET", "/healthz", None))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
}

#[tokio::test]
async fn root_sends_anonymous_users_to_login_for_dashboard() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(request("GET", "/", None))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    assert_eq!(
        response
            .headers()
            .get(header::LOCATION)
            .and_then(|v| v.to_str().ok()),
        Some("/login?next=%2Freporting%2Fdashboard")
    );
}

#[tokio::test]
async fn login_page_redirects_authenticated_users() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(request("GET", "/login", Some("sentinel_token=tok-123")))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::SEE_OTHER);
    assert_eq!(
        response
            .headers()
            .get(header::LOCATION)
            .and_then(|v| v.to_str().ok()),
        Some("/reporting/dashboard")
    );
}

#[tokio::test]
async fn logout_clears_cookie() {
    let backend = mock_backend().await;
    let response = app(state(backend))
        .oneshot(request("POST", "/api/auth/logout", None))
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::NO_CONTENT);
    let cookie = response
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    assert!(cookie.contains("sentinel_token=;"), "{cookie}");
    assert!(cookie.contains("Max-Age=0"), "{cookie}");
}

#[tokio::test]
async fn production_login_marks_cookie_secure() {
    let backend = mock_backend().await;
    let mut app_state = state(backend);
    app_state.production = true;
    let response = app(app_state)
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"username":"alice","password":"secret"}"#))
                .unwrap(),
        )
        .await
        .unwrap();
    let cookie = response
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    assert!(cookie.contains("Secure"), "{cookie}");
}
