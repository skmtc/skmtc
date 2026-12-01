//! Example validation as Spectral's `oasExample` and `schema` functions do
//! it with AJV: a schema is first checked the way `ajv.compile` checks it,
//! then each example is validated and its errors worded by
//! `better-ajv-errors`.
//!
//! Schemas are draft-04 for OpenAPI 2.0 and 3.0, 2020-12 for 3.1 and 3.2.
//!
//! In part translated from `@stoplight/spectral-rulesets`,
//! `@stoplight/spectral-functions`, `ajv` and `json-schema-traverse`, and changed.
//! See THIRD_PARTY_NOTICES.md.

mod compile;
pub mod formats;
pub mod js;
mod linear;
pub mod pretty;
pub mod validate;

use std::collections::HashSet;

use crate::doc::{Document, Kind};
use compile::Issue;
use js::Cache;
pub use validate::{Docs, Options, Relax};
use validate::AjvError;

fn bundled(source: &str) -> Document {
    Document::parse_json(source.to_string()).expect("bundled meta-schema is valid JSON")
}

/// The draft-04 meta-schema, as `ajv-draft-04` ships it.
pub fn draft4_meta() -> Document {
    bundled(include_str!("draft-04.json"))
}

/// The draft-04 meta-schema's URL.
const DRAFT_04: &str = "http://json-schema.org/draft-04/schema";

/// The 2020-12 meta-schema's URL.
pub const DRAFT_2020_12: &str = "https://json-schema.org/draft/2020-12/schema";

/// The 2020-12 meta-schema and its vocabularies, by `$id`.
pub fn draft2020_metas() -> Vec<(&'static str, Document)> {
    vec![
        (DRAFT_2020_12, bundled(include_str!("json-schema-2020-12/schema.json"))),
        ("https://json-schema.org/draft/2020-12/meta/core", bundled(include_str!("json-schema-2020-12/core.json"))),
        ("https://json-schema.org/draft/2020-12/meta/applicator", bundled(include_str!("json-schema-2020-12/applicator.json"))),
        ("https://json-schema.org/draft/2020-12/meta/unevaluated", bundled(include_str!("json-schema-2020-12/unevaluated.json"))),
        ("https://json-schema.org/draft/2020-12/meta/validation", bundled(include_str!("json-schema-2020-12/validation.json"))),
        ("https://json-schema.org/draft/2020-12/meta/meta-data", bundled(include_str!("json-schema-2020-12/meta-data.json"))),
        ("https://json-schema.org/draft/2020-12/meta/format-annotation", bundled(include_str!("json-schema-2020-12/format-annotation.json"))),
        ("https://json-schema.org/draft/2020-12/meta/content", bundled(include_str!("json-schema-2020-12/content.json"))),
    ]
}

/// What AJV checks schemas against: a meta-schema, first, and the documents
/// it refers to.
pub struct Meta {
    documents: Vec<(&'static str, Document)>,
    opts: Options,
}

impl Meta {
    pub fn new(draft2020: bool) -> Meta {
        match draft2020 {
            true => Meta { documents: draft2020_metas(), opts: Options::META_2020 },
            false => Meta { documents: vec![(DRAFT_04, draft4_meta())], opts: Options::META_04 },
        }
    }

    /// AJV's errors for `schema`.
    fn errors(&self, doc: &Document, cache: &Cache, schema: u32, hidden: Option<(u32, &str)>) -> Vec<AjvError> {
        let documents: Vec<(&str, &Document)> = self.documents.iter().map(|(id, d)| (*id, d)).collect();
        let Some((_, meta)) = documents.first().copied() else { return Vec::new() };
        validate::validate(Docs { schema: meta, externals: &documents, data: doc, hidden }, cache, Relax::default(), self.opts, meta.root, schema)
    }
}

/// What `ajv.compile` does with a schema, by stage.
///
/// AJV caches a schema object before checking it against the meta-schema,
/// and Spectral reuses one copy of the schema for all examples of a node.
/// So a meta-schema error is reported for the first example only; later
/// examples skip that check and go on to compile. Errors from the other
/// stages repeat for every example. For OpenAPI 2.0, Spectral copies the
/// schema for each example, so all of them get the first one's error.
pub struct Compile {
    /// `getSchemaRefs` failed (an `id` that is a duplicate or no string):
    /// reported for every example.
    pub id_error: Option<String>,
    /// The meta-schema check failed: reported for the first example.
    pub meta_error: Option<String>,
    /// That check runs for every example.
    pub meta_check_repeats: bool,
    /// What compiling the code then meets.
    pub compiled: Compiled,
}

impl Compile {
    /// The outcome for one example; `first` is whether it is the node's first.
    pub fn for_example(&self, first: bool) -> Compiled {
        if let Some(message) = &self.id_error {
            return Compiled::Error(message.clone());
        }
        match (&self.meta_error, first || self.meta_check_repeats) {
            (Some(message), true) => Compiled::Error(message.clone()),
            _ => self.compiled.clone(),
        }
    }
}

#[derive(Clone)]
pub enum Compiled {
    /// A `$ref` AJV cannot resolve (circular or missing): Spectral ignores
    /// `MissingRefError`, so the examples are not checked.
    Skip,
    /// Compiling throws; Spectral reports the message for every example.
    Error(String),
    Ok,
}

/// `json-schema-traverse` keyword tables (v1.0.0).
const TRAVERSE_KEYWORDS: [&str; 9] = ["additionalItems", "items", "contains", "additionalProperties", "propertyNames", "not", "if", "then", "else"];
const ARRAY_KEYWORDS: [&str; 4] = ["items", "allOf", "anyOf", "oneOf"];
const PROPS_KEYWORDS: [&str; 5] = ["$defs", "definitions", "properties", "patternProperties", "dependencies"];
const SKIP_KEYWORDS: [&str; 18] = [
    "default", "enum", "const", "required", "maximum", "minimum", "exclusiveMaximum", "exclusiveMinimum", "multipleOf", "maxLength",
    "minLength", "pattern", "format", "maxItems", "minItems", "uniqueItems", "maxProperties", "minProperties",
];

/// The first draft-04 `id` AJV meets twice while collecting schema ids
/// (`getSchemaRefs`), which throws "resolves to more than one schema".
///
/// Both Spectral's `cleanSchema` and AJV walk the schema with
/// `json-schema-traverse` in `allKeys` mode, which descends into unknown
/// keys too (`example` included) and treats `items`/`allOf`/`anyOf`/`oneOf`
/// arrays as schema lists wherever they appear. `cleanSchema` deletes `id`
/// only under unknown keys, so an `id` under one of those keyword names,
/// even inside example data, reaches AJV. Resolved `$ref`s count once per
/// use, as in the JSON copy Spectral compiles.
fn duplicate_schema_id(doc: &Document, schema: u32, id_key: &'static str) -> Option<String> {
    struct Scan<'a> {
        doc: &'a Document,
        id_key: &'static str,
        seen: HashSet<String>,
        stack: Vec<u32>,
        /// Subtrees already walked, by (node, own id counted): their first id.
        done: std::collections::HashMap<(u32, bool), Option<String>>,
    }
    impl Scan<'_> {
        fn resolve(&self, id: u32) -> u32 {
            match self.doc.ref_target(id) {
                Some((target, _)) if !self.stack.contains(&target) => target,
                _ => id,
            }
        }

        /// Walks one fragment; returns the duplicated id, if any. `first` is
        /// set to the first id this subtree contributed.
        fn visit(&mut self, id: u32, counts_own_id: bool, first: &mut Option<String>) -> Option<String> {
            let doc = self.doc;
            let node = self.resolve(id);
            if doc.node(node).kind != Kind::Object {
                return None;
            }
            if let Some(cached) = self.done.get(&(node, counts_own_id)).cloned() {
                if let Some(repeat) = cached {
                    return Some(repeat);
                }
                return None;
            }
            let mut subtree_first: Option<String> = None;
            if counts_own_id && let Some(own) = doc.get(node, self.id_key).and_then(|v| doc.str_value(v)) {
                let own = own.trim_end_matches('/').trim_end_matches('#').to_string();
                if !self.seen.insert(own.clone()) {
                    return Some(own);
                }
                subtree_first = Some(own);
            }
            self.stack.push(node);
            for (key, value) in js::object_members(doc, node) {
                let key = key.as_ref();
                let value = self.resolve(value);
                let found = match doc.node(value).kind {
                    Kind::Array if ARRAY_KEYWORDS.contains(&key) => {
                        doc.array_items(value).to_vec().into_iter().find_map(|item| self.visit(item, true, &mut subtree_first))
                    }
                    Kind::Array => None,
                    Kind::Object if PROPS_KEYWORDS.contains(&key) => {
                        js::object_members(doc, value).into_iter().find_map(|(_, child)| self.visit(child, true, &mut subtree_first))
                    }
                    _ if PROPS_KEYWORDS.contains(&key) => None,
                    _ if TRAVERSE_KEYWORDS.contains(&key) || !SKIP_KEYWORDS.contains(&key) => {
                        // `cleanSchema` keeps ids under any keyword json-schema-traverse knows.
                        let known = [&TRAVERSE_KEYWORDS[..], &ARRAY_KEYWORDS[..], &PROPS_KEYWORDS[..]].iter().any(|set| set.contains(&key));
                        self.visit(value, known, &mut subtree_first)
                    }
                    _ => None,
                };
                if found.is_some() {
                    self.stack.pop();
                    return found;
                }
            }
            self.stack.pop();
            if first.is_none() {
                first.clone_from(&subtree_first);
            }
            self.done.insert((node, counts_own_id), subtree_first);
            None
        }
    }
    let mut scan = Scan { doc, id_key, seen: HashSet::new(), stack: Vec::new(), done: std::collections::HashMap::new() };
    // The root's own `id` is its base id, not a ref (`parentJsonPtr` is
    // undefined for it).
    scan.visit(schema, false, &mut None)
}

/// Checks `schema` as `ajv.compile` would before any example runs.
/// AJV validates against the meta-schema first (circular `$ref`s are plain
/// objects to it), then compiles, meeting type errors and unresolvable refs
/// in schema order.
///
/// For 2020-12 (OpenAPI 3.1/3.2) the schema id keyword is `$id`.
/// For OpenAPI 2.0 (`oas2`), a boolean `required` on the schema itself is
/// deleted before the meta-schema check, as `oasExample` does.
pub fn compile(doc: &Document, meta: &Meta, cache: &Cache, schema: u32, draft2020: bool, oas2: bool) -> Compile {
    let duplicate_id = duplicate_schema_id(doc, schema, if draft2020 { "$id" } else { "id" }).map(|id| format!(r#"reference "{id}" resolves to more than one schema"#));
    let boolean_required = oas2 && doc.get(schema, "required").is_some_and(|r| doc.node(doc.deref(r)).kind == Kind::Bool);
    let hidden = boolean_required.then_some((schema, "required"));
    let meta_error = || {
        let errors = meta.errors(doc, cache, schema, hidden);
        let text: Vec<String> = errors.iter().map(|e| format!("data{} {}", pretty::instance_path_string(&e.instance_path), e.message)).collect();
        (!text.is_empty()).then(|| format!("schema is invalid: {}", text.join(", ")))
    };
    let compiled = match compile::first_issue(doc, schema, oas2, draft2020) {
        Some(Issue::MissingRef) => Compiled::Skip,
        Some(Issue::Invalid(message)) => Compiled::Error(message),
        None => Compiled::Ok,
    };
    Compile {
        id_error: compile::id_error(doc, schema, draft2020).or(duplicate_id),
        meta_error: compile::dialect_error(doc, schema, draft2020).or_else(meta_error),
        meta_check_repeats: oas2,
        compiled,
    }
}

/// `rewriteNullable` (OAS 3.0): a type error whose schema says
/// `nullable: true` gets `,null` appended. The schema is reached through
/// plain objects only, so errors under `oneOf`/`anyOf`/`allOf` lists keep
/// their message.
fn rewrite_nullable(doc: &Document, schema: u32, oas2: bool, errors: &mut [AjvError]) {
    for e in errors.iter_mut().filter(|e| e.keyword == "type") {
        let parent = e.schema_path[..e.schema_path.len().saturating_sub(1)].iter().try_fold(doc.deref(schema), |id, segment| {
            (doc.node(id).kind == Kind::Object).then(|| doc.get(id, segment).map(|v| doc.deref(v))).flatten()
        });
        let nullable = parent.filter(|&p| doc.node(p).kind == Kind::Object).is_some_and(|p| validate::is_nullable(doc, p, oas2));
        if nullable {
            e.message.push_str(",null");
        }
    }
}

/// Validates one example and returns Spectral's (message, path) pairs.
/// `path` is where the example sits in the document.
/// How a document's examples are validated.
#[derive(Clone, Copy)]
pub struct ExampleMode {
    pub opts: Options,
    /// `rewriteNullable`, which Spectral applies for OpenAPI 3.0 only.
    pub rewrite_nullable: bool,
}

pub fn check_value(doc: &Document, cache: &Cache, schema: u32, value: u32, path: &[String], relax: Relax, mode: ExampleMode) -> Vec<(String, Vec<String>)> {
    let mut errors = validate::validate(Docs { schema: doc, externals: &[], data: doc, hidden: None }, cache, relax, mode.opts, schema, value);
    if errors.is_empty() {
        return Vec::new();
    }
    if mode.rewrite_nullable {
        rewrite_nullable(doc, schema, mode.opts.oas2, &mut errors);
    }
    pretty::spectral_messages(cache, &errors, doc, value, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn schemas_are_checked_against_the_meta_schema_of_their_dialect() {
        let compiled = |schema: &str, draft2020: bool| {
            let doc = Document::parse(schema.to_string()).expect("a document");
            compile(&doc, &Meta::new(draft2020), &Cache::default(), doc.root, draft2020, false).meta_error
        };
        let boolean = r#"{"type":"number","minimum":1,"exclusiveMinimum":true}"#;
        assert_eq!(compiled(boolean, false), None);
        assert_eq!(compiled(boolean, true).as_deref(), Some("schema is invalid: data/exclusiveMinimum must be number"));
        assert_eq!(
            compiled(r#"{"properties":{"a":{"type":"any"}}}"#, true).as_deref(),
            Some("schema is invalid: data/properties/a/type must be equal to one of the allowed values, data/properties/a/type must be array, data/properties/a/type must match a schema in anyOf")
        );
        // The trap: the meta-schemas' formats are not checked.
        assert_eq!(compiled(r#"{"pattern":"("}"#, false), None);
    }

    /// `Ajv2020` with `allErrors`, as instance path and message.
    fn all_errors(schema: &str, data: &str) -> Vec<String> {
        let (schema, data) = (Document::parse_json(schema.to_string()).expect("a schema"), Document::parse_json(data.to_string()).expect("a value"));
        let docs = Docs { schema: &schema, externals: &[], data: &data, hidden: None };
        let errors = validate::validate(docs, &Cache::default(), Relax::default(), validate::Options::DOCUMENT, schema.root, data.root);
        errors.iter().map(|e| format!("{} {}", e.instance_path.join("/"), e.message)).collect()
    }

    #[test]
    fn the_document_check_compares_refs_as_written() {
        // The trap: both lead to equal values.
        let refs = |b: &str| format!(r##"{{"list":[{{"$ref":"#/a"}},{{"$ref":"#/{b}"}}],"a":{{"x":1}},"b":{{"x":1}}}}"##);
        let schema = r#"{"properties":{"list":{"uniqueItems":true}}}"#;
        assert_eq!(all_errors(schema, &refs("b")), Vec::<String>::new());
        assert_eq!(all_errors(schema, &refs("a")), ["list must NOT have duplicate items (items ## 0 and 1 are identical)"]);
    }

    #[test]
    fn contains_counts_between_its_limits() {
        // Errors from Ajv2020 8.
        let contains = |limits: &str, data: &str| all_errors(&format!(r#"{{"contains":{{"type":"number"}}{limits}}}"#), data);
        assert_eq!(contains("", r#"["a"]"#), ["0 must be number", " must contain at least 1 valid item(s)"]);
        assert_eq!(contains(r#","minContains":2"#, r#"["a",1]"#), ["0 must be number", " must contain at least 2 valid item(s)"]);
        assert_eq!(contains(r#","minContains":0"#, r#"["a"]"#), Vec::<String>::new());
        assert_eq!(contains(r#","minContains":0,"maxContains":1"#, r#"["a"]"#), Vec::<String>::new());
        assert_eq!(contains(r#","minContains":0,"maxContains":1"#, r#"[1,"a",2]"#), ["1 must be number", " must contain at least 0 and no more than 1 valid item(s)"]);
        // The trap: it stops at the first item too many, so the items after
        // that one add no errors.
        assert_eq!(contains(r#","maxContains":1"#, r#"[1,2,"a"]"#), [" must contain at least 1 and no more than 1 valid item(s)"]);
    }

    #[test]
    fn property_names_are_checked_by_the_whole_schema() {
        // Errors from Ajv2020 8.
        let invalid = " property name must be valid";
        let names = |schema: &str| all_errors(&format!(r##"{{"propertyNames":{schema},"$defs":{{"n":{{"maxLength":4}}}}}}"##), r#"{"COPY":1,"GET":1}"#);
        assert_eq!(names(r#"{"not":{"enum":["GET"]}}"#), [" must NOT be valid", invalid]);
        assert_eq!(names(r##"{"$ref":"#/$defs/n","pattern":"^G"}"##), [r#" must match pattern "^G""#, invalid]);
        assert_eq!(names(r#"{"anyOf":[{"const":"GET"},{"minLength":4}]}"#), Vec::<String>::new());
        assert_eq!(names("false"), [" boolean schema is false", invalid, " boolean schema is false", invalid]);
    }
}
