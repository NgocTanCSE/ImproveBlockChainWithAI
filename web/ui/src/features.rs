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
}

pub const FEATURES: &[FeatureDefinition] = &[
    FeatureDefinition {
        id: 0,
        label: "Overview",
        group: GROUP_OVERVIEW,
        icon: "Layers",
        href: None,
    },
    FeatureDefinition {
        id: 3,
        label: "Wallet / Lab",
        group: GROUP_OPERATIONS,
        icon: "Wallet",
        href: Some("/lab"),
    },
    FeatureDefinition {
        id: 4,
        label: "Alert Queue",
        group: GROUP_SECURITY,
        icon: "Bell",
        href: None,
    },
    FeatureDefinition {
        id: 5,
        label: "Case Queue",
        group: GROUP_SECURITY,
        icon: "Shield",
        href: None,
    },
    FeatureDefinition {
        id: 6,
        label: "Notifications",
        group: GROUP_SECURITY,
        icon: "Mail",
        href: None,
    },
    FeatureDefinition {
        id: 21,
        label: "Clusters / Network",
        group: GROUP_SECURITY,
        icon: "Network",
        href: None,
    },
    FeatureDefinition {
        id: 22,
        label: "Scan",
        group: GROUP_OPERATIONS,
        icon: "ScanSearch",
        href: None,
    },
    FeatureDefinition {
        id: 7,
        label: "Policy Rules",
        group: GROUP_COMPLIANCE,
        icon: "FileCheck",
        href: None,
    },
    FeatureDefinition {
        id: 8,
        label: "Evidence / Audit",
        group: GROUP_COMPLIANCE,
        icon: "Monitor",
        href: None,
    },
    FeatureDefinition {
        id: 9,
        label: "Batch Upload",
        group: GROUP_COMPLIANCE,
        icon: "Upload",
        href: None,
    },
    FeatureDefinition {
        id: 23,
        label: "Entity & Sanctions",
        group: GROUP_COMPLIANCE,
        icon: "Globe",
        href: None,
    },
    FeatureDefinition {
        id: 10,
        label: "Reporting",
        group: GROUP_COMPLIANCE,
        icon: "BarChart",
        href: None,
    },
    FeatureDefinition {
        id: 11,
        label: "Feature Store",
        group: GROUP_AI_ML,
        icon: "Cpu",
        href: None,
    },
    FeatureDefinition {
        id: 12,
        label: "Model Registry",
        group: GROUP_AI_ML,
        icon: "Server",
        href: None,
    },
    FeatureDefinition {
        id: 13,
        label: "Organizations",
        group: GROUP_SYSTEM,
        icon: "Users",
        href: None,
    },
    FeatureDefinition {
        id: 14,
        label: "API Access",
        group: GROUP_SYSTEM,
        icon: "Key",
        href: None,
    },
    FeatureDefinition {
        id: 15,
        label: "Pipeline Ops",
        group: GROUP_SYSTEM,
        icon: "Box",
        href: None,
    },
    FeatureDefinition {
        id: 16,
        label: "Diagnostics",
        group: GROUP_SYSTEM,
        icon: "SquareTerminal",
        href: None,
    },
    FeatureDefinition {
        id: 17,
        label: "SLO",
        group: GROUP_SYSTEM,
        icon: "Activity",
        href: None,
    },
    FeatureDefinition {
        id: 18,
        label: "Data Integrity",
        group: GROUP_SYSTEM,
        icon: "Database",
        href: None,
    },
    FeatureDefinition {
        id: 19,
        label: "Settings",
        group: GROUP_SETTINGS,
        icon: "Settings",
        href: None,
    },
    FeatureDefinition {
        id: 20,
        label: "Stress Console",
        group: GROUP_UTILITIES,
        icon: "SquareTerminal",
        href: Some("/stress"),
    },
];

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
