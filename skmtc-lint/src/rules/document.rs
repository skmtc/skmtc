//! Rules on the document's top-level fields: info, servers, host, schemes
//! and the global tags list.
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::Finding;
use super::oas::{children, field_target, truthy_field};
use crate::doc::{Document, Kind};

fn finding(path: Vec<String>, message: &str) -> Finding {
    Finding { path, message: message.to_string() }
}

pub fn info_description(doc: &Document) -> Vec<Finding> {
    truthy_field(doc, vec![(Vec::new(), doc.root)], "info.description", r#"Info "description" must be present and non-empty string."#)
}

pub fn oas2_api_host(doc: &Document) -> Vec<Finding> {
    truthy_field(doc, vec![(Vec::new(), doc.root)], "host", r#"OpenAPI "host" must be present and non-empty string."#)
}

/// The `schema` function with `{type: array, minItems: 1, items: {type}}`.
/// AJV stops at the first error, so there is at most one finding: at the
/// field when it is missing, not an array or empty, else at the first item
/// of the wrong type.
fn non_empty_array_of(doc: &Document, field: &str, item_kind: Kind, message: &str) -> Vec<Finding> {
    let (path, value) = field_target(doc, &[], doc.root, field);
    let Some(array) = value.filter(|&v| doc.node(v).kind == Kind::Array && !doc.array_items(v).is_empty()) else {
        return vec![finding(path, message)];
    };
    doc.array_items(array)
        .iter()
        .position(|&item| doc.node(doc.deref(item)).kind != item_kind)
        .map(|i| vec![finding(path.iter().cloned().chain([i.to_string()]).collect(), message)])
        .unwrap_or_default()
}

/// The `schema` function with `{type: array, minItems: 1}`.
pub(super) fn non_empty_array(doc: &Document, field: &str, message: &str) -> Vec<Finding> {
    let (path, value) = field_target(doc, &[], doc.root, field);
    match value.is_some_and(|v| doc.node(v).kind == Kind::Array && !doc.array_items(v).is_empty()) {
        true => Vec::new(),
        false => vec![finding(path, message)],
    }
}

pub fn oas3_api_servers(doc: &Document) -> Vec<Finding> {
    non_empty_array_of(doc, "servers", Kind::Object, r#"OpenAPI "servers" must be present and non-empty array."#)
}

pub fn oas2_api_schemes(doc: &Document) -> Vec<Finding> {
    non_empty_array_of(doc, "schemes", Kind::String, r#"OpenAPI host "schemes" must be present and non-empty array."#)
}

/// `pattern` with `notMatch: '/$'` on `host`.
pub fn oas2_host_trailing_slash(doc: &Document) -> Vec<Finding> {
    let (path, value) = field_target(doc, &[], doc.root, "host");
    let host = value.and_then(|v| doc.str_value(v));
    match host.is_some_and(|h| h.ends_with('/')) {
        true => vec![finding(path, "Server URL must not have trailing slash.")],
        false => Vec::new(),
    }
}

/// JavaScript regex `.`: any character except a line terminator.
pub(super) fn is_regex_dot(c: char) -> bool {
    !matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

/// `pattern` with `notMatch: './$'` on `$.servers[*].url`.
pub fn oas3_server_trailing_slash(doc: &Document) -> Vec<Finding> {
    let Some(servers) = doc.get(doc.root, "servers").map(|s| doc.deref(s)) else {
        return Vec::new();
    };
    children(doc, servers)
        .into_iter()
        .filter_map(|(segment, server)| {
            let url = doc.get(doc.deref(server), "url")?;
            let url = doc.str_value(doc.deref(url))?;
            let mut tail = url.chars().rev();
            let trailing = tail.next() == Some('/') && tail.next().is_some_and(is_regex_dot);
            trailing.then(|| finding(vec!["servers".into(), segment, "url".into()], "Server URL must not have trailing slash."))
        })
        .collect()
}

/// `uniquenessTags` on `$.tags`. The input must be an array of objects with
/// a string `name`, or the rule is skipped. Each repeat of a name is reported.
pub fn openapi_tags_uniqueness(doc: &Document) -> Vec<Finding> {
    let Some(tags) = doc.get(doc.root, "tags").map(|t| doc.deref(t)).filter(|&t| doc.node(t).kind == Kind::Array) else {
        return Vec::new();
    };
    let names: Option<Vec<String>> = doc
        .array_items(tags)
        .iter()
        .map(|&tag| {
            let tag = doc.deref(tag);
            let name = doc.get(tag, "name").map(|n| doc.deref(n))?;
            doc.str_value(name).map(|n| n.into_owned())
        })
        .collect();
    let Some(names) = names else { return Vec::new() };
    names
        .iter()
        .enumerate()
        .filter(|(i, name)| names.iter().position(|n| n == *name) != Some(*i))
        .map(|(i, name)| {
            Finding {
                path: vec!["tags".into(), i.to_string(), "name".into()],
                message: format!(r#""tags" object contains duplicate tag name "{name}"."#),
            }
        })
        .collect()
}
