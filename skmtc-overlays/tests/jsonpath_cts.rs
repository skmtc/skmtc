//! Runs the JSONPath Compliance Test Suite (RFC 9535) against `jsonpath`.
//!
//! `fixtures/jsonpath-cts/cts.json` is a copy of `cts.json` of
//! jsonpath-standard/jsonpath-compliance-test-suite (BSD-2-Clause), at the
//! commit that `fixtures/README.md` names.

use skmtc_overlays::jsonpath::{Query, normalized_path};
use skmtc_overlays::value::{Value, json_equal};

const SUITE: &str = include_str!("fixtures/jsonpath-cts/cts.json");

fn text<'a>(test: &'a Value, key: &str) -> &'a str {
    match test.get(key) {
        Some(Value::String(text)) => text,
        _ => panic!("a test with no `{key}`"),
    }
}

fn items(value: Option<&Value>) -> &[Value] {
    match value {
        Some(Value::Array(items)) => items,
        _ => panic!("not an array"),
    }
}

/// Why the test fails, or `None`.
fn check(test: &Value) -> Option<String> {
    let selector = text(test, "selector");
    let parsed = Query::parse(selector);

    if test.get("invalid_selector") == Some(&Value::Bool(true)) {
        return parsed.is_ok().then(|| "the selector is not valid, and it was read".to_string());
    }

    let query = match parsed {
        Ok(query) => query,
        Err(error) => return Some(format!("the selector is valid, and it was not read: {error}")),
    };

    let document = test.get("document").expect("a document");
    let paths = query.paths(document);
    let found: Vec<&Value> = paths.iter().map(|path| document.at(path).expect("a value at the path")).collect();
    let found_paths: Vec<String> = paths.iter().map(|path| normalized_path(document, path)).collect();

    // `result` is the one answer. `results` has each answer that is right:
    // the members of an object have no order.
    let expected: Vec<(&[Value], &[Value])> = match test.get("results") {
        Some(Value::Array(results)) => {
            let paths = items(test.get("results_paths"));
            results.iter().zip(paths).map(|(result, paths)| (items(Some(result)), items(Some(paths)))).collect()
        }
        _ => vec![(items(test.get("result")), items(test.get("result_paths")))],
    };

    let right = expected.iter().any(|(values, paths)| {
        values.len() == found.len()
            && values.iter().zip(&found).all(|(expected, found)| json_equal(expected, found))
            && paths.iter().zip(&found_paths).all(|(expected, found)| matches!(expected, Value::String(text) if **text == **found))
    });

    (!right).then(|| {
        let values: Vec<String> = found.iter().map(|value| value.to_json(0)).collect();
        format!("found [{}] at {found_paths:?}", values.join(", "))
    })
}

#[test]
fn compliance_test_suite() {
    let suite = Value::parse(SUITE.to_string()).expect("the suite is JSON");
    let tests = items(suite.get("tests"));
    assert!(tests.len() > 700, "the suite has {} tests", tests.len());

    let failures: Vec<String> = tests
        .iter()
        .filter_map(|test| check(test).map(|why| format!("{}\n    {}\n    {why}", text(test, "name"), text(test, "selector"))))
        .collect();

    assert!(failures.is_empty(), "{} of {} tests fail:\n\n{}", failures.len(), tests.len(), failures.join("\n\n"));
}
