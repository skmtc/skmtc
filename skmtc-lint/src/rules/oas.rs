//! Ports of the functions behind `spectral:oas` rules. Each one follows the
//! TypeScript in `spectral/packages/rulesets/src/oas/functions`, reading the
//! document as Spectral sees it after resolving local `$ref`s.
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::Finding;
use crate::doc::{Document, Kind};

pub(super) const OPERATION_KEYS: [&str; 8] = ["get", "head", "post", "put", "patch", "delete", "options", "trace"];

/// One operation from `getAllOperations`: path key, method key, node.
pub(super) struct Operation<'a> {
    pub(super) path: std::borrow::Cow<'a, str>,
    pub(super) method: std::borrow::Cow<'a, str>,
    pub(super) node: u32,
}

/// `getAllOperations`: every object-valued method key under every
/// object-valued path item, in document order.
pub(super) fn all_operations(doc: &Document) -> Vec<Operation<'_>> {
    let Some(paths) = doc.get(doc.root, "paths").map(|id| doc.deref(id)) else {
        return Vec::new();
    };
    doc.object_entries(paths)
        .iter()
        .filter_map(|path_entry| {
            let item = doc.deref(path_entry.value);
            (doc.node(item).kind == Kind::Object).then(|| (doc.key(path_entry), item))
        })
        .flat_map(|(path, item)| {
            doc.object_entries(item).iter().filter_map(move |op_entry| {
                let method = doc.key(op_entry);
                let node = doc.deref(op_entry.value);
                let is_operation = OPERATION_KEYS.contains(&method.as_ref()) && doc.node(node).kind == Kind::Object;
                is_operation.then(|| Operation { path: path.clone(), method, node })
            })
        })
        .collect()
}

/// `#OperationObject` (`$.paths[*][get,put,post,delete,options,head,patch,trace]`):
/// the value under each method key of each path item, whatever its type.
pub(super) fn operation_objects(doc: &Document) -> Vec<(Vec<String>, u32)> {
    let Some(paths) = doc.get(doc.root, "paths").map(|id| doc.deref(id)) else {
        return Vec::new();
    };
    children(doc, paths)
        .into_iter()
        .flat_map(|(path_key, item)| {
            let item = doc.deref(item);
            doc.object_entries(item)
                .iter()
                .filter(|e| OPERATION_KEYS.contains(&doc.key(e).as_ref()))
                .map(|e| (vec!["paths".to_string(), path_key.clone(), doc.key(e).into_owned()], doc.deref(e.value)))
                .collect::<Vec<_>>()
        })
        .collect()
}

/// `[*]`: members of an object or items of an array, with their segment.
pub(super) fn children(doc: &Document, id: u32) -> Vec<(String, u32)> {
    match doc.node(id).kind {
        Kind::Object => doc.object_entries(id).iter().map(|e| (doc.key(e).into_owned(), e.value)).collect(),
        Kind::Array => doc.array_items(id).iter().enumerate().map(|(i, &v)| (i.to_string(), v)).collect(),
        _ => Vec::new(),
    }
}

/// The value a rule's `then.field` points at, as Spectral's
/// `getLintTargets` finds it: a lodash `get` of a dotted field when the
/// target is an object or array, otherwise the target itself. `None` means
/// the field is missing (`undefined`). Returns the path the result reports.
pub(super) fn field_target(doc: &Document, base: &[String], target: u32, field: &str) -> (Vec<String>, Option<u32>) {
    if !matches!(doc.node(target).kind, Kind::Object | Kind::Array) {
        return (base.to_vec(), Some(target));
    }
    let segments: Vec<&str> = field.split('.').collect();
    let value = segments.iter().try_fold(target, |id, segment| doc.child(doc.deref(id), segment).map(|v| doc.deref(v)));
    let path = base.iter().cloned().chain(segments.iter().map(|s| s.to_string())).collect();
    (path, value)
}

/// JavaScript truthiness of a JSON value; `None` is `undefined`.
pub(super) fn is_truthy(doc: &Document, id: Option<u32>) -> bool {
    let Some(id) = id else { return false };
    let n = doc.node(id);
    let raw = &doc.source[n.start as usize..n.end as usize];
    match n.kind {
        Kind::Null => false,
        Kind::Bool => raw == "true",
        Kind::Number => raw.parse::<f64>().is_ok_and(|v| v != 0.0 && !v.is_nan()),
        Kind::String => raw.len() > 2,
        Kind::Array | Kind::Object => true,
    }
}

/// `truthy` on `field` of each target: one finding at the field's path when
/// the value is falsy or missing.
pub(super) fn truthy_field(doc: &Document, targets: Vec<(Vec<String>, u32)>, field: &str, message: &str) -> Vec<Finding> {
    targets
        .into_iter()
        .filter_map(|(base, target)| {
            let (path, value) = field_target(doc, &base, target, field);
            (!is_truthy(doc, value)).then(|| Finding { path, message: message.to_string() })
        })
        .collect()
}

pub fn operation_description(doc: &Document) -> Vec<Finding> {
    truthy_field(doc, operation_objects(doc), "description", r#"Operation "description" must be present and non-empty string."#)
}

pub fn operation_operation_id(doc: &Document) -> Vec<Finding> {
    truthy_field(doc, operation_objects(doc), "operationId", r#"Operation must have "operationId"."#)
}

pub fn info_contact(doc: &Document) -> Vec<Finding> {
    truthy_field(doc, vec![(Vec::new(), doc.root)], "info.contact", r#"Info object must have "contact" object."#)
}

/// `oasOpSuccessResponse` on each operation's `responses`: some key must be
/// a 2xx or 3xx code by JavaScript `Number()`, or `2XX`/`3XX` in OAS 3.
/// Skipped when `responses` is not an object, as the function's input
/// schema rejects it.
pub fn operation_success_response(doc: &Document) -> Vec<Finding> {
    let is_oas3 = super::formats_of(doc).contains(&super::Format::Oas3);
    operation_objects(doc)
        .into_iter()
        .filter_map(|(base, op)| {
            let (path, responses) = field_target(doc, &base, op, "responses");
            let responses = responses.filter(|&r| doc.node(r).kind == Kind::Object)?;
            let has_success = doc.object_entries(responses).iter().any(|e| {
                let code = doc.key(e);
                (is_oas3 && (code == "2XX" || code == "3XX")) || js_number(&code).is_some_and(|n| (200.0..400.0).contains(&n))
            });
            (!has_success).then(|| Finding {
                path,
                message: r#"Operation must have at least one "2xx" or "3xx" response."#.to_string(),
            })
        })
        .collect()
}

pub(super) use crate::schema::js::number_to_string as js_number_to_string;

/// JavaScript `Number(string)`; `None` for `NaN`.
/// `Number(s)` for rule modules; `None` for `NaN`.
pub(super) fn js_number_of_str(s: &str) -> Option<f64> {
    js_number(s)
}

fn js_number(s: &str) -> Option<f64> {
    let t = s.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}');
    if t.is_empty() {
        return Some(0.0);
    }
    let radix = |prefix: [&str; 2], radix: u32| {
        prefix.iter().find_map(|p| t.strip_prefix(p)).map(|digits| u64::from_str_radix(digits, radix).ok().map(|v| v as f64))
    };
    if let Some(v) = radix(["0x", "0X"], 16).or_else(|| radix(["0o", "0O"], 8)).or_else(|| radix(["0b", "0B"], 2)) {
        return v;
    }
    match t.trim_start_matches(['+', '-']) {
        "Infinity" => Some(if t.starts_with('-') { f64::NEG_INFINITY } else { f64::INFINITY }),
        rest if rest.chars().all(|c| c.is_ascii_digit() || matches!(c, '.' | 'e' | 'E' | '+' | '-')) => t.parse().ok(),
        _ => None,
    }
}

/// Keys every JS object literal already has through its prototype, so
/// `name in {}` is true for them. `oasPathParam` keys plain objects by
/// parameter name, and Spectral reports accordingly.
pub const OBJECT_PROTOTYPE_KEYS: [&str; 12] = [
    "constructor",
    "hasOwnProperty",
    "isPrototypeOf",
    "propertyIsEnumerable",
    "toLocaleString",
    "toString",
    "valueOf",
    "__proto__",
    "__defineGetter__",
    "__defineSetter__",
    "__lookupGetter__",
    "__lookupSetter__",
];

/// A JS object used as a map from parameter name to its path: keeps
/// insertion order, and `contains` answers like the `in` operator.
#[derive(Default, Clone)]
struct JsMap(Vec<(String, Vec<String>)>);

impl JsMap {
    fn contains(&self, key: &str) -> bool {
        OBJECT_PROTOTYPE_KEYS.contains(&key) || self.0.iter().any(|(k, _)| k == key)
    }

    fn set(&mut self, key: String, value: Vec<String>) {
        match self.0.iter_mut().find(|(k, _)| *k == key) {
            Some(slot) => slot.1 = value,
            None => self.0.push((key, value)),
        }
    }
}

/// `String(value)` for a JSON value, as far as path parameter names need.
pub(super) fn js_string(doc: &Document, id: u32) -> String {
    let n = doc.node(id);
    match n.kind {
        Kind::String => doc.str_value(id).map(|s| s.into_owned()).unwrap_or_default(),
        Kind::Number => {
            let raw = &doc.source[n.start as usize..n.end as usize];
            raw.parse::<f64>().map_or_else(|_| raw.to_string(), |v| v.to_string())
        }
        Kind::Bool | Kind::Null => doc.source[n.start as usize..n.end as usize].to_string(),
        Kind::Object => "[object Object]".to_string(),
        Kind::Array => doc.array_items(id).iter().map(|&i| js_string(doc, doc.deref(i))).collect::<Vec<_>>().join(","),
    }
}

/// Matches of `/(\{;?\??[a-zA-Z0-9_-]+\*?\})/g` as (start, end) byte offsets.
fn path_template_matches(path: &str) -> Vec<(usize, usize)> {
    let bytes = path.as_bytes();
    let is_name = |b: u8| b.is_ascii_alphanumeric() || b == b'_' || b == b'-';
    let mut found = Vec::new();
    let mut start = 0;
    while start < bytes.len() {
        let attempt = (bytes[start] == b'{').then(|| {
            let mut i = start + 1;
            if bytes.get(i) == Some(&b';') {
                i += 1;
            }
            if bytes.get(i) == Some(&b'?') {
                i += 1;
            }
            let name_start = i;
            while bytes.get(i).is_some_and(|&b| is_name(b)) {
                i += 1;
            }
            if i == name_start {
                return None;
            }
            if bytes.get(i) == Some(&b'*') {
                i += 1;
            }
            (bytes.get(i) == Some(&b'}')).then_some(i + 1)
        });
        match attempt.flatten() {
            Some(end) => {
                found.push((start, end));
                start = end;
            }
            None => start += 1,
        }
    }
    found
}

/// `oasPathParam` on `$.paths`: equivalent paths, repeated template names,
/// path parameters that are not required, defined twice, unused, or missing.
pub fn path_params(doc: &Document) -> Vec<Finding> {
    let Some(paths) = doc.get(doc.root, "paths").map(|id| doc.deref(id)) else {
        return Vec::new();
    };
    if doc.node(paths).kind != Kind::Object {
        return Vec::new();
    }
    let mut results = Vec::new();
    let mut report = |message: String, path: Vec<String>| results.push(Finding { path, message });
    let mut unique_paths: Vec<(String, String)> = Vec::new();

    for entry in doc.object_entries(paths) {
        let path = doc.key(entry).into_owned();
        let path_value = doc.deref(entry.value);
        if !matches!(doc.node(path_value).kind, Kind::Object | Kind::Array) {
            continue;
        }
        let path_segments = vec!["paths".to_string(), path.clone()];

        let matches = path_template_matches(&path);
        let mut normalized = String::with_capacity(path.len());
        let mut last = 0;
        for &(s, e) in &matches {
            normalized.push_str(&path[last..s]);
            normalized.push('%');
            last = e;
        }
        normalized.push_str(&path[last..]);
        match unique_paths.iter().find(|(n, _)| *n == normalized) {
            Some((_, first)) => report(format!(r#"Paths "{first}" and "{path}" must not be equivalent."#), path_segments.clone()),
            None => unique_paths.push((normalized, path.clone())),
        }

        let mut path_elements: Vec<String> = Vec::new();
        for &(s, e) in &matches {
            let name: String = path[s..e].chars().filter(|c| !matches!(c, '{' | '}' | '?' | '*' | ';')).collect();
            if path_elements.contains(&name) {
                report(format!(r#"Path "{path}" must not use parameter "{{{name}}}" multiple times."#), path_segments.clone());
            } else {
                path_elements.push(name);
            }
        }

        let collect_params = |list: Option<u32>, base: &[String], report: &mut dyn FnMut(String, Vec<String>)| {
            let mut seen = JsMap::default();
            let Some(list) = list.map(|l| doc.deref(l)).filter(|&l| doc.node(l).kind == Kind::Array) else {
                return seen;
            };
            for (i, &param) in doc.array_items(list).iter().enumerate() {
                let param = doc.deref(param);
                if doc.node(param).kind != Kind::Object {
                    continue;
                }
                let is_path = doc.get(param, "in").and_then(|v| doc.str_value(doc.deref(v))).is_some_and(|v| v == "path");
                let Some(name) = doc.get(param, "name").filter(|_| is_path) else { continue };
                let name = js_string(doc, doc.deref(name));
                let param_path: Vec<String> = base.iter().cloned().chain(["parameters".to_string(), i.to_string()]).collect();
                let required = doc.get(param, "required").map(|r| doc.deref(r));
                let is_required = required.is_some_and(|r| doc.node(r).kind == Kind::Bool && doc.source[doc.node(r).start as usize..].starts_with("true"));
                if !is_required {
                    report(format!(r#"Path parameter "{name}" must have "required" property that is set to "true"."#), param_path.clone());
                }
                if seen.contains(&name) {
                    report(format!(r#"Path parameter "{name}" must not be defined multiple times."#), param_path);
                    continue;
                }
                seen.set(name, param_path);
            }
            seen
        };

        let top_params = collect_params(doc.get(path_value, "parameters"), &path_segments, &mut report);

        for op_entry in doc.object_entries(path_value) {
            let op = doc.key(op_entry);
            let op_value = doc.deref(op_entry.value);
            if !matches!(doc.node(op_value).kind, Kind::Object | Kind::Array) || !OPERATION_KEYS.contains(&op.as_ref()) {
                continue;
            }
            let operation_path: Vec<String> = path_segments.iter().cloned().chain([op.to_string()]).collect();
            let operation_params = collect_params(doc.get(op_value, "parameters"), &operation_path, &mut report);

            let mut defined = top_params.clone();
            for (k, v) in operation_params.0 {
                defined.set(k, v);
            }
            for (name, param_path) in &defined.0 {
                if !path_elements.contains(name) {
                    report(format!(r#"Parameter "{name}" must be used in path "{path}"."#), param_path.clone());
                }
            }
            for name in &path_elements {
                if !defined.contains(name) {
                    report(format!(r#"Operation must define parameter "{{{name}}}" as expected by path "{path}"."#), operation_path.clone());
                }
            }
        }
    }
    results
}

/// `oasTagDefined`: every tag on an operation must be named in the global
/// `tags` array. A non-string tag never matches, as with `Array.includes`.
pub fn operation_tag_defined(doc: &Document) -> Vec<Finding> {
    let global: Vec<String> = doc
        .get(doc.root, "tags")
        .map(|id| doc.deref(id))
        .map(|tags| {
            doc.array_items(tags)
                .iter()
                .filter_map(|&tag| {
                    let tag = doc.deref(tag);
                    let name = doc.get(tag, "name")?;
                    doc.str_value(name).map(|n| n.into_owned())
                })
                .collect()
        })
        .unwrap_or_default();

    all_operations(doc)
        .into_iter()
        .flat_map(|op| {
            let tags = doc.get(op.node, "tags").map(|id| doc.deref(id)).filter(|&id| doc.node(id).kind == Kind::Array);
            let items = tags.map(|id| doc.array_items(id)).unwrap_or_default();
            items
                .iter()
                .enumerate()
                .filter(|(_, tag)| {
                    let value = doc.str_value(doc.deref(**tag));
                    !value.is_some_and(|v| global.iter().any(|g| *g == v))
                })
                .map(|(i, _)| Finding {
                    path: vec!["paths".into(), op.path.to_string(), op.method.to_string(), "tags".into(), i.to_string()],
                    message: "Operation tags must be defined in global tags.".into(),
                })
                .collect::<Vec<_>>()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn findings(json: &str) -> Vec<Vec<String>> {
        let doc = Document::parse_json(json.to_string()).expect("valid JSON");
        operation_tag_defined(&doc).into_iter().map(|f| f.path).collect()
    }

    #[test]
    fn reports_tags_missing_from_global_tags() {
        let got = findings(
            r#"{"openapi":"3.0.0","tags":[{"name":"known"}],
                "paths":{"/a":{"get":{"tags":["known","unknown"]}}}}"#,
        );
        assert_eq!(got, vec![vec!["paths", "/a", "get", "tags", "1"]]);
    }

    #[test]
    fn ignores_non_operation_keys_and_non_object_operations() {
        let got = findings(r#"{"paths":{"/a":{"parameters":{"tags":["x"]},"x-get":{"tags":["x"]},"get":"nope"}}}"#);
        assert!(got.is_empty());
    }

    #[test]
    fn non_string_tags_are_always_reported() {
        // `globalTags.includes(1)` is false even if a tag is named "1".
        let got = findings(r#"{"tags":[{"name":"1"}],"paths":{"/a":{"get":{"tags":[1]}}}}"#);
        assert_eq!(got, vec![vec!["paths", "/a", "get", "tags", "0"]]);
    }

    fn run(rule: fn(&Document) -> Vec<Finding>, json: &str) -> Vec<(String, String)> {
        let doc = Document::parse_json(json.to_string()).expect("valid JSON");
        rule(&doc).into_iter().map(|f| (f.path.join("."), f.message)).collect()
    }

    #[test]
    fn truthy_reports_missing_and_empty_fields_at_their_paths() {
        let got = run(
            operation_description,
            r#"{"paths":{"/a":{"get":{},"put":{"description":""},"post":{"description":"ok"},"x-other":{}}}}"#,
        );
        let paths: Vec<_> = got.iter().map(|(p, _)| p.as_str()).collect();
        assert_eq!(paths, ["paths./a.get.description", "paths./a.put.description"]);
    }

    #[test]
    fn truthy_checks_a_scalar_operation_itself() {
        // getLintTargets passes a non-object target through without `field`.
        let got = run(operation_operation_id, r#"{"paths":{"/a":{"get":"x","put":0}}}"#);
        assert_eq!(got.iter().map(|(p, _)| p.as_str()).collect::<Vec<_>>(), ["paths./a.put"]);
    }

    #[test]
    fn success_response_uses_js_number_and_oas3_wildcards() {
        let ok = r#"{"openapi":"3.0.0","paths":{"/a":{"get":{"responses":{"2XX":{}}},"put":{"responses":{" 0xC8 ":{}}}}}}"#;
        assert!(run(operation_success_response, ok).is_empty());
        let bad = r#"{"swagger":"2.0","paths":{"/a":{"get":{"responses":{"2XX":{},"default":{},"400":{}}},"put":{}}}}"#;
        let got = run(operation_success_response, bad);
        assert_eq!(got.iter().map(|(p, _)| p.as_str()).collect::<Vec<_>>(), ["paths./a.get.responses"]);
    }

    #[test]
    fn path_params_reports_each_problem_kind() {
        let got = run(
            path_params,
            r#"{"paths":{
                "/a/{id}/{id}":{"get":{"parameters":[{"in":"path","name":"id","required":true}]}},
                "/b/{x}":{"parameters":[{"in":"path","name":"x"}],
                          "get":{"parameters":[{"in":"path","name":"y","required":true},{"in":"path","name":"y","required":true}]}},
                "/b/{z}":{"get":{}}}}"#,
        );
        let messages: Vec<_> = got.iter().map(|(_, m)| m.as_str()).collect();
        assert_eq!(
            messages,
            [
                r#"Path "/a/{id}/{id}" must not use parameter "{id}" multiple times."#,
                r#"Path parameter "x" must have "required" property that is set to "true"."#,
                r#"Path parameter "y" must not be defined multiple times."#,
                r#"Parameter "y" must be used in path "/b/{x}"."#,
                r#"Paths "/b/{x}" and "/b/{z}" must not be equivalent."#,
                r#"Operation must define parameter "{z}" as expected by path "/b/{z}"."#,
            ]
        );
    }

    #[test]
    fn path_params_treats_object_prototype_names_as_defined() {
        // `"toString" in {}` is true in JS, so Spectral never asks for it.
        let got = run(path_params, r#"{"paths":{"/a/{toString}":{"get":{}}}}"#);
        assert!(got.is_empty());
    }

    #[test]
    fn follows_refs_to_path_items() {
        let got = findings(
            r##"{"paths":{"/a":{"$ref":"#/x"}},"x":{"post":{"tags":["t"]}}}"##,
        );
        assert_eq!(got, vec![vec!["paths", "/a", "post", "tags", "0"]]);
    }
}
