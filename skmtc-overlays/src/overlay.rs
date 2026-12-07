//! Applies the actions of an Overlay document.
//!
//! `document` reads the Overlay and checks it. A document that is not an
//! Overlay applies nothing. Each action then finds its targets with the
//! JSONPath of RFC 9535 (`jsonpath`) and does one of three things:
//!
//! - `remove: true` removes each target from the object or the array that
//!   it is in. An `update` or a `copy` of the same action does nothing.
//! - `update` gives each target a value of the Overlay.
//! - `copy` (1.1 and later) gives each target the one value that its
//!   JSONPath selects in the document, as the document is at that action.
//!
//! How an `update` or a `copy` changes a target, in an Overlay 1.1 or 1.2:
//!
//! - The targets of one action are all objects, all arrays, or all
//!   primitive values (a string, a number, a boolean or `null`).
//! - An object takes an object, merged member by member: a new member is
//!   added, a primitive value takes the place of a primitive value, an
//!   array is added to the end of an array, and an object is merged into an
//!   object. Any other two values are an error.
//! - An array takes an array, whose items are added to its end, or any
//!   other value, which becomes one new item.
//! - A primitive value takes a primitive value, which takes its place.
//!
//! An Overlay 1.0 is applied as 1.0.0 says. The target of an `update` is
//! an object or an array, and not a primitive value. In a merge, two
//! objects are merged and two arrays become one, and any other value takes
//! the place of the old one: 1.0.0 names no pair of values that cannot be
//! merged.
//!
//! What the specification does not say, and this crate decides:
//!
//! - A value that a target selects twice (`$[0,0]`) is one target.
//! - An action that fails changes nothing.
//! - The root of the document cannot be removed: it is in no object and no
//!   array.
//! - An action with both `update` and `copy` changes nothing, and has a
//!   warning. The specification says that each of the two has no effect
//!   when the other is there.
//! - An action with no `update`, no `copy` and no `remove: true` changes
//!   nothing, and has a warning. The schemas take such an action.
//! - An action that is in `actions` twice is applied twice (see `document`).
//! - When a target is in another target, the inner one changes first, in
//!   each version.
//! - A `copy` for a target that finds nothing selects nothing, so its
//!   JSONPath can find no value or many. It must still be a JSONPath.
//!
//! Nothing here stops at an error: each action has its own entry in the
//! report, and the caller decides what an error means.

use crate::document::{Action, Overlay, Version};
use crate::jsonpath::{Path, Query};
use crate::value::{Value, push_json_string};

/// What one action did.
#[derive(Debug, PartialEq)]
pub struct ActionReport {
    /// The `target` of the action.
    pub target: String,
    /// How many values the target matched. 0 is the usual sign of an overlay
    /// that is older than the document.
    pub matches: usize,
    /// Why the action failed. It changed nothing.
    pub error: Option<String>,
    /// Why an action that did not fail changed nothing.
    pub warning: Option<String>,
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

    /// `{"error": string | null, "actions": [{"target", "matches", "error", "warning"}]}`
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
            out.push_str(",\"warning\":");
            push_optional(&mut out, action.warning.as_deref());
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

const BOTH: &str = "The action has both `update` and `copy`, so it changes nothing. Give one of the two.";
const NEITHER: &str = "The action has no `update`, no `copy` and no `remove: true`, so it changes nothing.";

/// Applies each action of `overlay` to `document`, in order, each to the
/// result of the one before it.
pub fn apply_overlay(document: &mut Value, overlay: &Value) -> OverlayReport {
    let overlay = match Overlay::read(overlay) {
        Ok(overlay) => overlay,
        Err(error) => return OverlayReport::failed(error),
    };

    let actions = overlay
        .actions
        .iter()
        .map(|action| {
            let target = action.target.to_string();
            match apply_action(document, action, overlay.version) {
                Ok((matches, warning)) => ActionReport { target, matches, error: None, warning: warning.map(str::to_string) },
                Err(error) => ActionReport { target, matches: 0, error: Some(error), warning: None },
            }
        })
        .collect();

    OverlayReport { error: None, actions }
}

/// Returns how many values the target matched, and why the action changed
/// nothing when it has no effect.
fn apply_action(document: &mut Value, action: &Action, version: Version) -> Result<(usize, Option<&'static str>), String> {
    // Each value once, and a value before the values in it.
    let mut paths = Query::parse(action.target)?.paths(document);
    paths.sort_unstable();
    paths.dedup();

    let warning = match (action.remove, action.update, action.copy) {
        (true, ..) => {
            if paths.iter().any(|path| path.is_empty()) {
                return Err("Cannot remove the root of the document".to_string());
            }
            remove_all(document, &paths);
            None
        }
        (false, Some(_), Some(_)) => Some(BOTH),
        (false, None, None) => Some(NEITHER),
        (false, Some(update), None) => {
            update_all(document, &paths, update, version)?;
            None
        }
        (false, None, Some(copy)) => {
            let copy_query = Query::parse(copy).map_err(|error| format!("`copy`: {error}"))?;
            // A target that finds nothing has nothing to give a value to.
            if paths.is_empty() {
                return Ok((0, None));
            }
            let source = copy_query.paths(document);
            let [source] = &source[..] else {
                return Err(format!("`copy` must select one value. {copy} selects {}.", source.len()));
            };
            // A copy of the value: a target can be in it, or it in a target.
            let value = document.at(source).cloned().unwrap_or(Value::Null);
            update_all(document, &paths, &value, version)?;
            None
        }
    };

    Ok((paths.len(), warning))
}

/// From the end to the start: a removal never moves a value that is still
/// to be removed.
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

fn update_all(document: &mut Value, paths: &[Path], update: &Value, version: Version) -> Result<(), String> {
    if version == Version::V1_0 {
        return update_all_1_0(document, paths, update);
    }

    let kinds: Vec<Kind> = paths.iter().filter_map(|path| document.at(path)).map(Kind::of).collect();
    let Some(&kind) = kinds.first() else { return Ok(()) };
    if kinds.iter().any(|other| *other != kind) {
        return Err("The target selects values of more than one kind. For an `update` or a `copy`, all of them are objects, all are arrays, or all are primitive values".to_string());
    }
    match (kind, Kind::of(update)) {
        (Kind::Object, Kind::Object) | (Kind::Array, _) | (Kind::Primitive, Kind::Primitive) => {}
        (Kind::Object, new) => return Err(format!("The target selects an object, which takes only an object. The new value is {}", new.name())),
        (Kind::Primitive, new) => return Err(format!("The target selects a primitive value, which takes only a primitive value. The new value is {}", new.name())),
    }

    // The paths are in order, so a target in another target comes just
    // after it.
    let nested = paths.windows(2).any(|pair| pair[1].starts_with(&pair[0]));

    if nested {
        // A change to a target changes the targets in it. So each target is
        // checked just before it changes, in a copy that takes the place of
        // the document only when every target passed.
        //
        // From the end to the start, as for an Overlay 1.0: a target in
        // another target changes first.
        let mut changed = document.clone();
        for path in paths.iter().rev() {
            if let Some(target) = changed.at_mut(path) {
                check(target, update)?;
                put(target, update);
            }
        }
        *document = changed;
        return Ok(());
    }

    // All of the targets are checked first, so an action that fails changes
    // nothing.
    for path in paths {
        if let Some(target) = document.at(path) {
            check(target, update)?;
        }
    }
    for path in paths {
        if let Some(target) = document.at_mut(path) {
            put(target, update);
        }
    }
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Kind {
    Object,
    Array,
    Primitive,
}

impl Kind {
    fn of(value: &Value) -> Kind {
        match value {
            Value::Object(_) => Kind::Object,
            Value::Array(_) => Kind::Array,
            _ => Kind::Primitive,
        }
    }

    fn name(self) -> &'static str {
        match self {
            Kind::Object => "an object",
            Kind::Array => "an array",
            Kind::Primitive => "a primitive value",
        }
    }
}

/// The error of an `update` that the target cannot take (1.1 and later).
fn check(target: &Value, update: &Value) -> Result<(), String> {
    match (target, update) {
        (Value::Object(members), Value::Object(added)) => check_members(members, added, &mut Vec::new()),
        (Value::Array(_), _) => Ok(()),
        (target, update) if Kind::of(target) == Kind::Primitive && Kind::of(update) == Kind::Primitive => Ok(()),
        (target, update) => Err(format!("Cannot give {} to {}", Kind::of(update).name(), Kind::of(target).name())),
    }
}

/// A member that is in both objects has two primitive values, two arrays or
/// two objects. `trail` has the keys from the target to the members.
fn check_members<'a>(members: &[(Box<str>, Value)], added: &'a [(Box<str>, Value)], trail: &mut Vec<&'a str>) -> Result<(), String> {
    for (key, incoming) in added {
        let Some((_, existing)) = members.iter().find(|(name, _)| name == key) else { continue };
        trail.push(key);
        match (existing, incoming) {
            (Value::Object(existing), Value::Object(incoming)) => check_members(existing, incoming, trail)?,
            (existing, incoming) if Kind::of(existing) != Kind::of(incoming) => {
                return Err(format!(
                    "Cannot merge the member `{}`: the target has {} and the new value has {}. To put a value of another kind there, remove the member in an action before this one",
                    trail.join("."),
                    Kind::of(existing).name(),
                    Kind::of(incoming).name()
                ));
            }
            _ => {}
        }
        trail.pop();
    }
    Ok(())
}

/// Gives `update` to a target that `check` passed.
fn put(target: &mut Value, update: &Value) {
    match (target, update) {
        (Value::Object(members), Value::Object(added)) => merge_members(members, added),
        (Value::Array(items), Value::Array(added)) => items.extend(added.iter().cloned()),
        (Value::Array(items), added) => items.push(added.clone()),
        (target, update) => *target = update.clone(),
    }
}

/// Merges `added` into `members`: two objects are merged member by member,
/// two arrays become one, and any other value takes the place of the old
/// one. For 1.1 and later, `check` has refused two values of other kinds.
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

/// An `update` of an Overlay 1.0.
fn update_all_1_0(document: &mut Value, paths: &[Path], update: &Value) -> Result<(), String> {
    // All of the targets are checked first, so an action that fails changes
    // nothing.
    for path in paths {
        match (document.at(path), update) {
            (Some(Value::Array(_)), _) | (Some(Value::Object(_)), Value::Object(_)) => {}
            (Some(Value::Object(_)), _) => return Err("Cannot apply an update that is not an object to an object".to_string()),
            // 1.1 and later give a primitive value to a primitive value,
            // and nothing else.
            _ if Kind::of(update) == Kind::Primitive => {
                return Err("Cannot apply an update to a value that is not an object or an array. An Overlay 1.1 or later can".to_string());
            }
            _ => return Err("Cannot apply an update to a value that is not an object or an array".to_string()),
        }
    }

    // From the end to the start: a target in another target changes first,
    // so the merge into the outer one finds it as the check did.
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::value::json_equal;

    const DOC: &str = r#"{
        "info": {"title": "T", "description": "D"},
        "servers": [{"url": "a"}, {"url": "b"}, {"url": "c"}],
        "tags": [{"name": "x"}],
        "paths": {"/a": {"get": {"tags": ["one"], "description": "A"}}, "/b": {"get": {"description": "B"}}}
    }"#;

    fn run_version(version: &str, actions: &str) -> (String, OverlayReport) {
        let mut document = Value::parse(DOC.to_string()).unwrap();
        let overlay = Value::parse(format!(r#"{{"overlay":"{version}","info":{{"title":"T","version":"1"}},"actions":{actions}}}"#)).unwrap();
        let report = apply_overlay(&mut document, &overlay);
        (document.to_json(0), report)
    }

    /// An Overlay 1.2 with these actions.
    fn run(actions: &str) -> (String, OverlayReport) {
        run_version("1.2.0", actions)
    }

    fn expect(json: &str) -> String {
        Value::parse(json.to_string()).unwrap().to_json(0)
    }

    fn matched(target: &str, matches: usize) -> ActionReport {
        ActionReport { target: target.to_string(), matches, error: None, warning: None }
    }

    /// The error of the one action, which changed nothing.
    fn error(version: &str, action: &str) -> String {
        let (document, report) = run_version(version, &format!("[{action}]"));
        assert_eq!(document, expect(DOC), "{action}");
        assert_eq!(report.actions[0].matches, 0, "{action}");
        report.actions[0].error.clone().unwrap_or_else(|| panic!("no error: {action}"))
    }

    // --- Every version ---

    #[test]
    fn update_merges_objects_and_joins_arrays() {
        for version in ["1.0.0", "1.1.0", "1.2.0"] {
            let (document, report) = run_version(version, r#"[{"target":"$.paths.*.get","update":{"tags":["two"],"x-a":{"b":1}}}]"#);
            assert_eq!(report.actions, [matched("$.paths.*.get", 2)]);
            assert!(document.contains(r#""/a":{"get":{"tags":["one","two"],"description":"A","x-a":{"b":1}}}"#));
            assert!(document.contains(r#""/b":{"get":{"description":"B","tags":["two"],"x-a":{"b":1}}}"#));
        }
    }

    #[test]
    fn update_of_the_root() {
        let (document, _) = run(r#"[{"target":"$","update":{"info":{"title":"New"},"x-root":true}}]"#);
        assert!(document.starts_with(r#"{"info":{"title":"New","description":"D"},"#));
        assert!(document.ends_with(r#","x-root":true}"#));
    }

    #[test]
    fn update_of_an_array_adds_to_it() {
        for version in ["1.0.0", "1.2.0"] {
            let (document, _) = run_version(version, r#"[{"target":"$.tags","update":{"name":"y"}},{"target":"$.tags","update":[{"name":"z"}]},{"target":"$.paths['/a'].get.tags","update":"two"}]"#);
            assert!(document.contains(r#""tags":[{"name":"x"},{"name":"y"},{"name":"z"}]"#));
            assert!(document.contains(r#""tags":["one","two"]"#));
        }
    }

    #[test]
    fn an_action_that_is_there_twice_is_applied_twice() {
        for version in ["1.0.0", "1.1.0", "1.2.0"] {
            let (document, report) = run_version(version, r#"[{"target":"$.tags","update":{"name":"y"}},{"target":"$.tags","update":{"name":"y"}},{"target":"$.tags[0]","remove":true},{"target":"$.tags[0]","remove":true}]"#);
            assert!(report.error.is_none());
            assert!(document.contains(r#""tags":[{"name":"y"}]"#));
        }
    }

    #[test]
    fn targets_in_other_targets_change_in_one_order_in_each_version() {
        for version in ["1.0.0", "1.1.0", "1.2.0"] {
            let mut document = Value::parse(r#"{"a":{"x":{"b":[0]},"b":[0]}}"#.to_string()).unwrap();
            let overlay = Value::parse(format!(
                r#"{{"overlay":"{version}","info":{{"title":"T","version":"1"}},"actions":[{{"target":"$..[?@.b]","update":{{"x":{{"b":[1]}},"b":[2]}}}}]}}"#
            ))
            .unwrap();
            let report = apply_overlay(&mut document, &overlay);
            assert_eq!(report.actions[0].error, None, "{version}");
            assert_eq!(document.to_json(0), r#"{"a":{"x":{"b":[0,2,1],"x":{"b":[1]}},"b":[0,2]}}"#, "{version}");
        }
    }

    #[test]
    fn a_copy_for_a_target_with_no_match_is_not_an_error() {
        let (document, report) = run(r#"[{"target":"$.gone","copy":"$.alsogone"},{"target":"$.gone","copy":"$.servers[*]"}]"#);
        assert_eq!(document, expect(DOC));
        assert_eq!(report.actions, vec![matched("$.gone", 0), matched("$.gone", 0)]);
        // A `copy` that is not a JSONPath is an error with or without a match.
        assert!(error("1.2.0", r#"{"target":"$.gone","copy":"alsogone"}"#).starts_with("`copy`: "));
    }

    #[test]
    fn blank_space_around_a_target_and_a_copy_is_not_part_of_them() {
        let (document, report) = run(r#"[{"target":"$.info.title\n","update":"New"},{"target":" $.info.description\r\n","copy":"\t$.info.title\n"}]"#);
        assert!(document.starts_with(r#"{"info":{"title":"New","description":"New"},"#));
        assert_eq!(report.actions, vec![matched("$.info.title", 1), matched("$.info.description", 1)]);
    }

    #[test]
    fn update_reaches_a_target_in_another_target() {
        for version in ["1.0.0", "1.2.0"] {
            let (document, report) = run_version(version, r#"[{"target":"$.paths..[?(@.description)]","update":{"x-seen":true}}]"#);
            assert_eq!(report.actions[0].matches, 2);
            assert_eq!(document.matches(r#""x-seen":true"#).count(), 2);
        }
        let (document, report) = run(r#"[{"target":"$.paths['/a','/a'].get","update":{"x-n":{"a":[1]}}},{"target":"$..[?@.get || @['x-n']]","update":{"x-n":{"a":[2]}}}]"#);
        assert_eq!(report.actions.iter().map(|action| action.matches).collect::<Vec<_>>(), [1, 3]);
        assert!(document.contains(r#""/a":{"get":{"tags":["one"],"description":"A","x-n":{"a":[1,2]}},"x-n":{"a":[2]}}"#));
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
    fn remove_of_a_primitive_item_of_an_array() {
        let (document, _) = run(r#"[{"target":"$.paths.*.get.tags[?@ == 'one']","remove":true}]"#);
        assert!(document.contains(r#""tags":[]"#));
    }

    #[test]
    fn remove_goes_before_update_and_copy() {
        let (document, report) = run(r#"[{"target":"$.info.description","remove":true,"update":"New","copy":"$.info.title"}]"#);
        assert_eq!(report.actions, [matched("$.info.description", 1)]);
        assert!(document.starts_with(r#"{"info":{"title":"T"},"#));
    }

    #[test]
    fn a_target_with_no_match_is_not_an_error() {
        let (document, report) = run(r#"[{"target":"$.components.schemas.Pet","update":{"a":1}},{"target":"$.none","copy":"$.info"},{"target":"$.none","remove":true}]"#);
        assert_eq!(report.actions, [matched("$.components.schemas.Pet", 0), matched("$.none", 0), matched("$.none", 0)]);
        assert_eq!(document, expect(DOC));
    }

    #[test]
    fn an_action_with_nothing_to_do_has_a_warning() {
        let (document, report) = run(r#"[{"target":"$.info"},{"target":"$.info","remove":false},{"target":"$.info","update":{"a":1},"copy":"$.tags[0]"}]"#);
        assert_eq!(document, expect(DOC));
        assert_eq!(report.actions.iter().map(|action| (action.matches, action.error.as_deref(), action.warning.as_deref())).collect::<Vec<_>>(), [
            (1, None, Some(NEITHER)),
            (1, None, Some(NEITHER)),
            (1, None, Some(BOTH))
        ]);
    }

    #[test]
    fn an_action_that_fails_changes_nothing() {
        for version in ["1.0.0", "1.2.0"] {
            assert!(error(version, r#"{"target":"$.info[","update":{"a":1}}"#).contains("JSONPath"));
            assert_eq!(error(version, r#"{"target":"$","remove":true}"#), "Cannot remove the root of the document");
            assert!(!error(version, r#"{"target":"$.info","update":"text"}"#).is_empty());
        }
    }

    #[test]
    fn a_document_that_is_not_an_overlay_applies_nothing() {
        let mut document = Value::parse(DOC.to_string()).unwrap();
        let report = apply_overlay(&mut document, &Value::parse(r#"{"openapi":"3.1.0"}"#.to_string()).unwrap());
        assert_eq!(report.to_json(), r#"{"error":"The document is not an Overlay: it has no `overlay` version.","actions":[]}"#);

        // The second action is not an action, so the first does not run.
        let overlay = r#"{"overlay":"1.1.0","info":{"title":"T","version":"1"},"actions":[{"target":"$.info","remove":true},{"update":1}]}"#;
        let report = apply_overlay(&mut document, &Value::parse(overlay.to_string()).unwrap());
        assert_eq!(report.error.as_deref(), Some("The document is not an Overlay: `actions[1]` has no `target`."));
        assert_eq!(document.to_json(0), expect(DOC));
    }

    #[test]
    fn report_json() {
        let (_, report) = run(r#"[{"target":"$.info","update":{"a":1}},{"target":"$.info.title","update":{"a":1}},{"target":"$.tags"}]"#);
        assert_eq!(
            report.to_json(),
            format!(
                r#"{{"error":null,"actions":[{{"target":"$.info","matches":1,"error":null,"warning":null}},{{"target":"$.info.title","matches":0,"error":"The target selects a primitive value, which takes only a primitive value. The new value is an object","warning":null}},{{"target":"$.tags","matches":1,"error":null,"warning":"{NEITHER}"}}]}}"#
            )
        );
    }

    // --- 1.1 and later ---

    #[test]
    fn update_of_a_primitive_value_takes_its_place() {
        let (document, report) = run(r#"[{"target":"$.info.title","update":"New"},{"target":"$..description","update":null},{"target":"$.servers[0].url","update":1.50}]"#);
        assert_eq!(report.actions, [matched("$.info.title", 1), matched("$..description", 3), matched("$.servers[0].url", 1)]);
        assert!(document.starts_with(r#"{"info":{"title":"New","description":null},"servers":[{"url":1.50},"#));
        assert_eq!(document.matches(r#""description":null"#).count(), 3);
    }

    #[test]
    fn the_targets_of_an_update_are_of_one_kind() {
        let kinds = "The target selects values of more than one kind. For an `update` or a `copy`, all of them are objects, all are arrays, or all are primitive values";
        assert_eq!(error("1.1.0", r#"{"target":"$.*","update":{"a":1}}"#), kinds);
        assert_eq!(error("1.2.0", r#"{"target":"$['info','tags']","copy":"$.servers[0]"}"#), kinds);
        assert_eq!(error("1.2.0", r#"{"target":"$.paths['/a'].get.*","update":"x"}"#), kinds);
    }

    #[test]
    fn a_target_takes_only_a_value_that_its_kind_can_take() {
        assert_eq!(error("1.1.0", r#"{"target":"$.info","update":"text"}"#), "The target selects an object, which takes only an object. The new value is a primitive value");
        assert_eq!(error("1.1.0", r#"{"target":"$.info","update":[1]}"#), "The target selects an object, which takes only an object. The new value is an array");
        assert_eq!(
            error("1.1.0", r#"{"target":"$.info.title","update":["a"]}"#),
            "The target selects a primitive value, which takes only a primitive value. The new value is an array"
        );
        assert_eq!(
            error("1.2.0", r#"{"target":"$.info.title","copy":"$.info"}"#),
            "The target selects a primitive value, which takes only a primitive value. The new value is an object"
        );
    }

    #[test]
    fn a_merge_of_two_values_of_other_kinds_is_an_error() {
        let remove = "To put a value of another kind there, remove the member in an action before this one";
        assert_eq!(
            error("1.1.0", r#"{"target":"$.paths.*","update":{"get":{"description":"New","tags":"one"}}}"#),
            format!("Cannot merge the member `get.tags`: the target has an array and the new value has a primitive value. {remove}")
        );
        assert_eq!(
            error("1.2.0", r#"{"target":"$","update":{"x-new":1,"info":{"title":{"en":"T"}}}}"#),
            format!("Cannot merge the member `info.title`: the target has a primitive value and the new value has an object. {remove}")
        );
        assert_eq!(
            error("1.2.0", r#"{"target":"$","update":{"info":null}}"#),
            format!("Cannot merge the member `info`: the target has an object and the new value has a primitive value. {remove}")
        );
        // In an Overlay 1.0 the new value takes the place of the old one.
        let (document, report) = run_version("1.0.0", r#"[{"target":"$.info","update":{"title":["a"],"description":{"en":"D"}}}]"#);
        assert_eq!(report.actions, [matched("$.info", 1)]);
        assert!(document.starts_with(r#"{"info":{"title":["a"],"description":{"en":"D"}},"#));
    }

    #[test]
    fn a_target_in_another_target_that_fails_changes_nothing() {
        // The targets are `/a`, `/a`.get and `/b`. `get` changes first, and
        // has the number for `x-n`. `/a` then gives its `get` the member
        // `x-n` as an object, which cannot merge with that number.
        let action = r#"{"target":"$.paths..[?@.get || @.tags]","update":{"get":{"x-n":{"a":1}},"x-n":1}}"#;
        assert!(error("1.2.0", action).starts_with("Cannot merge the member `get.x-n`: the target has a primitive value and the new value has an object."));
    }

    #[test]
    fn copy_gives_each_target_one_value_of_the_document() {
        let (document, report) = run(
            r#"[
                {"target":"$.paths['/b'].get","copy":"$.paths['/a'].get"},
                {"target":"$.tags","copy":"$.servers"},
                {"target":"$.tags","copy":"$.info.title"},
                {"target":"$.info.description","copy":"$.servers[2].url"}
            ]"#,
        );
        assert!(report.actions.iter().all(|action| action.error.is_none() && action.matches == 1));
        assert!(document.contains(r#""/b":{"get":{"description":"A","tags":["one"]}}"#));
        assert!(document.contains(r#""tags":[{"name":"x"},{"url":"a"},{"url":"b"},{"url":"c"},"T"]"#));
        assert!(document.contains(r#""description":"c"}"#));
    }

    #[test]
    fn copy_into_the_value_that_it_copies() {
        let (document, _) = run(r#"[{"target":"$.info","update":{"x-in":{}}},{"target":"$.info['x-in']","copy":"$.info"},{"target":"$.servers","copy":"$.servers"}]"#);
        assert!(document.starts_with(r#"{"info":{"title":"T","description":"D","x-in":{"title":"T","description":"D","x-in":{}}},"#));
        assert!(document.contains(r#""servers":[{"url":"a"},{"url":"b"},{"url":"c"},{"url":"a"},{"url":"b"},{"url":"c"}]"#));
    }

    #[test]
    fn copy_selects_one_value() {
        assert_eq!(error("1.1.0", r#"{"target":"$.info","copy":"$.none"}"#), "`copy` must select one value. $.none selects 0.");
        assert_eq!(error("1.1.0", r#"{"target":"$.tags","copy":"$.servers[*]"}"#), "`copy` must select one value. $.servers[*] selects 3.");
        assert!(error("1.1.0", r#"{"target":"$.tags","copy":"servers"}"#).starts_with("`copy`: A JSONPath starts with `$`"));
    }

    #[test]
    fn a_reusable_action_applies_to_the_target_of_each_reference() {
        let mut document = Value::parse(DOC.to_string()).unwrap();
        let overlay = r##"{
            "overlay": "1.2.0",
            "info": {"title": "T", "version": "1"},
            "components": {"actions": {"mark": {"fields": {"update": {"x-seen": true}}}, "drop": {"fields": {"remove": true}}}},
            "actions": [
                {"$ref": "#/components/actions/mark", "target": "$.paths.*.get"},
                {"$ref": "#/components/actions/mark", "target": "$.info"},
                {"$ref": "#/components/actions/drop", "target": "$.servers[1:]"}
            ]
        }"##;
        let report = apply_overlay(&mut document, &Value::parse(overlay.to_string()).unwrap());
        assert_eq!(report.actions, [matched("$.paths.*.get", 2), matched("$.info", 1), matched("$.servers[1:]", 2)]);
        let json = document.to_json(0);
        assert_eq!(json.matches(r#""x-seen":true"#).count(), 3);
        assert!(json.contains(r#""servers":[{"url":"a"}]"#));
    }

    // --- 1.0 ---

    #[test]
    fn an_overlay_1_0_does_not_update_a_primitive_value() {
        assert_eq!(
            error("1.0.0", r#"{"target":"$.info.title","update":"New"}"#),
            "Cannot apply an update to a value that is not an object or an array. An Overlay 1.1 or later can"
        );
        // 1.1 and later refuse an object for a string too, so the message
        // does not name them.
        assert_eq!(error("1.0.0", r#"{"target":"$.info.title","update":{"a":1}}"#), "Cannot apply an update to a value that is not an object or an array");
        assert_eq!(error("1.0.0", r#"{"target":"$.info","update":"text"}"#), "Cannot apply an update that is not an object to an object");
        // A removal of one is as in every version.
        let (document, _) = run_version("1.0.0", r#"[{"target":"$.info.title","remove":true}]"#);
        assert!(document.starts_with(r#"{"info":{"description":"D"},"#));
    }

    #[test]
    fn results_are_the_same_json_for_each_version_where_they_agree() {
        let actions = r#"[{"target":"$.info","update":{"x-a":[1]}},{"target":"$.servers[?@.url != 'a']","remove":true}]"#;
        let read = |version| Value::parse(run_version(version, actions).0).unwrap();
        assert!(json_equal(&read("1.0.0"), &read("1.2.0")));
    }
}
