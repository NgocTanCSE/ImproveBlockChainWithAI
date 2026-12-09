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

//! Feature registry — 1:1 port of `frontend/src/lib/features.ts`.
//! 20 features in 8 groups; `icon` is the Lucide icon name (rendered by R3/R4
//! icon primitives — this module owns only the data).

pub type FeatureGroup = &'static str;

pub const GROUP_OVERVIEW: FeatureGroup = "overview";
pub const GROUP_OPERATIONS: FeatureGroup = "operations";
pub const GROUP_SECURITY: FeatureGroup = "security";
pub const GROUP_COMPLIANCE: FeatureGroup = "compliance";
pub const GROUP_AI_ML: FeatureGroup = "ai-ml";
pub const GROUP_SYSTEM: FeatureGroup = "system";
pub const GROUP_SETTINGS: FeatureGroup = "settings";
pub const GROUP_UTILITIES: FeatureGroup = "utilities";

pub const FEATURE_GROUP_LABELS: &[(&str, &str)] = &[
    (GROUP_OVERVIEW, "Overview"),
    (GROUP_OPERATIONS, "Operations"),
    (GROUP_SECURITY, "Security"),
    (GROUP_COMPLIANCE, "Compliance"),
    (GROUP_AI_ML, "AI / ML"),
    (GROUP_SYSTEM, "System"),
    (GROUP_SETTINGS, "Settings"),
    (GROUP_UTILITIES, "Utilities"),
];

pub fn feature_group_label(group: FeatureGroup) -> &'static str {
    FEATURE_GROUP_LABELS
        .iter()
        .find(|(g, _)| *g == group)
        .map(|(_, label)| *label)
        .unwrap_or(group)
}

pub const FEATURE_GROUP_ORDER: &[FeatureGroup] = &[
    GROUP_OVERVIEW,
    GROUP_OPERATIONS,
    GROUP_SECURITY,
    GROUP_COMPLIANCE,
    GROUP_AI_ML,
    GROUP_SYSTEM,
    GROUP_SETTINGS,
    GROUP_UTILITIES,
];

#[derive(Debug, Clone, PartialEq)]
pub struct FeatureDefinition {
    pub id: i64,
    pub label: &'static str,
    pub group: FeatureGroup,
    pub icon: &'static str,
    pub href: Option<&'static str>,
    /// `Some(host)` means this surface is a tab inside `host`, not its own nav
    /// entry. The route still works (`?feature=<id>` opens the host with this
    /// tab selected) but the sidebar only lists the host.
    pub parent: Option<i64>,
    /// Tab slug used inside the host. Empty for top-level entries.
    pub tab: &'static str,
}

pub const FEATURES: &[FeatureDefinition] = &[
    FeatureDefinition {
        id: 0,
        label: "Overview",
        group: GROUP_OVERVIEW,
        icon: "Layers",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 3,
        label: "Wallet / Lab",
        group: GROUP_OPERATIONS,
        icon: "Wallet",
        href: Some("/lab"),
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 4,
        label: "Alert Queue",
        group: GROUP_SECURITY,
        icon: "Bell",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 5,
        label: "Case Queue",
        group: GROUP_SECURITY,
        icon: "Shield",
        href: None,
        parent: Some(4),
        tab: "cases",
    },
    FeatureDefinition {
        id: 6,
        label: "Notifications",
        group: GROUP_SECURITY,
        icon: "Mail",
        href: None,
        parent: Some(4),
        tab: "notifications",
    },
    FeatureDefinition {
        id: 21,
        label: "Clusters / Network",
        group: GROUP_SECURITY,
        icon: "Network",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 22,
        label: "Scan",
        group: GROUP_OPERATIONS,
        icon: "ScanSearch",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 7,
        label: "Policy Rules",
        group: GROUP_COMPLIANCE,
        icon: "FileCheck",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 8,
        label: "Evidence / Audit",
        group: GROUP_COMPLIANCE,
        icon: "Monitor",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 9,
        label: "Batch Upload",
        group: GROUP_COMPLIANCE,
        icon: "Upload",
        href: None,
        parent: Some(22),
        tab: "batch",
    },
    FeatureDefinition {
        id: 23,
        label: "Entity & Sanctions",
        group: GROUP_COMPLIANCE,
        icon: "Globe",
        href: None,
        parent: Some(18),
        tab: "coverage",
    },
    FeatureDefinition {
        id: 10,
        label: "Reporting",
        group: GROUP_COMPLIANCE,
        icon: "BarChart",
        href: None,
        parent: Some(8),
        tab: "report",
    },
    FeatureDefinition {
        id: 11,
        label: "Feature Store",
        group: GROUP_AI_ML,
        icon: "Cpu",
        href: None,
        parent: Some(12),
        tab: "features",
    },
    FeatureDefinition {
        id: 12,
        label: "Model Registry",
        group: GROUP_AI_ML,
        icon: "Server",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 13,
        label: "Organizations",
        group: GROUP_SYSTEM,
        icon: "Users",
        href: None,
        parent: Some(19),
        tab: "orgs",
    },
    FeatureDefinition {
        id: 14,
        label: "API Access",
        group: GROUP_SYSTEM,
        icon: "Key",
        href: None,
        parent: Some(16),
        tab: "api",
    },
    FeatureDefinition {
        id: 15,
        label: "Pipeline Ops",
        group: GROUP_SYSTEM,
        icon: "Box",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 16,
        label: "Diagnostics",
        group: GROUP_SYSTEM,
        icon: "SquareTerminal",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 17,
        label: "SLO",
        group: GROUP_SYSTEM,
        icon: "Activity",
        href: None,
        parent: Some(15),
        tab: "slo",
    },
    FeatureDefinition {
        id: 18,
        label: "Data Integrity",
        group: GROUP_SYSTEM,
        icon: "Database",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 19,
        label: "Settings",
        group: GROUP_SETTINGS,
        icon: "Settings",
        href: None,
        parent: None,
        tab: "",
    },
    FeatureDefinition {
        id: 20,
        label: "Stress Console",
        group: GROUP_UTILITIES,
        icon: "SquareTerminal",
        href: Some("/stress"),
        parent: None,
        tab: "",
    },
];

/// Features that render as tabs inside a host instead of getting their own nav
/// row. The sidebar lists only the host, but every old `?feature=<id>` link
/// still resolves: `resolve_route` maps it onto the host and its tab.
pub fn get_features_with_parent() -> Vec<&'static FeatureDefinition> {
    FEATURES
        .iter()
        .filter(|feature| feature.parent.is_some())
        .collect()
}

/// Sidebar rows: everything that is not absorbed into a host and not pinned.
pub fn get_nav_features() -> Vec<&'static FeatureDefinition> {
    FEATURES
        .iter()
        .filter(|feature| feature.parent.is_none() && !is_pinned_route(feature.id))
        .collect()
}

/// A descendant (possibly deep) maps to its top-level host.
pub fn root_feature_id(id: i64) -> i64 {
    let mut current = id;
    // Bounded: the registry is shallow, this only guards a bad cycle.
    for _ in 0..8 {
        match get_feature_by_id(current).and_then(|feature| feature.parent) {
            Some(parent) => current = parent,
            None => break,
        }
    }
    current
}

/// `(host_id, tab)` for a feature id. A host resolves to its own first tab.
pub fn resolve_route(id: i64) -> (i64, &'static str) {
    let host = root_feature_id(id);
    // The host itself owns the first (unsuffixed) pane. Falling back to
    // `default_tab` here used to send `?feature=4` to the *Case Queue* tab, so
    // clicking "Alert Queue" in the nav opened the wrong pane.
    if host == id {
        return (host, "");
    }
    let tab = get_feature_by_id(id)
        .map(|feature| feature.tab)
        .unwrap_or("");
    (host, tab)
}

/// First nested tab of a host (the host's own pane is not counted), or "" when
/// the host renders a single pane. `resolve_route` deliberately does not use
/// this for the host itself.
pub fn default_tab(host: i64) -> &'static str {
    get_features_with_parent()
        .into_iter()
        .find(|feature| feature.parent == Some(host))
        .map(|feature| feature.tab)
        .unwrap_or("")
}

/// Label for a host's tab slug, falling back to the host label.
pub fn tab_label(host: i64, tab: &str) -> &'static str {
    get_features_with_parent()
        .into_iter()
        .find(|feature| feature.parent == Some(host) && feature.tab == tab)
        .map(|feature| feature.label)
        .or_else(|| get_feature_by_id(host).map(|feature| feature.label))
        .unwrap_or("Panel")
}

/// Feature id that renders a host's tab (the host itself owns its first tab).
pub fn feature_for_tab(host: i64, tab: &str) -> i64 {
    get_features_with_parent()
        .into_iter()
        .find(|feature| feature.parent == Some(host) && feature.tab == tab)
        .map(|feature| feature.id)
        .unwrap_or(host)
}

/// Tabs declared for a host, host itself first.
pub fn tabs_for(host: i64) -> Vec<(i64, &'static str, &'static str)> {
    let mut tabs: Vec<(i64, &'static str, &'static str)> = Vec::new();
    if let Some(feature) = get_feature_by_id(host) {
        tabs.push((host, "", feature.label));
    }
    for feature in get_features_with_parent() {
        if feature.parent == Some(host) {
            tabs.push((feature.id, feature.tab, feature.label));
        }
    }
    tabs
}

// ---------------------------------------------------------------------------
// Workspaces — the console has two workspaces and one URL contract. A workspace
// is a filter over the registry, not a separate route: `?feature=<id>` still
// selects the panel, and the workspace is derived from the id so a bookmark can
// never point at a tab that is not on screen.
// ---------------------------------------------------------------------------

pub const WORKSPACE_OBSERVE: &str = "observe";
pub const WORKSPACE_TEST: &str = "test";

pub const WORKSPACES: &[(&str, &str)] =
    &[(WORKSPACE_OBSERVE, "Quan sát"), (WORKSPACE_TEST, "Test")];

/// Test-workspace roots. Manual verification lives here: scan, batch ingest,
/// the Lab wallet tools and the stress console.
const TEST_WORKSPACE_IDS: &[i64] = &[22, 3, 20];

/// Which workspace a feature belongs to. Absorbed tabs follow their root host,
/// so `?feature=9` (Batch, a tab inside Scan) stays in the Test workspace.
pub fn workspace_for(feature_id: i64) -> &'static str {
    if TEST_WORKSPACE_IDS.contains(&root_feature_id(feature_id)) {
        WORKSPACE_TEST
    } else {
        WORKSPACE_OBSERVE
    }
}

/// First feature of a workspace. Kept as a fixed id rather than "first registry
/// row" because the Test workspace's registry order starts at the Lab (3), but
/// the workspace opens on Scan (22), which is the entry point operators expect.
pub fn workspace_landing(id: i64) -> i64 {
    match workspace_for(id) {
        WORKSPACE_TEST => 22,
        _ => 0,
    }
}

/// Sidebar rows for a workspace, in registry order. Pinned routes are included
/// because they still belong to the workspace; the sidebar filters them out of
/// the scrolled list and keeps its pinned footer button.
pub fn features_for_workspace(workspace: &str) -> Vec<&'static FeatureDefinition> {
    FEATURES
        .iter()
        .filter(|feature| feature.parent.is_none() && workspace_for(feature.id) == workspace)
        .collect()
}

/// The Lab is a dedicated route rather than an inline panel, so the sidebar
/// pins it to the bottom instead of listing it with the other groups.
pub const PINNED_ROUTE_FEATURE_IDS: &[i64] = &[3];

pub fn is_pinned_route(id: i64) -> bool {
    PINNED_ROUTE_FEATURE_IDS.contains(&id)
}

pub fn get_default_feature() -> &'static FeatureDefinition {
    FEATURES
        .iter()
        .find(|item| item.id == 0)
        .unwrap_or(&FEATURES[0])
}

pub fn get_feature_by_id(id: i64) -> Option<&'static FeatureDefinition> {
    FEATURES.iter().find(|feature| feature.id == id)
}

pub fn get_features_by_group(group: FeatureGroup) -> Vec<&'static FeatureDefinition> {
    FEATURES
        .iter()
        .filter(|feature| feature.group == group)
        .collect()
}

pub fn get_feature_groups() -> &'static [FeatureGroup] {
    FEATURE_GROUP_ORDER
}

pub fn is_external_route(feature: &FeatureDefinition) -> bool {
    feature.href.is_some()
}

pub const TOTAL_FEATURES: usize = 22;
