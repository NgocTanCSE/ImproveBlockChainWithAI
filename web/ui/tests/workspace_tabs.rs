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

//! Workspace tabs contract: two workspaces over one `?feature=<id>` registry.
//! The sidebar filters on `workspace_for`, so an absorbed tab must never leak
//! into the other workspace's list or the switch would show a panel the tab
//! does not own.

use ui::features::{
    features_for_workspace, get_feature_by_id, get_features_with_parent, get_nav_features,
    root_feature_id, workspace_for, workspace_landing, FEATURES, WORKSPACES, WORKSPACE_OBSERVE,
    WORKSPACE_TEST,
};

#[test]
fn test_workspace_contains_only_manual_verification_tools() {
    assert_eq!(workspace_for(22), WORKSPACE_TEST); // Scan
    assert_eq!(workspace_for(3), WORKSPACE_TEST); // Wallet / Lab
    assert_eq!(workspace_for(20), WORKSPACE_TEST); // Stress Console
    assert_eq!(workspace_for(0), WORKSPACE_OBSERVE); // Overview
    assert_eq!(workspace_for(4), WORKSPACE_OBSERVE); // Alert Queue
}

#[test]
fn absorbed_children_follow_their_root_host() {
    for feature in get_features_with_parent() {
        let host = root_feature_id(feature.id);
        assert_eq!(
            workspace_for(feature.id),
            workspace_for(host),
            "feature {} ({}) disagrees with host {}",
            feature.id,
            feature.label,
            host
        );
    }
}

#[test]
fn workspace_landing_ids_exist_and_belong_to_the_workspace() {
    for (workspace, _) in WORKSPACES {
        // Any member stands in for the workspace; the landing must not move.
        let member = FEATURES
            .iter()
            .find(|feature| workspace_for(feature.id) == *workspace)
            .map(|feature| feature.id)
            .expect("workspace has no features");
        let landing = workspace_landing(member);
        let definition = get_feature_by_id(landing)
            .unwrap_or_else(|| panic!("workspace {workspace} lands on missing id {landing}"));
        assert_eq!(workspace_for(definition.id), *workspace);
    }
    assert_eq!(workspace_landing(0), 0);
    assert_eq!(workspace_landing(22), 22);
}

#[test]
fn test_workspace_lists_the_four_test_tools_exactly_once() {
    let rows = features_for_workspace(WORKSPACE_TEST);
    let ids: Vec<i64> = rows.iter().map(|feature| feature.id).collect();

    for id in [22, 9, 3, 20] {
        assert_eq!(workspace_for(id), WORKSPACE_TEST, "id {id}");
        assert!(
            ids.iter().filter(|listed| **listed == id).count() <= 1,
            "id {id} is listed more than once"
        );
    }

    // 9 (Batch) is a tab inside Scan, so it has no row of its own; the four
    // rows are the workspace roots, in registry order.
    assert_eq!(ids, vec![3, 22, 20]);
    assert!(!ids.contains(&9));
    assert!(
        rows.iter().all(|feature| feature.parent.is_none()),
        "absorbed rows must not appear in a nav list"
    );
}

#[test]
fn observe_workspace_excludes_test_tools_and_absorbed_rows() {
    let ids: Vec<i64> = features_for_workspace(WORKSPACE_OBSERVE)
        .into_iter()
        .map(|feature| feature.id)
        .collect();

    for excluded in [22, 3, 20] {
        assert!(!ids.contains(&excluded), "observe lists test id {excluded}");
    }
    assert!(ids.contains(&0));
    assert!(ids.contains(&4));
    assert!(
        features_for_workspace(WORKSPACE_OBSERVE)
            .iter()
            .all(|feature| feature.parent.is_none()),
        "absorbed rows must not appear in a nav list"
    );
}

#[test]
fn workspaces_cover_every_registry_row_once() {
    let mut seen: Vec<i64> = features_for_workspace(WORKSPACE_OBSERVE)
        .into_iter()
        .chain(features_for_workspace(WORKSPACE_TEST))
        .map(|feature| feature.id)
        .collect();
    seen.sort_unstable();

    let mut expected: Vec<i64> = get_nav_features()
        .into_iter()
        .map(|feature| feature.id)
        .collect();
    // The Lab is pinned out of the nav list but still owned by Test.
    expected.push(3);
    expected.sort_unstable();

    // No id may be claimed by both workspaces: two rows would highlight the
    // same panel and the segmented control would show both tabs as active.
    assert_eq!(seen, expected);
    assert_eq!(WORKSPACES.len(), 2);
}
