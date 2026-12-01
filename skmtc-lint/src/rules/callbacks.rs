//! Rules that report any value at a fixed path (Spectral's `undefined`
//! function), plus the examples `xor` rule, which reaches its targets
//! through deep scans under each operation.
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::Finding;
use super::oas::{children, operation_objects};
use crate::doc::{Document, Kind, Reach};
use crate::walk::Walk;

fn finding(path: Vec<String>, message: &str) -> Finding {
    Finding { path, message: message.to_string() }
}

/// `[*]` steps from `(path, node)`, resolving each value.
fn star(doc: &Document, from: Vec<(Vec<String>, u32)>) -> Vec<(Vec<String>, u32)> {
    from.into_iter()
        .flat_map(|(path, node)| {
            children(doc, node).into_iter().map(move |(key, child)| {
                let mut p = path.clone();
                p.push(key);
                (p, doc.deref(child))
            })
        })
        .collect()
}

/// A `.key` step: keeps nodes that are objects with `key`.
fn member(doc: &Document, from: Vec<(Vec<String>, u32)>, key: &str) -> Vec<(Vec<String>, u32)> {
    from.into_iter()
        .filter_map(|(mut path, node)| {
            let value = doc.get(node, key)?;
            path.push(key.to_string());
            Some((path, doc.deref(value)))
        })
        .collect()
}

/// `#OperationObject.callbacks[*][*][*].callbacks`.
pub fn oas3_callbacks_in_callbacks(doc: &Document) -> Vec<Finding> {
    let callbacks = member(doc, operation_objects(doc), "callbacks");
    let nested = member(doc, star(doc, star(doc, star(doc, callbacks))), "callbacks");
    nested.into_iter().map(|(path, _)| finding(path, "Callbacks should not be defined within a callback")).collect()
}

fn webhooks(doc: &Document) -> Vec<(Vec<String>, u32)> {
    member(doc, vec![(Vec::new(), doc.root)], "webhooks")
}

/// `$.webhooks[*][*].callbacks`.
pub fn oas3_1_callbacks_in_webhook(doc: &Document) -> Vec<Finding> {
    member(doc, star(doc, star(doc, webhooks(doc))), "callbacks")
        .into_iter()
        .map(|(path, _)| finding(path, "Callbacks should not be defined in a webhook."))
        .collect()
}

/// `$.webhooks.servers` and `$.webhooks[*][*].servers`.
pub fn oas3_1_servers_in_webhook(doc: &Document) -> Vec<Finding> {
    let mut found = member(doc, webhooks(doc), "servers");
    found.extend(member(doc, star(doc, star(doc, webhooks(doc))), "servers"));
    found.into_iter().map(|(path, _)| finding(path, "Servers should not be defined in a webhook.")).collect()
}

/// Objects under `key` anywhere below each of `starts`, following `$ref`s,
/// as `<start>..key` finds them. Each object is reported once, at the path
/// where the walk first met it.
fn deep_member(doc: &Document, starts: &[(Vec<String>, u32)], key: &str) -> Vec<(Vec<String>, u32)> {
    let mut walk = Walk::new(doc, true);
    let mut found = Vec::new();
    for (path, start) in starts {
        walk.descendants(*start, path, Reach::Same, &mut |p, k, value| {
            if k == key {
                found.push((p.to_vec(), value));
            }
        });
    }
    found
}

/// `xor` of `value` and `externalValue` on every Example Object the rule
/// targets. The message is the rule's description.
pub fn oas3_examples_value_or_external_value(doc: &Document) -> Vec<Finding> {
    let root = vec![(Vec::new(), doc.root)];
    let components = member(doc, root.clone(), "components");
    let paths = member(doc, root, "paths");
    let operation_members = star(doc, star(doc, paths));

    let mut examples = star(doc, member(doc, components.clone(), "examples"));
    for container in ["content", "parameters", "headers"] {
        examples.extend(star(doc, member(doc, star(doc, deep_member(doc, &operation_members, container)), "examples")));
    }
    for container in ["parameters", "headers"] {
        examples.extend(star(doc, member(doc, star(doc, member(doc, components.clone(), container)), "examples")));
    }

    examples
        .into_iter()
        .filter(|(_, example)| doc.node(*example).kind == Kind::Object)
        .filter(|(_, example)| {
            let present = ["value", "externalValue"].iter().filter(|k| doc.get(*example, k).is_some()).count();
            present != 1
        })
        .map(|(path, _)| finding(path, r#"Examples must have either "value" or "externalValue" field."#))
        .collect()
}
