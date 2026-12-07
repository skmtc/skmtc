//! Runs the YAML Test Suite against the YAML reader of the crate.
//!
//! `fixtures/yaml-test-suite/suite.json` has each case of
//! yaml/yaml-test-suite (MIT), at the commit that `fixtures/README.md`
//! names: its YAML, the JSON of its values when the suite gives one, and
//! whether the YAML is an error.

use std::fs;
use std::path::Path;

use skmtc_overlays::json;
use skmtc_overlays::value::{Value, json_equal};
use skmtc_overlays::yaml;

/// The cases that the reader refuses and the suite reads, each with the
/// start of the reader's message. An OpenAPI document holds what JSON
/// holds, so the reader takes one document, the tags of the Core Schema,
/// keys that are scalars, and each key of a map once.
const REFUSED: &[(&str, &str)] = &[
    ("2JQS", "Duplicate key: null"),
    ("2XXW", "The tag !!set"),
    ("35KP", "The text has more than one YAML document"),
    ("4FJ6", "A key is a map or a list"),
    ("565N", "The tag !!binary"),
    ("5TYM", "The tag !my-light"),
    ("6BFJ", "A key is a map or a list"),
    ("6CK3", "The tag !local"),
    ("6PBE", "A key is a map or a list"),
    ("6WLZ", "The tag !foo"),
    ("6XDY", "The text has more than one YAML document"),
    ("6ZKB", "The text has more than one YAML document"),
    ("7FWL", "The tag !bar"),
    ("7Z25", "The text has more than one YAML document"),
    ("9DXL", "The text has more than one YAML document"),
    ("9KAX", "The text has more than one YAML document"),
    ("9MMW", "A key is a map or a list"),
    ("9WXW", "The tag !foo"),
    ("C4HZ", "The tag !<tag:clarkevans.com,2002:shape>"),
    ("CC74", "The tag !<tag:example.com,2000:app/foo>"),
    ("CUP7", "The tag !local"),
    ("J7PZ", "The tag !!omap"),
    ("JHB9", "The text has more than one YAML document"),
    ("KK5P", "A key is a map or a list"),
    ("KSS4", "The text has more than one YAML document"),
    ("L383", "The text has more than one YAML document"),
    ("LX3P", "A key is a map or a list"),
    ("M2N8/00", "A key is a map or a list"),
    ("M2N8/01", "A key is a map or a list"),
    ("M5C3", "The tag !foo"),
    ("M5DY", "A key is a map or a list"),
    ("M7A3", "The text has more than one YAML document"),
    ("NKF9", "The text has more than one YAML document"),
    ("P76L", "The tag !<tag:example.com,2000:app/int>"),
    ("PUW8", "The text has more than one YAML document"),
    ("Q9WF", "A key is a map or a list"),
    ("RZP5", "A key is a map or a list"),
    ("RZT7", "The text has more than one YAML document"),
    ("SBG9", "A key is a map or a list"),
    ("U9NS", "The text has more than one YAML document"),
    ("UGM3", "The tag !<tag:clarkevans.com,2002:invoice>"),
    ("UT92", "The text has more than one YAML document"),
    ("V9D5", "A key is a map or a list"),
    ("W4TN", "The text has more than one YAML document"),
    ("X38W", "A key is a map or a list"),
    ("XW4D", "A key is a map or a list"),
    ("Z67P", "The tag !foo"),
    ("Z9M4", "The tag !<tag:example.com,2000:app/foo>"),
];

fn string<'a>(case: &'a Value, key: &str) -> Option<&'a str> {
    match case.get(key) {
        Some(Value::String(text)) => Some(text),
        _ => None,
    }
}

#[test]
fn yaml_test_suite() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/yaml-test-suite/suite.json");
    let Some(Value::Array(cases)) = json::parse(&fs::read_to_string(path).expect("the suite")) else { panic!("the suite is a list") };
    assert_eq!(cases.len(), 402);

    let mut wrong = Vec::new();
    let mut compared = 0;
    for case in &cases {
        let id = string(case, "id").expect("an id");
        let name = string(case, "name").unwrap_or_default();
        let result = yaml::parse(string(case, "yaml").expect("the YAML"));

        if case.get("error") == Some(&Value::Bool(true)) {
            if let Ok(value) = result {
                wrong.push(format!("{id} ({name}) is an error, and it was read: {}", value.to_json(0)));
            }
            continue;
        }

        if let Some((_, reason)) = REFUSED.iter().find(|(refused, _)| *refused == id) {
            match result {
                Err(error) if error.starts_with(reason) => {}
                other => wrong.push(format!("{id} ({name}) must be refused with {reason:?}: {other:?}")),
            }
            continue;
        }

        let value = match result {
            Ok(value) => value,
            Err(error) => {
                wrong.push(format!("{id} ({name}) was refused: {error}"));
                continue;
            }
        };

        // The suite has no JSON for a case that JSON cannot hold, and the
        // JSON of a case with more than one document is more than one value.
        let Some(expected) = string(case, "json").and_then(json::parse) else { continue };
        compared += 1;
        if !json_equal(&value, &expected) {
            wrong.push(format!("{id} ({name}) gives {}, and the suite has {}", value.to_json(0), expected.to_json(0)));
        }
    }

    assert!(wrong.is_empty(), "{} cases:\n{}", wrong.len(), wrong.join("\n"));
    assert_eq!(compared, 171);
}
