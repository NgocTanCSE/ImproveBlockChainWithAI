//! Route classification for the auth middleware — 1:1 port of
//! `frontend/src/lib/auth-paths.ts`. Pure logic so it can be unit tested
//! without booting the runtime.

pub const DASHBOARD_PATH: &str = "/reporting/dashboard";
pub const LOGIN_PATH: &str = "/login";

const PUBLIC_PREFIXES: &[&str] = &["/login", "/api/auth/", "/_next/", "/favicon.ico"];

const PUBLIC_EXACT: &[&str] = &["/api/auth"];

const STATIC_FILE_PATTERN_STRINGS: &[&str] = &[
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
];

/// `/\.(?:ico|png|...)$/i` — static assets are public, but an `/api/**` path
/// ending in `.json` is data, not an asset, and must still prove it is
/// authenticated (regression guard).
pub fn is_static_file(pathname: &str) -> bool {
    let lower = pathname.to_lowercase();
    STATIC_FILE_PATTERN_STRINGS
        .iter()
        .any(|ext| lower.ends_with(ext))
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
    if pathname.starts_with("/_next/") {
        return true;
    }
    if pathname == "/favicon.ico" || pathname == "/robots.txt" {
        return true;
    }
    // Static assets are public, but an `/api/**` path ending in `.json` is
    // data, not an asset, and must still prove it is authenticated.
    if !pathname.starts_with("/api/") && is_static_file(pathname) {
        return true;
    }
    false
}

pub fn is_auth_path(pathname: &str) -> bool {
    pathname == LOGIN_PATH || pathname.starts_with(&format!("{LOGIN_PATH}/"))
}

/// Build a safe `next` target: internal absolute paths only.
/// Returns the dashboard path unless `next` is a safe internal path.
pub fn safe_next_path<'a>(next: Option<&'a str>) -> &'a str {
    match next {
        None => DASHBOARD_PATH,
        Some("") => DASHBOARD_PATH,
        Some(next) => {
            if !next.starts_with('/') || next.starts_with("//") {
                DASHBOARD_PATH
            } else if is_auth_path(next) {
                DASHBOARD_PATH
            } else {
                next
            }
        }
    }
}

/// Build the login redirect target, e.g. `/login?next=%2Freporting%2Fdashboard`.
pub fn login_redirect_path(pathname: &str, search: &str) -> String {
    let target = format!("{pathname}{search}");
    format!("{LOGIN_PATH}?next={}", url_encode(&target))
}

/// Percent-encode the same way `encodeURIComponent` does (RFC 3986 unreserved
/// set stays literal; everything else becomes `%XX` uppercase hex).
pub fn url_encode(input: &str) -> String {
    let mut out = String::new();
    for byte in input.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}
