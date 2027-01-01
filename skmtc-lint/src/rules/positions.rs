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
        if self.with_callbacks {
            self.callbacks(id, path);
        }
    }

    /// The positions of the operations in the callbacks of an operation.
    fn callbacks(&mut self, id: u32, path: &[String]) {
        let was = (self.in_webhook, self.with_callbacks);
        // A callback in a callback is not read.
        (self.in_webhook, self.with_callbacks) = (true, false);
        for (name, callback, path) in self.entries(id, path, "callbacks") {
            let doc = self.doc;
            for entry in doc.object_entries(callback) {
                let expression = doc.key(entry).into_owned();
                let (item, path) = self.target(entry.value, path.iter().cloned().chain([expression]).collect());
                for method in METHODS {
                    let Some(operation) = doc.get(item, method).filter(|&operation| doc.node(operation).kind == Kind::Object) else { continue };
                    let path: Vec<String> = path.iter().cloned().chain([method.to_string()]).collect();
                    self.operation(operation, &path, &format!("the callback \"{name}\""));
                }
            }
        }
        (self.in_webhook, self.with_callbacks) = was;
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
    let mut positions = Positions { doc, in_webhook: false, with_callbacks: false, found: Vec::new() };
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
    let mut positions = Positions { doc, in_webhook: false, with_callbacks: true, found: Vec::new() };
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
    /// Each schema with a `$ref` that the walk read, with its path and the
    /// path of the target. `None`: the walk does not keep them.
    refs: Option<Vec<SchemaRef>>,
}

/// A schema with a `$ref`, and where the `$ref` points.
struct SchemaRef {
    path: Vec<String>,
    start: u32,
    target_path: Vec<String>,
}

impl<'d> Reached<'d> {
    /// The walk into each property.
    fn of(doc: &'d Document) -> Reached<'d> {
        Reached { doc, is_3_0: is_3_0(doc), seen: HashSet::new(), steps: Vec::new(), left_out: None, refs: None }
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
                if let Some(refs) = &mut self.refs {
                    refs.push(SchemaRef { path: path.clone(), start: doc.node(id).start, target_path: target_path.to_vec() });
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

/// The words for a side in a message: its keyword, the side, and the end of
/// the name of its model.
fn side_words(side: Side) -> (&'static str, &'static str, &'static str) {
    match side {
        Side::Request => ("readOnly", "request", "Request"),
        Side::Response => ("writeOnly", "response", "Response"),
    }
}

/// The message of `skmtc-ref-into-schema-with-forms`. `holder`: the schema
/// that has the place, in words.
fn ref_into_forms_message(holder: &str, keywords: &str) -> String {
    format!(
        "This \"$ref\" points to a place in {holder}, which has {keywords}. Skmtc gives such a schema a model for a request and a model for a response. The \"$ref\" is a use of the schema by the side that has the \"$ref\". When the model of that side has the place, the \"$ref\" points there. When it does not, Skmtc keeps the schema as the document has it, beside the models. No change is necessary. To depend on no such rule, make the place a schema of \"components.schemas\", and refer to it by its name."
    )
}

/// The message of `skmtc-one-sided-component-used-without-side`, for the
/// component `name` that only `side` uses.
fn used_without_side_message(name: &str, side: Side) -> String {
    let (keyword, side, form) = side_words(side);
    format!(
        "Only a {side} uses the schema \"{name}\" in the operations of \"paths\", and it has \"{keyword}\" properties, on it or on a schema that it refers to. A webhook, a callback or a schema that no operation uses refers to \"{name}\" too, and such a place has no side. A place with no side gets the schema as the document has it. So Skmtc keeps \"{name}\" with each property, and gives the {side} its own model, \"{name}{form}\", without the \"{keyword}\" properties. No change is necessary."
    )
}

/// The message of `skmtc-required-of-one-sided-property-in-allof`.
fn required_elsewhere_message(name: &str, key: &str, side: Side) -> String {
    let (keyword, side, _) = side_words(side);
    format!(
        "A \"required\" list beside this \"{key}\", or in a member of it, has \"{name}\", and another schema of the same object has \"{name}\" as a \"{keyword}\" property. The model of a {side} does not have a \"{keyword}\" property, so it cannot require one. Skmtc takes the name out of each \"required\" list that applies to the object, in the model of a {side}. No change is necessary."
    )
}

/// The message of `skmtc-one-sided-property-redeclared-in-allof`.
fn redeclared_message(name: &str, side: Side) -> String {
    let (keyword, side, _) = side_words(side);
    format!(
        "One member of this \"allOf\" has the property \"{name}\" as \"{keyword}\", and another member has \"{name}\" again, without the keyword. The document gives two signals about the property, so Skmtc does not leave it out: the model of a {side} keeps the property in each member, and keeps its name in \"required\". To leave the property out of a {side}, write the keyword in each member that has the property. To make it plain that a {side} has the property, remove the keyword."
    )
}

/// The message of `skmtc-one-sided-discriminator`.
fn discriminator_message(name: &str, side: Side) -> String {
    let (keyword, side, _) = side_words(side);
    format!(
        "The \"discriminator\" of this union names the property \"{name}\", and a schema of the union has \"{name}\" as a \"{keyword}\" property. A union cannot work without its discriminator property. So Skmtc does not leave this property out: the model of a {side} keeps it, and keeps it in \"required\". Remove \"{keyword}\" from the property."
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
    // The first two segments are no keys: they are the name of a path, or of a component.
    let schema = path.iter().skip(2).position(|segment| segment == "schema" || segment == "itemSchema")? + 2;
    Some(&path[..=schema])
}

/// A JSON pointer for a path of the document.
fn pointer(path: &[String]) -> String {
    path.iter().map(|segment| format!("/{}", segment.replace('~', "~0").replace('/', "~1"))).collect::<String>()
}

/// A `$ref` to a place in a schema that is no component itself: below a
/// component, or in the schema of a position. One result for each such
/// `$ref` whose schema has a `readOnly` or a `writeOnly` property, on it or
/// on a schema that it reaches (`skmtc-ref-into-schema-with-forms`).
pub fn ref_into_schema_with_forms(doc: &Document) -> Vec<Finding> {
    // Each schema of the document: those of each position, and the components.
    let mut all = Reached { refs: Some(Vec::new()), ..Reached::of(doc) };
    let positions: Vec<Position> = positions(doc, true).into_iter().chain(positions_without_side(doc)).collect();
    for position in &positions {
        all.each(position.schema, &position.path, |_, _| {});
    }
    for (name, id) in component_schemas(doc) {
        all.each(id, &["components".to_string(), "schemas".to_string(), name], |_, _| {});
    }
    let into_schemas: Vec<(SchemaRef, u32)> = all
        .refs
        .unwrap_or_default()
        .into_iter()
        .filter_map(|reference| {
            let holder = doc.node_at(holder_path(&reference.target_path)?)?;
            Some((reference, holder))
        })
        .collect();
    let [with_read_only, with_write_only] = with_property_below(doc, into_schemas.iter().map(|(_, holder)| *holder));
    let mut found = Vec::new();
    for (reference, holder) in into_schemas {
        let keywords = match (with_read_only.contains(&holder), with_write_only.contains(&holder)) {
            (true, true) => "\"readOnly\" and \"writeOnly\" properties",
            (true, false) => "\"readOnly\" properties",
            (false, true) => "\"writeOnly\" properties",
            (false, false) => continue,
        };
        let holder_path = holder_path(&reference.target_path).unwrap_or_default();
        let in_words = match holder_path {
            [first, second, name] if first == "components" && second == "schemas" => format!("the schema \"{name}\""),
            _ => format!("the schema at \"#{}\"", pointer(holder_path)),
        };
        found.push((reference.start, Finding { path: reference.path, message: ref_into_forms_message(&in_words, keywords) }));
    }
    in_document_order(found)
}

/// A component schema that one side of the operations of `paths` reaches,
/// with a property that the side leaves out, and that a place with no side
/// reaches too: a webhook, a callback, or a component that no operation
/// reaches (`skmtc-one-sided-component-used-without-side`). One result for
/// each such component.
pub fn one_sided_component_used_without_side(doc: &Document) -> Vec<Finding> {
    let positions = positions(doc, false);
    let (by_requests, by_responses) = (reached_by(doc, &positions, Side::Request), reached_by(doc, &positions, Side::Response));
    let components = component_schemas(doc);
    let mut without_side = Reached::of(doc);
    for position in positions_without_side(doc) {
        without_side.each(position.schema, &position.path, |_, _| {});
    }
    for (_, id) in components.iter().filter(|(_, id)| !by_requests.contains(id) && !by_responses.contains(id)) {
        without_side.each(*id, &[], |_, _| {});
    }
    let one_sided: Vec<(&String, u32, Side)> = components
        .iter()
        .filter(|(_, id)| without_side.seen.contains(id))
        .filter_map(|(name, id)| match (by_requests.contains(id), by_responses.contains(id)) {
            (true, false) => Some((name, *id, Side::Request)),
            (false, true) => Some((name, *id, Side::Response)),
            _ => None,
        })
        .collect();
    let [with_read_only, with_write_only] = with_property_below(doc, one_sided.iter().map(|(_, id, _)| *id));
    let mut found = Vec::new();
    for (name, id, side) in one_sided {
        let has_left_out = match side {
            Side::Request => with_read_only.contains(&id),
            Side::Response => with_write_only.contains(&id),
        };
        if has_left_out {
            let path = ["components", "schemas", name].map(str::to_string).to_vec();
            found.push(Finding { path, message: used_without_side_message(name, side) });
        }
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
/// itself: that is the case of `skmtc-read-only-required-in-request`. No
/// name of a property that a schema of the object has again without the
/// keyword: Skmtc keeps such a property, and its name in `required`
/// (`skmtc-one-sided-property-redeclared-in-allof`).
fn required_elsewhere(doc: &Document, is_3_0: bool, keyword: &str, requiring: &[u32], others: &[u32]) -> Vec<String> {
    let mut names = Vec::new();
    for &schema in requiring {
        for name in required_names(doc, schema) {
            let is_one_sided = others.iter().filter(|&&other| other != schema).filter_map(|&other| property(doc, other, &name)).any(|value| has_flag(doc, is_3_0, value, keyword));
            let is_plain_too = requiring.iter().chain(others).filter_map(|&other| property(doc, other, &name)).any(|value| !has_flag(doc, is_3_0, value, keyword));
            if is_one_sided && !is_plain_too && !names.contains(&name) {
                names.push(name);
            }
        }
    }
    names
}

/// The findings of `check` for each schema that a side reaches, for each of
/// the two sides: `readOnly` for a request, and `writeOnly` for a response.
/// `check` gives the key below the schema and the message of each finding.
fn for_each_side(doc: &Document, check: impl Fn(u32, &'static str, Side) -> Vec<(&'static str, String)>) -> Vec<Finding> {
    let positions = positions(doc, false);
    let mut found = Vec::new();
    for side in [Side::Request, Side::Response] {
        let (keyword, _, _) = side_words(side);
        let mut reached = Reached::by(doc, side);
        for position in positions.iter().filter(|position| position.side == side) {
            reached.each(position.schema, &position.path, |id, path| {
                // A schema with a `$ref` is read at its target.
                if has_ref(doc, id) {
                    return;
                }
                for (key, message) in check(id, keyword, side) {
                    let path = path.iter().cloned().chain([key.to_string()]).collect();
                    found.push((doc.node(id).start, Finding { path, message }));
                }
            });
        }
    }
    in_document_order(found)
}

/// A `required` list that names a property which another schema of the same
/// object has as `readOnly`, for a request, or as `writeOnly`, for a
/// response (`skmtc-required-of-one-sided-property-in-allof`). The two
/// schemas are members of one `allOf`, or one is a member of an `anyOf` or a
/// `oneOf` and the other is the schema with that keyword.
pub fn required_of_one_sided_property_in_allof(doc: &Document) -> Vec<Finding> {
    let is_3_0 = is_3_0(doc);
    for_each_side(doc, |id, keyword, side| {
        let own = merged(doc, id);
        let mut found = Vec::new();
        for name in required_elsewhere(doc, is_3_0, keyword, &own, &own) {
            found.push(("allOf", required_elsewhere_message(&name, "allOf", side)));
        }
        for key in ["anyOf", "oneOf"] {
            let mut names = Vec::new();
            for member in union_members(doc, id, key) {
                let of_member = merged(doc, member);
                let between = required_elsewhere(doc, is_3_0, keyword, &own, &of_member).into_iter().chain(required_elsewhere(doc, is_3_0, keyword, &of_member, &own));
                for name in between {
                    if !names.contains(&name) {
                        names.push(name);
                    }
                }
            }
            found.extend(names.iter().map(|name| (key, required_elsewhere_message(name, key, side))));
        }
        found
    })
}

/// A property that one member of an `allOf` has as `readOnly`, for a
/// request, or as `writeOnly`, for a response, and that another member has
/// again, without the keyword
/// (`skmtc-one-sided-property-redeclared-in-allof`). Skmtc keeps such a
/// property.
pub fn one_sided_property_redeclared_in_allof(doc: &Document) -> Vec<Finding> {
    let is_3_0 = is_3_0(doc);
    for_each_side(doc, |id, keyword, side| {
        let own = merged(doc, id);
        let mut names: Vec<String> = Vec::new();
        for &schema in &own {
            let properties = doc.get(schema, "properties").map(|properties| doc.object_entries(properties)).unwrap_or_default();
            for entry in properties.iter().filter(|entry| has_flag(doc, is_3_0, entry.value, keyword)) {
                let name = doc.key(entry).into_owned();
                let is_plain_elsewhere = own.iter().filter(|&&other| other != schema).filter_map(|&other| property(doc, other, &name)).any(|value| !has_flag(doc, is_3_0, value, keyword));
                if is_plain_elsewhere && !names.contains(&name) {
                    names.push(name);
                }
            }
        }
        names.iter().map(|name| ("allOf", redeclared_message(name, side))).collect()
    })
}

/// A union whose `discriminator` names a property that a schema of the
/// union has as `readOnly`, for a request, or as `writeOnly`, for a
/// response (`skmtc-one-sided-discriminator`).
pub fn one_sided_discriminator(doc: &Document) -> Vec<Finding> {
    let is_3_0 = is_3_0(doc);
    for_each_side(doc, |id, keyword, side| {
        let name = doc.get(id, "discriminator").and_then(|discriminator| doc.get(discriminator, "propertyName")).and_then(|name| doc.str_value(name));
        let Some(name) = name else { return Vec::new() };
        let members = ["anyOf", "oneOf"].into_iter().flat_map(|key| union_members(doc, id, key));
        let schemas: Vec<u32> = std::iter::once(id).chain(members).flat_map(|schema| merged(doc, schema)).collect();
        let is_one_sided = schemas.iter().filter_map(|&schema| property(doc, schema, &name)).any(|value| has_flag(doc, is_3_0, value, keyword));
        match is_one_sided {
            true => vec![("discriminator", discriminator_message(&name, side))],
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
        assert_eq!(with_forms, ["Record", "Order", "Customer", "Folder", "FolderLink", "Login", "Basket", "Ticket", "RefHolder"]);
    }

    // `below` points below the component `RefHolder`, and `inPosition` at the
    // schema of a parameter. `belowPlain` points below `Person`, which has no
    // such property, and `whole` at a component.
    #[test]
    fn a_ref_into_a_schema_with_a_property_of_one_side_has_a_result() {
        let found = lint(fixture("3.1.json"));
        let refs: Vec<&str> = found.iter().filter(|(_, rule, _, _)| rule == "skmtc-ref-into-schema-with-forms").map(|(_, _, path, _)| path.rsplit('/').next().unwrap_or_default()).collect();
        assert_eq!(refs, ["below", "inPosition"]);
        assert_eq!(
            message("paths//refs/post/responses/200/content/application/json/schema/properties/below"),
            "This \"$ref\" points to a place in the schema \"RefHolder\", which has \"readOnly\" properties. Skmtc gives such a schema a model for a request and a model for a response. The \"$ref\" is a use of the schema by the side that has the \"$ref\". When the model of that side has the place, the \"$ref\" points there. When it does not, Skmtc keeps the schema as the document has it, beside the models. No change is necessary. To depend on no such rule, make the place a schema of \"components.schemas\", and refer to it by its name."
        );
        let in_position = message("paths//refs/post/responses/200/content/application/json/schema/properties/inPosition");
        assert!(in_position.starts_with("This \"$ref\" points to a place in the schema at \"#/paths/~1records/get/parameters/0/schema\", which has \"readOnly\" and \"writeOnly\" properties."), "{in_position}");
    }

    // A request uses `Parked`, `Hooked` and `PlainParked`. `Garage`, which no
    // operation uses, refers to `Parked` and to `PlainParked`, and a webhook
    // has `Hooked`. A response uses `Called`, and a callback has it too.
    // `Node` is of a request only, with nothing else that refers to it.
    #[test]
    fn a_component_of_one_side_that_a_place_with_no_side_uses_has_a_result() {
        let rule = "skmtc-one-sided-component-used-without-side";
        assert_eq!(in_schemas("3.0", rule), ["Parked", "Called"]);
        for version in ["3.1", "3.2"] {
            assert_eq!(in_schemas(version, rule), ["Parked", "Hooked", "Called"], "{version}");
        }
        assert_eq!(
            message("components/schemas/Parked"),
            "Only a request uses the schema \"Parked\" in the operations of \"paths\", and it has \"readOnly\" properties, on it or on a schema that it refers to. A webhook, a callback or a schema that no operation uses refers to \"Parked\" too, and such a place has no side. A place with no side gets the schema as the document has it. So Skmtc keeps \"Parked\" with each property, and gives the request its own model, \"ParkedRequest\", without the \"readOnly\" properties. No change is necessary."
        );
        let of_response = message("components/schemas/Called");
        assert!(of_response.starts_with("Only a response uses the schema \"Called\"") && of_response.contains("gives the response its own model, \"CalledResponse\", without the \"writeOnly\" properties."), "{of_response}");
    }

    // `RequiredInSameMember` has the list and the property in one member,
    // which is the case of `skmtc-read-only-required-in-request`.
    #[test]
    fn a_required_list_that_names_a_property_of_one_side_in_another_schema_has_a_result() {
        let rule = "skmtc-required-of-one-sided-property-in-allof";
        for version in ["3.0", "3.1", "3.2"] {
            assert_eq!(in_schemas(version, rule), ["RequiredInOtherMember/allOf", "RequiredBesideAllOf/allOf", "RequiredInUnionMember/anyOf", "WriteOnlyRequiredInOtherMember/allOf"], "{version}");
        }
        assert_eq!(
            message("components/schemas/RequiredInOtherMember/allOf"),
            "A \"required\" list beside this \"allOf\", or in a member of it, has \"id\", and another schema of the same object has \"id\" as a \"readOnly\" property. The model of a request does not have a \"readOnly\" property, so it cannot require one. Skmtc takes the name out of each \"required\" list that applies to the object, in the model of a request. No change is necessary."
        );
        let of_response = message("components/schemas/WriteOnlyRequiredInOtherMember/allOf");
        assert!(of_response.contains("has \"pin\" as a \"writeOnly\" property. The model of a response does not have"), "{of_response}");
    }

    // `ReadOnlyInEachMember` has the keyword in each member that has the property.
    // `RequiredAndDeclaredAgain` has the property again in the member with the
    // `required` list, so the property and its name in the list stay. It is no
    // case of `skmtc-required-of-one-sided-property-in-allof`.
    #[test]
    fn a_property_of_one_side_that_another_member_has_without_the_keyword_has_a_result() {
        for version in ["3.0", "3.1", "3.2"] {
            assert_eq!(in_schemas(version, "skmtc-one-sided-property-redeclared-in-allof"), ["DeclaredAgain/allOf", "RequiredAndDeclaredAgain/allOf"], "{version}");
        }
        assert_eq!(
            message("components/schemas/DeclaredAgain/allOf"),
            "One member of this \"allOf\" has the property \"id\" as \"readOnly\", and another member has \"id\" again, without the keyword. The document gives two signals about the property, so Skmtc does not leave it out: the model of a request keeps the property in each member, and keeps its name in \"required\". To leave the property out of a request, write the keyword in each member that has the property. To make it plain that a request has the property, remove the keyword."
        );
    }

    // The discriminator of `PetByPlainKind` names a property with no such keyword.
    #[test]
    fn a_discriminator_property_of_one_side_has_a_result() {
        for version in ["3.0", "3.1", "3.2"] {
            assert_eq!(in_schemas(version, "skmtc-one-sided-discriminator"), ["PetByReadOnlyKind/discriminator"], "{version}");
        }
        assert_eq!(
            message("components/schemas/PetByReadOnlyKind/discriminator"),
            "The \"discriminator\" of this union names the property \"kind\", and a schema of the union has \"kind\" as a \"readOnly\" property. A union cannot work without its discriminator property. So Skmtc does not leave this property out: the model of a request keeps it, and keeps it in \"required\". Remove \"readOnly\" from the property."
        );
    }

    #[test]
    fn a_media_type_is_text_when_it_is_json_a_form_text_or_xml() {
        let text = ["application/json", "application/json; charset=utf-8", "Application/JSON", "application/vnd.api+json", "application/x-ndjson", "application/jsonl", "application/json-seq", "text/json", "text/plain", "text/*", "text/event-stream", "application/xml", "application/soap+xml", "application/x-www-form-urlencoded"];
        let bytes = ["multipart/form-data", "multipart/mixed", "application/octet-stream", "application/pdf", "application/zip", "application/ubjson", "application/protobuf", "image/png", "image/*", "audio/mpeg", "video/mp4", "application/*", "*/*", "*", ""];
        assert_eq!(text.into_iter().filter(|name| !is_text_media_type(name)).collect::<Vec<_>>(), Vec::<&str>::new());
        assert_eq!(bytes.into_iter().filter(|name| is_text_media_type(name)).collect::<Vec<_>>(), Vec::<&str>::new());
    }
}
