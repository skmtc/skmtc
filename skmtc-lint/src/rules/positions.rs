//! The rules of `skmtc:edge-cases` for a schema that says one thing in one
//! position and another thing in a second position: a string with
//! `format: binary` where the value is text, and a `readOnly` or `writeOnly`
//! property on the side that does not send it.
//!
//! A third kind of rule finds a component schema that is two objects, because
//! requests and responses use it and it has such properties.
//!
//! A rule here finds a form of the document and names its case. It reads the
//! positions of the document (the media types, the parameters, the requests
//! and the responses) and follows each `$ref` from a position to the schemas
//! that the position reaches. It does not calculate what the parser does
//! with one schema.

use std::collections::{HashMap, HashSet};

use super::{Finding, Format};
use crate::doc::{Document, Kind};

const METHODS: [&str; 9] = ["get", "put", "post", "delete", "options", "head", "patch", "trace", "query"];

/// Keywords whose value is one schema for a part of the value.
const PART_KEYS: [&str; 3] = ["items", "additionalProperties", "unevaluatedProperties"];
/// Keywords whose value is a list of schemas for the value.
const MEMBER_KEYS: [&str; 3] = ["allOf", "anyOf", "oneOf"];

/// The keys of a media type that hold a schema. `itemSchema` is of OpenAPI 3.2.
const MEDIA_TYPE_SCHEMAS: [&str; 2] = ["schema", "itemSchema"];

/// How many `$ref`s in a row the rules follow.
const MAX_REF_HOPS: usize = 16;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Side {
    Request,
    Response,
}

/// What a position is, for what its author can change.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Part {
    Body,
    Parameter,
    Header,
}

/// One position of a schema in an operation: the schema of a parameter, of a
/// media type of a request body or a response, or of a response header.
struct Position {
    side: Side,
    part: Part,
    /// The value in this position is text: a parameter, a header, or a body
    /// whose media type is text.
    is_text: bool,
    /// The position is in an operation of `webhooks`, where the API sends the request.
    in_webhook: bool,
    /// The position is in a callback of an operation. It has `in_webhook` too.
    in_callback: bool,
    schema: u32,
    path: Vec<String>,
    /// The position in words, for a message.
    name: String,
}

/// Whether a value of a media type is text: JSON, a URL-encoded form,
/// `text/*` or XML. A value of another type can be bytes, and so can a value
/// of `*/*`.
fn is_text_media_type(name: &str) -> bool {
    let essence = name.split(';').next().unwrap_or_default().trim().to_ascii_lowercase();
    let Some((kind, subtype)) = essence.split_once('/') else { return false };
    let subtype = subtype.strip_prefix("x-").unwrap_or(subtype);
    let is_json = subtype.starts_with("json") || subtype == "ndjson" || subtype.ends_with("+json");
    let is_xml = subtype == "xml" || subtype.ends_with("+xml");
    kind == "text" || is_json || is_xml || essence == "application/x-www-form-urlencoded"
}

struct Positions<'d> {
    doc: &'d Document,
    in_webhook: bool,
    in_callback: bool,
    /// Also the positions of the callbacks of each operation. A callback has
    /// no side, as a webhook has none: its position has `in_webhook`.
    with_callbacks: bool,
    found: Vec<Position>,
}

impl Positions<'_> {
    /// The object that a `$ref` of `id` leads to, and its path. `id` itself
    /// when it has no `$ref`.
    fn target(&self, id: u32, path: Vec<String>) -> (u32, Vec<String>) {
        let mut at = (id, path);
        for _ in 0..MAX_REF_HOPS {
            let Some((target, target_path)) = self.doc.ref_step(at.0) else { break };
            at = (target, target_path.to_vec());
        }
        at
    }

    fn text(&self, id: u32, key: &str) -> Option<String> {
        self.doc.get(id, key).and_then(|value| self.doc.str_value(value)).map(|value| value.into_owned())
    }

    /// The objects of the object or the array at `key`, each with its key
    /// and its path, and with its `$ref` followed.
    fn entries(&self, id: u32, path: &[String], key: &str) -> Vec<(String, u32, Vec<String>)> {
        let Some(values) = self.doc.get(id, key) else { return Vec::new() };
        let below = |name: &str| path.iter().cloned().chain([key.to_string(), name.to_string()]).collect::<Vec<_>>();
        let of_object = self.doc.object_entries(values).iter().map(|entry| (self.doc.key(entry).into_owned(), entry.value));
        let of_array = self.doc.array_items(values).iter().enumerate().map(|(index, &item)| (index.to_string(), item));
        of_object
            .chain(of_array)
            .map(|(name, value)| {
                let (value, value_path) = self.target(value, below(&name));
                (name, value, value_path)
            })
            .filter(|(_, value, _)| self.doc.node(*value).kind == Kind::Object)
            .collect()
    }

    /// The position of the schema at each key of `keys` that `owner` has:
    /// `schema`, and for a media type also the `itemSchema` of OpenAPI 3.2.
    fn add(&mut self, keys: &[&str], (side, part, is_text): (Side, Part, bool), owner: u32, path: &[String], name: &str) {
        for key in keys {
            if let Some(schema) = self.doc.get(owner, key) {
                let path = path.iter().cloned().chain([key.to_string()]).collect();
                self.found.push(Position { side, part, is_text, in_webhook: self.in_webhook, in_callback: self.in_callback, schema, path, name: name.to_string() });
            }
        }
    }

    fn parameters(&mut self, id: u32, path: &[String], of: &str) {
        for (_, parameter, path) in self.entries(id, path, "parameters") {
            let place = self.text(parameter, "in").unwrap_or_default();
            let name = format!("the {place} parameter \"{}\" of {of}", self.text(parameter, "name").unwrap_or_default());
            self.add(&["schema"], (Side::Request, Part::Parameter, true), parameter, &path, &name);
            // The value of a parameter is text, also with a `content`.
            for (_, media_type, path) in self.entries(parameter, &path, "content") {
                self.add(&MEDIA_TYPE_SCHEMAS, (Side::Request, Part::Parameter, true), media_type, &path, &name);
            }
        }
    }

    fn content(&mut self, side: Side, id: u32, path: &[String], of: &str) {
        for (media_type, value, path) in self.entries(id, path, "content") {
            let name = format!("{of} with the media type \"{media_type}\"");
            self.add(&MEDIA_TYPE_SCHEMAS, (side, Part::Body, is_text_media_type(&media_type)), value, &path, &name);
        }
    }

    fn operation(&mut self, id: u32, path: &[String], of: &str) {
        self.parameters(id, path, of);
        if let Some(body) = self.doc.get(id, "requestBody") {
            let (body, path) = self.target(body, path.iter().cloned().chain(["requestBody".to_string()]).collect());
            self.content(Side::Request, body, &path, &format!("the request body of {of}"));
        }
        for (code, response, path) in self.entries(id, path, "responses") {
            let response_of = format!("the response \"{code}\" of {of}");
            self.content(Side::Response, response, &path, &response_of);
            for (header, value, path) in self.entries(response, &path, "headers") {
                let name = format!("the header \"{header}\" of {response_of}");
                self.add(&["schema"], (Side::Response, Part::Header, true), value, &path, &name);
                for (_, media_type, path) in self.entries(value, &path, "content") {
                    self.add(&MEDIA_TYPE_SCHEMAS, (Side::Response, Part::Header, true), media_type, &path, &name);
                }
            }
        }
        if self.with_callbacks {
            self.callbacks(id, path);
        }
    }

    /// The positions of the operations in the callbacks of an operation.
    fn callbacks(&mut self, id: u32, path: &[String]) {
        let was = (self.in_webhook, self.with_callbacks);
        // A callback in a callback is not read.
        (self.in_webhook, self.in_callback, self.with_callbacks) = (true, true, false);
        for (name, callback, path) in self.entries(id, path, "callbacks") {
            let doc = self.doc;
            for entry in doc.object_entries(callback) {
                let expression = doc.key(entry).into_owned();
                let (item, path) = self.target(entry.value, path.iter().cloned().chain([expression]).collect());
                self.parameters(item, &path, &format!("the callback \"{name}\""));
                for method in METHODS {
                    let Some(operation) = doc.get(item, method).filter(|&operation| doc.node(operation).kind == Kind::Object) else { continue };
                    let path: Vec<String> = path.iter().cloned().chain([method.to_string()]).collect();
                    self.operation(operation, &path, &format!("the callback \"{name}\""));
                }
            }
        }
        (self.in_webhook, self.with_callbacks) = was;
        self.in_callback = false;
    }

    /// The positions of the operations of `paths` or of `webhooks`.
    fn path_items(&mut self, key: &str) {
        self.in_webhook = key == "webhooks";
        for (name, item, path) in self.entries(self.doc.root, &[], key) {
            let of_item = match key {
                "paths" => format!("the path \"{name}\""),
                _ => format!("the webhook \"{name}\""),
            };
            self.parameters(item, &path, &of_item);
            for method in METHODS {
                let Some(operation) = self.doc.get(item, method).filter(|&operation| self.doc.node(operation).kind == Kind::Object) else { continue };
                let of = match key {
                    "paths" => format!("the operation \"{method} {name}\""),
                    _ => format!("the operation \"{method}\" of the webhook \"{name}\""),
                };
                let path: Vec<String> = path.iter().cloned().chain([method.to_string()]).collect();
                self.operation(operation, &path, &of);
            }
        }
    }
}

/// The positions of the operations of a document, in the order of the
/// document. No position of a callback: Skmtc does not read callbacks.
fn positions(doc: &Document, with_webhooks: bool) -> Vec<Position> {
    let mut positions = Positions { doc, in_webhook: false, in_callback: false, with_callbacks: false, found: Vec::new() };
    if doc.node(doc.root).kind == Kind::Object {
        positions.path_items("paths");
        if with_webhooks {
            positions.path_items("webhooks");
        }
    }
    positions.found
}

/// The positions with no side: those of the operations of `webhooks`, and
/// of the callbacks of the operations of `paths`. There the API sends the
/// request.
fn positions_without_side(doc: &Document) -> Vec<Position> {
    let mut positions = Positions { doc, in_webhook: false, in_callback: false, with_callbacks: true, found: Vec::new() };
    if doc.node(doc.root).kind == Kind::Object {
        positions.path_items("paths");
        positions.path_items("webhooks");
    }
    positions.found.into_iter().filter(|position| position.in_webhook).collect()
}

fn is_3_0(doc: &Document) -> bool {
    super::formats_of(doc).contains(&Format::Oas3_0)
}

fn has_ref(doc: &Document, id: u32) -> bool {
    doc.get(id, "$ref").is_some_and(|value| doc.node(value).kind == Kind::String)
}

fn is_true(doc: &Document, id: u32, key: &str) -> bool {
    doc.get(id, key).is_some_and(|value| {
        let node = doc.node(value);
        node.kind == Kind::Bool && doc.source[node.start as usize..].starts_with("true")
    })
}

/// The schemas that positions reach. Each schema is read once, for the first
/// position that reaches it, so a schema that leads back to itself ends.
struct Reached<'d> {
    doc: &'d Document,
    is_3_0: bool,
    seen: HashSet<u32>,
    /// Each step from a schema to a schema that it reaches directly.
    steps: Vec<(u32, u32)>,
    /// The keyword of the properties that the walk does not go into:
    /// `readOnly` for a request, which does not have such a property, and
    /// `writeOnly` for a response.
    left_out: Option<&'static str>,
    /// Each schema of `seen`, in the order in which the walk reached it.
    visited: Vec<u32>,
    /// Each schema with a `$ref` that the walk read, with its path and the
    /// path of the target. `None`: the walk does not keep them.
    refs: Option<Vec<SchemaRef>>,
}

/// A schema with a `$ref`, and where the `$ref` points.
struct SchemaRef {
    id: u32,
    path: Vec<String>,
    start: u32,
    target_path: Vec<String>,
}

impl<'d> Reached<'d> {
    /// The walk into each property.
    fn of(doc: &'d Document) -> Reached<'d> {
        Reached { doc, is_3_0: is_3_0(doc), seen: HashSet::new(), steps: Vec::new(), left_out: None, visited: Vec::new(), refs: None }
    }

    /// The walk from the positions of a side. It does not go into a property
    /// that the side leaves out, so a schema that is only below such a
    /// property is not reached.
    fn by(doc: &'d Document, side: Side) -> Reached<'d> {
        Reached { left_out: Some(keyword_of(side)), ..Reached::of(doc) }
    }

    /// Calls `read` for each schema that the schema `id` reaches and that no
    /// call before reached: the schema itself, the target of its `$ref`, its
    /// properties, its items and the members of its `allOf`, `anyOf` and
    /// `oneOf`. In OpenAPI 3.0 a schema with a `$ref` is only its target. No
    /// property with the keyword of `left_out`.
    fn each(&mut self, id: u32, path: &[String], mut read: impl FnMut(u32, &[String])) {
        let doc = self.doc;
        let mut next: Vec<(u32, Vec<String>)> = vec![(id, path.to_vec())];
        while let Some((id, path)) = next.pop() {
            if doc.node(id).kind != Kind::Object || !self.seen.insert(id) {
                continue;
            }
            self.visited.push(id);
            if let Some((target, target_path)) = doc.ref_step(id) {
                self.steps.push((id, target));
                if let Some(refs) = &mut self.refs {
                    refs.push(SchemaRef { id, path: path.clone(), start: doc.node(id).start, target_path: target_path.to_vec() });
                }
                next.push((target, target_path.to_vec()));
            }
            if self.is_3_0 && has_ref(doc, id) {
                continue;
            }
            read(id, &path);
            let below = |keys: &[&str]| path.iter().cloned().chain(keys.iter().map(|key| key.to_string())).collect::<Vec<_>>();
            for key in PART_KEYS {
                if let Some(value) = doc.get(id, key) {
                    self.steps.push((id, value));
                    next.push((value, below(&[key])));
                }
            }
            for key in MEMBER_KEYS.into_iter().chain(["items"]) {
                let members = doc.get(id, key).map(|list| doc.array_items(list)).unwrap_or_default();
                for (index, &member) in members.iter().enumerate() {
                    self.steps.push((id, member));
                    next.push((member, below(&[key, &index.to_string()])));
                }
            }
            let properties = doc.get(id, "properties").map(|properties| doc.object_entries(properties)).unwrap_or_default();
            for entry in properties {
                if self.left_out.is_some_and(|keyword| has_flag(doc, self.is_3_0, entry.value, keyword)) {
                    continue;
                }
                self.steps.push((id, entry.value));
                next.push((entry.value, below(&["properties", &doc.key(entry)])));
            }
        }
    }
}

/// The keyword of the properties that a side leaves out.
fn keyword_of(side: Side) -> &'static str {
    match side {
        Side::Request => "readOnly",
        Side::Response => "writeOnly",
    }
}

/// The findings in the order of the document, each with where its schema starts.
fn in_document_order(mut found: Vec<(u32, Finding)>) -> Vec<Finding> {
    found.sort_by_key(|(start, _)| *start);
    found.into_iter().map(|(_, finding)| finding).collect()
}

// The text of each message is in this part of the file. A message says what
// the document has at the place, why that is a case, and what the author can
// change. It does not say what Skmtc does with the case: the edge case list
// and the docs page have the decision of each case.

/// The message of `skmtc-binary-in-text-position`. `also_bytes`: a position
/// that can carry bytes reaches the string too.
///
/// OpenAPI 3.0.3, Data Types: `binary` is "any sequence of octets", and
/// `byte` is "base64 encoded characters". OpenAPI 3.1.1 and 3.2.0, "Working
/// with Binary Data": "encoded binary is used where binary data is embedded
/// in a text-only format such as `application/json` or
/// `application/x-www-form-urlencoded`", with `contentEncoding`. There
/// `format: binary` is no format of the specification.
fn binary_message(position: &Position, also_bytes: bool, is_3_0: bool) -> String {
    let (is_file, encoded) = match is_3_0 {
        true => ("which is the content of a file", "For a file as text, write \"format: byte\"."),
        false => ("which is how OpenAPI 3.0 describes the content of a file", "For a file as text, write \"contentEncoding: base64\" in place of the \"format\"."),
    };
    let case = format!("This string has \"format: binary\", {is_file}, and {} reaches it. The value there is text, and text can carry a file only when the file is encoded.", position.name);
    if also_bytes {
        return format!("{case} A position that can carry bytes reaches the string too, so the one schema describes a file and a text value. Give the text position its own schema without \"format: binary\". {encoded}");
    }
    let as_bytes = "with a media type that can carry bytes, such as \"multipart/form-data\" or \"application/octet-stream\"";
    let change = match position.part {
        Part::Body => format!("{encoded} For a file as bytes, give the position a media type that can carry bytes, such as \"multipart/form-data\" or \"application/octet-stream\". For plain text, remove the \"format\"."),
        Part::Parameter => format!("{encoded} For a file as bytes, send it in the request body of a method that has one, such as \"post\" or \"put\", {as_bytes}. For plain text, remove the \"format\"."),
        Part::Header => format!("{encoded} For plain text, remove the \"format\"."),
    };
    format!("{case} No position that can carry bytes reaches the string. {change}")
}

/// What the specification of the version says about a property with the
/// keyword of a side, in the strength that the specification has. `name`:
/// the property, when it is in a `required` list.
///
/// OpenAPI 3.0.3, Schema Object: a `readOnly` property "SHOULD NOT be sent
/// as part of the request", and in `required` "the required will take
/// effect on the response only". `writeOnly` is the same for the other side.
///
/// OpenAPI 3.1 and 3.2: the keywords are annotations of JSON Schema
/// 2020-12 (9.4), so `required` applies to each value (6.5.3). A `readOnly`
/// value is managed by the owning authority. OpenAPI 3.1.1, "Validating
/// `readOnly` and `writeOnly`": the resource "MAY either ignore a `readOnly`
/// field or treat it as an error", and it is beneficial to ignore a required
/// `readOnly` property in a PUT. The specification does not say whether a
/// request should have the property. A `writeOnly` value is never present
/// when the instance is retrieved from the owning authority.
fn rules_for(side: Side, is_3_0: bool, required: Option<&str>) -> String {
    let (keyword, side_name) = side_words(side);
    let (sender, other_side) = match side {
        Side::Request => ("a client", "response"),
        Side::Response => ("a server", "request"),
    };
    match (is_3_0, side, required) {
        (true, _, Some(_)) => format!("In OpenAPI 3.0 {sender} should not send a \"{keyword}\" property in a {side_name}, and \"required\" applies to the {other_side} only. So the \"required\" list does not say the same thing for a request and for a response."),
        (true, _, None) => format!("In OpenAPI 3.0 {sender} should not send a \"{keyword}\" property in a {side_name}. So the schema has a property that the {side_name} should not have."),
        (false, Side::Request, Some(name)) => format!(
            "In OpenAPI 3.1 and later \"readOnly\" is an annotation, and \"required\" applies to each value. So a request must have \"{name}\". But the API manages the value, and can ignore it in a request or treat it as an error. So the document does not say what the API does with the \"{name}\" of a request."
        ),
        (false, Side::Request, None) => "In OpenAPI 3.1 and later \"readOnly\" is an annotation: the API manages the value, and can ignore the property in a request or treat it as an error. The specification does not say whether a request should have it. So the document does not say whether a request has it.".to_string(),
        (false, Side::Response, Some(_)) => "In OpenAPI 3.1 and later \"writeOnly\" is an annotation: the value is never present when a client retrieves the object from the API, and \"required\" applies to each value. So a response that retrieves the object cannot meet the \"required\" list and the keyword.".to_string(),
        (false, Side::Response, None) => "In OpenAPI 3.1 and later \"writeOnly\" is an annotation: the value is never present when a client retrieves the object from the API. So the schema has a property that such a response does not have.".to_string(),
    }
}

/// What the author can change for a property of one side that is in a
/// `required` list. `without`: what the separate schema does not have. In
/// OpenAPI 3.1 and later a client can send a `readOnly` value back with no
/// change, which is the example of the specification.
fn advice_for(side: Side, name: &str, without: &str, is_3_0: bool) -> String {
    match (side, is_3_0) {
        (Side::Request, true) => format!("If a client sets \"{name}\" in a request, remove \"readOnly\". If a request does not have \"{name}\", use a separate schema for the request, without {without}."),
        (Side::Request, false) => {
            format!("If a client sets \"{name}\" in a request, remove \"readOnly\". If a request does not have \"{name}\", use a separate schema for the request, without {without}. If a client only sends the value back, the schema can stay as it is.")
        }
        (Side::Response, _) => format!("If a response has \"{name}\", remove \"writeOnly\". If not, use a separate schema for the response, without {without}."),
    }
}

/// The message of the four rules for a property of one side. What the
/// specification says depends on the version of the document.
fn one_sided_message(case: &OneSided, name: &str, position: &Position, is_3_0: bool) -> String {
    let keyword = case.keyword;
    let (_, side) = side_words(case.side);
    match case.required {
        true => format!(
            "The property \"{name}\" is \"{keyword}\" and is in the \"required\" list of its object, and {} reaches the object. {} {}",
            position.name,
            rules_for(case.side, is_3_0, Some(name)),
            advice_for(case.side, name, "the property", is_3_0)
        ),
        false => format!(
            "The property \"{name}\" is \"{keyword}\", and {} reaches its object. {} The document is valid. To make the {side} plain, use a separate schema for it.",
            position.name,
            rules_for(case.side, is_3_0, None)
        ),
    }
}

/// The names in a message, each in quotation marks. No more than five.
fn quoted(names: &[String]) -> String {
    let shown: Vec<String> = names.iter().take(5).map(|name| format!("\"{name}\"")).collect();
    match names.len() > shown.len() {
        true => format!("{} and {} more", shown.join(", "), names.len() - shown.len()),
        false => shown.join(", "),
    }
}

/// The message of `skmtc-request-and-response-forms`, for the component
/// `name`. `read_only` and `write_only`: the names of the properties with
/// the keyword on the component, when it or a schema that it reaches has
/// such a property. No name: the properties are on a schema that it reaches.
fn forms_message(name: &str, read_only: Option<Vec<String>>, write_only: Option<Vec<String>>, is_3_0: bool) -> String {
    let words = |keyword: &str, names: &Option<Vec<String>>| {
        names.as_ref().map(|names| match names.is_empty() {
            true => format!("\"{keyword}\" properties on a schema that it refers to"),
            false => format!("the \"{keyword}\" {} {}", if names.len() == 1 { "property" } else { "properties" }, quoted(names)),
        })
    };
    let properties: Vec<String> = [words("readOnly", &read_only), words("writeOnly", &write_only)].into_iter().flatten().collect();
    let (has_read_only, has_write_only) = (read_only.is_some(), write_only.is_some());
    let rules = match is_3_0 {
        true => {
            let of_side = [has_read_only.then_some("a request should not send a \"readOnly\" property"), has_write_only.then_some("a response should not send a \"writeOnly\" property")];
            format!("In OpenAPI 3.0 {}. So the one schema describes two objects, which should not have the same properties.", of_side.into_iter().flatten().collect::<Vec<_>>().join(", and "))
        }
        false => {
            let of_read_only = if has_read_only { " The API manages a \"readOnly\" value, and can ignore it in a request or treat it as an error." } else { "" };
            let of_write_only = if has_write_only { " A \"writeOnly\" value is never present when a client retrieves the object from the API." } else { "" };
            let result = match has_read_only {
                true => "So the one schema can describe two objects, and the document does not say what the API does with a \"readOnly\" property of a request.",
                false => "So the one schema describes two objects, which do not have the same properties.",
            };
            format!("In OpenAPI 3.1 and later the keywords are annotations.{of_read_only}{of_write_only} {result}")
        }
    };
    let change = match (has_read_only, has_write_only) {
        (true, true) => "give the request its own schema without the \"readOnly\" properties, and the response its own schema without the \"writeOnly\" properties",
        (true, false) => "give the request its own schema without the \"readOnly\" properties",
        _ => "give the response its own schema without the \"writeOnly\" properties",
    };
    format!("Requests and responses use the schema \"{name}\", and it has {}. {rules} The document is valid. To have one object for each schema, {change}.", properties.join(" and "))
}

/// The words for a side in a message: its keyword and the side.
fn side_words(side: Side) -> (&'static str, &'static str) {
    (keyword_of(side), match side {
        Side::Request => "request",
        Side::Response => "response",
    })
}

/// What the place that a `$ref` points to has.
enum InPlace {
    /// A `readOnly` or a `writeOnly` property, on it or on a schema that it
    /// reaches: the keywords, in words.
    Properties(&'static str),
    /// The place is a property with the keyword itself.
    Keyword(&'static str),
    /// The place has no such property, and the schema that has the place
    /// has: the keywords, in words.
    Plain(&'static str),
}

/// The message of `skmtc-ref-into-schema-with-forms`. `place`: the place
/// that the `$ref` points to, in words.
fn ref_into_forms_message(place: &str, in_place: &InPlace) -> String {
    let by_name = "Make the place a schema of \"components.schemas\", and refer to it by its name.";
    match in_place {
        InPlace::Properties(keywords) => format!("This \"$ref\" points to {place}. The place has {keywords}, on it or on a schema that it refers to, so it can be another object for a request than for a response. The \"$ref\" does not say which of the two it is. {by_name}"),
        // A name for the place does not remove the keyword, so the advice is another one here.
        InPlace::Keyword(keyword) => format!(
            "This \"$ref\" points to {place}, and the place is a \"{keyword}\" property. So the schema with the \"$ref\" has the keyword too, and nothing at the \"$ref\" shows that. If this value is not \"{keyword}\", write its schema here, or refer to a schema of \"components.schemas\" without the keyword. If it is, make the place a schema of \"components.schemas\" with a name that shows it."
        ),
        InPlace::Plain(keywords) => format!(
            "This \"$ref\" points to {place}. The place is the same for a request and for a response, but the schema around it has {keywords}. So a tool that reads that schema one way for a request and another way for a response has the place two times, and the \"$ref\" names one place. {by_name}"
        ),
    }
}

/// Which sides of the operations of `paths` use a schema.
enum Users {
    One(Side),
    /// Requests and responses: the keywords of its properties, in words.
    Both(&'static str),
}

/// A place with no side that uses a schema.
enum NoSide {
    /// A position of a webhook, in words.
    Webhook(String),
    /// A position of a callback, in words.
    Callback(String),
    /// A schema of `components.schemas` that no operation uses.
    Component(String),
}

/// The message of `skmtc-one-sided-component-used-without-side`, for the
/// component `name` that only `side` uses, and the first place with no side
/// that uses it too.
///
/// OpenAPI 3.1, `webhooks`: the Path Item Object "describes a request that
/// may be initiated by the API provider and the expected responses". The
/// Callback Object of 3.0.3 has the same words.
fn used_without_side_message(name: &str, users: &Users, place: &NoSide) -> String {
    let (uses, keyword, separate) = match users {
        Users::One(side) => {
            let (keyword, side) = side_words(*side);
            (format!("only a {side} uses"), format!("\"{keyword}\" properties"), format!("use a separate schema for the {side}"))
        }
        Users::Both(keywords) => ("requests and responses use".to_string(), (*keywords).to_string(), "use a separate schema for that place".to_string()),
    };
    let capital = |words: &str| words.chars().take(1).flat_map(char::to_uppercase).chain(words.chars().skip(1)).collect::<String>();
    let sent_by_api = |kind: &str| format!("The API sends the request of a {kind}, and the client receives it. So \"request\" and \"response\" have the opposite direction there, and the specification does not say how \"readOnly\" and \"writeOnly\" apply.");
    let place = match place {
        NoSide::Webhook(position) => format!("{} uses \"{name}\" too. {}", capital(position), sent_by_api("webhook")),
        NoSide::Callback(position) => format!("{} uses \"{name}\" too. {}", capital(position), sent_by_api("callback")),
        NoSide::Component(holder) => format!("The schema \"{holder}\" refers to \"{name}\" too. No operation uses \"{holder}\", so nothing says whether it is for a request or for a response."),
    };
    format!(
        "In the operations of \"paths\" {uses} the schema \"{name}\", and it has {keyword}, on it or on a schema that it refers to. {place} The document does not say which properties the object has in that place. The document is valid. To make each object plain, {separate}."
    )
}

/// The message of `skmtc-required-of-one-sided-property-in-allof`.
fn required_elsewhere_message(name: &str, key: &str, side: Side, is_3_0: bool) -> String {
    let (keyword, _) = side_words(side);
    format!(
        "A \"required\" list beside this \"{key}\", or in a member of it, has \"{name}\", and another schema of the same object has \"{name}\" as a \"{keyword}\" property. {} {}",
        rules_for(side, is_3_0, Some(name)),
        advice_for(side, name, &format!("\"{name}\" in \"required\""), is_3_0)
    )
}

/// The message of `skmtc-one-sided-property-redeclared-in-allof`.
///
/// JSON Schema Validation 2020-12, 9.4: "When multiple occurrences of these
/// keywords are applicable to a single sub-instance, the resulting behavior
/// SHOULD be as for a true value if any occurrence specifies a true value".
/// OpenAPI 3.0 has no such sentence.
fn redeclared_message(name: &str, side: Side, is_3_0: bool) -> String {
    let (keyword, _) = side_words(side);
    let rules = match is_3_0 {
        true => "Each schema of an \"allOf\" applies to the same object, and OpenAPI 3.0 does not say what the property is when only one of them has the keyword.".to_string(),
        false => format!("By JSON Schema a tool should treat the property as \"{keyword}\" when one of the schemas says so. But the schema without the keyword does not show that, so a reader of that schema alone takes the property for one with no keyword."),
    };
    format!(
        "The schema beside this \"allOf\", or a member of it, has the property \"{name}\" as \"{keyword}\", and another schema of the same object has \"{name}\" again, without the keyword. {rules} Write the keyword in each schema that has the property, or in none."
    )
}

/// The message of `skmtc-one-sided-discriminator`. `has_default`: the
/// document is of OpenAPI 3.2 and the `discriminator` has a
/// `defaultMapping`.
///
/// OpenAPI 3.0 and 3.1, Composition and Inheritance: the discriminator
/// property "MUST be a required field". OpenAPI 3.2.0, Discriminator Object:
/// it "MAY be defined as required or optional, but when defined as optional
/// the Discriminator Object MUST include a `defaultMapping` field".
fn discriminator_message(name: &str, side: Side, is_3_0: bool, has_default: bool) -> String {
    let (keyword, side_name) = side_words(side);
    let case = format!("The \"discriminator\" of this union names the property \"{name}\", and a schema of the union has \"{name}\" as a \"{keyword}\" property.");
    let says_which = "the discriminator property is what says which member a value is";
    let of_keyword = match (is_3_0, side) {
        (true, Side::Request) => "In OpenAPI 3.0 a client should not send a \"readOnly\" property in a request.",
        (true, Side::Response) => "In OpenAPI 3.0 a server should not send a \"writeOnly\" property in a response.",
        (false, Side::Request) => "In OpenAPI 3.1 and later the API manages a \"readOnly\" value, and can ignore it in a request or treat it as an error.",
        (false, Side::Response) => "In OpenAPI 3.1 and later a \"writeOnly\" value is never present when a client retrieves the object from the API.",
    };
    if has_default {
        return format!("{case} {of_keyword} But {says_which}. Without it, a value is the member of \"defaultMapping\". So the document does not say whether a {side_name} can name another member. If it can, remove \"{keyword}\" from the property.");
    }
    format!("{case} {of_keyword} But {says_which}, so a {side_name} needs it. Remove \"{keyword}\" from the property.")
}

/// Whether a schema is a string with `format: binary`.
fn is_binary_string(doc: &Document, id: u32) -> bool {
    let is_binary = doc.get(id, "format").and_then(|format| doc.str_value(format)).is_some_and(|format| format == "binary");
    let is_string = doc.get(id, "type").is_some_and(|value| match doc.node(value).kind {
        Kind::Array => doc.array_items(value).iter().any(|&name| doc.str_value(name).is_some_and(|name| name == "string")),
        _ => doc.str_value(value).is_some_and(|name| name == "string"),
    });
    is_binary && is_string
}

/// The walks of the binary rule, one for each kind of position: a request
/// does not have a `readOnly` property, and a response does not have a
/// `writeOnly` property. In a webhook the API sends the request, so the walk
/// goes into each property there.
struct BySide<'d> {
    requests: Reached<'d>,
    responses: Reached<'d>,
    webhooks: Reached<'d>,
}

impl<'d> BySide<'d> {
    fn of(doc: &'d Document) -> BySide<'d> {
        BySide { requests: Reached::by(doc, Side::Request), responses: Reached::by(doc, Side::Response), webhooks: Reached::of(doc) }
    }

    fn walk(&mut self, position: &Position) -> &mut Reached<'d> {
        match (position.in_webhook, position.side) {
            (true, _) => &mut self.webhooks,
            (false, Side::Request) => &mut self.requests,
            (false, Side::Response) => &mut self.responses,
        }
    }
}

/// A string with `format: binary` that a text position reaches
/// (`skmtc-binary-in-text-position`): a parameter, a header, or a request
/// body or a response whose media type is text. One result for each string,
/// with the first such position of the document. The message is another one
/// for a string that a position for bytes reaches too.
pub fn binary_in_text_position(doc: &Document) -> Vec<Finding> {
    let positions = positions(doc, true);
    let mut for_bytes = BySide::of(doc);
    let mut strings_for_bytes = HashSet::new();
    for position in positions.iter().filter(|position| !position.is_text) {
        for_bytes.walk(position).each(position.schema, &position.path, |id, _| {
            if is_binary_string(doc, id) {
                strings_for_bytes.insert(id);
            }
        });
    }
    let is_3_0 = is_3_0(doc);
    let mut for_text = BySide::of(doc);
    let mut reported = HashSet::new();
    let mut found = Vec::new();
    for position in positions.iter().filter(|position| position.is_text) {
        for_text.walk(position).each(position.schema, &position.path, |id, path| {
            if is_binary_string(doc, id) && reported.insert(id) {
                let message = binary_message(position, strings_for_bytes.contains(&id), is_3_0);
                found.push((doc.node(id).start, Finding { path: path.to_vec(), message }));
            }
        });
    }
    in_document_order(found)
}

/// How many schemas `has_flag` reads for one property.
const MAX_FLAG_SCHEMAS: usize = 64;

/// Whether a property has the keyword with `true`: on its schema, on the
/// target of its `$ref`, or on a member of its `allOf`, which can be a
/// `$ref` or have an `allOf` too. Each member of an `allOf` is for the same
/// value. A member of an `anyOf` or a `oneOf` is one choice, and does not
/// count. In OpenAPI 3.0 a keyword beside a `$ref` has no effect, so only
/// the target counts there.
fn has_flag(doc: &Document, is_3_0: bool, property: u32, keyword: &str) -> bool {
    let mut seen: Vec<u32> = Vec::new();
    let mut next = vec![property];
    while let Some(id) = next.pop() {
        if doc.node(id).kind != Kind::Object || seen.contains(&id) || seen.len() >= MAX_FLAG_SCHEMAS {
            continue;
        }
        seen.push(id);
        if let Some((target, _)) = doc.ref_step(id) {
            next.push(target);
        }
        if is_3_0 && has_ref(doc, id) {
            continue;
        }
        if is_true(doc, id, keyword) {
            return true;
        }
        next.extend(doc.get(id, "allOf").map(|members| doc.array_items(members)).unwrap_or_default());
    }
    false
}

/// The names in the `required` list of an object.
fn required_names(doc: &Document, id: u32) -> Vec<String> {
    let list = doc.get(id, "required").map(|list| doc.array_items(list)).unwrap_or_default();
    list.iter().filter_map(|&name| doc.str_value(name)).map(|name| name.into_owned()).collect()
}

/// One of the four cases of a property that one side does not send.
struct OneSided {
    keyword: &'static str,
    /// The side that does not send the property.
    side: Side,
    /// The property is in the `required` list of its object.
    required: bool,
}

/// The name of the discriminator property of a schema that is a union: it
/// has a `discriminator` and an `anyOf` or a `oneOf` with a member. `None`
/// for a `discriminator` with no union (`skmtc-keyword-not-read`).
fn union_discriminator(doc: &Document, id: u32) -> Option<String> {
    let name = doc.get(id, "discriminator").and_then(|discriminator| doc.get(discriminator, "propertyName")).and_then(|name| doc.str_value(name))?;
    let has_member = ["anyOf", "oneOf"].into_iter().any(|key| !union_members(doc, id, key).is_empty());
    has_member.then(|| name.into_owned())
}

/// The schemas of a union for its discriminator property: the schemas that
/// are for the object of the union, and those of each member.
fn union_schemas(doc: &Document, id: u32) -> Vec<u32> {
    let members = ["anyOf", "oneOf"].into_iter().flat_map(|key| union_members(doc, id, key));
    std::iter::once(id).chain(members).flat_map(|schema| merged(doc, schema)).collect()
}

/// The names of the properties that a schema of the object of `id` has with
/// the keyword, and that another schema of the object has again without it.
fn redeclared_names(doc: &Document, is_3_0: bool, keyword: &str, id: u32) -> Vec<String> {
    let own = merged(doc, id);
    let mut found = Vec::new();
    for &schema in &own {
        let properties = doc.get(schema, "properties").map(|properties| doc.object_entries(properties)).unwrap_or_default();
        for entry in properties.iter().filter(|entry| has_flag(doc, is_3_0, entry.value, keyword)) {
            let name = doc.key(entry);
            let is_plain_elsewhere = own.iter().filter(|&&other| other != schema).filter_map(|&other| property(doc, other, &name)).any(|value| !has_flag(doc, is_3_0, value, keyword));
            if is_plain_elsewhere {
                found.push(name.into_owned());
            }
        }
    }
    found
}

/// The properties with the keyword of `case` in the schemas that a position
/// of its side reaches. One result for each property, with the first such
/// position of the document. No position of a webhook: there the API sends
/// the request. No property of a schema that is only below a property that
/// the side leaves out.
fn one_sided(doc: &Document, case: &OneSided) -> Vec<Finding> {
    let is_3_0 = is_3_0(doc);
    let positions = positions(doc, false);
    let mut reached = Reached::by(doc, case.side);
    let mut found = Vec::new();
    for position in positions.iter().filter(|position| position.side == case.side) {
        reached.each(position.schema, &position.path, |id, path| {
            let required = required_names(doc, id);
            let properties = doc.get(id, "properties").map(|properties| doc.object_entries(properties)).unwrap_or_default();
            for entry in properties {
                let name = doc.key(entry).into_owned();
                if required.contains(&name) != case.required || !has_flag(doc, is_3_0, entry.value, case.keyword) {
                    continue;
                }
                let message = one_sided_message(case, &name, position, is_3_0);
                let path = path.iter().cloned().chain(["properties".to_string(), name]).collect();
                found.push((doc.node(entry.value).start, Finding { path, message }));
            }
        });
    }
    in_document_order(found)
}

/// A `readOnly` property in the `required` list of its object, in a schema
/// that a request reaches (`skmtc-read-only-required-in-request`).
pub fn read_only_required_in_request(doc: &Document) -> Vec<Finding> {
    one_sided(doc, &OneSided { keyword: "readOnly", side: Side::Request, required: true })
}

/// A `readOnly` property that is not in `required`, in a schema that a
/// request reaches (`skmtc-read-only-in-request`).
pub fn read_only_in_request(doc: &Document) -> Vec<Finding> {
    one_sided(doc, &OneSided { keyword: "readOnly", side: Side::Request, required: false })
}

/// A `writeOnly` property in the `required` list of its object, in a schema
/// that a response reaches (`skmtc-write-only-required-in-response`).
pub fn write_only_required_in_response(doc: &Document) -> Vec<Finding> {
    one_sided(doc, &OneSided { keyword: "writeOnly", side: Side::Response, required: true })
}

/// A `writeOnly` property that is not in `required`, in a schema that a
/// response reaches (`skmtc-write-only-in-response`).
pub fn write_only_in_response(doc: &Document) -> Vec<Finding> {
    one_sided(doc, &OneSided { keyword: "writeOnly", side: Side::Response, required: false })
}

/// The names of the properties with the keyword on a schema: on it, or on
/// a schema of its `allOf`.
fn one_sided_names(doc: &Document, id: u32, keyword: &str) -> Vec<String> {
    let is_3_0 = is_3_0(doc);
    let mut names = Vec::new();
    for schema in merged(doc, id) {
        let properties = doc.get(schema, "properties").map(|properties| doc.object_entries(properties)).unwrap_or_default();
        for entry in properties.iter().filter(|entry| has_flag(doc, is_3_0, entry.value, keyword)) {
            let name = doc.key(entry).into_owned();
            if !names.contains(&name) {
                names.push(name);
            }
        }
    }
    names
}

/// Whether a schema has a property with the keyword.
fn has_flagged_property(doc: &Document, is_3_0: bool, id: u32, keyword: &str) -> bool {
    let properties = doc.get(id, "properties").map(|properties| doc.object_entries(properties)).unwrap_or_default();
    properties.iter().any(|entry| has_flag(doc, is_3_0, entry.value, keyword))
}

/// The schemas of `sources`, and each schema that leads to one of them
/// along the steps of `steps` (from, to).
fn leads_to(sources: HashSet<u32>, steps: &[(u32, u32)]) -> HashSet<u32> {
    let mut back: HashMap<u32, Vec<u32>> = HashMap::new();
    for &(from, to) in steps {
        back.entry(to).or_default().push(from);
    }
    let mut next: Vec<u32> = sources.iter().copied().collect();
    let mut found = sources;
    while let Some(id) = next.pop() {
        for &from in back.get(&id).map(Vec::as_slice).unwrap_or_default() {
            if found.insert(from) {
                next.push(from);
            }
        }
    }
    found
}

/// A component schema that a request and a response use, with a `readOnly`
/// or a `writeOnly` property on it or on a schema that it reaches
/// (`skmtc-request-and-response-forms`). Such a schema is two objects. One
/// result for each component. No result for a component that only one side
/// uses, or that has no such property. A request does not reach a schema
/// that is only below a `readOnly` property, and a response does not reach
/// one that is only below a `writeOnly` property. A `$ref` to a place in the
/// component is a use by the side that has the `$ref`.
pub fn request_and_response_forms(doc: &Document) -> Vec<Finding> {
    let uses = Uses::of(doc);
    let components = component_schemas(doc);
    let used_by_both: Vec<&(String, u32)> = components.iter().filter(|(_, id)| uses.sides(*id) == (true, true)).collect();
    let [with_read_only, with_write_only] = with_property_below(doc, used_by_both.iter().map(|(_, id)| *id));
    let mut found = Vec::new();
    for (name, id) in used_by_both {
        let (read_only, write_only) = (with_read_only.contains(id), with_write_only.contains(id));
        if read_only || write_only {
            let path = ["components", "schemas", name].map(str::to_string).to_vec();
            let names = |keyword: &str, has: bool| has.then(|| one_sided_names(doc, *id, keyword));
            found.push(Finding { path, message: forms_message(name, names("readOnly", read_only), names("writeOnly", write_only), is_3_0(doc)) });
        }
    }
    found
}

/// The schemas that a side of the operations of `paths` reaches.
fn reached_by(doc: &Document, positions: &[Position], side: Side) -> HashSet<u32> {
    let mut reached = Reached::by(doc, side);
    for position in positions.iter().filter(|position| position.side == side) {
        reached.each(position.schema, &position.path, |_, _| {});
    }
    reached.seen
}

/// The name and the schema of each component of `components.schemas`.
fn component_schemas(doc: &Document) -> Vec<(String, u32)> {
    let schemas = doc.get(doc.root, "components").and_then(|components| doc.get(components, "schemas"));
    schemas.map(|schemas| doc.object_entries(schemas)).unwrap_or_default().iter().map(|entry| (doc.key(entry).into_owned(), entry.value)).collect()
}

/// The schemas of `roots`, and the schemas below them, that have a
/// `readOnly` property and that have a `writeOnly` property, on them or on a
/// schema that they reach.
fn with_property_below(doc: &Document, roots: impl Iterator<Item = u32>) -> [HashSet<u32>; 2] {
    let is_3_0 = is_3_0(doc);
    let mut below = Reached::of(doc);
    let (mut with_read_only, mut with_write_only) = (HashSet::new(), HashSet::new());
    for root in roots {
        below.each(root, &[], |schema, _| {
            if has_flagged_property(doc, is_3_0, schema, "readOnly") {
                with_read_only.insert(schema);
            }
            if has_flagged_property(doc, is_3_0, schema, "writeOnly") {
                with_write_only.insert(schema);
            }
        });
    }
    [leads_to(with_read_only, &below.steps), leads_to(with_write_only, &below.steps)]
}

/// The keys of an object whose keys are names, so `schema` below one of
/// them is a name and no keyword.
const NAME_MAPS: [&str; 9] = ["parameters", "headers", "callbacks", "content", "responses", "requestBodies", "pathItems", "webhooks", "mediaTypes"];

/// The path of the schema that has the place at `path`, for a place that is
/// in a schema and is no component itself: the component for a place below a
/// schema of `components.schemas`, and for another place the schema of its
/// parameter, header or media type. `None` for a component, and for a place
/// in no schema.
fn holder_path(path: &[String]) -> Option<&[String]> {
    let at = |index: usize, name: &str| path.get(index).is_some_and(|segment| segment == name);
    if at(0, "components") && at(1, "schemas") {
        return (path.len() > 3).then(|| &path[..3]);
    }
    // The first two segments are no keys: they are the name of a path, or the kind of a component.
    let is_schema_key = |index: &usize| (path[*index] == "schema" || path[*index] == "itemSchema") && !NAME_MAPS.contains(&path[index - 1].as_str());
    let schema = (2..path.len()).find(is_schema_key)?;
    Some(&path[..=schema])
}

/// A JSON pointer for a path of the document.
fn pointer(path: &[String]) -> String {
    path.iter().map(|segment| format!("/{}", segment.replace('~', "~0").replace('/', "~1"))).collect::<String>()
}

/// A `$ref` to a place in a schema that is no component itself: below a
/// component, or in the schema of a position.
struct DeepRef {
    reference: SchemaRef,
    /// The place that the `$ref` points to.
    target: u32,
    /// The place has a `readOnly` property, and a `writeOnly` property, on
    /// it or on a schema that it reaches.
    has: (bool, bool),
    /// The schema that has the place.
    holder: u32,
    holder_path: Vec<String>,
}

/// Which places use each schema: the requests and the responses of the
/// operations of `paths`, and the places with no side (a webhook, a
/// callback, and a component that no operation uses). A `$ref` to a place in
/// a schema is a use of that schema by each place that reaches the `$ref`,
/// when the place has a `readOnly` or a `writeOnly` property on it or below
/// it.
struct Uses {
    by_requests: HashSet<u32>,
    by_responses: HashSet<u32>,
    /// Each schema that a place with no side uses, with the index of the
    /// first such place in `places`.
    without_side: HashMap<u32, usize>,
    places: Vec<NoSide>,
    deep_refs: Vec<DeepRef>,
}

impl Uses {
    fn of(doc: &Document) -> Uses {
        let positions = positions(doc, false);
        let (mut by_requests, mut by_responses) = (reached_by(doc, &positions, Side::Request), reached_by(doc, &positions, Side::Response));
        let components = component_schemas(doc);

        // Each schema of the document: those of each position, and the components.
        let mut all = Reached { refs: Some(Vec::new()), ..Reached::of(doc) };
        let no_side_positions = positions_without_side(doc);
        for position in positions.iter().chain(&no_side_positions) {
            all.each(position.schema, &position.path, |_, _| {});
        }
        for (name, id) in &components {
            all.each(*id, &["components".to_string(), "schemas".to_string(), name.clone()], |_, _| {});
        }
        let mut deep_refs: Vec<DeepRef> = all
            .refs
            .unwrap_or_default()
            .into_iter()
            .filter_map(|reference| {
                let holder_path = holder_path(&reference.target_path)?.to_vec();
                let holder = doc.node_at(&holder_path)?;
                let target = doc.node_at(&reference.target_path)?;
                Some(DeepRef { reference, target, has: (false, false), holder, holder_path })
            })
            .collect();
        let [with_read_only, with_write_only] = with_property_below(doc, deep_refs.iter().map(|deep| deep.target));
        for deep in &mut deep_refs {
            deep.has = (with_read_only.contains(&deep.target), with_write_only.contains(&deep.target));
        }
        // A `$ref` to a place with such a property is a use of the schema
        // that has the place, by the side that reaches the `$ref`. A `$ref`
        // to a place with no such property, such as a string, is none.
        let uses_holder = |deep: &&DeepRef| deep.has.0 || deep.has.1;
        for deep in deep_refs.iter().filter(uses_holder) {
            if by_requests.contains(&deep.reference.id) {
                by_requests.insert(deep.holder);
            }
            if by_responses.contains(&deep.reference.id) {
                by_responses.insert(deep.holder);
            }
        }

        // The places with no side, and what each one reaches first.
        let mut places = Vec::new();
        let mut without_side: HashMap<u32, usize> = HashMap::new();
        let mut walk = Reached::of(doc);
        let unused = components.iter().filter(|(_, id)| !by_requests.contains(id) && !by_responses.contains(id));
        let of_positions = no_side_positions.iter().map(|position| {
            let place = match position.in_callback {
                true => NoSide::Callback(position.name.clone()),
                false => NoSide::Webhook(position.name.clone()),
            };
            (place, position.schema, position.path.clone())
        });
        let of_components = unused.map(|(name, id)| (NoSide::Component(name.clone()), *id, Vec::new()));
        for (place, schema, path) in of_positions.chain(of_components) {
            let from = walk.visited.len();
            walk.each(schema, &path, |_, _| {});
            for &id in &walk.visited[from..] {
                without_side.entry(id).or_insert(places.len());
            }
            places.push(place);
        }
        for deep in deep_refs.iter().filter(uses_holder) {
            if let Some(&place) = without_side.get(&deep.reference.id) {
                without_side.entry(deep.holder).or_insert(place);
            }
        }
        Uses { by_requests, by_responses, without_side, places, deep_refs }
    }

    /// Whether a request uses the schema, and whether a response uses it.
    fn sides(&self, id: u32) -> (bool, bool) {
        (self.by_requests.contains(&id), self.by_responses.contains(&id))
    }

    /// The first place with no side that uses the schema.
    fn place_without_side(&self, id: u32) -> Option<&NoSide> {
        self.without_side.get(&id).map(|&index| &self.places[index])
    }
}

/// A `$ref` to a place in a schema that is no component itself: below a
/// component, or in the schema of a position. One result for each such
/// `$ref` whose place has a `readOnly` or a `writeOnly` property, on it or
/// on a schema that it reaches, or is such a property
/// (`skmtc-ref-into-schema-with-forms`). No result for a place that is the
/// same for each side, such as a string with no keyword.
pub fn ref_into_schema_with_forms(doc: &Document) -> Vec<Finding> {
    let uses = Uses::of(doc);
    let is_3_0 = is_3_0(doc);
    let [with_read_only, with_write_only] = with_property_below(doc, uses.deep_refs.iter().map(|deep| deep.holder));
    let mut found = Vec::new();
    for deep in &uses.deep_refs {
        let keyword = ["readOnly", "writeOnly"].into_iter().find(|keyword| has_flag(doc, is_3_0, deep.target, keyword));
        let of_holder = (with_read_only.contains(&deep.holder), with_write_only.contains(&deep.holder));
        let in_place = match (deep.has, keyword, of_holder) {
            ((true, true), _, _) => InPlace::Properties("\"readOnly\" and \"writeOnly\" properties"),
            ((true, false), _, _) => InPlace::Properties("\"readOnly\" properties"),
            ((false, true), _, _) => InPlace::Properties("\"writeOnly\" properties"),
            (_, Some(keyword), _) => InPlace::Keyword(keyword),
            (_, _, (true, true)) => InPlace::Plain("\"readOnly\" and \"writeOnly\" properties"),
            (_, _, (true, false)) => InPlace::Plain("\"readOnly\" properties"),
            (_, _, (false, true)) => InPlace::Plain("\"writeOnly\" properties"),
            _ => continue,
        };
        let holder = match deep.holder_path.as_slice() {
            [first, second, name] if first == "components" && second == "schemas" => format!("the schema \"{name}\""),
            path => format!("the schema at \"#{}\"", pointer(path)),
        };
        let place = match deep.target == deep.holder {
            true => holder,
            false => format!("a place in {holder}"),
        };
        found.push((deep.reference.start, Finding { path: deep.reference.path.clone(), message: ref_into_forms_message(&place, &in_place) }));
    }
    in_document_order(found)
}

/// A component schema that one side of the operations of `paths` uses, with
/// a property that the side leaves out, and that a place with no side uses
/// too: a webhook, a callback, or a component that no operation uses
/// (`skmtc-one-sided-component-used-without-side`). One result for each such
/// component, with the first such place of the document. A `$ref` to a
/// place in the component is a use by the place that has the `$ref`.
pub fn one_sided_component_used_without_side(doc: &Document) -> Vec<Finding> {
    let uses = Uses::of(doc);
    let components = component_schemas(doc);
    let used: Vec<(&String, u32, (bool, bool), &NoSide)> = components
        .iter()
        .filter_map(|(name, id)| {
            let place = uses.place_without_side(*id)?;
            let sides = uses.sides(*id);
            (sides.0 || sides.1).then_some((name, *id, sides, place))
        })
        .collect();
    let [with_read_only, with_write_only] = with_property_below(doc, used.iter().map(|(_, id, _, _)| *id));
    let mut found = Vec::new();
    for (name, id, sides, place) in used {
        // The properties that a side of the schema leaves out.
        let users = match (sides, with_read_only.contains(&id), with_write_only.contains(&id)) {
            ((true, false), true, _) => Users::One(Side::Request),
            ((false, true), _, true) => Users::One(Side::Response),
            ((true, true), true, true) => Users::Both("\"readOnly\" and \"writeOnly\" properties"),
            ((true, true), true, false) => Users::Both("\"readOnly\" properties"),
            ((true, true), false, true) => Users::Both("\"writeOnly\" properties"),
            _ => continue,
        };
        let path = ["components", "schemas", name].map(str::to_string).to_vec();
        found.push(Finding { path, message: used_without_side_message(name, &users, place) });
    }
    found
}

/// How many schemas one object of an `allOf` can have, for the rules here.
const MAX_MERGED_SCHEMAS: usize = 64;

/// The schemas that are for one object: a schema, each member of its
/// `allOf` with its `$ref` followed, and the members of the `allOf` of a
/// member. Each schema is there once, so a member that leads back ends.
fn merged(doc: &Document, id: u32) -> Vec<u32> {
    let mut found: Vec<u32> = Vec::new();
    let mut next = vec![id];
    while let Some(member) = next.pop() {
        let schema = doc.follow(member);
        if doc.node(schema).kind != Kind::Object || found.contains(&schema) || found.len() >= MAX_MERGED_SCHEMAS {
            continue;
        }
        found.push(schema);
        next.extend(doc.get(schema, "allOf").map(|members| doc.array_items(members)).unwrap_or_default().iter().rev());
    }
    found
}

/// The schema of the property `name` of a schema.
fn property(doc: &Document, id: u32, name: &str) -> Option<u32> {
    doc.get(id, "properties").and_then(|properties| doc.get(properties, name))
}

/// The members of the `anyOf` or the `oneOf` of a schema.
fn union_members(doc: &Document, id: u32, key: &str) -> Vec<u32> {
    doc.get(id, key).map(|members| doc.array_items(members)).unwrap_or_default().to_vec()
}

/// The names that a `required` list of `requiring` has, and that a schema of
/// `others` has as a property with the keyword. No pair of one schema with
/// itself: that is the case of `skmtc-read-only-required-in-request`.
fn required_elsewhere(doc: &Document, side: &OfSide, requiring: &[u32], others: &[u32]) -> Vec<String> {
    let has_keyword = |value: u32| has_flag(doc, side.is_3_0, value, side.keyword);
    let mut names = Vec::new();
    for &schema in requiring {
        for name in required_names(doc, schema) {
            let is_one_sided = others.iter().filter(|&&other| other != schema).filter_map(|&other| property(doc, other, &name)).any(has_keyword);
            if is_one_sided && !names.contains(&name) {
                names.push(name);
            }
        }
    }
    names
}

/// A side, for a rule that reads each schema that the side reaches.
struct OfSide {
    side: Side,
    keyword: &'static str,
    is_3_0: bool,
}

/// The findings of `check` for each schema that a side reaches, for each of
/// the two sides: `readOnly` for a request, and `writeOnly` for a response.
/// `check` gives the key below the schema and the message of each finding.
fn for_each_side(doc: &Document, check: impl Fn(u32, &OfSide) -> Vec<(&'static str, String)>) -> Vec<Finding> {
    let positions = positions(doc, false);
    let mut found = Vec::new();
    for side in [Side::Request, Side::Response] {
        let of_side = OfSide { side, keyword: keyword_of(side), is_3_0: is_3_0(doc) };
        let mut reached = Reached::by(doc, side);
        for position in positions.iter().filter(|position| position.side == side) {
            reached.each(position.schema, &position.path, |id, path| {
                // A schema with a `$ref` is read at its target.
                if has_ref(doc, id) {
                    return;
                }
                for (key, message) in check(id, &of_side) {
                    let path = path.iter().cloned().chain([key.to_string()]).collect();
                    found.push((doc.node(id).start, Finding { path, message }));
                }
            });
        }
    }
    in_document_order(found)
}

/// The members of the `allOf` of a schema with their `$ref` followed, for a
/// rule that gives a result at the place that has the whole case. No member
/// that leads back to the schema: the schema and such a member are the same
/// object.
fn separate_members(doc: &Document, id: u32) -> Vec<u32> {
    let members = doc.get(id, "allOf").map(|members| doc.array_items(members)).unwrap_or_default();
    members.iter().map(|&member| doc.follow(member)).filter(|&member| !merged(doc, member).contains(&id)).collect()
}

/// The names of the case of `skmtc-required-of-one-sided-property-in-allof`
/// in the object of `id`, each with the key of `id` that has the case:
/// - `allOf`: the list and the property are in two schemas of the object;
/// - `anyOf` or `oneOf`: one is in a member of the union of `id`, and the
///   other is in the object;
/// - `allOf` also for a union that a member of the `allOf` has.
fn required_elsewhere_of(doc: &Document, side: &OfSide, id: u32) -> Vec<(&'static str, String)> {
    let own = merged(doc, id);
    let mut found: Vec<(&'static str, String)> = Vec::new();
    let mut add = |key: &'static str, name: String| {
        if !found.iter().any(|(known_key, known)| *known_key == key && *known == name) {
            found.push((key, name));
        }
    };
    for name in required_elsewhere(doc, side, &own, &own) {
        add("allOf", name);
    }
    for &schema in &own {
        for key in ["anyOf", "oneOf"] {
            for member in union_members(doc, schema, key) {
                let of_member = merged(doc, member);
                let between = required_elsewhere(doc, side, &own, &of_member).into_iter().chain(required_elsewhere(doc, side, &of_member, &own));
                for name in between {
                    add(if schema == id { key } else { "allOf" }, name);
                }
            }
        }
    }
    found
}

/// A `required` list that names a property which another schema of the same
/// object has as `readOnly`, for a request, or as `writeOnly`, for a
/// response (`skmtc-required-of-one-sided-property-in-allof`). The two
/// schemas are members of one `allOf`, or one is a member of an `anyOf` or a
/// `oneOf` and the other is the schema with that keyword or a schema of its
/// `allOf`. One result for each name, at the schema that has the two
/// schemas: no result at a schema that only extends it.
pub fn required_of_one_sided_property_in_allof(doc: &Document) -> Vec<Finding> {
    for_each_side(doc, |id, side| {
        let in_one_member: Vec<String> = separate_members(doc, id).into_iter().flat_map(|member| required_elsewhere_of(doc, side, member)).map(|(_, name)| name).collect();
        let here = required_elsewhere_of(doc, side, id).into_iter().filter(|(_, name)| !in_one_member.contains(name));
        here.map(|(key, name)| (key, required_elsewhere_message(&name, key, side.side, side.is_3_0))).collect()
    })
}

/// A property that one schema of an `allOf` has as `readOnly`, for a
/// request, or as `writeOnly`, for a response, and that another schema of
/// the same object has again, without the keyword
/// (`skmtc-one-sided-property-redeclared-in-allof`). One result for each name, at the schema that has the two
/// schemas: no result at a schema that only extends it.
pub fn one_sided_property_redeclared_in_allof(doc: &Document) -> Vec<Finding> {
    for_each_side(doc, |id, side| {
        let names_of = |schema: u32| redeclared_names(doc, side.is_3_0, side.keyword, schema).into_iter();
        let in_one_member: Vec<String> = separate_members(doc, id).into_iter().flat_map(names_of).collect();
        let mut names: Vec<String> = Vec::new();
        for name in names_of(id).filter(|name| !in_one_member.contains(name)) {
            if !names.contains(&name) {
                names.push(name);
            }
        }
        names.iter().map(|name| ("allOf", redeclared_message(name, side.side, side.is_3_0))).collect()
    })
}

/// A union whose `discriminator` names a property that a schema of the
/// union has as `readOnly`, for a request, or as `writeOnly`, for a
/// response (`skmtc-one-sided-discriminator`). No result for a
/// `discriminator` in a schema with no `anyOf` and no `oneOf`: that is no
/// union (`skmtc-keyword-not-read`).
pub fn one_sided_discriminator(doc: &Document) -> Vec<Finding> {
    for_each_side(doc, |id, side| {
        let Some(name) = union_discriminator(doc, id) else { return Vec::new() };
        let is_one_sided = union_schemas(doc, id).into_iter().filter_map(|schema| property(doc, schema, &name)).any(|value| has_flag(doc, side.is_3_0, value, side.keyword));
        let has_default = super::formats_of(doc).contains(&Format::Oas3_2) && doc.get(id, "discriminator").is_some_and(|discriminator| doc.get(discriminator, "defaultMapping").is_some());
        match is_one_sided {
            true => vec![("discriminator", discriminator_message(&name, side.side, side.is_3_0, has_default))],
            false => Vec::new(),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::is_text_media_type;
    use crate::session::Session;

    fn fixture(name: &str) -> String {
        std::fs::read_to_string(format!("{}/fixtures/positions/{name}", env!("CARGO_MANIFEST_DIR"))).expect("a fixture")
    }

    /// The severity, the rule, the path and the message of each result for a document.
    fn lint(source: String) -> Vec<(u8, String, String, String)> {
        let mut session = Session::new("", source).expect("a document");
        session.set_ruleset("/ruleset.yaml", fixture("ruleset.yaml"));
        let ready = session.ready();
        assert!(ready.problems.is_empty(), "the ruleset is read");
        ready.lint().iter().map(|result| (result.severity, result.code.to_string(), result.path.join("/"), result.message.to_string())).collect()
    }

    /// The results for a fixture, one to a line: severity, rule and path.
    fn results(version: &str) -> String {
        lint(fixture(&format!("{version}.json"))).iter().map(|(severity, rule, path, _)| format!("{severity} {rule} {path}\n")).collect()
    }

    /// The message of the result at a path of the 3.1 fixture, without the address at its end.
    fn message(path: &str) -> String {
        message_of("3.1", path)
    }

    /// The message of the result at a path of the fixture of a version, without the address at its end.
    fn message_of(version: &str, path: &str) -> String {
        let found = lint(fixture(&format!("{version}.json")));
        let (_, rule, _, message) = found.iter().find(|(_, _, at, _)| at == path).expect("a result at the path");
        message.strip_suffix(&format!(" See https://docs.skmtc.dev/docs/openapi-edge-cases#{rule}")).expect("the address").to_string()
    }

    // Each fixture has the forms of each case, and the forms that are near
    // a case and are none: `MultipartOnly`, `ResponseOnly`, `RequestOnly`,
    // `NoOperation`, `InCallbackOnly`, and the media types of `/binary/bytes`.
    #[test]
    fn finds_each_case_of_3_0() {
        assert_eq!(results("3.0"), fixture("3.0.expected.txt"));
    }

    #[test]
    fn finds_each_case_of_3_1() {
        assert_eq!(results("3.1"), fixture("3.1.expected.txt"));
    }

    #[test]
    fn finds_each_case_of_3_2() {
        assert_eq!(results("3.2"), fixture("3.2.expected.txt"));
    }

    #[test]
    fn in_3_0_a_keyword_beside_a_ref_is_no_case() {
        let beside_ref = "skmtc-read-only-in-request components/schemas/Record/properties/besideRef\n";
        assert!(!results("3.0").contains(beside_ref));
        assert!(results("3.1").contains(beside_ref) && results("3.2").contains(beside_ref));
    }

    const BINARY: &str = "This string has \"format: binary\", which is how OpenAPI 3.0 describes the content of a file, and";
    const IS_TEXT: &str = "reaches it. The value there is text, and text can carry a file only when the file is encoded.";
    const ENCODED: &str = "For a file as text, write \"contentEncoding: base64\" in place of the \"format\".";

    #[test]
    fn the_message_for_a_string_that_a_position_for_bytes_reaches_too() {
        assert_eq!(
            message("components/schemas/Shared/properties/file"),
            format!("{BINARY} the request body of the operation \"post /binary/both\" with the media type \"application/json\" {IS_TEXT} A position that can carry bytes reaches the string too, so the one schema describes a file and a text value. Give the text position its own schema without \"format: binary\". {ENCODED}")
        );
    }

    #[test]
    fn the_message_for_a_string_that_only_text_positions_reach() {
        assert_eq!(
            message("components/schemas/JsonUpload/properties/file"),
            format!("{BINARY} the request body of the operation \"post /binary/json\" with the media type \"application/json\" {IS_TEXT} No position that can carry bytes reaches the string. {ENCODED} For a file as bytes, give the position a media type that can carry bytes, such as \"multipart/form-data\" or \"application/octet-stream\". For plain text, remove the \"format\".")
        );
        // OpenAPI 3.0 has `format: binary` and `format: byte`.
        let of_3_0 = message_of("3.0", "components/schemas/JsonUpload/properties/file");
        assert!(of_3_0.starts_with("This string has \"format: binary\", which is the content of a file, and") && of_3_0.contains("For a file as text, write \"format: byte\"."), "{of_3_0}");
    }

    #[test]
    fn the_message_for_a_parameter_and_for_a_header_says_what_to_change_there() {
        let of_parameter = message("paths//binary/form/post/parameters/0/schema");
        assert!(of_parameter.contains("and the query parameter \"file\" of the operation \"post /binary/form\" reaches it.") && of_parameter.ends_with(&format!("{ENCODED} For a file as bytes, send it in the request body of a method that has one, such as \"post\" or \"put\", with a media type that can carry bytes, such as \"multipart/form-data\" or \"application/octet-stream\". For plain text, remove the \"format\".")), "{of_parameter}");
        let of_path = message("paths//binary/form/parameters/0/schema");
        assert!(of_path.contains("and the header parameter \"trace\" of the path \"/binary/form\" reaches it."), "{of_path}");
        let of_header = message("paths//binary/json/post/responses/200/headers/X-File/schema");
        assert!(of_header.contains("and the header \"X-File\" of the response \"200\" of the operation \"post /binary/json\" reaches it.") && of_header.ends_with(&format!("No position that can carry bytes reaches the string. {ENCODED} For plain text, remove the \"format\".")), "{of_header}");
        let of_webhook = message("components/schemas/InWebhookOnly/properties/file");
        assert!(of_webhook.contains("and the request body of the operation \"post\" of the webhook \"recordMade\" with the media type \"application/json\" reaches it."), "{of_webhook}");
    }

    const REQUIRED_ID: &str = "The property \"id\" is \"readOnly\" and is in the \"required\" list of its object, and the request body of the operation \"post /records\" with the media type \"application/json\" reaches the object.";
    const CHANGE_ID: &str = "If a client sets \"id\" in a request, remove \"readOnly\". If a request does not have \"id\", use a separate schema for the request, without the property.";
    const SENDS_BACK: &str = "If a client only sends the value back, the schema can stay as it is.";
    const REQUIRED_3_1: &str = "In OpenAPI 3.1 and later \"readOnly\" is an annotation, and \"required\" applies to each value. So a request must have \"id\". But the API manages the value, and can ignore it in a request or treat it as an error. So the document does not say what the API does with the \"id\" of a request.";
    const REQUIRED_3_0: &str = "So the \"required\" list does not say the same thing for a request and for a response.";

    #[test]
    fn in_3_0_the_message_for_a_required_property_says_that_required_is_for_the_other_side() {
        assert_eq!(
            message_of("3.0", "components/schemas/Record/properties/id"),
            format!("{REQUIRED_ID} In OpenAPI 3.0 a client should not send a \"readOnly\" property in a request, and \"required\" applies to the response only. {REQUIRED_3_0} {CHANGE_ID}")
        );
        assert_eq!(
            message_of("3.0", "components/schemas/Record/properties/pin"),
            format!("The property \"pin\" is \"writeOnly\" and is in the \"required\" list of its object, and the response \"200\" of the operation \"post /records\" with the media type \"application/json\" reaches the object. In OpenAPI 3.0 a server should not send a \"writeOnly\" property in a response, and \"required\" applies to the request only. {REQUIRED_3_0} If a response has \"pin\", remove \"writeOnly\". If not, use a separate schema for the response, without the property.")
        );
    }

    // OpenAPI 3.1 and 3.2 do not say that a client should not send a
    // `readOnly` property, and do not say that `required` is for one side.
    #[test]
    fn in_3_1_and_3_2_the_message_says_what_the_specification_leaves_open() {
        for version in ["3.1", "3.2"] {
            assert_eq!(
                message_of(version, "components/schemas/Record/properties/id"),
                format!("{REQUIRED_ID} {REQUIRED_3_1} {CHANGE_ID} {SENDS_BACK}")
            );
            let of_write_only = message_of(version, "components/schemas/Record/properties/pin");
            assert!(of_write_only.contains("reaches the object. In OpenAPI 3.1 and later \"writeOnly\" is an annotation: the value is never present when a client retrieves the object from the API, and \"required\" applies to each value. So a response that retrieves the object cannot meet the \"required\" list and the keyword. If a response has \"pin\", remove"), "{of_write_only}");
            for (_, rule, path, message) in lint(fixture(&format!("{version}.json"))) {
                assert!(!message.contains("should not send") && !message.contains("applies to the"), "{rule} {path}: {message}");
            }
        }
    }

    #[test]
    fn the_message_for_a_property_of_one_side_that_is_not_required() {
        assert_eq!(
            message_of("3.0", "components/schemas/Record/properties/createdAt"),
            "The property \"createdAt\" is \"readOnly\", and the request body of the operation \"post /records\" with the media type \"application/json\" reaches its object. In OpenAPI 3.0 a client should not send a \"readOnly\" property in a request. So the schema has a property that the request should not have. The document is valid. To make the request plain, use a separate schema for it."
        );
        assert_eq!(
            message("components/schemas/Record/properties/createdAt"),
            "The property \"createdAt\" is \"readOnly\", and the request body of the operation \"post /records\" with the media type \"application/json\" reaches its object. In OpenAPI 3.1 and later \"readOnly\" is an annotation: the API manages the value, and can ignore the property in a request or treat it as an error. The specification does not say whether a request should have it. So the document does not say whether a request has it. The document is valid. To make the request plain, use a separate schema for it."
        );
        assert_eq!(
            message("components/schemas/Record/properties/secret"),
            "The property \"secret\" is \"writeOnly\", and the response \"200\" of the operation \"post /records\" with the media type \"application/json\" reaches its object. In OpenAPI 3.1 and later \"writeOnly\" is an annotation: the value is never present when a client retrieves the object from the API. So the schema has a property that such a response does not have. The document is valid. To make the response plain, use a separate schema for it."
        );
    }

    // A message describes its case. It does not say what Skmtc does with it.
    #[test]
    fn no_message_says_what_skmtc_does() {
        for version in ["3.0", "3.1", "3.2"] {
            for (_, rule, path, message) in lint(fixture(&format!("{version}.json"))) {
                let text = message.split(" See https://").next().unwrap_or_default();
                assert!(!text.contains("Skmtc") && !text.contains("model") && !text.contains("No change is necessary"), "{rule} {path}: {text}");
            }
        }
    }

    /// The paths of the results of a rule for the fixture of a version, below `components/schemas/`.
    fn in_schemas(version: &str, rule: &str) -> Vec<String> {
        lint(fixture(&format!("{version}.json"))).into_iter().filter(|(_, code, _, _)| code == rule).filter_map(|(_, _, path, _)| path.strip_prefix("components/schemas/").map(str::to_string)).collect()
    }

    // `Basket.buyer` is `readOnly` and refers to `Buyer`, and `Basket.vault`
    // is `writeOnly` and refers to `Vault`. No request has a `Buyer`, and no
    // response has a `Vault`.
    #[test]
    fn a_schema_that_is_only_below_a_property_that_a_side_leaves_out_is_not_reached_by_that_side() {
        for version in ["3.0", "3.1", "3.2"] {
            let read_only: Vec<String> = ["skmtc-read-only-required-in-request", "skmtc-read-only-in-request"].iter().flat_map(|rule| in_schemas(version, rule)).collect();
            assert!(read_only.contains(&"Basket/properties/buyer".to_string()) && read_only.contains(&"Basket/properties/photo".to_string()), "{read_only:?}");
            assert!(!read_only.iter().any(|path| path.starts_with("Buyer/")), "{read_only:?}");
            let write_only: Vec<String> = ["skmtc-write-only-required-in-response", "skmtc-write-only-in-response"].iter().flat_map(|rule| in_schemas(version, rule)).collect();
            assert!(write_only.contains(&"Basket/properties/vault".to_string()) && !write_only.iter().any(|path| path.starts_with("Vault/")), "{write_only:?}");
            let forms = in_schemas(version, "skmtc-request-and-response-forms");
            assert!(forms.contains(&"Basket".to_string()) && !forms.contains(&"Buyer".to_string()) && !forms.contains(&"Vault".to_string()), "{forms:?}");
        }
        // The request does not have `photo`, so the text position of the string is the response.
        let of_photo = message("components/schemas/Basket/properties/photo");
        assert!(of_photo.starts_with(&format!("{BINARY} the response \"200\" of the operation \"post /baskets\" with the media type \"application/json\" {IS_TEXT}")), "{of_photo}");
    }

    // `Ticket.owner` has an `allOf` of one `$ref` to a `readOnly` component,
    // `id` has the keyword in a second member, and `via` has it in an `allOf`
    // of a member. `choice` has it in a `oneOf`, which is one choice only.
    // The `allOf` of `loop` leads back to itself.
    #[test]
    fn a_property_is_of_one_side_when_a_member_of_its_all_of_has_the_keyword() {
        for version in ["3.0", "3.1", "3.2"] {
            let required: Vec<String> = in_schemas(version, "skmtc-read-only-required-in-request").into_iter().filter(|path| path.starts_with("Ticket/")).collect();
            assert_eq!(required, ["Ticket/properties/owner", "Ticket/properties/id", "Ticket/properties/via"], "{version}");
            let not_required: Vec<String> = in_schemas(version, "skmtc-read-only-in-request").into_iter().filter(|path| path.starts_with("Ticket/")).collect();
            assert_eq!(not_required, ["Ticket/properties/note"], "{version}");
            assert!(in_schemas(version, "skmtc-write-only-in-response").contains(&"Ticket/properties/key".to_string()), "{version}");
        }
    }

    #[test]
    fn in_3_2_the_item_schema_of_a_media_type_is_a_position() {
        let found = results("3.2");
        for result in [
            "1 skmtc-binary-in-text-position paths//stream/post/responses/200/content/application/x-ndjson/itemSchema/properties/f\n",
            "1 skmtc-write-only-required-in-response paths//stream/post/responses/200/content/application/x-ndjson/itemSchema/properties/pw\n",
            "2 skmtc-read-only-in-request components/schemas/Event/properties/id\n",
            "2 skmtc-request-and-response-forms components/schemas/Event\n",
        ] {
            assert!(found.contains(result), "{result}");
        }
    }

    #[test]
    fn the_message_for_a_schema_of_requests_and_responses_names_the_properties() {
        const ONE_EACH: &str = "The document is valid. To have one object for each schema,";
        const FOR_REQUEST: &str = "give the request its own schema without the \"readOnly\" properties";
        const FOR_RESPONSE: &str = "the response its own schema without the \"writeOnly\" properties.";
        const READ_ONLY: &str = "In OpenAPI 3.1 and later the keywords are annotations. The API manages a \"readOnly\" value, and can ignore it in a request or treat it as an error.";
        const OPEN: &str = "So the one schema can describe two objects, and the document does not say what the API does with a \"readOnly\" property of a request.";
        const TWO: &str = "So the one schema describes two objects, which do not have the same properties.";
        assert_eq!(message("components/schemas/Order"), format!("Requests and responses use the schema \"Order\", and it has \"readOnly\" properties on a schema that it refers to. {READ_ONLY} {OPEN} {ONE_EACH} {FOR_REQUEST}."));
        // A schema with the two keywords has the two changes.
        assert_eq!(
            message("components/schemas/Record"),
            format!("Requests and responses use the schema \"Record\", and it has the \"readOnly\" properties \"id\", \"createdAt\", \"stamp\", \"owner\", \"besideRef\" and 1 more and the \"writeOnly\" properties \"secret\", \"pin\". {READ_ONLY} A \"writeOnly\" value is never present when a client retrieves the object from the API. {OPEN} {ONE_EACH} {FOR_REQUEST}, and {FOR_RESPONSE}")
        );
        assert_eq!(
            message("components/schemas/Login"),
            format!("Requests and responses use the schema \"Login\", and it has the \"writeOnly\" property \"password\". In OpenAPI 3.1 and later the keywords are annotations. A \"writeOnly\" value is never present when a client retrieves the object from the API. {TWO} {ONE_EACH} give {FOR_RESPONSE}")
        );
        assert_eq!(
            message_of("3.0", "components/schemas/Login"),
            format!("Requests and responses use the schema \"Login\", and it has the \"writeOnly\" property \"password\". In OpenAPI 3.0 a response should not send a \"writeOnly\" property. So the one schema describes two objects, which should not have the same properties. {ONE_EACH} give {FOR_RESPONSE}")
        );
        let of_both = message_of("3.0", "components/schemas/Record");
        assert!(of_both.contains("In OpenAPI 3.0 a request should not send a \"readOnly\" property, and a response should not send a \"writeOnly\" property. So the one schema describes two objects"), "{of_both}");
    }

    // `Order` has no such property of its own, and `Folder` and `FolderLink`
    // lead to each other. `Line` and `Person` have no such property. Each
    // side reaches `Buyer` and `Vault` through one property only, and one
    // side leaves that property out.
    // `ResponseOnly`, `RequestOnly` and `Node` are on one side, and
    // `NoOperation` is on none.
    #[test]
    fn a_schema_has_two_forms_when_each_side_reaches_it_and_it_has_a_property_of_one_side() {
        let found = results("3.1");
        let with_forms: Vec<&str> = found.lines().filter_map(|line| line.strip_prefix("2 skmtc-request-and-response-forms components/schemas/")).collect();
        assert_eq!(with_forms, ["Record", "Order", "Customer", "Folder", "FolderLink", "Login", "Basket", "Ticket", "RefHolder", "BothParked", "UsedByDeepObject"]);
    }

    // `below` points at a `readOnly` property of the component `RefHolder`,
    // and `inPosition` at the schema of a parameter. `belowObject` points at
    // an object in `UsedByDeepObject` that has a `readOnly` property. The
    // last one points at the schema of a parameter component whose name is
    // `schema`. `belowDeep` points at a string with no keyword in
    // `UsedByDeepRef`, which has a `readOnly` property beside it.
    // `belowPlain` points at a string in a schema with no such property,
    // and `whole` at a component.
    #[test]
    fn a_ref_into_a_schema_with_a_property_of_one_side_has_a_result() {
        let found = lint(fixture("3.1.json"));
        let refs: Vec<&str> = found.iter().filter(|(_, rule, _, _)| rule == "skmtc-ref-into-schema-with-forms").map(|(_, _, path, _)| path.rsplit('/').next().unwrap_or_default()).collect();
        assert_eq!(refs, ["below", "inPosition", "belowDeep", "belowObject", "schema"]);
        const BY_NAME: &str = "Make the place a schema of \"components.schemas\", and refer to it by its name.";
        const TWO_OBJECTS: &str = "on it or on a schema that it refers to, so it can be another object for a request than for a response. The \"$ref\" does not say which of the two it is.";
        const RESPONSE: &str = "paths//refs/post/responses/200/content/application/json/schema/properties";
        assert_eq!(message(&format!("{RESPONSE}/below")), "This \"$ref\" points to a place in the schema \"RefHolder\", and the place is a \"readOnly\" property. So the schema with the \"$ref\" has the keyword too, and nothing at the \"$ref\" shows that. If this value is not \"readOnly\", write its schema here, or refer to a schema of \"components.schemas\" without the keyword. If it is, make the place a schema of \"components.schemas\" with a name that shows it.");
        assert_eq!(message(&format!("{RESPONSE}/belowDeep")), format!("This \"$ref\" points to a place in the schema \"UsedByDeepRef\". The place is the same for a request and for a response, but the schema around it has \"readOnly\" properties. So a tool that reads that schema one way for a request and another way for a response has the place two times, and the \"$ref\" names one place. {BY_NAME}"));
        assert_eq!(message(&format!("{RESPONSE}/belowObject")), format!("This \"$ref\" points to a place in the schema \"UsedByDeepObject\". The place has \"readOnly\" properties, {TWO_OBJECTS} {BY_NAME}"));
        assert_eq!(message(&format!("{RESPONSE}/inPosition")), format!("This \"$ref\" points to the schema at \"#/paths/~1records/get/parameters/0/schema\". The place has \"readOnly\" and \"writeOnly\" properties, {TWO_OBJECTS} {BY_NAME}"));
        let of_parameter = message("paths//refs/parameter/get/responses/200/content/application/json/schema");
        assert!(of_parameter.starts_with("This \"$ref\" points to the schema at \"#/components/parameters/schema/schema\". The place has \"readOnly\" properties,"), "{of_parameter}");
        // A media type component of OpenAPI 3.2 whose name is `schema`.
        let of_media_type = message_of("3.2", "paths//refs/media-type/get/responses/201/content/application/json/schema");
        assert!(of_media_type.starts_with("This \"$ref\" points to the schema at \"#/components/mediaTypes/schema/schema\". The place has \"writeOnly\" properties,"), "{of_media_type}");
    }

    // A request uses `Parked`, `Hooked`, `HookedByRef`, `CalledByParameter`
    // and `PlainParked`. `Garage`, which no operation uses, refers to
    // `Parked` and to `PlainParked`, and a webhook has `Hooked`. The request
    // body of a second webhook is a `$ref` to a component that has
    // `HookedByRef`. A response uses `Called`, and a callback has it too. A
    // parameter of the path item of the callback has `CalledByParameter`.
    // `Node` is of a request only, with nothing else that refers to it.
    //
    // A request and `Garage` use `UsedByDeepRef` and `UsedByDeepObject`. A
    // response has a `$ref` to a string in the first, which is no use of
    // it. A response has a `$ref` to an object with a `readOnly` property
    // in the second, so requests and responses use that one.
    #[test]
    fn a_component_of_one_side_that_a_place_with_no_side_uses_has_a_result() {
        let rule = "skmtc-one-sided-component-used-without-side";
        assert_eq!(in_schemas("3.0", rule), ["Parked", "BothParked", "Called", "CalledByParameter", "UsedByDeepRef"]);
        for version in ["3.1", "3.2"] {
            assert_eq!(in_schemas(version, rule), ["Parked", "BothParked", "Hooked", "Called", "CalledByParameter", "HookedByRef", "UsedByDeepRef"], "{version}");
        }
    }

    // A request, a response and `Garage` use `BothParked`.
    #[test]
    fn a_component_of_both_sides_that_a_place_with_no_side_uses_has_a_result() {
        let found = lint(fixture("3.1.json"));
        let rule = "skmtc-one-sided-component-used-without-side";
        let (_, _, _, message) = found.iter().find(|(_, of, at, _)| of == rule && at == "components/schemas/BothParked").expect("a result of the rule");
        assert!(message.starts_with("In the operations of \"paths\" requests and responses use the schema \"BothParked\", and it has \"readOnly\" properties, on it or on a schema that it refers to. The schema \"Garage\" refers to \"BothParked\" too."));
        assert!(message.contains("To make each object plain, use a separate schema for that place."));
    }

    #[test]
    fn the_message_for_a_component_names_the_place_with_no_side() {
        let of = |side: &str, keyword: &str, name: &str, place: &str| {
            format!("In the operations of \"paths\" only a {side} uses the schema \"{name}\", and it has \"{keyword}\" properties, on it or on a schema that it refers to. {place} The document does not say which properties the object has in that place. The document is valid. To make each object plain, use a separate schema for the {side}.")
        };
        let sent_by_api = |kind: &str| format!("The API sends the request of a {kind}, and the client receives it. So \"request\" and \"response\" have the opposite direction there, and the specification does not say how \"readOnly\" and \"writeOnly\" apply.");
        for version in ["3.0", "3.1"] {
            assert_eq!(message_of(version, "components/schemas/Parked"), of("request", "readOnly", "Parked", "The schema \"Garage\" refers to \"Parked\" too. No operation uses \"Garage\", so nothing says whether it is for a request or for a response."));
            assert_eq!(message_of(version, "components/schemas/Called"), of("response", "writeOnly", "Called", &format!("The request body of the callback \"onCalled\" with the media type \"application/json\" uses \"Called\" too. {}", sent_by_api("callback"))));
            assert_eq!(message_of(version, "components/schemas/CalledByParameter"), of("request", "readOnly", "CalledByParameter", &format!("The query parameter \"q\" of the callback \"onCalled\" uses \"CalledByParameter\" too. {}", sent_by_api("callback"))));
            // OpenAPI 3.0 has no webhooks, and no message there names one.
            assert!(version != "3.0" || !lint(fixture("3.0.json")).iter().any(|(_, _, _, message)| message.contains("webhook")));
        }
        assert_eq!(message("components/schemas/Hooked"), of("request", "readOnly", "Hooked", &format!("The request body of the operation \"post\" of the webhook \"hooked\" with the media type \"application/json\" uses \"Hooked\" too. {}", sent_by_api("webhook"))));
        // The request body of the webhook is a `$ref`, and the place is still a webhook.
        assert_eq!(message("components/schemas/HookedByRef"), of("request", "readOnly", "HookedByRef", &format!("The request body of the operation \"post\" of the webhook \"byRef\" with the media type \"application/json\" uses \"HookedByRef\" too. {}", sent_by_api("webhook"))));
    }

    // `RequiredInSameMember` has the list and the property in one member,
    // which is the case of `skmtc-read-only-required-in-request`.
    // `RequiredInUnionOfMember` has the list in a member of an `anyOf` that
    // a member of the `allOf` has. `ExtendsRequired` only extends
    // `RequiredInOtherMember`, and the first member of `InlineAllOfInAllOf`
    // has the list and the property: each has no result of its own.
    #[test]
    fn a_required_list_that_names_a_property_of_one_side_in_another_schema_has_a_result() {
        let rule = "skmtc-required-of-one-sided-property-in-allof";
        for version in ["3.0", "3.1", "3.2"] {
            assert_eq!(
                in_schemas(version, rule),
                ["RequiredInOtherMember/allOf", "RequiredBesideAllOf/allOf", "RequiredInUnionMember/anyOf", "WriteOnlyRequiredInOtherMember/allOf", "RequiredAndDeclaredAgain/allOf", "RequiredInUnionOfMember/allOf", "InlineAllOfInAllOf/allOf/0/allOf"],
                "{version}"
            );
        }
        // The message has the rules of the version, as `skmtc-read-only-required-in-request` has them.
        const CASE: &str = "A \"required\" list beside this \"allOf\", or in a member of it, has \"id\", and another schema of the same object has \"id\" as a \"readOnly\" property.";
        const CHANGE: &str = "If a client sets \"id\" in a request, remove \"readOnly\". If a request does not have \"id\", use a separate schema for the request, without \"id\" in \"required\".";
        assert_eq!(
            message_of("3.0", "components/schemas/RequiredInOtherMember/allOf"),
            format!("{CASE} In OpenAPI 3.0 a client should not send a \"readOnly\" property in a request, and \"required\" applies to the response only. {REQUIRED_3_0} {CHANGE}")
        );
        assert_eq!(
            message("components/schemas/RequiredInOtherMember/allOf"),
            format!("{CASE} {REQUIRED_3_1} {CHANGE} {SENDS_BACK}")
        );
        let of_response = message("components/schemas/WriteOnlyRequiredInOtherMember/allOf");
        assert!(of_response.contains("has \"pin\" as a \"writeOnly\" property. In OpenAPI 3.1 and later \"writeOnly\" is an annotation: the value is never present when a client retrieves the object from the API"), "{of_response}");
    }

    // `ReadOnlyInEachMember` has the keyword in each member that has the
    // property. `KeywordBesideAllOf` has the keyword beside the `allOf`.
    // `Puppy` extends `DeclaredAgain`, and `Pup` extends `Puppy`: the case
    // has one result, at `DeclaredAgain`.
    #[test]
    fn a_property_of_one_side_that_another_schema_has_without_the_keyword_has_a_result() {
        for version in ["3.0", "3.1", "3.2"] {
            assert_eq!(in_schemas(version, "skmtc-one-sided-property-redeclared-in-allof"), ["DeclaredAgain/allOf", "RequiredAndDeclaredAgain/allOf", "KeywordBesideAllOf/allOf"], "{version}");
        }
        const CASE: &str = "The schema beside this \"allOf\", or a member of it, has the property \"id\" as \"readOnly\", and another schema of the same object has \"id\" again, without the keyword.";
        const CHANGE: &str = "Write the keyword in each schema that has the property, or in none.";
        for name in ["DeclaredAgain", "KeywordBesideAllOf"] {
            assert_eq!(
                message(&format!("components/schemas/{name}/allOf")),
                format!("{CASE} By JSON Schema a tool should treat the property as \"readOnly\" when one of the schemas says so. But the schema without the keyword does not show that, so a reader of that schema alone takes the property for one with no keyword. {CHANGE}")
            );
            assert_eq!(
                message_of("3.0", &format!("components/schemas/{name}/allOf")),
                format!("{CASE} Each schema of an \"allOf\" applies to the same object, and OpenAPI 3.0 does not say what the property is when only one of them has the keyword. {CHANGE}")
            );
        }
    }

    // The discriminator of `PetByPlainKind` names a property with no such
    // keyword. `PetBase` has a `discriminator` and no `oneOf` or `anyOf`,
    // so it is no union.
    #[test]
    fn a_discriminator_property_of_one_side_has_a_result() {
        for version in ["3.0", "3.1", "3.2"] {
            assert_eq!(in_schemas(version, "skmtc-one-sided-discriminator"), ["PetByReadOnlyKind/discriminator"], "{version}");
        }
        const CASE: &str = "The \"discriminator\" of this union names the property \"kind\", and a schema of the union has \"kind\" as a \"readOnly\" property.";
        assert_eq!(
            message("components/schemas/PetByReadOnlyKind/discriminator"),
            format!("{CASE} In OpenAPI 3.1 and later the API manages a \"readOnly\" value, and can ignore it in a request or treat it as an error. But the discriminator property is what says which member a value is, so a request needs it. Remove \"readOnly\" from the property.")
        );
        assert_eq!(
            message_of("3.0", "components/schemas/PetByReadOnlyKind/discriminator"),
            format!("{CASE} In OpenAPI 3.0 a client should not send a \"readOnly\" property in a request. But the discriminator property is what says which member a value is, so a request needs it. Remove \"readOnly\" from the property.")
        );
        // In OpenAPI 3.2 the property can be optional when the discriminator has a `defaultMapping`.
        let with_default = |openapi: &str| {
            let source = format!(r##"{{"openapi":"{openapi}","info":{{"title":"t","version":"1"}},"paths":{{"/a":{{"post":{{"requestBody":{{"content":{{"application/json":{{"schema":{{"$ref":"#/components/schemas/Pet"}}}}}}}},"responses":{{"204":{{"description":"ok"}}}}}}}}}},"components":{{"schemas":{{"Pet":{{"oneOf":[{{"$ref":"#/components/schemas/Cat"}},{{"$ref":"#/components/schemas/Other"}}],"discriminator":{{"propertyName":"kind","defaultMapping":"Other"}}}},"Cat":{{"type":"object","properties":{{"kind":{{"type":"string","readOnly":true}}}}}},"Other":{{"type":"object","properties":{{"kind":{{"type":"string","readOnly":true}}}}}}}}}}}}"##);
            lint(source).into_iter().find(|(_, rule, _, _)| rule == "skmtc-one-sided-discriminator").map(|(_, _, _, message)| message).expect("a result")
        };
        let of_default = "Without it, a value is the member of \"defaultMapping\". So the document does not say whether a request can name another member. If it can, remove \"readOnly\" from the property.";
        assert!(with_default("3.2.0").contains(of_default), "{}", with_default("3.2.0"));
        assert!(!with_default("3.1.0").contains("defaultMapping"), "{}", with_default("3.1.0"));
    }

    #[test]
    fn a_media_type_is_text_when_it_is_json_a_form_text_or_xml() {
        let text = ["application/json", "application/json; charset=utf-8", "Application/JSON", "application/vnd.api+json", "application/x-ndjson", "application/jsonl", "application/json-seq", "text/json", "text/plain", "text/*", "text/event-stream", "application/xml", "application/soap+xml", "application/x-www-form-urlencoded"];
        let bytes = ["multipart/form-data", "multipart/mixed", "application/octet-stream", "application/pdf", "application/zip", "application/ubjson", "application/protobuf", "image/png", "image/*", "audio/mpeg", "video/mp4", "application/*", "*/*", "*", ""];
        assert_eq!(text.into_iter().filter(|name| !is_text_media_type(name)).collect::<Vec<_>>(), Vec::<&str>::new());
        assert_eq!(bytes.into_iter().filter(|name| is_text_media_type(name)).collect::<Vec<_>>(), Vec::<&str>::new());
    }
}
