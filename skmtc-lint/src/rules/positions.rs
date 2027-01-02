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
//!
//! Three rules read each part of the document for the places that use a
//! schema (`Uses`): `skmtc-request-and-response-forms`,
//! `skmtc-ref-into-schema-with-forms` and
//! `skmtc-one-sided-component-used-without-side`. A side reads the schema of
//! each position of an operation of `paths`. Each other part of the document
//! is a place with no side (`Zones`).

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use super::{Finding, Format};
use crate::doc::{Document, Kind, pointer_to_path};

const METHODS: [&str; 9] = ["get", "put", "post", "delete", "options", "head", "patch", "trace", "query"];

/// Keywords whose value is one schema for a part of the value.
const PART_KEYS: [&str; 3] = ["items", "additionalProperties", "unevaluatedProperties"];
/// Keywords whose value is a list of schemas for the value.
const MEMBER_KEYS: [&str; 3] = ["allOf", "anyOf", "oneOf"];

/// Keywords whose value is data, and no schema. A `$ref` in such a value is
/// no reference of the schema. The same applies to the value of an `x-`
/// extension.
const DATA_KEYS: [&str; 5] = ["default", "example", "examples", "enum", "const"];
/// Keywords whose value is a map of names to schemas. A name in it is no keyword.
const SCHEMA_MAPS: [&str; 5] = ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"];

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
    /// Each callback in a callback that was read, so a callback that leads
    /// back to itself ends.
    callbacks_below: HashSet<u32>,
    /// Each object that a `$ref` of an operation of `paths` led to, outside
    /// its callbacks: a request body, a response, a parameter, a header, a
    /// media type or a path item.
    followed: std::cell::RefCell<HashSet<u32>>,
    found: Vec<Position>,
}

impl<'d> Positions<'d> {
    fn of(doc: &'d Document, with_callbacks: bool) -> Positions<'d> {
        Positions { doc, in_webhook: false, in_callback: false, with_callbacks, callbacks_below: HashSet::new(), followed: Default::default(), found: Vec::new() }
    }

    /// The object that a `$ref` of `id` leads to, and its path. `id` itself
    /// when it has no `$ref`.
    fn target(&self, id: u32, path: Vec<String>) -> (u32, Vec<String>) {
        let mut at = (id, path);
        for _ in 0..MAX_REF_HOPS {
            let Some((target, target_path)) = self.doc.ref_step(at.0) else { break };
            at = (target, target_path.to_vec());
            if !self.in_webhook {
                self.followed.borrow_mut().insert(target);
            }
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

    /// The positions of the operations in the callbacks of an operation,
    /// and in the callbacks of those operations.
    fn callbacks(&mut self, id: u32, path: &[String]) {
        let was = (self.in_webhook, self.in_callback);
        (self.in_webhook, self.in_callback) = (true, true);
        for (name, callback, path) in self.entries(id, path, "callbacks") {
            // A callback in a callback is read one time.
            if was.1 && !self.callbacks_below.insert(callback) {
                continue;
            }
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
        (self.in_webhook, self.in_callback) = was;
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
/// document. No position of a callback.
fn positions(doc: &Document, with_webhooks: bool) -> Vec<Position> {
    let mut positions = Positions::of(doc, false);
    if doc.node(doc.root).kind == Kind::Object {
        positions.path_items("paths");
        if with_webhooks {
            positions.path_items("webhooks");
        }
    }
    positions.found
}

/// The positions of the operations of `paths`, and each object that a `$ref`
/// of such an operation led to.
fn positions_of_paths(doc: &Document) -> (Vec<Position>, HashSet<u32>) {
    let mut positions = Positions::of(doc, false);
    if doc.node(doc.root).kind == Kind::Object {
        positions.path_items("paths");
    }
    (positions.found, positions.followed.into_inner())
}

/// The positions with no side: those of the operations of `webhooks`, and
/// of the callbacks of the operations of `paths` and of `webhooks`, also of
/// a callback in a callback. There the API sends the request.
fn positions_without_side(doc: &Document) -> Vec<Position> {
    let mut positions = Positions::of(doc, true);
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
    /// The walk goes into each keyword that can hold a schema, and into each
    /// schema that a discriminator `mapping` names. If not, it goes into the
    /// keywords of `PART_KEYS` and `MEMBER_KEYS` and into `properties`.
    each_keyword: bool,
    /// The walk goes to the target of each `$ref`.
    through_refs: bool,
    /// Each object with a `$ref` whose target the walk does not go to.
    not_through: HashSet<u32>,
    /// With `each_keyword`: each value of a keyword of `DATA_KEYS` or of an
    /// extension that has a `$ref`, with its path.
    data: Vec<(u32, Vec<String>)>,
}

/// Whether a value has an object with a `$ref` key, at any depth.
fn holds_ref(doc: &Document, id: u32) -> bool {
    let node = doc.node(id);
    match node.kind {
        Kind::Object => node.has_ref || doc.object_entries(id).iter().any(|entry| holds_ref(doc, entry.value)),
        Kind::Array => doc.array_items(id).iter().any(|&item| holds_ref(doc, item)),
        _ => false,
    }
}

/// What the `$ref` of an object points at in the document, and its path
/// there. Also for a `$ref` beside another `$ref` above it.
fn ref_target(doc: &Document, id: u32) -> Option<(u32, Vec<String>)> {
    if let Some((target, path)) = doc.ref_step(id) {
        return Some((target, path.to_vec()));
    }
    let path = pointer_to_path(&doc.local_ref(id)?)?;
    Some((doc.node_at(&path)?, path))
}

/// The values of a `discriminator` that name a schema: each value of its
/// `mapping`, and its `defaultMapping` (OpenAPI 3.2). Each with its keys
/// below the `discriminator`.
fn mapping_values(doc: &Document, discriminator: u32) -> Vec<(u32, Vec<String>)> {
    let mapping = doc.get(discriminator, "mapping").map(|mapping| doc.object_entries(mapping)).unwrap_or_default();
    let of_mapping = mapping.iter().map(|entry| (entry.value, vec!["mapping".to_string(), doc.key(entry).into_owned()]));
    let default = doc.get(discriminator, "defaultMapping").map(|value| (value, vec!["defaultMapping".to_string()]));
    of_mapping.chain(default).filter(|(value, _)| doc.node(*value).kind == Kind::String).collect()
}

/// What a value of a `mapping` names, and its path: the target of a pointer
/// (`#/...`), or the schema of `components.schemas` with the name.
fn mapped(doc: &Document, value: u32) -> Option<(u32, Vec<String>)> {
    let text = doc.str_value(value)?;
    let path = match text.starts_with('#') {
        true => pointer_to_path(&text)?,
        false => vec!["components".to_string(), "schemas".to_string(), text.into_owned()],
    };
    Some((doc.node_at(&path)?, path))
}

impl<'d> Reached<'d> {
    /// The walk into each property.
    fn of(doc: &'d Document) -> Reached<'d> {
        Reached { doc, is_3_0: is_3_0(doc), seen: HashSet::new(), steps: Vec::new(), left_out: None, visited: Vec::new(), each_keyword: false, through_refs: true, not_through: HashSet::new(), data: Vec::new() }
    }

    /// The walk from the positions of a side. It does not go into a property
    /// that the side leaves out, so a schema that is only below such a
    /// property is not reached.
    fn by(doc: &'d Document, side: Side) -> Reached<'d> {
        Reached { left_out: Some(keyword_of(side)), ..Reached::of(doc) }
    }

    /// The walk into each keyword that can hold a schema.
    fn into_each_keyword(self) -> Reached<'d> {
        Reached { each_keyword: true, ..self }
    }

    /// Calls `read` for each schema that the schema `id` reaches and that no
    /// call before reached: the schema itself, the target of its `$ref`, its
    /// properties, its items and the members of its `allOf`, `anyOf` and
    /// `oneOf`. With `each_keyword`, also the schemas of each other keyword.
    /// In OpenAPI 3.0 a schema with a `$ref` is only its target. No
    /// property with the keyword of `left_out`.
    fn each(&mut self, id: u32, path: &[String], mut read: impl FnMut(u32, &[String])) {
        let doc = self.doc;
        let mut next: Vec<(u32, Vec<String>)> = vec![(id, path.to_vec())];
        while let Some((id, path)) = next.pop() {
            if doc.node(id).kind != Kind::Object || !self.seen.insert(id) {
                continue;
            }
            self.visited.push(id);
            if self.through_refs
                && !self.not_through.contains(&id)
                && let Some((target, target_path)) = doc.ref_step(id)
            {
                self.steps.push((id, target));
                next.push((target, target_path.to_vec()));
            }
            if self.is_3_0 && has_ref(doc, id) {
                continue;
            }
            read(id, &path);
            if self.each_keyword {
                self.below_each_keyword(id, &path, &mut next);
                continue;
            }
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

    /// The schemas directly below the schema `id`, for each keyword: the
    /// value of a keyword that is an object, each object in a value that is
    /// a list, each value of a map of `SCHEMA_MAPS`, and each schema that
    /// the `discriminator` names. No value of a keyword for data, and no
    /// value of an extension: the ones with a `$ref` go to `data`.
    fn below_each_keyword(&mut self, id: u32, path: &[String], next: &mut Vec<(u32, Vec<String>)>) {
        let doc = self.doc;
        let below = |keys: &[&str]| path.iter().cloned().chain(keys.iter().map(|key| key.to_string())).collect::<Vec<_>>();
        for entry in doc.object_entries(id) {
            let (key, value) = (doc.key(entry), entry.value);
            let kind = doc.node(value).kind;
            if kind != Kind::Object && kind != Kind::Array {
                continue;
            }
            if DATA_KEYS.contains(&key.as_ref()) || key.starts_with("x-") {
                if holds_ref(doc, value) {
                    self.data.push((value, below(&[&key])));
                }
                continue;
            }
            if kind == Kind::Array {
                for (index, &member) in doc.array_items(value).iter().enumerate().filter(|(_, member)| doc.node(**member).kind == Kind::Object) {
                    self.steps.push((id, member));
                    next.push((member, below(&[&key, &index.to_string()])));
                }
            } else if key == "discriminator" {
                for (target, target_path) in mapping_values(doc, value).into_iter().filter_map(|(name, _)| mapped(doc, name)) {
                    self.steps.push((id, target));
                    next.push((target, target_path));
                }
            } else if SCHEMA_MAPS.contains(&key.as_ref()) {
                for member in doc.object_entries(value) {
                    if key == "properties" && self.left_out.is_some_and(|keyword| has_flag(doc, self.is_3_0, member.value, keyword)) {
                        continue;
                    }
                    self.steps.push((id, member.value));
                    next.push((member.value, below(&[&key, &doc.key(member)])));
                }
            } else {
                self.steps.push((id, value));
                next.push((value, below(&[&key])));
            }
        }
    }
}

/// A `$ref`, or a value of a discriminator `mapping` or `defaultMapping`,
/// and what it points at.
struct Reference {
    /// The object with the `$ref`, or the schema with the `discriminator`.
    schema: u32,
    /// Where the `$ref` object or the value starts.
    start: u32,
    /// The path of the object with the `$ref`, or of the value.
    path: Vec<String>,
    /// The key of the `discriminator` that has the value. `None` for a `$ref`.
    mapping_key: Option<&'static str>,
    target: u32,
    target_path: Vec<String>,
}

/// One step of `each_reference`.
enum Step<'a> {
    /// The walk comes to an object or an array below the key. `false`
    /// as the answer: the walk does not go into it.
    Into(u32, &'a str, &'a [Cow<'a, str>]),
    Found(Reference),
}

/// Calls `visit` for each reference at `id` and below it, in each key: each
/// object with a `$ref`, and each value of a discriminator `mapping` or
/// `defaultMapping`. It reads the text of the document, so a keyword for
/// data and an extension are read too. `path`: the path of `id`.
fn each_reference<'d>(doc: &'d Document, id: u32, path: &mut Vec<Cow<'d, str>>, visit: &mut dyn FnMut(Step) -> bool) {
    let owned = |path: &[Cow<'d, str>]| path.iter().map(|segment| segment.to_string()).collect::<Vec<String>>();
    let is_container = |id: u32| matches!(doc.node(id).kind, Kind::Object | Kind::Array);
    if let Some((target, target_path)) = ref_target(doc, id) {
        visit(Step::Found(Reference { schema: id, start: doc.node(id).start, path: owned(path), mapping_key: None, target, target_path }));
    }
    for entry in doc.object_entries(id).iter().filter(|entry| is_container(entry.value)) {
        let key = doc.key_in(id, entry);
        if key == "discriminator" {
            for (value, keys) in mapping_values(doc, entry.value) {
                let Some((target, target_path)) = mapped(doc, value) else { continue };
                let mapping_key = if keys.len() == 1 { "defaultMapping" } else { "mapping" };
                let path = owned(path).into_iter().chain(["discriminator".to_string()]).chain(keys).collect();
                visit(Step::Found(Reference { schema: id, start: doc.node(value).start, path, mapping_key: Some(mapping_key), target, target_path }));
            }
        }
        if visit(Step::Into(entry.value, &key, path)) {
            path.push(key);
            each_reference(doc, entry.value, path, visit);
            path.pop();
        }
    }
    for (index, &item) in doc.array_items(id).iter().enumerate().filter(|(_, item)| is_container(**item)) {
        if visit(Step::Into(item, "", path)) {
            path.push(Cow::Owned(index.to_string()));
            each_reference(doc, item, path, visit);
            path.pop();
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

/// What the place that a reference points to has.
enum InPlace {
    /// A `readOnly` or a `writeOnly` property, on it or on a schema that it
    /// reaches: the keywords, in words.
    Properties(&'static str),
    /// The place is a property with the keyword itself.
    Keyword(&'static str),
    /// The place has no such property, and the schema that has the place
    /// has: the keywords, in words.
    Plain(&'static str),
    /// The place and the schema that has it have no such property, and the
    /// schema with the reference has, for a side that uses it: that schema
    /// and the keywords, in words.
    Origin(String, &'static str),
}

/// The message of `skmtc-ref-into-schema-with-forms`. `place`: the place
/// that the reference points to, in words. `mapping_key`: the key of the
/// `discriminator` that has the value, for a reference that is no `$ref`.
/// `is_schema`: the place is a schema or a part of one, and no object that
/// has a schema.
fn ref_into_forms_message(mapping_key: Option<&str>, place: &str, in_place: &InPlace, is_schema: bool) -> String {
    let what = match mapping_key {
        Some(key) => format!("\"{key}\" value"),
        None => "\"$ref\"".to_string(),
    };
    let by_name = match is_schema {
        true => "Make the place a schema of \"components.schemas\", and refer to it by its name.",
        false => "Refer to a schema of \"components.schemas\" by its name.",
    };
    match (in_place, mapping_key) {
        (InPlace::Properties(keywords), _) => format!("This {what} points to {place}. The place has {keywords}, on it or on a schema that it refers to, so it can be another object for a request than for a response. The {what} does not say which of the two it is. {by_name}"),
        // A name for the place does not remove the keyword, so the advice is another one here.
        (InPlace::Keyword(keyword), None) => format!(
            "This \"$ref\" points to {place}, and the place is a \"{keyword}\" property. So the schema with the \"$ref\" has the keyword too, and nothing at the \"$ref\" shows that. If this value is not \"{keyword}\", write its schema here, or refer to a schema of \"components.schemas\" without the keyword. If it is, make the place a schema of \"components.schemas\" with a name that shows it."
        ),
        (InPlace::Keyword(keyword), Some(_)) => format!("This {what} points to {place}, and the place is a \"{keyword}\" property. So the schema that the value names has the keyword, and nothing at the value shows that. {by_name}"),
        (InPlace::Plain(keywords), _) => format!(
            "This {what} points to {place}. The place is the same for a request and for a response, but the schema around it has {keywords}. So a tool that reads that schema one way for a request and another way for a response has the place two times, and the {what} names one place. {by_name}"
        ),
        (InPlace::Origin(origin, keywords), _) => format!(
            "This {what} points to {place}. The schema with the {what} is {origin}, which has {keywords}, on it or on a schema that it refers to. So it can be another object for a request than for a response, and each of the two has this {what} to a place that has no name of its own. {by_name}"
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
    /// A component of another kind that no operation uses, such as a
    /// request body or a parameter: its pointer.
    Entry(String),
    /// The schema of a position that a request and a response use: its pointer.
    BothSides(String),
    /// A place that is not the schema of a position, such as a header in
    /// the `encoding` of a media type: its pointer.
    Place(String),
    /// A value of a keyword for data, or of an extension, in a schema: its pointer.
    Data(String),
}

/// The schema of a result of `skmtc-one-sided-component-used-without-side`.
enum Kept<'a> {
    /// A schema of `components.schemas`: its name.
    Component(&'a str),
    /// The schema of a position, written in the position: the position in words.
    Position(&'a str),
}

/// The message of `skmtc-one-sided-component-used-without-side`, for the
/// schema that only `side` uses, and the first place with no side that uses
/// it too.
///
/// OpenAPI 3.1, `webhooks`: the Path Item Object "describes a request that
/// may be initiated by the API provider and the expected responses". The
/// Callback Object of 3.0.3 has the same words.
fn used_without_side_message(kept: &Kept, users: &Users, place: &NoSide) -> String {
    let (uses, keyword, separate) = match users {
        Users::One(side) => {
            let (keyword, side) = side_words(*side);
            (format!("only a {side} uses"), format!("\"{keyword}\" properties"), format!("use a separate schema for the {side}"))
        }
        Users::Both(keywords) => ("requests and responses use".to_string(), (*keywords).to_string(), "use a separate schema for that place".to_string()),
    };
    // The schema in the first sentence, what it has, and the schema in each sentence after it.
    let (schema, has, again) = match kept {
        Kept::Component(name) => (format!("the schema \"{name}\""), format!("{keyword}, on it or on a schema that it refers to"), format!("\"{name}\"")),
        Kept::Position(position) => (format!("the schema of {position}"), keyword, "this schema".to_string()),
    };
    let capital = |words: &str| words.chars().take(1).flat_map(char::to_uppercase).chain(words.chars().skip(1)).collect::<String>();
    let sent_by_api = |kind: &str| format!("The API sends the request of a {kind}, and the client receives it. So \"request\" and \"response\" have the opposite direction there, and the specification does not say how \"readOnly\" and \"writeOnly\" apply.");
    let no_side = "so nothing says whether it is for a request or for a response.";
    let place = match place {
        NoSide::Webhook(position) => format!("{} uses {again} too. {}", capital(position), sent_by_api("webhook")),
        NoSide::Callback(position) => format!("{} uses {again} too. {}", capital(position), sent_by_api("callback")),
        NoSide::Component(holder) => format!("The schema \"{holder}\" refers to {again} too. No operation uses \"{holder}\", {no_side}"),
        NoSide::Entry(pointer) => format!("The component at \"#{pointer}\" refers to {again} too. No operation of \"paths\" uses that component, {no_side}"),
        NoSide::BothSides(pointer) => format!("The schema at \"#{pointer}\" refers to {again} too. A request and a response use that schema, so it is not for one of the two."),
        NoSide::Place(pointer) => format!("The place at \"#{pointer}\" refers to {again} too. That place is not the schema of a request body, a response, a parameter or a response header, {no_side}"),
        NoSide::Data(pointer) => format!("The value at \"#{pointer}\" has a \"$ref\" to {again}. That value is data of a schema, and no schema, {no_side}"),
    };
    format!("In the operations of \"paths\" {uses} {schema}, and it has {has}. {place} The document does not say which properties the object has in that place. The document is valid. To make each object plain, {separate}.")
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

/// Where the schema with the discriminator property of one side is.
#[derive(Clone, Copy)]
enum Discriminated {
    /// In a union: the schema with the `discriminator` has an `anyOf` or a
    /// `oneOf`, and the schema is for the object of the union or of a member.
    Union,
    /// A value of the `mapping` or the `defaultMapping` of a union names
    /// the schema, and it is no schema of the union.
    Mapped,
    /// The schema with the `discriminator` is no union. The schema is that
    /// one, a schema that its `mapping` names, or a component that extends it.
    Schema,
}

/// The message of `skmtc-one-sided-discriminator`. `has_default`: the
/// document is of OpenAPI 3.2 and the `discriminator` has a
/// `defaultMapping`. `place`: where the schema with the property is.
///
/// OpenAPI 3.0.3 and 3.1.1, Discriminator Object: the discriminator can be
/// in a schema with no `oneOf` and no `anyOf`, and then each schema that has
/// that schema in its `allOf` is a schema that a value can be.
///
/// OpenAPI 3.0 and 3.1, Composition and Inheritance: the discriminator
/// property "MUST be a required field". OpenAPI 3.2.0, Discriminator Object:
/// it "MAY be defined as required or optional, but when defined as optional
/// the Discriminator Object MUST include a `defaultMapping` field".
fn discriminator_message(name: &str, side: Side, is_3_0: bool, has_default: bool, place: Discriminated) -> String {
    let (keyword, side_name) = side_words(side);
    let case = match place {
        Discriminated::Union => format!("The \"discriminator\" of this union names the property \"{name}\", and a schema of the union has \"{name}\" as a \"{keyword}\" property."),
        Discriminated::Mapped => format!("The \"discriminator\" of this union names the property \"{name}\", and a schema that its \"mapping\" names has \"{name}\" as a \"{keyword}\" property."),
        Discriminated::Schema => format!("The \"discriminator\" of this schema names the property \"{name}\", and this schema, or a schema that a value of it can be, has \"{name}\" as a \"{keyword}\" property."),
    };
    let says_which = match place {
        Discriminated::Union | Discriminated::Mapped => "the discriminator property is what says which member a value is",
        Discriminated::Schema => "the discriminator property is what says which schema a value is",
    };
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

/// The name of the discriminator property of a schema with a `discriminator`.
fn discriminator_name(doc: &Document, id: u32) -> Option<String> {
    let name = doc.get(id, "discriminator").and_then(|discriminator| doc.get(discriminator, "propertyName")).and_then(|name| doc.str_value(name))?;
    Some(name.into_owned())
}

/// Whether a schema has an `anyOf` or a `oneOf` with a member.
fn is_union(doc: &Document, id: u32) -> bool {
    ["anyOf", "oneOf"].into_iter().any(|key| !union_members(doc, id, key).is_empty())
}

/// How many schemas the rule reads for one `discriminator`.
const MAX_DISCRIMINATED_SCHEMAS: usize = 4096;

/// For each schema of `components.schemas`, the components that have a
/// `$ref` to it as a member of their `allOf`.
fn extended_by(doc: &Document) -> HashMap<u32, Vec<u32>> {
    let mut children: HashMap<u32, Vec<u32>> = HashMap::new();
    for (_, id) in component_schemas(doc) {
        let members = doc.get(id, "allOf").map(|members| doc.array_items(members)).unwrap_or_default();
        for (parent, _) in members.iter().filter_map(|&member| doc.ref_step(member)) {
            children.entry(parent).or_default().push(id);
        }
    }
    children
}

/// The schemas that can have the discriminator property of the schema `id`:
/// - the schema, and each schema of its `allOf`;
/// - each member of its `anyOf` and its `oneOf`, with its `$ref` followed,
///   and the schemas of the `allOf`, the `anyOf` and the `oneOf` of each
///   member, at any depth;
/// - each schema that a value of the `mapping` or the `defaultMapping`
///   names, also one that is no member;
/// - each component that has the schema in its `allOf`, and each component
///   that has such a component in its `allOf` (`extended_by`).
///
/// `with_mapped`: if not, no schema that only a value of the `mapping` names.
fn discriminated_schemas(doc: &Document, id: u32, extended_by: &HashMap<u32, Vec<u32>>, with_mapped: bool) -> Vec<u32> {
    let mapped = doc.get(id, "discriminator").filter(|_| with_mapped).map(|discriminator| mapping_values(doc, discriminator)).unwrap_or_default();
    // With `true`: the schema is `id`, or a component that extends it.
    let mut next: Vec<(u32, bool)> = mapped.into_iter().filter_map(|(value, _)| self::mapped(doc, value)).map(|(target, _)| (target, false)).collect();
    next.push((id, true));
    let mut seen: HashSet<u32> = HashSet::new();
    let mut found = Vec::new();
    while let Some((member, extends)) = next.pop() {
        let schema = doc.follow(member);
        if doc.node(schema).kind != Kind::Object || found.len() >= MAX_DISCRIMINATED_SCHEMAS || !seen.insert(schema) {
            continue;
        }
        found.push(schema);
        for key in MEMBER_KEYS {
            next.extend(union_members(doc, schema, key).into_iter().map(|member| (member, false)));
        }
        if extends {
            next.extend(extended_by.get(&schema).map(Vec::as_slice).unwrap_or_default().iter().map(|&child| (child, true)));
        }
    }
    found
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

/// The name and the schema of each component of `components.schemas`.
fn component_schemas(doc: &Document) -> Vec<(String, u32)> {
    let schemas = doc.get(doc.root, "components").and_then(|components| doc.get(components, "schemas"));
    schemas.map(|schemas| doc.object_entries(schemas)).unwrap_or_default().iter().map(|entry| (doc.key(entry).into_owned(), entry.value)).collect()
}

/// The schemas of `roots`, and the schemas below them, that have a
/// `readOnly` property and that have a `writeOnly` property, on them or on a
/// schema that they reach. A schema in each keyword counts.
fn with_property_below(doc: &Document, roots: impl Iterator<Item = u32>) -> [HashSet<u32>; 2] {
    with_property(doc, roots, true, HashSet::new())
}

/// `with_property_below`. `through_refs`: also the schemas that a `$ref`
/// leads to. If not, only what is written in the schemas of `roots`.
/// `not_through`: each object with a `$ref` that the walk does not follow.
fn with_property(doc: &Document, roots: impl Iterator<Item = u32>, through_refs: bool, not_through: HashSet<u32>) -> [HashSet<u32>; 2] {
    let is_3_0 = is_3_0(doc);
    let mut below = Reached { through_refs, not_through, ..Reached::of(doc).into_each_keyword() };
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

/// A reference to a place in a schema that is no component itself: below a
/// component, or at, in or above the schema of a position.
struct DeepRef {
    reference: Reference,
    /// The place has a `readOnly` property, and a `writeOnly` property, on
    /// it or on a schema that it reaches.
    has: (bool, bool),
    /// The schema that has the place. For a place above the schema of a
    /// position: the first such schema below the place.
    holder: u32,
    holder_path: Vec<String>,
    /// The place is above the schema of a position.
    is_above: bool,
    /// The component or the schema of a position that has the reference.
    origin: u32,
    origin_path: Vec<String>,
}

/// The schema of a position of an operation of `paths`.
#[derive(Clone, Copy)]
struct Root {
    /// The first position with the schema, in `Uses::positions`.
    position: usize,
    /// A request reads the position, and a response reads it.
    sides: (bool, bool),
}

/// The schema of `components.schemas` that has the place at a path: the
/// place is the schema, or is below it.
fn component_at(doc: &Document, path: &[String]) -> Option<u32> {
    let is_in_schemas = path.len() >= 3 && path[0] == "components" && path[1] == "schemas";
    is_in_schemas.then(|| doc.node_at(&path[..3])).flatten()
}

/// The parts of the document that no side reads, and what they use.
///
/// A side reads the schema of each position of an operation of `paths`, and
/// the schemas that it reaches from there. Each other part has no side: a
/// webhook, a callback, a component that no operation uses, a position that
/// both sides read, a place beside the positions, and a value for data in a
/// schema. A reference in such a part is a use of its target by a place
/// with no side, and so is each reference in the target.
struct Zones<'d, 'u> {
    doc: &'d Document,
    roots: &'u HashMap<u32, Root>,
    /// By the number of a value: the walk read it as a part with no side.
    walked: Vec<bool>,
    without_side: HashMap<u32, usize>,
    places: Vec<NoSide>,
}

impl Zones<'_, '_> {
    fn place(&mut self, place: NoSide) -> usize {
        self.places.push(place);
        self.places.len() - 1
    }

    /// Reads the value `id` as a part with no side, for the place `place`.
    /// A reference to a schema of `components.schemas`, or to a place below
    /// one, is a use of that schema. A reference to another place is a use
    /// of the schema of each position at the place, below it and above it.
    /// The target of each reference is read the same way. Each value is
    /// read one time.
    fn read(&mut self, id: u32, path: Vec<String>, place: usize) {
        let (doc, roots) = (self.doc, self.roots);
        let (walked, without_side) = (&mut self.walked, &mut self.without_side);
        let mut next = vec![(id, path)];
        while let Some((id, path)) = next.pop() {
            if std::mem::replace(&mut walked[id as usize], true) {
                continue;
            }
            if roots.contains_key(&id) {
                without_side.entry(id).or_insert(place);
            }
            let mut at: Vec<Cow<str>> = path.iter().map(|segment| Cow::Borrowed(segment.as_str())).collect();
            each_reference(doc, id, &mut at, &mut |step| {
                match step {
                    Step::Into(child, _, _) => {
                        if std::mem::replace(&mut walked[child as usize], true) {
                            return false;
                        }
                        if roots.contains_key(&child) {
                            without_side.entry(child).or_insert(place);
                        }
                    }
                    Step::Found(reference) => match component_at(doc, &reference.target_path) {
                        Some(component) => {
                            without_side.entry(component).or_insert(place);
                            next.push((component, reference.target_path[..3].to_vec()));
                        }
                        None => {
                            // The schema of a position above the target: each reference in it is read too.
                            let mut above = doc.root;
                            for (depth, segment) in reference.target_path.iter().enumerate() {
                                let Some(child) = doc.child(above, segment) else { break };
                                above = child;
                                if roots.contains_key(&above) && depth + 1 < reference.target_path.len() {
                                    next.push((above, reference.target_path[..=depth].to_vec()));
                                }
                            }
                            next.push((reference.target, reference.target_path));
                        }
                    },
                }
                true
            });
        }
    }

    /// Reads the value `id`, which has positions of the operations of
    /// `paths` in it: a path item, or a component that an operation uses.
    /// The sides read the schema of each position, so the walk does not go
    /// into one. A `callbacks` is a part with no side. In each other part, a
    /// reference to a schema of `components.schemas`, or to a place below
    /// one, is a use of that schema by a place with no side. A reference to
    /// a request body, a response, a parameter or a header is none: it is
    /// how the operation has its positions.
    fn read_beside_positions(&mut self, id: u32, path: &[String]) {
        let (doc, roots) = (self.doc, self.roots);
        let owned = |path: &[Cow<str>], key: &str| path.iter().map(|segment| segment.to_string()).chain([key.to_string()]).collect::<Vec<String>>();
        // Each part to read: a `callbacks`, or the component that a reference uses.
        let mut parts: Vec<(u32, Vec<String>, String, bool)> = Vec::new();
        let mut at: Vec<Cow<str>> = path.iter().map(|segment| Cow::Borrowed(segment.as_str())).collect();
        each_reference(doc, id, &mut at, &mut |step| {
            match step {
                Step::Into(child, _, _) if roots.contains_key(&child) => return false,
                Step::Into(child, "callbacks", path) => {
                    let path = owned(path, "callbacks");
                    parts.push((child, path.clone(), pointer(&path), false));
                    return false;
                }
                Step::Into(..) => {}
                Step::Found(reference) => {
                    if let Some(component) = component_at(doc, &reference.target_path) {
                        parts.push((component, reference.target_path[..3].to_vec(), pointer(&reference.path), true));
                    }
                }
            }
            true
        });
        for (part, path, at, is_component) in parts {
            if is_component && self.without_side.contains_key(&part) {
                continue;
            }
            let place = self.place(NoSide::Place(at));
            if is_component {
                self.without_side.insert(part, place);
            }
            self.read(part, path, place);
        }
    }
}

/// Which places use each schema: the requests and the responses of the
/// operations of `paths`, and the places with no side (`Zones`). A reference
/// to a place in a schema is a use of that schema by each place that
/// reaches the reference, when the place has a `readOnly` or a `writeOnly`
/// property on it or below it.
struct Uses {
    by_requests: HashSet<u32>,
    by_responses: HashSet<u32>,
    /// Each schema of `components.schemas`, and each schema of a position,
    /// that a place with no side uses, with the index of the first such
    /// place in `places`.
    without_side: HashMap<u32, usize>,
    places: Vec<NoSide>,
    deep_refs: Vec<DeepRef>,
    /// The positions of the operations of `paths`.
    positions: Vec<Position>,
    /// The schema of each position of `positions`.
    roots: HashMap<u32, Root>,
}

impl Uses {
    fn of(doc: &Document) -> Uses {
        let (positions, followed) = positions_of_paths(doc);
        let mut roots: HashMap<u32, Root> = HashMap::new();
        for (index, position) in positions.iter().enumerate() {
            let root = roots.entry(position.schema).or_insert(Root { position: index, sides: (false, false) });
            match position.side {
                Side::Request => root.sides.0 = true,
                Side::Response => root.sides.1 = true,
            }
        }
        // A position that a request and a response read has no side.
        let is_of_both = |position: &Position| roots.get(&position.schema).is_some_and(|root| root.sides == (true, true));
        let mut data: Vec<(u32, Vec<String>)> = Vec::new();
        let mut reached_by = |side: Side| {
            let mut reached = Reached::by(doc, side).into_each_keyword();
            for position in positions.iter().filter(|position| position.side == side && !is_of_both(position)) {
                reached.each(position.schema, &position.path, |_, _| {});
            }
            data.append(&mut reached.data);
            reached.seen
        };
        let (mut by_requests, mut by_responses) = (reached_by(Side::Request), reached_by(Side::Response));
        let components = component_schemas(doc);

        // Each reference in a schema of the document: in a component, and in the schema of a position.
        let no_side_positions = positions_without_side(doc);
        let of_components = components.iter().map(|(name, id)| (*id, ["components", "schemas", name].map(str::to_string).to_vec()));
        let of_positions = positions.iter().chain(&no_side_positions).map(|position| (position.schema, position.path.clone()));
        let mut origins: HashSet<u32> = HashSet::new();
        let mut references: Vec<(Reference, u32, Vec<String>)> = Vec::new();
        for (origin, path) in of_components.chain(of_positions) {
            if !origins.insert(origin) {
                continue;
            }
            let mut at: Vec<Cow<str>> = path.iter().map(|segment| Cow::Borrowed(segment.as_str())).collect();
            each_reference(doc, origin, &mut at, &mut |step| {
                // A reference to a component by its name is no reference to a place in a schema.
                if let Step::Found(reference) = step
                    && !matches!(reference.target_path.as_slice(), [first, second, _] if first == "components" && second == "schemas")
                {
                    references.push((reference, origin, path.clone()));
                }
                true
            });
        }
        // The schema of a position at or below a value, by where each one starts.
        let mut root_starts: Vec<(u32, u32)> = roots.keys().map(|&root| (doc.node(root).start, root)).collect();
        root_starts.sort_unstable();
        let root_below = |id: u32| {
            let node = doc.node(id);
            let first = root_starts.partition_point(|(start, _)| *start < node.start);
            root_starts.get(first).filter(|(start, _)| *start < node.end).map(|(_, root)| *root)
        };
        let mut deep_refs: Vec<DeepRef> = references
            .into_iter()
            .filter_map(|(reference, origin, origin_path)| {
                let (holder, holder_path, is_above) = match holder_path(&reference.target_path) {
                    Some(path) => (doc.node_at(path)?, path.to_vec(), false),
                    None => {
                        let root = root_below(reference.target)?;
                        (root, positions[roots.get(&root)?.position].path.clone(), true)
                    }
                };
                Some(DeepRef { reference, has: (false, false), holder, holder_path, is_above, origin, origin_path })
            })
            .collect();
        let [with_read_only, with_write_only] = with_property_below(doc, deep_refs.iter().map(|deep| deep.reference.target));
        for deep in &mut deep_refs {
            deep.has = (with_read_only.contains(&deep.reference.target), with_write_only.contains(&deep.reference.target));
        }
        // A reference to a place with such a property is a use of the schema
        // that has the place, by the side that reaches the reference. A
        // reference to a place with no such property, such as a string, is none.
        for deep in deep_refs.iter().filter(|deep| deep.has.0 || deep.has.1) {
            if by_requests.contains(&deep.reference.schema) {
                by_requests.insert(deep.holder);
            }
            if by_responses.contains(&deep.reference.schema) {
                by_responses.insert(deep.holder);
            }
        }

        // The places with no side, in this order, and what each one uses first.
        let mut zones = Zones { doc, roots: &roots, walked: vec![false; doc.nodes.len()], without_side: HashMap::new(), places: Vec::new() };
        // The positions of the webhooks and of the callbacks.
        for position in &no_side_positions {
            let place = zones.place(match position.in_callback {
                true => NoSide::Callback(position.name.clone()),
                false => NoSide::Webhook(position.name.clone()),
            });
            zones.read(position.schema, position.path.clone(), place);
        }
        // The positions that a request and a response read.
        for position in positions.iter().filter(|position| is_of_both(position)) {
            if !zones.walked[position.schema as usize] {
                let place = zones.place(NoSide::BothSides(pointer(&position.path)));
                zones.read(position.schema, position.path.clone(), place);
            }
        }
        // What is beside the positions in `paths`.
        let root_key = |key: &str| doc.get(doc.root, key).filter(|_| doc.node(doc.root).kind == Kind::Object);
        if let Some(paths) = root_key("paths") {
            zones.read_beside_positions(paths, &["paths".to_string()]);
        }
        // Each component: one that no operation uses, and what is beside the positions in each other one.
        let buckets = root_key("components").map(|components| doc.object_entries(components)).unwrap_or_default();
        for bucket in buckets {
            let kind = doc.key(bucket).into_owned();
            for entry in doc.object_entries(bucket.value) {
                let (name, id) = (doc.key(entry).into_owned(), entry.value);
                let path = vec!["components".to_string(), kind.clone(), name.clone()];
                match kind == "schemas" {
                    true if by_requests.contains(&id) || by_responses.contains(&id) => {}
                    true => {
                        let place = zones.place(NoSide::Component(name));
                        zones.read(id, path, place);
                    }
                    false if followed.contains(&id) => zones.read_beside_positions(id, &path),
                    false => {
                        let place = zones.place(NoSide::Entry(pointer(&path)));
                        zones.read(id, path, place);
                    }
                }
            }
        }
        // What is beside the positions in each webhook.
        let webhooks = root_key("webhooks").map(|webhooks| doc.object_entries(webhooks)).unwrap_or_default();
        for entry in webhooks {
            let path = vec!["webhooks".to_string(), doc.key(entry).into_owned()];
            let place = zones.place(NoSide::Place(pointer(&path)));
            zones.read(entry.value, path, place);
        }
        // Each value for data in a schema that a side reads.
        for (value, path) in data {
            let place = zones.place(NoSide::Data(pointer(&path)));
            zones.read(value, path, place);
        }
        let Zones { without_side, places, .. } = zones;
        Uses { by_requests, by_responses, without_side, places, deep_refs, positions, roots }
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

/// The keywords of the properties that a schema has, in words.
fn keywords_in_words(read_only: bool, write_only: bool) -> Option<&'static str> {
    match (read_only, write_only) {
        (true, true) => Some("\"readOnly\" and \"writeOnly\" properties"),
        (true, false) => Some("\"readOnly\" properties"),
        (false, true) => Some("\"writeOnly\" properties"),
        (false, false) => None,
    }
}

/// A schema in words: a schema of `components.schemas` by its name, and
/// another one by its pointer.
fn schema_in_words(path: &[String]) -> String {
    match path {
        [first, second, name] if first == "components" && second == "schemas" => format!("the schema \"{name}\""),
        path => format!("the schema at \"#{}\"", pointer(path)),
    }
}

/// A reference to a place in a schema that is no component itself: below a
/// component, or at, in or above the schema of a position. A reference is a
/// `$ref`, or a value of a discriminator `mapping` or `defaultMapping`. One
/// result for each such reference whose place has a `readOnly` or a
/// `writeOnly` property, on it or on a schema that it reaches, or is such a
/// property (`skmtc-ref-into-schema-with-forms`). Also one whose place has
/// no such property, when the schema around the place has one, or when the
/// schema with the reference has one that a side which uses it leaves out.
/// No result for a place that is the same for each side in schemas that are
/// the same for each side.
pub fn ref_into_schema_with_forms(doc: &Document) -> Vec<Finding> {
    let uses = Uses::of(doc);
    let is_3_0 = is_3_0(doc);
    let [with_read_only, with_write_only] = with_property_below(doc, uses.deep_refs.iter().map(|deep| deep.holder));
    // A property that the schema with a reference reaches only through such
    // a reference is the case of that reference.
    let deep: HashSet<u32> = uses.deep_refs.iter().map(|deep| deep.reference.schema).filter(|&schema| has_ref(doc, schema)).collect();
    let [origins_with_read_only, origins_with_write_only] = with_property(doc, uses.deep_refs.iter().map(|deep| deep.origin), true, deep);
    let mut found = Vec::new();
    for deep in &uses.deep_refs {
        let keyword = ["readOnly", "writeOnly"].into_iter().find(|keyword| has_flag(doc, is_3_0, deep.reference.target, keyword));
        let of_holder = keywords_in_words(with_read_only.contains(&deep.holder), with_write_only.contains(&deep.holder));
        // The properties of the schema with the reference that a side of it leaves out.
        let (by_request, by_response) = uses.sides(deep.origin);
        let of_origin = keywords_in_words(by_request && origins_with_read_only.contains(&deep.origin), by_response && origins_with_write_only.contains(&deep.origin));
        let in_place = match (keywords_in_words(deep.has.0, deep.has.1), keyword, of_holder, of_origin) {
            (Some(keywords), _, _, _) => InPlace::Properties(keywords),
            (_, Some(keyword), _, _) => InPlace::Keyword(keyword),
            (_, _, Some(keywords), _) => InPlace::Plain(keywords),
            (_, _, _, Some(keywords)) => InPlace::Origin(schema_in_words(&deep.origin_path), keywords),
            _ => continue,
        };
        let holder = schema_in_words(&deep.holder_path);
        let place = match (deep.is_above, deep.reference.target == deep.holder) {
            (true, _) => format!("a place that has {holder}"),
            (false, true) => holder,
            (false, false) => format!("a place in {holder}"),
        };
        let message = ref_into_forms_message(deep.reference.mapping_key, &place, &in_place, !deep.is_above);
        found.push((deep.reference.start, Finding { path: deep.reference.path.clone(), message }));
    }
    in_document_order(found)
}

/// A schema that one side of the operations of `paths` uses, with a
/// property that the side leaves out, and that a place with no side uses
/// too (`skmtc-one-sided-component-used-without-side`). The schema is a
/// schema of `components.schemas`, or the schema of a position that is
/// written in the position. One result for each such schema, with the first
/// such place of the document. A reference to a place in a component is a
/// use by the place that has the reference.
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
        found.push((doc.node(id).start, Finding { path, message: used_without_side_message(&Kept::Component(name), &users, place) }));
    }
    // The schema of a position of one side, with such a property written in it.
    let mut of_positions: Vec<(u32, &Position, Side, &NoSide)> = Vec::new();
    for (&schema, root) in &uses.roots {
        let side = match root.sides {
            (true, false) => Side::Request,
            (false, true) => Side::Response,
            _ => continue,
        };
        if let Some(place) = uses.place_without_side(schema) {
            of_positions.push((schema, &uses.positions[root.position], side, place));
        }
    }
    let [with_read_only, with_write_only] = with_property(doc, of_positions.iter().map(|(schema, ..)| *schema), false, HashSet::new());
    for (schema, position, side, place) in of_positions {
        let has_property = match side {
            Side::Request => with_read_only.contains(&schema),
            Side::Response => with_write_only.contains(&schema),
        };
        if has_property {
            let message = used_without_side_message(&Kept::Position(&position.name), &Users::One(side), place);
            found.push((doc.node(schema).start, Finding { path: position.path.clone(), message }));
        }
    }
    in_document_order(found)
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
/// `each_keyword`: the side reaches a schema in each keyword.
fn for_each_side(doc: &Document, each_keyword: bool, check: impl Fn(u32, &OfSide) -> Vec<(&'static str, String)>) -> Vec<Finding> {
    let positions = positions(doc, false);
    let mut found = Vec::new();
    for side in [Side::Request, Side::Response] {
        let of_side = OfSide { side, keyword: keyword_of(side), is_3_0: is_3_0(doc) };
        let mut reached = Reached { each_keyword, ..Reached::by(doc, side) };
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
    for_each_side(doc, false, |id, side| {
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
    for_each_side(doc, false, |id, side| {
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

/// A schema whose `discriminator` names a property that a schema of
/// `discriminated_schemas` has as `readOnly`, for a request, or as
/// `writeOnly`, for a response (`skmtc-one-sided-discriminator`). The schema
/// is a union, or has no `anyOf` and no `oneOf`: then the property is its
/// own, or that of a component that extends it. No result for the keyword
/// of the other side.
pub fn one_sided_discriminator(doc: &Document) -> Vec<Finding> {
    let extended_by = extended_by(doc);
    for_each_side(doc, true, |id, side| {
        let Some(name) = discriminator_name(doc, id) else { return Vec::new() };
        let is_one_sided = |with_mapped: bool| discriminated_schemas(doc, id, &extended_by, with_mapped).into_iter().filter_map(|schema| property(doc, schema, &name)).any(|value| has_flag(doc, side.is_3_0, value, side.keyword));
        let place = match (is_union(doc, id), is_one_sided(false)) {
            (false, _) if is_one_sided(true) => Discriminated::Schema,
            (true, true) => Discriminated::Union,
            (true, false) if is_one_sided(true) => Discriminated::Mapped,
            _ => return Vec::new(),
        };
        let has_default = super::formats_of(doc).contains(&Format::Oas3_2) && doc.get(id, "discriminator").is_some_and(|discriminator| doc.get(discriminator, "defaultMapping").is_some());
        vec![("discriminator", discriminator_message(&name, side.side, side.is_3_0, has_default, place))]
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
    // and `whole` at a component. The three others are in the tests below.
    #[test]
    fn a_ref_into_a_schema_with_a_property_of_one_side_has_a_result() {
        let found = lint(fixture("3.1.json"));
        let refs: Vec<&str> = found.iter().filter(|(_, rule, _, _)| rule == "skmtc-ref-into-schema-with-forms").map(|(_, _, path, _)| path.rsplit('/').next().unwrap_or_default()).collect();
        assert_eq!(refs, ["not", "below", "inPosition", "belowDeep", "belowObject", "schema", "holder", "name"]);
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
    //
    // In OpenAPI 3.0, which has no webhooks, no operation uses the request
    // body component that has `HookedByRef`. The schemas whose names start
    // with `By` are in the tests below.
    #[test]
    fn a_component_of_one_side_that_a_place_with_no_side_uses_has_a_result() {
        let rule = "skmtc-one-sided-component-used-without-side";
        let found = |version: &str| in_schemas(version, rule).into_iter().filter(|name| !name.starts_with("By")).collect::<Vec<_>>();
        assert_eq!(found("3.0"), ["Parked", "BothParked", "Called", "CalledByParameter", "HookedByRef", "UsedByDeepRef"]);
        for version in ["3.1", "3.2"] {
            assert_eq!(found(version), ["Parked", "BothParked", "Hooked", "Called", "CalledByParameter", "HookedByRef", "UsedByDeepRef"], "{version}");
        }
    }

    /// The sentence of a message of `skmtc-one-sided-component-used-without-side` that names the place with no side.
    fn place_of(version: &str, path: &str) -> String {
        let text = message_of(version, path);
        let (_, rest) = text.split_once(". ").expect("a first sentence");
        rest.split_inclusive(". ").next().unwrap_or_default().trim_end().to_string()
    }

    /// The versions from `first` on.
    fn versions_from(first: &str) -> impl Iterator<Item = &'static str> {
        ["3.0", "3.1", "3.2"].into_iter().filter(move |version| *version >= first)
    }

    // A request uses each schema here, through `NoSideRequest`. One more
    // place uses each, and that place has no side: a component that no
    // operation uses, a header in the `encoding` of a media type, a callback
    // in a callback, a value of `example` and of an extension, and a media
    // type component that a request and a response use. A request reaches
    // `ThroughPattern` through a `patternProperties` (a `not` in 3.0), which
    // is a use by the request.
    #[test]
    fn each_part_of_the_document_that_no_side_reads_is_a_place_with_no_side() {
        let of_component = |bucket: &str, name: &str, schema: &str| (format!("By{schema}"), format!("The component at \"#/components/{bucket}/{name}\" refers to \"By{schema}\" too."), "3.0");
        let places = [
            of_component("requestBodies", "UnusedBody", "UnusedBody"),
            of_component("parameters", "UnusedParameter", "UnusedParameter"),
            of_component("headers", "UnusedHeader", "UnusedHeader"),
            of_component("callbacks", "UnusedCallback", "UnusedCallback"),
            of_component("responses", "UnusedResponse", "UnusedResponse"),
            ("ByUnusedPathItem".to_string(), "The component at \"#/components/pathItems/UnusedPathItem\" refers to \"ByUnusedPathItem\" too.".to_string(), "3.1"),
            ("ByEncodingHeader".to_string(), "The place at \"#/paths/~1no-side/post/requestBody/content/multipart~1form-data/encoding/part/headers/X-Part/schema\" refers to \"ByEncodingHeader\" too.".to_string(), "3.0"),
            ("ByWebhookEncoding".to_string(), "The place at \"#/webhooks/withEncoding\" refers to \"ByWebhookEncoding\" too.".to_string(), "3.1"),
            ("ByCallbackInCallback".to_string(), "The request body of the callback \"inner\" with the media type \"application/json\" uses \"ByCallbackInCallback\" too.".to_string(), "3.0"),
            ("ByExample".to_string(), "The value at \"#/components/schemas/WithExample/example\" has a \"$ref\" to \"ByExample\".".to_string(), "3.0"),
            ("ByExtension".to_string(), "The value at \"#/components/schemas/WithExample/x-origin\" has a \"$ref\" to \"ByExtension\".".to_string(), "3.0"),
            ("ByBothSides".to_string(), "The schema at \"#/components/mediaTypes/OfBothSides/schema\" refers to \"ByBothSides\" too.".to_string(), "3.2"),
        ];
        for (schema, place, first) in &places {
            for version in versions_from(first) {
                assert_eq!(&place_of(version, &format!("components/schemas/{schema}")), place, "{version}");
            }
        }
        for version in versions_from("3.0") {
            let found = in_schemas(version, "skmtc-one-sided-component-used-without-side");
            assert!(!found.contains(&"ThroughPattern".to_string()) && !found.contains(&"NoSideRequest".to_string()), "{version}: {found:?}");
        }
        // Each message says why its place has no side.
        let after_place = |path: &str| message(path).split_once(" too. ").map(|(_, rest)| rest.to_string()).unwrap_or_default();
        assert!(after_place("components/schemas/ByUnusedBody").starts_with("No operation of \"paths\" uses that component, so nothing says whether it is for a request or for a response. The document does not say which properties the object has in that place."));
        assert!(after_place("components/schemas/ByEncodingHeader").starts_with("That place is not the schema of a request body, a response, a parameter or a response header, so nothing says whether it is for a request or for a response."));
        assert!(message("components/schemas/ByExample").contains("That value is data of a schema, and no schema, so nothing says whether it is for a request or for a response."));
        assert!(message_of("3.2", "components/schemas/ByBothSides").contains("A request and a response use that schema, so it is not for one of the two."));
    }

    // A component that no operation uses refers to each schema here in a
    // keyword that is no `properties`: `not`, `patternProperties`,
    // `prefixItems`, `then` and `$defs`. `UnusedUnion` names `ByMapping` only
    // in the `mapping` of its discriminator, and `ByDefaultMapping` only in
    // the `defaultMapping` (OpenAPI 3.2).
    #[test]
    fn a_place_with_no_side_uses_a_schema_in_each_keyword_and_in_a_mapping() {
        let holders = [("ByNot", "UnusedNot", "3.0"), ("ByMapping", "UnusedUnion", "3.0"), ("ByPatternProperties", "UnusedPattern", "3.1"), ("ByPrefixItems", "UnusedTuple", "3.1"), ("ByThen", "UnusedCondition", "3.1"), ("ByDefs", "UnusedDefs", "3.1"), ("ByDefaultMapping", "UnusedUnion", "3.2")];
        for (schema, holder, first) in holders {
            for version in versions_from(first) {
                assert_eq!(place_of(version, &format!("components/schemas/{schema}")), format!("The schema \"{holder}\" refers to \"{schema}\" too."), "{version}");
            }
        }
    }

    // The request body component `SharedInline` has its schema written in
    // it, with a `readOnly` property. An operation uses it, and a callback
    // too. The webhook `wholePath` is a `$ref` to a path item, and the
    // request body of the webhook `bodyOfOperation` is a `$ref` to that of
    // an operation.
    #[test]
    fn the_schema_of_a_position_that_a_place_with_no_side_uses_has_a_result() {
        let sent_by_api = |kind: &str| format!("The API sends the request of a {kind}, and the client receives it. So \"request\" and \"response\" have the opposite direction there, and the specification does not say how \"readOnly\" and \"writeOnly\" apply.");
        let of = |position: &str, place: &str, kind: &str| {
            format!("In the operations of \"paths\" only a request uses the schema of the request body of the operation \"{position}\" with the media type \"application/json\", and it has \"readOnly\" properties. The request body of {place} with the media type \"application/json\" uses this schema too. {} The document does not say which properties the object has in that place. The document is valid. To make each object plain, use a separate schema for the request.", sent_by_api(kind))
        };
        for version in versions_from("3.0") {
            assert_eq!(message_of(version, "components/requestBodies/SharedInline/content/application/json/schema"), of("post /no-side/shared", "the callback \"onShared\"", "callback"), "{version}");
        }
        for version in versions_from("3.1") {
            assert_eq!(message_of(version, "paths//no-side/inline/post/requestBody/content/application/json/schema"), of("post /no-side/inline", "the operation \"post\" of the webhook \"wholePath\"", "webhook"), "{version}");
            assert_eq!(message_of(version, "paths//no-side/inline-body/post/requestBody/content/application/json/schema"), of("post /no-side/inline-body", "the operation \"post\" of the webhook \"bodyOfOperation\"", "webhook"), "{version}");
        }
    }

    // A request has a `not` with a `$ref` to a string in `RefHolder`, which
    // has a `readOnly` property. A value of the `mapping` of
    // `PetByDeepMapping` points at the `readOnly` property of `RefHolder`.
    // `HoldsDeepRef` has a `readOnly` property and a `$ref` to a string in
    // `PlainPlace`, which has no such property: a request uses
    // `HoldsDeepRef`.
    #[test]
    fn a_reference_into_a_schema_is_read_in_each_keyword_and_in_a_mapping() {
        const BY_NAME: &str = "Make the place a schema of \"components.schemas\", and refer to it by its name.";
        for version in versions_from("3.0") {
            assert_eq!(
                message_of(version, "paths//refs/keywords/post/requestBody/content/application/json/schema/not"),
                format!("This \"$ref\" points to a place in the schema \"RefHolder\". The place is the same for a request and for a response, but the schema around it has \"readOnly\" properties. So a tool that reads that schema one way for a request and another way for a response has the place two times, and the \"$ref\" names one place. {BY_NAME}"),
                "{version}"
            );
            assert_eq!(
                message_of(version, "components/schemas/PetByDeepMapping/discriminator/mapping/holder"),
                format!("This \"mapping\" value points to a place in the schema \"RefHolder\", and the place is a \"readOnly\" property. So the schema that the value names has the keyword, and nothing at the value shows that. {BY_NAME}"),
                "{version}"
            );
            assert_eq!(
                message_of(version, "components/schemas/HoldsDeepRef/properties/name"),
                format!("This \"$ref\" points to a place in the schema \"PlainPlace\". The schema with the \"$ref\" is the schema \"HoldsDeepRef\", which has \"readOnly\" properties, on it or on a schema that it refers to. So it can be another object for a request than for a response, and each of the two has this \"$ref\" to a place that has no name of its own. {BY_NAME}"),
                "{version}"
            );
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
    // and the property is its own. `PetParent` has none either, and the
    // property is in `PetChild`, which has `PetParent` in its `allOf`. A
    // value of the `mapping` of `PetByMappingOnly` names a schema that is
    // no member, and that has the property. A member of a member of
    // `PetByUnionInUnion` is a union that has the schema with the property.
    // The property of `PetByWriteOnlyKind` is `writeOnly`, and only a
    // request uses that union.
    #[test]
    fn a_discriminator_property_of_one_side_has_a_result() {
        for version in ["3.0", "3.1", "3.2"] {
            assert_eq!(in_schemas(version, "skmtc-one-sided-discriminator"), ["PetByMappingOnly/discriminator", "PetByUnionInUnion/discriminator", "PetParent/discriminator", "PetByReadOnlyKind/discriminator", "PetBase/discriminator"], "{version}");
        }
        assert!(message("components/schemas/PetByMappingOnly/discriminator").starts_with("The \"discriminator\" of this union names the property \"kind\", and a schema that its \"mapping\" names has \"kind\" as a \"readOnly\" property. "));
        assert!(message("components/schemas/PetByUnionInUnion/discriminator").starts_with(CASE));
        for name in ["PetParent", "PetBase"] {
            assert_eq!(
                message(&format!("components/schemas/{name}/discriminator")),
                "The \"discriminator\" of this schema names the property \"kind\", and this schema, or a schema that a value of it can be, has \"kind\" as a \"readOnly\" property. In OpenAPI 3.1 and later the API manages a \"readOnly\" value, and can ignore it in a request or treat it as an error. But the discriminator property is what says which schema a value is, so a request needs it. Remove \"readOnly\" from the property."
            );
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

    // The callback component `Loop` has an operation whose callback is
    // `Loop` again. The schema `Weird` has a `$ref` to a parameter
    // component, which is a place above the schema of a position.
    #[test]
    fn a_callback_in_itself_ends_and_a_ref_above_the_schema_of_a_position_has_a_result() {
        let source = r##"{"openapi":"3.1.0","info":{"title":"t","version":"1"},"paths":{"/a":{"post":{"parameters":[{"$ref":"#/components/parameters/P"}],"requestBody":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/Record"}}}},"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Weird"}}}}},"callbacks":{"first":{"$ref":"#/components/callbacks/Loop"}}}}},"components":{"parameters":{"P":{"name":"p","in":"query","schema":{"type":"object","properties":{"id":{"type":"string","readOnly":true}}}}},"callbacks":{"Loop":{"{$url}":{"post":{"requestBody":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/Record"}}}},"responses":{"204":{"description":"ok"}},"callbacks":{"again":{"$ref":"#/components/callbacks/Loop"}}}}}},"schemas":{"Record":{"type":"object","properties":{"id":{"type":"string","readOnly":true}}},"Weird":{"type":"object","properties":{"p":{"$ref":"#/components/parameters/P"}}}}}}"##;
        let found = lint(source.to_string());
        let of = |rule: &str| found.iter().filter(|(_, code, _, _)| code == rule).map(|(_, _, path, message)| (path.as_str(), message.as_str())).collect::<Vec<_>>();
        let without_side = of("skmtc-one-sided-component-used-without-side");
        assert_eq!(without_side.iter().map(|(path, _)| *path).collect::<Vec<_>>(), ["components/schemas/Record"]);
        assert!(without_side[0].1.contains("The request body of the callback \"first\" with the media type \"application/json\" uses \"Record\" too."), "{}", without_side[0].1);
        let refs = of("skmtc-ref-into-schema-with-forms");
        assert_eq!(refs.iter().map(|(path, _)| *path).collect::<Vec<_>>(), ["components/schemas/Weird/properties/p"]);
        assert!(refs[0].1.starts_with("This \"$ref\" points to a place that has the schema at \"#/components/parameters/P/schema\". The place has \"readOnly\" properties,") && refs[0].1.contains("Refer to a schema of \"components.schemas\" by its name."), "{}", refs[0].1);
    }

    #[test]
    fn a_media_type_is_text_when_it_is_json_a_form_text_or_xml() {
        let text = ["application/json", "application/json; charset=utf-8", "Application/JSON", "application/vnd.api+json", "application/x-ndjson", "application/jsonl", "application/json-seq", "text/json", "text/plain", "text/*", "text/event-stream", "application/xml", "application/soap+xml", "application/x-www-form-urlencoded"];
        let bytes = ["multipart/form-data", "multipart/mixed", "application/octet-stream", "application/pdf", "application/zip", "application/ubjson", "application/protobuf", "image/png", "image/*", "audio/mpeg", "video/mp4", "application/*", "*/*", "*", ""];
        assert_eq!(text.into_iter().filter(|name| !is_text_media_type(name)).collect::<Vec<_>>(), Vec::<&str>::new());
        assert_eq!(bytes.into_iter().filter(|name| is_text_media_type(name)).collect::<Vec<_>>(), Vec::<&str>::new());
    }
}
