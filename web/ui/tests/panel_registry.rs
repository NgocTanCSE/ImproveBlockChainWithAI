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

//! Registry contract tests — pure data, no DOM and no wasm.
//!
//! The sidebar and the panel host are driven by the same registry, so a feature
//! that has a nav row but no panel is a dead link: the operator clicks it, the
//! page paints the skeleton and then nothing. These tests pin the invariants
//! instead of trusting a hand-maintained match arm to stay in sync.
//!
//! `render_panel` itself is not called here: every panel reads
//! `DashboardData` from context, so invoking one in a native test would panic
//! for reasons that have nothing to do with the registry. `panel_info` is the
//! registry's data half and is what the sidebar/title actually consult.

use ui::components::panels::{panel_header, panel_info, render_panel};
use ui::features::{
    is_external_route, root_feature_id, FeatureDefinition, FEATURES, TOTAL_FEATURES,
};

/// Every feature must be reachable: either it has a real panel header, or it is
/// an external route with its own URL. A feature with an empty header and no
/// `href` resolves to the fallback "Dashboard" title and the empty settings pane.
#[test]
fn every_registry_feature_has_a_header_or_an_external_route() {
    for feature in FEATURES {
        let (title, subtitle) = panel_info(feature.id);
        let has_header = !title.trim().is_empty() && !subtitle.trim().is_empty();
        assert!(
            has_header || is_external_route(feature),
            "feature {} ({}) has no panel header and no href; a nav row would dead-end",
            feature.id,
            feature.label,
        );
    }
}

/// `render_panel` must exist and keep its signature; the host renders every
/// non-external id through it.
#[test]
fn render_panel_is_exposed_for_the_host() {
    let resolver: fn(i64) -> Option<leptos::prelude::AnyView> = render_panel;
    let _ = resolver;
}

/// Absorbed features render inside their host, so the page title they get back
/// must be the host's title — otherwise a click that only changes tabs renames
/// the page to something the sidebar never showed.
#[test]
fn absorbed_features_keep_the_host_title() {
    for feature in FEATURES.iter().filter(|feature| feature.parent.is_some()) {
        let host = root_feature_id(feature.id);
        let (host_title, _) = panel_header(host);
        let (title, subtitle) = panel_header(feature.id);
        assert_eq!(
            title, host_title,
            "feature {} ({}) changed the page title instead of the tab",
            feature.id, feature.label,
        );
        assert!(
            !subtitle.trim().is_empty(),
            "feature {} ({}) has no subtitle",
            feature.id,
            feature.label,
        );
    }
}

/// An absorbed feature is only addressable through its tab slug. An empty slug
/// makes `resolve_route` fall back to the host's first pane, so `?feature=5`
/// would silently open the wrong tab.
#[test]
fn every_absorbed_feature_has_a_tab_slug() {
    for feature in FEATURES.iter().filter(|feature| feature.parent.is_some()) {
        assert!(
            !feature.tab.trim().is_empty(),
            "feature {} ({}) is absorbed by {:?} but has no tab slug",
            feature.id,
            feature.label,
            feature.parent,
        );
    }
}

/// Tab slugs must be unique per host, otherwise two registry entries claim the
/// same pane and `feature_for_tab` returns whichever is listed first.
#[test]
fn tab_slugs_are_unique_per_host() {
    let absorbed: Vec<&FeatureDefinition> = FEATURES
        .iter()
        .filter(|feature| feature.parent.is_some())
        .collect();
    for (index, feature) in absorbed.iter().enumerate() {
        for other in &absorbed[index + 1..] {
            assert!(
                !(feature.parent == other.parent && feature.tab == other.tab),
                "features {} and {} share tab {:?} under host {:?}",
                feature.id,
                other.id,
                feature.tab,
                feature.parent,
            );
        }
    }
}

/// Ids are the URL contract (`?feature=<id>`). A duplicate makes one of the two
/// entries unreachable, and `get_feature_by_id` would return the first.
#[test]
fn feature_ids_are_unique() {
    for (index, feature) in FEATURES.iter().enumerate() {
        for other in &FEATURES[index + 1..] {
            assert_ne!(
                feature.id, other.id,
                "duplicate feature id {} ({}, {})",
                feature.id, feature.label, other.label,
            );
        }
    }
}

/// `TOTAL_FEATURES` is exported to the shell/tests; if it drifts from the array
/// length, counters and paging that use it lie.
#[test]
fn total_features_matches_the_registry_length() {
    assert_eq!(TOTAL_FEATURES, FEATURES.len());
}

/// Every parent must exist in the registry: a dangling parent makes
/// `root_feature_id` stop one level early and the sidebar highlight the wrong
/// row.
#[test]
fn every_absorbed_feature_points_at_a_real_host() {
    for feature in FEATURES.iter().filter(|feature| feature.parent.is_some()) {
        let parent = feature.parent.unwrap_or_default();
        assert!(
            FEATURES.iter().any(|candidate| candidate.id == parent),
            "feature {} ({}) points at missing host {parent}",
            feature.id,
            feature.label,
        );
    }
}

/// Hosts own an unsuffixed first pane, so `resolve_route(host) == (host, "")`.
/// A host that also appeared as an absorbed tab would make its own pane
/// unreachable.
#[test]
fn hosts_are_not_absorbed_into_themselves() {
    for feature in FEATURES {
        let host = root_feature_id(feature.id);
        assert!(
            FEATURES.iter().any(|candidate| candidate.id == host),
            "feature {} resolved to missing host {host}",
            feature.id,
        );
        if feature.parent.is_none() {
            assert_eq!(host, feature.id, "top-level feature moved under a host");
        }
    }
}
