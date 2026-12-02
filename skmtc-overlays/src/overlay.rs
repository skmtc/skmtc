//! Applies the actions of an Overlay document.
//!
//! A translation of `deno/openapi-overlays/overlay.ts`. An `update` merges
//! its value into each target: members of an object are merged member by
//! member, and the items of an array are added to the end of an array.
//!
//! Where it differs from the TypeScript package:
//!
//! - A `remove` finds its targets once and removes them. The package looks
//!   again after each removal, so `$.servers[0]` removes every server.
//! - An `update` reaches every target. In the package, a target below
//!   another target of the same action gets no update.
//! - An `update` whose value is not an array, on a target that is an array,
//!   adds the value to the array, as the specification says. The package
//!   puts the value in the place of the array.
//! - An `update` whose value is not an object, on a target that is an
//!   object, is an error. The package puts the value in the place of the
//!   object.
//! - An action is a removal only for `remove: true`, as the specification
//!   says. For the package, `remove: false` is a removal too.
//! - An action with no `update` and no `remove: true` is an error. The
//!   package puts `null` in the place of each target.
//! - An action that fails changes nothing. The package can stop after some
//!   of the targets.
//! - A document with no `actions` list is an error. The package applies
//!   nothing and says nothing.
//!
//! Nothing here stops at an error: each action has its own entry in the
//! report, and the caller decides what an error means.

use crate::jsonpath::{Path, Query};
use crate::value::{Value, push_json_string};

/// What one action did.
#[derive(Debug, PartialEq)]
pub struct ActionReport {
    /// The `target` of the action, or "" when it has none.
    pub target: String,
    /// How many values the target matched. 0 is the usual sign of an overlay
    /// that is older than the document.
    pub matches: usize,
    /// Why the action changed nothing.
    pub error: Option<String>,
}

/// What one Overlay document did.
#[derive(Debug, Default, PartialEq)]
pub struct OverlayReport {
    /// Why no action ran: the text is not JSON or YAML, or not an Overlay.
    pub error: Option<String>,
    pub actions: Vec<ActionReport>,
}

impl OverlayReport {
    pub fn failed(error: String) -> OverlayReport {
        OverlayReport { error: Some(error), actions: Vec::new() }
    }

    /// `{"error": string | null, "actions": [{"target", "matches", "error"}]}`
    pub fn to_json(&self) -> String {
        let mut out = String::from("{\"error\":");
        push_optional(&mut out, self.error.as_deref());
        out.push_str(",\"actions\":[");
        for (i, action) in self.actions.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str("{\"target\":");
            push_json_string(&mut out, &action.target);
            out.push_str(&format!(",\"matches\":{},\"error\":", action.matches));
            push_optional(&mut out, action.error.as_deref());
            out.push('}');
        }
        out.push_str("]}");
        out
    }
}

fn push_optional(out: &mut String, text: Option<&str>) {
    match text {
        Some(text) => push_json_string(out, text),
        None => out.push_str("null"),
    }
}

/// Applies each action of `overlay` to `document`, in order.
pub fn apply_overlay(document: &mut Value, overlay: &Value) -> OverlayReport {
    let Some(Value::Array(actions)) = overlay.get("actions") else {
        return OverlayReport::failed("The document is not an Overlay: it has no `actions` list.".to_string());
    };

    let actions = actions
        .iter()
        .map(|action| {
            let target = match action.get("target") {
                Some(Value::String(target)) => target.to_string(),
                _ => String::new(),
            };
            match apply_action(document, action, &target) {
                Ok(matches) => ActionReport { target, matches, error: None },
                Err(error) => ActionReport { target, matches: 0, error: Some(error) },
            }
        })
        .collect();

    OverlayReport { error: None, actions }
}

/// Returns how many values the target matched.
fn apply_action(document: &mut Value, action: &Value, target: &str) -> Result<usize, String> {
    if target.is_empty() {
        return Err("The action has no `target`.".to_string());
    }

    let remove = action.get("remove") == Some(&Value::Bool(true));
    let update = action.get("update");

    if !remove && update.is_none() {
        return Err("The action has no `update` and no `remove: true`.".to_string());
    }

    // Each value once, and a value after the values it is in. The changes
    // then go from the end to the start: a change never moves a value that
    // is still to change.
    let mut paths = Query::parse(target)?.paths(document);
    paths.sort_unstable();
    paths.dedup();

    if remove && paths.iter().any(|path| path.is_empty()) {
        return Err("Cannot remove the root of the document".to_string());
    }

    match update {
        _ if remove => remove_all(document, &paths),
        Some(update) => update_all(document, &paths, update)?,
        None => {}
    }

    Ok(paths.len())
}

fn remove_all(document: &mut Value, paths: &[Path]) {
    for path in paths.iter().rev() {
        // `apply_action` refuses the root, which has nothing to be removed from.
        let Some((&position, parent)) = path.split_last() else { continue };
        match document.at_mut(parent) {
            Some(Value::Array(items)) => drop(items.remove(position as usize)),
            Some(Value::Object(members)) => drop(members.remove(position as usize)),
            _ => {}
        }
    }
}

fn update_all(document: &mut Value, paths: &[Path], update: &Value) -> Result<(), String> {
    // All of the targets are checked first, so an action that fails changes
    // nothing.
    for path in paths {
        match (document.at_mut(path), update) {
            (Some(Value::Array(_)), _) | (Some(Value::Object(_)), Value::Object(_)) => {}
            (Some(Value::Object(_)), _) => return Err("Cannot apply an update that is not an object to an object".to_string()),
            _ => return Err("Cannot apply an update to a non-object value".to_string()),
        }
    }

    for path in paths.iter().rev() {
        match (document.at_mut(path), update) {
            (Some(Value::Array(items)), Value::Array(added)) => items.extend(added.iter().cloned()),
            (Some(Value::Array(items)), added) => items.push(added.clone()),
            (Some(Value::Object(members)), Value::Object(added)) => merge_members(members, added),
            _ => {}
        }
    }

    Ok(())
}

/// Merges `added` into `members`: two objects are merged member by member,
/// two arrays become one, and any other value takes the place of the old one.
fn merge_members(members: &mut Vec<(Box<str>, Value)>, added: &[(Box<str>, Value)]) {
    for (key, incoming) in added {
        match members.iter_mut().find(|(name, _)| name == key) {
            Some((_, existing)) => match (existing, incoming) {
                (Value::Object(existing), Value::Object(incoming)) => merge_members(existing, incoming),
                (Value::Array(existing), Value::Array(incoming)) => existing.extend(incoming.iter().cloned()),
                (existing, incoming) => *existing = incoming.clone(),
            },
            None => members.push((key.clone(), incoming.clone())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOC: &str = r#"{
        "info": {"title": "T", "description": "D"},
        "servers": [{"url": "a"}, {"url": "b"}, {"url": "c"}],
        "tags": [{"name": "x"}],
        "paths": {"/a": {"get": {"tags": ["one"], "description": "A"}}, "/b": {"get": {"description": "B"}}}
    }"#;

    fn run(actions: &str) -> (String, OverlayReport) {
        let mut document = Value::parse(DOC.to_string()).unwrap();
        let overlay = Value::parse(format!(r#"{{"overlay":"1.0.0","actions":{actions}}}"#)).unwrap();
        let report = apply_overlay(&mut document, &overlay);
        (document.to_json(0), report)
    }

    fn expect(json: &str) -> String {
        Value::parse(json.to_string()).unwrap().to_json(0)
    }

    #[test]
    fn update_merges_objects_and_joins_arrays() {
        let (document, report) = run(r#"[{"target":"$.paths.*.get","update":{"tags":["two"],"x-a":{"b":1}}}]"#);
        assert_eq!(report.actions, [ActionReport { target: "$.paths.*.get".to_string(), matches: 2, error: None }]);
        assert!(document.contains(r#""/a":{"get":{"tags":["one","two"],"description":"A","x-a":{"b":1}}}"#));
        assert!(document.contains(r#""/b":{"get":{"description":"B","tags":["two"],"x-a":{"b":1}}}"#));
    }

    #[test]
    fn update_of_the_root() {
        let (document, _) = run(r#"[{"target":"$","update":{"info":{"title":"New"},"x-root":true}}]"#);
        assert!(document.starts_with(r#"{"info":{"title":"New","description":"D"},"#));
        assert!(document.ends_with(r#","x-root":true}"#));
    }

    #[test]
    fn update_of_an_array_adds_to_it() {
        let (document, _) = run(r#"[{"target":"$.tags","update":{"name":"y"}},{"target":"$.tags","update":[{"name":"z"}]}]"#);
        assert!(document.contains(r#""tags":[{"name":"x"},{"name":"y"},{"name":"z"}]"#));
    }

    #[test]
    fn update_reaches_a_target_below_another_target() {
        let (document, report) = run(r#"[{"target":"$.paths..[?(@.description)]","update":{"x-seen":true}}]"#);
        assert_eq!(report.actions[0].matches, 2);
        assert_eq!(document.matches(r#""x-seen":true"#).count(), 2);
    }

    #[test]
    fn remove_finds_its_targets_once() {
        let (document, report) = run(r#"[{"target":"$.servers[0]","remove":true},{"target":"$..description","remove":true}]"#);
        assert_eq!(report.actions.iter().map(|action| action.matches).collect::<Vec<_>>(), [1, 3]);
        assert!(document.contains(r#""servers":[{"url":"b"},{"url":"c"}]"#));
        assert!(!document.contains("description"));
    }

    #[test]
    fn remove_of_a_value_and_of_a_value_in_it() {
        let (document, report) = run(r#"[{"target":"$..[?(@.get || @.description)]","remove":true}]"#);
        assert_eq!(report.actions[0].error, None);
        assert_eq!(document, expect(r#"{"servers":[{"url":"a"},{"url":"b"},{"url":"c"}],"tags":[{"name":"x"}],"paths":{}}"#));
    }

    #[test]
    fn a_target_with_no_match_is_not_an_error() {
        let (document, report) = run(r#"[{"target":"$.components.schemas.Pet","update":{"a":1}}]"#);
        assert_eq!(report.actions, [ActionReport { target: "$.components.schemas.Pet".to_string(), matches: 0, error: None }]);
        assert_eq!(document, expect(DOC));
    }

    #[test]
    fn an_action_that_fails_changes_nothing() {
        let actions = r#"[
            {"target":"$.info.*","update":{"a":1}},
            {"target":"$.info","update":"text"},
            {"target":"$.info[","update":{"a":1}},
            {"target":"$.info"},
            {"target":"$.info","remove":false},
            {"target":"$","remove":true},
            {"update":{"a":1}}
        ]"#;
        let (document, report) = run(actions);
        assert_eq!(document, expect(DOC));
        assert!(report.actions.iter().all(|action| action.error.is_some() && action.matches == 0));
    }

    #[test]
    fn a_document_with_no_actions_is_not_an_overlay() {
        let mut document = Value::parse(DOC.to_string()).unwrap();
        let report = apply_overlay(&mut document, &Value::parse(r#"{"openapi":"3.1.0"}"#.to_string()).unwrap());
        assert!(report.error.is_some());
        assert_eq!(report.to_json(), r#"{"error":"The document is not an Overlay: it has no `actions` list.","actions":[]}"#);
    }

    #[test]
    fn report_json() {
        let (_, report) = run(r#"[{"target":"$.info","update":{"a":1}},{"target":"$.info.title","update":{"a":1}}]"#);
        assert_eq!(
            report.to_json(),
            r#"{"error":null,"actions":[{"target":"$.info","matches":1,"error":null},{"target":"$.info.title","matches":0,"error":"Cannot apply an update to a non-object value"}]}"#
        );
    }
}
