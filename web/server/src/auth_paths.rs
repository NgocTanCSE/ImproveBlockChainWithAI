//! Route classification for the auth gate. Pure logic so it is unit-testable
//! without a server. Mirrors frontend/src/lib/auth-paths.ts.

pub const DASHBOARD_PATH: &str = "/reporting/dashboard";
pub const LOGIN_PATH: &str = "/login";
pub const AUTH_COOKIE_NAME: &str = "sentinel_token";
pub const AUTH_COOKIE_MAX_AGE_SECONDS: u32 = 3600;

const PUBLIC_PREFIXES: [&str; 3] = ["/login", "/api/auth/", "/assets/"];
const PUBLIC_EXACT: [&str; 3] = ["/api/auth", "/favicon.ico", "/robots.txt"];

pub fn is_auth_path(pathname: &str) -> bool {
    pathname == LOGIN_PATH || pathname.starts_with("/login/")
}

pub fn is_api_path(pathname: &str) -> bool {
    pathname == "/api" || pathname.starts_with("/api/")
}

/// Static assets are public, but an `/api/**` path ending in `.json` is data,
/// not an asset, and must still prove it is authenticated.
pub fn is_static_file(pathname: &str) -> bool {
    let lower = pathname.to_ascii_lowercase();
    let has_static_ext = [
        ".ico",
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".svg",
        ".webp",
        ".avif",
        ".css",
        ".js",
        ".map",
        ".woff",
        ".woff2",
        ".ttf",
        ".otf",
        ".eot",
        ".txt",
        ".xml",
        ".json",
        ".webmanifest",
        ".wasm",
    ]
    .iter()
    .any(|ext| lower.ends_with(ext));
    has_static_ext && !is_api_path(pathname)
}

pub fn is_public_path(pathname: &str) -> bool {
    if pathname.is_empty() {
        return false;
    }
    if PUBLIC_EXACT.contains(&pathname) {
        return true;
    }
    if PUBLIC_PREFIXES
        .iter()
        .any(|prefix| pathname.starts_with(prefix))
    {
        return true;
    }
    is_auth_path(pathname) || is_static_file(pathname)
}

/// Build a safe `next` target: internal absolute paths only.
pub fn safe_next_path(next: Option<&str>) -> String {
    match next {
        None => DASHBOARD_PATH.to_string(),
        Some(value) if !value.starts_with('/') || value.starts_with("//") => {
            DASHBOARD_PATH.to_string()
        }
        Some(value) if is_auth_path(value) => DASHBOARD_PATH.to_string(),
        Some(value) => value.to_string(),
    }
}

pub fn login_redirect_path(pathname: &str, search: &str) -> String {
    let target = format!("{pathname}{search}");
    let encoded: String = target
        .bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                (byte as char).to_string()
            }
            _ => format!("%{byte:02X}"),
        })
        .collect();
    format!("{LOGIN_PATH}?next={encoded}")
}

/// Remove the auth cookie from a raw Cookie header, keeping unrelated cookies.
pub fn strip_auth_cookie(cookie_header: Option<&str>) -> String {
    cookie_header
        .unwrap_or_default()
        .split(';')
        .map(str::trim)
        .filter(|part| !part.is_empty() && !part.starts_with(&format!("{AUTH_COOKIE_NAME}=")))
        .collect::<Vec<_>>()
        .join("; ")
}

pub fn cookie_from_header(cookie_header: Option<&str>) -> Option<String> {
    cookie_header
        .unwrap_or_default()
        .split(';')
        .find_map(|part| {
            part.trim()
                .strip_prefix(&format!("{AUTH_COOKIE_NAME}="))
                .filter(|value| !value.is_empty())
                .map(str::to_string)
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn api_json_is_not_a_public_asset() {
        assert!(!is_public_path("/api/wallets/x.json"));
        assert!(!is_public_path("/api/statistics/dashboard"));
        assert!(is_public_path("/styles.css"));
        assert!(is_public_path("/favicon.ico"));
    }

    #[test]
    fn login_and_auth_api_are_public() {
        assert!(is_public_path("/login"));
        assert!(is_public_path("/api/auth/login"));
        assert!(is_public_path("/api/auth/logout"));
    }

    #[test]
    fn dashboard_requires_cookie() {
        assert!(!is_public_path(DASHBOARD_PATH));
        assert!(!is_public_path("/insights/wallet/0xabc"));
    }

    #[test]
    fn safe_next_rejects_external_and_login_loops() {
        assert_eq!(safe_next_path(None), DASHBOARD_PATH);
        assert_eq!(safe_next_path(Some("https://evil.example")), DASHBOARD_PATH);
        assert_eq!(safe_next_path(Some("//evil.example")), DASHBOARD_PATH);
        assert_eq!(safe_next_path(Some("/login")), DASHBOARD_PATH);
        assert_eq!(safe_next_path(Some("/stress")), "/stress".to_string());
    }

    #[test]
    fn redirect_encodes_next() {
        assert_eq!(
            login_redirect_path("/reporting/dashboard", ""),
            "/login?next=%2Freporting%2Fdashboard"
        );
        assert_eq!(
            login_redirect_path("/cases", "?status=PENDING"),
            "/login?next=%2Fcases%3Fstatus%3DPENDING"
        );
    }

    #[test]
    fn strip_auth_cookie_keeps_other_cookies() {
        assert_eq!(strip_auth_cookie(None), "");
        assert_eq!(
            strip_auth_cookie(Some("a=1; sentinel_token=secret; b=2")),
            "a=1; b=2"
        );
        assert_eq!(
            cookie_from_header(Some("a=1; sentinel_token=secret")),
            Some("secret".into())
        );
        assert_eq!(cookie_from_header(Some("a=1")), None);
    }
}
