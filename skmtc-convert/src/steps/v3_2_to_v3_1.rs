//! OpenAPI 3.2 to 3.1.
//!
//! OpenAPI 3.1 cannot say the things that 3.2 added. Each of them moves to an
//! `x-` extension with a warning, so nothing is lost. The few that have an
//! exact 3.1 form use that form.
//!
//! The 3.1 to 3.2 step puts back each field that this step keeps as an
//! extension, and `dataValue` when the example also has `serializedValue`.
//! Some things do not come back: an XML `nodeType` that 3.1 cannot say, a
//! `dataValue` with no `serializedValue` (it stays `value`), and the copies
//! that replace a `$ref` to `components.mediaTypes`. The README of the crate
//! has the full list.
//!
//! The pointer of a note is the place in the source document, before a move.

use std::collections::{BTreeMap, BTreeSet};

use skmtc_overlays::value::Value;

use crate::note::Note;
use crate::util;
use crate::version::Version;

/// A document can nest as deep as it likes, and a deep one must not use up
/// the stack. The parts below this depth stay as they are.
const MAX_DEPTH: usize = 1024;

/// How many references a chain of references can have before we stop
/// following it. A chain in a real document has one or two.
const MAX_HOPS: usize = 64;

/// How many references to `components.mediaTypes` we replace with a copy. A
/// document where entries hold references to each other could grow without
/// end, so the ones after this number keep their reference.
const MAX_INLINES: usize = 10_000;

const PARAMETERS: &str = "#/components/parameters/";
const QUERYSTRING_COMPONENTS: &str = "#/components/x-querystring-parameters/";
const QUERYSTRING_PARAMETERS: &str = "x-querystring-parameters";
const MEDIA_TYPES: &str = "#/components/mediaTypes/";
const X_MEDIA_TYPES: &str = "#/components/x-mediaTypes/";
const SECURITY_SCHEMES: &str = "#/components/securitySchemes/";

/// The start of the URIs of the JSON Schema dialect and meta-schema of 3.2,
/// and the URIs that 3.1 has for them.
const DIALECT_3_2: &str = "https://spec.openapis.org/oas/3.2/dialect/";
const META_3_2: &str = "https://spec.openapis.org/oas/3.2/meta/";
const DIALECT_3_1: &str = "https://spec.openapis.org/oas/3.1/dialect/base";
const META_3_1: &str = "https://spec.openapis.org/oas/3.1/meta/base";

/// The keys whose value is data, such as an example payload. A `$ref` in
/// there is part of the data, not a reference, so it never changes.
const DATA_KEYS: [&str; 9] =
    ["example", "value", "dataValue", "x-dataValue", "serializedValue", "x-serializedValue", "default", "const", "enum"];

/// The keys whose value is a map from names to objects. The names are not
/// keywords: a property called `example` is a schema, not data.
const NAME_MAPS: [&str; 26] = [
    "paths",
    "webhooks",
    "schemas",
    "responses",
    "parameters",
    "examples",
    "requestBodies",
    "headers",
    "securitySchemes",
    "links",
    "callbacks",
    "pathItems",
    "mediaTypes",
    "x-mediaTypes",
    "x-querystring-parameters",
    "additionalOperations",
    "x-additionalOperations",
    "content",
    "encoding",
    "variables",
    "properties",
    "patternProperties",
    "$defs",
    "definitions",
    "dependentSchemas",
    "scopes",
];

/// The OAuth flows that 3.1 has.
const FLOWS: [&str; 4] = ["implicit", "password", "clientCredentials", "authorizationCode"];

/// The schema keywords whose value is one schema.
const SCHEMA_SINGLE: [&str; 12] = [
    "additionalProperties",
    "unevaluatedProperties",
    "unevaluatedItems",
    "additionalItems",
    "contains",
    "propertyNames",
    "not",
    "if",
    "then",
    "else",
    "contentSchema",
    "items",
];

/// The schema keywords whose value is a map of names to schemas.
const SCHEMA_MAPS: [&str; 5] = ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"];

/// The schema keywords whose value is a list of schemas. `items` was a list
/// in old JSON Schema, so it is in the two lists.
const SCHEMA_LISTS: [&str; 5] = ["allOf", "anyOf", "oneOf", "prefixItems", "items"];

pub fn convert(document: &mut Value, notes: &mut Vec<Note>) {
    util::remove(document, "swagger");
    util::remove(document, "openapi");
    let Value::Object(members) = document else {
        return;
    };
    members.insert(0, ("openapi".into(), util::string(Version::V3_1.text())));

    // In 3.2 `$self` is the base URI of the document. 3.1 has no such field,
    // so a relative reference would resolve against the place the document
    // is read from. Each one is resolved against `$self` first, and one
    // that leads into this document becomes a fragment. This runs before
    // the walk, so the walk sees only local references to this document.
    let base = util::str_at(document, "$self").map(|text| without_fragment(text).to_string());
    if let Some(base) = &base {
        resolve_against_self(document, base, notes);
    }

    let mut cx = Cx {
        notes,
        querystring: querystring_components(document),
        media_types: media_type_components(document),
        inlining: Vec::new(),
        inlines_left: MAX_INLINES,
        copy_budget: COPY_BUDGET.saturating_add(node_count(document).saturating_mul(4)),
        moves: BTreeMap::new(),
        base,
        security_schemes: security_scheme_names(document),
        moved_operations: BTreeSet::new(),
        moved_operation_ids: BTreeSet::new(),
        links: Vec::new(),
    };

    json_schema_dialect(&mut cx, document);
    move_fields(&mut cx, document, "#", "root", &[("$self", "x-self")]);
    field(&mut cx, document, "info", "#", 0, info);
    field(&mut cx, document, "externalDocs", "#", 0, external_docs);
    security(&mut cx, document, "#");
    list_field(&mut cx, document, "servers", "#", 0, server);
    list_field(&mut cx, document, "tags", "#", 0, tag);
    map_field(&mut cx, document, "paths", "#", 0, true, path_item);
    map_field(&mut cx, document, "webhooks", "#", 0, false, path_item);
    field(&mut cx, document, "components", "#", 0, components);

    // A reference can point into a place that moved, such as
    // `#/components/mediaTypes/M/schema`. It can only be fixed once every
    // move is known, so this is a second pass over the whole document.
    rewrite_references(document, &cx.moves);
    check_links(&mut cx);
}

/// A string in a place where it names another place.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Place {
    /// `$ref` of a Reference Object or a schema.
    Ref,
    /// `operationRef` of a Link Object.
    OperationRef,
    /// A value of `mapping`, or `defaultMapping`, of a Discriminator Object.
    /// It can be a schema name, not a reference.
    Mapping,
    /// `$id` of a schema.
    Id,
    /// `externalValue` of an Example Object.
    ExternalValue,
}

/// Calls `visit` with each string in a place that names another place, and
/// whether it is inside a schema with an `$id` of its own (where a reference
/// resolves against that `$id`, not against the document). Example data is
/// not visited: a `$ref` in there is data. Iterative, so a deep document
/// does not use up the stack.
fn for_each_reference(document: &mut Value, visit: &mut dyn FnMut(Place, bool, &mut Box<str>)) {
    // Each value, whether its keys are names (not keywords), and whether it
    // is inside a schema with an `$id`.
    let mut stack: Vec<(&mut Value, bool, bool)> = vec![(document, false, false)];
    while let Some((value, names, scoped)) = stack.pop() {
        match value {
            Value::Array(items) => stack.extend(items.iter_mut().map(|item| (item, false, scoped))),
            Value::Object(members) => {
                if names {
                    stack.extend(members.iter_mut().map(|(_, child)| (child, false, scoped)));
                    continue;
                }
                let inner = scoped || members.iter().any(|(key, child)| &**key == "$id" && util::as_str(child).is_some());
                for (key, child) in members.iter_mut() {
                    match (&**key, child) {
                        // A `$ref` next to an `$id` resolves against that `$id`.
                        // A `$dynamicRef` is a URI reference in the same way.
                        ("$ref" | "$dynamicRef", Value::String(text)) => visit(Place::Ref, inner, text),
                        ("operationRef", Value::String(text)) => visit(Place::OperationRef, scoped, text),
                        ("$id", Value::String(text)) => visit(Place::Id, scoped, text),
                        ("externalValue", Value::String(text)) => visit(Place::ExternalValue, scoped, text),
                        ("defaultMapping" | "x-defaultMapping", Value::String(text)) => {
                            visit(Place::Mapping, inner, text)
                        }
                        // A `mapping` that is not a Discriminator mapping (in
                        // an extension) can hold objects, so the walk goes on
                        // into them.
                        ("mapping", Value::Object(entries)) => {
                            for (_, entry) in entries.iter_mut() {
                                if let Value::String(text) = entry {
                                    visit(Place::Mapping, inner, text);
                                } else {
                                    stack.push((entry, false, inner));
                                }
                            }
                        }
                        (key, _) if DATA_KEYS.contains(&key) => {}
                        // The `examples` of a schema is a list of data. Any
                        // other `examples` is a map of Example Objects.
                        ("examples", Value::Array(_)) => {}
                        (key, child) => stack.push((child, NAME_MAPS.contains(&key), inner)),
                    }
                }
            }
            _ => {}
        }
    }
}

/// Resolves each relative reference against `base`, the `$self` of the
/// document, and makes each reference into this document a fragment.
fn resolve_against_self(document: &mut Value, base: &str, notes: &mut Vec<Note>) {
    let mut count = 0;
    for_each_reference(document, &mut |place, scoped, text| {
        // Inside a schema with an `$id`, a reference resolves against that
        // `$id`, which does not change.
        if scoped {
            return;
        }
        let new = match place {
            Place::Ref | Place::OperationRef => rebased(base, text),
            // A mapping value with none of these characters is a schema
            // name, which 3.2 tries before a reference.
            Place::Mapping if text.contains(['/', '#', ':']) => rebased(base, text),
            Place::Mapping => None,
            Place::Id | Place::ExternalValue => {
                let resolved = resolve(base, text);
                (resolved != **text).then_some(resolved)
            }
        };
        if let Some(new) = new {
            *text = new.into();
            count += 1;
        }
    });
    if count > 0 {
        notes.push(Note::info(
            "#",
            format!("OpenAPI 3.1 has no `$self` to resolve references against: {count} references are resolved against it, and the ones into this document are fragments now."),
        ));
    }
}

/// The new text of a reference that is not a fragment alone: resolved
/// against `base`, and only a fragment when it leads into this document.
/// `None` when nothing changes.
fn rebased(base: &str, reference: &str) -> Option<String> {
    if reference.starts_with('#') {
        return None;
    }
    let resolved = resolve(base, reference);
    let (document, fragment) = split_fragment(&resolved);
    if document == base {
        return Some(format!("#{}", fragment.unwrap_or("")));
    }
    (resolved != reference).then_some(resolved)
}

fn split_fragment(uri: &str) -> (&str, Option<&str>) {
    match uri.split_once('#') {
        Some((before, fragment)) => (before, Some(fragment)),
        None => (uri, None),
    }
}

fn without_fragment(uri: &str) -> &str {
    split_fragment(uri).0
}

/// The parts of a URI reference (RFC 3986 section 3). A part that is not
/// there is `None`, an empty one is `Some("")`.
struct UriParts<'a> {
    scheme: Option<&'a str>,
    authority: Option<&'a str>,
    path: &'a str,
    query: Option<&'a str>,
    fragment: Option<&'a str>,
}

/// Where the `:` after the scheme is, for a URI that starts with a scheme.
fn scheme_end(uri: &str) -> Option<usize> {
    let end = uri.find(':')?;
    let mut chars = uri[..end].chars();
    let first = chars.next()?;
    (first.is_ascii_alphabetic() && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.')))
        .then_some(end)
}

fn uri_parts(uri: &str) -> UriParts<'_> {
    let (rest, fragment) = split_fragment(uri);
    let (rest, query) = match rest.split_once('?') {
        Some((before, query)) => (before, Some(query)),
        None => (rest, None),
    };
    let (scheme, rest) = match scheme_end(rest) {
        Some(end) => (Some(&rest[..end]), &rest[end + 1..]),
        None => (None, rest),
    };
    let (authority, path) = match rest.strip_prefix("//") {
        Some(after) => {
            let end = after.find('/').unwrap_or(after.len());
            (Some(&after[..end]), &after[end..])
        }
        None => (None, rest),
    };
    UriParts { scheme, authority, path, query, fragment }
}

/// Resolves `reference` against `base` (RFC 3986 section 5.2). A base with
/// no scheme gives a reference that is still relative, to the place the
/// base is relative to.
fn resolve(base: &str, reference: &str) -> String {
    let base = uri_parts(base);
    let reference = uri_parts(reference);
    let (scheme, authority, path, query) = if reference.scheme.is_some() {
        (reference.scheme, reference.authority, remove_dot_segments(reference.path), reference.query)
    } else if reference.authority.is_some() {
        (base.scheme, reference.authority, remove_dot_segments(reference.path), reference.query)
    } else if reference.path.is_empty() {
        (base.scheme, base.authority, base.path.to_string(), reference.query.or(base.query))
    } else if reference.path.starts_with('/') {
        (base.scheme, base.authority, remove_dot_segments(reference.path), reference.query)
    } else {
        let merged = match base.path.rfind('/') {
            Some(end) => format!("{}{}", &base.path[..=end], reference.path),
            None if base.authority.is_some() => format!("/{}", reference.path),
            None => reference.path.to_string(),
        };
        (base.scheme, base.authority, remove_dot_segments(&merged), reference.query)
    };
    let mut out = String::new();
    if let Some(scheme) = scheme {
        out.push_str(scheme);
        out.push(':');
    }
    if let Some(authority) = authority {
        out.push_str("//");
        out.push_str(authority);
    }
    out.push_str(&path);
    if let Some(query) = query {
        out.push('?');
        out.push_str(query);
    }
    if let Some(fragment) = reference.fragment {
        out.push('#');
        out.push_str(fragment);
    }
    out
}

/// Takes the `.` and `..` segments out of a path. A relative path keeps the
/// `..` segments that go above its start, because the place they lead to is
/// not known here.
fn remove_dot_segments(path: &str) -> String {
    let (absolute, body) = match path.strip_prefix('/') {
        Some(body) => (true, body),
        None => (false, path),
    };
    let mut out: Vec<&str> = Vec::new();
    let mut ends_in_directory = false;
    for segment in body.split('/') {
        ends_in_directory = matches!(segment, "." | "..");
        match segment {
            "." => {}
            ".." if out.last().is_some_and(|last| *last != "..") => {
                out.pop();
            }
            ".." if !absolute => out.push(".."),
            ".." => {}
            _ => out.push(segment),
        }
    }
    let mut result = if absolute { "/".to_string() } else { String::new() };
    result.push_str(&out.join("/"));
    if ends_in_directory && !out.is_empty() {
        result.push('/');
    }
    result
}

/// Decodes `%XX` in the fragment of a reference. `None` for a broken one.
fn percent_decode(text: &str) -> Option<String> {
    if !text.contains('%') {
        return Some(text.to_string());
    }
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        if bytes[at] == b'%' {
            let hex = std::str::from_utf8(bytes.get(at + 1..at + 3)?).ok()?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            at += 3;
        } else {
            out.push(bytes[at]);
            at += 1;
        }
    }
    String::from_utf8(out).ok()
}

/// Percent-encodes the characters that a URI fragment cannot hold as they
/// are (RFC 3986 section 3.5).
fn percent_encode_fragment(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for character in text.chars() {
        if character.is_ascii_alphanumeric() || "-._~!$&'()*+,;=:@/?".contains(character) {
            out.push(character);
        } else {
            push_percent_encoded(&mut out, character);
        }
    }
    out
}

fn push_percent_encoded(out: &mut String, character: char) {
    let mut buffer = [0; 4];
    for byte in character.encode_utf8(&mut buffer).bytes() {
        out.push_str(&format!("%{byte:02X}"));
    }
}

/// The names of `components.securitySchemes`.
fn security_scheme_names(document: &Value) -> BTreeSet<String> {
    document
        .get("components")
        .and_then(|components| components.get("securitySchemes"))
        .and_then(util::members)
        .map(|members| members.iter().map(|(name, _)| name.to_string()).collect())
        .unwrap_or_default()
}

/// 3.1 tools know only the 3.1 dialect, and the step has taken the 3.2
/// keywords out of the schemas, so a 3.2 dialect becomes the 3.1 one.
fn dialect_3_1(uri: &str) -> Option<&'static str> {
    if uri.starts_with(DIALECT_3_2) {
        Some(DIALECT_3_1)
    } else if uri.starts_with(META_3_2) {
        Some(META_3_1)
    } else {
        None
    }
}

/// Sets `key` of `value` to the 3.1 form of a 3.2 dialect URI, with a note.
fn downgrade_dialect(cx: &mut Cx, value: &mut Value, key: &str, pointer: &str) {
    let Some((old, new)) = util::str_at(value, key).and_then(|old| Some((old.to_string(), dialect_3_1(old)?))) else {
        return;
    };
    util::set(value, key, util::string(new));
    cx.notes.push(Note::info(util::child_pointer(pointer, key), format!("The OpenAPI 3.2 dialect `{old}` is `{new}` in OpenAPI 3.1.")));
}

fn json_schema_dialect(cx: &mut Cx, document: &mut Value) {
    downgrade_dialect(cx, document, "jsonSchemaDialect", "#");
    // 3.2 allows a relative `jsonSchemaDialect`, 3.1 requires a full URI.
    url_field(cx, document, "jsonSchemaDialect", "#");
}

/// A URL field that 3.2 allows to be relative and 3.1 does not: resolved
/// against `$self` when that gives a full URL, else kept with a warning.
fn url_field(cx: &mut Cx, owner: &mut Value, key: &str, pointer: &str) {
    let Some(text) = util::str_at(owner, key).map(str::to_string) else {
        return;
    };
    if scheme_end(&text).is_some() {
        return;
    }
    let field_pointer = util::child_pointer(pointer, key);
    let Some(resolved) = cx.base.as_deref().map(|base| resolve(base, &text)) else {
        cx.warn(
            &field_pointer,
            format!("OpenAPI 3.1 requires a full URL in `{key}`, and `{text}` is relative with no `$self` to resolve it against: it is not changed."),
        );
        return;
    };
    if scheme_end(&resolved).is_some() {
        cx.notes.push(Note::info(
            field_pointer,
            format!("OpenAPI 3.1 requires a full URL in `{key}`: the relative `{text}` is resolved against `$self` to `{resolved}`."),
        ));
        util::set(owner, key, util::string(&resolved));
        return;
    }
    // A relative `$self` gives a URL that is still relative, but it leads to
    // the same place as before, now that there is no `$self` to go through.
    cx.warn(
        &field_pointer,
        format!("OpenAPI 3.1 requires a full URL in `{key}`, and `{text}` is relative to a `$self` that is relative too: it is `{resolved}` now, which is still relative."),
    );
    util::set(owner, key, util::string(&resolved));
}

fn info(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) {
        return;
    }
    url_field(cx, value, "termsOfService", pointer);
    field(cx, value, "contact", pointer, depth, url_object);
    field(cx, value, "license", pointer, depth, url_object);
}

/// A Contact, License or External Documentation Object: each has `url`.
fn url_object(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) {
        return;
    }
    url_field(cx, value, "url", pointer);
}

fn external_docs(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    url_object(cx, value, pointer, depth);
}

/// The `security` list of the root or an operation. In 3.2 a name can be
/// the URI of a security scheme. 3.1 allows only the names of
/// `components.securitySchemes`, so a URI that leads to one becomes its name.
fn security(cx: &mut Cx, owner: &mut Value, pointer: &str) {
    let Some(Value::Array(requirements)) = util::get_mut(owner, "security") else {
        return;
    };
    let list_pointer = util::child_pointer(pointer, "security");
    for (index, requirement) in requirements.iter_mut().enumerate() {
        let Value::Object(members) = requirement else {
            continue;
        };
        let requirement_pointer = format!("{list_pointer}/{index}");
        let mut kept: Vec<(Box<str>, Value)> = Vec::with_capacity(members.len());
        for (name, scopes) in std::mem::take(members) {
            let target = if cx.security_schemes.contains(&*name) { None } else { security_scheme_of(cx, &name) };
            let name = match target {
                Some(target) => {
                    cx.notes.push(Note::info(
                        requirement_pointer.clone(),
                        format!("The security scheme `{name}` is named `{target}` in OpenAPI 3.1, which allows no URI here."),
                    ));
                    target.into_boxed_str()
                }
                None => {
                    if !cx.security_schemes.contains(&*name) && name.contains(['/', '#', ':']) {
                        cx.warn(
                            &requirement_pointer,
                            format!("OpenAPI 3.1 allows only the names of `components.securitySchemes` in a security requirement, and `{name}` is a URI that does not lead to one: it is not changed."),
                        );
                    }
                    name
                }
            };
            // Two names for the one scheme become one, with the scopes of both.
            match kept.iter_mut().find(|(old, _)| *old == name) {
                Some((_, Value::Array(old))) => {
                    if let Value::Array(new) = scopes {
                        for scope in new {
                            if !old.contains(&scope) {
                                old.push(scope);
                            }
                        }
                    }
                }
                // Scopes that are not a list are wrong, so a list takes
                // their place and its scopes are not lost.
                Some((_, old)) => {
                    if matches!(scopes, Value::Array(_)) {
                        *old = scopes;
                    }
                }
                None => kept.push((name, scopes)),
            }
        }
        *members = kept;
    }
}

/// The name in `components.securitySchemes` that the URI `name` leads to.
fn security_scheme_of(cx: &Cx, name: &str) -> Option<String> {
    let local = match &cx.base {
        Some(base) if !name.starts_with('#') => rebased(base, name)?,
        _ => name.to_string(),
    };
    component_name(&local, SECURITY_SCHEMES).filter(|target| cx.security_schemes.contains(target))
}

/// Notes a warning on each link whose operation moved to an extension: in
/// 3.1 it points to no Operation Object.
fn check_links(cx: &mut Cx) {
    for link in std::mem::take(&mut cx.links) {
        let field = if link.operation_ref.as_ref().is_some_and(|target| cx.moved_operations.contains(target)) {
            "operationRef"
        } else if link.operation_id.as_ref().is_some_and(|id| cx.moved_operation_ids.contains(id)) {
            "operationId"
        } else {
            continue;
        };
        cx.warn(
            &link.pointer,
            format!("The `{field}` of the link names an operation under `query` or `additionalOperations`, which OpenAPI 3.1 keeps only in an `x-` extension: in OpenAPI 3.1 the link has no operation."),
        );
    }
}

/// How many values the copies of `components.mediaTypes` entries can add,
/// over four times the size of the document. A small document whose entries
/// copy each other many times must not grow to a huge one.
const COPY_BUDGET: usize = 2_000_000;

/// How many values `value` holds, itself included. Iterative, so a deep
/// value does not use up the stack.
fn node_count(value: &Value) -> usize {
    let mut count = 0;
    let mut stack = vec![value];
    while let Some(value) = stack.pop() {
        count += 1;
        match value {
            Value::Array(items) => stack.extend(items.iter()),
            Value::Object(members) => stack.extend(members.iter().map(|(_, child)| child)),
            _ => {}
        }
    }
    count
}

/// Points each local reference (`$ref`, `operationRef` of a Link, and a
/// reference in a discriminator `mapping`) that leads into a place that
/// moved to the new place. Example data is not changed.
fn rewrite_references(document: &mut Value, moves: &BTreeMap<String, Vec<String>>) {
    if moves.is_empty() {
        return;
    }
    for_each_reference(document, &mut |place, scoped, text| {
        // Inside a schema with an `$id`, a fragment points into that schema,
        // not into the document.
        let local = match place {
            Place::Ref | Place::Mapping => !scoped,
            Place::OperationRef => true,
            Place::Id | Place::ExternalValue => false,
        };
        if local && let Some(moved) = moved_reference(text, moves) {
            *text = moved.into();
        }
    });
}

/// The new text of a local reference that leads into a place that moved.
/// Each part of the pointer is checked, so a reference into a moved place
/// inside another moved place gets both changes. A reference with
/// percent-encoded parts is compared in its decoded form and keeps its
/// encoding.
fn moved_reference(reference: &str, moves: &BTreeMap<String, Vec<String>>) -> Option<String> {
    let path = reference.strip_prefix("#/")?;
    let encoded = path.contains('%');
    let mut source = String::from("#");
    let mut parts: Vec<String> = Vec::new();
    let mut changed = false;
    for part in path.split('/') {
        source.push('/');
        source.push_str(&percent_decode(part)?);
        parts.push(part.to_string());
        if let Some(replacement) = moves.get(&source) {
            parts.truncate(parts.len().saturating_sub(replacement.len()));
            parts.extend(
                replacement.iter().map(|part| if encoded { percent_encode_fragment(part) } else { part.clone() }),
            );
            changed = true;
        }
    }
    changed.then(|| format!("#/{}", parts.join("/")))
}

/// What the walk carries with it.
struct Cx<'a> {
    notes: &'a mut Vec<Note>,
    /// The names in `components.parameters` of the parameters with
    /// `in: querystring`, and of the references to them.
    querystring: BTreeSet<String>,
    /// A copy of `components.mediaTypes` as the source has it.
    media_types: BTreeMap<String, Value>,
    /// The names of the `components.mediaTypes` entries we are inside a copy
    /// of. An entry that holds a reference to itself must not be copied again.
    inlining: Vec<String>,
    inlines_left: usize,
    /// How many more values the copies of media types can add.
    copy_budget: usize,
    /// The places that moved: the source pointer of each one, and the new
    /// parts (in pointer form) for that many parts at the end of the pointer.
    moves: BTreeMap<String, Vec<String>>,
    /// The `$self` of the document with no fragment.
    base: Option<String>,
    /// The names of `components.securitySchemes`.
    security_schemes: BTreeSet<String>,
    /// The source pointers of the operations under `query` and
    /// `additionalOperations`, and their `operationId`s. 3.1 keeps them only
    /// in an extension.
    moved_operations: BTreeSet<String>,
    moved_operation_ids: BTreeSet<String>,
    /// Each Link Object seen, to check once every moved operation is known.
    links: Vec<Link>,
}

/// What a Link Object names, as the walk saw it.
struct Link {
    pointer: String,
    operation_id: Option<String>,
    /// `operationRef` as a decoded JSON pointer, when it is a fragment.
    operation_ref: Option<String>,
}

impl Cx<'_> {
    /// Notes that the operation at `pointer` moves to an extension.
    fn moved_operation(&mut self, pointer: String, operation: &Value) {
        if let Some(id) = util::str_at(operation, "operationId") {
            self.moved_operation_ids.insert(id.to_string());
        }
        self.moved_operations.insert(pointer);
    }

    fn warn(&mut self, pointer: &str, message: String) {
        self.notes.push(Note::warning(pointer, message));
    }

    /// Notes that the member `from` of the object at `pointer` is now `to`.
    fn moved(&mut self, pointer: &str, from: &str, to: &str) {
        self.moves.insert(util::child_pointer(pointer, from), vec![util::pointer_part(to)]);
    }

    /// Notes that the member `from` of the object at `pointer` is now the
    /// member `to` of its sibling `parent`.
    fn moved_to(&mut self, pointer: &str, from: &str, parent: &str, to: &str) {
        self.moves.insert(util::child_pointer(pointer, from), vec![util::pointer_part(parent), util::pointer_part(to)]);
    }

    /// The name and a copy of the Media Type Object that `reference` leads
    /// to, through other references in `components.mediaTypes` if needed.
    fn media_type_target(&self, reference: &str) -> Option<(String, Value)> {
        let mut name = component_name(reference, MEDIA_TYPES)?;
        for _ in 0..MAX_HOPS {
            let target = self.media_types.get(&name)?;
            match util::str_at(target, "$ref") {
                Some(next) => name = component_name(next, MEDIA_TYPES)?,
                None => return util::members(target).map(|_| (name, target.clone())),
            }
        }
        None
    }

    /// For a reference to a component parameter with `in: querystring`:
    /// points it to the place the parameter moves to, and returns true.
    fn rewrite_querystring_ref(&self, parameter: &mut Value) -> bool {
        let Some(reference) = util::str_at(parameter, "$ref") else {
            return false;
        };
        let Some(tail) = reference.strip_prefix(PARAMETERS) else {
            return false;
        };
        if !component_name(reference, PARAMETERS).is_some_and(|name| self.querystring.contains(&name)) {
            return false;
        }
        let moved = format!("{QUERYSTRING_COMPONENTS}{tail}");
        util::set(parameter, "$ref", util::string(&moved));
        true
    }
}

/// The name of the component that `reference` points to, when it points to
/// an entry of the component map `prefix`.
fn component_name(reference: &str, prefix: &str) -> Option<String> {
    // A URI fragment is percent-decoded before it is read as a JSON pointer
    // (RFC 6901 section 6), so `%2F` separates two parts like `/` does.
    let tail = percent_decode(reference.strip_prefix(prefix)?)?;
    if tail.is_empty() || tail.contains('/') {
        return None;
    }
    Some(tail.replace("~1", "/").replace("~0", "~"))
}

/// The names in `components.parameters` that are, or lead to, a parameter
/// with `in: querystring`.
fn querystring_components(document: &Value) -> BTreeSet<String> {
    let mut names = BTreeSet::new();
    let Some(parameters) = document.get("components").and_then(|components| components.get("parameters")) else {
        return names;
    };
    let Some(members) = util::members(parameters) else {
        return names;
    };
    let by_name: BTreeMap<&str, &Value> = members.iter().map(|(name, value)| (&**name, value)).collect();
    for (name, parameter) in members {
        let mut at = parameter;
        for _ in 0..MAX_HOPS {
            let Some(reference) = util::str_at(at, "$ref") else {
                if util::str_at(at, "in") == Some("querystring") {
                    names.insert(name.to_string());
                }
                break;
            };
            let next = component_name(reference, PARAMETERS).and_then(|target| by_name.get(&*target).copied());
            match next {
                Some(next) => at = next,
                None => break,
            }
        }
    }
    names
}

fn media_type_components(document: &Value) -> BTreeMap<String, Value> {
    document
        .get("components")
        .and_then(|components| components.get("mediaTypes"))
        .and_then(util::members)
        .map(|members| members.iter().map(|(name, value)| (name.to_string(), value.clone())).collect())
        .unwrap_or_default()
}

fn is_reference(value: &Value) -> bool {
    util::str_at(value, "$ref").is_some()
}

/// True for a value that the walk must not go into: it is too deep, or it is
/// not an object.
fn skip(value: &Value, depth: usize) -> bool {
    depth > MAX_DEPTH || util::members(value).is_none()
}

type Visit = fn(&mut Cx, &mut Value, &str, usize);

/// Visits the value at `key` of `parent`.
fn field(cx: &mut Cx, parent: &mut Value, key: &str, pointer: &str, depth: usize, visit: Visit) {
    if let Some(child) = util::get_mut(parent, key) {
        visit(cx, child, &util::child_pointer(pointer, key), depth + 1);
    }
}

/// Visits each value of the map at `key` of `parent`. `skip_extensions` is
/// for the maps where a key that starts with `x-` is an extension, not an
/// entry.
fn map_field(
    cx: &mut Cx,
    parent: &mut Value,
    key: &str,
    pointer: &str,
    depth: usize,
    skip_extensions: bool,
    visit: Visit,
) {
    if let Some(Value::Object(members)) = util::get_mut(parent, key) {
        let map_pointer = util::child_pointer(pointer, key);
        for (name, child) in members.iter_mut() {
            if !(skip_extensions && name.starts_with("x-")) {
                visit(cx, child, &util::child_pointer(&map_pointer, name), depth + 2);
            }
        }
    }
}

/// Visits each item of the list at `key` of `parent`.
fn list_field(cx: &mut Cx, parent: &mut Value, key: &str, pointer: &str, depth: usize, visit: Visit) {
    if let Some(Value::Array(items)) = util::get_mut(parent, key) {
        let list_pointer = util::child_pointer(pointer, key);
        for (index, child) in items.iter_mut().enumerate() {
            visit(cx, child, &format!("{list_pointer}/{index}"), depth + 2);
        }
    }
}

/// Gives the member `from` the name `to`, in its place. An old member `to`
/// goes away, because an object cannot have a name two times. Returns
/// `None` when there is no `from`, else whether a different old value went.
fn move_field(value: &mut Value, from: &str, to: &str) -> Option<bool> {
    value.get(from)?;
    let old = util::remove(value, to);
    util::rename(value, from, to);
    Some(old.is_some_and(|old| value.get(to) != Some(&old)))
}

/// Moves each field of 3.2 that `value` has to its `x-` extension, and adds
/// one warning for the object.
fn move_fields(cx: &mut Cx, value: &mut Value, pointer: &str, what: &str, fields: &[(&str, &str)]) {
    let mut from = Vec::new();
    let mut to = Vec::new();
    let mut replaced = Vec::new();
    for (source, target) in fields {
        if let Some(lost_old) = move_field(value, source, target) {
            cx.moved(pointer, source, target);
            from.push(format!("`{source}`"));
            to.push(format!("`{target}`"));
            if lost_old {
                replaced.push(format!("`{target}`"));
            }
        }
    }
    if from.is_empty() {
        return;
    }
    let mut message = format!("OpenAPI 3.1 has no {what} field {}: kept as {}.", from.join(", "), to.join(", "));
    if !replaced.is_empty() {
        message.push_str(&format!(" The old value of {} is replaced.", replaced.join(", ")));
    }
    cx.warn(pointer, message);
}

fn server(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) {
        return;
    }
    move_fields(cx, value, pointer, "Server", &[("name", "x-name")]);
}

fn tag(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) {
        return;
    }
    // `x-displayName` is the name that tools know for the short title of a
    // tag. A tag that has one already keeps it.
    let summary = if value.get("x-displayName").is_some() { "x-summary" } else { "x-displayName" };
    move_fields(cx, value, pointer, "Tag", &[("parent", "x-parent"), ("kind", "x-kind"), ("summary", summary)]);
    field(cx, value, "externalDocs", pointer, depth, external_docs);
}

fn components(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) {
        return;
    }
    map_field(cx, value, "schemas", pointer, depth, false, schema);
    map_field(cx, value, "responses", pointer, depth, false, response);
    map_field(cx, value, "examples", pointer, depth, false, example);
    map_field(cx, value, "requestBodies", pointer, depth, false, request_body);
    map_field(cx, value, "headers", pointer, depth, false, header);
    map_field(cx, value, "securitySchemes", pointer, depth, false, security_scheme);
    map_field(cx, value, "links", pointer, depth, false, link);
    map_field(cx, value, "callbacks", pointer, depth, false, callback);
    map_field(cx, value, "pathItems", pointer, depth, false, path_item);
    map_field(cx, value, "parameters", pointer, depth, false, component_parameter);
    map_field(cx, value, "mediaTypes", pointer, depth, false, component_media_type);

    // A parameter with `in: querystring` is not a valid entry of
    // `components.parameters` in 3.1, so these get a map of their own.
    let mut moved: Vec<(Box<str>, Value)> = Vec::new();
    if let Some(Value::Object(members)) = util::get_mut(value, "parameters") {
        let (querystring, kept) =
            std::mem::take(members).into_iter().partition(|(name, _)| cx.querystring.contains(&**name));
        *members = kept;
        moved = querystring;
    }
    if !moved.is_empty() {
        let count = moved.len();
        let parameters_pointer = util::child_pointer(pointer, "parameters");
        for (name, _) in &moved {
            cx.moved_to(&parameters_pointer, name, QUERYSTRING_PARAMETERS, name);
        }
        // An object cannot have a name two times, so a moved parameter takes
        // the place of an old entry with its name.
        let mut replaced = false;
        match util::get_mut(value, QUERYSTRING_PARAMETERS) {
            Some(existing) if util::members(existing).is_some() => {
                for (name, parameter) in moved {
                    replaced |= existing.get(&name).is_some();
                    util::set(existing, &name, parameter);
                }
            }
            Some(existing) => {
                replaced = true;
                *existing = Value::Object(moved);
            }
            None => util::set(value, QUERYSTRING_PARAMETERS, Value::Object(moved)),
        }
        let mut message = format!(
            "OpenAPI 3.1 has no `in: querystring` parameter: {count} moved to `{QUERYSTRING_PARAMETERS}` of the components."
        );
        if replaced {
            message.push_str(&format!(" An old value in `{QUERYSTRING_PARAMETERS}` is replaced."));
        }
        cx.warn(&parameters_pointer, message);
    }

    if value.get("mediaTypes").is_some() {
        let lost_old = move_field(value, "mediaTypes", "x-mediaTypes").unwrap_or(false);
        cx.moved(pointer, "mediaTypes", "x-mediaTypes");
        let mut message = "OpenAPI 3.1 has no `mediaTypes` components: kept as `x-mediaTypes`, and each reference to an entry is replaced with a copy of the entry.".to_string();
        if lost_old {
            message.push_str(" The old value of `x-mediaTypes` is replaced.");
        }
        cx.warn(&util::child_pointer(pointer, "mediaTypes"), message);
    }
}

fn component_parameter(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if !cx.rewrite_querystring_ref(value) {
        parameter(cx, value, pointer, depth);
    }
}

/// An entry of `components.mediaTypes`. It stays in the components, so a
/// reference to another entry stays a reference, to the new place.
fn component_media_type(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    match util::str_at(value, "$ref").and_then(|reference| reference.strip_prefix(MEDIA_TYPES)) {
        Some(tail) => {
            let moved = format!("{X_MEDIA_TYPES}{tail}");
            util::set(value, "$ref", util::string(&moved));
        }
        None => media_type(cx, value, pointer, depth),
    }
}

fn path_item(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) {
        return;
    }
    parameters(cx, value, pointer, depth);
    list_field(cx, value, "servers", pointer, depth, server);
    for method in util::METHODS {
        field(cx, value, method, pointer, depth, operation);
    }
    // The operations that 3.1 has no place for are converted too, so the
    // document is the same kind all through, and then they move as a whole.
    field(cx, value, "query", pointer, depth, operation);
    map_field(cx, value, "additionalOperations", pointer, depth, false, operation);
    // A link to one of these operations has no target in 3.1.
    if let Some(query) = value.get("query").filter(|query| util::members(query).is_some()) {
        cx.moved_operation(util::child_pointer(pointer, "query"), query);
    }
    if let Some(Value::Object(operations)) = value.get("additionalOperations") {
        let map_pointer = util::child_pointer(pointer, "additionalOperations");
        for (name, operation) in operations {
            cx.moved_operation(util::child_pointer(&map_pointer, name), operation);
        }
    }
    move_fields(
        cx,
        value,
        pointer,
        "Path Item",
        &[("query", "x-query"), ("additionalOperations", "x-additionalOperations")],
    );
}

fn operation(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) {
        return;
    }
    parameters(cx, value, pointer, depth);
    field(cx, value, "requestBody", pointer, depth, request_body);
    map_field(cx, value, "responses", pointer, depth, true, response);
    map_field(cx, value, "callbacks", pointer, depth, false, callback);
    list_field(cx, value, "servers", pointer, depth, server);
    field(cx, value, "externalDocs", pointer, depth, external_docs);
    security(cx, value, pointer);
}

fn callback(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) || is_reference(value) {
        return;
    }
    if let Value::Object(members) = value {
        for (expression, child) in members.iter_mut() {
            if !expression.starts_with("x-") {
                path_item(cx, child, &util::child_pointer(pointer, expression), depth + 1);
            }
        }
    }
}

/// The `parameters` list of an operation or a path item. To give a
/// querystring parameter `in: query` would change what it means, so each one
/// moves out of the list to `x-querystring-parameters` of the same object.
fn parameters(cx: &mut Cx, owner: &mut Value, pointer: &str, depth: usize) {
    // The moved parameters go after the ones an old list has. A value that
    // is not a list is replaced, with a note.
    let (moved_from, replaces_old) = match owner.get(QUERYSTRING_PARAMETERS) {
        Some(Value::Array(existing)) => (existing.len(), false),
        Some(_) => (0, true),
        None => (0, false),
    };
    let Some(Value::Array(items)) = util::get_mut(owner, "parameters") else {
        return;
    };
    let list_pointer = util::child_pointer(pointer, "parameters");
    let mut kept = Vec::with_capacity(items.len());
    let mut moved = Vec::new();
    let mut moves = Vec::new();
    for (index, mut item) in std::mem::take(items).into_iter().enumerate() {
        let querystring = if is_reference(&item) {
            cx.rewrite_querystring_ref(&mut item)
        } else {
            parameter(cx, &mut item, &format!("{list_pointer}/{index}"), depth + 2);
            util::members(&item).is_some() && util::str_at(&item, "in") == Some("querystring")
        };
        // A reference to an item of the list must follow it to its new
        // place, in the other list or at a new position in this one.
        if querystring {
            moves.push((index, QUERYSTRING_PARAMETERS, moved_from + moved.len()));
            moved.push(item);
        } else {
            moves.push((index, "parameters", kept.len()));
            kept.push(item);
        }
    }
    let none_left = kept.is_empty();
    *items = kept;
    if moved.is_empty() {
        return;
    }
    for (index, list, at) in moves {
        if list != "parameters" || index != at {
            cx.moved_to(&list_pointer, &index.to_string(), list, &at.to_string());
        }
    }
    let count = moved.len();
    if none_left {
        util::remove(owner, "parameters");
    }
    match util::get_mut(owner, QUERYSTRING_PARAMETERS) {
        Some(Value::Array(existing)) => existing.extend(moved),
        _ => util::set(owner, QUERYSTRING_PARAMETERS, Value::Array(moved)),
    }
    let mut message = format!(
        "OpenAPI 3.1 has no `in: querystring` parameter: {count} moved from `parameters` to `{QUERYSTRING_PARAMETERS}`."
    );
    if replaces_old {
        message.push_str(&format!(" The old value of `{QUERYSTRING_PARAMETERS}` is replaced."));
    }
    cx.warn(&list_pointer, message);
}

fn parameter(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) || is_reference(value) {
        return;
    }
    // 3.2 added the style `cookie`. With no `style`, a cookie parameter of
    // 3.1 has the style `form`, which is the nearest one.
    if util::str_at(value, "style") == Some("cookie") {
        let lost_old = move_field(value, "style", "x-style").unwrap_or(false);
        cx.moved(pointer, "style", "x-style");
        let mut message = "OpenAPI 3.1 has no parameter style `cookie`: kept as `x-style`, and the parameter has the default style `form`.".to_string();
        if lost_old {
            message.push_str(" The old value of `x-style` is replaced.");
        }
        cx.warn(pointer, message);
    }
    field(cx, value, "schema", pointer, depth, schema);
    content(cx, value, pointer, depth);
    map_field(cx, value, "examples", pointer, depth, false, example);
}

fn header(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) || is_reference(value) {
        return;
    }
    field(cx, value, "schema", pointer, depth, schema);
    content(cx, value, pointer, depth);
    map_field(cx, value, "examples", pointer, depth, false, example);
}

fn request_body(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) || is_reference(value) {
        return;
    }
    content(cx, value, pointer, depth);
}

fn response(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) || is_reference(value) {
        return;
    }
    move_fields(cx, value, pointer, "Response", &[("summary", "x-summary")]);
    // 3.1 requires `description`, 3.2 does not. An empty one says the same
    // as none.
    if let Value::Object(members) = value
        && !members.iter().any(|(name, _)| &**name == "description")
    {
        members.insert(0, ("description".into(), util::string("")));
    }
    map_field(cx, value, "headers", pointer, depth, false, header);
    content(cx, value, pointer, depth);
    map_field(cx, value, "links", pointer, depth, false, link);
}

fn link(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) || is_reference(value) {
        return;
    }
    cx.links.push(Link {
        pointer: pointer.to_string(),
        operation_id: util::str_at(value, "operationId").map(str::to_string),
        operation_ref: util::str_at(value, "operationRef")
            .filter(|target| target.starts_with('#'))
            .and_then(percent_decode),
    });
    field(cx, value, "server", pointer, depth, server);
}

/// The `content` map of a parameter, header, request body or response. In
/// 3.2 an entry can be a reference to `components.mediaTypes`. 3.1 allows no
/// reference there, so the entry becomes a copy of what it points to.
fn content(cx: &mut Cx, owner: &mut Value, pointer: &str, depth: usize) {
    let Some(Value::Object(members)) = util::get_mut(owner, "content") else {
        return;
    };
    let map_pointer = util::child_pointer(pointer, "content");
    for (name, entry) in members.iter_mut() {
        let entry_pointer = util::child_pointer(&map_pointer, name);
        let Some(reference) = util::str_at(entry, "$ref").map(str::to_string) else {
            media_type(cx, entry, &entry_pointer, depth + 2);
            continue;
        };
        let target = cx.media_type_target(&reference).and_then(|(target, copy)| {
            let size = node_count(&copy);
            (cx.inlines_left > 0 && size <= cx.copy_budget && !cx.inlining.contains(&target))
                .then_some((target, copy, size))
        });
        match target {
            Some((target, copy, size)) => {
                // The `description` and `summary` of a Reference Object take
                // the place of those of the entry it points to. A Media Type
                // Object has no `summary`, so it is kept as an extension.
                let description = util::remove(entry, "description");
                let summary = util::remove(entry, "summary");
                *entry = copy;
                let mut overridden = Vec::new();
                if let Some(description) = description {
                    util::set(entry, "description", description);
                    overridden.push("`description`");
                }
                if let Some(summary) = summary {
                    util::set(entry, "x-summary", summary);
                    overridden.push("`summary` (as `x-summary`)");
                }
                if !overridden.is_empty() {
                    cx.notes.push(Note::info(
                        entry_pointer.clone(),
                        format!(
                            "The {} of the reference {} the place of those of the copied entry.",
                            overridden.join(" and "),
                            if overridden.len() == 1 { "takes" } else { "take" }
                        ),
                    ));
                }
                cx.inlines_left -= 1;
                cx.copy_budget -= size;
                cx.inlining.push(target);
                media_type(cx, entry, &entry_pointer, depth + 2);
                cx.inlining.pop();
            }
            None => match reference.strip_prefix(MEDIA_TYPES) {
                Some(tail) => {
                    let moved = format!("{X_MEDIA_TYPES}{tail}");
                    util::set(entry, "$ref", util::string(&moved));
                    cx.warn(
                        &entry_pointer,
                        "OpenAPI 3.1 allows no reference in place of a Media Type Object, and this one could not be replaced with a copy: it points to `x-mediaTypes` of the components now.".to_string(),
                    );
                }
                None => cx.warn(
                    &entry_pointer,
                    "OpenAPI 3.1 allows no reference in place of a Media Type Object: the reference is not changed.".to_string(),
                ),
            },
        }
    }
}

fn media_type(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) {
        return;
    }
    field(cx, value, "schema", pointer, depth, schema);
    field(cx, value, "itemSchema", pointer, depth, schema);
    map_field(cx, value, "examples", pointer, depth, false, example);
    encodings(cx, value, pointer, depth);
    move_fields(
        cx,
        value,
        pointer,
        "Media Type",
        &[
            ("description", "x-description"),
            ("itemSchema", "x-itemSchema"),
            ("prefixEncoding", "x-prefixEncoding"),
            ("itemEncoding", "x-itemEncoding"),
        ],
    );
}

/// The three fields of a Media Type Object or an Encoding Object that hold
/// Encoding Objects.
fn encodings(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    map_field(cx, value, "encoding", pointer, depth, false, encoding);
    list_field(cx, value, "prefixEncoding", pointer, depth, encoding);
    field(cx, value, "itemEncoding", pointer, depth, encoding);
}

fn encoding(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) {
        return;
    }
    map_field(cx, value, "headers", pointer, depth, false, header);
    // In 3.2 an Encoding Object can say how the parts of its own value are
    // encoded.
    encodings(cx, value, pointer, depth);
    move_fields(
        cx,
        value,
        pointer,
        "Encoding",
        &[("encoding", "x-encoding"), ("prefixEncoding", "x-prefixEncoding"), ("itemEncoding", "x-itemEncoding")],
    );
}

fn example(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) || is_reference(value) {
        return;
    }
    let has_value = value.get("value").is_some();
    let has_external = value.get("externalValue").is_some();
    let mut has_data = false;

    if value.get("dataValue").is_some() {
        // `dataValue` is the data before it is serialized, which is what
        // `value` of 3.1 is for most media types. 3.1 allows `value` only
        // where there is no `externalValue`.
        if !has_value && !has_external {
            util::rename(value, "dataValue", "value");
            cx.moved(pointer, "dataValue", "value");
            has_data = true;
            cx.notes.push(Note::info(pointer, "The Example field `dataValue` is `value` in OpenAPI 3.1."));
        } else {
            move_fields(cx, value, pointer, "Example", &[("dataValue", "x-dataValue")]);
        }
    }

    if let Some(lost_old) = move_field(value, "serializedValue", "x-serializedValue") {
        cx.moved(pointer, "serializedValue", "x-serializedValue");
        let mut message =
            "OpenAPI 3.1 has no Example field `serializedValue`: kept as `x-serializedValue`.".to_string();
        if !has_value && !has_data && !has_external {
            message.push_str(" The example has no value in OpenAPI 3.1.");
        }
        if lost_old {
            message.push_str(" The old value of `x-serializedValue` is replaced.");
        }
        cx.warn(pointer, message);
    }
}

fn security_scheme(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) || is_reference(value) {
        return;
    }
    move_fields(
        cx,
        value,
        pointer,
        "Security Scheme",
        &[("deprecated", "x-deprecated"), ("oauth2MetadataUrl", "x-oauth2MetadataUrl")],
    );
    let Some(flows) = util::get_mut(value, "flows") else {
        return;
    };
    if let Some(lost_old) = move_field(flows, "deviceAuthorization", "x-deviceAuthorization") {
        let flows_pointer = util::child_pointer(pointer, "flows");
        cx.moved(&flows_pointer, "deviceAuthorization", "x-deviceAuthorization");
        let mut message =
            "OpenAPI 3.1 has no OAuth flow `deviceAuthorization`: kept as `x-deviceAuthorization`.".to_string();
        if !FLOWS.iter().any(|flow| flows.get(flow).is_some()) {
            message.push_str(" It was the only flow, so the security scheme has no flow in OpenAPI 3.1.");
        }
        if lost_old {
            message.push_str(" The old value of `x-deviceAuthorization` is replaced.");
        }
        cx.warn(&flows_pointer, message);
    }
}

fn schema(cx: &mut Cx, value: &mut Value, pointer: &str, depth: usize) {
    if skip(value, depth) {
        return;
    }
    if let Some(discriminator) = util::get_mut(value, "discriminator")
        && util::members(discriminator).is_some()
    {
        move_fields(
            cx,
            discriminator,
            &util::child_pointer(pointer, "discriminator"),
            "Discriminator",
            &[("defaultMapping", "x-defaultMapping")],
        );
        // 3.1 requires `propertyName`. The 3.2 schema does not, and a
        // discriminator with only `defaultMapping` has nothing left.
        if discriminator.get("propertyName").is_none() {
            let lost_old = move_field(value, "discriminator", "x-discriminator").unwrap_or(false);
            cx.moved(pointer, "discriminator", "x-discriminator");
            let mut message = "OpenAPI 3.1 requires `propertyName` in a Discriminator Object, and this one has none: kept as `x-discriminator`.".to_string();
            if lost_old {
                message.push_str(" The old value of `x-discriminator` is replaced.");
            }
            cx.warn(&util::child_pointer(pointer, "discriminator"), message);
        }
    }
    downgrade_dialect(cx, value, "$schema", pointer);
    field(cx, value, "externalDocs", pointer, depth, external_docs);
    xml(cx, value, pointer);
    for key in SCHEMA_SINGLE {
        field(cx, value, key, pointer, depth, schema);
    }
    for key in SCHEMA_MAPS {
        map_field(cx, value, key, pointer, depth, false, schema);
    }
    for key in SCHEMA_LISTS {
        list_field(cx, value, key, pointer, depth, schema);
    }
}

/// `xml.nodeType` of a schema. 3.1 has `attribute` and `wrapped` in its
/// place, and they can say only some of what `nodeType` says.
fn xml(cx: &mut Cx, schema: &mut Value, pointer: &str) {
    // What `element` and `none` mean depends on whether the schema is of an
    // array. `None` is for a schema that does not say so in a plain way.
    let is_array = plain_type(schema).map(|kind| kind == "array");
    let Some(xml) = util::get_mut(schema, "xml") else {
        return;
    };
    if util::members(xml).is_none() {
        return;
    }
    let xml_pointer = util::child_pointer(pointer, "xml");
    // In 3.2 the namespace is an IRI, in 3.1 a URI. Percent-encoding the
    // characters that are not ASCII gives the same name as a URI.
    if let Some(namespace) = util::str_at(xml, "namespace").filter(|namespace| !namespace.is_ascii()) {
        let mut uri = String::with_capacity(namespace.len());
        for character in namespace.chars() {
            if character.is_ascii() {
                uri.push(character);
            } else {
                push_percent_encoded(&mut uri, character);
            }
        }
        cx.notes.push(Note::info(
            util::child_pointer(&xml_pointer, "namespace"),
            format!("OpenAPI 3.1 requires a URI as the XML namespace: the IRI `{namespace}` is written as `{uri}`."),
        ));
        util::set(xml, "namespace", util::string(&uri));
    }
    let Some(node_type) = util::str_at(xml, "nodeType").map(str::to_string) else {
        return;
    };
    match (node_type.as_str(), is_array) {
        ("attribute", _) => replace_with_true(xml, "attribute"),
        // An array that is an element of its own is a wrapped array.
        ("element", Some(true)) => replace_with_true(xml, "wrapped"),
        // These are what 3.1 does when it has no field: a schema that is not
        // of an array is an element, and an array has no element of its own.
        // An `xml` with nothing left says nothing, so it goes too.
        ("element", Some(false)) | ("none", Some(true)) => {
            util::remove(xml, "nodeType");
            if util::members(xml).is_some_and(Vec::is_empty) {
                util::remove(schema, "xml");
            }
        }
        _ => {
            let lost_old = move_field(xml, "nodeType", "x-nodeType").unwrap_or(false);
            cx.moved(&xml_pointer, "nodeType", "x-nodeType");
            let mut message =
                format!("OpenAPI 3.1 cannot say the XML `nodeType: {node_type}` here: kept as `x-nodeType`.");
            if lost_old {
                message.push_str(" The old value of `x-nodeType` is replaced.");
            }
            cx.warn(&xml_pointer, message);
        }
    }
}

/// The one type of a schema: its `type`, or the one type of a `type` list
/// next to `"null"`, the usual way to say that a value can be null.
fn plain_type(schema: &Value) -> Option<&str> {
    match schema.get("type")? {
        Value::String(kind) => Some(kind),
        Value::Array(kinds) => {
            let mut others = kinds.iter().filter(|kind| util::as_str(kind) != Some("null"));
            let only = util::as_str(others.next()?)?;
            others.next().is_none().then_some(only)
        }
        _ => None,
    }
}

/// Puts `key: true` in the place of `nodeType`.
fn replace_with_true(xml: &mut Value, key: &str) {
    util::remove(xml, key);
    util::rename(xml, "nodeType", key);
    util::set(xml, key, Value::Bool(true));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::note::Level;

    fn parse(json: &str) -> Value {
        Value::parse(json.to_string()).unwrap()
    }

    fn run(source: &str) -> (String, Vec<Note>) {
        let mut document = parse(source);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);
        (document.to_json(0), notes)
    }

    /// Converts `source` and compares with `expected`. Gives the notes.
    fn check(source: &str, expected: &str) -> Vec<Note> {
        let (converted, notes) = run(source);
        assert_eq!(converted, parse(expected).to_json(0));
        notes
    }

    fn pointers(notes: &[Note]) -> Vec<(Level, &str)> {
        notes.iter().map(|note| (note.level, note.pointer.as_str())).collect()
    }

    /// A document with one schema `S`.
    fn with_schema(schema: &str) -> String {
        format!(r#"{{"openapi":"3.1.2","components":{{"schemas":{{"S":{schema}}}}}}}"#)
    }

    /// A document with one response `R`.
    fn with_response(response: &str) -> String {
        format!(r#"{{"openapi":"3.1.2","components":{{"responses":{{"R":{response}}}}}}}"#)
    }

    /// A document with one example `E`.
    fn with_example(example: &str) -> String {
        format!(r#"{{"openapi":"3.1.2","components":{{"examples":{{"E":{example}}}}}}}"#)
    }

    #[test]
    fn sets_the_version_first() {
        let notes = check(
            r#"{"info":{"title":"T","version":"1"},"openapi":"3.2.0","paths":{}}"#,
            r#"{"openapi":"3.1.2","info":{"title":"T","version":"1"},"paths":{}}"#,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn a_document_with_nothing_to_convert_changes_only_the_version() {
        let notes = check(
            r##"{"openapi":"3.2.0","info":{"title":"T","version":"1"},"servers":[{"url":"https://a"}],
            "tags":[{"name":"pets","description":"d","x-displayName":"Pets"}],
            "paths":{"/pets":{"x-note":{"query":1},"parameters":[{"name":"a","in":"query","schema":{"type":"string"}}],
            "get":{"parameters":[{"$ref":"#/components/parameters/P"}],
            "responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"}}}}}}}},
            "components":{"parameters":{"P":{"name":"p","in":"header","schema":{"type":"string"}}},
            "schemas":{"Pet":{"type":"object","discriminator":{"propertyName":"kind","mapping":{"a":"#/components/schemas/Pet"}},
            "xml":{"name":"pet","attribute":false},"properties":{"kind":{"type":"string"}}}},
            "securitySchemes":{"o":{"type":"oauth2","flows":{"implicit":{"authorizationUrl":"https://a","scopes":{}}}}}}}"##,
            r##"{"openapi":"3.1.2","info":{"title":"T","version":"1"},"servers":[{"url":"https://a"}],
            "tags":[{"name":"pets","description":"d","x-displayName":"Pets"}],
            "paths":{"/pets":{"x-note":{"query":1},"parameters":[{"name":"a","in":"query","schema":{"type":"string"}}],
            "get":{"parameters":[{"$ref":"#/components/parameters/P"}],
            "responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"}}}}}}}},
            "components":{"parameters":{"P":{"name":"p","in":"header","schema":{"type":"string"}}},
            "schemas":{"Pet":{"type":"object","discriminator":{"propertyName":"kind","mapping":{"a":"#/components/schemas/Pet"}},
            "xml":{"name":"pet","attribute":false},"properties":{"kind":{"type":"string"}}}},
            "securitySchemes":{"o":{"type":"oauth2","flows":{"implicit":{"authorizationUrl":"https://a","scopes":{}}}}}}}"##,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn moves_self_of_the_root() {
        let notes = check(
            r#"{"openapi":"3.2.0","$self":"https://example.com/api","info":{}}"#,
            r#"{"openapi":"3.1.2","x-self":"https://example.com/api","info":{}}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning("#", "OpenAPI 3.1 has no root field `$self`: kept as `x-self`.")]
        );
    }

    #[test]
    fn moves_the_name_of_a_server_in_every_place() {
        let notes = check(
            r#"{"openapi":"3.2.0","servers":[{"url":"/a","name":"A"},{"url":"/b"}],
            "paths":{"/p":{"servers":[{"url":"/c","name":"C"}],"get":{"servers":[{"url":"/d","name":"D"}],
            "responses":{"200":{"description":"","links":{"l":{"operationId":"o","server":{"url":"/e","name":"E"}}}}}}}}}"#,
            r#"{"openapi":"3.1.2","servers":[{"url":"/a","x-name":"A"},{"url":"/b"}],
            "paths":{"/p":{"servers":[{"url":"/c","x-name":"C"}],"get":{"servers":[{"url":"/d","x-name":"D"}],
            "responses":{"200":{"description":"","links":{"l":{"operationId":"o","server":{"url":"/e","x-name":"E"}}}}}}}}}"#,
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Warning, "#/servers/0"),
                (Level::Warning, "#/paths/~1p/servers/0"),
                (Level::Warning, "#/paths/~1p/get/responses/200/links/l/server"),
                (Level::Warning, "#/paths/~1p/get/servers/0"),
            ]
        );
        assert_eq!(notes[0].message, "OpenAPI 3.1 has no Server field `name`: kept as `x-name`.");
    }

    #[test]
    fn moves_the_fields_of_a_tag_with_one_note() {
        let notes = check(
            r#"{"openapi":"3.2.0","tags":[{"name":"cats","summary":"Cats","parent":"pets","kind":"nav"}]}"#,
            r#"{"openapi":"3.1.2","tags":[{"name":"cats","x-displayName":"Cats","x-parent":"pets","x-kind":"nav"}]}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/tags/0",
                "OpenAPI 3.1 has no Tag field `parent`, `kind`, `summary`: kept as `x-parent`, `x-kind`, `x-displayName`."
            )]
        );
    }

    #[test]
    fn a_tag_with_a_display_name_keeps_it() {
        let notes = check(
            r#"{"openapi":"3.2.0","tags":[{"name":"cats","summary":"Cats","x-displayName":"Felines"}]}"#,
            r#"{"openapi":"3.1.2","tags":[{"name":"cats","x-summary":"Cats","x-displayName":"Felines"}]}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning("#/tags/0", "OpenAPI 3.1 has no Tag field `summary`: kept as `x-summary`.")]
        );
    }

    #[test]
    fn an_extension_with_the_same_name_is_replaced_and_the_note_says_so() {
        let notes = check(
            r#"{"openapi":"3.2.0","servers":[{"x-name":"old","url":"/a","name":"A"},{"x-name":"B","url":"/b","name":"B"}]}"#,
            r#"{"openapi":"3.1.2","servers":[{"url":"/a","x-name":"A"},{"url":"/b","x-name":"B"}]}"#,
        );
        assert_eq!(
            notes,
            vec![
                Note::warning(
                    "#/servers/0",
                    "OpenAPI 3.1 has no Server field `name`: kept as `x-name`. The old value of `x-name` is replaced."
                ),
                Note::warning("#/servers/1", "OpenAPI 3.1 has no Server field `name`: kept as `x-name`."),
            ]
        );
    }

    #[test]
    fn moves_the_query_operation_and_additional_operations() {
        let notes = check(
            r#"{"openapi":"3.2.0","paths":{"/p":{"get":{"responses":{}},
            "query":{"responses":{"200":{"summary":"S"}}},
            "additionalOperations":{"COPY":{"servers":[{"url":"/a","name":"A"}]}}}},
            "webhooks":{"w":{"query":{}}},
            "components":{"pathItems":{"I":{"query":{}}},"callbacks":{"C":{"{$url}":{"query":{}}}}}}"#,
            r#"{"openapi":"3.1.2","paths":{"/p":{"get":{"responses":{}},
            "x-query":{"responses":{"200":{"description":"","x-summary":"S"}}},
            "x-additionalOperations":{"COPY":{"servers":[{"url":"/a","x-name":"A"}]}}}},
            "webhooks":{"w":{"x-query":{}}},
            "components":{"pathItems":{"I":{"x-query":{}}},"callbacks":{"C":{"{$url}":{"x-query":{}}}}}}"#,
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Warning, "#/paths/~1p/query/responses/200"),
                (Level::Warning, "#/paths/~1p/additionalOperations/COPY/servers/0"),
                (Level::Warning, "#/paths/~1p"),
                (Level::Warning, "#/webhooks/w"),
                (Level::Warning, "#/components/callbacks/C/{$url}"),
                (Level::Warning, "#/components/pathItems/I"),
            ]
        );
        assert_eq!(
            notes[2].message,
            "OpenAPI 3.1 has no Path Item field `query`, `additionalOperations`: kept as `x-query`, `x-additionalOperations`."
        );
    }

    #[test]
    fn converts_the_callbacks_of_an_operation() {
        let notes = check(
            r#"{"openapi":"3.2.0","paths":{"/p":{"post":{"callbacks":{"done":{"{$request.body#/url}":{
            "query":{},"post":{"responses":{"200":{"summary":"S","description":"d"}}}}}}}}}}"#,
            r#"{"openapi":"3.1.2","paths":{"/p":{"post":{"callbacks":{"done":{"{$request.body#/url}":{
            "x-query":{},"post":{"responses":{"200":{"x-summary":"S","description":"d"}}}}}}}}}}"#,
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Warning, "#/paths/~1p/post/callbacks/done/{$request.body#~1url}/post/responses/200"),
                (Level::Warning, "#/paths/~1p/post/callbacks/done/{$request.body#~1url}"),
            ]
        );
    }

    #[test]
    fn moves_querystring_parameters_out_of_the_list() {
        let notes = check(
            r#"{"openapi":"3.2.0","paths":{"/p":{
            "parameters":[{"name":"q","in":"querystring","content":{"application/json":{"itemSchema":{}}}}],
            "get":{"parameters":[{"name":"a","in":"query"},{"name":"q","in":"querystring"},{"name":"b","in":"path"}]}}}}"#,
            r#"{"openapi":"3.1.2","paths":{"/p":{
            "get":{"parameters":[{"name":"a","in":"query"},{"name":"b","in":"path"}],
            "x-querystring-parameters":[{"name":"q","in":"querystring"}]},
            "x-querystring-parameters":[{"name":"q","in":"querystring","content":{"application/json":{"x-itemSchema":{}}}}]}}}"#,
        );
        assert_eq!(
            notes,
            vec![
                Note::warning(
                    "#/paths/~1p/parameters/0/content/application~1json",
                    "OpenAPI 3.1 has no Media Type field `itemSchema`: kept as `x-itemSchema`."
                ),
                Note::warning(
                    "#/paths/~1p/parameters",
                    "OpenAPI 3.1 has no `in: querystring` parameter: 1 moved from `parameters` to `x-querystring-parameters`."
                ),
                Note::warning(
                    "#/paths/~1p/get/parameters",
                    "OpenAPI 3.1 has no `in: querystring` parameter: 1 moved from `parameters` to `x-querystring-parameters`."
                ),
            ]
        );
    }

    #[test]
    fn adds_querystring_parameters_to_a_list_that_is_there() {
        check(
            r#"{"openapi":"3.2.0","paths":{"/p":{"get":{"x-querystring-parameters":[{"name":"old"}],
            "parameters":[{"name":"q","in":"querystring"}]}}}}"#,
            r#"{"openapi":"3.1.2","paths":{"/p":{"get":{"x-querystring-parameters":[{"name":"old"},{"name":"q","in":"querystring"}]}}}}"#,
        );
    }

    #[test]
    fn moves_querystring_components_and_rewrites_the_references_to_them() {
        let notes = check(
            r##"{"openapi":"3.2.0","paths":{"/p":{"get":{"parameters":[
            {"$ref":"#/components/parameters/Q"},{"$ref":"#/components/parameters/Alias"},
            {"$ref":"#/components/parameters/P"},{"$ref":"other.yaml#/components/parameters/Q"}]}}},
            "components":{"parameters":{"Q":{"name":"q","in":"querystring"},
            "P":{"name":"p","in":"query"},"Alias":{"$ref":"#/components/parameters/Q"}}}}"##,
            r##"{"openapi":"3.1.2","paths":{"/p":{"get":{"parameters":[
            {"$ref":"#/components/parameters/P"},{"$ref":"other.yaml#/components/parameters/Q"}],
            "x-querystring-parameters":[{"$ref":"#/components/x-querystring-parameters/Q"},
            {"$ref":"#/components/x-querystring-parameters/Alias"}]}}},
            "components":{"parameters":{"P":{"name":"p","in":"query"}},
            "x-querystring-parameters":{"Q":{"name":"q","in":"querystring"},
            "Alias":{"$ref":"#/components/x-querystring-parameters/Q"}}}}"##,
        );
        assert_eq!(
            notes,
            vec![
                Note::warning(
                    "#/paths/~1p/get/parameters",
                    "OpenAPI 3.1 has no `in: querystring` parameter: 2 moved from `parameters` to `x-querystring-parameters`."
                ),
                Note::warning(
                    "#/components/parameters",
                    "OpenAPI 3.1 has no `in: querystring` parameter: 2 moved to `x-querystring-parameters` of the components."
                ),
            ]
        );
    }

    #[test]
    fn a_reference_to_a_component_with_an_escaped_name_is_rewritten() {
        check(
            r##"{"openapi":"3.2.0","paths":{"/p":{"get":{"parameters":[{"$ref":"#/components/parameters/a~1b"}]}}},
            "components":{"parameters":{"a/b":{"name":"q","in":"querystring"}}}}"##,
            r##"{"openapi":"3.1.2","paths":{"/p":{"get":{
            "x-querystring-parameters":[{"$ref":"#/components/x-querystring-parameters/a~1b"}]}}},
            "components":{"parameters":{},"x-querystring-parameters":{"a/b":{"name":"q","in":"querystring"}}}}"##,
        );
    }

    #[test]
    fn moves_the_cookie_style_of_a_parameter() {
        let notes = check(
            r#"{"openapi":"3.2.0","components":{"parameters":{"C":{"name":"c","in":"cookie","style":"cookie"},
            "F":{"name":"f","in":"cookie","style":"form"}}}}"#,
            r#"{"openapi":"3.1.2","components":{"parameters":{"C":{"name":"c","in":"cookie","x-style":"cookie"},
            "F":{"name":"f","in":"cookie","style":"form"}}}}"#,
        );
        assert_eq!(pointers(&notes), vec![(Level::Warning, "#/components/parameters/C")]);
    }

    #[test]
    fn moves_the_fields_of_a_media_type() {
        let notes = check(
            r#"{"openapi":"3.2.0","components":{"requestBodies":{"B":{"content":{"application/jsonl":{
            "itemSchema":{"type":"object","xml":{"nodeType":"attribute"}},
            "prefixEncoding":[{"contentType":"text/plain"}],"itemEncoding":{"contentType":"image/png"}}}}}}}"#,
            r#"{"openapi":"3.1.2","components":{"requestBodies":{"B":{"content":{"application/jsonl":{
            "x-itemSchema":{"type":"object","xml":{"attribute":true}},
            "x-prefixEncoding":[{"contentType":"text/plain"}],"x-itemEncoding":{"contentType":"image/png"}}}}}}}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/components/requestBodies/B/content/application~1jsonl",
                "OpenAPI 3.1 has no Media Type field `itemSchema`, `prefixEncoding`, `itemEncoding`: kept as `x-itemSchema`, `x-prefixEncoding`, `x-itemEncoding`."
            )]
        );
    }

    #[test]
    fn moves_the_nested_fields_of_an_encoding() {
        let notes = check(
            r#"{"openapi":"3.2.0","components":{"requestBodies":{"B":{"content":{"multipart/form-data":{
            "encoding":{"part":{"contentType":"multipart/mixed","headers":{"H":{"schema":{"xml":{"nodeType":"attribute"}}}},
            "encoding":{"inner":{}},"prefixEncoding":[{}],"itemEncoding":{}}}}}}}}}"#,
            r#"{"openapi":"3.1.2","components":{"requestBodies":{"B":{"content":{"multipart/form-data":{
            "encoding":{"part":{"contentType":"multipart/mixed","headers":{"H":{"schema":{"xml":{"attribute":true}}}},
            "x-encoding":{"inner":{}},"x-prefixEncoding":[{}],"x-itemEncoding":{}}}}}}}}}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/components/requestBodies/B/content/multipart~1form-data/encoding/part",
                "OpenAPI 3.1 has no Encoding field `encoding`, `prefixEncoding`, `itemEncoding`: kept as `x-encoding`, `x-prefixEncoding`, `x-itemEncoding`."
            )]
        );
    }

    #[test]
    fn moves_the_summary_of_a_response() {
        let notes = check(
            &with_response(r#"{"summary":"S","description":"d","headers":{"H":{"examples":{"e":{"dataValue":1}}}}}"#),
            &with_response(r#"{"x-summary":"S","description":"d","headers":{"H":{"examples":{"e":{"value":1}}}}}"#),
        );
        assert_eq!(
            pointers(&notes),
            vec![(Level::Warning, "#/components/responses/R"), (Level::Info, "#/components/responses/R/headers/H/examples/e")]
        );
        assert_eq!(notes[0].message, "OpenAPI 3.1 has no Response field `summary`: kept as `x-summary`.");
    }

    #[test]
    fn a_response_with_no_description_gets_an_empty_one() {
        let notes = check(&with_response(r#"{"content":{}}"#), &with_response(r#"{"description":"","content":{}}"#));
        assert!(notes.is_empty());
    }

    #[test]
    fn a_reference_to_a_response_is_not_changed() {
        let source = with_response(r##"{"$ref":"#/components/responses/Other","summary":"S"}"##);
        let notes = check(&source, &source);
        assert!(notes.is_empty());
    }

    #[test]
    fn data_value_becomes_value() {
        let notes = check(&with_example(r#"{"summary":"s","dataValue":{"a":1}}"#), &with_example(r#"{"summary":"s","value":{"a":1}}"#));
        assert_eq!(
            notes,
            vec![Note::info("#/components/examples/E", "The Example field `dataValue` is `value` in OpenAPI 3.1.")]
        );
    }

    #[test]
    fn data_value_next_to_a_value_is_kept_as_an_extension() {
        let notes = check(&with_example(r#"{"value":1,"dataValue":2}"#), &with_example(r#"{"value":1,"x-dataValue":2}"#));
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/components/examples/E",
                "OpenAPI 3.1 has no Example field `dataValue`: kept as `x-dataValue`."
            )]
        );
    }

    #[test]
    fn data_value_next_to_an_external_value_is_kept_as_an_extension() {
        let notes = check(
            &with_example(r#"{"dataValue":2,"externalValue":"https://a"}"#),
            &with_example(r#"{"x-dataValue":2,"externalValue":"https://a"}"#),
        );
        assert_eq!(pointers(&notes), vec![(Level::Warning, "#/components/examples/E")]);
    }

    #[test]
    fn serialized_value_is_kept_as_an_extension() {
        let notes = check(
            &with_example(r#"{"dataValue":{"a":1},"serializedValue":"a=1"}"#),
            &with_example(r#"{"value":{"a":1},"x-serializedValue":"a=1"}"#),
        );
        assert_eq!(
            notes,
            vec![
                Note::info("#/components/examples/E", "The Example field `dataValue` is `value` in OpenAPI 3.1."),
                Note::warning(
                    "#/components/examples/E",
                    "OpenAPI 3.1 has no Example field `serializedValue`: kept as `x-serializedValue`."
                ),
            ]
        );
    }

    #[test]
    fn a_serialized_value_alone_leaves_an_example_with_no_value() {
        let notes = check(&with_example(r#"{"serializedValue":"a=1"}"#), &with_example(r#"{"x-serializedValue":"a=1"}"#));
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/components/examples/E",
                "OpenAPI 3.1 has no Example field `serializedValue`: kept as `x-serializedValue`. The example has no value in OpenAPI 3.1."
            )]
        );
    }

    #[test]
    fn converts_the_examples_of_parameters_and_media_types() {
        let notes = check(
            r#"{"openapi":"3.2.0","paths":{"/p":{"get":{"parameters":[{"name":"a","in":"query","examples":{"e":{"dataValue":1}}}],
            "requestBody":{"content":{"application/json":{"examples":{"e":{"dataValue":2}}}}}}}}}"#,
            r#"{"openapi":"3.1.2","paths":{"/p":{"get":{"parameters":[{"name":"a","in":"query","examples":{"e":{"value":1}}}],
            "requestBody":{"content":{"application/json":{"examples":{"e":{"value":2}}}}}}}}}"#,
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Info, "#/paths/~1p/get/parameters/0/examples/e"),
                (Level::Info, "#/paths/~1p/get/requestBody/content/application~1json/examples/e"),
            ]
        );
    }

    #[test]
    fn moves_the_default_mapping_of_a_discriminator_at_any_depth() {
        let notes = check(
            &with_schema(
                r##"{"discriminator":{"propertyName":"k","defaultMapping":"#/components/schemas/S"},
                "properties":{"x-inner":{"items":{"oneOf":[{"discriminator":{"propertyName":"j","defaultMapping":"A"}}]}}}}"##,
            ),
            &with_schema(
                r##"{"discriminator":{"propertyName":"k","x-defaultMapping":"#/components/schemas/S"},
                "properties":{"x-inner":{"items":{"oneOf":[{"discriminator":{"propertyName":"j","x-defaultMapping":"A"}}]}}}}"##,
            ),
        );
        assert_eq!(
            notes,
            vec![
                Note::warning(
                    "#/components/schemas/S/discriminator",
                    "OpenAPI 3.1 has no Discriminator field `defaultMapping`: kept as `x-defaultMapping`."
                ),
                Note::warning(
                    "#/components/schemas/S/properties/x-inner/items/oneOf/0/discriminator",
                    "OpenAPI 3.1 has no Discriminator field `defaultMapping`: kept as `x-defaultMapping`."
                ),
            ]
        );
    }

    #[test]
    fn converts_schemas_under_every_keyword() {
        let attribute = r#"{"xml":{"nodeType":"attribute"}}"#;
        let converted = r#"{"xml":{"attribute":true}}"#;
        let keywords = |inner: &str| {
            format!(
                r#"{{"additionalProperties":{inner},"unevaluatedProperties":{inner},"unevaluatedItems":{inner},
                "contains":{inner},"propertyNames":{inner},"not":{inner},"if":{inner},"then":{inner},"else":{inner},
                "contentSchema":{inner},"items":{inner},"properties":{{"a":{inner}}},"patternProperties":{{"^a":{inner}}},
                "$defs":{{"a":{inner}}},"dependentSchemas":{{"a":{inner}}},"allOf":[{inner}],"anyOf":[{inner}],
                "oneOf":[{inner}],"prefixItems":[{inner}],
                "example":{inner},"default":{inner},"const":{inner},"enum":[{inner}],"examples":[{inner}]}}"#
            )
        };
        // The last line of keywords holds data, not schemas: it does not change.
        let expected = keywords(converted).replace(
            r#""example":{"xml":{"attribute":true}},"default":{"xml":{"attribute":true}},"const":{"xml":{"attribute":true}},"enum":[{"xml":{"attribute":true}}],"examples":[{"xml":{"attribute":true}}]"#,
            r#""example":{"xml":{"nodeType":"attribute"}},"default":{"xml":{"nodeType":"attribute"}},"const":{"xml":{"nodeType":"attribute"}},"enum":[{"xml":{"nodeType":"attribute"}}],"examples":[{"xml":{"nodeType":"attribute"}}]"#,
        );
        let notes = check(&with_schema(&keywords(attribute)), &with_schema(&expected));
        assert!(notes.is_empty());
    }

    #[test]
    fn converts_the_schemas_of_parameters_headers_and_media_types() {
        check(
            r#"{"openapi":"3.2.0","paths":{"/p":{"get":{"parameters":[{"name":"a","in":"query","schema":{"xml":{"nodeType":"attribute"}}}],
            "responses":{"200":{"description":"d","headers":{"H":{"schema":{"xml":{"nodeType":"attribute"}}}},
            "content":{"application/xml":{"schema":{"xml":{"nodeType":"attribute"}}}}}}}}},
            "components":{"headers":{"H":{"content":{"text/plain":{"schema":{"xml":{"nodeType":"attribute"}}}}}}}}"#,
            r#"{"openapi":"3.1.2","paths":{"/p":{"get":{"parameters":[{"name":"a","in":"query","schema":{"xml":{"attribute":true}}}],
            "responses":{"200":{"description":"d","headers":{"H":{"schema":{"xml":{"attribute":true}}}},
            "content":{"application/xml":{"schema":{"xml":{"attribute":true}}}}}}}}},
            "components":{"headers":{"H":{"content":{"text/plain":{"schema":{"xml":{"attribute":true}}}}}}}}"#,
        );
    }

    #[test]
    fn xml_node_type_attribute_is_attribute_true() {
        let notes = check(
            &with_schema(r#"{"type":"string","xml":{"name":"id","nodeType":"attribute","attribute":false}}"#),
            &with_schema(r#"{"type":"string","xml":{"name":"id","attribute":true}}"#),
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn xml_node_type_element_of_an_array_is_wrapped_true() {
        let notes = check(
            &with_schema(r#"{"type":"array","xml":{"nodeType":"element","name":"pets"},"items":{"type":"string"}}"#),
            &with_schema(r#"{"type":"array","xml":{"wrapped":true,"name":"pets"},"items":{"type":"string"}}"#),
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn xml_node_types_that_are_the_default_of_3_1_go_away() {
        let notes = check(
            &with_schema(
                r#"{"type":"object","xml":{"nodeType":"element","name":"pet"},
                "properties":{"list":{"type":"array","xml":{"nodeType":"none"}}}}"#,
            ),
            &with_schema(r#"{"type":"object","xml":{"name":"pet"},"properties":{"list":{"type":"array"}}}"#),
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn xml_node_types_of_a_nullable_type_have_their_exact_form() {
        let notes = check(
            r#"{"openapi":"3.2.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{
            "A":{"type":["array","null"],"items":{"type":"string"},"xml":{"nodeType":"element"}},
            "B":{"type":["string","null"],"xml":{"nodeType":"element"}}}}}"#,
            r#"{"openapi":"3.1.2","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{
            "A":{"type":["array","null"],"items":{"type":"string"},"xml":{"wrapped":true}},
            "B":{"type":["string","null"]}}}}"#,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn an_xml_namespace_iri_becomes_a_uri() {
        let notes = check(
            &with_schema(r#"{"type":"string","xml":{"namespace":"https://example.com/ns/über"}}"#),
            &with_schema(r#"{"type":"string","xml":{"namespace":"https://example.com/ns/%C3%BCber"}}"#),
        );
        assert_eq!(pointers(&notes), vec![(Level::Info, "#/components/schemas/S/xml/namespace")]);
    }

    #[test]
    fn a_discriminator_with_only_a_default_mapping_is_kept_as_an_extension() {
        let notes = check(
            &with_schema(
                r##"{"type":"object","discriminator":{"defaultMapping":"#/components/schemas/Other"},
                "oneOf":[{"$ref":"#/components/schemas/Other"}]}"##,
            ),
            &with_schema(
                r##"{"type":"object","x-discriminator":{"x-defaultMapping":"#/components/schemas/Other"},
                "oneOf":[{"$ref":"#/components/schemas/Other"}]}"##,
            ),
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Warning, "#/components/schemas/S/discriminator"),
                (Level::Warning, "#/components/schemas/S/discriminator"),
            ]
        );
        assert_eq!(
            notes[1].message,
            "OpenAPI 3.1 requires `propertyName` in a Discriminator Object, and this one has none: kept as `x-discriminator`."
        );
    }

    #[test]
    fn a_media_type_description_is_kept_as_an_extension() {
        let notes = check(
            r#"{"openapi":"3.2.0","paths":{"/a":{"get":{"responses":{"200":{"description":"ok",
            "content":{"application/json":{"description":"A pet as JSON","schema":{"type":"object"}}}}}}}}}"#,
            r#"{"openapi":"3.1.2","paths":{"/a":{"get":{"responses":{"200":{"description":"ok",
            "content":{"application/json":{"x-description":"A pet as JSON","schema":{"type":"object"}}}}}}}}}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/paths/~1a/get/responses/200/content/application~1json",
                "OpenAPI 3.1 has no Media Type field `description`: kept as `x-description`."
            )]
        );
    }

    #[test]
    fn the_description_of_a_media_type_reference_replaces_the_one_of_the_copy() {
        let notes = check(
            r##"{"openapi":"3.2.0","paths":{"/a":{"get":{"responses":{"200":{"description":"ok","content":{
            "application/json":{"$ref":"#/components/mediaTypes/M","description":"The pet that was found","summary":"Pet"}}}}}}},
            "components":{"mediaTypes":{"M":{"description":"A pet","schema":{"type":"object"}}}}}"##,
            r##"{"openapi":"3.1.2","paths":{"/a":{"get":{"responses":{"200":{"description":"ok","content":{
            "application/json":{"x-description":"The pet that was found","schema":{"type":"object"},"x-summary":"Pet"}}}}}}},
            "components":{"x-mediaTypes":{"M":{"x-description":"A pet","schema":{"type":"object"}}}}}"##,
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Info, "#/paths/~1a/get/responses/200/content/application~1json"),
                (Level::Warning, "#/paths/~1a/get/responses/200/content/application~1json"),
                (Level::Warning, "#/components/mediaTypes/M"),
                (Level::Warning, "#/components/mediaTypes"),
            ]
        );
    }

    #[test]
    fn relative_urls_are_resolved_against_self() {
        let notes = check(
            r#"{"openapi":"3.2.0","$self":"https://example.com/apis/v1/openapi.json",
            "info":{"title":"T","version":"1","termsOfService":"/terms","contact":{"url":"../contact"},"license":{"name":"MIT","url":"LICENSE"}},
            "externalDocs":{"url":"docs/"},"tags":[{"name":"t","externalDocs":{"url":"https://a.test/t"}}],
            "paths":{"/a":{"get":{"externalDocs":{"url":"op"}}}}}"#,
            r#"{"openapi":"3.1.2","x-self":"https://example.com/apis/v1/openapi.json",
            "info":{"title":"T","version":"1","termsOfService":"https://example.com/terms","contact":{"url":"https://example.com/apis/contact"},
            "license":{"name":"MIT","url":"https://example.com/apis/v1/LICENSE"}},
            "externalDocs":{"url":"https://example.com/apis/v1/docs/"},"tags":[{"name":"t","externalDocs":{"url":"https://a.test/t"}}],
            "paths":{"/a":{"get":{"externalDocs":{"url":"https://example.com/apis/v1/op"}}}}}"#,
        );
        assert_eq!(notes.iter().filter(|note| note.level == Level::Info).count(), 5);
    }

    #[test]
    fn relative_urls_with_no_self_are_kept_with_a_warning() {
        let notes = check(
            r#"{"openapi":"3.2.0","info":{"title":"T","version":"1","termsOfService":"/terms","contact":{"url":"/contact"},
            "license":{"name":"MIT","url":"LICENSE"}},"externalDocs":{"url":"docs/"},"paths":{}}"#,
            r#"{"openapi":"3.1.2","info":{"title":"T","version":"1","termsOfService":"/terms","contact":{"url":"/contact"},
            "license":{"name":"MIT","url":"LICENSE"}},"externalDocs":{"url":"docs/"},"paths":{}}"#,
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Warning, "#/info/termsOfService"),
                (Level::Warning, "#/info/contact/url"),
                (Level::Warning, "#/info/license/url"),
                (Level::Warning, "#/externalDocs/url"),
            ]
        );
    }

    #[test]
    fn security_scheme_uris_become_names() {
        let notes = check(
            r##"{"openapi":"3.2.0","$self":"https://a.test/api.json","security":[{"#/components/securitySchemes/key":[]},
            {"https://a.test/api.json#/components/securitySchemes/o":["a"],"o":["b","a"]},{"other.json#/components/securitySchemes/x":[]}],
            "paths":{"/p":{"get":{"security":[{"#/components/securitySchemes/key":[]}]}}},
            "components":{"securitySchemes":{"key":{"type":"apiKey","in":"header","name":"k"},
            "o":{"type":"oauth2","flows":{"implicit":{"authorizationUrl":"https://a.test","scopes":{}}}}}}}"##,
            r##"{"openapi":"3.1.2","x-self":"https://a.test/api.json","security":[{"key":[]},{"o":["a","b"]},{"other.json#/components/securitySchemes/x":[]}],
            "paths":{"/p":{"get":{"security":[{"key":[]}]}}},
            "components":{"securitySchemes":{"key":{"type":"apiKey","in":"header","name":"k"},
            "o":{"type":"oauth2","flows":{"implicit":{"authorizationUrl":"https://a.test","scopes":{}}}}}}}"##,
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Warning, "#"),
                (Level::Info, "#/security/0"),
                (Level::Info, "#/security/1"),
                (Level::Warning, "#/security/2"),
                (Level::Info, "#/paths/~1p/get/security/0"),
            ]
        );
    }

    #[test]
    fn links_to_operations_that_move_get_a_warning() {
        let notes = check(
            r##"{"openapi":"3.2.0","paths":{"/s":{"query":{"operationId":"search","responses":{"200":{"description":"ok"}}},
            "additionalOperations":{"COPY":{"operationId":"copy"}},
            "get":{"operationId":"g","responses":{"200":{"description":"ok","links":{"byId":{"operationId":"search"},
            "byRef":{"operationRef":"#/paths/~1s/query"},"copy":{"operationRef":"#/paths/~1s/additionalOperations/COPY"},
            "fine":{"operationId":"g"}}}}}}}}"##,
            r##"{"openapi":"3.1.2","paths":{"/s":{"x-query":{"operationId":"search","responses":{"200":{"description":"ok"}}},
            "x-additionalOperations":{"COPY":{"operationId":"copy"}},
            "get":{"operationId":"g","responses":{"200":{"description":"ok","links":{"byId":{"operationId":"search"},
            "byRef":{"operationRef":"#/paths/~1s/x-query"},"copy":{"operationRef":"#/paths/~1s/x-additionalOperations/COPY"},
            "fine":{"operationId":"g"}}}}}}}}"##,
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Warning, "#/paths/~1s"),
                (Level::Warning, "#/paths/~1s/get/responses/200/links/byId"),
                (Level::Warning, "#/paths/~1s/get/responses/200/links/byRef"),
                (Level::Warning, "#/paths/~1s/get/responses/200/links/copy"),
            ]
        );
        assert!(notes[2].message.starts_with("The `operationRef` of the link"));
    }

    #[test]
    fn references_are_resolved_against_self() {
        let notes = check(
            r##"{"openapi":"3.2.0","$self":"https://example.com/api/openapi.json","paths":{},
            "components":{"schemas":{"A":{"$ref":"common.json#/B"},"C":{"$ref":"https://example.com/api/openapi.json#/components/mediaTypes/M/schema"},
            "D":{"$ref":"openapi.json#/components/schemas/A"},"E":{"$ref":"#/components/schemas/A"},
            "F":{"$id":"https://other.test/f.json","properties":{"g":{"$ref":"g.json"}}},
            "G":{"$id":"g/","$ref":"h.json","discriminator":{"propertyName":"k","mapping":{"a":"Other","b":"x.json#/X"}}}},
            "examples":{"X":{"externalValue":"ex.json"}},
            "mediaTypes":{"M":{"schema":{"type":"string"}}}}}"##,
            r##"{"openapi":"3.1.2","x-self":"https://example.com/api/openapi.json","paths":{},
            "components":{"schemas":{"A":{"$ref":"https://example.com/api/common.json#/B"},"C":{"$ref":"#/components/x-mediaTypes/M/schema"},
            "D":{"$ref":"#/components/schemas/A"},"E":{"$ref":"#/components/schemas/A"},
            "F":{"$id":"https://other.test/f.json","properties":{"g":{"$ref":"g.json"}}},
            "G":{"$id":"https://example.com/api/g/","$ref":"h.json","discriminator":{"propertyName":"k","mapping":{"a":"Other","b":"x.json#/X"}}}},
            "examples":{"X":{"externalValue":"https://example.com/api/ex.json"}},
            "x-mediaTypes":{"M":{"schema":{"type":"string"}}}}}"##,
        );
        assert_eq!(notes[0], Note::info("#", "OpenAPI 3.1 has no `$self` to resolve references against: 5 references are resolved against it, and the ones into this document are fragments now."));
    }

    #[test]
    fn resolves_uri_references() {
        let base = "https://a.test/b/c/d;p?q";
        for (reference, expected) in [
            ("g", "https://a.test/b/c/g"),
            ("./g", "https://a.test/b/c/g"),
            ("g/", "https://a.test/b/c/g/"),
            ("/g", "https://a.test/g"),
            ("//g", "https://g"),
            ("?y", "https://a.test/b/c/d;p?y"),
            ("g#s", "https://a.test/b/c/g#s"),
            ("", "https://a.test/b/c/d;p?q"),
            (".", "https://a.test/b/c/"),
            ("..", "https://a.test/b/"),
            ("../..", "https://a.test/"),
            ("../../../g", "https://a.test/g"),
            ("g;x=1/../y", "https://a.test/b/c/y"),
            ("other:x", "other:x"),
        ] {
            assert_eq!(resolve(base, reference), expected, "{reference}");
        }
        assert_eq!(resolve("api/openapi.json", "../x.json"), "x.json");
        assert_eq!(resolve("openapi.json", "../x.json"), "../x.json");
        assert_eq!(resolve("/api/openapi.json", "x.json"), "/api/x.json");
    }

    #[test]
    fn a_relative_self_still_gives_the_same_place() {
        check(
            r#"{"openapi":"3.2.0","$self":"/api/openapi.json","components":{"schemas":{"A":{"$ref":"common.json#/B"}}}}"#,
            r#"{"openapi":"3.1.2","x-self":"/api/openapi.json","components":{"schemas":{"A":{"$ref":"/api/common.json#/B"}}}}"#,
        );
    }

    #[test]
    fn a_url_relative_to_a_relative_self_keeps_its_place_with_a_warning() {
        let notes = check(
            r#"{"openapi":"3.2.0","$self":"/api/openapi.json","info":{"title":"T","version":"1","termsOfService":"terms"}}"#,
            r#"{"openapi":"3.1.2","x-self":"/api/openapi.json","info":{"title":"T","version":"1","termsOfService":"/api/terms"}}"#,
        );
        assert_eq!(pointers(&notes), vec![(Level::Warning, "#"), (Level::Warning, "#/info/termsOfService")]);
        assert!(notes[1].message.contains("`$self` that is relative too"));
    }

    #[test]
    fn a_relative_json_schema_dialect_is_resolved_against_self() {
        let notes = check(
            r#"{"openapi":"3.2.0","$self":"https://example.com/api/openapi.json","jsonSchemaDialect":"dialect.json"}"#,
            r#"{"openapi":"3.1.2","x-self":"https://example.com/api/openapi.json","jsonSchemaDialect":"https://example.com/api/dialect.json"}"#,
        );
        assert_eq!(pointers(&notes), vec![(Level::Info, "#/jsonSchemaDialect"), (Level::Warning, "#")]);
        let notes = check(
            r#"{"openapi":"3.2.0","jsonSchemaDialect":"dialect.json"}"#,
            r#"{"openapi":"3.1.2","jsonSchemaDialect":"dialect.json"}"#,
        );
        assert_eq!(pointers(&notes), vec![(Level::Warning, "#/jsonSchemaDialect")]);
    }

    #[test]
    fn a_dynamic_ref_is_resolved_against_self() {
        check(
            r##"{"openapi":"3.2.0","$self":"https://example.com/api/openapi.json",
            "components":{"schemas":{"A":{"$dynamicRef":"meta.json#node"},"B":{"$dynamicRef":"#node"}}}}"##,
            r##"{"openapi":"3.1.2","x-self":"https://example.com/api/openapi.json",
            "components":{"schemas":{"A":{"$dynamicRef":"https://example.com/api/meta.json#node"},"B":{"$dynamicRef":"#node"}}}}"##,
        );
    }

    #[test]
    fn an_encoded_slash_in_a_media_type_reference_is_two_parts() {
        // `a%2Fb` is the pointer `/a/b`, not the entry `a/b`, so it is not
        // a reference to an entry and gets no copy.
        let notes = check(
            r##"{"openapi":"3.2.0","components":{"mediaTypes":{"a/b":{"schema":{}}},"responses":{"R":{"description":"d",
            "content":{"x/y":{"$ref":"#/components/mediaTypes/a~1b"},"x/z":{"$ref":"#/components/mediaTypes/a%2Fb"}}}}}}"##,
            r##"{"openapi":"3.1.2","components":{"x-mediaTypes":{"a/b":{"schema":{}}},"responses":{"R":{"description":"d",
            "content":{"x/y":{"schema":{}},"x/z":{"$ref":"#/components/x-mediaTypes/a%2Fb"}}}}}}"##,
        );
        assert_eq!(notes[0].pointer, "#/components/responses/R/content/x~1z");
    }

    #[test]
    fn a_name_with_scopes_that_are_not_a_list_does_not_lose_the_list_of_the_other_name() {
        check(
            r##"{"openapi":"3.2.0","security":[{"#/components/securitySchemes/k":"x","k":["a"]}],
            "components":{"securitySchemes":{"k":{"type":"apiKey","in":"header","name":"k"}}}}"##,
            r##"{"openapi":"3.1.2","security":[{"k":["a"]}],
            "components":{"securitySchemes":{"k":{"type":"apiKey","in":"header","name":"k"}}}}"##,
        );
    }

    #[test]
    fn mapping_references_into_moved_places_follow_them() {
        check(
            r##"{"openapi":"3.2.0","components":{"schemas":{"P":{"oneOf":[{"$ref":"#/components/mediaTypes/M/schema"}],
            "discriminator":{"propertyName":"k","mapping":{"a":"#/components/mediaTypes/M/schema","b":"P"}}}},
            "mediaTypes":{"M":{"schema":{"type":"object"}}}}}"##,
            r##"{"openapi":"3.1.2","components":{"schemas":{"P":{"oneOf":[{"$ref":"#/components/x-mediaTypes/M/schema"}],
            "discriminator":{"propertyName":"k","mapping":{"a":"#/components/x-mediaTypes/M/schema","b":"P"}}}},
            "x-mediaTypes":{"M":{"schema":{"type":"object"}}}}}"##,
        );
    }

    /// A `mapping` in an extension can hold objects, and a `$ref` in them
    /// follows a move.
    #[test]
    fn references_under_an_extension_mapping_follow_the_moves() {
        check(
            r##"{"openapi":"3.2.0","components":{"mediaTypes":{"M":{"schema":{"type":"object"}}},
            "x-codegen":{"mapping":{"m":{"$ref":"#/components/mediaTypes/M"}},"other":{"m":{"$ref":"#/components/mediaTypes/M"}}}}}"##,
            r##"{"openapi":"3.1.2","components":{"x-mediaTypes":{"M":{"schema":{"type":"object"}}},
            "x-codegen":{"mapping":{"m":{"$ref":"#/components/x-mediaTypes/M"}},"other":{"m":{"$ref":"#/components/x-mediaTypes/M"}}}}}"##,
        );
    }

    #[test]
    fn the_3_2_dialect_becomes_the_3_1_dialect() {
        let notes = check(
            r#"{"openapi":"3.2.0","jsonSchemaDialect":"https://spec.openapis.org/oas/3.2/dialect/2025-09-17","paths":{},
            "components":{"schemas":{"S":{"$schema":"https://spec.openapis.org/oas/3.2/meta/2025-09-17"},
            "T":{"$schema":"https://json-schema.org/draft/2020-12/schema"}}}}"#,
            r#"{"openapi":"3.1.2","jsonSchemaDialect":"https://spec.openapis.org/oas/3.1/dialect/base","paths":{},
            "components":{"schemas":{"S":{"$schema":"https://spec.openapis.org/oas/3.1/meta/base"},
            "T":{"$schema":"https://json-schema.org/draft/2020-12/schema"}}}}"#,
        );
        assert_eq!(
            pointers(&notes),
            vec![(Level::Info, "#/jsonSchemaDialect"), (Level::Info, "#/components/schemas/S/$schema")]
        );
    }

    #[test]
    fn a_percent_encoded_reference_into_a_moved_place_follows_it() {
        check(
            r##"{"openapi":"3.2.0","components":{"callbacks":{"C":{"{$url}":{"query":{"responses":{"200":{"description":"d"}}}}}},
            "links":{"L":{"operationRef":"#/components/callbacks/C/%7B$url%7D/query"}}}}"##,
            r##"{"openapi":"3.1.2","components":{"callbacks":{"C":{"{$url}":{"x-query":{"responses":{"200":{"description":"d"}}}}}},
            "links":{"L":{"operationRef":"#/components/callbacks/C/%7B$url%7D/x-query"}}}}"##,
        );
    }

    #[test]
    fn a_ref_in_example_data_does_not_change() {
        check(
            r##"{"openapi":"3.2.0","paths":{"/p":{"query":{"responses":{"200":{"description":"d","content":{"application/json":{
            "example":{"$ref":"#/paths/~1p/query"},"examples":{"e":{"value":{"$ref":"#/paths/~1p/query"}}},
            "schema":{"default":{"$ref":"#/paths/~1p/query"},"examples":[{"$ref":"#/paths/~1p/query"}],
            "properties":{"example":{"$ref":"#/paths/~1p/query"}}}}}}}}}}}"##,
            r##"{"openapi":"3.1.2","paths":{"/p":{"x-query":{"responses":{"200":{"description":"d","content":{"application/json":{
            "example":{"$ref":"#/paths/~1p/query"},"examples":{"e":{"value":{"$ref":"#/paths/~1p/query"}}},
            "schema":{"default":{"$ref":"#/paths/~1p/query"},"examples":[{"$ref":"#/paths/~1p/query"}],
            "properties":{"example":{"$ref":"#/paths/~1p/x-query"}}}}}}}}}}}"##,
        );
    }

    #[test]
    fn xml_node_types_with_no_exact_form_are_kept_as_an_extension() {
        let notes = check(
            &with_schema(
                r##"{"properties":{"a":{"type":"string","xml":{"nodeType":"text"}},"b":{"type":"string","xml":{"nodeType":"cdata"}},
                "c":{"type":"string","xml":{"nodeType":"none"}},"d":{"xml":{"nodeType":"element"}},
                "e":{"type":["array","null"],"xml":{"nodeType":"none"}},"f":{"$ref":"#/components/schemas/S","xml":{"nodeType":"element"}}}}"##,
            ),
            &with_schema(
                r##"{"properties":{"a":{"type":"string","xml":{"x-nodeType":"text"}},"b":{"type":"string","xml":{"x-nodeType":"cdata"}},
                "c":{"type":"string","xml":{"x-nodeType":"none"}},"d":{"xml":{"x-nodeType":"element"}},
                "e":{"type":["array","null"]},"f":{"$ref":"#/components/schemas/S","xml":{"x-nodeType":"element"}}}}"##,
            ),
        );
        assert_eq!(notes.len(), 5);
        assert_eq!(
            notes[0],
            Note::warning(
                "#/components/schemas/S/properties/a/xml",
                "OpenAPI 3.1 cannot say the XML `nodeType: text` here: kept as `x-nodeType`."
            )
        );
    }

    #[test]
    fn moves_the_fields_of_a_security_scheme() {
        let notes = check(
            r#"{"openapi":"3.2.0","components":{"securitySchemes":{"o":{"type":"oauth2","deprecated":true,
            "oauth2MetadataUrl":"https://a/.well-known","flows":{"deviceAuthorization":{"deviceAuthorizationUrl":"https://a","tokenUrl":"https://b","scopes":{}},
            "clientCredentials":{"tokenUrl":"https://b","scopes":{}}}}}}}"#,
            r#"{"openapi":"3.1.2","components":{"securitySchemes":{"o":{"type":"oauth2","x-deprecated":true,
            "x-oauth2MetadataUrl":"https://a/.well-known","flows":{"x-deviceAuthorization":{"deviceAuthorizationUrl":"https://a","tokenUrl":"https://b","scopes":{}},
            "clientCredentials":{"tokenUrl":"https://b","scopes":{}}}}}}}"#,
        );
        assert_eq!(
            notes,
            vec![
                Note::warning(
                    "#/components/securitySchemes/o",
                    "OpenAPI 3.1 has no Security Scheme field `deprecated`, `oauth2MetadataUrl`: kept as `x-deprecated`, `x-oauth2MetadataUrl`."
                ),
                Note::warning(
                    "#/components/securitySchemes/o/flows",
                    "OpenAPI 3.1 has no OAuth flow `deviceAuthorization`: kept as `x-deviceAuthorization`."
                ),
            ]
        );
    }

    #[test]
    fn a_scheme_with_only_the_device_flow_has_no_flow_left() {
        let notes = check(
            r#"{"openapi":"3.2.0","components":{"securitySchemes":{"o":{"type":"oauth2","flows":{"deviceAuthorization":{"scopes":{}}}}}}}"#,
            r#"{"openapi":"3.1.2","components":{"securitySchemes":{"o":{"type":"oauth2","flows":{"x-deviceAuthorization":{"scopes":{}}}}}}}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/components/securitySchemes/o/flows",
                "OpenAPI 3.1 has no OAuth flow `deviceAuthorization`: kept as `x-deviceAuthorization`. It was the only flow, so the security scheme has no flow in OpenAPI 3.1."
            )]
        );
    }

    #[test]
    fn replaces_references_to_media_type_components_with_a_copy() {
        let notes = check(
            r##"{"openapi":"3.2.0","paths":{"/p":{"get":{"responses":{"200":{"description":"d","content":{
            "application/json":{"$ref":"#/components/mediaTypes/Alias"},"text/plain":{"schema":{"type":"string"}}}}}}}},
            "components":{"mediaTypes":{"Pets":{"schema":{"type":"array"},"itemSchema":{"type":"object"}},
            "Alias":{"$ref":"#/components/mediaTypes/Pets"}}}}"##,
            r##"{"openapi":"3.1.2","paths":{"/p":{"get":{"responses":{"200":{"description":"d","content":{
            "application/json":{"schema":{"type":"array"},"x-itemSchema":{"type":"object"}},"text/plain":{"schema":{"type":"string"}}}}}}}},
            "components":{"x-mediaTypes":{"Pets":{"schema":{"type":"array"},"x-itemSchema":{"type":"object"}},
            "Alias":{"$ref":"#/components/x-mediaTypes/Pets"}}}}"##,
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Warning, "#/paths/~1p/get/responses/200/content/application~1json"),
                (Level::Warning, "#/components/mediaTypes/Pets"),
                (Level::Warning, "#/components/mediaTypes"),
            ]
        );
        assert_eq!(
            notes[2].message,
            "OpenAPI 3.1 has no `mediaTypes` components: kept as `x-mediaTypes`, and each reference to an entry is replaced with a copy of the entry."
        );
    }

    #[test]
    fn a_media_type_reference_with_no_target_points_to_the_extension() {
        let notes = check(
            r##"{"openapi":"3.2.0","components":{"requestBodies":{"B":{"content":{
            "a/b":{"$ref":"#/components/mediaTypes/Missing"},"c/d":{"$ref":"other.yaml#/components/mediaTypes/M"}}}}}}"##,
            r##"{"openapi":"3.1.2","components":{"requestBodies":{"B":{"content":{
            "a/b":{"$ref":"#/components/x-mediaTypes/Missing"},"c/d":{"$ref":"other.yaml#/components/mediaTypes/M"}}}}}}"##,
        );
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Warning, "#/components/requestBodies/B/content/a~1b"),
                (Level::Warning, "#/components/requestBodies/B/content/c~1d"),
            ]
        );
    }

    #[test]
    fn a_media_type_that_holds_a_reference_to_itself_is_copied_one_time() {
        let (converted, notes) = run(
            r##"{"openapi":"3.2.0","components":{"requestBodies":{"B":{"content":{"multipart/mixed":{"$ref":"#/components/mediaTypes/M"}}}},
            "mediaTypes":{"M":{"encoding":{"part":{"headers":{"H":{"content":{"multipart/mixed":{"$ref":"#/components/mediaTypes/M"}}}}}}}}}}"##,
        );
        assert_eq!(
            converted,
            parse(
                r##"{"openapi":"3.1.2","components":{"requestBodies":{"B":{"content":{"multipart/mixed":
                {"encoding":{"part":{"headers":{"H":{"content":{"multipart/mixed":{"$ref":"#/components/x-mediaTypes/M"}}}}}}}}}},
                "x-mediaTypes":{"M":{"encoding":{"part":{"headers":{"H":{"content":{"multipart/mixed":
                {"encoding":{"part":{"headers":{"H":{"content":{"multipart/mixed":{"$ref":"#/components/x-mediaTypes/M"}}}}}}}}}}}}}}}}"##
            )
            .to_json(0)
        );
        assert_eq!(notes.len(), 3);
    }

    #[test]
    fn extensions_pass_through() {
        let source = r#"{"openapi":"3.2.0","x-root":{"query":{},"$self":"a"},
            "paths":{"x-paths":{"query":{}},"/p":{"x-item":{"name":"n"},"get":{"x-op":{"summary":"s"},
            "responses":{"x-responses":{"summary":"s"}}}}},
            "components":{"x-things":{"A":{"dataValue":1}}}}"#;
        let notes = check(source, &source.replace("3.2.0", "3.1.2"));
        assert!(notes.is_empty());
    }

    #[test]
    fn schema_references_are_not_changed() {
        let source = with_schema(
            r##"{"allOf":[{"$ref":"#/components/schemas/Other"}],"properties":{"a":{"$ref":"other.yaml#/components/mediaTypes/M"}}}"##,
        );
        let notes = check(&source, &source);
        assert!(notes.is_empty());
    }

    #[test]
    fn wrong_types_do_not_change() {
        let source = r#"{"openapi":"3.2.0","servers":{"name":"n"},"tags":["a",{"name":"t","summary":1}],
            "paths":{"/a":[{"query":{}}],"/b":{"query":"q","parameters":{"in":"querystring"},"get":[],
            "post":{"parameters":["x",7,null,{"in":["querystring"]}],"requestBody":"b","responses":[{"summary":"s"}],"callbacks":{"c":[]}}}},
            "webhooks":[],
            "components":{"schemas":{"A":true,"B":[{"xml":{"nodeType":"attribute"}}],
            "C":{"xml":"x","discriminator":"d","properties":[],"allOf":{"xml":{}},"items":7},"D":{"xml":{"nodeType":7}}},
            "responses":{"R":"r"},"parameters":["p"],"examples":{"E":[]},"requestBodies":{"B":{"content":[]}},
            "headers":{"H":null},"securitySchemes":{"S":{"flows":"f"}},"callbacks":"c","pathItems":7,"mediaTypes":{"M":"m"}}}"#;
        let expected = source
            .replace("3.2.0", "3.1.2")
            .replace(r#"{"name":"t","summary":1}"#, r#"{"name":"t","x-displayName":1}"#)
            .replace(r#""query":"q""#, r#""x-query":"q""#)
            .replace(r#""mediaTypes":{"M":"m"}"#, r#""x-mediaTypes":{"M":"m"}"#);
        let notes = check(source, &expected);
        assert_eq!(
            pointers(&notes),
            vec![
                (Level::Warning, "#/tags/1"),
                (Level::Warning, "#/paths/~1b"),
                (Level::Warning, "#/components/mediaTypes"),
            ]
        );
    }

    #[test]
    fn a_document_that_is_not_an_object_does_not_change() {
        for source in ["[]", "\"text\"", "7", "null"] {
            let (converted, notes) = run(source);
            assert_eq!(converted, parse(source).to_json(0));
            assert!(notes.is_empty());
        }
    }

    #[test]
    fn components_that_are_not_an_object_do_not_change() {
        let notes = check(
            r#"{"openapi":"3.2.0","components":[{"mediaTypes":{}}],"paths":"p"}"#,
            r#"{"openapi":"3.1.2","components":[{"mediaTypes":{}}],"paths":"p"}"#,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn a_schema_deeper_than_the_limit_does_not_trap() {
        // Built by hand: the parser has a depth limit of its own.
        let mut schema = parse(r#"{"xml":{"nodeType":"attribute"}}"#);
        for _ in 0..3000 {
            schema = util::object(vec![("xml", parse(r#"{"nodeType":"attribute"}"#)), ("not", schema)]);
        }
        let mut document = util::object(vec![
            ("openapi", util::string("3.2.0")),
            ("components", util::object(vec![("schemas", util::object(vec![("S", schema)]))])),
        ]);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);

        let mut at = document.get("components").and_then(|c| c.get("schemas")).and_then(|s| s.get("S")).unwrap();
        let mut converted = 0;
        let mut left = 0;
        loop {
            match at.get("xml").map(|xml| xml.to_json(0)).as_deref() {
                Some(r#"{"attribute":true}"#) => converted += 1,
                _ => left += 1,
            }
            match at.get("not") {
                Some(next) => at = next,
                None => break,
            }
        }
        assert!(converted > 1000 && left > 1000, "{converted} converted, {left} left");
        // A value this deep must not be dropped by recursion in the test.
        std::mem::forget(document);
    }

    #[test]
    fn a_long_chain_of_parameter_references_ends() {
        let mut parameters = Vec::new();
        for index in 0..200 {
            parameters.push(format!(r##""P{index}":{{"$ref":"#/components/parameters/P{}"}}"##, (index + 1) % 200));
        }
        let source = format!(r#"{{"openapi":"3.2.0","components":{{"parameters":{{{}}}}}}}"#, parameters.join(","));
        let notes = check(&source, &source.replace("3.2.0", "3.1.2"));
        assert!(notes.is_empty());
    }

    #[test]
    fn references_into_moved_places_follow_them() {
        check(
            r##"{"openapi":"3.2.0","paths":{"/p":{"query":{"responses":{}},
            "get":{"parameters":[{"name":"q","in":"querystring","schema":{"type":"string"}},{"name":"a","in":"query"},
            {"name":"b","in":"header","schema":{"$ref":"#/paths/~1p/get/parameters/0/schema"}},
            {"name":"c","in":"header","schema":{"$ref":"#/paths/~1p/get/parameters/1"}}],
            "responses":{"200":{"description":"d","links":{"l":{"operationRef":"#/paths/~1p/query"}},
            "content":{"a/json":{"schema":{"properties":{
            "x":{"$ref":"#/components/parameters/Q/schema"},"y":{"$ref":"#/components/mediaTypes/M/schema"},
            "z":{"$ref":"#/components/mediaTypes/M/itemSchema"},"e":{"$ref":"#/components/examples/E/dataValue"},
            "o":{"$ref":"other.yaml#/components/mediaTypes/M/schema"}}}}}}}}}},
            "components":{"parameters":{"Q":{"name":"q","in":"querystring","schema":{"type":"string"}}},
            "examples":{"E":{"dataValue":{"type":"string"}}},
            "mediaTypes":{"M":{"schema":{"type":"string"},"itemSchema":{"type":"integer"}}}}}"##,
            r##"{"openapi":"3.1.2","paths":{"/p":{"x-query":{"responses":{}},
            "get":{"parameters":[{"name":"a","in":"query"},
            {"name":"b","in":"header","schema":{"$ref":"#/paths/~1p/get/x-querystring-parameters/0/schema"}},
            {"name":"c","in":"header","schema":{"$ref":"#/paths/~1p/get/parameters/0"}}],
            "responses":{"200":{"description":"d","links":{"l":{"operationRef":"#/paths/~1p/x-query"}},
            "content":{"a/json":{"schema":{"properties":{
            "x":{"$ref":"#/components/x-querystring-parameters/Q/schema"},"y":{"$ref":"#/components/x-mediaTypes/M/schema"},
            "z":{"$ref":"#/components/x-mediaTypes/M/x-itemSchema"},"e":{"$ref":"#/components/examples/E/value"},
            "o":{"$ref":"other.yaml#/components/mediaTypes/M/schema"}}}}}}},
            "x-querystring-parameters":[{"name":"q","in":"querystring","schema":{"type":"string"}}]}}},
            "components":{"parameters":{},"examples":{"E":{"value":{"type":"string"}}},
            "x-mediaTypes":{"M":{"schema":{"type":"string"},"x-itemSchema":{"type":"integer"}}},
            "x-querystring-parameters":{"Q":{"name":"q","in":"querystring","schema":{"type":"string"}}}}}"##,
        );
    }

    #[test]
    fn a_reference_into_a_place_that_did_not_move_is_not_changed() {
        assert_eq!(moved_reference("#/components/parameters/QQ", &BTreeMap::new()), None);
        let mut moves = BTreeMap::new();
        moves.insert("#/components/parameters/Q".to_string(), vec!["x-querystring-parameters".to_string(), "Q".to_string()]);
        assert_eq!(moved_reference("#/components/parameters/QQ", &moves), None);
        assert_eq!(moved_reference("#", &moves), None);
        assert_eq!(moved_reference("#/components/parameters/Q", &moves).as_deref(), Some("#/components/x-querystring-parameters/Q"));
    }

    #[test]
    fn a_moved_component_parameter_replaces_an_old_entry_with_its_name() {
        let notes = check(
            r#"{"openapi":"3.2.0","components":{"parameters":{"Q":{"name":"q","in":"querystring"}},
            "x-querystring-parameters":{"Q":{"old":1},"Other":{"old":2}}}}"#,
            r#"{"openapi":"3.1.2","components":{"parameters":{},
            "x-querystring-parameters":{"Q":{"name":"q","in":"querystring"},"Other":{"old":2}}}}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/components/parameters",
                "OpenAPI 3.1 has no `in: querystring` parameter: 1 moved to `x-querystring-parameters` of the components. An old value in `x-querystring-parameters` is replaced."
            )]
        );
    }

    #[test]
    fn an_old_querystring_value_that_is_not_a_list_is_replaced_with_a_note() {
        let notes = check(
            r#"{"openapi":"3.2.0","paths":{"/p":{"get":{"x-querystring-parameters":"old","parameters":[{"name":"q","in":"querystring"}]}}}}"#,
            r#"{"openapi":"3.1.2","paths":{"/p":{"get":{"x-querystring-parameters":[{"name":"q","in":"querystring"}]}}}}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/paths/~1p/get/parameters",
                "OpenAPI 3.1 has no `in: querystring` parameter: 1 moved from `parameters` to `x-querystring-parameters`. The old value of `x-querystring-parameters` is replaced."
            )]
        );
    }

    #[test]
    fn media_type_components_replace_an_old_extension_with_a_note() {
        let notes = check(
            r#"{"openapi":"3.2.0","components":{"x-mediaTypes":{"old":{}},"mediaTypes":{"M":{}}}}"#,
            r#"{"openapi":"3.1.2","components":{"x-mediaTypes":{"M":{}}}}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/components/mediaTypes",
                "OpenAPI 3.1 has no `mediaTypes` components: kept as `x-mediaTypes`, and each reference to an entry is replaced with a copy of the entry. The old value of `x-mediaTypes` is replaced."
            )]
        );
    }

    #[test]
    fn the_cookie_style_replaces_an_old_extension_with_a_note() {
        let notes = check(
            r#"{"openapi":"3.2.0","components":{"parameters":{"C":{"x-style":"old","name":"c","in":"cookie","style":"cookie"}}}}"#,
            r#"{"openapi":"3.1.2","components":{"parameters":{"C":{"name":"c","in":"cookie","x-style":"cookie"}}}}"#,
        );
        assert_eq!(
            notes,
            vec![Note::warning(
                "#/components/parameters/C",
                "OpenAPI 3.1 has no parameter style `cookie`: kept as `x-style`, and the parameter has the default style `form`. The old value of `x-style` is replaced."
            )]
        );
    }

    #[test]
    fn copies_of_media_types_that_copy_each_other_stay_within_a_budget() {
        // Each entry holds 30 references to the next one, and the last one is
        // large: copying all of them would make billions of values.
        let large: Vec<String> = (0..2000).map(|index| format!(r#""p{index}":{{"type":"string"}}"#)).collect();
        let refs = |next: &str| {
            let entries: Vec<String> =
                (0..30).map(|index| format!(r##""t/{index}":{{"$ref":"#/components/mediaTypes/{next}"}}"##)).collect();
            format!(r#"{{"encoding":{{"e":{{"headers":{{"H":{{"content":{{{}}}}}}}}}}}}}"#, entries.join(","))
        };
        let source = format!(
            r##"{{"openapi":"3.2.0","components":{{"requestBodies":{{"B":{{"content":{{"a/b":{{"$ref":"#/components/mediaTypes/A"}}}}}}}},
            "mediaTypes":{{"A":{},"B":{},"C":{},"D":{{"schema":{{"properties":{{{}}}}}}}}}}}}}"##,
            refs("B"),
            refs("C"),
            refs("D"),
            large.join(",")
        );
        let mut document = parse(&source);
        let budget = COPY_BUDGET + node_count(&document) * 4;
        let before = node_count(&document);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);
        assert!(node_count(&document) <= before + budget + 10);
        assert!(notes.iter().any(|note| note.message.contains("could not be replaced with a copy")));
    }

    #[test]
    fn converting_a_second_time_changes_nothing_more() {
        let source = r##"{"openapi":"3.2.0","$self":"s","tags":[{"name":"t","summary":"S"}],
            "paths":{"/p":{"query":{},"get":{"parameters":[{"name":"q","in":"querystring"},{"$ref":"#/components/parameters/Q"}],
            "responses":{"200":{"summary":"s","content":{"a/b":{"$ref":"#/components/mediaTypes/M"}}}}}}},
            "components":{"parameters":{"Q":{"name":"q","in":"querystring"}},"mediaTypes":{"M":{"itemSchema":{}}}}}"##;
        let (once, _) = run(source);
        let (twice, notes) = run(&once);
        assert_eq!(twice, once);
        assert!(notes.is_empty());
    }
}
