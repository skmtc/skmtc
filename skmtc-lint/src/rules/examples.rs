//! `oas3-valid-schema-example` and `oas3-valid-media-example`: examples and
//! defaults validated against their schemas, as Spectral's `oasExample`
//! does: draft-04 for OpenAPI 3.0, JSON Schema 2020-12 for 3.1 and 3.2.
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use std::borrow::Cow;
use std::collections::HashMap;

use super::oas::is_truthy;
use super::{Finding, Format, formats_of};
use crate::doc::{Document, Kind, Reach};
use crate::schema::{self, Compile, Compiled, Meta, Relax, js::Cache};
use crate::walk::{self, Walk};

/// A node the rule's `given` matched: its path (where the walk met it) and
/// the resolved value.
type Target = (Vec<String>, u32);

/// Every value below a member named `key` anywhere in the document, as
/// `$..<key>..[?(filter)]` finds them.
fn below_key(doc: &Document, key: &str, filter: &dyn Fn(&str, u32) -> bool) -> Vec<Target> {
    let mut starts = Vec::new();
    walk::everything(doc, true, &mut |path, k, value| {
        if k == key {
            starts.push((path.to_vec(), value, path.reach()));
        }
    });
    let mut found = Vec::new();
    let mut inner = Walk::new(doc, true);
    for (path, start, reach) in &starts {
        inner.descendants(*start, path, *reach, &mut |p, k, value| {
            if filter(k, value) {
                found.push((p.to_vec(), value));
            }
        });
    }
    found
}

fn has(doc: &Document, node: u32, key: &str) -> bool {
    doc.node(node).kind == Kind::Object && doc.get(node, key).is_some()
}

fn truthy(doc: &Document, node: u32, key: &str) -> bool {
    doc.node(node).kind == Kind::Object && is_truthy(doc, doc.get(node, key).map(|v| doc.deref(v)))
}

struct Checker<'a> {
    doc: &'a Document,
    meta: Meta,
    cache: Cache,
    compiled: HashMap<u32, Compile>,
    mode: schema::ExampleMode,
    /// OpenAPI 3.1/3.2: JSON Schema 2020-12 (Spectral's Ajv2020 instance).
    draft2020: bool,
    oas2: bool,
}

impl<'a> Checker<'a> {
    fn new(doc: &'a Document) -> Checker<'a> {
        let formats = formats_of(doc);
        let draft2020 = formats.iter().any(|f| matches!(f, Format::Oas3_1 | Format::Oas3_2));
        let oas2 = formats.contains(&Format::Oas2);
        let opts = match (oas2, draft2020) {
            (true, _) => schema::Options::EXAMPLES_OAS2,
            (false, true) => schema::Options::EXAMPLES_2020,
            (false, false) => schema::Options::EXAMPLES,
        };
        let mode = schema::ExampleMode { opts, rewrite_nullable: oas2 || formats.contains(&Format::Oas3_0) };
        Checker { doc, meta: Meta::new(draft2020), cache: Cache::default(), compiled: HashMap::new(), mode, draft2020, oas2 }
    }

    /// Spectral's results for validating `value` (at `path`) against `schema`.
    /// `first` is whether this is the first example of its node.
    fn check(&mut self, schema: u32, value: u32, path: Vec<String>, relax: Relax, first: bool) -> Vec<Finding> {
        let schema = self.doc.deref(schema);
        if !self.compiled.contains_key(&schema) {
            let compiled = schema::compile(self.doc, &self.meta, &self.cache, schema, self.draft2020, self.oas2);
            self.compiled.insert(schema, compiled);
        }
        match self.compiled[&schema].for_example(first) {
            Compiled::Skip => Vec::new(),
            Compiled::Error(message) => vec![Finding { path, message }],
            Compiled::Ok => {
                schema::check_value(self.doc, &self.cache, schema, value, &path, relax, self.mode)
                    .into_iter()
                    .map(|(message, path)| Finding { path, message })
                    .collect()
            }
        }
    }
}

fn with(path: &[String], extra: &[&str]) -> Vec<String> {
    path.iter().cloned().chain(extra.iter().map(|s| s.to_string())).collect()
}

/// The `given` filter shared by the schema-example targets.
fn is_schema_with_example(doc: &Document, key: &str, node: u32) -> bool {
    key != "properties"
        && doc.node(node).kind == Kind::Object
        && (has(doc, node, "example") || has(doc, node, "default"))
        && ["enum", "type", "format", "$ref", "properties", "items"].iter().any(|k| truthy(doc, node, k))
}

pub fn oas3_valid_schema_example(doc: &Document) -> Vec<Finding> {
    let mut checker = Checker::new(doc);
    let filter = |key: &str, node: u32| is_schema_with_example(doc, key, node);

    let mut targets: Vec<Target> = Vec::new();
    let schemas = doc.get(doc.root, "components").map(|c| doc.deref(c)).and_then(|c| doc.get(c, "schemas")).map(|s| doc.deref(s));
    if let Some(schemas) = schemas {
        Walk::new(doc, true).descendants(schemas, &["components".to_string(), "schemas".to_string()], Reach::Same, &mut |p, k, value| {
            if filter(k, value) {
                targets.push((p.to_vec(), value));
            }
        });
    }
    for key in ["content", "headers", "parameters"] {
        targets.extend(below_key(doc, key, &filter));
    }

    let mut found = Vec::new();
    for (path, node) in targets {
        let mut first = true;
        for field in ["example", "default"] {
            if let Some(value) = doc.get(node, field) {
                found.extend(checker.check(node, value, with(&path, &[field]), Relax::default(), first));
                first = false;
            }
        }
    }
    found
}

/// `isSubpath`: `prefix` matches the start of `path`, `*` matching anything.
fn starts_with(path: &[String], prefix: &[&str]) -> bool {
    path.len() >= prefix.len() && prefix.iter().zip(path).all(|(p, s)| *p == "*" || p == s)
}

/// Spectral's `printPath(path, PrintStyle.Dot)`.
fn print_dot_path(path: &[String]) -> String {
    path.iter()
        .enumerate()
        .map(|(i, segment)| {
            let numeric = super::oas::js_number_of_str(segment).is_some();
            match () {
                _ if segment.is_empty() => "['']".to_string(),
                _ if segment.chars().any(char::is_whitespace) => format!("['{segment}']"),
                _ if numeric => format!("[{segment}]"),
                _ if i == 0 => segment.clone(),
                _ => format!(".{segment}"),
            }
        })
        .collect::<String>()
        .replace("~1", "/")
        .replace("~0", "~")
}

/// The `schema` function's result for an example without `value`:
/// `#{{print("property")}}must exist`. The property is the missing part of
/// the path from the last segment that exists in the document as written.
/// When the example is reached through a `$ref`, the result lands on the
/// target and Spectral prints only the target's name.
fn must_exist_message(doc: &Document, item_path: &[String]) -> String {
    let mapped = doc.source_location(&item_path[..item_path.len() - 1]);
    let property = match mapped.file == 0 && item_path.starts_with(&mapped.path) {
        true => print_dot_path(&item_path[mapped.path.len().saturating_sub(1)..]),
        false => mapped.path.last().cloned().unwrap_or_default(),
    };
    format!(r#""{property}" property must exist"#)
}

/// The examples in an `examples` object or array, by name or index.
fn example_entries(doc: &Document, examples: u32) -> Option<Vec<(Cow<'_, str>, u32)>> {
    match doc.node(examples).kind {
        Kind::Object => Some(schema::js::object_members(doc, examples)),
        Kind::Array => Some(doc.array_items(examples).iter().enumerate().map(|(i, &v)| (Cow::Owned(i.to_string()), v)).collect()),
        _ => None,
    }
}

pub fn oas3_valid_media_example(doc: &Document) -> Vec<Finding> {
    let mut checker = Checker::new(doc);
    let filter = |_: &str, node: u32| {
        doc.node(node).kind == Kind::Object && truthy(doc, node, "schema") && (has(doc, node, "example") || truthy(doc, node, "examples"))
    };

    let mut targets: Vec<Target> = Vec::new();
    for key in ["content", "headers", "parameters"] {
        targets.extend(below_key(doc, key, &filter));
    }

    let mut found = Vec::new();
    for (path, node) in targets {
        let Some(schema) = doc.get(node, "schema").map(|s| doc.deref(s)).filter(|&s| doc.node(s).kind == Kind::Object) else { continue };
        let relax = Relax {
            read_only: starts_with(&path, &["components", "requestBodies"]) || starts_with(&path, &["paths", "*", "*", "requestBody"]),
            write_only: starts_with(&path, &["components", "responses"]) || starts_with(&path, &["paths", "*", "*", "responses"]),
        };
        // Only the first field present is used: `example` wins over `examples`.
        if let Some(value) = doc.get(node, "example") {
            found.extend(checker.check(schema, value, with(&path, &["example"]), relax, true));
            continue;
        }
        let Some(examples) = doc.get(node, "examples").map(|e| doc.deref(e)) else { continue };
        let Some(entries) = example_entries(doc, examples) else { continue };
        // A missing `value` returns before compiling, so it does not count.
        let mut first = true;
        for (key, example) in entries {
            let example = doc.deref(example);
            if !matches!(doc.node(example).kind, Kind::Object | Kind::Array) || has(doc, example, "externalValue") {
                continue;
            }
            let item_path = with(&path, &["examples", &key, "value"]);
            match doc.get(example, "value").filter(|_| doc.node(example).kind == Kind::Object) {
                Some(value) => {
                    found.extend(checker.check(schema, value, item_path, relax, first));
                    first = false;
                }
                None => found.push(Finding { message: must_exist_message(doc, &item_path), path: item_path }),
            }
        }
    }
    found
}

/// `oas2-valid-schema-example`: `example`, `x-example` and `default` of
/// schemas under `definitions`, `parameters` and `responses` anywhere.
pub fn oas2_valid_schema_example(doc: &Document) -> Vec<Finding> {
    let mut checker = Checker::new(doc);
    let filter = |key: &str, node: u32| {
        key != "properties"
            && doc.node(node).kind == Kind::Object
            && ["example", "x-example", "default"].iter().any(|k| has(doc, node, k))
            && ["enum", "type", "format", "$ref", "properties", "items"].iter().any(|k| truthy(doc, node, k))
    };
    let mut targets: Vec<Target> = Vec::new();
    for key in ["definitions", "parameters", "responses"] {
        targets.extend(below_key(doc, key, &filter));
    }
    let mut found = Vec::new();
    for (path, node) in targets {
        let mut first = true;
        for field in ["example", "x-example", "default"] {
            if let Some(value) = doc.get(node, field) {
                found.extend(checker.check(node, value, with(&path, &[field]), Relax::default(), first));
                first = false;
            }
        }
    }
    found
}

/// `oas2-valid-media-example`: each `examples` value (by MIME type) of a
/// response with a `schema`.
pub fn oas2_valid_media_example(doc: &Document) -> Vec<Finding> {
    let mut checker = Checker::new(doc);
    let filter = |_: &str, node: u32| doc.node(node).kind == Kind::Object && truthy(doc, node, "schema") && truthy(doc, node, "examples");
    let mut found = Vec::new();
    for (path, node) in below_key(doc, "responses", &filter) {
        let Some(schema) = doc.get(node, "schema").map(|s| doc.deref(s)).filter(|&s| doc.node(s).kind == Kind::Object) else { continue };
        let relax = Relax {
            read_only: false,
            write_only: starts_with(&path, &["responses"]) || starts_with(&path, &["paths", "*", "*", "responses"]),
        };
        let Some(examples) = doc.get(node, "examples").map(|e| doc.deref(e)) else { continue };
        let Some(entries) = example_entries(doc, examples) else { continue };
        let mut first = true;
        for (mime, value) in entries {
            found.extend(checker.check(schema, value, with(&path, &["examples", &mime]), relax, first));
            first = false;
        }
    }
    found
}
