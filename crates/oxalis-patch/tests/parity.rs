// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::collections::BTreeMap;

use oxalis_patch::{Patch, run};
use serde::Deserialize;

#[derive(Deserialize)]
struct Case {
    name: String,
    patches: Vec<Patch>,
    modules: Vec<(String, String)>,
    expect: Expect,
}

#[derive(Deserialize)]
struct Expect {
    statuses: Vec<String>,
    patched: BTreeMap<String, String>,
}

#[test]
fn shared_fixtures() {
    let cases: Vec<Case> =
        serde_json::from_str(include_str!("../../../fixtures/patch-cases.json")).unwrap();
    assert!(!cases.is_empty());

    for case in cases {
        let modules: Vec<(&str, &str)> = case
            .modules
            .iter()
            .map(|(id, src)| (id.as_str(), src.as_str()))
            .collect();
        let outcome = run(&case.patches, &modules);
        let statuses: Vec<&str> = outcome.reports.iter().map(|r| r.status.kind()).collect();

        assert_eq!(statuses, case.expect.statuses, "cas « {} »", case.name);
        assert_eq!(
            outcome.patched, case.expect.patched,
            "cas « {} »",
            case.name
        );
    }
}
