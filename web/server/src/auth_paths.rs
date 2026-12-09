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

//! Route classification and legacy redirects. The console no longer has a
//! browser login: the axum tier authenticates to FastAPI with a service
//! identity (see `service_token.rs`) and the browser never holds a token.

pub const DASHBOARD_PATH: &str = "/reporting/dashboard";
/// Legacy path kept only to redirect old bookmarks into the console.
pub const LEGACY_LOGIN_PATH: &str = "/login";

pub fn is_api_path(pathname: &str) -> bool {
    pathname == "/api" || pathname.starts_with("/api/")
}

pub fn is_legacy_login_path(pathname: &str) -> bool {
    pathname == LEGACY_LOGIN_PATH || pathname.starts_with("/login/")
}

/// Remove any stale browser auth cookie before forwarding to FastAPI. The
/// cookie is no longer issued, but an old browser may still send one.
pub fn strip_auth_cookie(cookie_header: Option<&str>) -> String {
    cookie_header
        .unwrap_or_default()
        .split(';')
        .map(str::trim)
        .filter(|part| !part.is_empty() && !part.starts_with("sentinel_token="))
        .collect::<Vec<_>>()
        .join("; ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_paths_are_detected() {
        assert!(is_api_path("/api"));
        assert!(is_api_path("/api/wallets"));
        assert!(!is_api_path("/apiary"));
        assert!(!is_api_path("/reporting/dashboard"));
    }

    #[test]
    fn legacy_login_paths_are_detected() {
        assert!(is_legacy_login_path("/login"));
        assert!(is_legacy_login_path("/login/"));
        assert!(!is_legacy_login_path("/login-help"));
    }

    #[test]
    fn stale_auth_cookie_is_stripped() {
        assert_eq!(strip_auth_cookie(Some("a=1; sentinel_token=x")), "a=1");
        assert_eq!(strip_auth_cookie(Some("sentinel_token=x")), "");
        assert_eq!(strip_auth_cookie(None), "");
    }
}
