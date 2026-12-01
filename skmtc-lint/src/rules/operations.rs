//! Rules on path keys and operations.
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::Finding;
use super::document::is_regex_dot;
use super::oas::{all_operations, children, field_target, js_string, operation_objects};
use crate::doc::{Document, Kind};

fn finding(path: Vec<String>, message: &str) -> Finding {
    Finding { path, message: message.to_string() }
}

/// `schema` with `{type: array, minItems: 1}` on each operation's `tags`.
pub fn operation_tags(doc: &Document) -> Vec<Finding> {
    operation_objects(doc)
        .into_iter()
        .filter_map(|(base, op)| {
            let (path, value) = field_target(doc, &base, op, "tags");
            let ok = value.is_some_and(|v| doc.node(v).kind == Kind::Array && !doc.array_items(v).is_empty());
            (!ok).then(|| finding(path, r#"Operation must have non-empty "tags" array."#))
        })
        .collect()
}

/// A JSON value as `Array.includes` compares it: primitives by value,
/// objects and arrays never equal to anything else.
#[derive(PartialEq)]
enum JsValue {
    Null,
    Bool(bool),
    Number(u64),
    String(String),
    Unique(u32),
}

fn js_value(doc: &Document, id: u32) -> JsValue {
    let n = doc.node(id);
    let raw = &doc.source[n.start as usize..n.end as usize];
    match n.kind {
        Kind::Null => JsValue::Null,
        Kind::Bool => JsValue::Bool(raw == "true"),
        // +0 and -0 are equal in JS; normalise before comparing bits.
        Kind::Number => JsValue::Number(raw.parse::<f64>().map_or(u64::MAX, |v| (v + 0.0).to_bits())),
        Kind::String => JsValue::String(doc.str_value(id).map(|s| s.into_owned()).unwrap_or_default()),
        Kind::Array | Kind::Object => JsValue::Unique(id),
    }
}

/// `oasOpIdUnique` on `$.paths`: every repeat of an `operationId` value.
pub fn operation_operation_id_unique(doc: &Document) -> Vec<Finding> {
    let mut seen: Vec<JsValue> = Vec::new();
    all_operations(doc)
        .into_iter()
        .filter_map(|op| {
            let id = js_value(doc, doc.deref(doc.get(op.node, "operationId")?));
            match seen.contains(&id) {
                true => Some(finding(
                    vec!["paths".into(), op.path.into_owned(), op.method.into_owned(), "operationId".into()],
                    r#"Every operation must have unique "operationId"."#,
                )),
                false => {
                    seen.push(id);
                    None
                }
            }
        })
        .collect()
}

/// `^[A-Za-z0-9-._~:/?#\[\]@!\$&'()*+,;=]*$`, the URL-safe characters.
fn is_url_safe(c: char) -> bool {
    c.is_ascii_alphanumeric() || "-._~:/?#[]@!$&'()*+,;=".contains(c)
}

pub fn operation_operation_id_valid_in_url(doc: &Document) -> Vec<Finding> {
    operation_objects(doc)
        .into_iter()
        .filter_map(|(base, op)| {
            let (path, value) = field_target(doc, &base, op, "operationId");
            let id = value.and_then(|v| doc.str_value(v))?;
            (!id.chars().all(is_url_safe))
                .then(|| finding(path, "operationId must not contain characters that are invalid when used in URL."))
        })
        .collect()
}

/// `oasOpParams` on `#OperationObject.parameters`: repeated `in`+`name`
/// pairs, `body` mixed with `formData`, and more than one `body`.
pub fn operation_parameters(doc: &Document) -> Vec<Finding> {
    operation_objects(doc)
        .into_iter()
        .filter(|(_, op)| doc.node(*op).kind == Kind::Object)
        .filter_map(|(base, op)| Some((base, doc.deref(doc.get(op, "parameters")?))))
        .filter(|(_, params)| doc.node(*params).kind == Kind::Array && doc.array_items(*params).len() >= 2)
        .flat_map(|(base, params)| {
            let path: Vec<String> = base.into_iter().chain(["parameters".to_string()]).collect();
            let mut fingerprints: Vec<String> = Vec::new();
            let mut duplicates: Vec<usize> = Vec::new();
            let mut body: Vec<usize> = Vec::new();
            let mut form_data: Vec<usize> = Vec::new();
            for (i, &param) in doc.array_items(params).iter().enumerate() {
                let param = doc.deref(param);
                let kind = doc.node(param).kind;
                if !matches!(kind, Kind::Object | Kind::Array) || doc.get(param, "$ref").is_some() {
                    continue;
                }
                let field = |key: &str| doc.get(param, key).map(|v| doc.deref(v));
                let as_string = |v: Option<u32>| v.map_or_else(|| "undefined".to_string(), |v| js_string(doc, v));
                let fingerprint = format!("{}-{}", as_string(field("in")), as_string(field("name")));
                match fingerprints.contains(&fingerprint) {
                    true => duplicates.push(i),
                    false => fingerprints.push(fingerprint),
                }
                match field("in").and_then(|v| doc.str_value(v)).as_deref() {
                    Some("body") => body.push(i),
                    Some("formData") => form_data.push(i),
                    _ => {}
                }
            }
            let at = |i: usize| path.iter().cloned().chain([i.to_string()]).collect::<Vec<_>>();
            let mut found: Vec<Finding> = duplicates
                .iter()
                .map(|&i| finding(at(i), r#"A parameter in this operation already exposes the same combination of "name" and "in" values."#))
                .collect();
            if !body.is_empty() && !form_data.is_empty() {
                found.push(finding(path.clone(), r#"Operation must not have both "in:body" and "in:formData" parameters."#));
            }
            found.extend(
                body.iter()
                    .skip(1)
                    .map(|&i| finding(at(i), r#"Operation must not have more than a single instance of the "in:body" parameter."#)),
            );
            found
        })
        .collect()
}

/// `oasOpFormDataConsumeCheck`: an operation with a `formData` parameter
/// must consume a form media type. Skipped unless the operation is an
/// object with `consumes` and `parameters` arrays.
pub fn oas2_operation_form_data_consume_check(doc: &Document) -> Vec<Finding> {
    operation_objects(doc)
        .into_iter()
        .filter(|(_, op)| doc.node(*op).kind == Kind::Object)
        .filter_map(|(path, op)| {
            let array = |key: &str| doc.get(op, key).map(|v| doc.deref(v)).filter(|&v| doc.node(v).kind == Kind::Array);
            let (params, consumes) = (array("parameters")?, array("consumes")?);
            let has_form_data = doc.array_items(params).iter().any(|&p| {
                let p = doc.deref(p);
                doc.get(p, "in").and_then(|v| doc.str_value(doc.deref(v))).is_some_and(|v| v == "formData")
            });
            let consumes_form = doc.array_items(consumes).iter().any(|&c| {
                doc.str_value(doc.deref(c)).is_some_and(|c| c.contains("application/x-www-form-urlencoded") || c.contains("multipart/form-data"))
            });
            (has_form_data && !consumes_form).then(|| {
                finding(path, r#"Operations with "in: formData" parameter must include "application/x-www-form-urlencoded" or "multipart/form-data" in their "consumes" property."#)
            })
        })
        .collect()
}

/// `pattern` on each key of `$.paths` (`field: '@key'`). A non-object
/// `paths` is checked as a value itself, as `getLintTargets` does.
fn path_keys(doc: &Document, is_bad: fn(&str) -> bool, message: &str) -> Vec<Finding> {
    let Some(paths) = doc.get(doc.root, "paths").map(|p| doc.deref(p)) else {
        return Vec::new();
    };
    let keys: Vec<(Vec<String>, String)> = match doc.node(paths).kind {
        Kind::Object | Kind::Array => {
            children(doc, paths).into_iter().map(|(key, _)| (vec!["paths".to_string(), key.clone()], key)).collect()
        }
        _ => doc.str_value(paths).map(|v| vec![(vec!["paths".to_string()], v.into_owned())]).unwrap_or_default(),
    };
    keys.into_iter().filter(|(_, key)| is_bad(key)).map(|(path, _)| finding(path, message)).collect()
}

pub fn path_declarations_must_exist(doc: &Document) -> Vec<Finding> {
    path_keys(doc, |k| k.contains("{}"), r#"Path parameter declarations must not be empty, ex."/given/{}" is invalid."#)
}

/// `.+\/$`: a slash at the end with some character before it.
pub fn path_keys_no_trailing_slash(doc: &Document) -> Vec<Finding> {
    path_keys(
        doc,
        |k| {
            let mut tail = k.chars().rev();
            tail.next() == Some('/') && tail.next().is_some_and(is_regex_dot)
        },
        "Path must not end with slash.",
    )
}

pub fn path_not_include_query(doc: &Document) -> Vec<Finding> {
    path_keys(doc, |k| k.contains('?'), "Path must not include query string.")
}
