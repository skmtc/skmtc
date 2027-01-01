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
                self.found.push(Position { side, part, is_text, in_webhook: self.in_webhook, schema, path, name: name.to_string() });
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
    let mut positions = Positions { doc, in_webhook: false, found: Vec::new() };
    if doc.node(doc.root).kind == Kind::Object {
        positions.path_items("paths");
        if with_webhooks {
            positions.path_items("webhooks");
        }
    }
    positions.found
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
}

impl<'d> Reached<'d> {
    /// The walk into each property.
    fn of(doc: &'d Document) -> Reached<'d> {
        Reached { doc, is_3_0: is_3_0(doc), seen: HashSet::new(), steps: Vec::new(), left_out: None }
    }

    /// The walk from the positions of a side. It does not go into a property
    /// that the side leaves out, so a schema that is only below such a
    /// property is not reached.
    fn by(doc: &'d Document, side: Side) -> Reached<'d> {
        let left_out = match side {
            Side::Request => "readOnly",
            Side::Response => "writeOnly",
        };
        Reached { left_out: Some(left_out), ..Reached::of(doc) }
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
            if let Some((target, target_path)) = doc.ref_step(id) {
                self.steps.push((id, target));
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

/// The findings in the order of the document, each with where its schema starts.
fn in_document_order(mut found: Vec<(u32, Finding)>) -> Vec<Finding> {
    found.sort_by_key(|(start, _)| *start);
    found.into_iter().map(|(_, finding)| finding).collect()
}

// The text of each message is in this part of the file. A message says what
// Skmtc does with its case: skmtc/skmtc#806 for a string with
// `format: binary`, and skmtc/skmtc#807 for `readOnly` and `writeOnly`.

/// The message of `skmtc-binary-in-text-position`. `also_bytes`: a position
/// that can carry bytes reaches the string too.
fn binary_message(position: &Position, also_bytes: bool) -> String {
    let case = format!("This string has \"format: binary\", which is the content of a file, and {} reaches it. The value there is text, and text cannot carry the bytes of a file.", position.name);
    if also_bytes {
        return format!("{case} A position that can carry bytes reaches the string too, so Skmtc keeps the string as a file, and reports a parse issue that names the text position. Give the text position its own schema without \"format: binary\".");
    }
    let change = match position.part {
        Part::Body => "For a file, give the position a media type that can carry bytes, such as \"multipart/form-data\" or \"application/octet-stream\". For text, change the \"format\".",
        Part::Parameter => "For a file, send it in a request body whose media type can carry bytes, such as \"multipart/form-data\" or \"application/octet-stream\". For text, change the \"format\".",
        Part::Header => "Change the \"format\".",
    };
    format!("{case} No position that can carry bytes reaches the string, so Skmtc reads it as a plain string, and reports a parse issue. {change}")
}

/// The message of the four rules for a property that one side does not send.
/// What the specification says depends on the version of the document. What
/// Skmtc does is the same in each version.
fn one_sided_message(case: &OneSided, name: &str, position: &Position, is_3_0: bool) -> String {
    let keyword = case.keyword;
    let (sender, side, other_side) = match case.side {
        Side::Request => ("a client", "request", "response"),
        Side::Response => ("a server", "response", "request"),
    };
    let rules = match (is_3_0, case.required) {
        (true, true) => format!("In OpenAPI 3.0 {sender} does not send a \"{keyword}\" property in a {side}, and \"required\" applies to the {other_side} only."),
        (true, false) => format!("In OpenAPI 3.0 {sender} does not send a \"{keyword}\" property in a {side}."),
        (false, _) => format!("In OpenAPI 3.1 and later \"{keyword}\" is an annotation, and the specification leaves the handling to the tool."),
    };
    match case.required {
        true => format!(
            "The property \"{name}\" is \"{keyword}\" and is in the \"required\" list of its object, and {} reaches the object. {rules} In each version of OpenAPI, Skmtc leaves the property out of the model that a {side} uses, and out of the \"required\" list of that model. No change is necessary.",
            position.name
        ),
        false => format!(
            "The property \"{name}\" is \"{keyword}\", and {} reaches its object. {rules} In each version of OpenAPI, Skmtc leaves the property out of the model that a {side} uses. No change is necessary.",
            position.name
        ),
    }
}

/// The message of `skmtc-request-and-response-forms`, for the component
/// `name`. `read_only` and `write_only`: the component has such a property,
/// on it or on a schema that it reaches.
fn forms_message(name: &str, read_only: bool, write_only: bool) -> String {
    let keywords = match (read_only, write_only) {
        (true, true) => "\"readOnly\" and \"writeOnly\" properties",
        (true, false) => "\"readOnly\" properties",
        _ => "\"writeOnly\" properties",
    };
    let one_model = match read_only {
        true => "For one model, give the request its own schema without the \"readOnly\" properties.",
        false => "For one model, give the response its own schema without the \"writeOnly\" properties.",
    };
    format!(
        "Requests and responses use the schema \"{name}\", and it has {keywords}, on it or on a schema that it refers to. So it is two objects: one for a request and one for a response. Skmtc gives a generator two models, and no \"{name}\": \"{name}Request\" without the \"readOnly\" properties, and \"{name}Response\" without the \"writeOnly\" properties. The \"required\" list of each model leaves out the properties that the model leaves out. No change is necessary. {one_model}"
    )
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
    let mut for_text = BySide::of(doc);
    let mut reported = HashSet::new();
    let mut found = Vec::new();
    for position in positions.iter().filter(|position| position.is_text) {
        for_text.walk(position).each(position.schema, &position.path, |id, path| {
            if is_binary_string(doc, id) && reported.insert(id) {
                let message = binary_message(position, strings_for_bytes.contains(&id));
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

/// The properties with the keyword of `case` in the schemas that a position
/// of its side reaches. One result for each property, with the first such
/// position of the document. No position of a webhook: there the API sends
/// the request. No property of a schema that is only below a property that
/// the side leaves out.
fn one_sided(doc: &Document, case: &OneSided) -> Vec<Finding> {
    let is_3_0 = is_3_0(doc);
    let mut reached = Reached::by(doc, case.side);
    let mut found = Vec::new();
    for position in positions(doc, false).iter().filter(|position| position.side == case.side) {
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

/// A component schema that a request and a response reach, with a
/// `readOnly` or a `writeOnly` property on it or on a schema that it reaches
/// (`skmtc-request-and-response-forms`). Such a schema is two objects. One
/// result for each component. No result for a component that only one side
/// reaches, or that has no such property. A request does not reach a schema
/// that is only below a `readOnly` property, and a response does not reach
/// one that is only below a `writeOnly` property.
pub fn request_and_response_forms(doc: &Document) -> Vec<Finding> {
    let is_3_0 = is_3_0(doc);
    let positions = positions(doc, false);
    let reached_by = |side: Side| {
        let mut reached = Reached::by(doc, side);
        for position in positions.iter().filter(|position| position.side == side) {
            reached.each(position.schema, &position.path, |_, _| {});
        }
        reached.seen
    };
    let (by_requests, by_responses) = (reached_by(Side::Request), reached_by(Side::Response));

    let schemas = doc.get(doc.root, "components").and_then(|components| doc.get(components, "schemas"));
    let components: Vec<(String, u32)> = schemas.map(|schemas| doc.object_entries(schemas)).unwrap_or_default().iter().map(|entry| (doc.key(entry).into_owned(), entry.value)).collect();
    let used_by_both: Vec<&(String, u32)> = components.iter().filter(|(_, id)| by_requests.contains(id) && by_responses.contains(id)).collect();

    // The schemas below the components, with each step between two of them.
    let mut below = Reached::of(doc);
    let (mut with_read_only, mut with_write_only) = (HashSet::new(), HashSet::new());
    for (_, id) in &used_by_both {
        below.each(*id, &[], |schema, _| {
            if has_flagged_property(doc, is_3_0, schema, "readOnly") {
                with_read_only.insert(schema);
            }
            if has_flagged_property(doc, is_3_0, schema, "writeOnly") {
                with_write_only.insert(schema);
            }
        });
    }
    let (with_read_only, with_write_only) = (leads_to(with_read_only, &below.steps), leads_to(with_write_only, &below.steps));

    let mut found = Vec::new();
    for (name, id) in used_by_both {
        let (read_only, write_only) = (with_read_only.contains(id), with_write_only.contains(id));
        if read_only || write_only {
            let path = ["components", "schemas", name].map(str::to_string).to_vec();
            found.push(Finding { path, message: forms_message(name, read_only, write_only) });
        }
    }
    found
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

    const BINARY: &str = "This string has \"format: binary\", which is the content of a file, and";
    const IS_TEXT: &str = "reaches it. The value there is text, and text cannot carry the bytes of a file.";

    #[test]
    fn a_string_that_a_position_for_bytes_reaches_too_stays_a_file() {
        assert_eq!(
            message("components/schemas/Shared/properties/file"),
            format!("{BINARY} the request body of the operation \"post /binary/both\" with the media type \"application/json\" {IS_TEXT} A position that can carry bytes reaches the string too, so Skmtc keeps the string as a file, and reports a parse issue that names the text position. Give the text position its own schema without \"format: binary\".")
        );
    }

    #[test]
    fn a_string_that_only_text_positions_reach_is_a_plain_string() {
        assert_eq!(
            message("components/schemas/JsonUpload/properties/file"),
            format!("{BINARY} the request body of the operation \"post /binary/json\" with the media type \"application/json\" {IS_TEXT} No position that can carry bytes reaches the string, so Skmtc reads it as a plain string, and reports a parse issue. For a file, give the position a media type that can carry bytes, such as \"multipart/form-data\" or \"application/octet-stream\". For text, change the \"format\".")
        );
    }

    #[test]
    fn the_message_for_a_parameter_and_for_a_header_says_what_to_change_there() {
        let of_parameter = message("paths//binary/form/post/parameters/0/schema");
        assert!(of_parameter.contains("and the query parameter \"file\" of the operation \"post /binary/form\" reaches it.") && of_parameter.ends_with("For a file, send it in a request body whose media type can carry bytes, such as \"multipart/form-data\" or \"application/octet-stream\". For text, change the \"format\"."), "{of_parameter}");
        let of_path = message("paths//binary/form/parameters/0/schema");
        assert!(of_path.contains("and the header parameter \"trace\" of the path \"/binary/form\" reaches it."), "{of_path}");
        let of_header = message("paths//binary/json/post/responses/200/headers/X-File/schema");
        assert!(of_header.contains("and the header \"X-File\" of the response \"200\" of the operation \"post /binary/json\" reaches it.") && of_header.ends_with("reports a parse issue. Change the \"format\"."), "{of_header}");
        let of_webhook = message("components/schemas/InWebhookOnly/properties/file");
        assert!(of_webhook.contains("and the request body of the operation \"post\" of the webhook \"recordMade\" with the media type \"application/json\" reaches it."), "{of_webhook}");
    }

    const REQUIRED_ID: &str = "The property \"id\" is \"readOnly\" and is in the \"required\" list of its object, and the request body of the operation \"post /records\" with the media type \"application/json\" reaches the object.";
    const LEFT_OUT_OF_REQUIRED: &str = "In each version of OpenAPI, Skmtc leaves the property out of the model that a request uses, and out of the \"required\" list of that model. No change is necessary.";

    #[test]
    fn in_3_0_the_message_for_a_required_property_says_that_required_is_for_the_other_side() {
        assert_eq!(message_of("3.0", "components/schemas/Record/properties/id"), format!("{REQUIRED_ID} In OpenAPI 3.0 a client does not send a \"readOnly\" property in a request, and \"required\" applies to the response only. {LEFT_OUT_OF_REQUIRED}"));
        assert_eq!(
            message_of("3.0", "components/schemas/Record/properties/pin"),
            "The property \"pin\" is \"writeOnly\" and is in the \"required\" list of its object, and the response \"200\" of the operation \"post /records\" with the media type \"application/json\" reaches the object. In OpenAPI 3.0 a server does not send a \"writeOnly\" property in a response, and \"required\" applies to the request only. In each version of OpenAPI, Skmtc leaves the property out of the model that a response uses, and out of the \"required\" list of that model. No change is necessary."
        );
    }

    // OpenAPI 3.1 and 3.2 do not say that `required` is for one side only.
    #[test]
    fn in_3_1_and_3_2_the_message_says_that_the_keyword_is_an_annotation() {
        for version in ["3.1", "3.2"] {
            assert_eq!(message_of(version, "components/schemas/Record/properties/id"), format!("{REQUIRED_ID} In OpenAPI 3.1 and later \"readOnly\" is an annotation, and the specification leaves the handling to the tool. {LEFT_OUT_OF_REQUIRED}"));
            let of_write_only = message_of(version, "components/schemas/Record/properties/pin");
            assert!(of_write_only.contains("reaches the object. In OpenAPI 3.1 and later \"writeOnly\" is an annotation, and the specification leaves the handling to the tool. In each version of OpenAPI, Skmtc leaves the property out of the model that a response uses, and out of the \"required\" list of that model."), "{of_write_only}");
            assert!(!of_write_only.contains("applies to"), "{of_write_only}");
        }
    }

    #[test]
    fn the_message_for_a_property_of_one_side_that_is_not_required() {
        assert_eq!(
            message_of("3.0", "components/schemas/Record/properties/createdAt"),
            "The property \"createdAt\" is \"readOnly\", and the request body of the operation \"post /records\" with the media type \"application/json\" reaches its object. In OpenAPI 3.0 a client does not send a \"readOnly\" property in a request. In each version of OpenAPI, Skmtc leaves the property out of the model that a request uses. No change is necessary."
        );
        assert_eq!(
            message("components/schemas/Record/properties/secret"),
            "The property \"secret\" is \"writeOnly\", and the response \"200\" of the operation \"post /records\" with the media type \"application/json\" reaches its object. In OpenAPI 3.1 and later \"writeOnly\" is an annotation, and the specification leaves the handling to the tool. In each version of OpenAPI, Skmtc leaves the property out of the model that a response uses. No change is necessary."
        );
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
    fn the_message_for_a_schema_with_two_forms_names_the_two_models() {
        assert_eq!(
            message("components/schemas/Order"),
            "Requests and responses use the schema \"Order\", and it has \"readOnly\" properties, on it or on a schema that it refers to. So it is two objects: one for a request and one for a response. Skmtc gives a generator two models, and no \"Order\": \"OrderRequest\" without the \"readOnly\" properties, and \"OrderResponse\" without the \"writeOnly\" properties. The \"required\" list of each model leaves out the properties that the model leaves out. No change is necessary. For one model, give the request its own schema without the \"readOnly\" properties."
        );
        let of_both = message("components/schemas/Record");
        assert!(of_both.contains("and it has \"readOnly\" and \"writeOnly\" properties, on it"), "{of_both}");
        let of_write_only = message("components/schemas/Login");
        assert!(of_write_only.contains("and it has \"writeOnly\" properties, on it") && of_write_only.ends_with("For one model, give the response its own schema without the \"writeOnly\" properties."), "{of_write_only}");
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
        assert_eq!(with_forms, ["Record", "Order", "Customer", "Folder", "FolderLink", "Login", "Basket", "Ticket"]);
    }

    #[test]
    fn a_media_type_is_text_when_it_is_json_a_form_text_or_xml() {
        let text = ["application/json", "application/json; charset=utf-8", "Application/JSON", "application/vnd.api+json", "application/x-ndjson", "application/jsonl", "application/json-seq", "text/json", "text/plain", "text/*", "text/event-stream", "application/xml", "application/soap+xml", "application/x-www-form-urlencoded"];
        let bytes = ["multipart/form-data", "multipart/mixed", "application/octet-stream", "application/pdf", "application/zip", "application/ubjson", "application/protobuf", "image/png", "image/*", "audio/mpeg", "video/mp4", "application/*", "*/*", "*", ""];
        assert_eq!(text.into_iter().filter(|name| !is_text_media_type(name)).collect::<Vec<_>>(), Vec::<&str>::new());
        assert_eq!(bytes.into_iter().filter(|name| is_text_media_type(name)).collect::<Vec<_>>(), Vec::<&str>::new());
    }
}
