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

//! Formatters — ports of `frontend/src/lib/utils.ts` and the formatter
//! functions of `frontend/src/components/dashboard-utils.tsx`.
//!
//! `cn` approximates clsx + tailwind-merge: falsy values are skipped and
//! classes in the same Tailwind group (prefix before the first digit, e.g.
//! `p-*`, `text-*`, `mt-*`) conflict — the last one wins. The full tw-merge
//! value taxonomy is intentionally not reproduced; the console class surface
//! is small and does not depend on it.

// ---------------------------------------------------------------------------
// cn (clsx + tailwind-merge)
// ---------------------------------------------------------------------------

fn tw_group(class: &str) -> Option<String> {
    // Group key: the prefix before the first digit/`[` (p-4 → p, text-[...] →
    // text); for digit-less classes the prefix before the first hyphen
    // (text-hazard-text → text, font-mono → font), mirroring tailwind-merge's
    // conflict groups. Classes without either are their own group.
    let end = class
        .find(|c: char| c.is_ascii_digit() || c == '[')
        .or_else(|| class.find('-'))
        .unwrap_or(class.len());
    let key = &class[..end];
    if key.is_empty() {
        return None;
    }
    Some(key.to_string())
}

fn tw_merge(classes: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for class in classes {
        if let Some(group) = tw_group(&class) {
            if let Some(pos) = out
                .iter()
                .position(|c| tw_group(c).as_ref() == Some(&group))
            {
                out.remove(pos);
            }
        }
        out.push(class);
    }
    out
}

/// `cn(...inputs)` — join truthy class fragments, resolving group conflicts.
pub fn cn<'a>(parts: impl IntoIterator<Item = Option<&'a str>>) -> String {
    let classes: Vec<String> = parts
        .into_iter()
        .flatten()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .collect();
    tw_merge(classes).join(" ")
}

// ---------------------------------------------------------------------------
// Number formatting (utils.ts)
// ---------------------------------------------------------------------------

/// Shared fractional formatter: rounds to `max_frac` digits, pads to at
/// least `min_frac`, adds en-US thousands separators.
fn format_fraction(value: f64, min_frac: usize, max_frac: usize) -> String {
    let factor = 10f64.powi(max_frac as i32);
    let rounded = (value.abs() * factor).round() / factor;
    let sign = if value.is_sign_negative() && rounded != 0.0 {
        "-"
    } else {
        ""
    };
    let mut text = format!("{rounded:.max_frac$}");
    // Trim trailing zeros, but never below min_frac digits.
    if let Some(dot) = text.find('.') {
        let frac = &text[dot + 1..];
        let keep = frac
            .trim_end_matches('0')
            .chars()
            .count()
            .max(min_frac as usize);
        text.truncate(dot + 1 + keep);
        if text.ends_with('.') {
            text.push_str(&"0".repeat(min_frac as usize));
        }
    }
    // Thousands separators on the integer part.
    let (int_part, frac_part) = match text.split_once('.') {
        Some((i, f)) => (i.to_string(), format!(".{f}")),
        None => (text.clone(), String::new()),
    };
    let negative = int_part.starts_with('-');
    let digits: Vec<char> = int_part.trim_start_matches(['-', '+']).chars().collect();
    let mut out = String::new();
    for (i, c) in digits.iter().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(*c);
    }
    let sign = if negative { "-" } else { sign };
    format!("{sign}{out}{frac_part}")
}

/// `formatEth` — wei (decimal string) → ETH with 2–6 fraction digits.
pub fn format_eth(wei: Option<&str>) -> String {
    let Some(wei) = wei else {
        return "0.00".to_string();
    };
    if wei.is_empty() {
        return "0.00".to_string();
    }
    // BigInt(wei) in the TS — i128 covers every realistic wei amount.
    match wei.parse::<i128>() {
        Ok(wei_value) => format_eth_value(Some(wei_value as f64 / 1e18)),
        Err(_) => "0.00".to_string(),
    }
}

/// `formatEthValue` — ETH float → 2–6 fraction digits with grouping.
pub fn format_eth_value(eth: Option<f64>) -> String {
    let Some(eth) = eth else {
        return "0.00".to_string();
    };
    format_fraction(eth, 2, 6)
}

/// `formatNumber` — K/M/B suffixes, else grouped integer.
pub fn format_number(num: Option<f64>) -> String {
    let Some(num) = num else {
        return "0".to_string();
    };
    if num >= 1e9 {
        return format!("{}B", format_fraction(num / 1e9, 2, 2));
    }
    if num >= 1e6 {
        return format!("{}M", format_fraction(num / 1e6, 2, 2));
    }
    if num >= 1e3 {
        return format!("{}K", format_fraction(num / 1e3, 2, 2));
    }
    format_fraction(num, 0, 0)
}

/// `formatEth` (dashboard-utils) — appends the unit; 0 fraction digits
/// when the value is >= 100.
pub fn format_eth_units(eth: f64) -> String {
    // A negative zero is possible after summing empty flow buckets; display it
    // as plain zero instead of "-0.00".
    let eth = if eth == 0.0 { 0.0 } else { eth };
    if eth >= 100.0 {
        format!("{eth:.0} ETH")
    } else {
        format!("{eth:.2} ETH")
    }
}

// ---------------------------------------------------------------------------
// Address formatting
// ---------------------------------------------------------------------------

/// `formatAddress` (utils.ts) — keep first `chars` (default 6) and last
/// `chars - 2`; empty input → "".
pub fn format_address(address: Option<&str>, chars: usize) -> String {
    let Some(address) = address else {
        return String::new();
    };
    if address.is_empty() {
        return String::new();
    }
    if address.chars().count() <= chars {
        return address.to_string();
    }
    let start: String = address.chars().take(chars).collect();
    let end: String = address
        .chars()
        .rev()
        .take(chars - 2)
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    format!("{start}...{end}")
}

/// `formatAddress` (dashboard-utils) — first 6 / last 4; missing or short
/// input → "-".
pub fn format_address_dash(address: Option<&str>) -> String {
    let Some(address) = address else {
        return "-".to_string();
    };
    if address.is_empty() {
        return "-".to_string();
    }
    if address.chars().count() <= 12 {
        return address.to_string();
    }
    let start: String = address.chars().take(6).collect();
    let end: String = address
        .chars()
        .rev()
        .take(4)
        .collect::<String>()
        .chars()
        .rev()
        .collect();
    format!("{start}...{end}")
}

// ---------------------------------------------------------------------------
// Risk / status grammar (utils.ts)
// ---------------------------------------------------------------------------

pub fn get_risk_color(score: f64) -> &'static str {
    if score >= 90.0 {
        "text-hazard-text"
    } else if score >= 70.0 {
        "text-hazard-dim"
    } else if score >= 50.0 {
        "text-dim"
    } else {
        "text-ghost"
    }
}

pub fn get_risk_bg_color(score: f64) -> &'static str {
    if score >= 90.0 || score >= 70.0 {
        "bg-hazard-glass border-hazard-hair"
    } else if score >= 50.0 {
        "bg-hair border-frame"
    } else {
        "bg-hair border-frame"
    }
}

pub fn get_risk_level(score: f64) -> &'static str {
    if score >= 90.0 {
        "CRITICAL"
    } else if score >= 70.0 {
        "HIGH"
    } else if score >= 50.0 {
        "MEDIUM"
    } else {
        "LOW"
    }
}

pub fn get_status_color(status: &str) -> &'static str {
    match status {
        "active" | "under_review" => "text-dim bg-hair border-frame",
        "suspended" => "text-hazard-dim bg-hazard-glass border-hazard-hair",
        "frozen" => "text-hazard-text bg-hazard-glass border-hazard-hair",
        _ => "text-ghost bg-panel border-frame",
    }
}

// ---------------------------------------------------------------------------
// dashboard-utils formatters
// ---------------------------------------------------------------------------

/// `formatCompact` — Intl compact notation, max 1 fraction digit.
pub fn format_compact(value: f64) -> String {
    let (scaled, unit) = if value >= 1e9 {
        (value / 1e9, "B")
    } else if value >= 1e6 {
        (value / 1e6, "M")
    } else if value >= 1e3 {
        (value / 1e3, "K")
    } else {
        return format_fraction(value, 0, 0);
    };
    let rounded = (scaled * 10.0).round() / 10.0;
    let text = format!("{rounded:.1}");
    let trimmed = text.strip_suffix(".0").unwrap_or(&text);
    format!("{trimmed}{unit}")
}

/// `formatPercent` — value is already 0..100, one fraction digit + "%".
pub fn format_percent(value: f64) -> String {
    format!("{value:.1}%")
}

/// `formatDateTime` — ISO-8601 → `MM/DD/YYYY, HH:MM:SS` (UTC).
/// JS `toLocaleString()` output is locale/timezone-dependent and cannot be
/// reproduced exactly without a datetime crate; the missing-input contract
/// (`-`) is exact.
pub fn format_date_time(value: Option<&str>) -> String {
    let Some(value) = value else {
        return "-".to_string();
    };
    if value.is_empty() {
        return "-".to_string();
    }
    match parse_iso_utc(value) {
        Some((y, m, d, hh, mm, ss)) => format!("{m:02}/{d:02}/{y}, {hh:02}:{mm:02}:{ss:02}"),
        None => "-".to_string(),
    }
}

fn parse_iso_utc(s: &str) -> Option<(i64, u32, u32, u32, u32, u32)> {
    // Accepts "2026-12-03T12:39:50.894057+00:00" / "...Z" / date-only.
    let date_time = s.split(['T', ' ']).next()?;
    let mut parts = date_time.split('-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: u32 = parts.next()?.parse().ok()?;
    let d: u32 = parts.next()?.parse().ok()?;
    let (hh, mm, ss) = match s.split(['T', ' ']).nth(1) {
        Some(t) => {
            let mut t = t;
            // Strip timezone marker and any offset; keep the clock fields as-is.
            if let Some(pos) = t.find(|c| c == '.' || c == '+' || c == '-' || c == 'Z') {
                t = &t[..pos];
            }
            let mut tt = t.split(':');
            let hh: u32 = tt.next()?.parse().ok()?;
            let mm: u32 = tt.next()?.parse().ok()?;
            let ss: u32 = tt.next()?.parse().ok()?;
            (hh, mm, ss)
        }
        None => (0, 0, 0),
    };
    Some((y, m, d, hh, mm, ss))
}

/// `countBy` — group counts by a string resolver.
pub fn count_by<T, F>(items: &[T], resolver: F) -> std::collections::HashMap<String, i64>
where
    F: Fn(&T) -> String,
{
    let mut acc: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    for item in items {
        let key = resolver(item);
        *acc.entry(key).or_insert(0) += 1;
    }
    acc
}

/// `percentage` — value as a percentage of total; total == 0 → 0.
pub fn percentage(value: f64, total: f64) -> f64 {
    if total == 0.0 {
        return 0.0;
    }
    (value / total) * 100.0
}

/// `sloBarPct` helper from SLOBar — clamped 0..100 ratio of value to target.
pub fn slo_bar_percent(value: f64, target: f64) -> f64 {
    if !value.is_finite() || !target.is_finite() || target == 0.0 {
        return 0.0;
    }
    (value.abs() / target.abs() * 100.0).clamp(0.0, 100.0)
}

/// MetricBlock tone resolution — hazard tones only "read" when the value is
/// non-zero; neutral tones fall to ghost; anything else stays dim.
pub fn metric_block_tone(tone: Option<&str>, value: &str) -> &'static str {
    const HAZARD_TONES: &[&str] = &[
        "hazard", "amber", "rose", "red", "orange", "danger", "critical",
    ];
    const NEUTRAL_TONES: &[&str] = &[
        "slate", "gray", "grey", "neutral", "info", "violet", "purple", "ghost",
    ];
    let numeric = value
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '.' || *c == ',' || *c == '-' || *c == '+')
        .collect::<String>()
        .replace(',', "");
    let is_zero = numeric.parse::<f64>().map(|n| n == 0.0).unwrap_or(false);
    let normalized = tone.unwrap_or("").to_lowercase();
    if HAZARD_TONES.contains(&normalized.as_str()) && !is_zero {
        "text-hazard-text"
    } else if NEUTRAL_TONES.contains(&normalized.as_str()) {
        "text-ghost"
    } else {
        "text-dim"
    }
}

/// SeverityPill variant mapping (CRITICAL/HIGH/MEDIUM/MED/LOW/SAFE, else outline).
pub fn severity_pill_variant(severity: &str) -> &'static str {
    match severity.to_uppercase().as_str() {
        "CRITICAL" => "critical",
        "HIGH" => "high",
        "MEDIUM" | "MED" => "medium",
        "LOW" | "SAFE" => "low",
        _ => "outline",
    }
}

/// Sentence-case a severity for the pill label: "CRITICAL" → "Critical".
pub fn severity_label(severity: &str) -> String {
    let lower = severity.to_lowercase();
    let mut out = String::with_capacity(lower.len());
    let mut capitalize = true;
    for c in lower.chars() {
        if capitalize && c.is_alphabetic() {
            out.extend(c.to_uppercase());
            capitalize = false;
        } else {
            out.push(c);
            capitalize = c == ' ' || c == '-' || c == '_';
        }
    }
    out
}
