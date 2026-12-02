//! Swagger 2.0 to OpenAPI 3.0.
//!
//! The rules follow swagger2openapi (`deno/swagger2openapi/converter.ts`).
//! Where that converter stops with an error or loses something with no word,
//! this step keeps the thing under an `x-` key and adds a note.
//!
//! The order of the work matters:
//!
//! 1. The names of the shared definitions, parameters, responses and
//!    security schemes are made valid component names.
//! 2. Every `$ref` in the document gets its new place and name.
//! 3. The shared sections are taken out of the document and converted.
//! 4. The paths are converted. They read the shared sections: a `$ref` to a
//!    shared body parameter becomes a request body, and a response schema is
//!    looked up to choose a media type. First, a `$ref` to a body or form
//!    parameter in another place of `paths` is written out as a copy.
//! 5. `components` is put together.
//! 6. Every local `$ref` into a place that steps 3 to 5 moved (a response
//!    schema that is now under `content`, a parameter whose index changed)
//!    follows it, through the map of moves that those steps wrote.

use std::collections::{HashMap, HashSet};

use skmtc_overlays::value::Value;

use crate::note::Note;
use crate::util;
use crate::version::Version;

/// How deep the walk of one schema goes. A deeper schema keeps its deeper
/// levels as they are, so the stack cannot run out.
const MAX_DEPTH: usize = 1024;

/// The keys of a parameter or a header that are keys of its `schema` in 3.0.
const SCHEMA_KEYS: [&str; 20] = [
    "type",
    "items",
    "format",
    "minimum",
    "maximum",
    "exclusiveMinimum",
    "exclusiveMaximum",
    "minLength",
    "maxLength",
    "multipleOf",
    "minItems",
    "maxItems",
    "uniqueItems",
    "minProperties",
    "maxProperties",
    "additionalProperties",
    "pattern",
    "enum",
    "default",
    "x-nullable",
];

const URL_ENCODED: &str = "application/x-www-form-urlencoded";
const MULTIPART: &str = "multipart/form-data";

/// The key that holds the name of a body parameter. OpenAPI Generator reads
/// this key, so the name of the argument in generated code can stay.
const BODY_NAME_KEY: &str = "x-codegen-request-body-name";

const REQUEST_BODY_REFS: &str = "#/components/requestBodies/";

type Members = Vec<(Box<str>, Value)>;

pub fn convert(document: &mut Value, notes: &mut Vec<Note>) {
    util::remove(document, "swagger");
    util::remove(document, "openapi");
    let Value::Object(members) = document else {
        return;
    };
    members.insert(0, ("openapi".into(), util::string(Version::V3_0.text())));

    let origin = convert_servers(document, notes);

    // Read before the keys go: they decide the media types of the bodies.
    read_media_lists(document, "#", notes);
    let root_has_produces = is_list(document.get("produces"));
    let consumes = string_list(document.get("consumes"));
    let produces = string_list(document.get("produces"));

    let names = Names {
        schemas: rename_section(document, "definitions", notes),
        parameters: rename_section(document, "parameters", notes),
        responses: rename_section(document, "responses", notes),
        security: rename_section(document, "securityDefinitions", notes),
        bodies: match document.get("parameters") {
            Some(Value::Object(parameters)) => {
                parameters.iter().filter(|(_, parameter)| is_body_or_form(parameter)).map(|(name, _)| name.to_string()).collect()
            }
            _ => HashSet::new(),
        },
    };
    rewrite_refs(document, &|text| rewrite_ref(text, &names));
    // After the references point at `components`, which is how the types
    // of the definitions are looked up.
    nullable_refs(document, notes);

    let made_components = take_place_for_components(document, notes);
    let mut schemas = take_object(document, "definitions");
    let shared_parameters = take_object(document, "parameters");
    let mut responses = take_object(document, "responses");
    let mut security_schemes = take_object(document, "securityDefinitions");
    let mut moves = Moves::default();

    if let Some(Value::Object(schemas)) = &mut schemas {
        // Read while `discriminator` is still the 2.0 string.
        let mappings = discriminator_mappings(schemas, &names.schemas);
        for (_, schema) in schemas.iter_mut() {
            fix_schema(schema);
        }
        add_discriminator_mappings(schemas, mappings, notes);
    }
    if let Some(Value::Object(schemes)) = &mut security_schemes {
        for (name, scheme) in schemes.iter_mut() {
            convert_security_scheme(scheme, &util::child_pointer("#/securityDefinitions", name), notes);
        }
    }

    // A shared body or form parameter is a shared request body in 3.0. The
    // 2.0 form is kept too: an operation that adds its own form fields or
    // its own `consumes` builds its request body from it.
    let mut parameters: Members = Vec::new();
    let mut request_bodies: Members = Vec::new();
    let mut bodies: HashMap<String, Value> = HashMap::new();
    if let Some(Value::Object(shared)) = shared_parameters {
        for (name, mut parameter) in shared {
            let pointer = util::child_pointer("#/parameters", &name);
            if is_body_or_form(&parameter) {
                // The references to it were made to point here.
                let place = util::child_pointer("#/components/requestBodies", &name);
                let source = BodySource { value: parameter, pointer, place: place.clone(), shared: None };
                let consumes = consumes.as_deref().unwrap_or(&[]);
                if let Some(body) = build_request_body(&[&source], consumes, Some(&place), &mut moves, notes) {
                    request_bodies.push((name.clone(), body));
                }
                bodies.insert(name.to_string(), source.value);
            } else {
                let place = util::child_pointer("#/components/parameters", &name);
                convert_parameter(&mut parameter, &pointer, Place { old: &place, new: &place }, &mut moves, notes);
                parameters.push((name, parameter));
            }
        }
    }

    // The 2.0 form of each shared response, for an operation whose own
    // `produces` gives it other media types: it gets its own copy.
    let shared_responses: HashMap<String, Value> = match &responses {
        Some(Value::Object(members)) => members.iter().map(|(name, response)| (name.to_string(), response.clone())).collect(),
        _ => HashMap::new(),
    };
    let no_schemas = Value::Null;
    let context = Context {
        schemas: schemas.as_ref().unwrap_or(&no_schemas),
        bodies: &bodies,
        responses: &shared_responses,
        consumes: consumes.as_deref(),
        produces: produces.as_deref(),
        root_has_produces,
        origin: &origin,
        security: &names.security,
    };

    if let Some(Value::Object(responses)) = &mut responses {
        // A shared response takes the `produces` of the root. An operation
        // with a `produces` of its own that differs gets a copy instead of
        // the reference, so no operation says a media type that it does not
        // send.
        let listed = root_has_produces.then(|| produces.as_deref().unwrap_or(&[]));
        for (name, response) in responses.iter_mut() {
            let pointer = util::child_pointer("#/responses", name);
            let place = util::child_pointer("#/components/responses", name);
            convert_response(response, listed, &pointer, &place, &context, &mut moves, notes);
        }
    }

    inline_body_refs(document, notes);
    for key in ["paths", "x-ms-paths"] {
        if let Some(Value::Object(paths)) = util::get_mut(document, key) {
            let pointer = format!("#/{}", util::pointer_part(key));
            // An `x-` key among the paths is an extension, not a path.
            for (path, item) in paths.iter_mut().filter(|(path, _)| !path.starts_with("x-")) {
                convert_path_item(item, &util::child_pointer(&pointer, path), &context, &mut moves, notes);
            }
        }
    }

    rename_security(util::get_mut(document, "security"), &names.security);
    remove_media_lists(document);

    // After the paths: the choice of a media type reads `type: file` through
    // a `$ref`.
    if let Some(Value::Object(schemas)) = &mut schemas {
        for (_, schema) in schemas.iter_mut() {
            walk_schema(schema, 0, &mut file_to_binary);
        }
    }

    let sections = [
        ("schemas", schemas),
        ("responses", responses),
        ("parameters", Some(Value::Object(parameters))),
        ("requestBodies", Some(Value::Object(request_bodies))),
        ("securitySchemes", security_schemes),
    ];
    if let Some(components) = util::get_mut(document, "components") {
        for (key, section) in sections {
            if let Some(section) = section.filter(|section| !section.is_empty()) {
                merge_section(components, key, section, notes);
            }
        }
    }
    if made_components && document.get("components").is_some_and(Value::is_empty) {
        util::remove(document, "components");
    }

    // Last, when every place is where it stays.
    if !moves.0.is_empty() {
        rewrite_refs(document, &|text| moves.rewrite(text));
    }
}

/// What the conversion of the paths reads from the rest of the document.
struct Context<'a> {
    /// `components.schemas`, or null.
    schemas: &'a Value,
    /// The shared body and form parameters in their 2.0 form, by the name
    /// they have in `components.requestBodies`.
    bodies: &'a HashMap<String, Value>,
    /// The shared responses in their 2.0 form, by their component name.
    responses: &'a HashMap<String, Value>,
    /// `consumes` of the root, when it is a list.
    consumes: Option<&'a [String]>,
    produces: Option<&'a [String]>,
    /// Whether the root has a `produces` key, of any type.
    root_has_produces: bool,
    origin: &'a Origin,
    /// The security schemes that have a new name.
    security: &'a HashMap<String, String>,
}

// --- small helpers ------------------------------------------------------------

/// The strings of an array, each one time. `None` for a value that is not an
/// array.
fn string_list(value: Option<&Value>) -> Option<Vec<String>> {
    let Some(Value::Array(items)) = value else {
        return None;
    };
    let mut list: Vec<String> = Vec::new();
    for item in items {
        if let Value::String(text) = item
            && !list.iter().any(|known| **known == **text)
        {
            list.push(text.to_string());
        }
    }
    Some(list)
}

fn is_list(value: Option<&Value>) -> bool {
    matches!(value, Some(Value::Array(_)))
}

/// `consumes` and `produces` are lists of media types. A single string is
/// not valid 2.0, but its meaning is clear, so it is read as a list of one.
/// Any other value cannot be read: it stays as it is, and the media type is
/// chosen as if there were no key.
fn read_media_lists(holder: &mut Value, pointer: &str, notes: &mut Vec<Note>) {
    for key in ["consumes", "produces"] {
        match holder.get(key) {
            None | Some(Value::Array(_)) => {}
            Some(Value::String(text)) => {
                let list = Value::Array(vec![Value::String(text.clone())]);
                util::set(holder, key, list);
                notes.push(Note::warning(
                    util::child_pointer(pointer, key),
                    format!("`{key}` is a string, not a list. It is read as a list of one media type."),
                ));
            }
            Some(_) => notes.push(Note::warning(
                util::child_pointer(pointer, key),
                format!("`{key}` is not a list of media types, so it is not used. It is kept as it is."),
            )),
        }
    }
}

/// The part of a media type before its parameters, in lower case:
/// `multipart/form-data; charset=utf-8` is `multipart/form-data`.
fn essence(media_type: &str) -> String {
    media_type.split(';').next().unwrap_or_default().trim().to_ascii_lowercase()
}

/// The places that the step moves, from where a `$ref` points before the
/// move to where the thing is after it. Both are JSON pointers in the form
/// that `util::child_pointer` writes. The old place is written as the
/// references read after `rewrite_ref`, so `#/components/...` for a shared
/// thing.
#[derive(Default)]
struct Moves(HashMap<String, String>);

impl Moves {
    fn add(&mut self, old: String, new: String) {
        if old != new {
            self.0.entry(old).or_insert(new);
        }
    }

    /// The new text of a local reference into a moved place. The longest
    /// moved place that the reference starts with wins, and the rest of the
    /// reference stays as it was written.
    fn rewrite(&self, text: &str) -> Option<String> {
        let rest = text.strip_prefix("#/")?;
        let parts: Vec<&str> = rest.split('/').collect();
        // The same pointer can have `%` escapes, so each part is compared
        // in the form `child_pointer` writes.
        let mut prefixes = Vec::with_capacity(parts.len());
        let mut prefix = String::from("#");
        for part in &parts {
            prefix = util::child_pointer(&prefix, &pointer_key(&percent_decode(part)));
            prefixes.push(prefix.clone());
        }
        let (count, new) = prefixes.iter().enumerate().rev().find_map(|(at, prefix)| Some((at, self.0.get(prefix)?)))?;
        let mut out = uri_fragment(new);
        for part in &parts[count + 1..] {
            out.push('/');
            out.push_str(part);
        }
        Some(out)
    }
}

/// A JSON pointer as the fragment of a URI: `$ref` is a URI reference, so a
/// character that a fragment cannot have, as `{` in a path, is written with
/// a `%` escape (RFC 3986, section 3.5).
fn uri_fragment(pointer: &str) -> String {
    let mut out = String::with_capacity(pointer.len());
    for (at, character) in pointer.char_indices() {
        let allowed = character.is_ascii_alphanumeric() || "-._~!$&'()*+,;=:@/?".contains(character) || (at == 0 && character == '#');
        if allowed {
            out.push(character);
        } else {
            let mut bytes = [0; 4];
            for byte in character.encode_utf8(&mut bytes).bytes() {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
    }
    out
}

/// Where a thing was, and where it is after the step, as `Moves` reads them.
#[derive(Clone, Copy)]
struct Place<'a> {
    old: &'a str,
    new: &'a str,
}

/// Takes `consumes` and `produces` out of an object, as their media types
/// are now in `content`. One that is not a list says nothing that was read,
/// so it stays as it is.
fn remove_media_lists(value: &mut Value) {
    for key in ["consumes", "produces"] {
        if is_list(value.get(key)) {
            util::remove(value, key);
        }
    }
}

/// Takes the keys `old` and `key` out of an object, and puts `key` with the
/// value `new` where the first of them was, or at the end.
fn put_in_place_of(value: &mut Value, old: &[&str], key: &str, new: Value) {
    let Some(members) = util::members_mut(value) else {
        return;
    };
    let goes = |name: &str| name == key || old.contains(&name);
    let at = members.iter().position(|(name, _)| goes(name));
    members.retain(|(name, _)| !goes(name));
    let at = at.unwrap_or(members.len()).min(members.len());
    members.insert(at, (key.into(), new));
}

/// Takes `key` out of an object when its value is an object.
fn take_object(value: &mut Value, key: &str) -> Option<Value> {
    match value.get(key) {
        Some(Value::Object(_)) => util::remove(value, key),
        _ => None,
    }
}

/// Gives the member `from` the name `to`, when there is no `to` yet.
fn rename_if_free(value: &mut Value, from: &str, to: &str) {
    if value.get(to).is_none() {
        util::rename(value, from, to);
    }
}

fn push_once(notes: &mut Vec<Note>, note: Note) {
    if !notes.contains(&note) {
        notes.push(note);
    }
}

fn is_body_or_form(parameter: &Value) -> bool {
    matches!(util::str_at(parameter, "in"), Some("body" | "formData"))
}

// --- names and references -----------------------------------------------------

/// The new names of the shared things. Each map has only the names that
/// changed, from the old name to the new one.
struct Names {
    schemas: HashMap<String, String>,
    parameters: HashMap<String, String>,
    responses: HashMap<String, String>,
    security: HashMap<String, String>,
    /// The shared parameters, by new name, that are request bodies in 3.0.
    bodies: HashSet<String>,
}

/// A name that is valid as a key of `components`: letters, digits, `.`, `-`
/// and `_`. `[]` reads as `Array`, and each run of other characters is one `_`.
fn sanitize(name: &str) -> String {
    let name = name.replacen("[]", "Array", 1);
    let mut out = String::with_capacity(name.len());
    let mut in_run = false;
    for character in name.chars() {
        if character.is_ascii_alphanumeric() || matches!(character, '_' | '-' | '.') {
            out.push(character);
            in_run = false;
        } else if !in_run {
            out.push('_');
            in_run = true;
        }
    }
    if out.is_empty() {
        out.push('_');
    }
    out
}

/// Gives each member of the root section `key` a valid component name, and
/// returns the names that changed. A new name that is taken gets a number.
fn rename_section(document: &mut Value, key: &str, notes: &mut Vec<Note>) -> HashMap<String, String> {
    let mut changed = HashMap::new();
    let Some(Value::Object(members)) = util::get_mut(document, key) else {
        return changed;
    };
    // The names that stay are taken first, so a new name never hides one.
    let mut taken: HashSet<String> =
        members.iter().filter(|(name, _)| sanitize(name) == **name).map(|(name, _)| name.to_string()).collect();
    for (name, _) in members.iter_mut() {
        let clean = sanitize(name);
        if clean == **name {
            continue;
        }
        let mut unique = clean.clone();
        let mut suffix = 2;
        while taken.contains(&unique) {
            unique = format!("{clean}{suffix}");
            suffix += 1;
        }
        taken.insert(unique.clone());
        notes.push(Note::info(
            util::child_pointer(&format!("#/{key}"), name),
            format!(
                "The name is `{unique}` in OpenAPI 3.0: a component name has only letters, digits, `.`, `-` and `_`."
            ),
        ));
        changed.insert(name.to_string(), unique.clone());
        *name = unique.into();
    }
    changed
}

/// `%41` to `A`. A `%` with no two hex digits after it stays.
fn percent_decode(text: &str) -> String {
    if !text.contains('%') {
        return text.to_string();
    }
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = match bytes.get(at + 1..at + 3) {
            Some(pair) if bytes[at] == b'%' && pair.iter().all(u8::is_ascii_hexdigit) => {
                std::str::from_utf8(pair).ok().and_then(|pair| u8::from_str_radix(pair, 16).ok())
            }
            _ => None,
        };
        match hex {
            Some(byte) => {
                out.push(byte);
                at += 3;
            }
            None => {
                out.push(bytes[at]);
                at += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// One part of a JSON pointer, read back: `~1` is `/` and `~0` is `~`.
fn pointer_key(part: &str) -> String {
    part.replace("~1", "/").replace("~0", "~")
}

/// The new text of a `$ref` to a shared section of 2.0, or `None` for any
/// other reference.
fn rewrite_ref(text: &str, names: &Names) -> Option<String> {
    let (rest, changed, target) = if let Some(rest) = text.strip_prefix("#/definitions/") {
        (rest, &names.schemas, "#/components/schemas/")
    } else if let Some(rest) = text.strip_prefix("#/parameters/") {
        (rest, &names.parameters, "#/components/parameters/")
    } else if let Some(rest) = text.strip_prefix("#/responses/") {
        (rest, &names.responses, "#/components/responses/")
    } else {
        let rest = text.strip_prefix("#/securityDefinitions/")?;
        (rest, &names.security, "#/components/securitySchemes/")
    };
    let (part, tail) = match rest.find('/') {
        Some(at) => rest.split_at(at),
        None => (rest, ""),
    };
    // A reference can have the name as it is, or with `%` escapes.
    let plain = pointer_key(part);
    let name = match changed.get(&plain) {
        Some(name) => name.clone(),
        None => {
            let decoded = pointer_key(&percent_decode(part));
            changed.get(&decoded).cloned().unwrap_or_else(|| sanitize(&decoded))
        }
    };
    let target = if target == "#/components/parameters/" && names.bodies.contains(&name) { REQUEST_BODY_REFS } else { target };
    Some(format!("{target}{name}{tail}"))
}

/// What the keys of an object are, for the walk that rewrites `$ref`.
#[derive(Clone, Copy, PartialEq)]
enum Keys {
    /// The root of the document.
    Root,
    /// Keywords, as in a schema or an operation. An `x-` key here is an
    /// extension, and `example`, `enum` and `default` hold data.
    Keywords,
    /// Names chosen by the author, as in `properties` or `definitions`. Any
    /// name can be here, `x-foo` and `default` too.
    Names,
    /// Paths or response codes. An `x-` key here is an extension.
    Codes,
    /// The sections of `components`, whose members are names.
    Components,
}

/// The extensions that this step turns into keywords of 3.0, or converts
/// like keywords.
const CONVERTED_EXTENSIONS: [&str; 6] =
    ["x-ms-paths", "x-oneOf", "x-anyOf", "x-not", "x-trace", "x-amazon-apigateway-any-method"];

/// The keys of an object of `Keys::Keywords` that hold data, not schemas.
const DATA_KEYS: [&str; 4] = ["example", "examples", "enum", "default"];

/// The extensions that hold example data, not references.
const DATA_EXTENSIONS: [&str; 2] = ["x-example", "x-examples"];

/// Calls `visit` for each object of the document, with what its keys are
/// and where it is, before the objects in it. Example data is not visited:
/// a `$ref` there is data, not a reference. With `extensions` false, the
/// extensions that the step does not convert are not visited either.
/// Not recursive, so the depth of the document does not matter.
fn walk_objects(document: &mut Value, extensions: bool, visit: &mut dyn FnMut(&mut Value, Keys, &str)) {
    let mut stack: Vec<(&mut Value, Keys, String)> = vec![(document, Keys::Root, "#".to_string())];
    while let Some((value, keys, pointer)) = stack.pop() {
        if matches!(value, Value::Object(_)) {
            visit(value, keys, &pointer);
        }
        match value {
            Value::Array(items) => {
                for (at, item) in items.iter_mut().enumerate() {
                    if item.is_container() {
                        stack.push((item, Keys::Keywords, util::child_pointer(&pointer, &at.to_string())));
                    }
                }
            }
            Value::Object(members) => {
                for (key, child) in members.iter_mut() {
                    let key = &**key;
                    if !child.is_container() {
                        continue;
                    }
                    if keys != Keys::Names {
                        let is_extension = key.starts_with("x-");
                        if is_extension && (DATA_EXTENSIONS.contains(&key) || !extensions && !CONVERTED_EXTENSIONS.contains(&key)) {
                            continue;
                        }
                        if keys != Keys::Codes && !is_extension && DATA_KEYS.contains(&key) {
                            continue;
                        }
                    }
                    let child_keys = match (keys, key) {
                        (Keys::Components, _) => Keys::Names,
                        (Keys::Names | Keys::Codes, _) => Keys::Keywords,
                        (Keys::Root, "parameters" | "responses") => Keys::Names,
                        (Keys::Root, "components") => Keys::Components,
                        (
                            _,
                            "properties" | "patternProperties" | "definitions" | "headers" | "securityDefinitions" | "content"
                            | "encoding",
                        ) => Keys::Names,
                        (_, "paths" | "x-ms-paths" | "responses") => Keys::Codes,
                        _ => Keys::Keywords,
                    };
                    stack.push((child, child_keys, util::child_pointer(&pointer, key)));
                }
            }
            _ => {}
        }
    }
}

/// Gives every local `$ref` the text that `rewrite` gives it, also in an
/// extension: a reference there points at the same places, which this step
/// moves (as `x-ms-parameterized-host` does with its parameters).
fn rewrite_refs(document: &mut Value, rewrite: &dyn Fn(&str) -> Option<String>) {
    walk_objects(document, true, &mut |object, keys, _| {
        if keys != Keys::Names
            && let Some(Value::String(text)) = util::get_mut(object, "$ref")
            && let Some(new) = rewrite(text)
        {
            *text = new.into();
        }
    });
}

/// Puts a converted section into `components`. A 2.0 document has no
/// `components`, but one that has it keeps what is there: an entry of the
/// same name gives its place to the 2.0 one and is kept under `x-<section>`.
fn merge_section(components: &mut Value, key: &str, section: Value, notes: &mut Vec<Note>) {
    let Value::Object(new) = section else {
        return;
    };
    let Some(Value::Object(old)) = util::get_mut(components, key) else {
        // Nothing there, or a value of a wrong type that cannot hold entries.
        if let Some(wrong) = util::remove(components, key) {
            let extension = format!("x-{key}");
            notes.push(Note::warning(
                util::child_pointer("#/components", key),
                format!("`components.{key}` is not an object. It is kept as `{extension}`."),
            ));
            util::set(components, &extension, wrong);
        }
        util::set(components, key, Value::Object(new));
        return;
    };
    let mut lost: Members = Vec::new();
    for (name, value) in new {
        match old.iter_mut().find(|(known, _)| *known == name) {
            Some((_, existing)) => lost.push((name, std::mem::replace(existing, value))),
            None => old.push((name, value)),
        }
    }
    if !lost.is_empty() {
        let extension = format!("x-{key}");
        for (name, _) in &lost {
            notes.push(Note::warning(
                util::child_pointer(&util::child_pointer("#/components", key), name),
                format!("The 2.0 document has an entry of this name too, which takes its place. This one is kept under `{extension}`."),
            ));
        }
        util::set(components, &extension, Value::Object(lost));
    }
}

/// Puts an empty `components` where the first shared section is, so the
/// document keeps its order. Returns whether it made the object.
fn take_place_for_components(document: &mut Value, notes: &mut Vec<Note>) -> bool {
    match document.get("components") {
        Some(Value::Object(_)) => return false,
        Some(_) => {
            // Not a thing of 2.0, and not an object: it cannot hold the sections.
            util::rename(document, "components", "x-components");
            notes.push(Note::warning("#/components", "`components` is not an object. It is kept as `x-components`."));
        }
        None => {}
    }
    let Value::Object(members) = document else {
        return false;
    };
    let sections = ["definitions", "parameters", "responses", "securityDefinitions"];
    let at = members
        .iter()
        .position(|(name, value)| sections.contains(&&**name) && matches!(value, Value::Object(_)))
        .unwrap_or(members.len());
    members.insert(at, ("components".into(), Value::Object(Vec::new())));
    true
}

// --- servers ------------------------------------------------------------------

/// The `host`, `basePath` and `schemes` of the root.
struct Origin {
    host: Option<String>,
    /// The base path, or nothing for `/`.
    base: String,
    schemes: Vec<String>,
}

impl Origin {
    /// One server for each scheme. With no scheme the URL starts with `//`:
    /// 2.0 then uses the scheme that served the document, and so does a
    /// relative server URL of 3.0.
    fn servers(&self, host: &str, schemes: &[String], pointer: &str, notes: &mut Vec<Note>) -> Value {
        let base = &self.base;
        let urls: Vec<String> = match schemes {
            [] => vec![format!("//{host}{base}")],
            schemes => schemes.iter().map(|scheme| format!("{scheme}://{host}{base}")).collect(),
        };
        Value::Array(urls.iter().map(|url| server(url, pointer, notes)).collect())
    }
}

/// A Server Object. `{name}` in the URL is a variable, and 3.0 wants a
/// default for each one. 2.0 has none to give.
fn server(url: &str, pointer: &str, notes: &mut Vec<Note>) -> Value {
    let url = url.replace("{{", "{").replace("}}", "}");
    let mut variables: Members = Vec::new();
    let mut rest = url.as_str();
    while let Some(open) = rest.find('{') {
        let after = &rest[open + 1..];
        // A name has one character or more, as in `\{(.+?)\}`.
        let Some(close) = after.char_indices().skip(1).find(|(_, character)| *character == '}').map(|(at, _)| at) else {
            break;
        };
        let name = &after[..close];
        if !variables.iter().any(|(known, _)| &**known == name) {
            variables.push((name.into(), util::object(vec![("default", util::string("unknown"))])));
            notes.push(Note::warning(
                pointer,
                format!("The server URL has the variable `{name}` with no default. The default is set to `unknown`."),
            ));
        }
        rest = &after[close + 1..];
    }
    let mut members: Members = vec![("url".into(), util::string(&url))];
    if !variables.is_empty() {
        members.push(("variables".into(), Value::Object(variables)));
    }
    Value::Object(members)
}

/// `host`, `basePath` and `schemes` of the root become `servers`.
fn convert_servers(document: &mut Value, notes: &mut Vec<Note>) -> Origin {
    let has_host = util::str_at(document, "host").is_some();
    // An empty host names no host, as when there is no `host`. Written as
    // it is, the server URL would be `//`.
    let mut host = util::str_at(document, "host").filter(|host| !host.is_empty()).map(str::to_string);
    let base_path = util::str_at(document, "basePath").map(str::to_string);
    let mut schemes = string_list(document.get("schemes"));
    // 2.0 does not allow a scheme in `host`, but many documents have one.
    // Written as it is, the server URL would be `//https://...`.
    if let Some((scheme, rest)) = host.as_deref().and_then(|host| host.split_once("://")) {
        let (scheme, rest) = (scheme.to_string(), rest.to_string());
        let message = match &schemes {
            Some(list) if !list.is_empty() => {
                format!("`host` has the scheme `{scheme}`, which 2.0 does not allow. `schemes` gives the scheme, so this one is not used.")
            }
            _ => {
                schemes = Some(vec![scheme.clone()]);
                format!("`host` has the scheme `{scheme}`, which 2.0 does not allow. The server URL uses it.")
            }
        };
        notes.push(Note::warning("#/host", message));
        host = Some(rest).filter(|rest| !rest.is_empty());
    }
    // With a base path, a `/` at the end of the host would make `//`.
    if let Some(host) = &mut host
        && base_path.as_deref().is_some_and(|base| base != "/")
    {
        while host.ends_with('/') {
            host.pop();
        }
    }
    let origin = Origin {
        host,
        base: base_path.clone().filter(|base| base != "/").unwrap_or_default(),
        schemes: schemes.clone().unwrap_or_default(),
    };

    // Only the keys that were read go. One with a wrong type stays.
    let mut old = Vec::new();
    if has_host {
        old.push("host");
    }
    if base_path.is_some() {
        old.push("basePath");
    }
    match (&origin.host, &schemes) {
        (None, Some(list)) if !list.is_empty() => {
            // With no host, 2.0 uses the host that served the document. A
            // relative server URL does the same, but it cannot say the scheme.
            util::rename(document, "schemes", "x-schemes");
            notes.push(Note::warning(
                "#/schemes",
                "`schemes` with no `host` has no place in OpenAPI 3.0. It is kept as `x-schemes`.",
            ));
        }
        (_, Some(_)) => old.push("schemes"),
        (_, None) => {}
    }

    let servers = match &origin.host {
        Some(host) => Some(origin.servers(host, &origin.schemes, "#/host", notes)),
        None if !origin.base.is_empty() => Some(Value::Array(vec![server(&origin.base, "#/basePath", notes)])),
        None => None,
    };
    match servers {
        Some(servers) => put_in_place_of(document, &old, "servers", servers),
        None => {
            for key in old {
                util::remove(document, key);
            }
            x_servers(document);
        }
    }
    origin
}

/// `x-servers` is how a 2.0 document says `servers`.
fn x_servers(value: &mut Value) {
    if matches!(value.get("x-servers"), Some(Value::Array(_))) {
        rename_if_free(value, "x-servers", "servers");
    }
}

/// The `schemes` of an operation become its `servers`, when they are not the
/// schemes of the root.
fn convert_operation_schemes(operation: &mut Value, pointer: &str, context: &Context, notes: &mut Vec<Note>) {
    let Some(schemes) = string_list(operation.get("schemes")) else {
        return;
    };
    let root = &context.origin.schemes;
    let same = schemes.len() == root.len() && schemes.iter().all(|scheme| root.contains(scheme));
    if schemes.is_empty() || same {
        util::remove(operation, "schemes");
        return;
    }
    let pointer = util::child_pointer(pointer, "schemes");
    match &context.origin.host {
        Some(host) => {
            let servers = context.origin.servers(host, &schemes, &pointer, notes);
            put_in_place_of(operation, &["schemes"], "servers", servers);
        }
        None => {
            util::rename(operation, "schemes", "x-schemes");
            notes.push(Note::warning(
                pointer,
                "`schemes` with no `host` has no place in OpenAPI 3.0. It is kept as `x-schemes`.",
            ));
        }
    }
}

// --- schemas ------------------------------------------------------------------

/// Calls `visit` for a schema and for each schema in it. A schema with a
/// `$ref` is not visited: its other keys do not count.
fn walk_schema(schema: &mut Value, depth: usize, visit: &mut dyn FnMut(&mut Value)) {
    if !matches!(schema, Value::Object(_)) || schema.get("$ref").is_some() {
        return;
    }
    visit(schema);
    if depth >= MAX_DEPTH {
        return;
    }
    let Some(members) = util::members_mut(schema) else {
        return;
    };
    for (key, child) in members.iter_mut() {
        match (&**key, child) {
            ("items" | "additionalItems" | "additionalProperties" | "not", child) => walk_schema(child, depth + 1, visit),
            ("properties" | "patternProperties", Value::Object(map)) => {
                for (_, property) in map.iter_mut() {
                    walk_schema(property, depth + 1, visit);
                }
            }
            ("allOf" | "anyOf" | "oneOf", Value::Array(list)) => {
                for member in list.iter_mut() {
                    walk_schema(member, depth + 1, visit);
                }
            }
            _ => {}
        }
    }
}

fn fix_schema(schema: &mut Value) {
    walk_schema(schema, 0, &mut fix_one_schema);
}

/// The changes to one schema object.
fn fix_one_schema(schema: &mut Value) {
    // These `x-` keys are how a 2.0 document says a thing that only 3.0 has.
    if matches!(schema.get("x-nullable"), Some(Value::Bool(_))) {
        rename_if_free(schema, "x-nullable", "nullable");
    }
    for (from, to) in [("x-oneOf", "oneOf"), ("x-anyOf", "anyOf"), ("x-not", "not")] {
        rename_if_free(schema, from, to);
    }
    // `x-required` adds names to `required`, as in swagger2openapi.
    if matches!(schema.get("x-required"), Some(Value::Array(_)))
        && matches!(schema.get("required"), None | Some(Value::Array(_)))
        && let Some(Value::Array(extra)) = util::remove(schema, "x-required")
    {
        match util::get_mut(schema, "required") {
            Some(Value::Array(required)) => required.extend(extra),
            _ => util::set(schema, "required", Value::Array(extra)),
        }
    }

    if let Some(discriminator) = util::get_mut(schema, "discriminator")
        && let Value::String(property) = discriminator
    {
        *discriminator = Value::Object(vec![("propertyName".into(), Value::String(property.clone()))]);
    }

    // `items` as a list is not in 3.0.
    if let Some(items) = util::get_mut(schema, "items")
        && let Value::Array(list) = items
    {
        *items = match list.len() {
            0 => Value::Object(Vec::new()),
            1 => list.remove(0),
            _ => Value::Object(vec![("anyOf".into(), Value::Array(std::mem::take(list)))]),
        };
    }

    // `type` as a list is not in 3.0. `null` in it is `nullable`.
    let is_null = |item: &Value| util::as_str(item) == Some("null");
    let types = match schema.get("type") {
        Some(Value::Array(types)) => Some((types.iter().filter(|item| !is_null(item)).cloned().collect::<Vec<Value>>(), types.iter().any(is_null))),
        _ => None,
    };
    // More than one type is a `oneOf`. A schema that has a `oneOf` already
    // must match both, so the types go in their own `oneOf` in an `allOf`
    // member. With no place for them, `type` stays as it is.
    let one_of_is_free = schema.get("oneOf").is_none();
    let all_of_can_take = matches!(schema.get("allOf"), None | Some(Value::Array(_)));
    if let Some((mut rest, has_null)) = types.filter(|(rest, _)| rest.len() < 2 || one_of_is_free || all_of_can_take) {
        match rest.len() {
            0 => {
                util::remove(schema, "type");
            }
            1 => util::set(schema, "type", rest.remove(0)),
            _ => {
                util::remove(schema, "type");
                let choices = Value::Array(rest.into_iter().map(|item| util::object(vec![("type", item)])).collect());
                if one_of_is_free {
                    util::set(schema, "oneOf", choices);
                } else {
                    let member = util::object(vec![("oneOf", choices)]);
                    match util::get_mut(schema, "allOf") {
                        Some(Value::Array(all_of)) => all_of.push(member),
                        _ => util::set(schema, "allOf", Value::Array(vec![member])),
                    }
                }
            }
        }
        if has_null {
            util::set(schema, "nullable", Value::Bool(true));
        }
    }
    if util::str_at(schema, "type") == Some("null") {
        util::remove(schema, "type");
        util::set(schema, "nullable", Value::Bool(true));
    }

    // 3.0 wants `items` for each array.
    if util::str_at(schema, "type") == Some("array") && schema.get("items").is_none() {
        util::set(schema, "items", Value::Object(Vec::new()));
    }
}

/// 3.0 has no `type: file`. A file is a string of bytes.
fn file_to_binary(schema: &mut Value) {
    if util::str_at(schema, "type") == Some("file") {
        util::set(schema, "type", util::string("string"));
        util::set(schema, "format", util::string("binary"));
    }
}

fn binary_schema() -> Value {
    util::object(vec![("type", util::string("string")), ("format", util::string("binary"))])
}

/// Whether a parameter, a form field or a schema is a file, or a list of
/// files (an array whose `items` are files, at any depth).
fn is_file_or_files(value: &Value) -> bool {
    let mut current = value;
    for _ in 0..MAX_DEPTH {
        match util::str_at(current, "type") {
            Some("file") => return true,
            Some("array") => match current.get("items") {
                Some(items) => current = items,
                None => return false,
            },
            _ => return false,
        }
    }
    false
}

/// The name of a definition that a `$ref` names as a whole, after
/// `rewrite_ref`. `None` for a reference into a definition.
fn schema_name(reference: &str) -> Option<String> {
    let rest = reference.strip_prefix("#/components/schemas/")?;
    (!rest.contains('/')).then(|| pointer_key(&percent_decode(rest)))
}

/// The `type` of the schema that a `$ref` into `definitions` names, through
/// a chain of `$ref`, when it has one. `definitions` has the new names, and
/// the references are as `rewrite_ref` writes them. A schema with
/// `properties` and no `type` is an object. A file is a string in 3.0.
fn target_type(definitions: &Value, reference: &str) -> Option<String> {
    let mut reference = reference.to_string();
    // A chain can be a cycle.
    let mut seen: HashSet<String> = HashSet::new();
    while seen.insert(reference.clone()) {
        let schema = resolve_schema(definitions, &reference)?;
        let found = match schema.get("type") {
            Some(Value::String(found)) if &**found == "file" => Some("string"),
            Some(Value::String(found)) if &**found != "null" => Some(&**found),
            Some(_) => return None,
            None if schema.get("properties").is_some() || schema.get("additionalProperties").is_some() => Some("object"),
            None => None,
        };
        if let Some(found) = found {
            return Some(found.to_string());
        }
        reference = util::str_at(schema, "$ref")?.to_string();
    }
    None
}

/// Whether a `$ref` next to `x-nullable` names a schema, so that it can go
/// into an `allOf`: a local one into `definitions` (after `rewrite_ref`), or
/// one into the `definitions` of another document. A reference to a whole
/// file, or to any other place, can be a parameter or a response, which an
/// `allOf` cannot hold.
fn is_schema_ref(reference: &str) -> bool {
    match reference.split_once('#') {
        Some(("", fragment)) => fragment.starts_with("/components/schemas/"),
        Some((_, fragment)) => fragment.starts_with("/definitions/") || fragment.starts_with("/components/schemas/"),
        None => false,
    }
}

/// `x-nullable` is how 2.0 says that a value can be null. Next to a `$ref`
/// it is ignored in 3.0 (the siblings of a `$ref` do not count), so the
/// reference goes into an `allOf` that can have `nullable`. 3.0.4 says that
/// `nullable` counts only next to `type`, so the type of the definition is
/// copied when it is known.
///
/// A body parameter with `x-nullable` says it of its schema, which is the
/// only place 3.0 has for it.
fn nullable_refs(document: &mut Value, notes: &mut Vec<Note>) {
    // A copy, as the walk changes the document. The types are read from
    // it, which is the same for each reference in it.
    let definitions = document.get("definitions").cloned().unwrap_or(Value::Null);
    walk_objects(document, false, &mut |object, keys, pointer| {
        if keys == Keys::Names {
            return;
        }
        let schema_is_free = |object: &Value| {
            object.get("schema").is_some_and(|schema| {
                matches!(schema, Value::Object(_)) && schema.get("x-nullable").is_none() && schema.get("nullable").is_none()
            })
        };
        if util::str_at(object, "in") == Some("body")
            && matches!(object.get("x-nullable"), Some(Value::Bool(_)))
            && schema_is_free(object)
            && let Some(nullable) = util::remove(object, "x-nullable")
            && let Some(schema) = util::get_mut(object, "schema")
        {
            util::set(schema, "x-nullable", nullable);
        }

        if object.get("x-nullable") != Some(&Value::Bool(true)) {
            return;
        }
        let Some(reference) = util::str_at(object, "$ref").filter(|reference| is_schema_ref(reference)) else {
            return;
        };
        // A `type` next to the `$ref` stays, and says the type already.
        let has_type = object.get("type").is_some();
        let found = if has_type { None } else { target_type(&definitions, reference) };
        let Some(members) = util::members_mut(object) else {
            return;
        };
        members.retain(|(key, _)| !matches!(&**key, "x-nullable" | "nullable"));
        let Some(at) = members.iter().position(|(key, _)| &**key == "$ref") else {
            return;
        };
        let reference = members.remove(at).1;
        let mut wrapper: Members = Vec::new();
        let typed = has_type || found.is_some();
        if let Some(found) = found {
            wrapper.push(("type".into(), util::string(&found)));
        }
        wrapper.push(("nullable".into(), Value::Bool(true)));
        wrapper.push(("allOf".into(), Value::Array(vec![util::object(vec![("$ref", reference)])])));
        members.splice(at..at, wrapper);
        notes.push(match typed {
            true => Note::info(
                pointer,
                "OpenAPI 3.0 ignores `x-nullable` next to a `$ref`, so the reference is now in an `allOf` with `nullable: true`.",
            ),
            false => Note::warning(
                pointer,
                "OpenAPI 3.0 ignores `x-nullable` next to a `$ref`, so the reference is now in an `allOf` with `nullable: true`. \
                 The type of the target is not known, and 3.0.4 says `nullable` counts only next to `type`.",
            ),
        });
    });
}

/// One entry of a `discriminator.mapping`: the definition `base` has the
/// discriminator, and the value `old` names the component `new`.
struct Mapping {
    base: String,
    old: String,
    new: String,
}

/// In 2.0 the value of a discriminator property is the name of a
/// definition. In 3.0 with no `mapping` it is the name of the component, so
/// a definition that got a new name needs a mapping from its old name. Each
/// renamed definition is mapped in each discriminator above it, through
/// `allOf`. Reads the 2.0 form of `discriminator`, a string.
fn discriminator_mappings(schemas: &Members, renamed: &HashMap<String, String>) -> Vec<Mapping> {
    let mut mappings = Vec::new();
    if renamed.is_empty() {
        return mappings;
    }
    let by_name: HashMap<&str, &Value> = schemas.iter().map(|(name, schema)| (&**name, schema)).collect();
    for (old, new) in renamed {
        // AutoRest gives a subtype its own value with this key. Then the old
        // name is not the value, and the value is what must be mapped.
        let value = by_name.get(new.as_str()).and_then(|schema| util::str_at(schema, "x-ms-discriminator-value"));
        let old = value.unwrap_or(old);
        let mut queue = vec![new.clone()];
        let mut seen: HashSet<String> = HashSet::new();
        while let Some(current) = queue.pop() {
            let Some(schema) = by_name.get(current.as_str()) else {
                continue;
            };
            if !seen.insert(current.clone()) {
                continue;
            }
            if matches!(schema.get("discriminator"), Some(Value::String(_))) {
                mappings.push(Mapping { base: current.clone(), old: old.to_string(), new: new.clone() });
            }
            if let Some(Value::Array(members)) = schema.get("allOf") {
                queue.extend(members.iter().filter_map(|member| util::str_at(member, "$ref").and_then(schema_name)));
            }
        }
    }
    // The map gives no order, and the output must be the same each time.
    mappings.sort_by(|a, b| (&a.base, &a.old).cmp(&(&b.base, &b.old)));
    mappings
}

/// Adds the mappings to the 3.0 discriminators. A value that is mapped
/// already keeps its mapping.
fn add_discriminator_mappings(schemas: &mut Members, mappings: Vec<Mapping>, notes: &mut Vec<Note>) {
    for Mapping { base, old, new } in mappings {
        let Some((_, schema)) = schemas.iter_mut().find(|(name, _)| **name == *base) else {
            continue;
        };
        let Some(discriminator @ Value::Object(_)) = util::get_mut(schema, "discriminator") else {
            continue;
        };
        if discriminator.get("mapping").is_none() {
            util::set(discriminator, "mapping", Value::Object(Vec::new()));
        }
        let Some(mapping @ Value::Object(_)) = util::get_mut(discriminator, "mapping") else {
            continue;
        };
        if mapping.get(&old).is_some() {
            continue;
        }
        util::set(mapping, &old, util::string(&util::child_pointer("#/components/schemas", &new)));
        notes.push(Note::info(
            util::child_pointer(&util::child_pointer("#/definitions", &base), "discriminator"),
            format!("The value `{old}` names the definition that is now `{new}`, so the discriminator gets a `mapping` for it."),
        ));
    }
}

// --- security -----------------------------------------------------------------

fn convert_security_scheme(scheme: &mut Value, pointer: &str, notes: &mut Vec<Note>) {
    match util::str_at(scheme, "type") {
        Some("basic") => {
            util::set(scheme, "type", util::string("http"));
            put_in_place_of(scheme, &[], "scheme", util::string("basic"));
        }
        Some("oauth2") => {
            let name = match util::str_at(scheme, "flow") {
                Some("implicit") => "implicit",
                Some("password") => "password",
                Some("application") => "clientCredentials",
                Some("accessCode") => "authorizationCode",
                // No flow that 3.0 knows: the scheme stays as it is, which
                // 3.0 does not accept, so the reader must know.
                _ => {
                    notes.push(Note::warning(
                        pointer,
                        "The OAuth2 scheme has no `flow` that OpenAPI 3.0 knows, so it gets no `flows`. It is kept as it is.",
                    ));
                    return;
                }
            };
            let mut flow: Members = Vec::new();
            for key in ["authorizationUrl", "tokenUrl"] {
                if let Some(Value::String(_)) = scheme.get(key)
                    && let Some(url) = util::remove(scheme, key)
                {
                    flow.push((key.into(), url));
                }
            }
            let scopes = take_object(scheme, "scopes").unwrap_or(Value::Object(Vec::new()));
            flow.push(("scopes".into(), scopes));
            let flows = Value::Object(vec![(name.into(), Value::Object(flow))]);
            put_in_place_of(scheme, &["flow"], "flows", flows);
        }
        _ => {}
    }
}

/// Gives the keys of each Security Requirement the new names of the schemes.
fn rename_security(security: Option<&mut Value>, names: &HashMap<String, String>) {
    let Some(Value::Array(requirements)) = security else {
        return;
    };
    if names.is_empty() {
        return;
    }
    for requirement in requirements {
        if let Value::Object(members) = requirement {
            for (name, _) in members.iter_mut() {
                if let Some(new) = names.get(&**name) {
                    *name = new.as_str().into();
                }
            }
        }
    }
}

// --- parameters and headers ---------------------------------------------------

/// How an array is written, from `collectionFormat`: `style`, `explode`, and
/// whether 3.0 cannot say the format.
struct ArrayStyle {
    style: Option<&'static str>,
    explode: Option<bool>,
    lost: bool,
}

/// `in_query` is also for a field of a URL-encoded form, which is written as
/// a query string.
fn array_style(format: Option<&Value>, in_query: bool) -> ArrayStyle {
    let lost = ArrayStyle { style: None, explode: None, lost: true };
    let name = match format {
        None => None,
        Some(Value::String(name)) => Some(&**name),
        Some(_) => return lost,
    };
    let (style, explode) = match (in_query, name) {
        // 2.0 joins with commas when it says nothing. 3.0 repeats the name
        // when it says nothing, so `explode: false` must be written.
        (true, None | Some("csv")) => (Some("form"), Some(false)),
        (true, Some("ssv")) => (Some("spaceDelimited"), None),
        (true, Some("pipes")) => (Some("pipeDelimited"), None),
        (true, Some("multi")) => (Some("form"), Some(true)),
        // A header and a path parameter join with commas in both versions.
        (false, None) => (None, None),
        (false, Some("csv")) => (Some("simple"), None),
        (false, Some("multi")) => (None, Some(true)),
        _ => return lost,
    };
    ArrayStyle { style, explode, lost: false }
}

/// 3.0 cannot say how an array in an array is written. Returns whether a
/// `collectionFormat` in `items` was set aside as `x-collectionFormat`.
fn set_aside_nested_formats(schema: &mut Value) -> bool {
    let mut found = false;
    let mut current = util::get_mut(schema, "items");
    while let Some(items) = current {
        found |= util::rename(items, "collectionFormat", "x-collectionFormat");
        current = util::get_mut(items, "items");
    }
    found
}

const NESTED_FORMAT: &str = "OpenAPI 3.0 cannot say how an array in an array is written. `collectionFormat` of `items` is kept as `x-collectionFormat`.";

fn lost_format_message(format: &Value) -> String {
    format!(
        "OpenAPI 3.0 has no style for `collectionFormat: {}` here. It is kept as `x-collectionFormat`.",
        util::as_str(format).map(str::to_string).unwrap_or_else(|| format.to_json(0))
    )
}

/// Moves `type`, `format`, `items` and the other schema keys of a parameter
/// or a header under `schema`, and turns `collectionFormat` into `style` and
/// `explode`.
fn lift_schema(holder: &mut Value, in_query: bool, pointer: &str, place: Place, moves: &mut Moves, notes: &mut Vec<Note>) {
    let Some(members) = util::members_mut(holder) else {
        return;
    };
    let has = |key: &str| members.iter().any(|(name, _)| &**name == key);
    if has("$ref") || !members.iter().any(|(name, _)| SCHEMA_KEYS.contains(&&**name)) {
        return;
    }
    if members.iter().any(|(name, value)| &**name == "schema" && !matches!(value, Value::Object(_))) {
        return;
    }

    let mut lifted: Members = Vec::new();
    let mut at = None;
    let mut format = None;
    for (key, value) in std::mem::take(members) {
        if SCHEMA_KEYS.contains(&&*key) {
            at.get_or_insert(members.len());
            let schema_place = util::child_pointer(place.new, "schema");
            moves.add(util::child_pointer(place.old, &key), util::child_pointer(&schema_place, &key));
            lifted.push((key, value));
        } else if &*key == "collectionFormat" {
            format = Some(value);
        } else {
            members.push((key, value));
        }
    }

    let mut schema = Value::Object(lifted);
    let is_array = util::str_at(&schema, "type") == Some("array");
    if set_aside_nested_formats(&mut schema) {
        notes.push(Note::warning(pointer, NESTED_FORMAT));
    }
    fix_schema(&mut schema);
    // 2.0 allows `type: file` only on a form field, but 3.0 has no `file`
    // anywhere, so a stray one becomes the bytes of a string too.
    walk_schema(&mut schema, 0, &mut file_to_binary);

    // `collectionFormat` says something only for an array.
    let mut extra: Members = Vec::new();
    if is_array {
        let style = array_style(format.as_ref(), in_query);
        if let Some(style) = style.style {
            extra.push(("style".into(), util::string(style)));
        }
        if let Some(explode) = style.explode {
            extra.push(("explode".into(), Value::Bool(explode)));
        }
        if let Some(format) = format.filter(|_| style.lost) {
            notes.push(Note::warning(pointer, lost_format_message(&format)));
            extra.push(("x-collectionFormat".into(), format));
        }
    }

    match members.iter_mut().find(|(name, _)| &**name == "schema") {
        Some((_, existing)) => {
            if let Value::Object(lifted) = schema {
                for (key, value) in lifted {
                    util::set(existing, &key, value);
                }
            }
            members.extend(extra);
        }
        None => {
            let at = at.unwrap_or(members.len()).min(members.len());
            members.splice(at..at, std::iter::once(("schema".into(), schema)).chain(extra));
        }
    }
}

/// The `x-example` of a parameter, a header or a form field, as an example
/// of its schema. 2.0 writes the example of an array as the text that is
/// sent, so it is split at the separator of `collectionFormat`. `None` for
/// an array example that cannot be read that way.
fn schema_example(holder: &Value, example: &Value) -> Option<Value> {
    let Value::String(text) = example else {
        return Some(example.clone());
    };
    if util::str_at(holder, "type") != Some("array") {
        return Some(example.clone());
    }
    let separator = match holder.get("collectionFormat") {
        None => Some(','),
        Some(format) => match util::as_str(format)? {
            "csv" => Some(','),
            "ssv" => Some(' '),
            "tsv" => Some('\t'),
            "pipes" => Some('|'),
            // Each value is sent on its own, so one text is one value.
            "multi" => None,
            _ => return None,
        },
    };
    let parts: Vec<&str> = match separator {
        _ if text.is_empty() => Vec::new(),
        Some(separator) => text.split(separator).collect(),
        None => vec![text],
    };
    let item_type = holder.get("items").map_or(Some("string"), |items| util::str_at(items, "type"));
    let item = |part: &str| match item_type {
        None | Some("string") => Some(util::string(part)),
        Some("integer" | "number" | "boolean") => {
            // The text of a JSON number or boolean is the same as in a query.
            let value = Value::parse(part.trim().to_string()).ok()?;
            let fits = match (&value, item_type) {
                (Value::Bool(_), Some("boolean")) => true,
                (Value::Number(number), Some("integer")) => !number.contains(['.', 'e', 'E']),
                (Value::Number(_), Some("number")) => true,
                _ => false,
            };
            fits.then_some(value)
        }
        _ => None,
    };
    parts.into_iter().map(item).collect::<Option<Vec<Value>>>().map(Value::Array)
}

/// Turns `x-example` into `example`, which a 3.0 parameter and header have.
fn convert_x_example(holder: &mut Value, pointer: &str, notes: &mut Vec<Note>) {
    let Some(example) = holder.get("x-example") else {
        return;
    };
    if holder.get("example").is_some() {
        return;
    }
    match schema_example(holder, example) {
        Some(example) => {
            util::rename(holder, "x-example", "example");
            util::set(holder, "example", example);
        }
        None => notes.push(Note::warning(
            pointer,
            "The `x-example` of this array cannot be split into items, so it stays `x-example`.",
        )),
    }
}

/// The header parameters that 3.0 ignores (3.0.4 Parameter Object, `name`).
const IGNORED_HEADERS: [&str; 3] = ["Accept", "Content-Type", "Authorization"];

/// A parameter in `query`, `header` or `path`.
fn convert_parameter(parameter: &mut Value, pointer: &str, place: Place, moves: &mut Moves, notes: &mut Vec<Note>) {
    if !matches!(parameter, Value::Object(_)) || parameter.get("$ref").is_some() {
        return;
    }
    // These `x-` keys are how a 2.0 document says a thing that only 3.0 has.
    if matches!(parameter.get("x-deprecated"), Some(Value::Bool(_))) {
        rename_if_free(parameter, "x-deprecated", "deprecated");
    }
    convert_x_example(parameter, pointer, notes);

    let location = util::str_at(parameter, "in").map(str::to_string);
    let name = util::str_at(parameter, "name").map(str::to_string);
    if location.as_deref() == Some("header")
        && let Some(name) = name.as_deref()
        && let Some(header) = IGNORED_HEADERS.iter().find(|header| header.eq_ignore_ascii_case(name))
    {
        // The meaning has no safe place in 3.0: the media types are in
        // `content`, and a credential is a security scheme. The parameter
        // stays, so nothing is lost, but the reader must know.
        notes.push(Note::warning(
            pointer,
            format!(
                "OpenAPI 3.0 ignores a header parameter named `{header}`. It is kept, but tools do not read it. \
                 3.0 says media types in `content` and credentials with a security scheme."
            ),
        ));
    }
    // 3.0, like 2.0, wants a path parameter to be required. A path cannot
    // leave out a part of itself, so the meaning is the same.
    if location.as_deref() == Some("path") && parameter.get("required") != Some(&Value::Bool(true)) {
        util::set(parameter, "required", Value::Bool(true));
        notes.push(Note::warning(pointer, "A path parameter must be required. It gets `required: true`."));
    }

    let in_query = location.as_deref() == Some("query");
    lift_schema(parameter, in_query, pointer, place, moves, notes);

    // 3.0 wants a `schema` or a `content` for each parameter. A parameter
    // with no `type` (not valid 2.0) says nothing about its value, which is
    // the empty schema.
    if parameter.get("schema").is_none() && parameter.get("content").is_none() {
        util::set(parameter, "schema", Value::Object(Vec::new()));
        notes.push(Note::warning(pointer, "The parameter has no `type`. It gets the empty schema, which allows any value."));
    }
}

/// Converts the items of a `parameters` list in place, and takes out the
/// body and form parameters: they are a request body in 3.0. The holder
/// stays where it is, so `pointer` is where it is before and after.
fn split_parameters(
    holder: &mut Value,
    pointer: &str,
    context: &Context,
    moves: &mut Moves,
    notes: &mut Vec<Note>,
) -> Vec<BodySource> {
    let mut sources = Vec::new();
    let Some(Value::Array(items)) = util::get_mut(holder, "parameters") else {
        return sources;
    };
    let pointer = util::child_pointer(pointer, "parameters");
    for (index, mut item) in std::mem::take(items).into_iter().enumerate() {
        let old = util::child_pointer(&pointer, &index.to_string());
        // A parameter that stays moves up by the body and form parameters
        // before it.
        let new = util::child_pointer(&pointer, &items.len().to_string());
        let shared = util::str_at(&item, "$ref").and_then(|text| text.strip_prefix(REQUEST_BODY_REFS)).map(str::to_string);
        match shared.map(|name| (context.bodies.get(&name), name)) {
            Some((Some(value), name)) => {
                sources.push(BodySource { value: value.clone(), pointer: old.clone(), place: old, shared: Some(name) });
            }
            // A reference to nothing stays where it is.
            Some((None, _)) => {
                moves.add(old, new);
                items.push(item);
            }
            None if is_body_or_form(&item) => sources.push(BodySource { value: item, pointer: old.clone(), place: old, shared: None }),
            None => {
                convert_parameter(&mut item, &old, Place { old: &old, new: &new }, moves, notes);
                moves.add(old, new);
                items.push(item);
            }
        }
    }
    sources
}

// --- request bodies -----------------------------------------------------------

/// A body or form parameter in its 2.0 form.
struct BodySource {
    value: Value,
    /// Where it is in the source, for the notes.
    pointer: String,
    /// Where it is as the references read it after `rewrite_ref`.
    place: String,
    /// The name in `components.requestBodies`, when the parameter is a
    /// reference to a shared one.
    shared: Option<String>,
}

impl BodySource {
    fn location(&self) -> Option<&str> {
        util::str_at(&self.value, "in")
    }

    fn name(&self) -> Option<&str> {
        util::str_at(&self.value, "name")
    }
}

/// The Request Body Object for the body and form parameters of one
/// operation. `consumes` is what applies to the operation. `place` is where
/// the request body goes, when it is not a copy, so that a reference to the
/// schema of the body parameter can follow it.
fn build_request_body(
    sources: &[&BodySource],
    consumes: &[String],
    place: Option<&str>,
    moves: &mut Moves,
    notes: &mut Vec<Note>,
) -> Option<Value> {
    let mut members: Members = Vec::new();
    let mut content: Members = Vec::new();
    let mut required = None;
    let mut extensions: Members = Vec::new();

    let mut bodies = sources.iter().filter(|source| source.location() == Some("body"));
    if let Some(body) = bodies.next() {
        if let Some(description) = body.value.get("description") {
            members.push(("description".into(), description.clone()));
        }
        let mut schema = body.value.get("schema").cloned().unwrap_or(Value::Object(Vec::new()));
        fix_schema(&mut schema);
        walk_schema(&mut schema, 0, &mut file_to_binary);
        let json = ["application/json".to_string()];
        let media_types = if consumes.is_empty() { &json[..] } else { consumes };
        if let (Some(place), Some(first)) = (place, media_types.first()) {
            let media = util::child_pointer(&util::child_pointer(place, "content"), first);
            moves.add(util::child_pointer(&body.place, "schema"), util::child_pointer(&media, "schema"));
        }
        // `x-examples` of a body parameter has the shape of the `examples`
        // of a 2.0 response: one example for each media type.
        let mut examples: Members = match body.value.get("x-examples") {
            Some(Value::Object(examples)) => examples.clone(),
            _ => Vec::new(),
        };
        let had_examples = !examples.is_empty();
        for media_type in media_types {
            let mut media: Members = vec![("schema".into(), schema.clone())];
            if let Some(at) = examples.iter().position(|(name, _)| **name == **media_type) {
                let example = examples.remove(at).1;
                media.push(("examples".into(), util::object(vec![("example", util::object(vec![("value", example)]))])));
            }
            content.push((media_type.as_str().into(), Value::Object(media)));
        }
        if had_examples && !examples.is_empty() {
            notes.push(Note::warning(
                body.pointer.as_str(),
                "Some `x-examples` are for a media type that the operation does not consume. They stay in `x-examples`.",
            ));
        }
        required = body.value.get("required").cloned();
        // 3.0 has no name for a body. Generated code uses it as the name of
        // an argument, so it is kept.
        if let Some(name) = body.name() {
            extensions.push((BODY_NAME_KEY.into(), util::string(name)));
        }
        let own = util::members(&body.value).into_iter().flatten();
        for (key, value) in own.filter(|(key, _)| key.starts_with("x-") && &**key != BODY_NAME_KEY) {
            match &**key {
                // Moved into `content` above. What is left stays.
                "x-examples" if had_examples => {
                    if !examples.is_empty() {
                        extensions.push((key.clone(), Value::Object(std::mem::take(&mut examples))));
                    }
                }
                _ => extensions.push((key.clone(), value.clone())),
            }
        }
    }
    for extra in bodies {
        notes.push(Note::warning(
            extra.pointer.as_str(),
            "An operation has one request body. This second body parameter is lost.",
        ));
    }

    let forms: Vec<&BodySource> = sources.iter().copied().filter(|source| source.location() == Some("formData")).collect();
    if let Some(first) = forms.first() {
        let has_file = forms.iter().any(|form| is_file_or_files(&form.value));
        // A media type can have parameters, as `multipart/form-data;
        // charset=utf-8`, and is kept as it is written.
        let mut media_types: Vec<&str> = consumes
            .iter()
            .map(String::as_str)
            .filter(|media_type| [URL_ENCODED, MULTIPART].contains(&essence(media_type).as_str()))
            .collect();
        if media_types.is_empty() {
            // A file can go only in a multipart form.
            media_types.push(if has_file { MULTIPART } else { URL_ENCODED });
        }
        // The schema keys of a form field are now in a property of the form
        // schema, under the first media type, so a reference to one follows.
        if let (Some(place), Some(first)) = (place, media_types.first()) {
            let media = util::child_pointer(&util::child_pointer(place, "content"), first);
            let properties = util::child_pointer(&util::child_pointer(&media, "schema"), "properties");
            for form in &forms {
                let (Some(name), Some(members)) = (form.name(), util::members(&form.value)) else {
                    continue;
                };
                let property = util::child_pointer(&properties, name);
                for (key, _) in members.iter().filter(|(key, _)| SCHEMA_KEYS.contains(&&**key)) {
                    moves.add(util::child_pointer(&form.place, key), util::child_pointer(&property, key));
                }
            }
        }
        for media_type in media_types {
            if content.iter().any(|(known, _)| &**known == media_type) {
                notes.push(Note::warning(
                    first.pointer.as_str(),
                    format!("The operation has a body parameter for `{media_type}` too. The form parameters are lost."),
                ));
                continue;
            }
            let url_encoded = essence(media_type) == URL_ENCODED;
            content.push((media_type.into(), form_media_type(&forms, url_encoded, notes)));
        }
        let any_required = forms.iter().any(|form| form.value.get("required") == Some(&Value::Bool(true)));
        if required.is_none() && any_required {
            required = Some(Value::Bool(true));
        }
    }

    if content.is_empty() {
        return None;
    }
    members.push(("content".into(), Value::Object(content)));
    if let Some(required) = required {
        members.push(("required".into(), required));
    }
    members.extend(extensions);
    Some(Value::Object(members))
}

/// The Media Type Object of a form: one object schema with a property for
/// each form parameter.
fn form_media_type(forms: &[&BodySource], url_encoded: bool, notes: &mut Vec<Note>) -> Value {
    let mut properties = Value::Object(Vec::new());
    let mut required = Vec::new();
    let mut encoding: Members = Vec::new();

    for form in forms {
        let pointer = form.pointer.as_str();
        let (Some(name), Some(source)) = (form.name(), util::members(&form.value)) else {
            push_once(notes, Note::warning(pointer, "A form parameter with no name cannot be a property. It is lost."));
            continue;
        };

        let mut property: Members = Vec::new();
        let mut format = None;
        let has_example = form.value.get("example").is_some();
        for (key, value) in source {
            match &**key {
                "name" | "in" => {}
                "required" => {
                    if *value == Value::Bool(true) {
                        required.push(util::string(name));
                    }
                }
                "collectionFormat" => format = Some(value),
                "x-example" if !has_example => match schema_example(&form.value, value) {
                    Some(example) => property.push(("example".into(), example)),
                    None => {
                        property.push((key.clone(), value.clone()));
                        push_once(
                            notes,
                            Note::warning(pointer, "The `x-example` of this array cannot be split into items, so it stays `x-example`."),
                        );
                    }
                },
                key if key == "description" || key == "example" || key.starts_with("x-") || SCHEMA_KEYS.contains(&key) => {
                    property.push((key.into(), value.clone()));
                }
                // Such as `allowEmptyValue`: not a key of a schema.
                key => {
                    property.push((format!("x-{key}").into(), value.clone()));
                    push_once(
                        notes,
                        Note::warning(pointer, format!("`{key}` has no place on a form property. It is kept as `x-{key}`.")),
                    );
                }
            }
        }

        let mut property = Value::Object(property);
        let is_files = is_file_or_files(&property);
        let is_array = util::str_at(&property, "type") == Some("array");
        if set_aside_nested_formats(&mut property) {
            push_once(notes, Note::warning(pointer, NESTED_FORMAT));
        }
        fix_schema(&mut property);
        // An array of files is common for an upload of several files, and
        // 3.0 says it as an array of binary strings.
        walk_schema(&mut property, 0, &mut file_to_binary);

        if is_array {
            let lost = if url_encoded {
                let style = array_style(format, true);
                // `form` with `explode: true` is what 3.0 does with no
                // `encoding`, so `multi` needs none.
                if !style.lost && style.explode != Some(true) {
                    let mut entry: Members = Vec::new();
                    if let Some(style) = style.style {
                        entry.push(("style".into(), util::string(style)));
                    }
                    if let Some(explode) = style.explode {
                        entry.push(("explode".into(), Value::Bool(explode)));
                    }
                    encoding.push((name.into(), Value::Object(entry)));
                }
                style.lost
            } else {
                // A multipart form of 3.0 has one part for each item, which
                // is `multi`. It has no other way. With no format 2.0 joins
                // the items with commas (`csv`), except files, which cannot
                // be joined and so are one part each.
                match format {
                    Some(value) => util::as_str(value) != Some("multi"),
                    None => !is_files,
                }
            };
            if lost {
                let csv = util::string("csv");
                let format = format.unwrap_or(&csv);
                util::set(&mut property, "x-collectionFormat", format.clone());
                push_once(notes, Note::warning(pointer, lost_format_message(format)));
            }
        }
        util::set(&mut properties, name, property);
    }

    let mut schema: Members = vec![("type".into(), util::string("object")), ("properties".into(), properties)];
    if !required.is_empty() {
        schema.push(("required".into(), Value::Array(required)));
    }
    let mut media_type: Members = vec![("schema".into(), Value::Object(schema))];
    if !encoding.is_empty() {
        media_type.push(("encoding".into(), Value::Object(encoding)));
    }
    Value::Object(media_type)
}

// --- responses ----------------------------------------------------------------

/// What a response schema is, to choose a media type when no `produces`
/// applies.
#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Object,
    Array,
    File,
    Other,
}

impl Kind {
    fn media_type(self) -> &'static str {
        match self {
            Kind::Object | Kind::Array => "application/json",
            Kind::File => "application/octet-stream",
            Kind::Other => "*/*",
        }
    }
}

/// The value that a `$ref` to `#/components/schemas/...` names.
fn resolve_schema<'a>(schemas: &'a Value, reference: &str) -> Option<&'a Value> {
    let rest = reference.strip_prefix("#/components/schemas/")?;
    rest.split('/').try_fold(schemas, |value, part| {
        let key = pointer_key(&percent_decode(part));
        match value {
            Value::Array(items) => items.get(key.parse::<usize>().ok()?),
            value => value.get(&key),
        }
    })
}

/// The references that `schema_kind` follows. `seen` has the references on
/// the way here, to stop at a cycle. `known` has the kind of each reference
/// that the walk has already read, so a schema that many paths reach is read
/// once. Without it a chain of shared references takes exponential time.
/// `cut` is set when the depth limit stops a walk. That limit depends on
/// the way to a reference, not on the reference. So `known` also keeps the
/// depth at which a cut kind was read, and the kind is used again only at
/// that depth or deeper. A kind with no cut keeps `None`. Each reference is
/// then read again at most once for each depth, so the time stays bounded.
#[derive(Default)]
struct KindWalk<'a> {
    seen: Vec<&'a str>,
    known: HashMap<&'a str, (Kind, Option<usize>)>,
    cut: bool,
}

fn schema_kind<'a>(schema: &'a Value, schemas: &'a Value, walk: &mut KindWalk<'a>, depth: usize) -> Kind {
    if !matches!(schema, Value::Object(_)) {
        return Kind::Other;
    }
    if depth >= MAX_DEPTH {
        walk.cut = true;
        return Kind::Other;
    }
    if let Some(reference) = util::str_at(schema, "$ref") {
        if let Some((kind, cut_at)) = walk.known.get(reference) {
            match cut_at {
                None => return *kind,
                Some(at) if depth >= *at => {
                    walk.cut = true;
                    return *kind;
                }
                Some(_) => {}
            }
        }
        if walk.seen.contains(&reference) {
            return Kind::Other;
        }
        let Some(target) = resolve_schema(schemas, reference) else {
            return Kind::Other;
        };
        let cut_before = std::mem::take(&mut walk.cut);
        walk.seen.push(reference);
        let kind = schema_kind(target, schemas, walk, depth + 1);
        walk.seen.pop();
        walk.known.insert(reference, (kind, walk.cut.then_some(depth)));
        walk.cut |= cut_before;
        return kind;
    }
    match schema.get("type") {
        Some(Value::String(name)) => {
            return match &**name {
                "object" => Kind::Object,
                "array" => Kind::Array,
                "file" => Kind::File,
                _ => Kind::Other,
            };
        }
        Some(_) => return Kind::Other,
        None => {}
    }
    if schema.get("properties").is_some() || schema.get("additionalProperties").is_some() {
        return Kind::Object;
    }
    if schema.get("items").is_some() {
        return Kind::Array;
    }
    // A schema that only joins others is what its members are. A wrapper
    // around a string stays a string.
    let mut found = Kind::Other;
    for key in ["allOf", "anyOf", "oneOf"] {
        if let Some(Value::Array(members)) = schema.get(key) {
            for member in members {
                match schema_kind(member, schemas, walk, depth + 1) {
                    Kind::Object => return Kind::Object,
                    Kind::Array => found = Kind::Array,
                    _ => {}
                }
            }
        }
    }
    found
}

/// A media type that a JSON example can go under: a JSON type, or a range
/// that includes JSON.
fn can_hold_json(media_type: &str) -> bool {
    let essence = media_type.split(';').next().unwrap_or_default().trim().to_ascii_lowercase();
    essence.contains("json") || essence == "*/*" || essence == "application/*"
}

fn example_holder(value: Value) -> Value {
    util::object(vec![("response", util::object(vec![("value", value)]))])
}

/// `schema` and `examples` of a response become `content`, and each header
/// gets a `schema`.
///
/// `listed` has the `produces` that applies. With `None` no `produces` can
/// apply, and the media type is chosen from the examples or the schema.
/// 2.0 then says nothing about the media type, and `*/*` would hide a JSON
/// schema from every reader that looks under `application/json`.
///
/// `place` is where the response is, as the references read it, before and
/// after: the response itself does not move.
fn convert_response(
    response: &mut Value,
    listed: Option<&[String]>,
    pointer: &str,
    place: &str,
    context: &Context,
    moves: &mut Moves,
    notes: &mut Vec<Note>,
) {
    if !matches!(response, Value::Object(_)) || response.get("$ref").is_some() {
        return;
    }
    let content_place = util::child_pointer(place, "content");

    let mut old = Vec::new();
    let mut schema = None;
    if let Some(value @ Value::Object(_)) = util::get_mut(response, "schema") {
        schema = Some(std::mem::replace(value, Value::Null));
        old.push("schema");
    }
    let mut examples: Members = Vec::new();
    if let Some(Value::Object(members)) = util::get_mut(response, "examples") {
        examples = std::mem::take(members);
        old.push("examples");
    }
    // A key with no `/` is not a media type. Some documents name the fields
    // of the example there, so these keys together are taken as one example.
    let (examples, stray): (Members, Members) = examples.into_iter().partition(|(name, _)| name.contains('/'));
    let mut examples = examples;

    let mut content: Members = Vec::new();
    if let Some(mut schema) = schema {
        fix_schema(&mut schema);
        let kind = match listed {
            Some(_) => None,
            None => Some(schema_kind(&schema, context.schemas, &mut KindWalk::default(), 0)),
        };
        // After the kind is known: it reads `type: file` at the top.
        walk_schema(&mut schema, 0, &mut file_to_binary);
        let media_types: Vec<String> = match (listed, kind) {
            (Some([]), _) => vec!["*/*".to_string()],
            (Some(list), _) => list.to_vec(),
            // The names of the examples are the only media types that the
            // response says.
            (None, _) if !examples.is_empty() => examples.iter().map(|(name, _)| name.to_string()).collect(),
            (None, kind) => vec![kind.unwrap_or(Kind::Other).media_type().to_string()],
        };
        // A `$ref` to a `file` schema is a file too, so the schema agrees
        // with the media type that was chosen for it.
        if util::str_at(&schema, "type") == Some("file") || kind == Some(Kind::File) {
            schema = binary_schema();
        }
        // In 2.0 the schema is the schema of the response whatever its
        // media type, so an example for a media type that `produces` does
        // not list gets the schema too.
        let more: Vec<String> = examples
            .iter()
            .map(|(name, _)| name.to_string())
            .filter(|name| !media_types.contains(name))
            .collect();
        for media_type in media_types.into_iter().chain(more) {
            let media_place = util::child_pointer(&content_place, &media_type);
            moves.add(util::child_pointer(place, "schema"), util::child_pointer(&media_place, "schema"));
            let mut media: Members = vec![("schema".into(), schema.clone())];
            if let Some(at) = examples.iter().position(|(name, _)| **name == *media_type) {
                moves.add(
                    util::child_pointer(&util::child_pointer(place, "examples"), &media_type),
                    format!("{media_place}/examples/response/value"),
                );
                media.push(("examples".into(), example_holder(examples.remove(at).1)));
            }
            content.push((media_type.into(), Value::Object(media)));
        }
    }
    // The examples of a response with no schema.
    for (media_type, example) in examples {
        let media_place = util::child_pointer(&content_place, &media_type);
        moves.add(util::child_pointer(&util::child_pointer(place, "examples"), &media_type), format!("{media_place}/examples/response/value"));
        content.push((media_type, util::object(vec![("examples", example_holder(example))])));
    }
    // The keys that are not media types are the fields of one example. The
    // fields of an object are JSON, so the example goes to the first media
    // type that can hold JSON and has no example. With no media type at all
    // it is `application/json`.
    let mut kept_stray = None;
    if !stray.is_empty() {
        let examples_place = util::child_pointer(place, "examples");
        let examples_pointer = util::child_pointer(pointer, "examples");
        if content.is_empty() {
            content.push(("application/json".into(), Value::Object(Vec::new())));
        }
        let free = content.iter_mut().find(|(media_type, media)| can_hold_json(media_type) && media.get("examples").is_none());
        match free {
            Some((media_type, media)) => {
                let value_place = format!("{}/examples/response/value", util::child_pointer(&content_place, media_type));
                for (name, _) in &stray {
                    moves.add(util::child_pointer(&examples_place, name), util::child_pointer(&value_place, name));
                }
                notes.push(Note::warning(
                    &examples_pointer,
                    format!("The keys of `examples` that are not media types are taken as the fields of one example for `{media_type}`."),
                ));
                if let Value::Object(members) = media {
                    members.push(("examples".into(), example_holder(Value::Object(stray))));
                }
            }
            None => {
                // The first `x-examples` name that the response does not use.
                let key = (1..)
                    .map(|n: usize| if n == 1 { "x-examples".to_string() } else { format!("x-examples-{n}") })
                    .find(|key| response.get(key).is_none())
                    .unwrap_or_default();
                let kept_place = util::child_pointer(place, &key);
                for (name, _) in &stray {
                    moves.add(util::child_pointer(&examples_place, name), util::child_pointer(&kept_place, name));
                }
                notes.push(Note::warning(
                    &examples_pointer,
                    format!("The keys of `examples` that are not media types are kept as `{key}`, because no JSON media type in `content` is free for them."),
                ));
                kept_stray = Some((key, Value::Object(stray)));
            }
        }
    }
    if content.is_empty() {
        for key in old {
            util::remove(response, key);
        }
    } else {
        put_in_place_of(response, &old, "content", Value::Object(content));
    }
    if let Some((key, kept)) = kept_stray {
        util::set(response, &key, kept);
    }

    if let Some(Value::Object(headers)) = util::get_mut(response, "headers") {
        let pointer = util::child_pointer(pointer, "headers");
        let headers_place = util::child_pointer(place, "headers");
        for (name, header) in headers.iter_mut() {
            let pointer = util::child_pointer(&pointer, name);
            let place = util::child_pointer(&headers_place, name);
            // A 3.0 Header Object has `example`, as a parameter has.
            if matches!(header, Value::Object(_)) && header.get("$ref").is_none() {
                convert_x_example(header, &pointer, notes);
            }
            lift_schema(header, false, &pointer, Place { old: &place, new: &place }, moves, notes);
        }
    }
}

/// The name of the shared response that `response` is a reference to.
fn shared_response_name(response: &Value) -> Option<String> {
    let rest = util::str_at(response, "$ref")?.strip_prefix("#/components/responses/")?;
    (!rest.contains('/')).then(|| pointer_key(&percent_decode(rest)))
}

// --- paths --------------------------------------------------------------------

fn is_operation_key(key: &str) -> bool {
    util::METHODS.contains(&key) || key == "x-amazon-apigateway-any-method"
}

/// The value that a local JSON pointer names in `document`. A part can have
/// `%` escapes.
fn resolve_pointer<'a>(document: &'a Value, reference: &str) -> Option<&'a Value> {
    let rest = reference.strip_prefix("#/")?;
    rest.split('/').try_fold(document, |value, part| {
        let key = pointer_key(&percent_decode(part));
        match value {
            Value::Array(items) => items.get(key.parse::<usize>().ok()?),
            value => value.get(&key),
        }
    })
}

/// A parameter in a `parameters` list that is to be written out in full.
struct Inline {
    paths: &'static str,
    path: String,
    /// The operation, or `None` for the parameters of the path.
    method: Option<String>,
    at: usize,
    value: Value,
}

/// A body or form parameter is a request body in 3.0, so it leaves its
/// `parameters` list. A `$ref` to one in another list of `paths` would then
/// name nothing, or the parameter that takes its index. So each such
/// reference is written out as a copy of the 2.0 parameter first, which the
/// operation then turns into its request body.
fn inline_body_refs(document: &mut Value, notes: &mut Vec<Note>) {
    let mut found: Vec<Inline> = Vec::new();
    for paths in ["paths", "x-ms-paths"] {
        let Some(Value::Object(items)) = document.get(paths) else {
            continue;
        };
        for (path, item) in items.iter().filter(|(path, _)| !path.starts_with("x-")) {
            let operations = util::members(item).into_iter().flatten().filter(|(key, _)| is_operation_key(key));
            let holders = std::iter::once((None, item)).chain(operations.map(|(key, operation)| (Some(key.to_string()), operation)));
            for (method, holder) in holders {
                let Some(Value::Array(list)) = holder.get("parameters") else {
                    continue;
                };
                for (at, parameter) in list.iter().enumerate() {
                    let Some(reference) = util::str_at(parameter, "$ref") else {
                        continue;
                    };
                    if !reference.starts_with("#/paths/") && !reference.starts_with("#/x-ms-paths/") {
                        continue;
                    }
                    // The target can itself be a reference to a shared body
                    // parameter, which leaves the list too.
                    let leaves = |target: &Value| match util::str_at(target, "$ref") {
                        Some(next) => next.starts_with(REQUEST_BODY_REFS),
                        None => is_body_or_form(target),
                    };
                    if let Some(target) = resolve_pointer(document, reference).filter(|target| leaves(target)) {
                        found.push(Inline { paths, path: path.to_string(), method: method.clone(), at, value: target.clone() });
                    }
                }
            }
        }
    }
    for Inline { paths, path, method, at, value } in found {
        let item = util::get_mut(document, paths).and_then(|items| util::get_mut(items, &path));
        let holder = match (&method, item) {
            (Some(method), Some(item)) => util::get_mut(item, method),
            (None, item) => item,
            (Some(_), None) => None,
        };
        let Some(Value::Array(list)) = holder.and_then(|holder| util::get_mut(holder, "parameters")) else {
            continue;
        };
        if let Some(parameter) = list.get_mut(at) {
            *parameter = value;
            let mut pointer = util::child_pointer(&format!("#/{}", util::pointer_part(paths)), &path);
            if let Some(method) = &method {
                pointer = util::child_pointer(&pointer, method);
            }
            notes.push(Note::info(
                util::child_pointer(&util::child_pointer(&pointer, "parameters"), &at.to_string()),
                "The reference to a body or form parameter in `paths` is written out here, as that parameter is now part of a request body.",
            ));
        }
    }
}

fn convert_path_item(item: &mut Value, pointer: &str, context: &Context, moves: &mut Moves, notes: &mut Vec<Note>) {
    if !matches!(item, Value::Object(_)) {
        return;
    }
    x_servers(item);
    // These `x-` keys are how a 2.0 document says a thing that only a Path
    // Item of 3.0 has, as swagger2openapi reads them.
    if matches!(item.get("x-trace"), Some(Value::Object(_))) {
        rename_if_free(item, "x-trace", "trace");
    }
    for (from, to) in [("x-summary", "summary"), ("x-description", "description")] {
        if matches!(item.get(from), Some(Value::String(_))) {
            rename_if_free(item, from, to);
        }
    }

    // A body or form parameter of the path is part of the request body of
    // each operation.
    let shared = split_parameters(item, pointer, context, moves, notes);
    if matches!(item.get("parameters"), Some(Value::Array(items)) if items.is_empty()) && !shared.is_empty() {
        util::remove(item, "parameters");
    }

    let mut operations = 0;
    if let Some(members) = util::members_mut(item) {
        for (key, operation) in members.iter_mut() {
            if is_operation_key(key) && matches!(operation, Value::Object(_)) {
                operations += 1;
                convert_operation(operation, &shared, &util::child_pointer(pointer, key), context, moves, notes);
            }
        }
    }
    if operations == 0 {
        for source in &shared {
            notes.push(Note::warning(
                source.pointer.as_str(),
                "The path has no operation to take this body or form parameter. It is lost.",
            ));
        }
    }
}

fn convert_operation(
    operation: &mut Value,
    of_path: &[BodySource],
    pointer: &str,
    context: &Context,
    moves: &mut Moves,
    notes: &mut Vec<Note>,
) {
    read_media_lists(operation, pointer, notes);
    let own = split_parameters(operation, pointer, context, moves, notes);
    let no_parameters_left = matches!(operation.get("parameters"), Some(Value::Array(items)) if items.is_empty());

    // A parameter of the operation takes the place of one of the path with
    // the same name and location. A body has no name that counts.
    let hidden = |source: &BodySource| {
        own.iter().any(|other| {
            other.location() == source.location() && (source.location() == Some("body") || other.name() == source.name())
        })
    };
    let sources: Vec<&BodySource> = of_path.iter().filter(|source| !hidden(source)).chain(own.iter()).collect();

    let own_consumes = string_list(operation.get("consumes"));
    // The shared request body was made with `consumes` of the root. It is
    // right for an operation with no `consumes` of its own.
    let shared = match sources.as_slice() {
        [only] if !is_list(operation.get("consumes")) => only.shared.as_deref(),
        _ => None,
    };
    let request_body = match shared {
        _ if sources.is_empty() => None,
        Some(name) => Some(util::object(vec![("$ref", util::string(&format!("{REQUEST_BODY_REFS}{name}")))])),
        None => {
            let consumes = own_consumes.as_deref().or(context.consumes).unwrap_or(&[]);
            let place = util::child_pointer(pointer, "requestBody");
            build_request_body(&sources, consumes, Some(&place), moves, notes)
        }
    };

    if no_parameters_left && !own.is_empty() {
        match request_body {
            Some(body) => put_in_place_of(operation, &["parameters"], "requestBody", body),
            None => {
                util::remove(operation, "parameters");
            }
        }
    } else if let Some(body) = request_body
        && let Some(members) = util::members_mut(operation)
    {
        members.retain(|(name, _)| &**name != "requestBody");
        let position = |key: &str| members.iter().position(|(name, _)| &**name == key);
        let at = position("parameters").map(|at| at + 1).or(position("responses")).unwrap_or(members.len());
        members.insert(at, ("requestBody".into(), body));
    }

    // `produces` of the operation, or of the root. With neither key the
    // media type is chosen for each response.
    let own_produces = string_list(operation.get("produces"));
    let has_produces = is_list(operation.get("produces")) || context.root_has_produces;
    let listed = has_produces.then(|| own_produces.as_deref().or(context.produces).unwrap_or(&[]));
    // The shared responses have the media types of the root `produces`.
    let root_listed = context.root_has_produces.then(|| context.produces.unwrap_or(&[]));
    let own_differs = is_list(operation.get("produces")) && own_produces.as_deref() != root_listed;
    if let Some(Value::Object(responses)) = util::get_mut(operation, "responses") {
        let pointer = util::child_pointer(pointer, "responses");
        // An `x-` key among the codes is an extension, not a response.
        for (code, response) in responses.iter_mut().filter(|(code, _)| !code.starts_with("x-")) {
            let pointer = util::child_pointer(&pointer, code);
            // A shared response with a body takes the `produces` of the
            // operation that uses it in 2.0, so this operation gets its own
            // copy with its own media types.
            let shared = shared_response_name(response)
                .filter(|_| own_differs)
                .and_then(|name| Some((context.responses.get(&name)?, name)))
                .filter(|(source, _)| source.get("schema").is_some() || source.get("examples").is_some());
            if let Some((source, name)) = shared {
                *response = source.clone();
                notes.push(Note::info(
                    pointer.as_str(),
                    format!(
                        "The shared response `{name}` is written out here, because the `produces` of this operation gives it other media types."
                    ),
                ));
            }
            convert_response(response, listed, &pointer, &pointer, context, moves, notes);
        }
    }

    convert_operation_schemes(operation, pointer, context, notes);
    x_servers(operation);
    remove_media_lists(operation);
    rename_security(util::get_mut(operation, "security"), context.security);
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

    /// A document with one operation `GET /p` that has `operation`.
    fn with_operation(operation: &str) -> String {
        format!(r#"{{"swagger":"2.0","paths":{{"/p":{{"get":{operation}}}}}}}"#)
    }

    fn with_operation_3(operation: &str) -> String {
        format!(r#"{{"openapi":"3.0.4","paths":{{"/p":{{"get":{operation}}}}}}}"#)
    }

    /// Converts a document with one response of `GET /p` and gives back the
    /// `content` of that response.
    fn response_content(extra_root: &str, operation_extra: &str, response: &str) -> String {
        let input = format!(
            r#"{{"swagger":"2.0"{extra_root},"paths":{{"/p":{{"get":{{{operation_extra}"responses":{{"200":{response}}}}}}}}}}}"#
        );
        let (output, _) = run(&input);
        let document = parse(&output);
        let content = document
            .get("paths")
            .and_then(|paths| paths.get("/p"))
            .and_then(|item| item.get("get"))
            .and_then(|operation| operation.get("responses"))
            .and_then(|responses| responses.get("200"))
            .and_then(|response| response.get("content"));
        content.map(|content| content.to_json(0)).unwrap_or_default()
    }

    fn json(text: &str) -> String {
        parse(text).to_json(0)
    }

    fn warnings(notes: &[Note]) -> usize {
        notes.iter().filter(|note| note.level == Level::Warning).count()
    }

    // --- version and nothing to convert ---

    #[test]
    fn sets_the_version_first_and_changes_nothing_else() {
        let notes = check(
            r##"{"info":{"title":"T","version":"1"},"swagger":"2.0","paths":{},"x-a":{"$ref":"#/x"}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"x-a":{"$ref":"#/x"}}"##,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn a_document_that_is_not_an_object_does_not_change() {
        let mut document = parse("[1,2]");
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);
        assert_eq!(document.to_json(0), "[1,2]");
    }

    // --- servers ---

    #[test]
    fn host_base_path_and_schemes_become_servers() {
        let notes = check(
            r#"{"swagger":"2.0","host":"api.example.com","basePath":"/v1","schemes":["https","http"],"paths":{}}"#,
            r#"{"openapi":"3.0.4","servers":[{"url":"https://api.example.com/v1"},{"url":"http://api.example.com/v1"}],"paths":{}}"#,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn a_host_with_no_schemes_is_a_relative_server() {
        check(
            r#"{"swagger":"2.0","host":"api.example.com","basePath":"/","paths":{}}"#,
            r#"{"openapi":"3.0.4","servers":[{"url":"//api.example.com"}],"paths":{}}"#,
        );
    }

    #[test]
    fn a_base_path_with_no_host_is_a_relative_server() {
        check(
            r#"{"swagger":"2.0","basePath":"/v1","paths":{}}"#,
            r#"{"openapi":"3.0.4","servers":[{"url":"/v1"}],"paths":{}}"#,
        );
    }

    #[test]
    fn schemes_with_no_host_are_kept_as_an_extension() {
        let notes = check(
            r#"{"swagger":"2.0","schemes":["https"],"paths":{}}"#,
            r#"{"openapi":"3.0.4","x-schemes":["https"],"paths":{}}"#,
        );
        assert_eq!(notes, vec![Note::warning(
            "#/schemes",
            "`schemes` with no `host` has no place in OpenAPI 3.0. It is kept as `x-schemes`."
        )]);
    }

    #[test]
    fn a_variable_in_the_host_gets_a_default_and_a_warning() {
        let notes = check(
            r#"{"swagger":"2.0","host":"{region}.example.com","schemes":["https"],"paths":{}}"#,
            r#"{"openapi":"3.0.4","servers":[{"url":"https://{region}.example.com","variables":{"region":{"default":"unknown"}}}],"paths":{}}"#,
        );
        assert_eq!(warnings(&notes), 1);
        assert_eq!(notes[0].pointer, "#/host");
    }

    #[test]
    fn operation_schemes_that_differ_become_operation_servers() {
        check(
            r#"{"swagger":"2.0","host":"h","schemes":["https"],"paths":{"/p":{"get":{"schemes":["http"],"responses":{}},"put":{"schemes":["https"],"responses":{}}}}}"#,
            r#"{"openapi":"3.0.4","servers":[{"url":"https://h"}],"paths":{"/p":{"get":{"servers":[{"url":"http://h"}],"responses":{}},"put":{"responses":{}}}}}"#,
        );
    }

    #[test]
    fn x_servers_becomes_servers() {
        check(
            r#"{"swagger":"2.0","x-servers":[{"url":"https://a"}],"paths":{}}"#,
            r#"{"openapi":"3.0.4","servers":[{"url":"https://a"}],"paths":{}}"#,
        );
    }

    // --- definitions and $ref ---

    #[test]
    fn definitions_become_component_schemas_and_refs_follow() {
        check(
            r##"{"swagger":"2.0","paths":{},"definitions":{"Pet":{"type":"object","properties":{"tag":{"$ref":"#/definitions/Tag"}}},"Tag":{"type":"string"}}}"##,
            r##"{"openapi":"3.0.4","paths":{},"components":{"schemas":{"Pet":{"type":"object","properties":{"tag":{"$ref":"#/components/schemas/Tag"}}},"Tag":{"type":"string"}}}}"##,
        );
    }

    #[test]
    fn a_name_that_is_not_valid_is_changed_and_its_refs_follow() {
        let notes = check(
            r##"{"swagger":"2.0","paths":{},"definitions":{"Pet List":{"type":"array","items":{"$ref":"#/definitions/Pet%20List"}},"Map[]":{"$ref":"#/definitions/Pet List"}}}"##,
            r##"{"openapi":"3.0.4","paths":{},"components":{"schemas":{"Pet_List":{"type":"array","items":{"$ref":"#/components/schemas/Pet_List"}},"MapArray":{"$ref":"#/components/schemas/Pet_List"}}}}"##,
        );
        assert_eq!(notes.len(), 2);
        assert!(notes.iter().all(|note| note.level == Level::Info));
        assert_eq!(notes[0].pointer, "#/definitions/Pet List");
    }

    #[test]
    fn a_new_name_that_is_taken_gets_a_number() {
        check(
            r#"{"swagger":"2.0","paths":{},"definitions":{"a_b":{},"a b":{}}}"#,
            r#"{"openapi":"3.0.4","paths":{},"components":{"schemas":{"a_b":{},"a_b2":{}}}}"#,
        );
    }

    #[test]
    fn refs_to_shared_parameters_and_responses_follow() {
        check(
            r##"{"swagger":"2.0","parameters":{"limit":{"name":"limit","in":"query","type":"integer"}},"responses":{"NotFound":{"description":"nf"}},"paths":{"/p":{"get":{"parameters":[{"$ref":"#/parameters/limit"}],"responses":{"404":{"$ref":"#/responses/NotFound"}}}}}}"##,
            r##"{"openapi":"3.0.4","components":{"responses":{"NotFound":{"description":"nf"}},"parameters":{"limit":{"name":"limit","in":"query","schema":{"type":"integer"}}}},"paths":{"/p":{"get":{"parameters":[{"$ref":"#/components/parameters/limit"}],"responses":{"404":{"$ref":"#/components/responses/NotFound"}}}}}}"##,
        );
    }

    #[test]
    fn other_refs_and_extensions_pass_through() {
        check(
            r##"{"swagger":"2.0","paths":{"/p":{"x-ms-x":{"$ref":"#/foo"},"get":{"x-ms-pageable":{"nextLinkName":"next"},"responses":{"200":{"$ref":"other.json#/responses/X"}}}}}}"##,
            r##"{"openapi":"3.0.4","paths":{"/p":{"x-ms-x":{"$ref":"#/foo"},"get":{"x-ms-pageable":{"nextLinkName":"next"},"responses":{"200":{"$ref":"other.json#/responses/X"}}}}}}"##,
        );
    }

    #[test]
    fn x_ms_paths_are_converted_too() {
        check(
            r#"{"swagger":"2.0","paths":{},"x-ms-paths":{"/p?a":{"get":{"parameters":[{"name":"q","in":"query","type":"string"}],"responses":{}}}}}"#,
            r#"{"openapi":"3.0.4","paths":{},"x-ms-paths":{"/p?a":{"get":{"parameters":[{"name":"q","in":"query","schema":{"type":"string"}}],"responses":{}}}}}"#,
        );
    }

    // --- schemas ---

    fn check_definition(input: &str, expected: &str) -> Vec<Note> {
        check(
            &format!(r#"{{"swagger":"2.0","paths":{{}},"definitions":{{"S":{input}}}}}"#),
            &format!(r#"{{"openapi":"3.0.4","paths":{{}},"components":{{"schemas":{{"S":{expected}}}}}}}"#),
        )
    }

    #[test]
    fn x_nullable_becomes_nullable() {
        check_definition(
            r#"{"type":"object","properties":{"a":{"type":"string","x-nullable":true}}}"#,
            r#"{"type":"object","properties":{"a":{"type":"string","nullable":true}}}"#,
        );
    }

    #[test]
    fn a_discriminator_string_becomes_an_object() {
        check_definition(r#"{"type":"object","discriminator":"kind"}"#, r#"{"type":"object","discriminator":{"propertyName":"kind"}}"#);
    }

    #[test]
    fn x_one_of_x_any_of_x_not_and_x_required_become_keywords() {
        check_definition(
            r#"{"x-oneOf":[{"type":"string"}],"x-anyOf":[{"type":"integer"}],"x-not":{"type":"null"},"required":["a"],"x-required":["b"]}"#,
            r#"{"oneOf":[{"type":"string"}],"anyOf":[{"type":"integer"}],"not":{"nullable":true},"required":["a","b"]}"#,
        );
    }

    #[test]
    fn a_list_of_types_and_a_list_of_items_are_fixed() {
        check_definition(r#"{"type":["string","null"]}"#, r#"{"type":"string","nullable":true}"#);
        check_definition(r#"{"type":["string","integer"]}"#, r#"{"oneOf":[{"type":"string"},{"type":"integer"}]}"#);
        check_definition(r#"{"type":"array","items":[{"type":"string"}]}"#, r#"{"type":"array","items":{"type":"string"}}"#);
        check_definition(r#"{"type":"array"}"#, r#"{"type":"array","items":{}}"#);
    }

    #[test]
    fn a_file_definition_is_a_binary_string_and_keeps_its_siblings() {
        check_definition(
            r#"{"type":"object","properties":{"data":{"type":"file","x-kind":"upload"},"list":{"type":"array","items":{"type":"file"}}}}"#,
            r#"{"type":"object","properties":{"data":{"type":"string","x-kind":"upload","format":"binary"},"list":{"type":"array","items":{"type":"string","format":"binary"}}}}"#,
        );
    }

    #[test]
    fn a_very_deep_schema_does_not_overflow() {
        let mut schema = String::from(r#"{"type":"string"}"#);
        // The reader stops at 1024 levels, so this is as deep as a document goes.
        for _ in 0..1015 {
            schema = format!(r#"{{"type":"array","items":{schema}}}"#);
        }
        let (output, _) = run(&format!(r#"{{"swagger":"2.0","definitions":{{"S":{schema}}}}}"#));
        assert!(output.starts_with(r#"{"openapi":"3.0.4","components":{"schemas":{"S":"#));
    }

    // --- parameters ---

    #[test]
    fn a_query_parameter_moves_its_schema_keys_under_schema() {
        check(
            &with_operation(
                r#"{"parameters":[{"name":"n","in":"query","description":"d","required":false,"type":"integer","format":"int32","minimum":1,"maximum":10,"default":5,"enum":[1,5,10],"x-example":5,"x-ms-client-name":"N"}],"responses":{}}"#,
            ),
            &with_operation_3(
                r#"{"parameters":[{"name":"n","in":"query","description":"d","required":false,"schema":{"type":"integer","format":"int32","minimum":1,"maximum":10,"default":5,"enum":[1,5,10]},"example":5,"x-ms-client-name":"N"}],"responses":{}}"#,
            ),
        );
    }

    #[test]
    fn collection_formats_become_style_and_explode() {
        let query = |format: &str| {
            let (output, notes) = run(&with_operation(&format!(
                r#"{{"parameters":[{{"name":"a","in":"query","type":"array","items":{{"type":"string"}}{format}}}],"responses":{{}}}}"#
            )));
            let document = parse(&output);
            let parameter = document.get("paths").and_then(|p| p.get("/p")).and_then(|p| p.get("get")).and_then(|o| o.get("parameters")).and_then(|p| p.child(0)).cloned();
            (parameter.map(|p| p.to_json(0)).unwrap_or_default(), notes)
        };
        let base = r#""name":"a","in":"query","schema":{"type":"array","items":{"type":"string"}}"#;
        assert_eq!(query("").0, format!(r#"{{{base},"style":"form","explode":false}}"#));
        assert_eq!(query(r#","collectionFormat":"csv""#).0, format!(r#"{{{base},"style":"form","explode":false}}"#));
        assert_eq!(query(r#","collectionFormat":"ssv""#).0, format!(r#"{{{base},"style":"spaceDelimited"}}"#));
        assert_eq!(query(r#","collectionFormat":"pipes""#).0, format!(r#"{{{base},"style":"pipeDelimited"}}"#));
        assert_eq!(query(r#","collectionFormat":"multi""#).0, format!(r#"{{{base},"style":"form","explode":true}}"#));
        let (tsv, notes) = query(r#","collectionFormat":"tsv""#);
        assert_eq!(tsv, format!(r#"{{{base},"x-collectionFormat":"tsv"}}"#));
        assert_eq!(notes, vec![Note::warning(
            "#/paths/~1p/get/parameters/0",
            "OpenAPI 3.0 has no style for `collectionFormat: tsv` here. It is kept as `x-collectionFormat`."
        )]);
    }

    #[test]
    fn path_and_header_arrays_use_simple() {
        check(
            &with_operation(
                r#"{"parameters":[{"name":"id","in":"path","required":true,"type":"array","items":{"type":"integer"},"collectionFormat":"csv"},{"name":"h","in":"header","type":"array","items":{"type":"string"}}],"responses":{}}"#,
            ),
            &with_operation_3(
                r#"{"parameters":[{"name":"id","in":"path","required":true,"schema":{"type":"array","items":{"type":"integer"}},"style":"simple"},{"name":"h","in":"header","schema":{"type":"array","items":{"type":"string"}}}],"responses":{}}"#,
            ),
        );
    }

    #[test]
    fn a_nested_collection_format_is_kept_as_an_extension() {
        let notes = check(
            &with_operation(
                r#"{"parameters":[{"name":"a","in":"query","type":"array","collectionFormat":"pipes","items":{"type":"array","collectionFormat":"csv","items":{"type":"string"}}}],"responses":{}}"#,
            ),
            &with_operation_3(
                r#"{"parameters":[{"name":"a","in":"query","schema":{"type":"array","items":{"type":"array","x-collectionFormat":"csv","items":{"type":"string"}}},"style":"pipeDelimited"}],"responses":{}}"#,
            ),
        );
        assert_eq!(notes, vec![Note::warning("#/paths/~1p/get/parameters/0", NESTED_FORMAT)]);
    }

    #[test]
    fn path_level_parameters_are_converted() {
        check(
            r#"{"swagger":"2.0","paths":{"/p/{id}":{"parameters":[{"name":"id","in":"path","required":true,"type":"string"}],"get":{"responses":{}}}}}"#,
            r#"{"openapi":"3.0.4","paths":{"/p/{id}":{"parameters":[{"name":"id","in":"path","required":true,"schema":{"type":"string"}}],"get":{"responses":{}}}}}"#,
        );
    }

    // --- request bodies ---

    #[test]
    fn a_body_parameter_becomes_a_request_body_with_each_consumes() {
        check(
            r##"{"swagger":"2.0","consumes":["application/json","application/xml"],"paths":{"/p":{"post":{"parameters":[{"name":"q","in":"query","type":"string"},{"name":"pet","in":"body","description":"A pet","required":true,"schema":{"$ref":"#/definitions/Pet"}}],"responses":{}}}},"definitions":{"Pet":{"type":"object"}}}"##,
            r##"{"openapi":"3.0.4","paths":{"/p":{"post":{"parameters":[{"name":"q","in":"query","schema":{"type":"string"}}],"requestBody":{"description":"A pet","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"}},"application/xml":{"schema":{"$ref":"#/components/schemas/Pet"}}},"required":true,"x-codegen-request-body-name":"pet"},"responses":{}}}},"components":{"schemas":{"Pet":{"type":"object"}}}}"##,
        );
    }

    #[test]
    fn a_body_with_no_consumes_is_json_and_takes_the_place_of_parameters() {
        check(
            &with_operation(r#"{"parameters":[{"name":"b","in":"body","schema":{"type":"string"}}],"responses":{}}"#),
            &with_operation_3(
                r#"{"requestBody":{"content":{"application/json":{"schema":{"type":"string"}}},"x-codegen-request-body-name":"b"},"responses":{}}"#,
            ),
        );
    }

    #[test]
    fn operation_consumes_wins_over_the_root() {
        check(
            r#"{"swagger":"2.0","consumes":["application/json"],"paths":{"/p":{"post":{"consumes":["text/plain"],"parameters":[{"name":"b","in":"body","schema":{"type":"string"}}],"responses":{}}}}}"#,
            r#"{"openapi":"3.0.4","paths":{"/p":{"post":{"requestBody":{"content":{"text/plain":{"schema":{"type":"string"}}},"x-codegen-request-body-name":"b"},"responses":{}}}}}"#,
        );
    }

    #[test]
    fn form_parameters_become_a_url_encoded_body() {
        check(
            &with_operation(
                r#"{"parameters":[{"name":"name","in":"formData","type":"string","required":true,"description":"d"},{"name":"tags","in":"formData","type":"array","items":{"type":"string"},"collectionFormat":"pipes"}],"responses":{}}"#,
            ),
            &with_operation_3(
                r#"{"requestBody":{"content":{"application/x-www-form-urlencoded":{"schema":{"type":"object","properties":{"name":{"type":"string","description":"d"},"tags":{"type":"array","items":{"type":"string"}}},"required":["name"]},"encoding":{"tags":{"style":"pipeDelimited"}}}},"required":true},"responses":{}}"#,
            ),
        );
    }

    #[test]
    fn a_file_form_parameter_makes_a_multipart_body() {
        check(
            &with_operation(r#"{"parameters":[{"name":"file","in":"formData","type":"file"},{"name":"note","in":"formData","type":"string"}],"responses":{}}"#),
            &with_operation_3(
                r#"{"requestBody":{"content":{"multipart/form-data":{"schema":{"type":"object","properties":{"file":{"type":"string","format":"binary"},"note":{"type":"string"}}}}}},"responses":{}}"#,
            ),
        );
    }

    #[test]
    fn consumes_chooses_the_form_media_types() {
        check(
            &with_operation(
                r#"{"consumes":["multipart/form-data","application/x-www-form-urlencoded"],"parameters":[{"name":"a","in":"formData","type":"string"}],"responses":{}}"#,
            ),
            &with_operation_3(
                r#"{"requestBody":{"content":{"multipart/form-data":{"schema":{"type":"object","properties":{"a":{"type":"string"}}}},"application/x-www-form-urlencoded":{"schema":{"type":"object","properties":{"a":{"type":"string"}}}}}},"responses":{}}"#,
            ),
        );
    }

    #[test]
    fn a_form_key_that_is_not_a_schema_key_is_kept_as_an_extension() {
        let notes = check(
            &with_operation(r#"{"parameters":[{"name":"a","in":"formData","type":"string","allowEmptyValue":true}],"responses":{}}"#),
            &with_operation_3(
                r#"{"requestBody":{"content":{"application/x-www-form-urlencoded":{"schema":{"type":"object","properties":{"a":{"type":"string","x-allowEmptyValue":true}}}}}},"responses":{}}"#,
            ),
        );
        assert_eq!(warnings(&notes), 1);
    }

    #[test]
    fn a_second_body_parameter_is_lost_with_a_warning() {
        let notes = check(
            &with_operation(
                r#"{"parameters":[{"name":"a","in":"body","schema":{"type":"string"}},{"name":"b","in":"body","schema":{"type":"integer"}}],"responses":{}}"#,
            ),
            &with_operation_3(
                r#"{"requestBody":{"content":{"application/json":{"schema":{"type":"string"}}},"x-codegen-request-body-name":"a"},"responses":{}}"#,
            ),
        );
        assert_eq!(notes, vec![Note::warning(
            "#/paths/~1p/get/parameters/1",
            "An operation has one request body. This second body parameter is lost."
        )]);
    }

    #[test]
    fn shared_body_and_form_parameters_become_request_bodies() {
        check(
            r##"{"swagger":"2.0","parameters":{"PetBody":{"name":"pet","in":"body","schema":{"$ref":"#/definitions/Pet"}},"Q":{"name":"q","in":"query","type":"string"}},"paths":{"/p":{"post":{"parameters":[{"$ref":"#/parameters/PetBody"},{"$ref":"#/parameters/Q"}],"responses":{}}}},"definitions":{"Pet":{"type":"object"}}}"##,
            r##"{"openapi":"3.0.4","components":{"schemas":{"Pet":{"type":"object"}},"parameters":{"Q":{"name":"q","in":"query","schema":{"type":"string"}}},"requestBodies":{"PetBody":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"}}},"x-codegen-request-body-name":"pet"}}},"paths":{"/p":{"post":{"parameters":[{"$ref":"#/components/parameters/Q"}],"requestBody":{"$ref":"#/components/requestBodies/PetBody"},"responses":{}}}}}"##,
        );
    }

    #[test]
    fn a_path_level_body_goes_to_each_operation() {
        check(
            r#"{"swagger":"2.0","paths":{"/p":{"parameters":[{"name":"b","in":"body","schema":{"type":"string"}}],"put":{"responses":{}},"post":{"responses":{}}}}}"#,
            r#"{"openapi":"3.0.4","paths":{"/p":{"put":{"requestBody":{"content":{"application/json":{"schema":{"type":"string"}}},"x-codegen-request-body-name":"b"},"responses":{}},"post":{"requestBody":{"content":{"application/json":{"schema":{"type":"string"}}},"x-codegen-request-body-name":"b"},"responses":{}}}}}"#,
        );
    }

    // --- responses ---

    #[test]
    fn a_response_schema_goes_under_produces() {
        assert_eq!(
            response_content(r#","produces":["application/xml"]"#, "", r#"{"description":"ok","schema":{"type":"object"}}"#),
            json(r#"{"application/xml":{"schema":{"type":"object"}}}"#)
        );
        assert_eq!(
            response_content(r#","produces":["application/xml"]"#, r#""produces":[],"#, r#"{"description":"ok","schema":{"type":"object"}}"#),
            json(r#"{"*/*":{"schema":{"type":"object"}}}"#)
        );
    }

    #[test]
    fn with_no_produces_the_schema_chooses_the_media_type() {
        let content = |schema: &str| response_content("", "", &format!(r#"{{"description":"ok","schema":{schema}}}"#));
        assert_eq!(content(r#"{"type":"object"}"#), json(r#"{"application/json":{"schema":{"type":"object"}}}"#));
        assert_eq!(content(r#"{"items":{"type":"string"}}"#), json(r#"{"application/json":{"schema":{"items":{"type":"string"}}}}"#));
        assert_eq!(content(r#"{"type":"string"}"#), json(r#"{"*/*":{"schema":{"type":"string"}}}"#));
        assert_eq!(
            content(r#"{"type":"file"}"#),
            json(r#"{"application/octet-stream":{"schema":{"type":"string","format":"binary"}}}"#)
        );
        assert_eq!(
            content(r#"{"x-oneOf":[{"type":"string"},{"type":"array"}]}"#),
            json(r#"{"application/json":{"schema":{"oneOf":[{"type":"string"},{"type":"array","items":{}}]}}}"#)
        );
    }

    #[test]
    fn a_ref_is_followed_to_choose_the_media_type() {
        let content = |definitions: &str, schema: &str| {
            response_content(&format!(r#","definitions":{definitions}"#), "", &format!(r#"{{"description":"ok","schema":{schema}}}"#))
        };
        assert_eq!(
            content(r##"{"A":{"$ref":"#/definitions/B"},"B":{"type":"array","items":{}}}"##, r##"{"$ref":"#/definitions/A"}"##),
            json(r##"{"application/json":{"schema":{"$ref":"#/components/schemas/A"}}}"##)
        );
        assert_eq!(
            content(r##"{"A":{"$ref":"#/definitions/B"},"B":{"$ref":"#/definitions/A"}}"##, r##"{"$ref":"#/definitions/A"}"##),
            json(r##"{"*/*":{"schema":{"$ref":"#/components/schemas/A"}}}"##)
        );
        assert_eq!(
            content(r#"{"Photo":{"type":"file"}}"#, r##"{"$ref":"#/definitions/Photo"}"##),
            json(r#"{"application/octet-stream":{"schema":{"type":"string","format":"binary"}}}"#)
        );
        assert_eq!(
            content(r#"{"Rate":{"type":"object"}}"#, r##"{"$ref":"#/definitions/Rate/properties/50%"}"##),
            json(r##"{"*/*":{"schema":{"$ref":"#/components/schemas/Rate/properties/50%"}}}"##)
        );
        assert_eq!(
            content(r#"{"S":{"type":"string"}}"#, r##"{"allOf":[{"$ref":"#/definitions/S"}],"description":"x"}"##),
            json(r##"{"*/*":{"schema":{"allOf":[{"$ref":"#/components/schemas/S"}],"description":"x"}}}"##)
        );
    }

    #[test]
    fn response_examples_go_into_content() {
        assert_eq!(
            response_content(
                "",
                "",
                r#"{"description":"ok","schema":{"type":"object"},"examples":{"application/xml":"<a/>","text/plain":"a"}}"#
            ),
            json(
                r#"{"application/xml":{"schema":{"type":"object"},"examples":{"response":{"value":"<a/>"}}},"text/plain":{"schema":{"type":"object"},"examples":{"response":{"value":"a"}}}}"#
            )
        );
        assert_eq!(
            response_content(r#","produces":["application/json"]"#, "", r#"{"description":"ok","examples":{"application/json":{"a":1}}}"#),
            json(r#"{"application/json":{"examples":{"response":{"value":{"a":1}}}}}"#)
        );
    }

    #[test]
    fn response_headers_get_a_schema() {
        check(
            &with_operation(
                r#"{"responses":{"200":{"description":"ok","headers":{"X-Rate":{"type":"integer","description":"r"},"X-List":{"type":"array","items":{"type":"string"},"collectionFormat":"csv"}}}}}"#,
            ),
            &with_operation_3(
                r#"{"responses":{"200":{"description":"ok","headers":{"X-Rate":{"schema":{"type":"integer"},"description":"r"},"X-List":{"schema":{"type":"array","items":{"type":"string"}},"style":"simple"}}}}}"#,
            ),
        );
    }

    #[test]
    fn shared_responses_are_converted() {
        check(
            r#"{"swagger":"2.0","paths":{},"responses":{"Err":{"description":"e","schema":{"type":"object"}}}}"#,
            r#"{"openapi":"3.0.4","paths":{},"components":{"responses":{"Err":{"description":"e","content":{"application/json":{"schema":{"type":"object"}}}}}}}"#,
        );
        // An operation with its own `produces` gets its own copy, so the
        // shared one is chosen as with no `produces`.
        check(
            r#"{"swagger":"2.0","paths":{"/p":{"get":{"produces":["text/csv"],"responses":{}}}},"responses":{"Err":{"description":"e","schema":{"type":"object"}}}}"#,
            r#"{"openapi":"3.0.4","paths":{"/p":{"get":{"responses":{}}}},"components":{"responses":{"Err":{"description":"e","content":{"application/json":{"schema":{"type":"object"}}}}}}}"#,
        );
    }

    #[test]
    fn a_shared_response_under_another_produces_is_copied_into_the_operation() {
        // Findings 0 and 19: the operation produces XML, the root JSON.
        let notes = check(
            r##"{"swagger":"2.0","produces":["application/json"],"responses":{"Err":{"description":"e","schema":{"type":"object"}},"Empty":{"description":"n"}},"paths":{"/p":{"get":{"produces":["application/xml"],"responses":{"400":{"$ref":"#/responses/Err"},"404":{"$ref":"#/responses/Empty"}}},"put":{"responses":{"400":{"$ref":"#/responses/Err"}}}}}}"##,
            r##"{"openapi":"3.0.4","components":{"responses":{"Err":{"description":"e","content":{"application/json":{"schema":{"type":"object"}}}},"Empty":{"description":"n"}}},"paths":{"/p":{"get":{"responses":{"400":{"description":"e","content":{"application/xml":{"schema":{"type":"object"}}}},"404":{"$ref":"#/components/responses/Empty"}}},"put":{"responses":{"400":{"$ref":"#/components/responses/Err"}}}}}}"##,
        );
        assert_eq!(notes, vec![Note::info(
            "#/paths/~1p/get/responses/400",
            "The shared response `Err` is written out here, because the `produces` of this operation gives it other media types."
        )]);
        // With no root `produces`, the shared response gets its media type
        // from its schema, and the operation still gets its own.
        let (output, _) = run(
            r##"{"swagger":"2.0","responses":{"R":{"description":"r","schema":{"type":"object"}}},"paths":{"/a":{"get":{"produces":["application/xml"],"responses":{"200":{"$ref":"#/responses/R"}}}}}}"##,
        );
        assert!(output.contains(r#""200":{"description":"r","content":{"application/xml":{"schema":{"type":"object"}}}}"#), "{output}");
    }

    // --- security ---

    #[test]
    fn security_definitions_become_security_schemes() {
        check(
            r#"{"swagger":"2.0","paths":{},"securityDefinitions":{"basic":{"type":"basic"},"key":{"type":"apiKey","name":"k","in":"header"},"imp":{"type":"oauth2","flow":"implicit","authorizationUrl":"https://a","scopes":{"r":"read"}},"pw":{"type":"oauth2","flow":"password","tokenUrl":"https://t","scopes":{}},"app":{"type":"oauth2","flow":"application","tokenUrl":"https://t","scopes":{}},"code":{"type":"oauth2","flow":"accessCode","authorizationUrl":"https://a","tokenUrl":"https://t","scopes":{"w":"write"},"x-x":1}}}"#,
            r#"{"openapi":"3.0.4","paths":{},"components":{"securitySchemes":{"basic":{"type":"http","scheme":"basic"},"key":{"type":"apiKey","name":"k","in":"header"},"imp":{"type":"oauth2","flows":{"implicit":{"authorizationUrl":"https://a","scopes":{"r":"read"}}}},"pw":{"type":"oauth2","flows":{"password":{"tokenUrl":"https://t","scopes":{}}}},"app":{"type":"oauth2","flows":{"clientCredentials":{"tokenUrl":"https://t","scopes":{}}}},"code":{"type":"oauth2","flows":{"authorizationCode":{"authorizationUrl":"https://a","tokenUrl":"https://t","scopes":{"w":"write"}}},"x-x":1}}}}"#,
        );
    }

    #[test]
    fn security_requirements_follow_a_new_scheme_name() {
        check(
            r#"{"swagger":"2.0","security":[{"my key":[]}],"paths":{"/p":{"get":{"security":[{"my key":[]}],"responses":{}}}},"securityDefinitions":{"my key":{"type":"apiKey","name":"k","in":"query"}}}"#,
            r#"{"openapi":"3.0.4","security":[{"my_key":[]}],"paths":{"/p":{"get":{"security":[{"my_key":[]}],"responses":{}}}},"components":{"securitySchemes":{"my_key":{"type":"apiKey","name":"k","in":"query"}}}}"#,
        );
    }

    // --- malformed input ---

    #[test]
    fn wrong_types_do_not_panic_and_stay_as_they_are() {
        let inputs = [
            r#"{"swagger":"2.0","paths":[]}"#,
            r#"{"swagger":"2.0","paths":{"/p":1}}"#,
            r#"{"swagger":"2.0","paths":{"/p":{"get":"x"}}}"#,
            r#"{"swagger":"2.0","paths":{"/p":{"get":{"parameters":{},"responses":[]}}}}"#,
            r#"{"swagger":"2.0","paths":{"/p":{"get":{"parameters":[1,null,{"in":"formData"}],"responses":{"200":5}}}}}"#,
            r#"{"swagger":"2.0","definitions":[],"parameters":"x","responses":3,"securityDefinitions":{"a":1}}"#,
            r#"{"swagger":"2.0","definitions":{"A":{"type":["null"],"items":5,"properties":3,"discriminator":7}}}"#,
            r#"{"swagger":"2.0","host":5,"basePath":[],"schemes":"https","consumes":"x","produces":{}}"#,
            r#"{"swagger":"2.0","components":4}"#,
        ];
        for input in inputs {
            let (output, _) = run(input);
            assert!(output.starts_with(r#"{"openapi":"3.0.4""#), "{input}");
        }
        check(
            r#"{"swagger":"2.0","paths":{"/p":1,"/q":{"get":"x"}},"securityDefinitions":{"a":1}}"#,
            r#"{"openapi":"3.0.4","paths":{"/p":1,"/q":{"get":"x"}},"components":{"securitySchemes":{"a":1}}}"#,
        );
        check(
            r#"{"swagger":"2.0","definitions":[],"host":5}"#,
            r#"{"openapi":"3.0.4","definitions":[],"host":5}"#,
        );
        let notes = check(
            r#"{"swagger":"2.0","components":4}"#,
            r#"{"openapi":"3.0.4","x-components":4}"#,
        );
        assert_eq!(warnings(&notes), 1);
    }

    // --- regressions found in review ---

    #[test]
    fn x_keys_among_paths_and_response_codes_are_extensions() {
        let notes = check(
            r#"{"swagger":"2.0","paths":{"x-p":{"get":{"parameters":[{"in":"body","name":"b","schema":{}}],"responses":{}}},"/p":{"get":{"responses":{"x-r":{"schema":{"type":"string"}},"200":{"description":"d"}}}}}}"#,
            r#"{"openapi":"3.0.4","paths":{"x-p":{"get":{"parameters":[{"in":"body","name":"b","schema":{}}],"responses":{}}},"/p":{"get":{"responses":{"x-r":{"schema":{"type":"string"}},"200":{"description":"d"}}}}}}"#,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn refs_in_extensions_follow_and_refs_in_example_data_stay() {
        // Finding 11: example data is not a reference. Finding 14: a
        // reference in an extension points at the same moved places.
        check(
            r##"{"swagger":"2.0","x-top":{"$ref":"#/definitions/A"},"paths":{"/p":{"x-e":{"$ref":"#/definitions/A"},"get":{"x-e":{"$ref":"#/definitions/A"},"parameters":[{"in":"query","name":"q","type":"string","x-example":{"$ref":"#/definitions/A"}}],"responses":{"default":{"$ref":"#/responses/R"},"200":{"description":"d","schema":{"$ref":"#/definitions/A"},"examples":{"application/json":{"$ref":"#/definitions/A"}}}}}}},"responses":{"R":{"description":"r"}},"definitions":{"A":{"type":"object","example":{"$ref":"#/definitions/A"},"enum":[{"$ref":"#/definitions/A"}],"default":{"$ref":"#/definitions/A"},"x-e":{"$ref":"#/definitions/A"},"properties":{"example":{"$ref":"#/definitions/A"},"default":{"$ref":"#/definitions/A"},"x-p":{"$ref":"#/definitions/A"}},"x-anyOf":[{"$ref":"#/definitions/A"}]},"x-B":{"$ref":"#/definitions/A"}}}"##,
            r##"{"openapi":"3.0.4","x-top":{"$ref":"#/components/schemas/A"},"paths":{"/p":{"x-e":{"$ref":"#/components/schemas/A"},"get":{"x-e":{"$ref":"#/components/schemas/A"},"parameters":[{"in":"query","name":"q","schema":{"type":"string"},"example":{"$ref":"#/definitions/A"}}],"responses":{"default":{"$ref":"#/components/responses/R"},"200":{"description":"d","content":{"application/json":{"schema":{"$ref":"#/components/schemas/A"},"examples":{"response":{"value":{"$ref":"#/definitions/A"}}}}}}}}}},"components":{"schemas":{"A":{"type":"object","example":{"$ref":"#/definitions/A"},"enum":[{"$ref":"#/definitions/A"}],"default":{"$ref":"#/definitions/A"},"x-e":{"$ref":"#/components/schemas/A"},"properties":{"example":{"$ref":"#/components/schemas/A"},"default":{"$ref":"#/components/schemas/A"},"x-p":{"$ref":"#/components/schemas/A"}},"anyOf":[{"$ref":"#/components/schemas/A"}]},"x-B":{"$ref":"#/components/schemas/A"}},"responses":{"R":{"description":"r"}}}}"##,
        );
        check(
            r##"{"swagger":"2.0","parameters":{"E":{"name":"e","in":"path","required":true,"type":"string"}},"definitions":{"A":{"type":"string","example":{"$ref":"#/definitions/A"}}},"x-ms-parameterized-host":{"hostTemplate":"{e}","parameters":[{"$ref":"#/parameters/E"}]},"x-hook":{"$ref":"#/definitions/A"},"paths":{}}"##,
            r##"{"openapi":"3.0.4","components":{"schemas":{"A":{"type":"string","example":{"$ref":"#/definitions/A"}}},"parameters":{"E":{"name":"e","in":"path","required":true,"schema":{"type":"string"}}}},"x-ms-parameterized-host":{"hostTemplate":"{e}","parameters":[{"$ref":"#/components/parameters/E"}]},"x-hook":{"$ref":"#/components/schemas/A"},"paths":{}}"##,
        );
    }

    #[test]
    fn refs_into_a_moved_response_schema_or_body_schema_follow_it() {
        // Finding 15.
        check(
            r##"{"swagger":"2.0","responses":{"R":{"description":"r","schema":{"type":"string"}}},"paths":{"/a":{"get":{"responses":{"200":{"description":"ok","schema":{"type":"string"}}}}},"/b":{"get":{"responses":{"200":{"description":"ok","schema":{"$ref":"#/paths/~1a/get/responses/200/schema"}}}}},"/c":{"get":{"responses":{"200":{"description":"x","schema":{"$ref":"#/responses/R/schema"}}}}}}}"##,
            r##"{"openapi":"3.0.4","components":{"responses":{"R":{"description":"r","content":{"*/*":{"schema":{"type":"string"}}}}}},"paths":{"/a":{"get":{"responses":{"200":{"description":"ok","content":{"*/*":{"schema":{"type":"string"}}}}}}},"/b":{"get":{"responses":{"200":{"description":"ok","content":{"*/*":{"schema":{"$ref":"#/paths/~1a/get/responses/200/content/*~1*/schema"}}}}}}},"/c":{"get":{"responses":{"200":{"description":"x","content":{"*/*":{"schema":{"$ref":"#/components/responses/R/content/*~1*/schema"}}}}}}}}}"##,
        );
        // A percent-escaped path, a body schema and a deeper reference.
        let (output, _) = run(
            r##"{"swagger":"2.0","paths":{"/a/{id}":{"post":{"parameters":[{"name":"b","in":"body","schema":{"type":"object","properties":{"n":{"type":"integer"}}}}],"responses":{"200":{"description":"ok","schema":{"$ref":"#/paths/~1a~1%7Bid%7D/post/parameters/0/schema/properties/n"}}}}}}}"##,
        );
        assert!(output.contains(r##"{"$ref":"#/paths/~1a~1%7Bid%7D/post/requestBody/content/application~1json/schema/properties/n"}"##), "{output}");
    }

    #[test]
    fn refs_into_a_parameter_list_follow_the_new_index() {
        // Finding 16.
        check(
            r##"{"swagger":"2.0","paths":{"/a":{"post":{"parameters":[{"name":"b","in":"body","schema":{"type":"object"}},{"name":"q","in":"query","type":"array","items":{"type":"string"}}],"responses":{"200":{"description":"x"}}}},"/b":{"get":{"parameters":[{"$ref":"#/paths/~1a/post/parameters/1"}],"responses":{"200":{"description":"x","headers":{"h":{"type":"array","items":{"$ref":"#/paths/~1a/post/parameters/1/items"}}}}}}}}}"##,
            r##"{"openapi":"3.0.4","paths":{"/a":{"post":{"parameters":[{"name":"q","in":"query","schema":{"type":"array","items":{"type":"string"}},"style":"form","explode":false}],"requestBody":{"content":{"application/json":{"schema":{"type":"object"}}},"x-codegen-request-body-name":"b"},"responses":{"200":{"description":"x"}}}},"/b":{"get":{"parameters":[{"$ref":"#/paths/~1a/post/parameters/0"}],"responses":{"200":{"description":"x","headers":{"h":{"schema":{"type":"array","items":{"$ref":"#/paths/~1a/post/parameters/0/schema/items"}}}}}}}}}}"##,
        );
    }

    #[test]
    fn a_file_list_in_a_form_is_a_list_of_binary_strings() {
        // Finding 1: with no `consumes` the form is multipart too.
        let notes = check(
            &with_operation(r#"{"parameters":[{"name":"files","in":"formData","type":"array","items":{"type":"file"}}],"responses":{}}"#),
            &with_operation_3(
                r#"{"requestBody":{"content":{"multipart/form-data":{"schema":{"type":"object","properties":{"files":{"type":"array","items":{"type":"string","format":"binary"}}}}}}},"responses":{}}"#,
            ),
        );
        assert!(notes.is_empty(), "{notes:?}");
    }

    #[test]
    fn a_multipart_array_with_no_format_is_csv() {
        // Finding 2: no format and `csv` mean the same.
        let operation = |format: &str| {
            with_operation(&format!(
                r#"{{"consumes":["multipart/form-data"],"parameters":[{{"name":"ids","in":"formData","type":"array","items":{{"type":"string"}}{format}}}],"responses":{{}}}}"#
            ))
        };
        let expected = with_operation_3(
            r#"{"requestBody":{"content":{"multipart/form-data":{"schema":{"type":"object","properties":{"ids":{"type":"array","items":{"type":"string"},"x-collectionFormat":"csv"}}}}}},"responses":{}}"#,
        );
        assert_eq!(check(&operation(""), &expected), check(&operation(r#","collectionFormat":"csv""#), &expected));
        assert_eq!(warnings(&check(&operation(""), &expected)), 1);
    }

    #[test]
    fn x_nullable_next_to_a_ref_wraps_the_ref() {
        // Findings 3 and 18.
        let notes = check(
            r##"{"swagger":"2.0","definitions":{"A":{"type":"object"},"L":{"$ref":"#/definitions/A"},"N":{"description":"no type"},"B":{"type":"object","properties":{"a":{"$ref":"#/definitions/A","x-nullable":true,"description":"d"},"l":{"$ref":"#/definitions/L","x-nullable":true},"n":{"$ref":"#/definitions/N","x-nullable":true}}}},"paths":{"/p":{"post":{"parameters":[{"name":"b","in":"body","x-nullable":true,"schema":{"type":"object"}}],"responses":{"200":{"description":"x"}}}}}}"##,
            r##"{"openapi":"3.0.4","components":{"schemas":{"A":{"type":"object"},"L":{"$ref":"#/components/schemas/A"},"N":{"description":"no type"},"B":{"type":"object","properties":{"a":{"type":"object","nullable":true,"allOf":[{"$ref":"#/components/schemas/A"}],"description":"d"},"l":{"type":"object","nullable":true,"allOf":[{"$ref":"#/components/schemas/L"}]},"n":{"nullable":true,"allOf":[{"$ref":"#/components/schemas/N"}]}}}}},"paths":{"/p":{"post":{"requestBody":{"content":{"application/json":{"schema":{"type":"object","nullable":true}}},"x-codegen-request-body-name":"b"},"responses":{"200":{"description":"x"}}}}}}"##,
        );
        assert_eq!(notes.len(), 3);
        let warned: Vec<&str> = notes.iter().filter(|note| note.level == Level::Warning).map(|note| note.pointer.as_str()).collect();
        assert_eq!(warned, vec!["#/definitions/B/properties/n"]);
    }

    #[test]
    fn ignored_header_parameters_get_a_warning() {
        // Findings 4 and 17.
        let notes = check(
            &with_operation(
                r#"{"parameters":[{"name":"Accept","in":"header","type":"string","required":true},{"name":"authorization","in":"header","type":"string"},{"name":"X-Id","in":"header","type":"string"}],"responses":{}}"#,
            ),
            &with_operation_3(
                r#"{"parameters":[{"name":"Accept","in":"header","schema":{"type":"string"},"required":true},{"name":"authorization","in":"header","schema":{"type":"string"}},{"name":"X-Id","in":"header","schema":{"type":"string"}}],"responses":{}}"#,
            ),
        );
        assert_eq!(warnings(&notes), 2);
        assert_eq!(notes[0].pointer, "#/paths/~1p/get/parameters/0");
        assert!(notes[1].message.starts_with("OpenAPI 3.0 ignores a header parameter named `Authorization`."));
    }

    #[test]
    fn a_renamed_subtype_gets_a_discriminator_mapping() {
        // Findings 5 and 20.
        let notes = check(
            r##"{"swagger":"2.0","paths":{},"definitions":{"Pet":{"type":"object","discriminator":"kind","required":["kind"],"properties":{"kind":{"type":"string"}}},"Cat Pet":{"allOf":[{"$ref":"#/definitions/Pet"}]},"Big Cat":{"allOf":[{"$ref":"#/definitions/Cat Pet"}]},"Dog":{"allOf":[{"$ref":"#/definitions/Pet"}]}}}"##,
            r##"{"openapi":"3.0.4","paths":{},"components":{"schemas":{"Pet":{"type":"object","discriminator":{"propertyName":"kind","mapping":{"Big Cat":"#/components/schemas/Big_Cat","Cat Pet":"#/components/schemas/Cat_Pet"}},"required":["kind"],"properties":{"kind":{"type":"string"}}},"Cat_Pet":{"allOf":[{"$ref":"#/components/schemas/Pet"}]},"Big_Cat":{"allOf":[{"$ref":"#/components/schemas/Cat_Pet"}]},"Dog":{"allOf":[{"$ref":"#/components/schemas/Pet"}]}}}}"##,
        );
        assert_eq!(notes.iter().filter(|note| note.pointer == "#/definitions/Pet/discriminator").count(), 2);
    }

    #[test]
    fn a_media_type_with_parameters_is_read_by_its_essence() {
        // Finding 6.
        check(
            &with_operation(
                r#"{"consumes":["multipart/form-data; charset=utf-8"],"parameters":[{"name":"a","in":"formData","type":"string"}],"responses":{}}"#,
            ),
            &with_operation_3(
                r#"{"requestBody":{"content":{"multipart/form-data; charset=utf-8":{"schema":{"type":"object","properties":{"a":{"type":"string"}}}}}},"responses":{}}"#,
            ),
        );
    }

    #[test]
    fn an_example_for_another_media_type_gets_the_schema_too() {
        // Finding 8.
        assert_eq!(
            response_content(
                r#","produces":["application/json"]"#,
                "",
                r#"{"description":"ok","schema":{"type":"object"},"examples":{"application/xml":"<a/>"}}"#
            ),
            json(r#"{"application/json":{"schema":{"type":"object"}},"application/xml":{"schema":{"type":"object"},"examples":{"response":{"value":"<a/>"}}}}"#)
        );
        // A key that is not a media type is a field of one example.
        assert_eq!(
            response_content(r#","produces":["application/json"]"#, "", r#"{"description":"ok","schema":{"type":"object"},"examples":{"code":1}}"#),
            json(r#"{"application/json":{"schema":{"type":"object"},"examples":{"response":{"value":{"code":1}}}}}"#)
        );
    }

    #[test]
    fn example_keys_that_are_not_media_types_never_become_content_keys() {
        // With no `produces`, the media type comes from the schema.
        let response = r#"{"description":"ok","schema":{"type":"object"},"examples":{"id":1,"name":"x"}}"#;
        assert_eq!(
            response_content("", "", response),
            json(r#"{"application/json":{"schema":{"type":"object"},"examples":{"response":{"value":{"id":1,"name":"x"}}}}}"#)
        );
        let (_, notes) = run(&with_operation(&format!(r#"{{"responses":{{"200":{response}}}}}"#)));
        assert_eq!(warnings(&notes), 1);
        // A response with no schema.
        assert_eq!(
            response_content("", "", r#"{"description":"ok","examples":{"id":1}}"#),
            json(r#"{"application/json":{"examples":{"response":{"value":{"id":1}}}}}"#)
        );
        // Each media type has an example already, so the other keys are
        // kept on the response.
        check(
            &with_operation(
                r#"{"responses":{"200":{"description":"ok","x-examples":0,"schema":{"type":"object"},"examples":{"application/xml":"<a/>","id":1}}}}"#,
            ),
            &with_operation_3(
                r#"{"responses":{"200":{"description":"ok","x-examples":0,"content":{"application/xml":{"schema":{"type":"object"},"examples":{"response":{"value":"<a/>"}}}},"x-examples-2":{"id":1}}}}"#,
            ),
        );
        // The fields of an object are JSON, so they skip a media type that
        // is not JSON.
        assert_eq!(
            response_content(
                r#","produces":["text/plain","application/json"]"#,
                "",
                r#"{"description":"ok","schema":{"type":"object"},"examples":{"id":1}}"#
            ),
            json(r#"{"text/plain":{"schema":{"type":"object"}},"application/json":{"schema":{"type":"object"},"examples":{"response":{"value":{"id":1}}}}}"#)
        );
        check(
            &with_operation(r#"{"produces":["text/plain"],"responses":{"200":{"description":"ok","schema":{"type":"string"},"examples":{"id":1}}}}"#),
            &with_operation_3(r#"{"responses":{"200":{"description":"ok","content":{"text/plain":{"schema":{"type":"string"}}},"x-examples":{"id":1}}}}"#),
        );
    }

    #[test]
    fn a_type_list_and_a_one_of_must_both_hold() {
        check_definition(
            r#"{"type":["string","integer"],"x-oneOf":[{"enum":["a"]},{"enum":[1]}]}"#,
            r#"{"oneOf":[{"enum":["a"]},{"enum":[1]}],"allOf":[{"oneOf":[{"type":"string"},{"type":"integer"}]}]}"#,
        );
        check_definition(
            r#"{"type":["string","integer"],"oneOf":[{"enum":["a"]}],"allOf":[{"minLength":1}]}"#,
            r#"{"oneOf":[{"enum":["a"]}],"allOf":[{"minLength":1},{"oneOf":[{"type":"string"},{"type":"integer"}]}]}"#,
        );
    }

    #[test]
    fn a_chain_of_shared_references_is_read_once_per_reference() {
        // Each level names the next one twice. Without a memory of each
        // reference this reads 2^40 paths.
        let levels = 40;
        let mut definitions: Vec<String> = (0..levels)
            .map(|i| format!(r##""D{i}":{{"anyOf":[{{"$ref":"#/definitions/D{n}"}},{{"$ref":"#/definitions/D{n}"}}]}}"##, n = i + 1))
            .collect();
        definitions.push(format!(r#""D{levels}":{{"type":"string"}}"#));
        let input = format!(
            r##"{{"swagger":"2.0","paths":{{"/p":{{"get":{{"responses":{{"200":{{"description":"ok","schema":{{"$ref":"#/definitions/D0"}}}}}}}}}}}},"definitions":{{{}}}}}"##,
            definitions.join(",")
        );
        let start = std::time::Instant::now();
        let (output, _) = run(&input);
        assert!(start.elapsed() < std::time::Duration::from_secs(5));
        assert!(output.contains(r##""content":{"*/*":{"schema":{"$ref":"#/components/schemas/D0"}}}"##));
    }

    #[test]
    fn a_kind_cut_short_by_the_depth_limit_is_read_again_nearer_the_top() {
        // The first member reaches `B` at the depth limit, so that walk does
        // not read `B`. The second member reaches `B` at depth 2, and must
        // still read it as an object.
        let levels = 510;
        let mut definitions: Vec<String> = (0..=levels)
            .map(|i| {
                let next = if i == levels { "B".to_string() } else { format!("C{}", i + 1) };
                format!(r##""C{i}":{{"allOf":[{{"$ref":"#/definitions/{next}"}}]}}"##)
            })
            .collect();
        definitions.push(r#""B":{"type":"object"}"#.to_string());
        let input = format!(
            r##"{{"swagger":"2.0","paths":{{"/p":{{"get":{{"responses":{{"200":{{"description":"ok","schema":{{"allOf":[{{"$ref":"#/definitions/C0"}},{{"$ref":"#/definitions/B"}}]}}}}}}}}}}}},"definitions":{{{}}}}}"##,
            definitions.join(",")
        );
        // The walk is deep, so it runs on a thread with a large stack for
        // the debug build.
        let handle = std::thread::Builder::new().stack_size(256 * 1024 * 1024).spawn(move || run(&input).0);
        let output = handle.ok().and_then(|handle| handle.join().ok()).unwrap_or_default();
        assert!(output.contains(r#""content":{"application/json":{"schema":{"allOf":"#), "{}", &output[..output.len().min(400)]);
    }

    #[test]
    fn a_chain_of_shared_references_past_the_depth_limit_is_fast() {
        // Each level names the next one twice, and the chain is longer than
        // the depth limit. A kind cut short by the limit must still be kept,
        // or this reads 2^500 paths.
        let levels = 600;
        let mut definitions: Vec<String> = (0..levels)
            .map(|i| format!(r##""D{i}":{{"anyOf":[{{"$ref":"#/definitions/D{n}"}},{{"$ref":"#/definitions/D{n}"}}]}}"##, n = i + 1))
            .collect();
        definitions.push(format!(r#""D{levels}":{{"type":"object"}}"#));
        let input = format!(
            r##"{{"swagger":"2.0","paths":{{"/p":{{"get":{{"responses":{{"200":{{"description":"ok","schema":{{"$ref":"#/definitions/D0"}}}}}}}}}}}},"definitions":{{{}}}}}"##,
            definitions.join(",")
        );
        let start = std::time::Instant::now();
        let handle = std::thread::Builder::new().stack_size(256 * 1024 * 1024).spawn(move || run(&input).0);
        let output = handle.ok().and_then(|handle| handle.join().ok()).unwrap_or_default();
        assert!(start.elapsed() < std::time::Duration::from_secs(5));
        assert!(output.contains(r##""content":{"*/*":{"schema":{"$ref":"#/components/schemas/D0"}}}"##));
    }

    #[test]
    fn a_header_x_example_becomes_example() {
        // Finding 12.
        check(
            &with_operation(r#"{"responses":{"200":{"description":"ok","headers":{"X-Rate":{"type":"integer","x-example":5}}}}}"#),
            &with_operation_3(r#"{"responses":{"200":{"description":"ok","headers":{"X-Rate":{"schema":{"type":"integer"},"example":5}}}}}"#),
        );
    }

    #[test]
    fn body_x_examples_go_into_the_media_types() {
        // Findings 13 and 21.
        check(
            &with_operation(
                r#"{"parameters":[{"name":"b","in":"body","schema":{"type":"object"},"x-examples":{"application/json":{"a":1}}}],"responses":{}}"#,
            ),
            &with_operation_3(
                r#"{"requestBody":{"content":{"application/json":{"schema":{"type":"object"},"examples":{"example":{"value":{"a":1}}}}},"x-codegen-request-body-name":"b"},"responses":{}}"#,
            ),
        );
        let notes = check(
            &with_operation(
                r#"{"parameters":[{"name":"b","in":"body","schema":{"type":"string"},"x-examples":{"application/json":"hi","text/plain":"x"}}],"responses":{}}"#,
            ),
            &with_operation_3(
                r#"{"requestBody":{"content":{"application/json":{"schema":{"type":"string"},"examples":{"example":{"value":"hi"}}}},"x-codegen-request-body-name":"b","x-examples":{"text/plain":"x"}},"responses":{}}"#,
            ),
        );
        assert_eq!(warnings(&notes), 1);
    }

    #[test]
    fn an_array_x_example_is_split_into_items() {
        // Finding 22.
        let example = |extra: &str, example: &str| {
            let (output, notes) = run(&with_operation(&format!(
                r#"{{"parameters":[{{"name":"t","in":"query","type":"array",{extra}"x-example":{example}}}],"responses":{{}}}}"#
            )));
            let document = parse(&output);
            let parameter = document.get("paths").and_then(|p| p.get("/p")).and_then(|p| p.get("get")).and_then(|o| o.get("parameters")).and_then(|p| p.child(0)).cloned();
            let found = parameter.as_ref().and_then(|p| p.get("example").or(p.get("x-example"))).map(|e| e.to_json(0)).unwrap_or_default();
            (found, warnings(&notes))
        };
        assert_eq!(example(r#""items":{"type":"string"},"#, r#""A,B""#), (r#"["A","B"]"#.to_string(), 0));
        assert_eq!(example(r#""items":{"type":"integer"},"collectionFormat":"pipes","#, r#""1|2""#), ("[1,2]".to_string(), 0));
        assert_eq!(example(r#""items":{"type":"string"},"collectionFormat":"multi","#, r#""A""#), (r#"["A"]"#.to_string(), 0));
        assert_eq!(example(r#""items":{"type":"string"},"#, r#"["A"]"#), (r#"["A"]"#.to_string(), 0));
        assert_eq!(example(r#""items":{"type":"integer"},"#, r#""1,x""#), (r#""1,x""#.to_string(), 1));
    }

    #[test]
    fn a_host_with_a_scheme_gives_a_working_server_url() {
        // Finding 23.
        let notes = check(
            r#"{"swagger":"2.0","host":"https://api.example.com/","basePath":"/v1","paths":{}}"#,
            r#"{"openapi":"3.0.4","servers":[{"url":"https://api.example.com/v1"}],"paths":{}}"#,
        );
        assert_eq!(warnings(&notes), 1);
        check(
            r#"{"swagger":"2.0","host":"https://api.example.com","schemes":["http"],"paths":{}}"#,
            r#"{"openapi":"3.0.4","servers":[{"url":"http://api.example.com"}],"paths":{}}"#,
        );
    }

    #[test]
    fn a_path_parameter_is_required_and_a_parameter_with_no_type_gets_a_schema() {
        // Open items from the earlier review of this step.
        let notes = check(
            &with_operation(r#"{"parameters":[{"name":"id","in":"path","type":"string"},{"name":"q","in":"query"}],"responses":{}}"#),
            &with_operation_3(
                r#"{"parameters":[{"name":"id","in":"path","schema":{"type":"string"},"required":true},{"name":"q","in":"query","schema":{}}],"responses":{}}"#,
            ),
        );
        assert_eq!(warnings(&notes), 2);
    }

    #[test]
    fn header_names_that_start_with_x_keep_their_refs_moving() {
        // A response header is often named `x-...`: it is a name, not an
        // extension, and its schema can be a `$ref`.
        let mut document = parse(
            r##"{"swagger":"2.0","paths":{"/p":{"get":{"responses":{"200":{"description":"d","headers":{"x-rate":{"type":"array","items":{"$ref":"#/definitions/A"}}}}}}}},"definitions":{"A":{"type":"integer"}}}"##,
        );
        convert(&mut document, &mut Vec::new());
        assert!(document.to_json(0).contains(r##""x-rate":{"schema":{"type":"array","items":{"$ref":"#/components/schemas/A"}}}"##));
    }

    #[test]
    fn x_summary_x_description_and_x_trace_become_path_item_keys() {
        check(
            r##"{"swagger":"2.0","paths":{"/p":{"x-summary":"S","x-description":"D","x-trace":{"parameters":[{"$ref":"#/parameters/q"}],"responses":{"200":{"description":"d","schema":{"type":"object"}}}}}},"parameters":{"q":{"in":"query","name":"q","type":"integer"}}}"##,
            r##"{"openapi":"3.0.4","paths":{"/p":{"summary":"S","description":"D","trace":{"parameters":[{"$ref":"#/components/parameters/q"}],"responses":{"200":{"description":"d","content":{"application/json":{"schema":{"type":"object"}}}}}}}},"components":{"parameters":{"q":{"in":"query","name":"q","schema":{"type":"integer"}}}}}"##,
        );
    }

    #[test]
    fn an_existing_components_object_keeps_its_entries() {
        let notes = check(
            r#"{"swagger":"2.0","components":{"schemas":{"X":{"type":"string"},"A":{"type":"integer"}}},"definitions":{"A":{"type":"object"}}}"#,
            r#"{"openapi":"3.0.4","components":{"schemas":{"X":{"type":"string"},"A":{"type":"object"}},"x-schemas":{"A":{"type":"integer"}}}}"#,
        );
        assert_eq!(notes, vec![Note::warning(
            "#/components/schemas/A",
            "The 2.0 document has an entry of this name too, which takes its place. This one is kept under `x-schemas`."
        )]);
        let notes = check(
            r#"{"swagger":"2.0","components":{"schemas":3},"definitions":{"A":{}}}"#,
            r#"{"openapi":"3.0.4","components":{"x-schemas":3,"schemas":{"A":{}}}}"#,
        );
        assert_eq!(warnings(&notes), 1);
    }

    #[test]
    fn consumes_and_produces_that_are_not_lists_stay() {
        let notes = check(
            r#"{"swagger":"2.0","produces":{"a":1},"paths":{"/p":{"get":{"produces":7,"responses":{"200":{"description":"d","schema":{"type":"object"}}}}}}}"#,
            r#"{"openapi":"3.0.4","produces":{"a":1},"paths":{"/p":{"get":{"produces":7,"responses":{"200":{"description":"d","content":{"application/json":{"schema":{"type":"object"}}}}}}}}}"#,
        );
        assert_eq!(warnings(&notes), 2);
    }

    #[test]
    fn consumes_and_produces_that_are_one_string_are_a_list_of_one() {
        let notes = check(
            r#"{"swagger":"2.0","consumes":"application/xml","paths":{"/p":{"post":{"produces":"text/csv","parameters":[{"name":"b","in":"body","schema":{"type":"string"}}],"responses":{"200":{"description":"ok","schema":{"type":"string"}}}}}}}"#,
            r#"{"openapi":"3.0.4","paths":{"/p":{"post":{"requestBody":{"content":{"application/xml":{"schema":{"type":"string"}}},"x-codegen-request-body-name":"b"},"responses":{"200":{"description":"ok","content":{"text/csv":{"schema":{"type":"string"}}}}}}}}}"#,
        );
        assert_eq!(notes, vec![
            Note::warning("#/consumes", "`consumes` is a string, not a list. It is read as a list of one media type."),
            Note::warning("#/paths/~1p/post/produces", "`produces` is a string, not a list. It is read as a list of one media type."),
        ]);
    }

    #[test]
    fn an_oauth2_scheme_with_an_unknown_flow_gets_a_warning() {
        let notes = check(
            r#"{"swagger":"2.0","securityDefinitions":{"o":{"type":"oauth2","flow":"device"}}}"#,
            r#"{"openapi":"3.0.4","components":{"securitySchemes":{"o":{"type":"oauth2","flow":"device"}}}}"#,
        );
        assert_eq!(warnings(&notes), 1);
        assert_eq!(notes[0].pointer, "#/securityDefinitions/o");
    }

    #[test]
    fn a_file_parameter_outside_a_form_is_a_binary_string() {
        check(
            &with_operation(r#"{"parameters":[{"in":"query","name":"f","type":"file"}],"responses":{}}"#),
            &with_operation_3(r#"{"parameters":[{"in":"query","name":"f","schema":{"type":"string","format":"binary"}}],"responses":{}}"#),
        );
    }

    #[test]
    fn converting_a_converted_document_again_changes_nothing() {
        let source = r##"{"swagger":"2.0","info":{"title":"T","version":"1"},"host":"h","basePath":"/v1","schemes":["https"],"consumes":["application/json"],"produces":["application/json"],"paths":{"/p/{id}":{"parameters":[{"$ref":"#/parameters/Id"}],"post":{"parameters":[{"in":"body","name":"b","required":true,"schema":{"$ref":"#/definitions/A"}},{"in":"query","name":"q","type":"array","items":{"type":"string"},"collectionFormat":"multi"}],"responses":{"200":{"description":"d","schema":{"$ref":"#/definitions/A"},"headers":{"X-N":{"type":"integer"}}},"default":{"$ref":"#/responses/E"}}},"put":{"consumes":["multipart/form-data"],"parameters":[{"in":"formData","name":"f","type":"file"}],"responses":{"204":{"description":"n"}}}}},"parameters":{"Id":{"in":"path","name":"id","required":true,"type":"string"}},"responses":{"E":{"description":"e","schema":{"type":"object"}}},"definitions":{"A":{"type":"object","x-nullable":true,"discriminator":"k","properties":{"k":{"type":"string"}}}},"securityDefinitions":{"b":{"type":"basic"},"o":{"type":"oauth2","flow":"password","tokenUrl":"https://t","scopes":{}}},"security":[{"b":[]}]}"##;
        let (once, _) = run(source);
        let mut document = parse(&once);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);
        assert_eq!(document.to_json(0), once);
        assert!(notes.is_empty(), "{notes:?}");
    }

    #[test]
    fn x_nullable_next_to_a_ref_into_a_definition_or_another_document_wraps_it() {
        // The type of `a` is read through the reference into `A`. `c` says
        // its type next to the reference, so it gets no warning.
        let notes = check(
            r##"{"swagger":"2.0","definitions":{"A":{"type":"object","properties":{"p":{"type":"string"}}},"S":{"type":"object","properties":{"a":{"$ref":"#/definitions/A/properties/p","x-nullable":true},"b":{"$ref":"other.json#/definitions/Q","x-nullable":true},"c":{"$ref":"#/definitions/A","type":"object","x-nullable":true}}}},"paths":{}}"##,
            r##"{"openapi":"3.0.4","components":{"schemas":{"A":{"type":"object","properties":{"p":{"type":"string"}}},"S":{"type":"object","properties":{"a":{"type":"string","nullable":true,"allOf":[{"$ref":"#/components/schemas/A/properties/p"}]},"b":{"nullable":true,"allOf":[{"$ref":"other.json#/definitions/Q"}]},"c":{"nullable":true,"allOf":[{"$ref":"#/components/schemas/A"}],"type":"object"}}}}},"paths":{}}"##,
        );
        assert_eq!(notes.len(), 3);
        let warned: Vec<&str> = notes.iter().filter(|note| note.level == Level::Warning).map(|note| note.pointer.as_str()).collect();
        assert_eq!(warned, vec!["#/definitions/S/properties/b"]);
    }

    #[test]
    fn a_ref_to_a_body_or_form_parameter_in_paths_is_written_out() {
        // The form field leaves the list of `/a`, so `parameters/0` of `/a`
        // is `q` after the step. `/b` keeps its form field, and its reference
        // to `q` follows the new index. A reference into the form field
        // follows it into the form schema.
        let notes = check(
            r##"{"swagger":"2.0","definitions":{"D":{"$ref":"#/paths/~1a/post/parameters/0/items"}},"paths":{"/a":{"post":{"parameters":[{"name":"f","in":"formData","type":"array","items":{"type":"string"}},{"name":"q","in":"query","type":"string"}],"responses":{}}},"/b":{"parameters":[{"$ref":"#/paths/~1a/post/parameters/0"}],"post":{"parameters":[{"$ref":"#/paths/~1a/post/parameters/1"}],"responses":{}}}}}"##,
            r##"{"openapi":"3.0.4","components":{"schemas":{"D":{"$ref":"#/paths/~1a/post/requestBody/content/application~1x-www-form-urlencoded/schema/properties/f/items"}}},"paths":{"/a":{"post":{"parameters":[{"name":"q","in":"query","schema":{"type":"string"}}],"requestBody":{"content":{"application/x-www-form-urlencoded":{"schema":{"type":"object","properties":{"f":{"type":"array","items":{"type":"string"}}}},"encoding":{"f":{"style":"form","explode":false}}}}},"responses":{}}},"/b":{"post":{"parameters":[{"$ref":"#/paths/~1a/post/parameters/0"}],"requestBody":{"content":{"application/x-www-form-urlencoded":{"schema":{"type":"object","properties":{"f":{"type":"array","items":{"type":"string"}}}},"encoding":{"f":{"style":"form","explode":false}}}}},"responses":{}}}}}"##,
        );
        assert_eq!(notes, vec![Note::info(
            "#/paths/~1b/parameters/0",
            "The reference to a body or form parameter in `paths` is written out here, as that parameter is now part of a request body.",
        )]);
    }

    #[test]
    fn a_ref_to_a_ref_to_a_shared_body_in_paths_is_written_out() {
        let notes = check(
            r##"{"swagger":"2.0","parameters":{"B":{"name":"b","in":"body","schema":{"type":"object"}}},"paths":{"/a":{"post":{"parameters":[{"$ref":"#/parameters/B"},{"name":"q","in":"query","type":"string"}],"responses":{}}},"/b":{"post":{"parameters":[{"$ref":"#/paths/~1a/post/parameters/0"}],"responses":{}}}}}"##,
            r##"{"openapi":"3.0.4","components":{"requestBodies":{"B":{"content":{"application/json":{"schema":{"type":"object"}}},"x-codegen-request-body-name":"b"}}},"paths":{"/a":{"post":{"parameters":[{"name":"q","in":"query","schema":{"type":"string"}}],"requestBody":{"$ref":"#/components/requestBodies/B"},"responses":{}}},"/b":{"post":{"requestBody":{"$ref":"#/components/requestBodies/B"},"responses":{}}}}}"##,
        );
        assert_eq!(notes.len(), 1);
    }

    #[test]
    fn an_empty_host_is_no_host() {
        check(
            r#"{"swagger":"2.0","host":"","basePath":"/v1","paths":{}}"#,
            r#"{"openapi":"3.0.4","servers":[{"url":"/v1"}],"paths":{}}"#,
        );
    }

    #[test]
    fn a_renamed_subtype_with_its_own_discriminator_value_maps_that_value() {
        let notes = check(
            r##"{"swagger":"2.0","definitions":{"Pet":{"type":"object","discriminator":"kind","properties":{"kind":{"type":"string"}}},"Dog x":{"x-ms-discriminator-value":"dog","allOf":[{"$ref":"#/definitions/Pet"}]}},"paths":{}}"##,
            r##"{"openapi":"3.0.4","components":{"schemas":{"Pet":{"type":"object","discriminator":{"propertyName":"kind","mapping":{"dog":"#/components/schemas/Dog_x"}},"properties":{"kind":{"type":"string"}}},"Dog_x":{"x-ms-discriminator-value":"dog","allOf":[{"$ref":"#/components/schemas/Pet"}]}}},"paths":{}}"##,
        );
        assert_eq!(notes.len(), 2);
    }
}
