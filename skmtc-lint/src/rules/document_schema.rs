//! `oas2-schema` and `oas3-schema`: the whole document against the OpenAPI
//! JSON Schema, as Spectral's `oasDocumentSchema` runs its precompiled
//! validators (Ajv2020, `allErrors`, `ajv-errors`, `inlineRefs: false`).
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::{Finding, Format, formats_of};
use crate::doc::{Document, Kind};
use crate::schema::js::{self, Cache};
use crate::schema::validate::{self, AjvError, Options};
use crate::schema::{Docs, Relax};

/// Which bundled OpenAPI schema validates the document, as
/// `oasDocumentSchema` picks it.
enum Which {
    Oas2_0,
    Oas3_0,
    Oas3_1,
    Oas3_2,
}

fn which(formats: &[Format]) -> Option<Which> {
    if formats.contains(&Format::Oas2) {
        return Some(Which::Oas2_0);
    }
    if formats.contains(&Format::Oas3_2) {
        return Some(Which::Oas3_2);
    }
    if formats.contains(&Format::Oas3_1) {
        return Some(Which::Oas3_1);
    }
    formats.contains(&Format::Oas3).then_some(Which::Oas3_0)
}

fn parse(source: &str) -> Document {
    Document::parse_json(source.to_string()).expect("bundled schema is valid JSON")
}

/// The OpenAPI 3.1 schema's documents, by `$id`: its Schema Objects go
/// through the OAS dialect to Stoplight's 2020-12 meta-schema and the
/// official vocabularies.
fn oas3_1_externals() -> Vec<(&'static str, Document)> {
    let mut documents = vec![
        ("https://spec.openapis.org/oas/3.1/dialect/base", parse(include_str!("../schema/oas-3.1/dialect.json"))),
        ("https://spec.openapis.org/oas/3.1/meta/base", parse(include_str!("../schema/oas-3.1/meta.json"))),
        ("https://stoplight.io/json-schema/draft/2020-12", parse(include_str!("../schema/oas-3.1/stoplight-2020-12.json"))),
        ("https://stoplight.io/json-schema/draft/2020-12/meta/validation", parse(include_str!("../schema/oas-3.1/stoplight-2020-12-validation.json"))),
    ];
    documents.extend(crate::schema::draft2020_metas());
    documents
}

/// The OpenAPI 3.2 schema's documents. Its dialect goes to the official
/// 2020-12 meta-schema.
fn oas3_2_externals() -> Vec<(&'static str, Document)> {
    let mut documents = vec![
        ("https://spec.openapis.org/oas/3.2/dialect/2025-09-17", parse(include_str!("../schema/oas-3.2/dialect.json"))),
        ("https://spec.openapis.org/oas/3.2/meta/2025-09-17", parse(include_str!("../schema/oas-3.2/meta.json"))),
    ];
    documents.extend(crate::schema::draft2020_metas());
    documents
}

/// A path segment as it appears in AJV's `instancePath`.
fn escape(segment: &str) -> String {
    segment.replace('~', "~0").replace('/', "~1")
}

/// `cleanAjvMessage(prop, message)`.
fn clean(property: Option<&str>, message: &str) -> String {
    let cleaned = message.replace(['\'', '"'], "\"").replace("NOT", "not");
    match property {
        Some(p) => format!(r#""{p}" property {cleaned}"#),
        None => cleaned,
    }
}

/// `resolveInlineRef(input, '#' + instancePath)`: walks the document,
/// following `$ref`s on the way.
fn value_following_refs(doc: &Document, path: &[String]) -> Option<u32> {
    let end = path.iter().try_fold(doc.deref(doc.root), |id, segment| doc.child(id, segment).map(|c| doc.deref(c)))?;
    Some(doc.deref(end))
}

/// The best "Did you mean" candidate, as `findBestMatch` picks it.
fn best_match(value: &str, allowed: &[validate::Allowed]) -> Option<String> {
    let mut candidates: Vec<(String, usize)> = allowed
        .iter()
        .filter_map(|v| v.string.clone())
        .map(|s| (s.clone(), js::leven(value, &s)))
        .collect();
    candidates.sort_by_key(|(_, weight)| *weight);
    let (best, weight) = candidates.into_iter().next()?;
    (allowed.len() == 1 || weight < best.encode_utf16().count()).then_some(best)
}

/// `processError`: Spectral's message and path for one AJV error.
fn process(doc: &Document, error: &AjvError) -> Option<Finding> {
    if error.keyword == "if" {
        return None;
    }
    let mut path = error.instance_path.clone();
    let property = path.last().map(|p| escape(p));
    let message = match error.keyword {
        "additionalProperties" => {
            let extra = error.params.additional_property.clone().unwrap_or_default();
            path.push(extra.clone());
            format!(r#"Property "{extra}" is not expected to be here"#)
        }
        "enum" => {
            let allowed: Vec<String> = error.params.allowed_values.iter().map(|v| v.json.clone()).collect();
            let suggestion = value_following_refs(doc, &error.instance_path)
                .and_then(|v| doc.str_value(v).map(|s| s.into_owned()))
                .and_then(|v| best_match(&v, &error.params.allowed_values))
                .map(|best| format!(r#". Did you mean "{best}"?"#))
                .unwrap_or_default();
            format!("{}: {}{suggestion}", clean(property.as_deref(), &error.message), allowed.join(", "))
        }
        // Spectral renders `{{property}}` in the message afterwards.
        "errorMessage" => error.message.replace("{{property}}", path.last().map_or("", String::as_str)),
        _ => clean(property.as_deref(), &error.message),
    };
    Some(Finding { path, message: format!("{message}.") })
}

fn document_schema(doc: &Document) -> Vec<Finding> {
    let Some(which) = which(&formats_of(doc)) else { return Vec::new() };
    let (schema_doc, owned) = match which {
        Which::Oas2_0 => (parse(include_str!("../schema/oas-2.0.json")), vec![("http://json-schema.org/draft-04/schema", crate::schema::draft4_meta())]),
        Which::Oas3_0 => (parse(include_str!("../schema/oas-3.0.json")), Vec::new()),
        Which::Oas3_1 => (parse(include_str!("../schema/oas-3.1/schema.json")), oas3_1_externals()),
        Which::Oas3_2 => (parse(include_str!("../schema/oas-3.2/schema.json")), oas3_2_externals()),
    };
    let externals: Vec<(&str, &Document)> = owned.iter().map(|(id, d)| (*id, d)).collect();
    let cache = Cache::default();
    let errors = validate::validate(Docs { schema: &schema_doc, externals: &externals, data: doc, hidden: None }, &cache, Relax::default(), Options::DOCUMENT, schema_doc.root, doc.root);
    errors.iter().filter_map(|e| process(doc, e)).collect()
}

pub fn oas2_schema(doc: &Document) -> Vec<Finding> {
    match doc.node(doc.root).kind {
        Kind::Object => document_schema(doc),
        _ => Vec::new(),
    }
}

pub fn oas3_schema(doc: &Document) -> Vec<Finding> {
    oas2_schema(doc)
}
