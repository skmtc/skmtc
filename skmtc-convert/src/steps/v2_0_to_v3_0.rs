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
//!    looked up to choose a media type.
//! 5. `components` is put together.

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
    let has_produces = document_has_produces(document);
    let root_has_produces = document.get("produces").is_some();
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
    rewrite_refs(document, &names);

    let made_components = take_place_for_components(document, notes);
    let mut schemas = take_object(document, "definitions");
    let shared_parameters = take_object(document, "parameters");
    let mut responses = take_object(document, "responses");
    let mut security_schemes = take_object(document, "securityDefinitions");

    if let Some(Value::Object(schemas)) = &mut schemas {
        for (_, schema) in schemas.iter_mut() {
            fix_schema(schema);
        }
    }
    if let Some(Value::Object(schemes)) = &mut security_schemes {
        for (_, scheme) in schemes.iter_mut() {
            convert_security_scheme(scheme);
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
                let source = BodySource { value: parameter, pointer, shared: None };
                if let Some(body) = build_request_body(&[&source], consumes.as_deref().unwrap_or(&[]), notes) {
                    request_bodies.push((name.clone(), body));
                }
                bodies.insert(name.to_string(), source.value);
            } else {
                convert_parameter(&mut parameter, &pointer, notes);
                parameters.push((name, parameter));
            }
        }
    }

    let no_schemas = Value::Null;
    let context = Context {
        schemas: schemas.as_ref().unwrap_or(&no_schemas),
        bodies: &bodies,
        consumes: consumes.as_deref(),
        produces: produces.as_deref(),
        has_produces,
        root_has_produces,
        origin: &origin,
        security: &names.security,
    };

    if let Some(Value::Object(responses)) = &mut responses {
        // A shared response can be used by any operation, so one `produces`
        // anywhere in the document stops the choice of a media type.
        let listed = has_produces.then(|| produces.as_deref().unwrap_or(&[]));
        for (name, response) in responses.iter_mut() {
            convert_response(response, listed, &util::child_pointer("#/responses", name), &context, notes);
        }
    }

    for key in ["paths", "x-ms-paths"] {
        if let Some(Value::Object(paths)) = util::get_mut(document, key) {
            let pointer = format!("#/{}", util::pointer_part(key));
            for (path, item) in paths.iter_mut() {
                convert_path_item(item, &util::child_pointer(&pointer, path), &context, notes);
            }
        }
    }

    rename_security(util::get_mut(document, "security"), &names.security);
    util::remove(document, "consumes");
    util::remove(document, "produces");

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
                util::set(components, key, section);
            }
        }
    }
    if made_components && document.get("components").is_some_and(Value::is_empty) {
        util::remove(document, "components");
    }
}

/// What the conversion of the paths reads from the rest of the document.
struct Context<'a> {
    /// `components.schemas`, or null.
    schemas: &'a Value,
    /// The shared body and form parameters in their 2.0 form, by the name
    /// they have in `components.requestBodies`.
    bodies: &'a HashMap<String, Value>,
    /// `consumes` of the root, when it is a list.
    consumes: Option<&'a [String]>,
    produces: Option<&'a [String]>,
    /// Whether the root or any operation has a `produces` key.
    has_produces: bool,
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
    } else if let Some(rest) = text.strip_prefix("#/securityDefinitions/") {
        (rest, &names.security, "#/components/securitySchemes/")
    } else {
        return None;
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

/// Gives every `$ref` in the document its new place. Not recursive, so the
/// depth of the document does not matter.
fn rewrite_refs(document: &mut Value, names: &Names) {
    let mut stack = vec![document];
    while let Some(value) = stack.pop() {
        match value {
            Value::Array(items) => stack.extend(items.iter_mut()),
            Value::Object(members) => {
                for (key, child) in members.iter_mut() {
                    match child {
                        Value::String(text) if &**key == "$ref" => {
                            if let Some(new) = rewrite_ref(text, names) {
                                *text = new.into();
                            }
                        }
                        _ => stack.push(child),
                    }
                }
            }
            _ => {}
        }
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
    let host = util::str_at(document, "host").map(str::to_string);
    let base_path = util::str_at(document, "basePath").map(str::to_string);
    let schemes = string_list(document.get("schemes"));
    let origin = Origin {
        host,
        base: base_path.clone().filter(|base| base != "/").unwrap_or_default(),
        schemes: schemes.clone().unwrap_or_default(),
    };

    // Only the keys that were read go. One with a wrong type stays.
    let mut old = Vec::new();
    if origin.host.is_some() {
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
    // More than one type is a `oneOf`. With a `oneOf` that is not a list
    // there is no place for them, and `type` stays as it is.
    let one_of_can_take = matches!(schema.get("oneOf"), None | Some(Value::Array(_)));
    if let Some((mut rest, has_null)) = types.filter(|(rest, _)| rest.len() < 2 || one_of_can_take) {
        match rest.len() {
            0 => {
                util::remove(schema, "type");
            }
            1 => util::set(schema, "type", rest.remove(0)),
            _ => {
                util::remove(schema, "type");
                let choices = rest.into_iter().map(|item| util::object(vec![("type", item)]));
                match util::get_mut(schema, "oneOf") {
                    Some(Value::Array(one_of)) => one_of.extend(choices),
                    _ => util::set(schema, "oneOf", Value::Array(choices.collect())),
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

// --- security -----------------------------------------------------------------

fn convert_security_scheme(scheme: &mut Value) {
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
                // No flow that 3.0 knows: the scheme stays as it is.
                _ => return,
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
fn lift_schema(holder: &mut Value, in_query: bool, pointer: &str, notes: &mut Vec<Note>) {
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

/// A parameter in `query`, `header` or `path`.
fn convert_parameter(parameter: &mut Value, pointer: &str, notes: &mut Vec<Note>) {
    if !matches!(parameter, Value::Object(_)) || parameter.get("$ref").is_some() {
        return;
    }
    // These `x-` keys are how a 2.0 document says a thing that only 3.0 has.
    if matches!(parameter.get("x-deprecated"), Some(Value::Bool(_))) {
        rename_if_free(parameter, "x-deprecated", "deprecated");
    }
    rename_if_free(parameter, "x-example", "example");
    let in_query = util::str_at(parameter, "in") == Some("query");
    lift_schema(parameter, in_query, pointer, notes);
}

/// Converts the items of a `parameters` list in place, and takes out the
/// body and form parameters: they are a request body in 3.0.
fn split_parameters(holder: &mut Value, pointer: &str, context: &Context, notes: &mut Vec<Note>) -> Vec<BodySource> {
    let mut sources = Vec::new();
    let Some(Value::Array(items)) = util::get_mut(holder, "parameters") else {
        return sources;
    };
    let pointer = util::child_pointer(pointer, "parameters");
    for (index, mut item) in std::mem::take(items).into_iter().enumerate() {
        let pointer = util::child_pointer(&pointer, &index.to_string());
        let shared = util::str_at(&item, "$ref").and_then(|text| text.strip_prefix(REQUEST_BODY_REFS)).map(str::to_string);
        match shared.map(|name| (context.bodies.get(&name), name)) {
            Some((Some(value), name)) => {
                sources.push(BodySource { value: value.clone(), pointer, shared: Some(name) });
            }
            // A reference to nothing stays where it is.
            Some((None, _)) => items.push(item),
            None if is_body_or_form(&item) => sources.push(BodySource { value: item, pointer, shared: None }),
            None => {
                convert_parameter(&mut item, &pointer, notes);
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
/// operation. `consumes` is what applies to the operation.
fn build_request_body(sources: &[&BodySource], consumes: &[String], notes: &mut Vec<Note>) -> Option<Value> {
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
        let json = ["application/json".to_string()];
        for media_type in if consumes.is_empty() { &json[..] } else { consumes } {
            content.push((media_type.as_str().into(), util::object(vec![("schema", schema.clone())])));
        }
        required = body.value.get("required").cloned();
        // 3.0 has no name for a body. Generated code uses it as the name of
        // an argument, so it is kept.
        if let Some(name) = body.name() {
            extensions.push((BODY_NAME_KEY.into(), util::string(name)));
        }
        let own = util::members(&body.value).into_iter().flatten();
        extensions.extend(own.filter(|(key, _)| key.starts_with("x-") && &**key != BODY_NAME_KEY).cloned());
    }
    for extra in bodies {
        notes.push(Note::warning(
            extra.pointer.as_str(),
            "An operation has one request body. This second body parameter is lost.",
        ));
    }

    let forms: Vec<&BodySource> = sources.iter().copied().filter(|source| source.location() == Some("formData")).collect();
    if let Some(first) = forms.first() {
        let has_file = forms.iter().any(|form| util::str_at(&form.value, "type") == Some("file"));
        let mut media_types: Vec<&str> =
            consumes.iter().map(String::as_str).filter(|media_type| [URL_ENCODED, MULTIPART].contains(media_type)).collect();
        if media_types.is_empty() {
            // A file can go only in a multipart form.
            media_types.push(if has_file { MULTIPART } else { URL_ENCODED });
        }
        for media_type in media_types {
            if content.iter().any(|(known, _)| &**known == media_type) {
                notes.push(Note::warning(
                    first.pointer.as_str(),
                    format!("The operation has a body parameter for `{media_type}` too. The form parameters are lost."),
                ));
                continue;
            }
            content.push((media_type.into(), form_media_type(&forms, media_type == URL_ENCODED, notes)));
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
                "x-example" if !has_example => property.push(("example".into(), value.clone())),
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
        file_to_binary(&mut property);
        let is_array = util::str_at(&property, "type") == Some("array");
        if set_aside_nested_formats(&mut property) {
            push_once(notes, Note::warning(pointer, NESTED_FORMAT));
        }
        fix_schema(&mut property);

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
                // is `multi`. It has no other way.
                format.is_some_and(|value| util::as_str(value) != Some("multi"))
            };
            if let Some(format) = format.filter(|_| lost) {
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

/// `seen` has the references on the way here, to stop at a cycle.
fn schema_kind<'a>(schema: &'a Value, schemas: &'a Value, seen: &mut Vec<&'a str>, depth: usize) -> Kind {
    if !matches!(schema, Value::Object(_)) || depth >= MAX_DEPTH {
        return Kind::Other;
    }
    if let Some(reference) = util::str_at(schema, "$ref") {
        if seen.contains(&reference) {
            return Kind::Other;
        }
        let Some(target) = resolve_schema(schemas, reference) else {
            return Kind::Other;
        };
        seen.push(reference);
        let kind = schema_kind(target, schemas, seen, depth + 1);
        seen.pop();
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
                match schema_kind(member, schemas, seen, depth + 1) {
                    Kind::Object => return Kind::Object,
                    Kind::Array => found = Kind::Array,
                    _ => {}
                }
            }
        }
    }
    found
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
fn convert_response(response: &mut Value, listed: Option<&[String]>, pointer: &str, context: &Context, notes: &mut Vec<Note>) {
    if !matches!(response, Value::Object(_)) || response.get("$ref").is_some() {
        return;
    }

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

    let mut content: Members = Vec::new();
    if let Some(mut schema) = schema {
        fix_schema(&mut schema);
        let kind = match listed {
            Some(_) => None,
            None => Some(schema_kind(&schema, context.schemas, &mut Vec::new(), 0)),
        };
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
        for media_type in media_types {
            let mut media: Members = vec![("schema".into(), schema.clone())];
            if let Some(at) = examples.iter().position(|(name, _)| **name == *media_type) {
                media.push(("examples".into(), example_holder(examples.remove(at).1)));
            }
            content.push((media_type.into(), Value::Object(media)));
        }
    }
    // The examples for media types that have no schema.
    for (media_type, example) in examples {
        content.push((media_type, util::object(vec![("examples", example_holder(example))])));
    }
    if content.is_empty() {
        for key in old {
            util::remove(response, key);
        }
    } else {
        put_in_place_of(response, &old, "content", Value::Object(content));
    }

    if let Some(Value::Object(headers)) = util::get_mut(response, "headers") {
        let pointer = util::child_pointer(pointer, "headers");
        for (name, header) in headers.iter_mut() {
            lift_schema(header, false, &util::child_pointer(&pointer, name), notes);
        }
    }
}

// --- paths --------------------------------------------------------------------

fn document_has_produces(document: &Value) -> bool {
    let in_paths = |key: &str| {
        let items = document.get(key).and_then(util::members).into_iter().flatten();
        let mut operations = items.flat_map(|(_, item)| util::members(item).into_iter().flatten());
        operations.any(|(_, operation)| operation.get("produces").is_some())
    };
    document.get("produces").is_some() || in_paths("paths") || in_paths("x-ms-paths")
}

fn is_operation_key(key: &str) -> bool {
    util::METHODS.contains(&key) || key == "x-amazon-apigateway-any-method"
}

fn convert_path_item(item: &mut Value, pointer: &str, context: &Context, notes: &mut Vec<Note>) {
    if !matches!(item, Value::Object(_)) {
        return;
    }
    x_servers(item);

    // A body or form parameter of the path is part of the request body of
    // each operation.
    let shared = split_parameters(item, pointer, context, notes);
    if matches!(item.get("parameters"), Some(Value::Array(items)) if items.is_empty()) && !shared.is_empty() {
        util::remove(item, "parameters");
    }

    let mut operations = 0;
    if let Some(members) = util::members_mut(item) {
        for (key, operation) in members.iter_mut() {
            if is_operation_key(key) && matches!(operation, Value::Object(_)) {
                operations += 1;
                convert_operation(operation, &shared, &util::child_pointer(pointer, key), context, notes);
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

fn convert_operation(operation: &mut Value, of_path: &[BodySource], pointer: &str, context: &Context, notes: &mut Vec<Note>) {
    let own = split_parameters(operation, pointer, context, notes);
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
        [only] if operation.get("consumes").is_none() => only.shared.as_deref(),
        _ => None,
    };
    let request_body = match shared {
        _ if sources.is_empty() => None,
        Some(name) => Some(util::object(vec![("$ref", util::string(&format!("{REQUEST_BODY_REFS}{name}")))])),
        None => build_request_body(&sources, own_consumes.as_deref().or(context.consumes).unwrap_or(&[]), notes),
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
    let has_produces = operation.get("produces").is_some() || context.root_has_produces;
    let listed = has_produces.then(|| own_produces.as_deref().or(context.produces).unwrap_or(&[]));
    if let Some(Value::Object(responses)) = util::get_mut(operation, "responses") {
        let pointer = util::child_pointer(pointer, "responses");
        for (code, response) in responses.iter_mut() {
            convert_response(response, listed, &util::child_pointer(&pointer, code), context, notes);
        }
    }

    convert_operation_schemes(operation, pointer, context, notes);
    x_servers(operation);
    util::remove(operation, "consumes");
    util::remove(operation, "produces");
    rename_security(util::get_mut(operation, "security"), context.security);
}
