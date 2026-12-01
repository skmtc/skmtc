//! Turns AJV errors into Spectral's messages and paths: a port of
//! `@stoplight/better-ajv-errors` plus the `schema` function's
//! `describeArrayItem` and `describeCombinator`.
//!
//! In part translated from `@stoplight/better-ajv-errors` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::js::{self, Cache};
use super::validate::AjvError;
use crate::doc::Document;

/// AJV's `instancePath`: `/` plus each segment with `~` and `/` escaped.
pub fn instance_path_string(segments: &[String]) -> String {
    segments.iter().map(|s| format!("/{}", s.replace('~', "~0").replace('/', "~1"))).collect()
}

/// `@stoplight/json`'s `decodePointerFragment`.
fn decode_fragment(segment: &str) -> String {
    segment.replace("~1", "/").replace("~0", "~")
}

/// A node of better-ajv-errors' error tree. `errors` is `None` once deleted.
struct TreeNode {
    errors: Option<Vec<usize>>,
    children: Vec<(String, TreeNode)>,
}

impl TreeNode {
    fn new() -> TreeNode {
        TreeNode { errors: Some(Vec::new()), children: Vec::new() }
    }

    fn child(&mut self, key: &str) -> &mut TreeNode {
        let index = match self.children.iter().position(|(k, _)| k == key) {
            Some(i) => i,
            None => {
                self.children.push((key.to_string(), TreeNode::new()));
                self.children.len() - 1
            }
        };
        &mut self.children[index].1
    }
}

/// `instancePath.match(/\/[\w$_-]+(\/\d+)?/g)`, or `[""]` at the root.
/// Characters outside that set break a segment, and a path with no match
/// at all drops its error, as in the original.
fn tree_keys(cache: &Cache, path: &str) -> Option<Vec<String>> {
    if path.is_empty() {
        return Some(vec![String::new()]);
    }
    let regex = cache.get(r"\/[\w$_-]+(\/\d+)?", "")?;
    let units: Vec<u16> = path.encode_utf16().collect();
    let keys: Vec<String> = regex.find_from_ucs2(&units, 0).map(|m| String::from_utf16_lossy(&units[m.range()])).collect();
    (!keys.is_empty()).then_some(keys)
}

fn is_keyword(errors: &[AjvError], indices: &[usize], keyword: &str) -> bool {
    indices.iter().all(|&i| errors[i].keyword == keyword)
}

/// `filterRedundantErrors`: drop a node's errors when it has an `anyOf`
/// error and children; drop an all-`enum` node that has siblings.
fn filter_redundant(node: &mut TreeNode, errors: &[AjvError]) {
    if node.errors.as_ref().is_some_and(|e| e.iter().any(|&i| errors[i].keyword == "anyOf")) && !node.children.is_empty() {
        node.errors = None;
    }
    let keys: Vec<String> = node.children.iter().map(|(k, _)| k.clone()).collect();
    for key in keys {
        let Some(index) = node.children.iter().position(|(k, _)| *k == key) else { continue };
        let all_enum = node.children[index].1.errors.as_ref().is_some_and(|e| !e.is_empty() && is_keyword(errors, e, "enum"));
        let mut child = match all_enum && node.children.len() > 1 {
            true => node.children.remove(index).1,
            false => std::mem::replace(&mut node.children[index].1, TreeNode::new()),
        };
        filter_redundant(&mut child, errors);
        if let Some(slot) = node.children.iter_mut().find(|(k, _)| *k == key) {
            slot.1 = child;
        }
    }
}

/// One message before Spectral's wording: (error, suggestion, instancePath).
struct Pretty {
    error: String,
    suggestion: Option<String>,
    path: String,
}

struct Context<'a> {
    errors: &'a [AjvError],
    data_doc: &'a Document,
    data_root: u32,
    property_path: &'a [String],
}

impl Context<'_> {
    fn property_name(&self, instance_path: &str) -> String {
        match instance_path.rfind('/') {
            Some(i) => instance_path[i + 1..].to_string(),
            None => self.property_path.last().cloned().unwrap_or_default(),
        }
    }

    fn pretty_name(&self, instance_path: &str) -> String {
        format!(r#""{}" property"#, self.property_name(instance_path))
    }

    fn value_at(&self, segments: &[String]) -> Option<u32> {
        segments.iter().try_fold(self.data_doc.deref(self.data_root), |id, s| self.data_doc.child(id, s).map(|c| self.data_doc.deref(c)))
    }
}

/// `cleanAjvMessage`: quotes become `"`, `NOT` becomes `not`.
fn clean(message: &str) -> String {
    message.replace('\'', "\"").replace("NOT", "not")
}

fn create_instances(node: &TreeNode, cx: &Context<'_>, out: &mut Vec<Pretty>) {
    let indices = node.errors.clone().unwrap_or_default();
    if !indices.is_empty() && is_keyword(cx.errors, &indices, "enum") {
        out.push(enum_error(cx, &indices));
        return;
    }
    for &i in &indices {
        let e = &cx.errors[i];
        let path = instance_path_string(&e.instance_path);
        let error = match e.keyword {
            "additionalProperties" => {
                format!(r#"Property "{}" is not expected to be here"#, e.params.additional_property.clone().unwrap_or_default())
            }
            "type" => format!(r#""{}" property type {}"#, cx.property_name(&path), e.message),
            _ => format!("{} {}", cx.pretty_name(&path), clean(&e.message)),
        };
        out.push(Pretty { error, suggestion: None, path });
    }
    for (_, child) in &node.children {
        create_instances(child, cx, out);
    }
}

/// Merged `enum` errors of one node, with a "Did you mean" suggestion.
fn enum_error(cx: &Context<'_>, indices: &[usize]) -> Pretty {
    let first = &cx.errors[indices[0]];
    // `new Set(...)`: primitives dedupe by value, objects by identity.
    let mut allowed: Vec<&super::validate::Allowed> = Vec::new();
    for &i in indices {
        for v in &cx.errors[i].params.allowed_values {
            let duplicate = allowed.iter().any(|a| match (a.identity, v.identity) {
                (Some(x), Some(y)) => x == y,
                (None, None) => a.json == v.json,
                _ => false,
            });
            if !duplicate {
                allowed.push(v);
            }
        }
    }
    let path = instance_path_string(&first.instance_path);
    let shown: Vec<String> = allowed
        .iter()
        .map(|v| match &v.string {
            Some(s) => format!(r#""{s}""#),
            None => v.json.clone(),
        })
        .collect();
    let error = format!("{} {}: {}", cx.pretty_name(&path), first.message, shown.join(", "));
    let current = cx.value_at(&first.instance_path).and_then(|v| cx.data_doc.str_value(v).map(|s| s.into_owned()));
    let suggestion = current.and_then(|current| {
        let mut candidates: Vec<(String, usize)> =
            allowed.iter().filter_map(|v| v.string.clone()).map(|s| (s.clone(), js::leven(&s, &current))).collect();
        candidates.sort_by_key(|(_, weight)| *weight);
        let (best, weight) = candidates.into_iter().next()?;
        (allowed.len() == 1 || weight < best.encode_utf16().count()).then(|| format!(r#"Did you mean "{best}"?"#))
    });
    Pretty { error, suggestion, path }
}

/// Spectral's `describeArrayItem`: `"3" property` becomes `Item at index 3`.
fn describe_array_item(message: &str, path: &str) -> String {
    let index = path.rsplit('/').next().unwrap_or("");
    if index.is_empty() || !index.bytes().all(|b| b.is_ascii_digit()) {
        return message.to_string();
    }
    let type_prefix = format!(r#""{index}" property type"#);
    if let Some(rest) = message.strip_prefix(&type_prefix) {
        return format!("Item at index {index}{rest}");
    }
    let prefix = format!(r#""{index}" property"#);
    match message.strip_prefix(&prefix) {
        Some(rest) => format!("Item at index {index}{rest}"),
        None => message.to_string(),
    }
}

/// Spectral's messages and paths for one validated value. `property_path`
/// is the value's path in the document (`propertyPath` in the original).
pub fn spectral_messages(
    cache: &Cache,
    errors: &[AjvError],
    data_doc: &Document,
    data_root: u32,
    property_path: &[String],
) -> Vec<(String, Vec<String>)> {
    // `findUnmatchedCombinators`: anyOf always, oneOf when not two passed.
    let unmatched: Vec<(String, &'static str)> = errors
        .iter()
        .filter(|e| e.keyword == "anyOf" || (e.keyword == "oneOf" && !e.params.passing_schemas_is_array))
        .map(|e| (instance_path_string(&e.instance_path), e.keyword))
        .collect();

    let mut root = TreeNode { errors: None, children: Vec::new() };
    for (i, e) in errors.iter().enumerate() {
        let Some(keys) = tree_keys(cache, &instance_path_string(&e.instance_path)) else { continue };
        let mut node = &mut root;
        for key in &keys {
            node = node.child(key);
        }
        node.errors.get_or_insert_with(Vec::new).push(i);
    }
    filter_redundant(&mut root, errors);

    let cx = Context { errors, data_doc, data_root, property_path };
    let mut pretty = Vec::new();
    create_instances(&root, &cx, &mut pretty);

    pretty
        .into_iter()
        .map(|p| {
            let message = match &p.suggestion {
                Some(s) => format!("{}. {s}", p.error),
                None => p.error.clone(),
            };
            let mut message = describe_array_item(&message, &p.path);
            let combinator = unmatched.iter().rev().find(|(path, _)| *path == p.path).map(|(_, k)| *k);
            if let Some(k) = combinator
                && message.ends_with(&format!(" in {k}"))
            {
                message.push_str(". None of the schemas matched, see the other errors reported for this value");
            }
            let mut path = property_path.to_vec();
            if !p.path.is_empty() {
                path.extend(p.path.strip_prefix('/').unwrap_or(&p.path).split('/').map(decode_fragment));
            }
            (message, path)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tree_keys_follow_the_original_regex() {
        let r = Cache::default();
        assert_eq!(tree_keys(&r, "/items/0/name"), Some(vec!["/items/0".to_string(), "/name".to_string()]));
        // A dot ends the segment; the rest is silently dropped.
        assert_eq!(tree_keys(&r, "/a.b"), Some(vec!["/a".to_string()]));
        assert_eq!(tree_keys(&r, "/.x"), None);
        assert_eq!(tree_keys(&r, ""), Some(vec![String::new()]));
    }

    #[test]
    fn array_items_are_described_by_index() {
        assert_eq!(describe_array_item(r#""3" property type must be string"#, "/tags/3"), "Item at index 3 must be string");
        assert_eq!(describe_array_item(r#""3" property must match pattern "x""#, "/3"), r#"Item at index 3 must match pattern "x""#);
        assert_eq!(describe_array_item(r#""a" property must be string"#, "/a"), r#""a" property must be string"#);
    }
}
