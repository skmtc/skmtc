//! OpenAPI 3.0 to 3.1.
//!
//! The two versions have the same document layout. What changes is the
//! schema: 3.1 uses JSON Schema 2020-12, so `nullable`, the boolean
//! `exclusiveMinimum` and `exclusiveMaximum`, the schema `example`, the
//! formats `byte` and `binary`, and the keywords next to a schema `$ref` get
//! their 3.1 form in every schema of the document. Outside the schemas,
//! `x-webhooks` becomes `webhooks`, and the few things that 3.0 allowed and
//! 3.1 does not (an empty server variable `enum`, `allowEmptyValue` on a
//! header) are removed.
//!
//! Some of these changes move a value to a new place. The step writes down
//! each move and each removal as it makes it, and at the end every local
//! `$ref` follows them, so a reference into a changed schema still resolves.

use skmtc_overlays::value::Value;

use crate::note::Note;
use crate::util;
use crate::version::Version;

/// The walk stops below this many levels of the document. The release build
/// aborts on a stack overflow, so the recursion must have an end.
const MAX_DEPTH: usize = 1024;

/// How many `$ref`s in a row the step follows to find a schema, so that a
/// cycle of refs cannot keep it busy.
const MAX_HOPS: usize = 32;

/// Keywords that only describe a schema. They change nothing about which
/// values the schema accepts, so they can stay next to a `$ref`, and they
/// stay on the outside when a nullable schema becomes `anyOf`, where tools
/// read them for the property itself.
const ANNOTATIONS: [&str; 11] = [
    "title",
    "description",
    "default",
    "example",
    "examples",
    "readOnly",
    "writeOnly",
    "deprecated",
    "externalDocs",
    "xml",
    "$comment",
];

pub fn convert(document: &mut Value, notes: &mut Vec<Note>) {
    util::remove(document, "swagger");
    util::remove(document, "openapi");
    let Value::Object(members) = document else {
        return;
    };
    members.insert(0, ("openapi".into(), util::string(Version::V3_1.text())));

    let mut changes = Vec::new();

    // `x-webhooks` is the name that 3.0 documents use for what 3.1 has as
    // `webhooks`. A document that has the two keeps the two.
    let webhooks_are_object = matches!(document.get("x-webhooks"), Some(Value::Object(_)));
    if webhooks_are_object && document.get("webhooks").is_none() && util::rename(document, "x-webhooks", "webhooks") {
        notes.push(Note::info("#/webhooks", "`x-webhooks` is now `webhooks`, which OpenAPI 3.1 has for it."));
        changes.push(Change::Moved { from: "#/x-webhooks".into(), to: "#/webhooks".into() });
    }

    // The parts of a multipart body are read from the schemas as 3.0 wrote
    // them, and the walk changes the schemas as it goes. So it gets a copy.
    let schemas = document.get("components").and_then(|components| components.get("schemas")).cloned().unwrap_or(Value::Null);

    let mut walk = Walk { notes, pointer: String::from("#"), stopped: false, changes, schemas };
    walk.list(document, "servers", 0, Walk::server);
    walk.map(document, "paths", 0, true, Walk::path_item);
    // `webhooks` is a plain map of names, so an `x-` key is a webhook there.
    walk.map(document, "webhooks", 0, false, Walk::path_item);
    walk.key(document, "components", 0, Walk::components);

    let Walk { notes, changes, .. } = walk;
    follow_changes(document, &changes, notes);
}

/// A place of the document that the step moved or removed. The step keeps
/// them in the order it makes them, because a later change can be inside a
/// place that an earlier change moved: a reference follows them one by one.
enum Change {
    /// What was at `from`, and below it, is now at `to`.
    Moved { from: String, to: String },
    /// The nullable schema at `at` is now `{anyOf: [<its keywords>, {type:
    /// null}]}`. Its members named in `kept` (as pointer parts) stay at
    /// `at`. The others are now below `at/anyOf/0`.
    Wrapped { at: String, kept: Vec<String> },
    /// What was at this pointer is gone.
    Removed(String),
}

/// The rest of `reference` after `pointer`, when `reference` points at
/// `pointer` or below it.
fn below<'r>(reference: &'r str, pointer: &str) -> Option<&'r str> {
    let rest = reference.strip_prefix(pointer)?;
    (rest.is_empty() || rest.starts_with('/')).then_some(rest)
}

/// Where a reference points after the changes.
enum Followed {
    Same,
    Moved(String),
    /// The place it points at was removed, at this pointer.
    Gone(String),
}

/// Where a reference points after the changes. A reference can write the
/// characters of its pointer as `%` escapes, such as `A%20B` for `A B`, so
/// it is read with the escapes decoded. A moved reference that had escapes
/// gets them again.
fn follow(reference: &str, changes: &[Change]) -> Followed {
    if !reference.contains('%') {
        return follow_pointer(reference, changes);
    }
    let Some(decoded) = percent_decode(reference) else {
        return Followed::Same;
    };
    match follow_pointer(&decoded, changes) {
        Followed::Moved(moved) => Followed::Moved(percent_encode(&moved)),
        other => other,
    }
}

/// `text` with each `%XX` escape decoded. `None` for an escape that is not
/// two hex digits, or bytes that are not UTF-8.
fn percent_decode(text: &str) -> Option<String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while let Some(&byte) = bytes.get(at) {
        if byte == b'%' {
            let hex = std::str::from_utf8(bytes.get(at + 1..at + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            at += 3;
        } else {
            out.push(byte);
            at += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// `text` with each character that a URI fragment cannot have as it is
/// written as a `%XX` escape (RFC 3986 section 3.5).
fn percent_encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for (index, character) in text.char_indices() {
        // The `#` that starts the fragment stays.
        let allowed = character.is_ascii_alphanumeric() || "-._~!$&'()*+,;=:@/?".contains(character) || (index == 0 && character == '#');
        if allowed {
            out.push(character);
        } else {
            let mut buffer = [0; 4];
            for byte in character.encode_utf8(&mut buffer).bytes() {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
    }
    out
}

fn follow_pointer(reference: &str, changes: &[Change]) -> Followed {
    let mut moved: Option<String> = None;
    for change in changes {
        let text = moved.as_deref().unwrap_or(reference);
        let next = match change {
            Change::Moved { from, to } => below(text, from).map(|rest| format!("{to}{rest}")),
            Change::Wrapped { at, kept } => below(text, at).and_then(|rest| {
                // A reference to the schema itself now gets the nullable
                // schema, which is what it got in 3.0.
                let part = rest.strip_prefix('/')?.split('/').next()?;
                (!kept.iter().any(|name| name == part)).then(|| format!("{at}/anyOf/0{rest}"))
            }),
            Change::Removed(at) => {
                if below(text, at).is_some() {
                    return Followed::Gone(at.clone());
                }
                None
            }
        };
        if let Some(next) = next {
            moved = Some(next);
        }
    }
    match moved {
        Some(text) => Followed::Moved(text),
        None => Followed::Same,
    }
}

/// What the keys of an object are, for `follow_changes`.
#[derive(Clone, Copy)]
enum Place {
    /// A map of names, such as `properties` or `responses`: no key is a
    /// keyword here, so a key `default` or `$ref` is a name.
    Names,
    /// The `mapping` of a discriminator: each value can be a reference.
    Mapping,
    /// Any other object: its keys are keywords and `x-` extensions.
    Plain,
    /// A value that is data, such as an example. The spec does not read a
    /// `$ref` in it, but most tools that resolve refs do, so a `$ref` that
    /// resolved in the source must resolve in the output too. No other key
    /// is a keyword here.
    Data,
}

/// Keys that hold data and not parts of the document. `examples` is data in
/// a schema, where it is a list, and a map of Example Objects elsewhere.
const DATA_KEYS: [&str; 6] = ["example", "examples", "default", "enum", "const", "value"];

/// Keys whose object is a map of names that the author chose.
const NAME_MAPS: [&str; 18] = [
    "paths",
    "webhooks",
    "schemas",
    "parameters",
    "headers",
    "requestBodies",
    "responses",
    "callbacks",
    "links",
    "securitySchemes",
    "pathItems",
    "examples",
    "properties",
    "patternProperties",
    "$defs",
    "content",
    "encoding",
    "variables",
];

/// Points each local reference of the document at the place that the
/// changes moved its target to. References in `x-` extensions follow too:
/// they point into the same document. So do `$ref`s in data such as an
/// example (see `Place::Data`). A reference to a removed place stays,
/// with a note. The walk has its own stack, so a deep document cannot
/// overflow the stack of the program.
fn follow_changes(document: &mut Value, changes: &[Change], notes: &mut Vec<Note>) {
    if changes.is_empty() {
        return;
    }
    let mut stack = vec![(document, Place::Plain, String::from("#"))];
    while let Some((value, place, pointer)) = stack.pop() {
        match value {
            Value::Array(items) => {
                let next = if matches!(place, Place::Data) { Place::Data } else { Place::Plain };
                for (index, item) in items.iter_mut().enumerate() {
                    stack.push((item, next, format!("{pointer}/{index}")));
                }
            }
            Value::Object(members) => {
                for (name, child) in members.iter_mut() {
                    let key = &**name;
                    let child_pointer = util::child_pointer(&pointer, key);
                    let next = match place {
                        Place::Data if key == "$ref" => {
                            follow_reference(child, &child_pointer, changes, notes);
                            continue;
                        }
                        Place::Data => Place::Data,
                        Place::Names => Place::Plain,
                        Place::Mapping => {
                            follow_reference(child, &child_pointer, changes, notes);
                            continue;
                        }
                        Place::Plain if key == "$ref" || key == "operationRef" => {
                            follow_reference(child, &child_pointer, changes, notes);
                            continue;
                        }
                        Place::Plain if key == "examples" && matches!(child, Value::Object(_)) => Place::Names,
                        Place::Plain if DATA_KEYS.contains(&key) => Place::Data,
                        Place::Plain if key == "mapping" => Place::Mapping,
                        Place::Plain if NAME_MAPS.contains(&key) => Place::Names,
                        Place::Plain => Place::Plain,
                    };
                    stack.push((child, next, child_pointer));
                }
            }
            _ => {}
        }
    }
}

fn follow_reference(value: &mut Value, pointer: &str, changes: &[Change], notes: &mut Vec<Note>) {
    let Value::String(text) = value else {
        return;
    };
    match follow(text, changes) {
        Followed::Same => {}
        Followed::Moved(moved) => *text = moved.into(),
        Followed::Gone(at) => notes.push(Note::warning(
            pointer,
            format!("This reference points to `{text}`, but the conversion to 3.1 removed `{at}`. It does not resolve now."),
        )),
    }
}

/// A visit of one value of the document, at a depth.
type Visit<'a> = fn(&mut Walk<'a>, &mut Value, usize);

/// Goes to every schema of the document, and to the other objects that the
/// step changes. It follows the layout of the document, and does not look
/// for keywords in other places: an `example` of a parameter and a property
/// with the name `nullable` are not schema keywords.
struct Walk<'a> {
    notes: &'a mut Vec<Note>,
    /// The JSON pointer of the value that the walk is at.
    pointer: String,
    /// The depth limit was reached, and its note is written.
    stopped: bool,
    /// The places moved or removed so far, in order.
    changes: Vec<Change>,
    /// `#/components/schemas` as the source has it.
    schemas: Value,
}

impl<'a> Walk<'a> {
    /// Adds a part to the pointer. Returns the length to go back to.
    fn enter(&mut self, part: &str) -> usize {
        let mark = self.pointer.len();
        self.pointer.push('/');
        for character in part.chars() {
            match character {
                '~' => self.pointer.push_str("~0"),
                '/' => self.pointer.push_str("~1"),
                other => self.pointer.push(other),
            }
        }
        mark
    }

    /// The pointer of the member `key` of the value that the walk is at.
    fn here(&self, key: &str) -> String {
        util::child_pointer(&self.pointer, key)
    }

    /// Says if the walk can go to `depth`. The first time it cannot, it
    /// writes a note.
    fn can_go(&mut self, depth: usize) -> bool {
        if depth <= MAX_DEPTH {
            return true;
        }
        if !self.stopped {
            self.stopped = true;
            self.notes.push(Note::warning(
                self.pointer.clone(),
                format!("The document is more than {MAX_DEPTH} levels deep here. The schemas below this place are not converted."),
            ));
        }
        false
    }

    /// Visits the member `key` of `value`.
    fn key(&mut self, value: &mut Value, key: &str, depth: usize, visit: Visit<'a>) {
        let Some(child) = util::get_mut(value, key) else {
            return;
        };
        if !self.can_go(depth + 1) {
            return;
        }
        let mark = self.enter(key);
        visit(self, child, depth + 1);
        self.pointer.truncate(mark);
    }

    /// Visits each value of the object at `key` of `value`. With
    /// `skip_extensions`, the `x-` members of that object are not visited:
    /// they are extensions there, and not names.
    fn map(&mut self, value: &mut Value, key: &str, depth: usize, skip_extensions: bool, visit: Visit<'a>) {
        let Some(Value::Object(members)) = util::get_mut(value, key) else {
            return;
        };
        if !self.can_go(depth + 2) {
            return;
        }
        let mark = self.enter(key);
        for (name, child) in members.iter_mut() {
            if skip_extensions && name.starts_with("x-") {
                continue;
            }
            let inner = self.enter(name);
            visit(self, child, depth + 2);
            self.pointer.truncate(inner);
        }
        self.pointer.truncate(mark);
    }

    /// Visits each item of the array at `key` of `value`.
    fn list(&mut self, value: &mut Value, key: &str, depth: usize, visit: Visit<'a>) {
        let Some(Value::Array(items)) = util::get_mut(value, key) else {
            return;
        };
        if !self.can_go(depth + 2) {
            return;
        }
        let mark = self.enter(key);
        for (index, child) in items.iter_mut().enumerate() {
            let inner = self.enter(&index.to_string());
            visit(self, child, depth + 2);
            self.pointer.truncate(inner);
        }
        self.pointer.truncate(mark);
    }

    fn components(&mut self, value: &mut Value, depth: usize) {
        self.map(value, "schemas", depth, false, Walk::schema);
        self.map(value, "parameters", depth, false, Walk::parameter);
        self.map(value, "headers", depth, false, Walk::header);
        self.map(value, "requestBodies", depth, false, Walk::request_body);
        self.map(value, "responses", depth, false, Walk::response);
        self.map(value, "callbacks", depth, false, Walk::callback);
        self.map(value, "examples", depth, false, Walk::reference);
        self.map(value, "links", depth, false, Walk::link);
        self.map(value, "securitySchemes", depth, false, Walk::reference);
        // 3.0 has no `pathItems`. A document that has them gets them converted.
        self.map(value, "pathItems", depth, false, Walk::path_item);
    }

    fn path_item(&mut self, value: &mut Value, depth: usize) {
        self.list(value, "servers", depth, Walk::server);
        self.list(value, "parameters", depth, Walk::parameter);
        for method in util::METHODS {
            self.key(value, method, depth, Walk::operation);
        }
    }

    fn operation(&mut self, value: &mut Value, depth: usize) {
        self.list(value, "servers", depth, Walk::server);
        self.list(value, "parameters", depth, Walk::parameter);
        self.key(value, "requestBody", depth, Walk::request_body);
        self.map(value, "responses", depth, true, Walk::response);
        self.map(value, "callbacks", depth, false, Walk::callback);
    }

    /// A Callback Object: a Path Item for each expression.
    fn callback(&mut self, value: &mut Value, depth: usize) {
        if self.reference_object(value) {
            return;
        }
        let Value::Object(members) = value else {
            return;
        };
        if !self.can_go(depth + 1) {
            return;
        }
        for (name, child) in members.iter_mut() {
            if name.starts_with("x-") {
                continue;
            }
            let mark = self.enter(name);
            self.path_item(child, depth + 1);
            self.pointer.truncate(mark);
        }
    }

    fn response(&mut self, value: &mut Value, depth: usize) {
        self.reference_object(value);
        self.map(value, "headers", depth, false, Walk::header);
        self.content(value, depth);
        self.map(value, "links", depth, false, Walk::link);
    }

    fn request_body(&mut self, value: &mut Value, depth: usize) {
        self.reference_object(value);
        self.content(value, depth);
    }

    fn parameter(&mut self, value: &mut Value, depth: usize) {
        if !self.reference_object(value) && matches!(util::str_at(value, "in"), Some(place) if place != "query") {
            self.only_for_query(value);
        }
        self.parameter_schemas(value, depth);
    }

    /// A Header Object is a Parameter Object with no `name` and no `in`.
    fn header(&mut self, value: &mut Value, depth: usize) {
        if !self.reference_object(value) {
            self.only_for_query(value);
        }
        self.parameter_schemas(value, depth);
    }

    /// The parts of a Parameter Object or a Header Object that the step
    /// changes: the two keep them in the same places.
    fn parameter_schemas(&mut self, value: &mut Value, depth: usize) {
        self.key(value, "schema", depth, Walk::schema);
        self.content(value, depth);
        self.map(value, "examples", depth, false, Walk::reference);
    }

    fn link(&mut self, value: &mut Value, depth: usize) {
        self.reference_object(value);
        self.key(value, "server", depth, Walk::server);
    }

    /// An object that can be a Reference Object and has no other part to
    /// convert, such as an Example Object.
    fn reference(&mut self, value: &mut Value, _depth: usize) {
        self.reference_object(value);
    }

    /// 3.0 ignores every key next to the `$ref` of a Reference Object. 3.1
    /// reads `summary` and `description` there, in place of the ones of the
    /// object it refers to. So the two become extensions, which keep what
    /// they said and change nothing. Returns whether `value` has a `$ref`.
    fn reference_object(&mut self, value: &mut Value) -> bool {
        if value.get("$ref").is_none() {
            return false;
        }
        for key in ["summary", "description"] {
            if value.get(key).is_none() {
                continue;
            }
            let extension = format!("x-{key}");
            let says = format!("OpenAPI 3.0 ignores the `{key}` next to a `$ref`, and 3.1 reads it in place of the one of the object it refers to.");
            if value.get(&extension).is_none() {
                util::rename(value, key, &extension);
                self.changes.push(Change::Moved { from: self.here(key), to: self.here(&extension) });
                self.notes.push(Note::info(self.pointer.clone(), format!("{says} It is kept as `{extension}`.")));
            } else {
                util::remove(value, key);
                self.changes.push(Change::Removed(self.here(key)));
                self.notes.push(Note::info(self.pointer.clone(), format!("{says} It is removed, because `{extension}` is there already.")));
            }
        }
        true
    }

    /// `allowEmptyValue` and `allowReserved` apply only to query parameters,
    /// so they did nothing in other places in 3.0. 3.1 does not allow them
    /// there.
    fn only_for_query(&mut self, value: &mut Value) {
        for key in ["allowEmptyValue", "allowReserved"] {
            if util::remove(value, key).is_some() {
                self.changes.push(Change::Removed(self.here(key)));
                self.notes.push(Note::info(
                    self.pointer.clone(),
                    format!("`{key}` applies only to query parameters, so it had no effect here. OpenAPI 3.1 does not allow it here, so it is removed."),
                ));
            }
        }
    }

    fn server(&mut self, value: &mut Value, depth: usize) {
        self.map(value, "variables", depth, false, Walk::server_variable);
    }

    /// 3.0 says that the `enum` of a server variable SHOULD NOT be empty, and
    /// 3.1 says that it MUST NOT, and that the `default` MUST be one of its
    /// values.
    fn server_variable(&mut self, value: &mut Value, _depth: usize) {
        let default = value.get("default").cloned();
        let Some(Value::Array(values)) = util::get_mut(value, "enum") else {
            return;
        };
        if values.is_empty() {
            util::remove(value, "enum");
            self.changes.push(Change::Removed(self.here("enum")));
            self.notes.push(Note::info(
                self.pointer.clone(),
                "The `enum` is empty, so it listed no value the variable could take. OpenAPI 3.1 does not allow an empty `enum`, so it is removed.",
            ));
            return;
        }
        if let Some(default) = default
            && !values.contains(&default)
        {
            values.push(default);
            self.notes.push(Note::info(
                self.pointer.clone(),
                "The `default` is not one of the `enum` values. OpenAPI 3.1 requires it to be, so it is added to the `enum`.",
            ));
        }
    }

    /// The `content` of a parameter, a header, a request body or a response.
    fn content(&mut self, value: &mut Value, depth: usize) {
        if let Some(Value::Object(media_types)) = util::get_mut(value, "content") {
            let content = self.here("content");
            for (name, media) in media_types.iter_mut() {
                if name.to_ascii_lowercase().starts_with("multipart/") {
                    self.part_types(media, &util::child_pointer(&content, name));
                }
            }
        }
        self.map(value, "content", depth, false, Walk::media_type);
    }

    /// A part of a multipart body gets a default media type from its schema.
    /// For a `byte` string 3.0 gives `text/plain`, and 3.1 gives
    /// `application/octet-stream` to the `contentEncoding` it becomes. So the
    /// part gets the type of 3.0 in its `encoding`. A `binary` part gets one
    /// too, so that it does not depend on how a reader of 3.1 reads
    /// `contentMediaType`.
    fn part_types(&mut self, media: &mut Value, pointer: &str) {
        let Some(schema) = media.get("schema") else {
            return;
        };
        let parts = binary_parts(schema, &self.schemas);
        if parts.is_empty() {
            return;
        }
        if media.get("encoding").is_none() {
            util::set(media, "encoding", Value::Object(Vec::new()));
        }
        let Some(Value::Object(encoding)) = util::get_mut(media, "encoding") else {
            return;
        };
        for (part, content_type) in parts {
            let content_type_value = util::string(content_type);
            match encoding.iter_mut().find(|(name, _)| *name == part) {
                None => encoding.push((part.clone(), util::object(vec![("contentType", content_type_value)]))),
                Some((_, entry)) if matches!(entry, Value::Object(_)) && entry.get("contentType").is_none() => {
                    util::set(entry, "contentType", content_type_value);
                }
                Some(_) => continue,
            }
            self.notes.push(Note::info(
                pointer,
                format!("The part `{part}` gets `contentType: {content_type}` in `encoding`, the default that OpenAPI 3.0 gave it. In 3.1 its default would follow from the keyword that its `format` becomes."),
            ));
        }
    }

    fn media_type(&mut self, value: &mut Value, depth: usize) {
        self.map(value, "examples", depth, false, Walk::reference);
        self.key(value, "schema", depth, Walk::schema);
        self.map(value, "encoding", depth, false, Walk::encoding);
    }

    fn encoding(&mut self, value: &mut Value, depth: usize) {
        self.map(value, "headers", depth, false, Walk::header);
    }

    /// Converts a schema, and first the schemas in it.
    fn schema(&mut self, value: &mut Value, depth: usize) {
        if !matches!(value, Value::Object(_)) {
            return;
        }
        // Before the schemas in it: the keywords next to a `$ref` had no
        // effect in 3.0, so they stay as they were, as extensions.
        // The schemas in them are converted too: a `$ref` to one of them
        // follows it to its `x-` name, and must get a 3.1 schema there.
        let moved = self.ref_siblings(value);
        let named = |key: &str| if moved.iter().any(|name| name == key) { format!("x-{key}") } else { key.to_string() };

        self.map(value, &named("properties"), depth, false, Walk::schema);
        for key in ["items", "additionalProperties", "not"] {
            self.key(value, &named(key), depth, Walk::schema);
        }
        for key in ["allOf", "oneOf", "anyOf"] {
            self.list(value, &named(key), depth, Walk::schema);
        }

        self.exclusive_bound(value, "exclusiveMinimum", "minimum");
        self.exclusive_bound(value, "exclusiveMaximum", "maximum");
        self.example(value);
        self.binary_format(value);
        self.nullable(value);
    }

    /// In 3.0 a schema with a `$ref` is a Reference Object, and the keywords
    /// next to the `$ref` are ignored. In 3.1 `$ref` is one keyword of the
    /// schema, and the others apply too: `{$ref: A, type: string}` would
    /// accept no value when A is an object. So each keyword that limits the
    /// values becomes an `x-` extension. Annotations stay, because they do
    /// not limit the values. `nullable` stays too, because the step reads it
    /// as allowing `null` (see `nullable`). Returns the keywords that are
    /// now extensions.
    fn ref_siblings(&mut self, schema: &mut Value) -> Vec<String> {
        let mut renamed = Vec::new();
        if schema.get("$ref").is_none() {
            return renamed;
        }
        let Some(members) = util::members_mut(schema) else {
            return renamed;
        };
        let mut kept = Vec::new();
        let mut removed = Vec::new();
        let mut at = 0;
        while let Some((name, _)) = members.get(at) {
            let name = name.to_string();
            if name == "$ref" || name == "nullable" || name.starts_with("x-") || ANNOTATIONS.contains(&name.as_str()) {
                at += 1;
                continue;
            }
            let extension = format!("x-{name}");
            if members.iter().any(|(other, _)| **other == *extension) {
                members.remove(at);
                self.changes.push(Change::Removed(self.here(&name)));
                removed.push(format!("`{name}`"));
            } else {
                if let Some((slot, _)) = members.get_mut(at) {
                    *slot = extension.as_str().into();
                }
                self.changes.push(Change::Moved { from: self.here(&name), to: self.here(&extension) });
                kept.push(format!("`{name}` as `{extension}`"));
                renamed.push(name);
                at += 1;
            }
        }
        if kept.is_empty() && removed.is_empty() {
            return renamed;
        }
        let mut message = String::from(
            "OpenAPI 3.0 ignores the keywords next to a `$ref`, and 3.1 applies them. So that the schema still means only the `$ref`, they do not stay keywords.",
        );
        if !kept.is_empty() {
            message.push_str(&format!(" Kept as extensions: {}.", kept.join(", ")));
        }
        if !removed.is_empty() {
            message.push_str(&format!(" Removed, because their `x-` name is taken: {}.", removed.join(", ")));
        }
        self.notes.push(Note::warning(self.pointer.clone(), message));
        renamed
    }

    /// In 3.0 `exclusiveMinimum: true` changes what `minimum` means. In 3.1
    /// `exclusiveMinimum` is the bound itself. The same for the maximum.
    fn exclusive_bound(&mut self, schema: &mut Value, exclusive: &str, bound: &str) {
        match schema.get(exclusive) {
            // `false` is the default of 3.0, and 3.1 has no boolean here.
            Some(Value::Bool(false)) => {
                util::remove(schema, exclusive);
                self.changes.push(Change::Removed(self.here(exclusive)));
            }
            Some(Value::Bool(true)) => {
                util::remove(schema, exclusive);
                self.changes.push(Change::Removed(self.here(exclusive)));
                match schema.get(bound) {
                    Some(Value::Number(_)) => {
                        if let Some(number) = util::remove(schema, bound) {
                            util::set(schema, exclusive, number);
                            self.changes.push(Change::Moved { from: self.here(bound), to: self.here(exclusive) });
                        }
                    }
                    // There is no bound to make exclusive, so the keyword
                    // did nothing in 3.0.
                    None => self.notes.push(Note::info(
                        self.pointer.clone(),
                        format!("`{exclusive}: true` had no `{bound}` to apply to. It is removed."),
                    )),
                    // A bound that is not a number cannot become the bound
                    // of 3.1, so the exclusive meaning is lost.
                    Some(_) => self.notes.push(Note::warning(
                        self.pointer.clone(),
                        format!("`{bound}` is not a number, so `{exclusive}: true` cannot become the bound in its place. `{exclusive}` is removed, and `{bound}` stays as it is."),
                    )),
                }
            }
            _ => {}
        }
    }

    /// `example: value` becomes `examples: [value]`, in the same place. 3.1
    /// still reads `example`, so a schema that has `examples` too keeps the
    /// two.
    fn example(&mut self, schema: &mut Value) {
        if schema.get("examples").is_some() {
            return;
        }
        let Some(members) = util::members_mut(schema) else {
            return;
        };
        if let Some((name, value)) = members.iter_mut().find(|(name, _)| &**name == "example") {
            *name = "examples".into();
            let old = std::mem::replace(value, Value::Null);
            *value = Value::Array(vec![old]);
            self.changes.push(Change::Moved { from: self.here("example"), to: format!("{}/0", self.here("examples")) });
        }
    }

    /// The formats of 3.0 for bytes become the JSON Schema keywords for them:
    /// `byte` is `contentEncoding: base64`, and `binary` is
    /// `contentMediaType: application/octet-stream`.
    fn binary_format(&mut self, schema: &mut Value) {
        let Some((keyword, text, _)) = binary_keyword(schema) else {
            return;
        };
        util::rename(schema, "format", keyword);
        util::set(schema, keyword, util::string(text));
        // The value is a new one, so a reference to the old one has nothing
        // to point at.
        self.changes.push(Change::Removed(self.here("format")));
    }

    /// 3.1 has no `nullable`: `null` is one of the types.
    ///
    /// OpenAPI 3.0.0 to 3.0.2 do not say clearly what `nullable: true` does
    /// next to other keywords, and 3.0.3 reads it in a strict way: it adds
    /// `null` to `type` only, so a schema with no `type`, an `enum` without
    /// `null` or an `allOf` can still reject `null`. Most documents and tools
    /// read it as "`null` is allowed", which is what authors mean. The step
    /// reads it that way everywhere, and writes a note where the strict
    /// reading differs.
    fn nullable(&mut self, schema: &mut Value) {
        match schema.get("nullable") {
            // `false` is the default of 3.0.
            Some(Value::Bool(false)) => {
                util::remove(schema, "nullable");
                self.changes.push(Change::Removed(self.here("nullable")));
                return;
            }
            Some(Value::Bool(true)) => {
                util::remove(schema, "nullable");
                self.changes.push(Change::Removed(self.here("nullable")));
            }
            _ => return,
        }

        // The schemas that these keywords refer to apply next to `type`, and
        // they can reject `null`. So `null` becomes a choice next to the
        // whole schema.
        if ["$ref", "allOf", "oneOf", "anyOf"].iter().any(|key| schema.get(key).is_some()) {
            self.wrap_nullable(schema);
            return;
        }

        // An enum allows only its values, so `null` must be one of them.
        if let Some(Value::Array(values)) = util::get_mut(schema, "enum")
            && !values.contains(&Value::Null)
        {
            values.push(Value::Null);
            self.notes.push(Note::info(
                self.pointer.clone(),
                "`nullable: true` is read as allowing `null`, so `null` is added to the `enum`. In the strict reading of OpenAPI 3.0.3, an `enum` without `null` rejects it.",
            ));
        }

        // A schema with no type allows `null` already.
        match util::get_mut(schema, "type") {
            Some(Value::String(name)) if &**name != "null" => {
                let name = std::mem::take(name);
                util::set(schema, "type", Value::Array(vec![Value::String(name), util::string("null")]));
            }
            Some(Value::Array(names)) if !names.iter().any(|name| util::as_str(name) == Some("null")) => {
                names.push(util::string("null"));
            }
            _ => {}
        }
    }

    /// `{allOf: [...], readOnly: true}` becomes `{anyOf: [{allOf: [...]},
    /// {type: null}], readOnly: true}`. Annotations and extensions stay
    /// outside, where tools read them for the property: in an `anyOf` branch
    /// they would apply only when that branch matches.
    fn wrap_nullable(&mut self, schema: &mut Value) {
        let Some(members) = util::members_mut(schema) else {
            return;
        };
        let mut outer = Vec::new();
        let mut inner = Vec::new();
        let mut kept = Vec::new();
        // `anyOf` takes the place of the first keyword that moves into it.
        let mut slot = None;
        for (name, value) in std::mem::take(members) {
            if name.starts_with("x-") || ANNOTATIONS.contains(&&*name) {
                kept.push(util::pointer_part(&name));
                outer.push((name, value));
            } else {
                slot.get_or_insert(outer.len());
                inner.push((name, value));
            }
        }
        let null = util::object(vec![("type", util::string("null"))]);
        let at = slot.unwrap_or(outer.len()).min(outer.len());
        outer.insert(at, ("anyOf".into(), Value::Array(vec![Value::Object(inner), null])));
        *members = outer;
        self.changes.push(Change::Wrapped { at: self.pointer.clone(), kept });
        self.notes.push(Note::info(
            self.pointer.clone(),
            "`nullable: true` is read as allowing `null`. Next to `$ref`, `allOf`, `oneOf` or `anyOf`, `null` in `type` would not be enough, so the schema is now `anyOf` with `{\"type\": \"null\"}`. In the strict reading of OpenAPI 3.0.3, those keywords could still reject `null`.",
        ));
    }
}

/// What a 3.0 `byte` or `binary` string becomes in 3.1: the keyword and its
/// value, and the media type that a multipart part of it had by default in
/// 3.0. `None` for any other schema, and for a schema that has the keyword
/// already, which keeps what it says.
fn binary_keyword(schema: &Value) -> Option<(&'static str, &'static str, &'static str)> {
    let is_string = match schema.get("type") {
        // Many documents give the format with no type.
        None => true,
        Some(Value::String(name)) => &**name == "string",
        Some(Value::Array(names)) => names.iter().any(|name| util::as_str(name) == Some("string")),
        Some(_) => false,
    };
    if !is_string {
        return None;
    }
    let found = match util::str_at(schema, "format") {
        Some("byte" | "base64") => ("contentEncoding", "base64", "text/plain"),
        Some("binary") => ("contentMediaType", "application/octet-stream", "application/octet-stream"),
        _ => return None,
    };
    schema.get(found.0).is_none().then_some(found)
}

/// The properties of a multipart body schema that are 3.0 `byte` or
/// `binary` strings, each with the media type its part had by default in
/// 3.0. It reads the properties of the schema and of the schemas in its
/// `allOf`, and follows `$ref`s into `#/components/schemas`.
fn binary_parts(schema: &Value, schemas: &Value) -> Vec<(Box<str>, &'static str)> {
    let mut parts: Vec<(Box<str>, &'static str)> = Vec::new();
    let Some(body) = resolve(schema, schemas) else {
        return parts;
    };
    let mut objects = vec![body];
    if let Some(Value::Array(all_of)) = body.get("allOf") {
        objects.extend(all_of.iter().filter_map(|item| resolve(item, schemas)));
    }
    for object in objects {
        let Some(Value::Object(properties)) = object.get("properties") else {
            continue;
        };
        for (name, property) in properties {
            if parts.iter().any(|(known, _)| known == name) {
                continue;
            }
            // 3.0 gives an array part the default type of its items.
            let part = resolve(property, schemas).and_then(|part| match (part.get("type"), part.get("items")) {
                (Some(Value::String(name)), Some(items)) if &**name == "array" => resolve(items, schemas),
                (None, Some(items)) => resolve(items, schemas),
                _ => Some(part),
            });
            if let Some((_, _, part_type)) = part.and_then(binary_keyword) {
                parts.push((name.clone(), part_type));
            }
        }
    }
    parts
}

/// The schema that `schema` is, after its `$ref`s into
/// `#/components/schemas`. In 3.0 the keywords next to a `$ref` are ignored,
/// so only the `$ref` counts. `None` for a ref to another place, a ref that
/// does not resolve, and a chain of more than `MAX_HOPS` refs.
fn resolve<'v>(schema: &'v Value, schemas: &'v Value) -> Option<&'v Value> {
    let mut at = schema;
    for _ in 0..MAX_HOPS {
        let Some(reference) = util::str_at(at, "$ref") else {
            return Some(at);
        };
        let path = reference.strip_prefix("#/components/schemas/")?;
        let mut next = schemas;
        for part in path.split('/') {
            let part = part.replace("~1", "/").replace("~0", "~");
            next = match next {
                Value::Array(items) => items.get(part.parse::<usize>().ok()?)?,
                _ => next.get(&part)?,
            };
        }
        at = next;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::note::Level;

    fn parse(json: &str) -> Value {
        Value::parse(json.to_string()).unwrap()
    }

    fn run(json: &str) -> (String, Vec<Note>) {
        let mut document = parse(json);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);
        (document.to_json(0), notes)
    }

    /// Converts `input` and compares with `expected`. Returns the notes.
    fn check(input: &str, expected: &str) -> Vec<Note> {
        let (output, notes) = run(input);
        assert_eq!(output, parse(expected).to_json(0));
        notes
    }

    /// Converts a document that has `input` as its one schema, and compares
    /// that schema with `expected`. Returns the notes.
    fn check_schema(input: &str, expected: &str) -> Vec<Note> {
        check(
            &format!(r#"{{"openapi":"3.0.3","components":{{"schemas":{{"S":{input}}}}}}}"#),
            &format!(r#"{{"openapi":"3.1.2","components":{{"schemas":{{"S":{expected}}}}}}}"#),
        )
    }

    /// The levels of `notes`, in order.
    fn levels(notes: &[Note]) -> Vec<Level> {
        notes.iter().map(|note| note.level).collect()
    }

    #[test]
    fn sets_the_version_as_the_first_key() {
        let notes = check(
            r#"{"info":{"title":"T","version":"1"},"openapi":"3.0.3","paths":{}}"#,
            r#"{"openapi":"3.1.2","info":{"title":"T","version":"1"},"paths":{}}"#,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn a_document_with_nothing_to_convert_changes_only_its_version() {
        let rest = r##""info":{"title":"T","version":"1","license":{"name":"MIT"}},"x-root":{"nullable":true},"servers":[{"url":"https://{env}.x.com","variables":{"env":{"default":"prod","enum":["prod","dev"]}}}],"paths":{"/pets":{"x-path":{"example":1},"get":{"parameters":[{"name":"limit","in":"query","example":5,"allowEmptyValue":true,"allowReserved":true,"schema":{"type":"integer","minimum":1}}],"responses":{"200":{"description":"ok","content":{"application/json":{"example":{"nullable":true},"schema":{"$ref":"#/components/schemas/Pet","description":"A pet","readOnly":true,"example":{"name":"a"}}}}}}}}},"components":{"schemas":{"Pet":{"type":"object","required":["name"],"properties":{"name":{"type":"string"},"nullable":{"type":"boolean"},"example":{"type":"string"}}}}}}"##;
        let expected = rest.replace(r#""example":{"name":"a"}"#, r#""examples":[{"name":"a"}]"#);
        let notes = check(&format!(r#"{{"openapi":"3.0.3",{rest}"#), &format!(r#"{{"openapi":"3.1.2",{expected}"#));
        assert!(notes.is_empty());
    }

    #[test]
    fn nullable_adds_null_to_the_type() {
        let notes = check_schema(r#"{"type":"string","nullable":true,"maxLength":3}"#, r#"{"type":["string","null"],"maxLength":3}"#);
        assert!(notes.is_empty());
    }

    #[test]
    fn nullable_false_is_removed() {
        check_schema(r#"{"type":"string","nullable":false}"#, r#"{"type":"string"}"#);
        check_schema(r##"{"nullable":false,"$ref":"#/components/schemas/A"}"##, r##"{"$ref":"#/components/schemas/A"}"##);
    }

    #[test]
    fn nullable_adds_null_to_the_enum_with_a_note() {
        check_schema(r#"{"type":"string","enum":["a","b"],"nullable":true}"#, r#"{"type":["string","null"],"enum":["a","b",null]}"#);
        check_schema(r#"{"type":"string","enum":["a",null],"nullable":true}"#, r#"{"type":["string","null"],"enum":["a",null]}"#);
        check_schema(r#"{"enum":[1,2],"nullable":true}"#, r#"{"enum":[1,2,null]}"#);
    }

    /// Regression: the step read `nullable` as "null is allowed" for an
    /// `enum` with no note, which a strict reader of 3.0.3 does not.
    #[test]
    fn a_nullable_enum_says_which_reading_it_follows() {
        let notes = check(
            r#"{"openapi":"3.0.3","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"E":{"enum":["a","b"],"nullable":true},"F":{"type":"string","enum":["a","b"],"nullable":true}}}}"#,
            r#"{"openapi":"3.1.2","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"E":{"enum":["a","b",null]},"F":{"type":["string","null"],"enum":["a","b",null]}}}}"#,
        );
        assert_eq!(levels(&notes), vec![Level::Info, Level::Info]);
        assert_eq!(notes[0].pointer, "#/components/schemas/E");
        assert_eq!(notes[1].pointer, "#/components/schemas/F");
        assert!(notes[0].message.contains("strict reading of OpenAPI 3.0.3"));
        // An enum that lists `null` already needs no note.
        let notes = check_schema(r#"{"type":"string","enum":["a",null],"nullable":true}"#, r#"{"type":["string","null"],"enum":["a",null]}"#);
        assert!(notes.is_empty());
    }

    #[test]
    fn nullable_with_no_type_and_nothing_referred_to_is_removed() {
        check_schema(r#"{"nullable":true,"description":"Any value"}"#, r#"{"description":"Any value"}"#);
    }

    #[test]
    fn nullable_with_a_ref_or_a_composition_becomes_any_of() {
        let notes = check_schema(
            r##"{"$ref":"#/components/schemas/A","nullable":true}"##,
            r##"{"anyOf":[{"$ref":"#/components/schemas/A"},{"type":"null"}]}"##,
        );
        assert_eq!(levels(&notes), vec![Level::Info]);
        check_schema(
            r##"{"description":"d","allOf":[{"$ref":"#/components/schemas/A"}],"nullable":true}"##,
            r##"{"description":"d","anyOf":[{"allOf":[{"$ref":"#/components/schemas/A"}]},{"type":"null"}]}"##,
        );
        check_schema(
            r#"{"nullable":true,"oneOf":[{"type":"string"},{"type":"integer"}]}"#,
            r#"{"anyOf":[{"oneOf":[{"type":"string"},{"type":"integer"}]},{"type":"null"}]}"#,
        );
        check_schema(
            r#"{"anyOf":[{"type":"string","nullable":true}],"nullable":true}"#,
            r#"{"anyOf":[{"anyOf":[{"type":["string","null"]}]},{"type":"null"}]}"#,
        );
    }

    /// Regression: with a `type`, the step put `null` in `type` only, and the
    /// `allOf` or `$ref` next to it still rejected `null`.
    #[test]
    fn nullable_with_a_type_and_a_composition_becomes_any_of() {
        let notes = check(
            r##"{"openapi":"3.0.3","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"type":"object"},"B":{"type":"object","nullable":true,"allOf":[{"$ref":"#/components/schemas/A"}]},"C":{"nullable":true,"allOf":[{"$ref":"#/components/schemas/A"}]},"D":{"$ref":"#/components/schemas/A","type":"object","nullable":true}}}}"##,
            r##"{"openapi":"3.1.2","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"type":"object"},"B":{"anyOf":[{"type":"object","allOf":[{"$ref":"#/components/schemas/A"}]},{"type":"null"}]},"C":{"anyOf":[{"allOf":[{"$ref":"#/components/schemas/A"}]},{"type":"null"}]},"D":{"anyOf":[{"$ref":"#/components/schemas/A"},{"type":"null"}],"x-type":"object"}}}}"##,
        );
        // One for each wrap, and one warning for the `type` next to the `$ref` of D.
        assert_eq!(levels(&notes), vec![Level::Info, Level::Info, Level::Warning, Level::Info]);
    }

    /// Regression: the annotations moved into the first `anyOf` branch, where
    /// `default: null` sat in a schema that rejects `null`, and tools no
    /// longer saw `readOnly` on the property.
    #[test]
    fn a_nullable_wrap_keeps_annotations_outside() {
        check_schema(
            r##"{"type":"object","properties":{"a":{"allOf":[{"$ref":"#/components/schemas/A"}],"readOnly":true,"default":null,"nullable":true,"description":"d","example":{"k":1},"x-order":2,"discriminator":{"propertyName":"k"}}}}"##,
            r##"{"type":"object","properties":{"a":{"anyOf":[{"allOf":[{"$ref":"#/components/schemas/A"}],"discriminator":{"propertyName":"k"}},{"type":"null"}],"readOnly":true,"default":null,"description":"d","examples":[{"k":1}],"x-order":2}}}"##,
        );
    }

    #[test]
    fn nullable_with_a_type_that_has_null_already_is_removed() {
        check_schema(r#"{"type":["string","null"],"nullable":true}"#, r#"{"type":["string","null"]}"#);
        check_schema(r#"{"type":["string","integer"],"nullable":true}"#, r#"{"type":["string","integer","null"]}"#);
        check_schema(r#"{"type":"null","nullable":true}"#, r#"{"type":"null"}"#);
    }

    /// Regression: the keywords next to a schema `$ref` had no effect in 3.0
    /// and stayed as keywords, which 3.1 applies.
    #[test]
    fn keywords_next_to_a_schema_ref_become_extensions() {
        let notes = check(
            r##"{"openapi":"3.0.3","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"Id":{"type":"string"},"Owner":{"type":"object","properties":{"id":{"$ref":"#/components/schemas/Id","type":"integer","maxLength":0,"description":"d"}}},"B":{"$ref":"#/components/schemas/Id","required":["x"],"properties":{"x":{"type":"string","nullable":true}}}}}}"##,
            r##"{"openapi":"3.1.2","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"Id":{"type":"string"},"Owner":{"type":"object","properties":{"id":{"$ref":"#/components/schemas/Id","x-type":"integer","x-maxLength":0,"description":"d"}}},"B":{"$ref":"#/components/schemas/Id","x-required":["x"],"x-properties":{"x":{"type":["string","null"]}}}}}}"##,
        );
        assert_eq!(levels(&notes), vec![Level::Warning, Level::Warning]);
        assert_eq!(notes[0].pointer, "#/components/schemas/Owner/properties/id");
        assert!(notes[0].message.contains("`type` as `x-type`, `maxLength` as `x-maxLength`"));

        // An `x-` name that is taken leaves the keyword nowhere to go.
        let notes = check_schema(
            r##"{"$ref":"#/components/schemas/A","type":"string","x-type":"mine"}"##,
            r##"{"$ref":"#/components/schemas/A","x-type":"mine"}"##,
        );
        assert!(notes[0].message.contains("Removed, because their `x-` name is taken: `type`."));
    }

    #[test]
    fn exclusive_true_becomes_the_bound() {
        let notes = check_schema(
            r#"{"type":"number","minimum":0,"exclusiveMinimum":true,"maximum":1.50,"exclusiveMaximum":true}"#,
            r#"{"type":"number","exclusiveMinimum":0,"exclusiveMaximum":1.50}"#,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn exclusive_false_is_removed() {
        let notes = check_schema(
            r#"{"type":"integer","minimum":1,"exclusiveMinimum":false,"exclusiveMaximum":false,"maximum":9}"#,
            r#"{"type":"integer","minimum":1,"maximum":9}"#,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn exclusive_true_with_no_bound_is_removed_with_a_note() {
        let notes = check_schema(r#"{"type":"integer","exclusiveMaximum":true}"#, r#"{"type":"integer"}"#);
        assert_eq!(
            notes,
            vec![Note::info("#/components/schemas/S", "`exclusiveMaximum: true` had no `maximum` to apply to. It is removed.")]
        );
    }

    /// Regression: a bound that is not a number got the note that there was
    /// no bound.
    #[test]
    fn exclusive_true_with_a_bound_that_is_not_a_number_says_so() {
        let notes = check_schema(r#"{"type":"integer","minimum":"1","exclusiveMinimum":true}"#, r#"{"type":"integer","minimum":"1"}"#);
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/components/schemas/S",
                "`minimum` is not a number, so `exclusiveMinimum: true` cannot become the bound in its place. `exclusiveMinimum` is removed, and `minimum` stays as it is."
            )]
        );
    }

    #[test]
    fn an_exclusive_bound_that_is_a_number_already_does_not_change() {
        check_schema(r#"{"exclusiveMinimum":3,"minimum":1}"#, r#"{"exclusiveMinimum":3,"minimum":1}"#);
    }

    #[test]
    fn example_becomes_examples() {
        check_schema(r#"{"type":"string","example":"a","maxLength":3}"#, r#"{"type":"string","examples":["a"],"maxLength":3}"#);
        check_schema(r#"{"example":{"nullable":true,"example":1}}"#, r#"{"examples":[{"nullable":true,"example":1}]}"#);
        check_schema(r#"{"example":null}"#, r#"{"examples":[null]}"#);
        check_schema(r#"{"example":[1,2]}"#, r#"{"examples":[[1,2]]}"#);
    }

    #[test]
    fn example_stays_when_the_schema_has_examples() {
        check_schema(r#"{"example":"a","examples":["b"]}"#, r#"{"example":"a","examples":["b"]}"#);
    }

    #[test]
    fn byte_and_binary_formats_become_content_keywords() {
        check_schema(r#"{"type":"string","format":"byte","description":"d"}"#, r#"{"type":"string","contentEncoding":"base64","description":"d"}"#);
        check_schema(r#"{"type":"string","format":"base64"}"#, r#"{"type":"string","contentEncoding":"base64"}"#);
        check_schema(r#"{"type":"string","format":"binary"}"#, r#"{"type":"string","contentMediaType":"application/octet-stream"}"#);
        check_schema(r#"{"format":"binary"}"#, r#"{"contentMediaType":"application/octet-stream"}"#);
        check_schema(
            r#"{"type":"string","format":"byte","nullable":true}"#,
            r#"{"type":["string","null"],"contentEncoding":"base64"}"#,
        );
    }

    #[test]
    fn other_formats_and_other_types_keep_their_format() {
        check_schema(r#"{"type":"string","format":"date-time"}"#, r#"{"type":"string","format":"date-time"}"#);
        check_schema(r#"{"type":"integer","format":"binary"}"#, r#"{"type":"integer","format":"binary"}"#);
        check_schema(
            r#"{"type":"string","format":"binary","contentMediaType":"image/png"}"#,
            r#"{"type":"string","format":"binary","contentMediaType":"image/png"}"#,
        );
    }

    /// Regression: a `byte` part of a multipart body was `text/plain` in 3.0
    /// and became `application/octet-stream` by default in 3.1.
    #[test]
    fn multipart_byte_and_binary_parts_keep_their_content_type() {
        let notes = check(
            r##"{"openapi":"3.0.3","paths":{"/u":{"post":{"requestBody":{"content":{"multipart/form-data":{"schema":{"type":"object","properties":{"sig":{"type":"string","format":"byte"},"file":{"$ref":"#/components/schemas/File"},"text":{"type":"string"},"set":{"type":"string","format":"byte"}},"allOf":[{"$ref":"#/components/schemas/More"}]},"encoding":{"set":{"contentType":"image/png"}}},"application/x-www-form-urlencoded":{"schema":{"type":"object","properties":{"sig":{"type":"string","format":"byte"}}}}}}}}},"components":{"schemas":{"File":{"type":"string","format":"binary"},"More":{"properties":{"more":{"format":"byte"}}}}}}"##,
            r##"{"openapi":"3.1.2","paths":{"/u":{"post":{"requestBody":{"content":{"multipart/form-data":{"schema":{"type":"object","properties":{"sig":{"type":"string","contentEncoding":"base64"},"file":{"$ref":"#/components/schemas/File"},"text":{"type":"string"},"set":{"type":"string","contentEncoding":"base64"}},"allOf":[{"$ref":"#/components/schemas/More"}]},"encoding":{"set":{"contentType":"image/png"},"sig":{"contentType":"text/plain"},"file":{"contentType":"application/octet-stream"},"more":{"contentType":"text/plain"}}},"application/x-www-form-urlencoded":{"schema":{"type":"object","properties":{"sig":{"type":"string","contentEncoding":"base64"}}}}}}}}},"components":{"schemas":{"File":{"type":"string","contentMediaType":"application/octet-stream"},"More":{"properties":{"more":{"contentEncoding":"base64"}}}}}}"##,
        );
        assert_eq!(levels(&notes), vec![Level::Info; 3]);
        assert_eq!(notes[0].pointer, "#/paths/~1u/post/requestBody/content/multipart~1form-data");
    }

    #[test]
    fn converts_the_schemas_in_a_schema() {
        check_schema(
            r#"{"type":"object","properties":{"nullable":{"type":"string","nullable":true},"example":{"type":"integer","example":1},"x-p":{"type":"string","nullable":true}},"additionalProperties":{"type":"string","nullable":true},"items":{"type":"number","minimum":1,"exclusiveMinimum":true},"not":{"type":"string","format":"byte"},"allOf":[{"type":"string","nullable":true}],"oneOf":[{"example":"a"}],"anyOf":[{"type":"array","items":{"type":"string","nullable":true}}]}"#,
            r#"{"type":"object","properties":{"nullable":{"type":["string","null"]},"example":{"type":"integer","examples":[1]},"x-p":{"type":["string","null"]}},"additionalProperties":{"type":["string","null"]},"items":{"type":"number","exclusiveMinimum":1},"not":{"type":"string","contentEncoding":"base64"},"allOf":[{"type":["string","null"]}],"oneOf":[{"examples":["a"]}],"anyOf":[{"type":"array","items":{"type":["string","null"]}}]}"#,
        );
    }

    #[test]
    fn does_not_read_values_as_schemas() {
        check_schema(
            r#"{"default":{"nullable":true,"type":"string"},"enum":[{"example":1}],"x-extra":{"type":"string","nullable":true},"additionalProperties":false,"discriminator":{"propertyName":"kind","mapping":{"a":"A"}}}"#,
            r#"{"default":{"nullable":true,"type":"string"},"enum":[{"example":1}],"x-extra":{"type":"string","nullable":true},"additionalProperties":false,"discriminator":{"propertyName":"kind","mapping":{"a":"A"}}}"#,
        );
    }

    #[test]
    fn converts_the_schemas_of_paths_and_operations() {
        let n = r#"{"type":"string","nullable":true}"#;
        let c = r#"{"type":["string","null"]}"#;
        let document = |version: &str, s: &str| {
            format!(
                r#"{{"openapi":"{version}","paths":{{"/pets":{{"parameters":[{{"name":"a","in":"query","schema":{s}}},{{"name":"b","in":"query","content":{{"application/json":{{"schema":{s}}}}}}}],"post":{{"parameters":[{{"name":"c","in":"header","schema":{s},"example":"kept"}}],"requestBody":{{"content":{{"multipart/form-data":{{"schema":{s},"encoding":{{"file":{{"headers":{{"X-H":{{"schema":{s}}}}}}}}}}}}}}},"responses":{{"200":{{"description":"ok","headers":{{"X-R":{{"schema":{s}}}}},"content":{{"application/json":{{"schema":{s},"example":{{"nullable":true}}}}}}}},"default":{{"description":"no","content":{{"text/plain":{{"schema":{s}}}}}}}}},"callbacks":{{"onEvent":{{"{{$request.body#/url}}":{{"post":{{"requestBody":{{"content":{{"application/json":{{"schema":{s}}}}}}},"responses":{{"200":{{"description":"ok"}}}}}}}}}}}}}},"get":{{"responses":{{"200":{{"description":"ok","content":{{"application/json":{{"schema":{s}}}}}}}}}}}}}}}}}"#
            )
        };
        let notes = check(&document("3.0.0", n), &document("3.1.2", c));
        assert!(notes.is_empty());
    }

    #[test]
    fn converts_the_schemas_of_components() {
        let n = r#"{"type":"integer","maximum":5,"exclusiveMaximum":true}"#;
        let c = r#"{"type":"integer","exclusiveMaximum":5}"#;
        let document = |version: &str, s: &str| {
            format!(
                r#"{{"openapi":"{version}","components":{{"schemas":{{"x-A":{s}}},"parameters":{{"P":{{"name":"p","in":"query","schema":{s}}}}},"headers":{{"H":{{"schema":{s}}},"H2":{{"content":{{"text/plain":{{"schema":{s}}}}}}}}},"requestBodies":{{"B":{{"content":{{"application/json":{{"schema":{s}}}}}}}}},"responses":{{"R":{{"description":"r","headers":{{"X":{{"schema":{s}}}}},"content":{{"application/json":{{"schema":{s}}}}}}}}},"callbacks":{{"C":{{"{{$url}}":{{"parameters":[{{"name":"q","in":"query","schema":{s}}}],"put":{{"responses":{{"200":{{"description":"ok","content":{{"application/json":{{"schema":{s}}}}}}}}}}}}}}}}},"pathItems":{{"I":{{"get":{{"parameters":[{{"name":"q","in":"query","schema":{s}}}]}}}}}}}}}}"#
            )
        };
        let notes = check(&document("3.0.3", n), &document("3.1.2", c));
        assert!(notes.is_empty());
    }

    #[test]
    fn x_webhooks_become_webhooks() {
        let notes = check(
            r#"{"openapi":"3.0.3","info":{},"x-webhooks":{"newPet":{"post":{"requestBody":{"content":{"application/json":{"schema":{"type":"string","nullable":true}}}}}}},"paths":{}}"#,
            r#"{"openapi":"3.1.2","info":{},"webhooks":{"newPet":{"post":{"requestBody":{"content":{"application/json":{"schema":{"type":["string","null"]}}}}}}},"paths":{}}"#,
        );
        assert_eq!(notes, vec![Note::info("#/webhooks", "`x-webhooks` is now `webhooks`, which OpenAPI 3.1 has for it.")]);
        assert_eq!(notes[0].level, Level::Info);
    }

    #[test]
    fn x_webhooks_stay_when_they_cannot_move() {
        let notes = check(
            r#"{"openapi":"3.0.3","x-webhooks":{"a":{}},"webhooks":{"b":{}}}"#,
            r#"{"openapi":"3.1.2","x-webhooks":{"a":{}},"webhooks":{"b":{}}}"#,
        );
        assert!(notes.is_empty());
        let notes = check(r#"{"openapi":"3.0.3","x-webhooks":"none"}"#, r#"{"openapi":"3.1.2","x-webhooks":"none"}"#);
        assert!(notes.is_empty());
    }

    #[test]
    fn refs_to_x_webhooks_follow_the_move() {
        let notes = check(
            r##"{"openapi":"3.0.3","x-webhooks":{"a":{"$ref":"#/x-webhooks/b"},"b":{}},"paths":{"/p":{"$ref":"#/x-webhooks/a","x-ext":{"$ref":"#/x-webhooks/a"},"get":{"responses":{"200":{"description":"d","content":{"a/b":{"example":{"$ref":"#/x-webhooks/a"}}}}}}}},"components":{"schemas":{"x-S":{"$ref":"#/x-webhooks"},"T":{"properties":{"x-p":{"$ref":"#/x-webhooks/a"},"default":{"$ref":"#/x-webhooks-other/a"}},"default":{"$ref":"#/x-webhooks/a"}}}}}"##,
            r##"{"openapi":"3.1.2","webhooks":{"a":{"$ref":"#/webhooks/b"},"b":{}},"paths":{"/p":{"$ref":"#/webhooks/a","x-ext":{"$ref":"#/webhooks/a"},"get":{"responses":{"200":{"description":"d","content":{"a/b":{"example":{"$ref":"#/webhooks/a"}}}}}}}},"components":{"schemas":{"x-S":{"$ref":"#/webhooks"},"T":{"properties":{"x-p":{"$ref":"#/webhooks/a"},"default":{"$ref":"#/x-webhooks-other/a"}},"default":{"$ref":"#/webhooks/a"}}}}}"##,
        );
        assert_eq!(notes.len(), 1);
        // With no move, the refs stay.
        let rest = r##""x-webhooks":{"a":{}},"webhooks":{"b":{"$ref":"#/x-webhooks/a"}}}"##;
        check(&format!(r#"{{"openapi":"3.0.3",{rest}"#), &format!(r#"{{"openapi":"3.1.2",{rest}"#));
    }

    /// Regression: a nullable wrap moved the schema below `anyOf/0`, and a
    /// ref into it no longer resolved.
    #[test]
    fn refs_into_a_wrapped_schema_follow_it() {
        let notes = check(
            r##"{"openapi":"3.0.3","paths":{},"components":{"schemas":{"A":{"type":"object","properties":{"b":{"nullable":true,"description":"d","allOf":[{"type":"object","properties":{"c":{"type":"string"},"d":{"allOf":[{"type":"string"}],"nullable":true}}}]}}},"B":{"$ref":"#/components/schemas/A/properties/b/allOf/0/properties/c"},"C":{"$ref":"#/components/schemas/A/properties/b"},"D":{"$ref":"#/components/schemas/A/properties/b/description"},"E":{"$ref":"#/components/schemas/A/properties/b/allOf/0/properties/d/allOf/0"},"F":{"type":"object","x-link":{"$ref":"#/components/schemas/A/properties/b/allOf/0"},"discriminator":{"propertyName":"k","mapping":{"c":"#/components/schemas/A/properties/b/allOf/0","n":"Name"}}}}}}"##,
            r##"{"openapi":"3.1.2","paths":{},"components":{"schemas":{"A":{"type":"object","properties":{"b":{"description":"d","anyOf":[{"allOf":[{"type":"object","properties":{"c":{"type":"string"},"d":{"anyOf":[{"allOf":[{"type":"string"}]},{"type":"null"}]}}}]},{"type":"null"}]}}},"B":{"$ref":"#/components/schemas/A/properties/b/anyOf/0/allOf/0/properties/c"},"C":{"$ref":"#/components/schemas/A/properties/b"},"D":{"$ref":"#/components/schemas/A/properties/b/description"},"E":{"$ref":"#/components/schemas/A/properties/b/anyOf/0/allOf/0/properties/d/anyOf/0/allOf/0"},"F":{"type":"object","x-link":{"$ref":"#/components/schemas/A/properties/b/anyOf/0/allOf/0"},"discriminator":{"propertyName":"k","mapping":{"c":"#/components/schemas/A/properties/b/anyOf/0/allOf/0","n":"Name"}}}}}}"##,
        );
        assert_eq!(levels(&notes), vec![Level::Info, Level::Info]);
    }

    /// Regression: renamed and removed keywords left refs to them broken.
    #[test]
    fn refs_into_renamed_keywords_follow_them() {
        let notes = check(
            r##"{"openapi":"3.0.3","paths":{},"components":{"schemas":{"A":{"type":"string","example":"x","format":"byte"},"N":{"type":"number","minimum":1,"exclusiveMinimum":true},"R":{"$ref":"#/components/schemas/A","maxLength":3}},"examples":{"E":{"$ref":"#/components/schemas/A/example"},"F":{"$ref":"#/components/schemas/N/minimum"},"G":{"$ref":"#/components/schemas/A/format"},"H":{"$ref":"#/components/schemas/R/maxLength"}}}}"##,
            r##"{"openapi":"3.1.2","paths":{},"components":{"schemas":{"A":{"type":"string","examples":["x"],"contentEncoding":"base64"},"N":{"type":"number","exclusiveMinimum":1},"R":{"$ref":"#/components/schemas/A","x-maxLength":3}},"examples":{"E":{"$ref":"#/components/schemas/A/examples/0"},"F":{"$ref":"#/components/schemas/N/exclusiveMinimum"},"G":{"$ref":"#/components/schemas/A/format"},"H":{"$ref":"#/components/schemas/R/x-maxLength"}}}}"##,
        );
        // The warning for R, and one for the ref to the old `format`, which
        // has no new place.
        assert_eq!(levels(&notes), vec![Level::Warning, Level::Warning]);
        assert_eq!(notes[1].pointer, "#/components/examples/G/$ref");
    }

    /// Regression: a `$ref` in an example pointed at a schema `example`
    /// that became `examples`, and tools that resolve refs in data failed on
    /// it (seen in a real document).
    #[test]
    fn refs_in_data_follow_the_changes() {
        let notes = check(
            r##"{"openapi":"3.0.3","paths":{},"components":{"parameters":{"P":{"name":"p","in":"header","schema":{"type":"string","example":"x"}}},"schemas":{"B":{"type":"object","properties":{"id":{"type":"string","example":{"$ref":"#/components/parameters/P/schema/example"}},"e":{"enum":[{"$ref":"#/components/parameters/P/schema/example"}],"default":[{"$ref":"#/x"}]}}}}}}"##,
            r##"{"openapi":"3.1.2","paths":{},"components":{"parameters":{"P":{"name":"p","in":"header","schema":{"type":"string","examples":["x"]}}},"schemas":{"B":{"type":"object","properties":{"id":{"type":"string","examples":[{"$ref":"#/components/parameters/P/schema/examples/0"}]},"e":{"enum":[{"$ref":"#/components/parameters/P/schema/examples/0"}],"default":[{"$ref":"#/x"}]}}}}}}"##,
        );
        assert!(notes.is_empty());
    }

    /// Regression: a ref that writes its pointer with `%` escapes did not
    /// follow a wrap, and no longer resolved.
    #[test]
    fn percent_escaped_refs_follow_the_changes() {
        let notes = check(
            r##"{"openapi":"3.0.3","paths":{},"components":{"schemas":{"A B":{"nullable":true,"allOf":[{"type":"string"}]},"C":{"$ref":"#/components/schemas/A%20B/allOf/0"},"D":{"$ref":"#/components/schemas/A%20B"},"E":{"$ref":"#/components/schemas/A%2"}}}}"##,
            r##"{"openapi":"3.1.2","paths":{},"components":{"schemas":{"A B":{"anyOf":[{"allOf":[{"type":"string"}]},{"type":"null"}]},"C":{"$ref":"#/components/schemas/A%20B/anyOf/0/allOf/0"},"D":{"$ref":"#/components/schemas/A%20B"},"E":{"$ref":"#/components/schemas/A%2"}}}}"##,
        );
        assert_eq!(levels(&notes), vec![Level::Info]);
        assert_eq!(percent_decode("%C3%A9%7B"), Some("é{".to_string()));
        assert_eq!(percent_encode("#/a b/é{x}~0"), "#/a%20b/%C3%A9%7Bx%7D~0");
    }

    /// Regression: a ref into a keyword next to a `$ref` follows it to its
    /// `x-` name, and found a schema that was still in its 3.0 form there.
    #[test]
    fn schemas_in_keywords_next_to_a_ref_are_converted() {
        check(
            r##"{"openapi":"3.0.3","paths":{},"components":{"schemas":{"A":{"type":"object"},"B":{"$ref":"#/components/schemas/A","properties":{"x":{"type":"string","nullable":true}},"items":{"allOf":[{"type":"string"}],"nullable":true}},"C":{"$ref":"#/components/schemas/B/properties/x"},"D":{"$ref":"#/components/schemas/B/items/allOf/0"}}}}"##,
            r##"{"openapi":"3.1.2","paths":{},"components":{"schemas":{"A":{"type":"object"},"B":{"$ref":"#/components/schemas/A","x-properties":{"x":{"type":["string","null"]}},"x-items":{"anyOf":[{"allOf":[{"type":"string"}]},{"type":"null"}]}},"C":{"$ref":"#/components/schemas/B/x-properties/x"},"D":{"$ref":"#/components/schemas/B/x-items/anyOf/0/allOf/0"}}}}"##,
        );
    }

    /// Regression: an array of `byte` strings in a multipart body was a
    /// `text/plain` part in 3.0, which takes the type of its items, and got
    /// no `encoding`.
    #[test]
    fn multipart_array_parts_keep_the_content_type_of_their_items() {
        let notes = check(
            r##"{"openapi":"3.0.3","paths":{"/u":{"post":{"requestBody":{"content":{"multipart/form-data":{"schema":{"properties":{"sigs":{"type":"array","items":{"type":"string","format":"byte"}},"files":{"items":{"$ref":"#/components/schemas/F"}},"ids":{"type":"array","items":{"type":"string"}}}}}}}}}},"components":{"schemas":{"F":{"type":"string","format":"binary"}}}}"##,
            r##"{"openapi":"3.1.2","paths":{"/u":{"post":{"requestBody":{"content":{"multipart/form-data":{"schema":{"properties":{"sigs":{"type":"array","items":{"type":"string","contentEncoding":"base64"}},"files":{"items":{"$ref":"#/components/schemas/F"}},"ids":{"type":"array","items":{"type":"string"}}}},"encoding":{"sigs":{"contentType":"text/plain"},"files":{"contentType":"application/octet-stream"}}}}}}}},"components":{"schemas":{"F":{"type":"string","contentMediaType":"application/octet-stream"}}}}"##,
        );
        assert_eq!(levels(&notes), vec![Level::Info; 2]);
    }

    /// Regression: `description` next to the `$ref` of a parameter did
    /// nothing in 3.0, and replaces the one of the parameter in 3.1.
    #[test]
    fn summary_and_description_next_to_a_ref_become_extensions() {
        let notes = check(
            r##"{"openapi":"3.0.3","paths":{"/a":{"get":{"parameters":[{"$ref":"#/components/parameters/P","description":"ignored in 3.0"}],"requestBody":{"$ref":"#/components/requestBodies/B","summary":"s"},"responses":{"200":{"$ref":"#/components/responses/R","description":"d","x-description":"mine"}}}}},"components":{"parameters":{"P":{"name":"p","in":"query","description":"real","schema":{"type":"string"}}},"examples":{"E":{"$ref":"#/components/examples/F","summary":"s"}},"links":{"L":{"$ref":"#/components/links/M","description":"d"}},"securitySchemes":{"S":{"$ref":"#/components/securitySchemes/T","description":"d"}},"headers":{"H":{"$ref":"#/components/headers/I","description":"d"}},"callbacks":{"C":{"$ref":"#/components/callbacks/D","description":"d"}}}}"##,
            r##"{"openapi":"3.1.2","paths":{"/a":{"get":{"parameters":[{"$ref":"#/components/parameters/P","x-description":"ignored in 3.0"}],"requestBody":{"$ref":"#/components/requestBodies/B","x-summary":"s"},"responses":{"200":{"$ref":"#/components/responses/R","x-description":"mine"}}}}},"components":{"parameters":{"P":{"name":"p","in":"query","description":"real","schema":{"type":"string"}}},"examples":{"E":{"$ref":"#/components/examples/F","x-summary":"s"}},"links":{"L":{"$ref":"#/components/links/M","x-description":"d"}},"securitySchemes":{"S":{"$ref":"#/components/securitySchemes/T","x-description":"d"}},"headers":{"H":{"$ref":"#/components/headers/I","x-description":"d"}},"callbacks":{"C":{"$ref":"#/components/callbacks/D","x-description":"d"}}}}"##,
        );
        assert_eq!(levels(&notes), vec![Level::Info; 8]);
        assert_eq!(notes[0].pointer, "#/paths/~1a/get/parameters/0");
        assert!(notes[2].message.contains("It is removed, because `x-description` is there already."));
    }

    /// Regression: `allowEmptyValue` and `allowReserved` stayed on header and
    /// path parameters and on Header Objects, which 3.1 does not allow.
    #[test]
    fn query_only_fields_are_removed_elsewhere() {
        let notes = check(
            r#"{"openapi":"3.0.3","paths":{"/a/{id}":{"parameters":[{"name":"id","in":"path","required":true,"schema":{"type":"string"},"allowEmptyValue":false,"allowReserved":false}],"get":{"parameters":[{"name":"X","in":"header","schema":{"type":"string"},"allowEmptyValue":false},{"name":"q","in":"query","schema":{"type":"string"},"allowEmptyValue":true,"allowReserved":true}],"responses":{"200":{"description":"ok","headers":{"Y":{"schema":{"type":"string"},"allowEmptyValue":true}}}}}}},"components":{"headers":{"H":{"schema":{"type":"string"},"allowReserved":true}}}}"#,
            r#"{"openapi":"3.1.2","paths":{"/a/{id}":{"parameters":[{"name":"id","in":"path","required":true,"schema":{"type":"string"}}],"get":{"parameters":[{"name":"X","in":"header","schema":{"type":"string"}},{"name":"q","in":"query","schema":{"type":"string"},"allowEmptyValue":true,"allowReserved":true}],"responses":{"200":{"description":"ok","headers":{"Y":{"schema":{"type":"string"}}}}}}}},"components":{"headers":{"H":{"schema":{"type":"string"}}}}}"#,
        );
        assert_eq!(levels(&notes), vec![Level::Info; 5]);
        assert_eq!(notes[2].pointer, "#/paths/~1a~1{id}/get/parameters/0");
    }

    /// Regression: an empty server variable `enum`, and a `default` that is
    /// not in the `enum`, are allowed in 3.0 and not in 3.1.
    #[test]
    fn server_variables_get_a_valid_enum() {
        let server = |variables: &str| format!(r#"{{"url":"https://{{env}}.x.com","variables":{variables}}}"#);
        let input = server(r#"{"env":{"default":"prod","enum":[]},"v":{"default":"v1","enum":["v2"]},"p":{"default":"8080","enum":["8080"]}}"#);
        let output = server(r#"{"env":{"default":"prod"},"v":{"default":"v1","enum":["v2","v1"]},"p":{"default":"8080","enum":["8080"]}}"#);
        let notes = check(
            &format!(r#"{{"openapi":"3.0.3","servers":[{input}],"paths":{{"/a":{{"servers":[{input}],"get":{{"servers":[{input}],"responses":{{"200":{{"description":"ok","links":{{"l":{{"operationId":"x","server":{input}}}}}}}}}}}}}}}}}"#),
            &format!(r#"{{"openapi":"3.1.2","servers":[{output}],"paths":{{"/a":{{"servers":[{output}],"get":{{"servers":[{output}],"responses":{{"200":{{"description":"ok","links":{{"l":{{"operationId":"x","server":{output}}}}}}}}}}}}}}}}}"#),
        );
        assert_eq!(levels(&notes), vec![Level::Info; 8]);
        assert_eq!(notes[0].pointer, "#/servers/0/variables/env");
        assert_eq!(notes[7].pointer, "#/paths/~1a/get/responses/200/links/l/server/variables/v");
    }

    #[test]
    fn a_webhook_with_an_x_name_is_converted() {
        check(
            r#"{"openapi":"3.0.3","x-webhooks":{"x-evt":{"post":{"requestBody":{"content":{"a/b":{"schema":{"type":"string","nullable":true}}}}}}}}"#,
            r#"{"openapi":"3.1.2","webhooks":{"x-evt":{"post":{"requestBody":{"content":{"a/b":{"schema":{"type":["string","null"]}}}}}}}}"#,
        );
    }

    #[test]
    fn a_converted_document_does_not_change_again() {
        let source = r##"{"openapi":"3.0.3","x-webhooks":{"a":{"$ref":"#/x-webhooks/a"}},"servers":[{"url":"u","variables":{"a":{"default":"b","enum":[]}}}],"paths":{"/a":{"get":{"parameters":[{"$ref":"#/components/parameters/P","description":"d"},{"name":"h","in":"header","allowEmptyValue":true}],"requestBody":{"content":{"multipart/form-data":{"schema":{"properties":{"f":{"format":"binary"}}}}}}}}},"components":{"schemas":{"S":{"type":"number","nullable":true,"minimum":1,"exclusiveMinimum":true,"example":1,"enum":[1],"properties":{"a":{"$ref":"#/components/schemas/S","nullable":true,"type":"object"},"b":{"type":"string","format":"byte"}}}}}}"##;
        let (once, _) = run(source);
        let (twice, notes) = run(&once);
        assert_eq!(once, twice);
        assert!(notes.is_empty());
    }

    #[test]
    fn extensions_pass_through() {
        let rest = r#""x-top":{"schema":{"nullable":true,"type":"string"}},"paths":{"x-paths":{"get":{"parameters":[{"schema":{"type":"string","nullable":true}}]}},"/a":{"x-item":{"schema":{"example":1}},"get":{"x-op":{"schema":{"example":1}},"responses":{"x-responses":{"content":{"a/b":{"schema":{"example":1}}}}},"callbacks":{"cb":{"x-cb":{"get":{"parameters":[{"schema":{"example":1}}]}}}}}}},"components":{"x-components":{"S":{"example":1}}}}"#;
        let notes = check(&format!(r#"{{"openapi":"3.0.3",{rest}"#), &format!(r#"{{"openapi":"3.1.2",{rest}"#));
        assert!(notes.is_empty());
    }

    #[test]
    fn refs_do_not_change() {
        let rest = r##""paths":{"/a":{"$ref":"#/components/pathItems/I","get":{"parameters":[{"$ref":"#/components/parameters/P"}],"requestBody":{"$ref":"#/components/requestBodies/B"},"responses":{"200":{"$ref":"#/components/responses/R"}}}}},"components":{"schemas":{"A":{"$ref":"#/components/schemas/B","description":"sibling"},"B":{"type":"array","items":{"$ref":"other.yaml#/definitions/C"}}},"headers":{"H":{"$ref":"#/components/headers/H2"}}}}"##;
        let notes = check(&format!(r#"{{"openapi":"3.0.3",{rest}"#), &format!(r#"{{"openapi":"3.1.2",{rest}"#));
        assert!(notes.is_empty());
    }

    #[test]
    fn note_pointers_escape_their_parts() {
        let (_, notes) = run(
            r#"{"openapi":"3.0.3","paths":{"/pets/{id}":{"get":{"parameters":[{"name":"a","in":"query","schema":{"type":"object","properties":{"a~b":{"exclusiveMinimum":true}}}}]}}}}"#,
        );
        assert_eq!(
            notes,
            vec![Note::info(
                "#/paths/~1pets~1{id}/get/parameters/0/schema/properties/a~0b",
                "`exclusiveMinimum: true` had no `minimum` to apply to. It is removed."
            )]
        );
    }

    #[test]
    fn values_of_the_wrong_type_stay_as_they_are() {
        let rest = r#""paths":["a"],"webhooks":3,"servers":{"a":1},"components":{"schemas":{"A":"text","B":["x"],"C":true,"D":{"type":"object","properties":["a"],"items":"x","allOf":{"nullable":true},"not":5,"additionalProperties":true,"nullable":"yes","exclusiveMinimum":"true","minimum":"1","format":7,"enum":"a"},"E":{"type":7,"format":"binary"},"F":{"type":{"a":1},"format":"byte"}},"parameters":"p","headers":[1],"requestBodies":{"B":{"content":"c"}},"responses":{"R":{"headers":3,"content":{"a/b":{"schema":null,"encoding":[]},"multipart/mixed":{"schema":{"properties":{"f":{"format":"byte"}}},"encoding":[]}},"links":[1]}},"callbacks":{"C":[1],"D":{"e":"x"}},"examples":3,"links":{"L":7},"securitySchemes":[]}}"#;
        let expected = rest.replace(r#""f":{"format":"byte"}"#, r#""f":{"contentEncoding":"base64"}"#);
        let notes = check(&format!(r#"{{"openapi":"3.0.3",{rest}"#), &format!(r#"{{"openapi":"3.1.2",{expected}"#));
        assert!(notes.is_empty());
        let notes = check(
            r#"{"openapi":"3.0.3","servers":[{"url":"u","variables":{"a":{"default":"b","enum":"c"},"d":3}}],"paths":{"/a":"x","/b":{"parameters":{"a":1},"get":[1],"post":{"parameters":"p","requestBody":7,"responses":[],"callbacks":"c"}}},"components":"none"}"#,
            r#"{"openapi":"3.1.2","servers":[{"url":"u","variables":{"a":{"default":"b","enum":"c"},"d":3}}],"paths":{"/a":"x","/b":{"parameters":{"a":1},"get":[1],"post":{"parameters":"p","requestBody":7,"responses":[],"callbacks":"c"}}},"components":"none"}"#,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn keywords_of_the_wrong_type_do_not_stop_the_other_keywords() {
        check_schema(
            r#"{"type":7,"nullable":true,"enum":"a","example":1}"#,
            r#"{"type":7,"enum":"a","examples":[1]}"#,
        );
        check_schema(
            r#"{"type":"number","minimum":"1","exclusiveMinimum":true,"nullable":true}"#,
            r#"{"type":["number","null"],"minimum":"1"}"#,
        );
    }

    #[test]
    fn a_ref_cycle_in_a_multipart_body_ends() {
        let rest = r##""paths":{"/a":{"post":{"requestBody":{"content":{"multipart/form-data":{"schema":{"$ref":"#/components/schemas/A"}}}}}}},"components":{"schemas":{"A":{"$ref":"#/components/schemas/B"},"B":{"$ref":"#/components/schemas/A"}}}}"##;
        let notes = check(&format!(r#"{{"openapi":"3.0.3",{rest}"#), &format!(r#"{{"openapi":"3.1.2",{rest}"#));
        assert!(notes.is_empty());
    }

    #[test]
    fn a_document_that_is_not_an_object_does_not_change() {
        for source in [r#"[1,2]"#, r#""text""#, "null"] {
            let notes = check(source, source);
            assert!(notes.is_empty());
        }
    }

    #[test]
    fn a_swagger_key_is_removed() {
        check(r#"{"swagger":"2.0","openapi":"3.0.1","info":{}}"#, r#"{"openapi":"3.1.2","info":{}}"#);
    }

    #[test]
    fn stops_at_the_depth_limit_with_one_note() {
        // The JSON reader refuses this many levels, so the value is built here.
        let nullable = || util::object(vec![("type", util::string("string")), ("nullable", Value::Bool(true))]);
        let mut schema = nullable();
        for _ in 0..1100 {
            schema = util::object(vec![
                ("type", util::string("array")),
                ("nullable", Value::Bool(true)),
                ("items", schema),
                ("not", nullable()),
            ]);
        }
        let mut document = util::object(vec![
            ("openapi", util::string("3.0.3")),
            ("components", util::object(vec![("schemas", util::object(vec![("S", schema)]))])),
        ]);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);

        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].level, Level::Warning);
        assert!(notes[0].pointer.starts_with("#/components/schemas/S/items/items"));
        assert!(notes[0].message.contains("1024"));

        // The schema at the top is converted. The one at the bottom is not.
        let mut at = document.get("components").and_then(|c| c.get("schemas")).and_then(|s| s.get("S")).unwrap();
        assert_eq!(at.get("type").unwrap().to_json(0), r#"["array","null"]"#);
        assert!(at.get("nullable").is_none());
        while let Some(items) = at.get("items") {
            at = items;
        }
        assert_eq!(at.to_json(0), r#"{"type":"string","nullable":true}"#);
    }
}
