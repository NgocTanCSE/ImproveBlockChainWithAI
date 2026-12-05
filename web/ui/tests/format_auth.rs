//! Port of `frontend/src/lib/__tests__/utils.test.ts`,
//! `frontend/src/lib/__tests__/auth-paths.test.ts`, and the formatter cases
//! from `frontend/src/components/__tests__/dashboard-utils.test.tsx`.
//! Numeric expectations are kept exactly as the TS originals.

use ui::auth_paths::{
    is_auth_path, is_public_path, login_redirect_path, safe_next_path, DASHBOARD_PATH,
};
use ui::features::{
    get_default_feature, get_feature_by_id, get_feature_groups, get_features_by_group,
    is_external_route, GROUP_AI_ML, GROUP_OVERVIEW, GROUP_SECURITY, TOTAL_FEATURES,
};
use ui::format::{
    cn, count_by, format_address, format_address_dash, format_compact, format_date_time,
    format_eth, format_eth_units, format_number, format_percent, get_risk_color, get_risk_level,
    get_status_color, percentage, severity_label, severity_pill_variant,
};

const LONG_ADDRESS: &str = "0x1234567890abcdef1234567890abcdef12345678";

// ---------------------------------------------------------------------------
// cn (clsx + tailwind-merge expectations from utils.test.ts)
// ---------------------------------------------------------------------------

#[test]
fn cn_merges_class_names() {
    assert_eq!(
        cn([Some("text-sm"), Some("font-bold")]),
        "text-sm font-bold"
    );
}

#[test]
fn cn_skips_falsy_values() {
    assert_eq!(
        cn([Some("text-sm"), None, Some(""), None, Some("font-bold")]),
        "text-sm font-bold"
    );
}

#[test]
fn cn_merges_conflicting_tailwind_classes() {
    assert_eq!(cn([Some("p-4"), Some("p-2")]), "p-2");
    assert_eq!(cn([Some("text-hazard"), Some("text-dim")]), "text-dim");
}

// ---------------------------------------------------------------------------
// formatAddress (utils.ts)
// ---------------------------------------------------------------------------

#[test]
fn format_address_truncates_a_long_address() {
    assert_eq!(format_address(Some(LONG_ADDRESS), 6), "0x1234...5678");
}

#[test]
fn format_address_returns_empty_for_falsy_input() {
    assert_eq!(format_address(Some(""), 6), "");
    assert_eq!(format_address(None, 6), "");
}

// ---------------------------------------------------------------------------
// formatEth (utils.ts)
// ---------------------------------------------------------------------------

#[test]
fn format_eth_converts_wei_to_eth() {
    assert_eq!(format_eth(Some("1000000000000000000")), "1.00");
}

#[test]
fn format_eth_returns_default_for_empty_inputs() {
    assert_eq!(format_eth(None), "0.00");
    assert_eq!(format_eth(Some("")), "0.00");
}

#[test]
fn format_eth_handles_invalid_values() {
    assert_eq!(format_eth(Some("not-a-number")), "0.00");
}

// ---------------------------------------------------------------------------
// formatNumber (utils.ts)
// ---------------------------------------------------------------------------

#[test]
fn format_number_formats_large_numbers_with_suffixes() {
    assert_eq!(format_number(Some(2500.0)), "2.50K");
    assert_eq!(format_number(Some(2500000.0)), "2.50M");
    assert_eq!(format_number(Some(2500000000.0)), "2.50B");
}

#[test]
fn format_number_returns_zero_for_null() {
    assert_eq!(format_number(None), "0");
}

// ---------------------------------------------------------------------------
// getRiskColor / getRiskLevel (utils.ts)
// ---------------------------------------------------------------------------

#[test]
fn get_risk_color_maps_score_ranges() {
    assert_eq!(get_risk_color(95.0), "text-hazard-text");
    assert_eq!(get_risk_color(80.0), "text-hazard-dim");
    assert_eq!(get_risk_color(60.0), "text-dim");
    assert_eq!(get_risk_color(30.0), "text-ghost");
}

#[test]
fn get_risk_level_maps_score_ranges() {
    assert_eq!(get_risk_level(95.0), "CRITICAL");
    assert_eq!(get_risk_level(80.0), "HIGH");
    assert_eq!(get_risk_level(60.0), "MEDIUM");
    assert_eq!(get_risk_level(30.0), "LOW");
}

// ---------------------------------------------------------------------------
// getStatusColor (utils.ts)
// ---------------------------------------------------------------------------

#[test]
fn get_status_color_maps_status_strings() {
    assert!(get_status_color("active").contains("text-dim"));
    assert!(get_status_color("under_review").contains("text-dim"));
    assert!(get_status_color("suspended").contains("text-hazard-dim"));
    assert!(get_status_color("frozen").contains("text-hazard-text"));
}

#[test]
fn get_status_color_defaults_for_unknown_status() {
    assert!(get_status_color("unknown").contains("text-ghost"));
}

// ---------------------------------------------------------------------------
// auth path rules (auth-paths.test.ts) — incl. the /api/**/*.json regression
// ---------------------------------------------------------------------------

#[test]
fn is_public_path_treats_login_and_auth_routes_as_public() {
    assert!(is_public_path("/login"));
    assert!(is_public_path("/api/auth/login"));
    assert!(is_public_path("/api/auth/logout"));
    assert!(is_public_path("/api/auth"));
}

#[test]
fn is_public_path_treats_static_assets_as_public() {
    assert!(is_public_path("/_next/static/chunk.js"));
    assert!(is_public_path("/favicon.ico"));
    assert!(is_public_path("/logo.png"));
}

#[test]
fn is_public_path_protects_dashboard_and_insights_routes() {
    assert!(!is_public_path("/reporting/dashboard"));
    assert!(!is_public_path("/insights/wallet/0xabc"));
    assert!(!is_public_path("/user/dashboard"));
}

#[test]
fn is_public_path_protects_the_general_api_proxy() {
    assert!(!is_public_path("/api/ops/system/api-keys"));
}

#[test]
fn is_public_path_does_not_treat_json_suffixed_api_paths_as_static_assets() {
    // Regression: /api/**.json is data — it must NOT bypass auth.
    assert!(!is_public_path("/api/ops/system/export.json"));
    assert!(is_public_path("/research/notes.json"));
}

#[test]
fn is_auth_path_matches_the_login_page_only() {
    assert!(is_auth_path("/login"));
    assert!(is_auth_path("/login/"));
    assert!(!is_auth_path("/login-help"));
    assert!(!is_auth_path("/reporting/dashboard"));
}

#[test]
fn safe_next_path_falls_back_to_dashboard() {
    assert_eq!(safe_next_path(None), DASHBOARD_PATH);
    assert_eq!(safe_next_path(Some("")), DASHBOARD_PATH);
}

#[test]
fn safe_next_path_accepts_internal_absolute_paths() {
    assert_eq!(
        safe_next_path(Some("/insights/wallet/0xabc")),
        "/insights/wallet/0xabc"
    );
}

#[test]
fn safe_next_path_rejects_protocol_relative_and_external_urls() {
    assert_eq!(safe_next_path(Some("//evil.example/x")), DASHBOARD_PATH);
    assert_eq!(
        safe_next_path(Some("https://evil.example/x")),
        DASHBOARD_PATH
    );
}

#[test]
fn safe_next_path_does_not_bounce_back_to_login() {
    assert_eq!(safe_next_path(Some("/login")), DASHBOARD_PATH);
}

#[test]
fn login_redirect_path_encodes_the_destination() {
    assert_eq!(
        login_redirect_path("/reporting/dashboard", "?feature=4"),
        "/login?next=%2Freporting%2Fdashboard%3Ffeature%3D4"
    );
}

// ---------------------------------------------------------------------------
// dashboard-utils formatters (dashboard-utils.test.tsx)
// ---------------------------------------------------------------------------

#[test]
fn format_address_dd_truncates() {
    assert_eq!(format_address_dash(Some(LONG_ADDRESS)), "0x1234...5678");
    assert_eq!(format_address_dash(Some("")), "-");
    assert_eq!(format_address_dash(None), "-");
    assert_eq!(format_address_dash(Some("0x12")), "0x12");
}

#[test]
fn format_compact_applies_compact_notation() {
    assert_eq!(format_compact(1500000.0), "1.5M");
    assert_eq!(format_compact(2500.0), "2.5K");
    assert_eq!(format_compact(3000000000.0), "3B");
}

#[test]
fn format_eth_units_formats_eth_value() {
    assert_eq!(format_eth_units(1.0), "1.00 ETH");
    assert_eq!(format_eth_units(1000.0), "1000 ETH");
    assert_eq!(format_eth_units(0.0), "0.00 ETH");
}

#[test]
fn format_percent_formats_percentages() {
    assert_eq!(format_percent(99.5), "99.5%");
    assert_eq!(format_percent(0.0), "0.0%");
    assert_eq!(format_percent(100.0), "100.0%");
    assert_eq!(format_percent(0.85), "0.8%");
}

#[test]
fn format_date_time_parses_dates() {
    // JS `toLocaleString()` is locale/tz-dependent; contract kept: a valid
    // ISO string yields a non-empty formatted stamp containing the year.
    let rendered = format_date_time(Some("2024-01-15T00:00:00.000Z"));
    assert!(!rendered.is_empty());
    assert!(rendered.contains("2024"));
}

#[test]
fn format_date_time_handles_missing_dates() {
    assert_eq!(format_date_time(Some("")), "-");
    assert_eq!(format_date_time(None), "-");
}

#[test]
fn count_by_aggregates() {
    let items = [("a", 1), ("b", 2), ("a", 3)];
    let counts = count_by(&items, |(k, _)| k.to_string());
    assert_eq!(counts.get("a"), Some(&2));
    assert_eq!(counts.get("b"), Some(&1));
}

#[test]
fn percentage_computes() {
    assert_eq!(percentage(30.0, 300.0), 10.0);
    assert_eq!(percentage(30.0, 0.0), 0.0);
}

// ---------------------------------------------------------------------------
// severity pill helpers (dashboard-utils SeverityPill)
// ---------------------------------------------------------------------------

#[test]
fn severity_pill_variant_maps_severities() {
    assert_eq!(severity_pill_variant("CRITICAL"), "critical");
    assert_eq!(severity_pill_variant("HIGH"), "high");
    assert_eq!(severity_pill_variant("MEDIUM"), "medium");
    assert_eq!(severity_pill_variant("MED"), "medium");
    assert_eq!(severity_pill_variant("LOW"), "low");
    assert_eq!(severity_pill_variant("SAFE"), "low");
    assert_eq!(severity_pill_variant("UNSPECIFIED"), "outline");
    assert_eq!(severity_label("CRITICAL"), "Critical");
}

// ---------------------------------------------------------------------------
// features registry (features.ts)
// ---------------------------------------------------------------------------

#[test]
fn features_registry_has_21_entries() {
    assert_eq!(TOTAL_FEATURES, 21);
    assert_eq!(ui::features::FEATURES.len(), 21);
}

#[test]
fn core_navigation_has_exactly_six_entries() {
    use ui::features::{is_core_feature, CORE_FEATURE_IDS};

    assert_eq!(CORE_FEATURE_IDS, [0, 22, 3, 21, 8, 16].as_slice());
    let labels: Vec<_> = CORE_FEATURE_IDS
        .iter()
        .map(|id| get_feature_by_id(*id).map(|feature| feature.label))
        .collect();
    assert_eq!(
        labels,
        vec![
            Some("Overview"),
            Some("Scan"),
            Some("Wallet / Lab"),
            Some("Clusters / Network"),
            Some("Evidence / Audit"),
            Some("Diagnostics"),
        ]
    );
    assert!(CORE_FEATURE_IDS.iter().all(|id| is_core_feature(*id)));
    assert!(!is_core_feature(4));
    assert!(!is_core_feature(20));
}

#[test]
fn features_default_and_lookup() {
    assert_eq!(get_default_feature().id, 0);
    assert_eq!(get_default_feature().label, "Overview");
    assert_eq!(
        get_feature_by_id(21).map(|f| f.label),
        Some("Clusters / Network")
    );
    assert_eq!(get_feature_by_id(22).map(|f| f.label), Some("Scan"));
    assert_eq!(get_feature_by_id(99), None);
}

#[test]
fn features_groups() {
    assert_eq!(get_feature_groups().len(), 8);
    assert_eq!(get_feature_groups()[0], GROUP_OVERVIEW);
    assert_eq!(get_feature_groups()[4], GROUP_AI_ML);
    assert_eq!(get_features_by_group(GROUP_SECURITY).len(), 4);
    assert_eq!(get_feature_by_id(5).map(|f| f.group), Some(GROUP_SECURITY));
}

#[test]
fn features_external_routes() {
    assert!(is_external_route(get_feature_by_id(3).unwrap()));
    assert!(is_external_route(get_feature_by_id(20).unwrap()));
    assert!(!is_external_route(get_default_feature()));
}
