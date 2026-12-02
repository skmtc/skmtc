//! OpenAPI 3.1 to 3.2.
//!
//! 3.2 can say all that 3.1 says, so a valid 3.1 document is a valid 3.2
//! document when the `openapi` field says 3.2. This step sets the version
//! and then moves known `x-` extensions to the 3.2 fields that replace them:
//!
//! - the extensions that the 3.2 to 3.1 step writes for the 3.2 fields that
//!   3.1 does not have (`x-query`, `x-self`, `x-itemSchema` and so on), so a
//!   document that went down to 3.1 gets those fields back. The README of
//!   the crate lists what does not come back;
//! - `x-tagGroups` and `x-displayName` of Redoc, which 3.2 says with the tag
//!   fields `parent`, `kind` and `summary`.
//!
//! An extension moves only in the object that has the 3.2 field (`x-name`
//! only in a Server Object, for example), only when its value is a valid
//! value of that field (an Operation Object for `x-query`, one of the five
//! node types for `x-nodeType`, and so on), and only when the 3.2 field is
//! not there. In a 3.1 document an extension can hold any data, so a value
//! that 3.2 would reject stays an extension.
//!
//! The 3.2 to 3.1 step also moves two kinds of components out of the way:
//! the parameters with `in: querystring` (to `x-querystring-parameters`) and
//! `components.mediaTypes` (to `x-mediaTypes`). This step moves them back.
//!
//! 3.2 allows at most one parameter with `in: querystring` in an operation,
//! and none next to a parameter with `in: query`. The parameters of an
//! operation are those of its path item and its own, and a `$ref` counts as
//! the component it points to, so a plan for the whole document decides
//! which parameters take `in: querystring` before anything changes.
//!
//! The XML fields `attribute: true` and `wrapped: true`, which 3.2 marks as
//! deprecated, become the `nodeType` that says the same.
//!
//! Each move is kept as a pair of old and new pointer. At the end, every
//! local reference of the document (in extensions too) that points into a
//! place that moved points to the new place: `$ref`, `$dynamicRef`, the
//! `operationRef` of a Link, and the `mapping` and `defaultMapping` values of
//! a Discriminator.

use std::collections::{HashMap, HashSet};

use skmtc_overlays::value::Value;

use crate::note::Note;
use crate::util;
use crate::version::Version;

/// A document cannot be deeper than this and still be read, and the walk
/// stops here so that no document can use up the stack.
const MAX_DEPTH: usize = 1024;

pub fn convert(document: &mut Value, notes: &mut Vec<Note>) {
    if util::members(document).is_none() {
        return;
    }

    util::remove(document, "swagger");
    util::remove(document, "openapi");
    if let Some(members) = util::members_mut(document) {
        members.insert(0, ("openapi".into(), util::string(Version::V3_2.text())));
    }

    let mut walker = Walker { notes, pointer: String::from("#"), querystring: HashSet::new(), moves: Vec::new() };
    walker.document(document);
    let moves = std::mem::take(&mut walker.moves);
    rewrite_refs(document, &moves);
}

/// Where the 3.2 to 3.1 step keeps the parameters with `in: querystring`: a
/// list in an operation or a path item, and a map in the components.
const QUERYSTRING_PARAMETERS: &str = "x-querystring-parameters";
const QUERYSTRING_REFS: &str = "#/components/x-querystring-parameters/";
const PARAMETER_REFS: &str = "#/components/parameters/";
const PATH_ITEM_REFS: &str = "#/components/pathItems/";

/// Where the 3.2 to 3.1 step keeps `components.mediaTypes`.
const X_MEDIA_TYPES: &str = "x-mediaTypes";

/// A function that visits one value. The number is the depth of the value in
/// the document.
type Visit<'n> = fn(&mut Walker<'n>, &mut Value, usize);

/// Goes through the document by the structure of OpenAPI, so that each
/// extension is looked for only in the objects that can have the 3.2 field.
struct Walker<'n> {
    notes: &'n mut Vec<Note>,
    /// The JSON pointer of the value that is visited now.
    pointer: String,
    /// The pointers of the parameters with `x-in: querystring`, and of the
    /// `x-querystring-parameters` lists, that the plan lets take
    /// `in: querystring`.
    querystring: HashSet<String>,
    /// Each place that moved, as the old and the new JSON pointer, in the
    /// order of the moves. A later move is written with the pointers that
    /// the earlier moves give.
    moves: Vec<(String, String)>,
}

fn is_string(value: &Value) -> bool {
    matches!(value, Value::String(_))
}

fn is_object(value: &Value) -> bool {
    matches!(value, Value::Object(_))
}

fn is_array(value: &Value) -> bool {
    matches!(value, Value::Array(_))
}

fn is_bool(value: &Value) -> bool {
    matches!(value, Value::Bool(_))
}

/// A schema is an object or a boolean.
fn is_schema(value: &Value) -> bool {
    is_object(value) || is_bool(value)
}

fn is_any(_: &Value) -> bool {
    true
}

/// A Reference Object stands for an object that is in another place. That
/// object is visited there.
fn is_reference(value: &Value) -> bool {
    value.get("$ref").is_some_and(is_string)
}

/// The keys of a schema that hold one schema. `itemSchema` is a field of the
/// Media Type Object and not a JSON Schema keyword, so inside a schema it is
/// unknown data and is not here.
const SCHEMA_KEYS: [&str; 12] = [
    "items",
    "additionalProperties",
    "additionalItems",
    "not",
    "if",
    "then",
    "else",
    "contains",
    "propertyNames",
    "unevaluatedItems",
    "unevaluatedProperties",
    "contentSchema",
];

/// The keys of a schema that hold a list of schemas. `items` was a list in
/// old JSON Schema, so it is in the two lists.
const SCHEMA_LIST_KEYS: [&str; 5] = ["allOf", "anyOf", "oneOf", "prefixItems", "items"];

/// Whether each key of the object `value` is one of `fields` or an
/// extension. The 3.2 objects allow no other keys.
fn has_only_fields(value: &Value, fields: &[&str]) -> bool {
    util::members(value)
        .is_some_and(|members| members.iter().all(|(key, _)| key.starts_with("x-") || fields.contains(&&**key)))
}

/// Whether `text` can be a URI reference (RFC 3986): only the ASCII
/// characters that a URI can hold, and `%` only before two hex digits. The
/// 3.2 JSON Schema checks the fields with URLs by the format
/// `uri-reference`, so a value with a space or a non-ASCII letter, which
/// a 3.1 extension can hold, would make the field invalid. Square brackets
/// are allowed only in an IPv6 host, so a text with them is turned down.
fn is_uri_reference(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.iter().enumerate().all(|(at, &byte)| match byte {
        b'%' => bytes.get(at + 1..at + 3).is_some_and(|pair| pair.iter().all(u8::is_ascii_hexdigit)),
        _ => byte.is_ascii_alphanumeric() || b"-._~!$&'()*+,;=:@/?#".contains(&byte),
    })
}

fn is_uri_string(value: &Value) -> bool {
    util::as_str(value).is_some_and(is_uri_reference)
}

/// `$self` is a URI reference with no fragment.
fn fits_self(value: &Value) -> bool {
    util::as_str(value).is_some_and(|text| !text.contains('#') && is_uri_reference(text))
}

/// The names of components in 3.2 (and 3.1): `^[a-zA-Z0-9._-]+$`.
fn is_component_name(name: &str) -> bool {
    !name.is_empty() && name.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"._-".contains(&byte))
}

fn is_string_list(value: &Value) -> bool {
    matches!(value, Value::Array(items) if items.iter().all(is_string))
}

fn is_object_list(value: &Value) -> bool {
    matches!(value, Value::Array(items) if items.iter().all(is_object))
}

/// A Server Object needs `url`.
fn is_server_list(value: &Value) -> bool {
    matches!(value, Value::Array(items) if items.iter().all(|server| server.get("url").is_some_and(is_string)))
}

/// Whether the field `key` of `value`, when it is there, passes `test`.
fn field_fits(value: &Value, key: &str, test: fn(&Value) -> bool) -> bool {
    value.get(key).is_none_or(test)
}

const OPERATION_FIELDS: [&str; 12] = [
    "tags",
    "summary",
    "description",
    "externalDocs",
    "operationId",
    "parameters",
    "requestBody",
    "responses",
    "callbacks",
    "deprecated",
    "security",
    "servers",
];

/// An Operation Object, for `query` and the entries of `additionalOperations`.
/// In 3.1 an extension can hold any data, so the type of each field is
/// checked too. The objects inside the fields are not checked in full: the
/// 3.2 to 3.1 step writes these extensions from valid 3.2 operations.
fn fits_operation(value: &Value) -> bool {
    has_only_fields(value, &OPERATION_FIELDS)
        && field_fits(value, "tags", is_string_list)
        && ["summary", "description", "operationId"].iter().all(|key| field_fits(value, key, is_string))
        && field_fits(value, "externalDocs", |docs| docs.get("url").is_some_and(is_string))
        && field_fits(value, "parameters", is_object_list)
        && ["requestBody", "responses"].iter().all(|key| field_fits(value, key, is_object))
        && field_fits(value, "callbacks", |callbacks| {
            util::members(callbacks).is_some_and(|members| members.iter().all(|(_, callback)| is_object(callback)))
        })
        && field_fits(value, "deprecated", is_bool)
        && field_fits(value, "security", is_object_list)
        && field_fits(value, "servers", is_server_list)
}

/// 3.2 has no entry of `additionalOperations` for a method that a fixed field
/// of the Path Item holds, such as `POST`. A name is an HTTP method token
/// (RFC 9110 `tchar`), and the map has no extensions, so each entry, `x-`
/// names too, must be an Operation Object.
fn fits_additional_operations(value: &Value) -> bool {
    util::members(value).is_some_and(|members| {
        members.iter().all(|(method, operation)| {
            let is_token =
                !method.is_empty() && method.bytes().all(|b| b.is_ascii_alphanumeric() || b"!#$%&'*+.^_`|~-".contains(&b));
            let is_fixed = util::METHODS.iter().chain(["query"].iter()).any(|fixed| method.eq_ignore_ascii_case(fixed));
            is_token && !is_fixed && fits_operation(operation)
        })
    })
}

const ENCODING_FIELDS: [&str; 8] =
    ["contentType", "headers", "style", "explode", "allowReserved", "encoding", "prefixEncoding", "itemEncoding"];

/// The values of `style` in a 3.2 Encoding Object.
const ENCODING_STYLES: [&str; 4] = ["form", "spaceDelimited", "pipeDelimited", "deepObject"];

/// An Encoding Object of 3.2, with the type of each field. `encoding` cannot
/// be next to `prefixEncoding` or `itemEncoding`. The Encoding Objects in it
/// are checked too, as far as `MAX_DEPTH`, so no value can use up the stack.
fn fits_encoding_at(value: &Value, depth: usize) -> bool {
    depth <= MAX_DEPTH
        && has_only_fields(value, &ENCODING_FIELDS)
        && !(value.get("encoding").is_some() && (value.get("prefixEncoding").is_some() || value.get("itemEncoding").is_some()))
        && field_fits(value, "contentType", is_string)
        && field_fits(value, "headers", is_object)
        && field_fits(value, "style", |style| util::as_str(style).is_some_and(|text| ENCODING_STYLES.contains(&text)))
        && ["explode", "allowReserved"].iter().all(|key| field_fits(value, key, is_bool))
        && value.get("encoding").is_none_or(|map| fits_encoding_map_at(map, depth + 1))
        && value.get("prefixEncoding").is_none_or(|list| fits_encoding_list_at(list, depth + 1))
        && value.get("itemEncoding").is_none_or(|item| fits_encoding_at(item, depth + 1))
}

/// A map of names to Encoding Objects. It has no extensions, so each entry
/// must be an Encoding Object.
fn fits_encoding_map_at(value: &Value, depth: usize) -> bool {
    util::members(value).is_some_and(|members| members.iter().all(|(_, encoding)| fits_encoding_at(encoding, depth)))
}

/// A list of Encoding Objects.
fn fits_encoding_list_at(value: &Value, depth: usize) -> bool {
    matches!(value, Value::Array(items) if items.iter().all(|item| fits_encoding_at(item, depth)))
}

fn fits_encoding(value: &Value) -> bool {
    fits_encoding_at(value, 0)
}

fn fits_encoding_map(value: &Value) -> bool {
    fits_encoding_map_at(value, 0)
}

fn fits_encoding_list(value: &Value) -> bool {
    fits_encoding_list_at(value, 0)
}

/// The fields of a 3.2 Media Type Object.
const MEDIA_TYPE_FIELDS: [&str; 8] =
    ["description", "schema", "itemSchema", "example", "examples", "encoding", "prefixEncoding", "itemEncoding"];

/// A Media Type Object of 3.2, or a Reference Object to one. It is for the
/// places where a 3.1 extension holds a media type that moves to a 3.2
/// field: `components.x-mediaTypes` and the `content` of a querystring
/// parameter. The extensions in it stay extensions here, and the walk turns
/// them into 3.2 fields later where they fit.
fn fits_media_type(value: &Value) -> bool {
    if value.get("$ref").is_some() {
        return has_only_fields(value, &["$ref", "summary", "description"])
            && is_reference(value)
            && ["summary", "description"].iter().all(|key| field_fits(value, key, is_string));
    }
    has_only_fields(value, &MEDIA_TYPE_FIELDS)
        && field_fits(value, "description", is_string)
        && ["schema", "itemSchema"].iter().all(|key| field_fits(value, key, is_schema))
        && field_fits(value, "examples", is_object)
        && !(value.get("example").is_some() && value.get("examples").is_some())
        && !(value.get("encoding").is_some() && (value.get("prefixEncoding").is_some() || value.get("itemEncoding").is_some()))
        && field_fits(value, "encoding", fits_encoding_map)
        && field_fits(value, "prefixEncoding", fits_encoding_list)
        && field_fits(value, "itemEncoding", fits_encoding)
}

/// An OAuth Flow Object for the device authorization flow: it must have
/// `deviceAuthorizationUrl`, `tokenUrl` and `scopes`.
fn fits_device_authorization(value: &Value) -> bool {
    let scopes_fit = matches!(value.get("scopes"), Some(Value::Object(scopes)) if scopes.iter().all(|(_, text)| is_string(text)));
    has_only_fields(value, &["deviceAuthorizationUrl", "tokenUrl", "refreshUrl", "scopes"])
        && value.get("deviceAuthorizationUrl").is_some_and(is_uri_string)
        && value.get("tokenUrl").is_some_and(is_uri_string)
        && value.get("refreshUrl").is_none_or(is_uri_string)
        && scopes_fit
}

/// A Discriminator Object of 3.2, for `x-discriminator` of a schema, in
/// the only form that the 3.2 to 3.1 step writes there: no `propertyName`.
/// An `x-discriminator` with `propertyName` is what the 3.0 to 2.0 step
/// writes, or a vendor extension, so it stays as it is. The object needs
/// `mapping` or a default mapping (as the field or as the `x-defaultMapping`
/// that the walk then makes the field), so an empty `x-discriminator`, or
/// one with only extensions, stays too. Each mapping value is a string.
fn fits_discriminator(value: &Value) -> bool {
    let mapping_fits = |mapping: &Value| util::members(mapping).is_some_and(|members| members.iter().all(|(_, to)| is_string(to)));
    has_only_fields(value, &["mapping", "defaultMapping"])
        && ["mapping", "defaultMapping", "x-defaultMapping"].iter().any(|key| value.get(key).is_some())
        && ["defaultMapping", "x-defaultMapping"].iter().all(|key| field_fits(value, key, is_string))
        && field_fits(value, "mapping", mapping_fits)
}

/// The values of the XML `nodeType` in 3.2.
const NODE_TYPES: [&str; 5] = ["element", "attribute", "text", "cdata", "none"];

/// The keys whose values are example or default data and not OpenAPI
/// objects. A `$ref` in them is data, so it is not rewritten.
const DATA_KEYS: [&str; 8] = ["example", "examples", "default", "const", "enum", "value", "dataValue", "x-dataValue"];

/// A JSON pointer of a local `$ref` in the plain form: `%7B` and the like
/// are read as the characters they stand for. `None` when the text is not
/// such a pointer or the encoding is not valid UTF-8.
fn plain_pointer(reference: &str) -> Option<String> {
    if !reference.starts_with('#') {
        return None;
    }
    if !reference.contains('%') {
        return Some(reference.to_string());
    }
    let bytes = reference.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while let Some(&byte) = bytes.get(index) {
        let hex = bytes.get(index + 1..index + 3).and_then(|pair| std::str::from_utf8(pair).ok());
        match (byte, hex.and_then(|pair| u8::from_str_radix(pair, 16).ok())) {
            (b'%', Some(decoded)) => {
                out.push(decoded);
                index += 3;
            }
            _ => {
                out.push(byte);
                index += 1;
            }
        }
    }
    String::from_utf8(out).ok()
}

/// The keys whose object value is a map of names, in a schema or in an
/// OpenAPI object. A name in such a map can be `default` or `value` (a
/// response `default`, a property `value`), and then it is not data.
const NAME_MAP_KEYS: [&str; 26] = [
    "properties",
    "patternProperties",
    "$defs",
    "definitions",
    "dependentSchemas",
    "paths",
    "webhooks",
    "components",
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
    "content",
    "encoding",
    "variables",
    "additionalOperations",
    X_MEDIA_TYPES,
    QUERYSTRING_PARAMETERS,
    "x-additionalOperations",
];

/// Writes a JSON pointer as a URI fragment: each byte that a fragment
/// cannot hold as it is, `%` too, becomes `%XX`.
fn encode_fragment(pointer: &str) -> String {
    let mut out = String::with_capacity(pointer.len());
    for (at, byte) in pointer.bytes().enumerate() {
        let keep = (at == 0 && byte == b'#') || byte.is_ascii_alphanumeric() || b"-._~!$&'()*+,;=:@/?".contains(&byte);
        if keep {
            out.push(char::from(byte));
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// Points each local reference of the document (see `REFERENCE_KEYS`, and
/// the values of a `mapping`) that is in a place that moved to the new
/// place. The whole document is visited, extensions too, so a
/// reference in an `x-` list that stays an extension still points to the
/// right place. The walk uses a list in place of recursion, so no depth of
/// the document can use up the stack.
///
/// The values at `DATA_KEYS` are data and are not entered, but in a map of
/// names (the second item of each pair on the list) a key is a name and
/// not a keyword, so its value is entered.
fn rewrite_refs(document: &mut Value, moves: &[(String, String)]) {
    if moves.is_empty() {
        return;
    }
    let mut order: HashMap<&str, usize> = HashMap::new();
    for (index, (old, _)) in moves.iter().enumerate() {
        order.entry(old.as_str()).or_insert(index);
    }
    let mut stack: Vec<(&mut Value, bool)> = vec![(document, false)];
    while let Some((value, names)) = stack.pop() {
        match value {
            Value::Object(members) => {
                for (key, child) in members.iter_mut() {
                    if names {
                        stack.push((child, false));
                    } else if REFERENCE_KEYS.contains(&&**key) {
                        rewrite_reference(child, moves, &order);
                    } else if &**key == "mapping" && is_object(child) {
                        // A mapping value with no `#` is a schema name and
                        // stays as it is. A `mapping` that is not a
                        // Discriminator mapping (in an extension) can hold
                        // objects, so the walk goes on into them.
                        if let Value::Object(entries) = child {
                            for (_, entry) in entries.iter_mut() {
                                if is_string(entry) {
                                    rewrite_reference(entry, moves, &order);
                                } else {
                                    stack.push((entry, false));
                                }
                            }
                        }
                    } else if NAME_MAP_KEYS.contains(&&**key) && is_object(child) {
                        stack.push((child, true));
                    } else if !DATA_KEYS.contains(&&**key) {
                        stack.push((child, false));
                    }
                }
            }
            Value::Array(items) => stack.extend(items.iter_mut().map(|item| (item, false))),
            _ => {}
        }
    }
}

/// The keys whose string value is a local reference that follows a move:
/// `$ref`, `$dynamicRef`, the `operationRef` of a Link, and the default
/// mapping of a Discriminator. The 3.2 to 3.1 step points the same keys,
/// and the values of `mapping`, to the places it moves.
const REFERENCE_KEYS: [&str; 5] = ["$ref", "$dynamicRef", "operationRef", "defaultMapping", "x-defaultMapping"];

/// Points `value`, when it is a string with a local reference into a place
/// that moved, to the new place.
fn rewrite_reference(value: &mut Value, moves: &[(String, String)], order: &HashMap<&str, usize>) {
    if let Value::String(reference) = value
        && let Some(new) = moved_reference(reference, moves, order)
    {
        // A reference that was written with `%XX` keeps that form, so it
        // stays a valid URI reference when a name has `{` or a space.
        let text = if reference.contains('%') { encode_fragment(&new) } else { new };
        *value = util::string(&text);
    }
}

/// The new text of `reference` when it points into a place that moved.
/// Each round applies the earliest move whose old pointer is the reference
/// or a parent of it, because a later move is written with the pointers
/// that the earlier ones give.
fn moved_reference(reference: &str, moves: &[(String, String)], order: &HashMap<&str, usize>) -> Option<String> {
    let mut current = plain_pointer(reference)?;
    let mut changed = false;
    // A chain of moves is not longer than the list of moves, so this many
    // rounds are enough, and the loop ends for any list.
    for _ in 0..moves.len() {
        let ends = current.char_indices().filter(|(_, c)| *c == '/').map(|(at, _)| at).chain([current.len()]);
        let earliest = ends.filter_map(|end| current.get(..end).and_then(|prefix| order.get(prefix))).min().copied();
        let Some((old, new)) = earliest.and_then(|index| moves.get(index)) else {
            break;
        };
        current = format!("{new}{}", current.get(old.len()..).unwrap_or_default());
        changed = true;
    }
    changed.then_some(current)
}

/// Whether an item of an `x-querystring-parameters` list is what the 3.2 to
/// 3.1 step puts there: a parameter with `in: querystring`, or a reference
/// to one in the components.
fn is_querystring_parameter(item: &Value) -> bool {
    match util::str_at(item, "$ref") {
        Some(reference) => reference.starts_with(QUERYSTRING_REFS),
        None => util::str_at(item, "in") == Some("querystring"),
    }
}

/// Whether a list of `x-querystring-parameters` is what the 3.2 to 3.1 step
/// writes: not empty, and each item such a parameter.
fn is_querystring_list(items: &[Value]) -> bool {
    !items.is_empty() && items.iter().all(is_querystring_parameter)
}

/// The fields that a parameter with `in: querystring` can have in 3.2. It
/// has `content` and no `schema`, so the fields that go with a `schema`
/// (`style`, `explode`, `allowReserved`) are not allowed, and neither is
/// `allowEmptyValue`, which is for `in: query` only.
const QUERYSTRING_FIELDS: [&str; 8] = ["name", "in", "description", "required", "deprecated", "content", "example", "examples"];

/// 3.2 says a parameter with `in: querystring` has `content` with exactly
/// one media type, and only the fields above. The items of an
/// `x-querystring-parameters` list are free data in 3.1, so the type of
/// each field and the media type are checked too.
fn has_querystring_shape(parameter: &Value) -> bool {
    has_only_fields(parameter, &QUERYSTRING_FIELDS)
        && parameter.get("name").is_some_and(is_string)
        && field_fits(parameter, "description", is_string)
        && ["required", "deprecated"].iter().all(|key| field_fits(parameter, key, is_bool))
        && field_fits(parameter, "examples", is_object)
        && !(parameter.get("example").is_some() && parameter.get("examples").is_some())
        && matches!(parameter.get("content"), Some(Value::Object(entries)) if entries.len() == 1 && entries.iter().all(|(_, media_type)| fits_media_type(media_type)))
}

/// A parameter of 3.1 that the 3.2 to 3.1 step wrote for one with
/// `in: querystring`: `x-in: querystring`, `in: query` or no `in`, and the
/// shape of a querystring parameter. The plan decides whether it can move.
fn is_querystring_candidate(parameter: &Value) -> bool {
    util::str_at(parameter, "x-in") == Some("querystring")
        && (parameter.get("in").is_none() || util::str_at(parameter, "in") == Some("query"))
        && has_querystring_shape(parameter)
}

/// The names of the entries of `components.x-querystring-parameters` that
/// can go back to `components.parameters`: a parameter with
/// `in: querystring` that 3.2 allows, or a reference that leads to one in
/// the same map.
fn querystring_components(components: &Value) -> HashSet<String> {
    let Some(Value::Object(entries)) = components.get(QUERYSTRING_PARAMETERS) else {
        return HashSet::new();
    };
    let find = |name: &str| entries.iter().find(|(key, _)| &**key == name).map(|(_, value)| value);
    entries
        .iter()
        .filter(|(_, entry)| {
            let mut current: &Value = entry;
            // A chain of references is not longer than the map.
            for _ in 0..=entries.len() {
                match util::str_at(current, "$ref") {
                    None => return util::str_at(current, "in") == Some("querystring") && has_querystring_shape(current),
                    Some(reference) => match component_name(reference, QUERYSTRING_REFS).and_then(|name| find(&name)) {
                        Some(next) => current = next,
                        None => return false,
                    },
                }
            }
            false
        })
        .map(|(name, _)| name.to_string())
        .collect()
}

/// The names of the entries of `components.x-mediaTypes` that can go back to
/// `components.mediaTypes`: those that are valid 3.2 Media Type Objects. In
/// 3.1 the extension can hold any data.
fn media_type_components(components: &Value) -> HashSet<String> {
    let Some(Value::Object(entries)) = components.get(X_MEDIA_TYPES) else {
        return HashSet::new();
    };
    entries.iter().filter(|(_, entry)| fits_media_type(entry)).map(|(name, _)| name.to_string()).collect()
}

/// The name of the entry of a component map that `reference` points to, when
/// it starts with `prefix` and names one entry and no place in it.
fn component_name(reference: &str, prefix: &str) -> Option<String> {
    let tail = plain_pointer(reference)?.strip_prefix(prefix)?.to_string();
    if tail.is_empty() || tail.contains('/') {
        return None;
    }
    Some(tail.replace("~1", "/").replace("~0", "~"))
}

/// What a parameter of an operation is for the rule of `in: querystring`.
#[derive(Clone)]
enum Slot {
    Query,
    Querystring,
    /// A parameter or a list of `x-querystring-parameters` that can become
    /// this many parameters with `in: querystring`, by its pointer.
    Candidate(String, usize),
    Other,
}

/// Decides which parameters take `in: querystring`, before the walk changes
/// anything. It looks at each operation with the parameters of its path
/// item, and follows a `$ref` to the component.
struct Planner<'d> {
    /// `components.parameters`, after the entries of
    /// `x-querystring-parameters` moved back to it.
    parameters: Option<&'d Value>,
    /// `components.pathItems`, for a path item with a `$ref`.
    path_items: Option<&'d Value>,
    /// The names that moved back to `components.parameters`.
    restored: &'d HashSet<String>,
    /// For each candidate: whether every operation it is in allows it.
    approved: HashMap<String, bool>,
}

impl<'d> Planner<'d> {
    fn plan(root: &'d Value, restored: &'d HashSet<String>) -> HashSet<String> {
        let components = root.get("components");
        let mut planner = Planner {
            parameters: components.and_then(|components| components.get("parameters")),
            path_items: components.and_then(|components| components.get("pathItems")),
            restored,
            approved: HashMap::new(),
        };

        // A component that no operation uses has only its own shape to keep.
        if let Some(Value::Object(entries)) = planner.parameters {
            for (name, parameter) in entries {
                if is_querystring_candidate(parameter) {
                    planner.approved.insert(util::child_pointer("#/components/parameters", name), true);
                }
            }
        }
        if let Some(Value::Object(paths)) = root.get("paths") {
            for (name, path_item) in paths.iter().filter(|(name, _)| !name.starts_with("x-")) {
                planner.path_item(path_item, &util::child_pointer("#/paths", name), 0);
            }
        }
        if let Some(Value::Object(webhooks)) = root.get("webhooks") {
            for (name, path_item) in webhooks {
                planner.path_item(path_item, &util::child_pointer("#/webhooks", name), 0);
            }
        }
        if let Some(Value::Object(path_items)) = components.and_then(|components| components.get("pathItems")) {
            for (name, path_item) in path_items {
                planner.path_item(path_item, &util::child_pointer("#/components/pathItems", name), 0);
            }
        }
        if let Some(Value::Object(callbacks)) = components.and_then(|components| components.get("callbacks")) {
            for (name, callback) in callbacks {
                planner.callback(callback, &util::child_pointer("#/components/callbacks", name), 0);
            }
        }
        planner.approved.into_iter().filter(|(_, approved)| *approved).map(|(key, _)| key).collect()
    }

    fn callback(&mut self, callback: &'d Value, pointer: &str, depth: usize) {
        if is_reference(callback) {
            return;
        }
        if let Some(members) = util::members(callback) {
            for (expression, path_item) in members.iter().filter(|(name, _)| !name.starts_with("x-")) {
                self.path_item(path_item, &util::child_pointer(pointer, expression), depth + 1);
            }
        }
    }

    /// The operations of a path item, with the names that they have after
    /// the walk: an `x-query` that the walk makes `query` is at `query`.
    fn operations(path_item: &'d Value) -> Vec<(String, &'d Value)> {
        let mut operations: Vec<(String, &'d Value)> = Vec::new();
        for method in util::METHODS {
            if let Some(operation) = path_item.get(method) {
                operations.push((method.to_string(), operation));
            }
        }
        match (path_item.get("query"), path_item.get("x-query")) {
            (Some(operation), _) => operations.push(("query".to_string(), operation)),
            (None, Some(operation)) if fits_operation(operation) => operations.push(("query".to_string(), operation)),
            _ => {}
        }
        let additional = match (path_item.get("additionalOperations"), path_item.get("x-additionalOperations")) {
            (Some(map), _) => util::members(map),
            (None, Some(map)) if fits_additional_operations(map) => util::members(map),
            _ => None,
        };
        for (method, operation) in additional.into_iter().flatten() {
            operations.push((format!("additionalOperations/{}", util::pointer_part(method)), operation));
        }
        operations
    }

    /// The path item and, when it has a `$ref` to `components.pathItems`,
    /// the path items that the `$ref` leads to, each with its pointer. 3.1
    /// allows fields next to the `$ref` of a path item, so the parameters
    /// and operations of each are taken together.
    fn path_item_chain(&self, path_item: &'d Value, pointer: &str) -> Vec<(&'d Value, String)> {
        let mut chain = vec![(path_item, pointer.to_string())];
        let Some(Value::Object(entries)) = self.path_items else {
            return chain;
        };
        let mut current = path_item;
        // A chain with no circle is not longer than the map.
        for _ in 0..entries.len() {
            let Some(name) = util::str_at(current, "$ref").and_then(|reference| component_name(reference, PATH_ITEM_REFS)) else {
                break;
            };
            let Some((_, next)) = entries.iter().find(|(key, _)| **key == *name) else {
                break;
            };
            let next_pointer = util::child_pointer("#/components/pathItems", &name);
            if chain.iter().any(|(_, seen)| *seen == next_pointer) {
                break;
            }
            chain.push((next, next_pointer));
            current = next;
        }
        chain
    }

    fn path_item(&mut self, path_item: &'d Value, pointer: &str, depth: usize) {
        if depth > MAX_DEPTH {
            return;
        }
        let chain = self.path_item_chain(path_item, pointer);
        let shared: Vec<Slot> = chain.iter().flat_map(|(item, item_pointer)| self.slots(item, item_pointer)).collect();
        // The parameters of a path item with no operation must fit too.
        self.check(&shared);
        let operations = chain.iter().enumerate().flat_map(|(index, (item, item_pointer))| {
            Self::operations(item)
                .into_iter()
                .map(move |(key, operation)| (index == 0, format!("{item_pointer}/{key}"), operation))
        });
        for (own, operation_pointer, operation) in operations.collect::<Vec<_>>() {
            let mut slots = shared.clone();
            slots.extend(self.slots(operation, &operation_pointer));
            self.check(&slots);
            // The callbacks of a path item in `components.pathItems` are
            // planned when the plan visits that path item, so a `$ref` back
            // to it from its own callbacks cannot make the plan go round.
            if !own {
                continue;
            }
            if let Some(Value::Object(callbacks)) = operation.get("callbacks") {
                for (name, callback) in callbacks {
                    let callbacks_pointer = util::child_pointer(&operation_pointer, "callbacks");
                    self.callback(callback, &util::child_pointer(&callbacks_pointer, name), depth + 1);
                }
            }
        }
    }

    /// The slots of the `parameters` and the `x-querystring-parameters` of
    /// a path item or an operation.
    fn slots(&self, owner: &Value, pointer: &str) -> Vec<Slot> {
        let mut slots = Vec::new();
        if let Some(Value::Array(items)) = owner.get("parameters") {
            for (index, item) in items.iter().enumerate() {
                slots.push(self.slot(item, format!("{pointer}/parameters/{index}")));
            }
        }
        if let Some(Value::Array(items)) = owner.get(QUERYSTRING_PARAMETERS)
            && matches!(owner.get("parameters"), None | Some(Value::Array(_)))
            && is_querystring_list(items)
            && items.iter().all(|item| match util::str_at(item, "$ref") {
                Some(reference) => {
                    self.component(reference).is_some_and(|(_, target)| util::str_at(target, "in") == Some("querystring"))
                }
                None => has_querystring_shape(item),
            })
        {
            slots.push(Slot::Candidate(util::child_pointer(pointer, QUERYSTRING_PARAMETERS), items.len()));
        }
        slots
    }

    fn slot(&self, item: &Value, pointer: String) -> Slot {
        let (pointer, parameter) = match util::str_at(item, "$ref") {
            None => (pointer, item),
            Some(reference) => match self.component(reference) {
                Some(found) => found,
                None => return Slot::Other,
            },
        };
        match util::str_at(parameter, "in") {
            Some("querystring") => Slot::Querystring,
            _ if is_querystring_candidate(parameter) => Slot::Candidate(pointer, 1),
            Some("query") => Slot::Query,
            _ => Slot::Other,
        }
    }

    /// The parameter in `components.parameters` that `reference` leads to,
    /// with its pointer. A reference to an entry that moved back from
    /// `x-querystring-parameters` counts as one to its new place.
    fn component(&self, reference: &str) -> Option<(String, &'d Value)> {
        let Some(Value::Object(entries)) = self.parameters else {
            return None;
        };
        let mut reference = reference;
        // A chain of references is not longer than the map.
        for _ in 0..=entries.len() {
            let name = component_name(reference, PARAMETER_REFS)
                .or_else(|| component_name(reference, QUERYSTRING_REFS).filter(|name| self.restored.contains(name)))?;
            let (_, value) = entries.iter().find(|(key, _)| **key == *name)?;
            match util::str_at(value, "$ref") {
                Some(next) => reference = next,
                None => return Some((util::child_pointer("#/components/parameters", &name), value)),
            }
        }
        None
    }

    /// 3.2 allows at most one parameter with `in: querystring` in the
    /// parameters of an operation, and none next to one with `in: query`. A
    /// candidate that would break that in any operation stays as it is.
    fn check(&mut self, slots: &[Slot]) {
        let queries = slots.iter().filter(|slot| matches!(slot, Slot::Query)).count();
        let fixed = slots.iter().filter(|slot| matches!(slot, Slot::Querystring)).count();
        let candidates: usize = slots.iter().map(|slot| if let Slot::Candidate(_, count) = slot { *count } else { 0 }).sum();
        let fits = queries == 0 && fixed + candidates <= 1;
        for slot in slots {
            if let Slot::Candidate(key, _) = slot {
                let approved = self.approved.entry(key.clone()).or_insert(true);
                *approved = *approved && fits;
            }
        }
    }
}

/// The keys of a schema that hold a map of name to schema.
const SCHEMA_MAP_KEYS: [&str; 5] = ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"];

impl<'n> Walker<'n> {
    /// Visits `value`, which is at `key` of the value that is visited now.
    fn with_key(&mut self, key: &str, value: &mut Value, depth: usize, visit: Visit<'n>) {
        if depth > MAX_DEPTH {
            return;
        }
        let length = self.pointer.len();
        self.pointer.push('/');
        self.pointer.push_str(&util::pointer_part(key));
        visit(self, value, depth);
        self.pointer.truncate(length);
    }

    /// Visits the member `key` of `parent`.
    fn at(&mut self, parent: &mut Value, key: &str, depth: usize, visit: Visit<'n>) {
        if let Some(child) = util::get_mut(parent, key) {
            self.with_key(key, child, depth + 1, visit);
        }
    }

    /// Visits each item of the array at `key` of `parent`. A value that is
    /// not an array is left as it is.
    fn each_item(&mut self, parent: &mut Value, key: &str, depth: usize, visit: Visit<'n>) {
        let Some(Value::Array(items)) = util::get_mut(parent, key) else {
            return;
        };
        let length = self.pointer.len();
        self.pointer.push('/');
        self.pointer.push_str(&util::pointer_part(key));
        for (index, item) in items.iter_mut().enumerate() {
            self.with_key(&index.to_string(), item, depth + 2, visit);
        }
        self.pointer.truncate(length);
    }

    /// Visits each value of the object at `key` of `parent`. A value that is
    /// not an object is left as it is. With `extensions` false, the members
    /// with an `x-` name are not visited: in such a map they are extensions
    /// and not entries.
    fn each_member(&mut self, parent: &mut Value, key: &str, depth: usize, extensions: bool, visit: Visit<'n>) {
        let Some(Value::Object(members)) = util::get_mut(parent, key) else {
            return;
        };
        let length = self.pointer.len();
        self.pointer.push('/');
        self.pointer.push_str(&util::pointer_part(key));
        for (name, value) in members.iter_mut() {
            if extensions || !name.starts_with("x-") {
                self.with_key(name, value, depth + 2, visit);
            }
        }
        self.pointer.truncate(length);
    }

    /// Gives the extension `from` the name of the 3.2 field `to`, in its
    /// place. It does so only when the value can be a value of the field and
    /// the field is not there, so nothing that the document says is lost.
    fn upgrade(&mut self, object: &mut Value, from: &str, to: &str, fits: fn(&Value) -> bool) -> bool {
        if object.get(to).is_some() || !object.get(from).is_some_and(fits) {
            return false;
        }
        util::rename(object, from, to);
        self.moved(util::child_pointer(&self.pointer, from), util::child_pointer(&self.pointer, to));
        self.notes.push(Note::info(
            util::child_pointer(&self.pointer, to),
            format!("The extension `{from}` is now the 3.2 field `{to}`."),
        ));
        true
    }

    /// Keeps a move, so that the references to the old place follow.
    fn moved(&mut self, from: String, to: String) {
        self.moves.push((from, to));
    }

    /// Moves the entries of the component map `from` back to the map `to`,
    /// and returns their names. Only an object with a name that 3.2 allows
    /// for a component moves, and only one of `movable`. An entry whose name
    /// `to` has already stays. Nothing moves when `from` or `to` is not an
    /// object.
    fn restore_components(
        &mut self,
        components: &mut Value,
        from: &str,
        to: &str,
        movable: &HashSet<String>,
    ) -> HashSet<String> {
        let mut names = HashSet::new();
        let mut taken: HashSet<String> = match components.get(to) {
            None => HashSet::new(),
            Some(Value::Object(members)) => members.iter().map(|(name, _)| name.to_string()).collect(),
            Some(_) => return names,
        };
        let Some(Value::Object(entries)) = util::get_mut(components, from) else {
            return names;
        };

        let mut moved = Vec::new();
        let mut kept = Vec::new();
        for (name, value) in std::mem::take(entries) {
            let fits = is_object(&value) && is_component_name(&name) && movable.contains(&*name);
            if fits && taken.insert(name.to_string()) {
                names.insert(name.to_string());
                moved.push((name, value));
            } else {
                kept.push((name, value));
            }
        }
        let none_kept = kept.is_empty();
        if !none_kept {
            let names: Vec<&str> = kept.iter().map(|(name, _)| &**name).collect();
            self.notes.push(Note::warning(
                format!("#/components/{from}"),
                format!(
                    "These entries stay in `{from}`, because `{to}` has the name already, or 3.2 would not allow the name or the value: {}.",
                    names.join(", ")
                ),
            ));
        }
        *entries = kept;
        if moved.is_empty() {
            return names;
        }

        let count = moved.len();
        for (name, _) in &moved {
            self.moved(
                util::child_pointer(&format!("#/components/{from}"), name),
                util::child_pointer(&format!("#/components/{to}"), name),
            );
        }
        match util::get_mut(components, to) {
            Some(Value::Object(members)) => {
                members.extend(moved);
                if none_kept {
                    util::remove(components, from);
                }
            }
            // There is no `to`. The new map takes the place of `from`, or
            // goes before it when `from` keeps some entries.
            _ if none_kept => {
                util::set(components, from, Value::Object(moved));
                util::rename(components, from, to);
            }
            _ => {
                if let (Some(at), Some(members)) = (components.position(from), util::members_mut(components)) {
                    members.insert(at, (to.into(), Value::Object(moved)));
                }
            }
        }
        self.notes.push(Note::info(
            format!("#/components/{to}"),
            format!("The components `{from}` are back in `{to}`: {count} moved, and the references to them follow."),
        ));
        names
    }

    /// Puts the parameters of the `x-querystring-parameters` list of an
    /// operation or a path item back at the end of its `parameters`, when
    /// the plan allows it. A list of another shape is left as it is, and a
    /// list that 3.2 would not allow stays with a warning.
    fn restore_querystring(&mut self, owner: &mut Value) {
        let Some(Value::Array(items)) = owner.get(QUERYSTRING_PARAMETERS) else {
            return;
        };
        if !is_querystring_list(items) {
            return;
        }
        let list = util::child_pointer(&self.pointer, QUERYSTRING_PARAMETERS);
        if !self.querystring.contains(&list) {
            self.notes.push(Note::warning(
                list,
                format!(
                    "The parameters of `{QUERYSTRING_PARAMETERS}` stay in the extension: 3.2 allows one `in: querystring` parameter in an operation, with one `content` entry, and none next to an `in: query` parameter."
                ),
            ));
            return;
        }
        let parameters = util::child_pointer(&self.pointer, "parameters");
        match owner.get("parameters") {
            None => {
                util::rename(owner, QUERYSTRING_PARAMETERS, "parameters");
                self.moved(list, parameters.clone());
            }
            Some(Value::Array(existing)) => {
                let offset = existing.len();
                let Some(Value::Array(moved)) = util::remove(owner, QUERYSTRING_PARAMETERS) else {
                    return;
                };
                for index in 0..moved.len() {
                    self.moved(format!("{list}/{index}"), format!("{parameters}/{}", offset + index));
                }
                if let Some(Value::Array(parameters)) = util::get_mut(owner, "parameters") {
                    parameters.extend(moved);
                }
            }
            Some(_) => return,
        }
        self.notes.push(Note::info(
            util::child_pointer(&self.pointer, "parameters"),
            format!("The parameters of the extension `{QUERYSTRING_PARAMETERS}` are back in `parameters`, at the end."),
        ));
    }

    fn document(&mut self, root: &mut Value) {
        self.upgrade(root, "x-self", "$self", fits_self);
        // The components move back before the plan, so that the plan finds
        // a referenced parameter in its new place.
        let mut restored = HashSet::new();
        if let Some(components) = util::get_mut(root, "components") {
            let movable = querystring_components(components);
            restored = self.restore_components(components, QUERYSTRING_PARAMETERS, "parameters", &movable);
            let media_types = media_type_components(components);
            self.restore_components(components, X_MEDIA_TYPES, "mediaTypes", &media_types);
        }
        self.querystring = Planner::plan(root, &restored);
        self.each_item(root, "servers", 0, Self::server);
        self.each_member(root, "paths", 0, false, Self::path_item);
        self.each_member(root, "webhooks", 0, true, Self::path_item);
        self.at(root, "components", 0, Self::components);
        self.each_item(root, "tags", 0, Self::tag);
        self.tag_parents(root);
        self.tag_groups(root);
    }

    /// `x-parent` of a tag becomes `parent`. 3.2 says `parent` is the name of
    /// a tag of the document and that parents make no circle, so an
    /// `x-parent` that does not keep to that stays an extension.
    fn tag_parents(&mut self, root: &mut Value) {
        let Some(Value::Array(tags)) = util::get_mut(root, "tags") else {
            return;
        };
        let mut places: HashMap<String, usize> = HashMap::new();
        for (index, tag) in tags.iter().enumerate() {
            if let Some(name) = util::str_at(tag, "name") {
                places.entry(name.to_string()).or_insert(index);
            }
        }
        for index in 0..tags.len() {
            let Some(tag) = tags.get(index) else {
                continue;
            };
            let (Some(name), Some(parent)) = (util::str_at(tag, "name"), util::str_at(tag, "x-parent")) else {
                continue;
            };
            if tag.get("parent").is_some()
                || places.get(name) != Some(&index)
                || !places.contains_key(parent)
                || leads_to(tags, &places, parent, name)
            {
                continue;
            }
            if let Some(tag) = tags.get_mut(index) {
                util::rename(tag, "x-parent", "parent");
            }
            self.notes.push(Note::info(
                format!("#/tags/{index}/parent"),
                "The extension `x-parent` is now the 3.2 field `parent`.",
            ));
        }
    }

    fn components(&mut self, components: &mut Value, depth: usize) {
        self.each_member(components, "schemas", depth, true, Self::schema);
        self.each_member(components, "responses", depth, true, Self::response);
        self.each_member(components, "parameters", depth, true, Self::parameter);
        self.each_member(components, "examples", depth, true, Self::example);
        self.each_member(components, "requestBodies", depth, true, Self::request_body);
        self.each_member(components, "headers", depth, true, Self::header);
        self.each_member(components, "securitySchemes", depth, true, Self::security_scheme);
        self.each_member(components, "links", depth, true, Self::link);
        self.each_member(components, "callbacks", depth, true, Self::callback);
        self.each_member(components, "pathItems", depth, true, Self::path_item);
        self.each_member(components, "mediaTypes", depth, true, Self::media_type);
    }

    fn server(&mut self, server: &mut Value, _depth: usize) {
        self.upgrade(server, "x-name", "name", is_string);
    }

    fn path_item(&mut self, path_item: &mut Value, depth: usize) {
        // The plan reads `x-query` and `x-additionalOperations` with the same
        // tests, so it knows which become operations.
        self.upgrade(path_item, "x-query", "query", fits_operation);
        self.upgrade(path_item, "x-additionalOperations", "additionalOperations", fits_additional_operations);
        self.restore_querystring(path_item);
        self.each_item(path_item, "parameters", depth, Self::parameter);
        self.each_item(path_item, "servers", depth, Self::server);
        for method in util::METHODS {
            self.at(path_item, method, depth, Self::operation);
        }
        self.at(path_item, "query", depth, Self::operation);
        self.each_member(path_item, "additionalOperations", depth, true, Self::operation);
    }

    fn operation(&mut self, operation: &mut Value, depth: usize) {
        self.restore_querystring(operation);
        self.each_item(operation, "parameters", depth, Self::parameter);
        self.at(operation, "requestBody", depth, Self::request_body);
        self.each_member(operation, "responses", depth, false, Self::response);
        // `callbacks` is a plain map of names, so a name with `x-` is an
        // entry. The 3.2 to 3.1 step reads it the same way.
        self.each_member(operation, "callbacks", depth, true, Self::callback);
        self.each_item(operation, "servers", depth, Self::server);
    }

    /// A Callback Object is a map of a runtime expression to a Path Item.
    fn callback(&mut self, callback: &mut Value, depth: usize) {
        if is_reference(callback) {
            return;
        }
        let Value::Object(members) = callback else {
            return;
        };
        for (name, value) in members.iter_mut() {
            if !name.starts_with("x-") {
                self.with_key(name, value, depth + 1, Self::path_item);
            }
        }
    }

    fn parameter(&mut self, parameter: &mut Value, depth: usize) {
        // `rewrite_refs` points a reference to a component that moved.
        if is_reference(parameter) {
            return;
        }
        self.querystring(parameter);
        // 3.1 has no style `cookie`. It is a style of cookie parameters
        // only, so `x-style` of any other parameter is not this field.
        if util::str_at(parameter, "in") == Some("cookie") && util::str_at(parameter, "x-style") == Some("cookie") {
            self.upgrade(parameter, "x-style", "style", is_string);
        }
        self.header(parameter, depth);
    }

    /// 3.1 has no `in: querystring`. The 3.2 to 3.1 step keeps such a
    /// parameter with `x-in: querystring`.
    fn querystring(&mut self, parameter: &mut Value) {
        if util::str_at(parameter, "x-in") != Some("querystring") {
            return;
        }
        match (parameter.get("in"), util::str_at(parameter, "in")) {
            // The extension says again what `in` says.
            (_, Some("querystring")) => {
                util::remove(parameter, "x-in");
            }
            (None, _) | (_, Some("query")) => {
                // A parameter that 3.2 would not allow in `querystring`, by
                // its shape or by the other parameters of an operation that
                // uses it, keeps the extension, so the document stays valid.
                if !self.querystring.contains(&self.pointer) {
                    self.notes.push(Note::warning(
                        util::child_pointer(&self.pointer, "x-in"),
                        "The extension `x-in: querystring` stays: 3.2 allows `in: querystring` only with one `content` entry and no `schema`, `style`, `explode`, `allowReserved` or `allowEmptyValue`, and only when the operation has no other `in: querystring` parameter and no `in: query` parameter.",
                    ));
                    return;
                }
                // `x-in` has the value `querystring`, so with no `in` it
                // becomes `in` in its place.
                if parameter.get("in").is_none() {
                    util::rename(parameter, "x-in", "in");
                } else {
                    util::remove(parameter, "x-in");
                    util::set(parameter, "in", util::string("querystring"));
                }
            }
            // The parameter has another place, and that must not change.
            _ => return,
        }
        self.notes.push(Note::info(
            util::child_pointer(&self.pointer, "in"),
            "The extension `x-in: querystring` is now the 3.2 field `in: querystring`.",
        ));
    }

    /// The fields that a Header Object and a Parameter Object share.
    fn header(&mut self, header: &mut Value, depth: usize) {
        if is_reference(header) {
            return;
        }
        self.at(header, "schema", depth, Self::schema);
        self.each_member(header, "content", depth, true, Self::media_type);
        self.each_member(header, "examples", depth, true, Self::example);
    }

    fn request_body(&mut self, request_body: &mut Value, depth: usize) {
        if is_reference(request_body) {
            return;
        }
        self.each_member(request_body, "content", depth, true, Self::media_type);
    }

    fn response(&mut self, response: &mut Value, depth: usize) {
        if is_reference(response) {
            return;
        }
        self.upgrade(response, "x-summary", "summary", is_string);
        self.each_member(response, "headers", depth, true, Self::header);
        self.each_member(response, "content", depth, true, Self::media_type);
        self.each_member(response, "links", depth, true, Self::link);
    }

    fn link(&mut self, link: &mut Value, depth: usize) {
        if is_reference(link) {
            return;
        }
        self.at(link, "server", depth, Self::server);
    }

    fn media_type(&mut self, media_type: &mut Value, depth: usize) {
        // `rewrite_refs` points a reference to a component that moved.
        if is_reference(media_type) {
            return;
        }
        self.upgrade(media_type, "x-description", "description", is_string);
        self.upgrade(media_type, "x-itemSchema", "itemSchema", is_schema);
        self.upgrade_positional_encodings(media_type);
        self.at(media_type, "schema", depth, Self::schema);
        self.at(media_type, "itemSchema", depth, Self::schema);
        self.each_member(media_type, "examples", depth, true, Self::example);
        self.encodings(media_type, depth);
    }

    /// The three fields that hold Encoding Objects. A Media Type Object has
    /// them, and in 3.2 an Encoding Object has them too.
    fn encodings(&mut self, parent: &mut Value, depth: usize) {
        self.each_member(parent, "encoding", depth, true, Self::encoding);
        self.each_item(parent, "prefixEncoding", depth, Self::encoding);
        self.at(parent, "itemEncoding", depth, Self::encoding);
    }

    fn encoding(&mut self, encoding: &mut Value, depth: usize) {
        // In 3.2 an Encoding Object can have Encoding Objects of its own.
        // `encoding` cannot be next to `prefixEncoding` or `itemEncoding`.
        if encoding.get("prefixEncoding").is_none() && encoding.get("itemEncoding").is_none() {
            self.upgrade(encoding, "x-encoding", "encoding", fits_encoding_map);
        }
        self.upgrade_positional_encodings(encoding);
        self.each_member(encoding, "headers", depth, true, Self::header);
        self.encodings(encoding, depth);
    }

    /// `prefixEncoding` and `itemEncoding` of a Media Type or an Encoding
    /// Object. 3.2 does not allow them next to `encoding`, so then the
    /// extensions stay.
    fn upgrade_positional_encodings(&mut self, parent: &mut Value) {
        if parent.get("encoding").is_some() {
            return;
        }
        self.upgrade(parent, "x-prefixEncoding", "prefixEncoding", fits_encoding_list);
        self.upgrade(parent, "x-itemEncoding", "itemEncoding", fits_encoding);
    }

    /// 3.2 does not allow `dataValue` next to `value`, nor `serializedValue`
    /// next to `value` or `externalValue`. In those cases the extension stays,
    /// except for the pair that the 3.2 to 3.1 step writes for `dataValue`
    /// and `serializedValue`: `value` and `x-serializedValue`. Then `value`
    /// becomes `dataValue`, which says the same in 3.2.
    fn example(&mut self, example: &mut Value, _depth: usize) {
        if is_reference(example) {
            return;
        }
        if example.get("value").is_some() {
            let is_pair = example.get("x-serializedValue").is_some_and(is_string)
                && ["dataValue", "x-dataValue", "serializedValue", "externalValue"]
                    .iter()
                    .all(|key| example.get(key).is_none());
            if !is_pair {
                return;
            }
            util::rename(example, "value", "dataValue");
            self.moved(util::child_pointer(&self.pointer, "value"), util::child_pointer(&self.pointer, "dataValue"));
            self.notes.push(Note::info(
                util::child_pointer(&self.pointer, "dataValue"),
                "The Example field `value` is now the 3.2 field `dataValue`, because 3.2 does not allow `serializedValue` next to `value`.",
            ));
        }
        self.upgrade(example, "x-dataValue", "dataValue", is_any);
        if example.get("externalValue").is_none() {
            self.upgrade(example, "x-serializedValue", "serializedValue", is_string);
        }
    }

    fn security_scheme(&mut self, scheme: &mut Value, depth: usize) {
        if is_reference(scheme) {
            return;
        }
        self.upgrade(scheme, "x-deprecated", "deprecated", is_bool);
        // 3.2 has `oauth2MetadataUrl` and `flows` only for `type: oauth2`.
        if util::str_at(scheme, "type") != Some("oauth2") {
            return;
        }
        self.upgrade(scheme, "x-oauth2MetadataUrl", "oauth2MetadataUrl", is_uri_string);
        self.at(scheme, "flows", depth, |walker, flows, _| {
            walker.upgrade(flows, "x-deviceAuthorization", "deviceAuthorization", fits_device_authorization);
        });
    }

    /// A schema can have a `$ref` and other keywords in 3.1, so a schema
    /// with a `$ref` is visited as any other.
    fn schema(&mut self, schema: &mut Value, depth: usize) {
        if !is_object(schema) {
            return;
        }
        // The 3.2 to 3.1 step keeps a discriminator with no `propertyName`
        // as `x-discriminator`, because 3.1 requires that field.
        self.upgrade(schema, "x-discriminator", "discriminator", fits_discriminator);
        self.at(schema, "discriminator", depth, |walker, discriminator, _| {
            walker.upgrade(discriminator, "x-defaultMapping", "defaultMapping", is_string);
        });
        // What `wrapped` says depends on whether the schema is of an array.
        // In 3.1 `type` can be a list, such as `[array, "null"]`.
        let is_array = match schema.get("type") {
            Some(Value::String(name)) => &**name == "array",
            Some(Value::Array(names)) => names.iter().any(|name| util::as_str(name) == Some("array")),
            _ => false,
        };
        if is_array {
            self.at(schema, "xml", depth, |walker, xml, _| walker.xml(xml, true));
        } else {
            self.at(schema, "xml", depth, |walker, xml, _| walker.xml(xml, false));
        }
        for key in SCHEMA_KEYS {
            self.at(schema, key, depth, Self::schema);
        }
        for key in SCHEMA_LIST_KEYS {
            self.each_item(schema, key, depth, Self::schema);
        }
        for key in SCHEMA_MAP_KEYS {
            self.each_member(schema, key, depth, true, Self::schema);
        }
    }

    /// The XML Object of a schema. 3.2 has `nodeType` in place of the
    /// deprecated `attribute` and `wrapped`, and does not allow it next to
    /// them.
    fn xml(&mut self, xml: &mut Value, is_array: bool) {
        if util::members(xml).is_none() || xml.get("nodeType").is_some() {
            return;
        }
        if let Some(node_type) = xml.get("x-nodeType") {
            let fits = util::as_str(node_type).is_some_and(|text| NODE_TYPES.contains(&text))
                && xml.get("attribute").is_none()
                && xml.get("wrapped").is_none();
            if fits {
                self.upgrade(xml, "x-nodeType", "nodeType", is_string);
            } else {
                self.notes.push(Note::warning(
                    util::child_pointer(&self.pointer, "x-nodeType"),
                    "The extension `x-nodeType` stays: 3.2 `nodeType` is one of `element`, `attribute`, `text`, `cdata` and `none`, and cannot be next to `attribute` or `wrapped`.",
                ));
            }
            return;
        }
        // The 3.2 to 3.1 step writes `attribute: true` for `nodeType:
        // attribute`, and `wrapped: true` for `nodeType: element` of an
        // array, so these are the same meaning in the 3.2 form.
        let (field, node_type) = match (xml.get("attribute"), xml.get("wrapped")) {
            (Some(Value::Bool(true)), None) => ("attribute", "attribute"),
            (None, Some(Value::Bool(true))) if is_array => ("wrapped", "element"),
            _ => return,
        };
        util::rename(xml, field, "nodeType");
        util::set(xml, "nodeType", util::string(node_type));
        self.notes.push(Note::info(
            util::child_pointer(&self.pointer, "nodeType"),
            format!("The deprecated `{field}: true` is now the 3.2 field `nodeType: {node_type}`."),
        ));
    }

    fn tag(&mut self, tag: &mut Value, _depth: usize) {
        // `x-parent` needs the other tags, so `tag_parents` moves it.
        self.upgrade(tag, "x-kind", "kind", is_string);
        // The 3.2 to 3.1 step writes `x-summary` for a tag that has an
        // `x-displayName` of its own, so `x-summary` goes first.
        self.upgrade(tag, "x-summary", "summary", is_string);
        self.upgrade(tag, "x-displayName", "summary", is_string);
    }

    /// `x-tagGroups` of Redoc is a list of `{name, tags: [...]}`. 3.2 says
    /// the same with a tag for the group and `parent` on each tag of the
    /// group.
    ///
    /// The groups are read in full before anything changes. When they do not
    /// have this shape, or `tags` is not a list, all is left as it is.
    fn tag_groups(&mut self, root: &mut Value) {
        let Some(groups) = root.get("x-tagGroups").and_then(read_tag_groups) else {
            return;
        };
        if root.get("tags").is_some_and(|tags| !is_array(tags)) {
            return;
        }

        if groups.is_empty() {
            // There is nothing to say with tags, and an empty list of groups
            // is valid as an extension.
            return;
        }

        if root.get("tags").is_none() {
            // The new `tags` takes the place of the groups.
            util::set(root, "x-tagGroups", Value::Array(Vec::new()));
            util::rename(root, "x-tagGroups", "tags");
        } else {
            util::remove(root, "x-tagGroups");
        }
        let Some(Value::Array(tags)) = util::get_mut(root, "tags") else {
            return;
        };

        // The place of each tag in `tags`. Tags are only added at the end,
        // so a place stays right.
        let mut places: HashMap<String, usize> = HashMap::new();
        for (index, tag) in tags.iter().enumerate() {
            if let Some(name) = util::str_at(tag, "name") {
                places.entry(name.to_string()).or_insert(index);
            }
        }

        for (group, listed) in &groups {
            if !places.contains_key(group) {
                places.insert(group.clone(), tags.len());
                tags.push(util::object(vec![("name", util::string(group)), ("kind", util::string("nav"))]));
            }

            for name in listed {
                // A group often has a tag of its own name. That tag is the
                // group, and cannot be its own parent.
                if name == group {
                    continue;
                }
                let place = match places.get(name) {
                    Some(place) => *place,
                    None => {
                        places.insert(name.clone(), tags.len());
                        tags.push(util::object(vec![("name", util::string(name))]));
                        tags.len() - 1
                    }
                };
                let pointer = format!("#/tags/{place}");

                match tags.get(place).and_then(|tag| tag.get("parent")) {
                    Some(parent) if util::as_str(parent) == Some(group) => continue,
                    Some(_) => {
                        self.notes.push(Note::warning(
                            pointer,
                            format!(
                                "The tag `{name}` has a `parent` already, so its place in the group `{group}` of `x-tagGroups` is lost."
                            ),
                        ));
                        continue;
                    }
                    None => {}
                }

                if leads_to(tags, &places, group, name) {
                    self.notes.push(Note::warning(
                        pointer,
                        format!(
                            "The tag `{name}` is a parent of the group `{group}` of `x-tagGroups`, so its place in that group is lost."
                        ),
                    ));
                    continue;
                }

                if let Some(tag) = tags.get_mut(place) {
                    util::set(tag, "parent", util::string(group));
                }
            }
        }

        self.notes.push(Note::info(
            "#/tags",
            "The groups of `x-tagGroups` are now tags, and each tag of a group has the group as its `parent`. The order of the groups is not kept.",
        ));
    }
}

/// Reads `x-tagGroups` as a list of group name and tag names. `None` when a
/// part of it has another shape, or a group has a key that 3.2 has no place
/// for.
fn read_tag_groups(value: &Value) -> Option<Vec<(String, Vec<String>)>> {
    let Value::Array(items) = value else {
        return None;
    };
    items
        .iter()
        .map(|item| {
            let members = util::members(item)?;
            if members.iter().any(|(key, _)| &**key != "name" && &**key != "tags") {
                return None;
            }
            let name = util::str_at(item, "name")?.to_string();
            let tags = match item.get("tags") {
                None => Vec::new(),
                Some(Value::Array(tags)) => {
                    tags.iter().map(|tag| util::as_str(tag).map(str::to_string)).collect::<Option<Vec<_>>>()?
                }
                Some(_) => return None,
            };
            Some((name, tags))
        })
        .collect()
}

/// Whether the parents of the tag `from` lead to the tag `to`. With `to` as
/// a child of `from` there would then be a circle of parents.
fn leads_to(tags: &[Value], places: &HashMap<String, usize>, from: &str, to: &str) -> bool {
    let mut current = from;
    // A chain with no circle is not longer than the list of tags.
    for _ in 0..=tags.len() {
        if current == to {
            return true;
        }
        let parent = places.get(current).and_then(|place| tags.get(*place)).and_then(|tag| util::str_at(tag, "parent"));
        match parent {
            Some(parent) => current = parent,
            None => return false,
        }
    }
    false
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

    /// Converts `input`, compares with `expected`, and returns the notes.
    fn check(input: &str, expected: &str) -> Vec<Note> {
        let (output, notes) = run(input);
        assert_eq!(output, parse(expected).to_json(0));
        notes
    }

    /// Wraps the members of a root object in a 3.1 and a 3.2 document.
    fn check_in_document(input: &str, expected: &str) -> Vec<Note> {
        check(&format!(r#"{{"openapi":"3.1.0",{input}}}"#), &format!(r#"{{"openapi":"3.2.0",{expected}}}"#))
    }

    fn info(pointer: &str, from: &str, to: &str) -> Note {
        Note::info(pointer, format!("The extension `{from}` is now the 3.2 field `{to}`."))
    }

    #[test]
    fn sets_the_version_first() {
        let notes = check(
            r#"{"info":{"title":"T","version":"1"},"openapi":"3.1.1","paths":{}}"#,
            r#"{"openapi":"3.2.0","info":{"title":"T","version":"1"},"paths":{}}"#,
        );
        assert!(notes.is_empty());
    }

    #[test]
    fn a_document_with_nothing_to_convert_changes_only_the_version() {
        let body = r##""info":{"title":"T","version":"1"},"jsonSchemaDialect":"https://spec.openapis.org/oas/3.1/dialect/base","servers":[{"url":"https://a.test","x-other":1}],"paths":{"/pets":{"get":{"tags":["pets"],"parameters":[{"name":"q","in":"query","schema":{"type":["string","null"]}}],"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"},"examples":{"one":{"value":{"id":1}}}}}}}}}},"webhooks":{"newPet":{"post":{"responses":{"200":{"description":"ok"}}}}},"components":{"schemas":{"Pet":{"type":"object","properties":{"id":{"type":"integer"}},"discriminator":{"propertyName":"kind"},"xml":{"name":"pet"}}},"securitySchemes":{"key":{"type":"apiKey","name":"k","in":"header"}}},"tags":[{"name":"pets","description":"Pets"}],"x-custom":{"x-query":1}"##;
        let notes = check_in_document(body, body);
        assert!(notes.is_empty());
    }

    #[test]
    fn x_self_becomes_self() {
        let notes = check_in_document(r#""x-self":"https://a.test/api.json","paths":{}"#, r#""$self":"https://a.test/api.json","paths":{}"#);
        assert_eq!(notes, vec![info("#/$self", "x-self", "$self")]);
    }

    #[test]
    fn x_self_stays_when_self_is_there_or_the_type_is_wrong() {
        let both = r#""$self":"https://a.test","x-self":"https://b.test""#;
        assert!(check_in_document(both, both).is_empty());
        let wrong = r#""x-self":{"a":1}"#;
        assert!(check_in_document(wrong, wrong).is_empty());
    }

    #[test]
    fn x_query_becomes_the_query_operation() {
        let notes = check_in_document(
            r#""paths":{"/pets":{"get":{"responses":{}},"x-query":{"operationId":"find","responses":{"200":{"description":"ok","x-summary":"Found"}}}}}"#,
            r#""paths":{"/pets":{"get":{"responses":{}},"query":{"operationId":"find","responses":{"200":{"description":"ok","summary":"Found"}}}}}"#,
        );
        assert_eq!(
            notes,
            vec![
                info("#/paths/~1pets/query", "x-query", "query"),
                info("#/paths/~1pets/query/responses/200/summary", "x-summary", "summary"),
            ]
        );
    }

    #[test]
    fn x_query_stays_when_query_is_there_or_it_is_not_an_object() {
        let both = r#""paths":{"/a":{"query":{"responses":{}},"x-query":{"responses":{}}}}"#;
        assert!(check_in_document(both, both).is_empty());
        let wrong = r#""paths":{"/a":{"x-query":true}}"#;
        assert!(check_in_document(wrong, wrong).is_empty());
    }

    #[test]
    fn x_additional_operations_becomes_additional_operations() {
        let notes = check_in_document(
            r#""paths":{"/pets":{"x-additionalOperations":{"COPY":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"application/x-www-form-urlencoded":{"schema":{"type":"object"}}}}],"responses":{}}}}}"#,
            r#""paths":{"/pets":{"additionalOperations":{"COPY":{"parameters":[{"name":"q","in":"querystring","content":{"application/x-www-form-urlencoded":{"schema":{"type":"object"}}}}],"responses":{}}}}}"#,
        );
        assert_eq!(notes.len(), 2);
        assert_eq!(notes[0], info("#/paths/~1pets/additionalOperations", "x-additionalOperations", "additionalOperations"));
        assert_eq!(notes[1].pointer, "#/paths/~1pets/additionalOperations/COPY/parameters/0/in");
        assert_eq!(notes[1].level, Level::Info);
    }

    #[test]
    fn path_items_of_webhooks_components_and_callbacks_are_converted() {
        let notes = check_in_document(
            r#""webhooks":{"x-hook":{"x-query":{"responses":{}}}},"paths":{"/a":{"post":{"callbacks":{"done":{"{$request.body#/url}":{"x-query":{"responses":{}}}}},"responses":{}}}},"components":{"pathItems":{"P":{"x-query":{"responses":{}}}},"callbacks":{"C":{"{$url}":{"x-query":{"responses":{}}}}}}"#,
            r#""webhooks":{"x-hook":{"query":{"responses":{}}}},"paths":{"/a":{"post":{"callbacks":{"done":{"{$request.body#/url}":{"query":{"responses":{}}}}},"responses":{}}}},"components":{"pathItems":{"P":{"query":{"responses":{}}}},"callbacks":{"C":{"{$url}":{"query":{"responses":{}}}}}}"#,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(
            pointers,
            vec![
                "#/paths/~1a/post/callbacks/done/{$request.body#~1url}/query",
                "#/webhooks/x-hook/query",
                "#/components/callbacks/C/{$url}/query",
                "#/components/pathItems/P/query",
            ]
        );
    }

    #[test]
    fn extensions_of_paths_responses_and_callbacks_are_not_entries() {
        let body = r#""paths":{"x-internal":{"x-query":{"responses":{}}},"/a":{"get":{"responses":{"x-note":{"x-summary":"s"}},"callbacks":{"cb":{"x-e":{"x-query":{}}}}}}}"#;
        assert!(check_in_document(body, body).is_empty());
    }

    #[test]
    fn a_callback_with_an_x_name_is_an_entry() {
        // `callbacks` of an operation is a map of names, as the maps of the
        // components are, and the 3.2 to 3.1 step converts such a callback.
        let notes = check_in_document(
            r#""paths":{"/a":{"get":{"callbacks":{"x-cb":{"{$url}":{"x-query":{"responses":{}}}}}}}}"#,
            r#""paths":{"/a":{"get":{"callbacks":{"x-cb":{"{$url}":{"query":{"responses":{}}}}}}}}"#,
        );
        assert_eq!(notes, vec![info("#/paths/~1a/get/callbacks/x-cb/{$url}/query", "x-query", "query")]);
    }

    #[test]
    fn querystring_parameter_lists_go_back_to_parameters() {
        let notes = check_in_document(
            r##""paths":{"/b":{"x-querystring-parameters":[{"name":"q","in":"querystring","content":{"a/b":{"x-itemSchema":{}}}}]},"/a":{"get":{"parameters":[{"name":"h","in":"header"}],"responses":{},"x-querystring-parameters":[{"$ref":"#/components/x-querystring-parameters/Q"}]}}},"components":{"x-querystring-parameters":{"Q":{"name":"q","in":"querystring","content":{"t/p":{}}},"R":{"$ref":"#/components/x-querystring-parameters/Q"}}}"##,
            r##""paths":{"/b":{"parameters":[{"name":"q","in":"querystring","content":{"a/b":{"itemSchema":{}}}}]},"/a":{"get":{"parameters":[{"name":"h","in":"header"},{"$ref":"#/components/parameters/Q"}],"responses":{}}}},"components":{"parameters":{"Q":{"name":"q","in":"querystring","content":{"t/p":{}}},"R":{"$ref":"#/components/parameters/Q"}}}"##,
        );
        let pointers: Vec<(Level, &str)> = notes.iter().map(|note| (note.level, note.pointer.as_str())).collect();
        assert_eq!(
            pointers,
            vec![
                (Level::Info, "#/components/parameters"),
                (Level::Info, "#/paths/~1b/parameters"),
                (Level::Info, "#/paths/~1b/parameters/0/content/a~1b/itemSchema"),
                (Level::Info, "#/paths/~1a/get/parameters"),
            ]
        );
    }

    #[test]
    fn querystring_parameter_lists_of_another_shape_stay() {
        for body in [
            r#""paths":{"/a":{"x-querystring-parameters":{"name":"q","in":"querystring"}}}"#,
            r#""paths":{"/a":{"x-querystring-parameters":[]}}"#,
            r#""paths":{"/a":{"get":{"x-querystring-parameters":[{"name":"q","in":"query"}]}}}"#,
            r#""paths":{"/a":{"get":{"x-querystring-parameters":[{"name":"q","in":"querystring"},"q"]}}}"#,
            r##""paths":{"/a":{"get":{"x-querystring-parameters":[{"$ref":"#/components/parameters/Q"}]}}}"##,
            r#""components":{"x-querystring-parameters":[{"name":"q","in":"querystring"}]}"#,
            r#""components":{"parameters":[],"x-querystring-parameters":{"Q":{"name":"q","in":"querystring"}}}"#,
        ] {
            assert!(check_in_document(body, body).is_empty(), "{body}");
        }
        // Component entries that 3.2 would not allow stay, with a warning:
        // values that are not objects, querystring parameters with no
        // `content` or with `style`, and names that 3.2 does not allow.
        for body in [
            r#""components":{"x-querystring-parameters":{"Q":"q","R":null},"x-mediaTypes":{"M":[]}}"#,
            r#""components":{"x-querystring-parameters":{"Q":{"name":"q","in":"querystring"},"R":{"name":"r","in":"querystring","content":{"a/b":{}},"style":"form"}}}"#,
            r#""components":{"x-querystring-parameters":{"a b":{"name":"q","in":"querystring","content":{"a/b":{}}},"Q":{"name":1,"in":"querystring","content":{"a/b":{}}},"R":{"name":"r","in":"querystring","required":"yes","content":{"a/b":{}}},"S":{"name":"s","in":"querystring","content":{"a/b":{"foo":1}}}}}"#,
            r##""components":{"x-mediaTypes":{"a/b":{"schema":{}},"M":{"foo":1},"N":{"schema":1},"O":{"$ref":"#/x","foo":1},"P":{"encoding":{"e":{"style":"bogus"}}}}}"##,
        ] {
            let notes = check_in_document(body, body);
            assert!(!notes.is_empty() && notes.iter().all(|note| note.level == Level::Warning), "{body}");
        }
    }

    #[test]
    fn querystring_parameter_lists_that_3_2_would_not_allow_stay_with_a_warning() {
        for body in [
            // Next to a parameter with `x-in: querystring` that could move.
            r#""paths":{"/a":{"get":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}],"x-querystring-parameters":[{"name":"r","in":"querystring","content":{"a/b":{}}}]}}}"#,
            // Next to a parameter with `in: query`.
            r#""paths":{"/a":{"get":{"parameters":[{"name":"a","in":"query","schema":{"type":"string"}}],"x-querystring-parameters":[{"name":"q","in":"querystring","content":{"text/plain":{}}}]}}}"#,
            // Two of them, and with no `content`.
            r#""paths":{"/a":{"get":{"x-querystring-parameters":[{"name":"q","in":"querystring"},{"name":"r","in":"querystring"}]}}}"#,
            // A list in the path item and one in the operation.
            r#""paths":{"/a":{"x-querystring-parameters":[{"name":"q","in":"querystring","content":{"a/b":{}}}],"get":{"x-querystring-parameters":[{"name":"r","in":"querystring","content":{"a/b":{}}}]}}}"#,
            // `parameters` that is not a list.
            r#""paths":{"/a":{"get":{"parameters":{"a":1},"x-querystring-parameters":[{"name":"q","in":"querystring","content":{"a/b":{}}}]}}}"#,
        ] {
            let notes = check_in_document(body, body);
            assert!(!notes.is_empty(), "{body}");
            assert!(notes.iter().all(|note| note.level == Level::Warning), "{body}");
        }
    }

    #[test]
    fn a_querystring_parameter_counts_with_the_parameters_of_its_path_item_and_its_references() {
        for body in [
            // A query parameter in the path item, and `x-in` in the operation.
            r#""paths":{"/a":{"parameters":[{"name":"p","in":"query","schema":{"type":"string"}}],"get":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}]}}}"#,
            // `x-in` in the path item, and a query parameter in the operation.
            r#""paths":{"/a":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}],"get":{"parameters":[{"name":"p","in":"query","schema":{"type":"string"}}]}}}"#,
            // `x-in` in the path item and in the operation.
            r#""paths":{"/a":{"parameters":[{"name":"r","in":"query","x-in":"querystring","content":{"text/plain":{}}}],"get":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}]}}}"#,
            // A reference to a query parameter.
            r##""paths":{"/a":{"get":{"parameters":[{"$ref":"#/components/parameters/P"},{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}]}}},"components":{"parameters":{"P":{"name":"p","in":"query","schema":{"type":"string"}}}}"##,
            // A component with `x-in`, used next to a query parameter, and
            // through a second reference.
            r##""paths":{"/a":{"get":{"parameters":[{"$ref":"#/components/parameters/R"},{"name":"p","in":"query","schema":{"type":"string"}}]}}},"components":{"parameters":{"Q":{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}},"R":{"$ref":"#/components/parameters/Q"}}}"##,
            // The same in a webhook.
            r##""webhooks":{"w":{"parameters":[{"name":"p","in":"query"}],"post":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}]}}}"##,
        ] {
            let notes = check_in_document(body, body);
            let warnings: Vec<&str> =
                notes.iter().filter(|note| note.level == Level::Warning).map(|note| note.pointer.as_str()).collect();
            assert!(!warnings.is_empty() && warnings.iter().all(|pointer| pointer.ends_with("/x-in")), "{body}");
            assert_eq!(notes.len(), warnings.len(), "{body}");
        }

        let notes = check_in_document(
            r#""paths":{"/a":{"parameters":[{"name":"p","in":"query"}],"x-query":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}]}}}"#,
            r#""paths":{"/a":{"parameters":[{"name":"p","in":"query"}],"query":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}]}}}"#,
        );
        // The `x-query` that becomes `query` is an operation of the path
        // item too.
        assert_eq!(notes.len(), 2);
        assert_eq!((notes[1].level, notes[1].pointer.as_str()), (Level::Warning, "#/paths/~1a/query/parameters/0/x-in"));
    }

    #[test]
    fn a_querystring_component_that_every_user_allows_moves() {
        // The component is used by one operation with a header parameter
        // and by nothing else, so it can be `in: querystring`.
        let notes = check_in_document(
            r##""paths":{"/a":{"parameters":[{"name":"h","in":"header"}],"get":{"parameters":[{"$ref":"#/components/parameters/Q"}]}}},"components":{"parameters":{"Q":{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}}}"##,
            r##""paths":{"/a":{"parameters":[{"name":"h","in":"header"}],"get":{"parameters":[{"$ref":"#/components/parameters/Q"}]}}},"components":{"parameters":{"Q":{"name":"q","in":"querystring","content":{"a/b":{}}}}}"##,
        );
        assert_eq!(notes.len(), 1);
        assert_eq!((notes[0].level, notes[0].pointer.as_str()), (Level::Info, "#/components/parameters/Q/in"));
    }

    #[test]
    fn x_node_type_stays_when_3_2_would_not_allow_it() {
        // `nodeType` is one of five values, and cannot be next to
        // `attribute` or `wrapped`.
        let body = r#""components":{"schemas":{"A":{"type":"string","xml":{"attribute":true,"x-nodeType":"element"}},"B":{"type":"array","items":{},"xml":{"wrapped":true,"x-nodeType":"element"}},"C":{"type":"string","xml":{"x-nodeType":"elem"}},"D":{"type":"array","items":{"type":"string"},"xml":{"wrapped":true,"x-nodeType":"none"}},"E":{"type":"string","xml":{"attribute":true,"x-nodeType":"text"}},"F":{"type":"string","xml":{"x-nodeType":"comment"}}}}"#;
        let notes = check_in_document(body, body);
        let pointers: Vec<(Level, &str)> = notes.iter().map(|note| (note.level, note.pointer.as_str())).collect();
        let expected: Vec<(Level, String)> =
            ["A", "B", "C", "D", "E", "F"].iter().map(|name| (Level::Warning, format!("#/components/schemas/{name}/xml/x-nodeType"))).collect();
        assert_eq!(pointers, expected.iter().map(|(level, pointer)| (*level, pointer.as_str())).collect::<Vec<_>>());
    }

    #[test]
    fn deprecated_xml_fields_become_node_type() {
        // `attribute: true` is `nodeType: attribute`, and `wrapped: true` of
        // an array is `nodeType: element`. `wrapped` of a schema that is not
        // plainly an array, and a `false`, stay.
        let notes = check_in_document(
            r#""components":{"schemas":{"A":{"type":"string","xml":{"name":"a","attribute":true}},"B":{"type":"array","items":{},"xml":{"wrapped":true,"name":"b"}},"C":{"type":"string","xml":{"wrapped":true}},"D":{"xml":{"attribute":false}},"E":{"xml":{"attribute":true,"wrapped":true}}}}"#,
            r#""components":{"schemas":{"A":{"type":"string","xml":{"name":"a","nodeType":"attribute"}},"B":{"type":"array","items":{},"xml":{"nodeType":"element","name":"b"}},"C":{"type":"string","xml":{"wrapped":true}},"D":{"xml":{"attribute":false}},"E":{"xml":{"attribute":true,"wrapped":true}}}}"#,
        );
        assert_eq!(
            notes,
            vec![
                Note::info(
                    "#/components/schemas/A/xml/nodeType",
                    "The deprecated `attribute: true` is now the 3.2 field `nodeType: attribute`."
                ),
                Note::info(
                    "#/components/schemas/B/xml/nodeType",
                    "The deprecated `wrapped: true` is now the 3.2 field `nodeType: element`."
                ),
            ]
        );
    }

    #[test]
    fn x_self_with_a_fragment_stays() {
        for body in [r#""x-self":"https://a.test/api#frag","paths":{}"#, r#""x-self":"https://a.test/a b","paths":{}"#] {
            assert!(check_in_document(body, body).is_empty(), "{body}");
        }
    }

    #[test]
    fn object_extensions_move_only_when_they_are_valid_3_2_objects() {
        for body in [
            // A device flow needs `deviceAuthorizationUrl`, `tokenUrl` and
            // `scopes`, and has no other fields.
            r#""components":{"securitySchemes":{"o":{"type":"oauth2","flows":{"x-deviceAuthorization":{"url":"https://a.test"}}}}}"#,
            r#""components":{"securitySchemes":{"o":{"type":"oauth2","flows":{"x-deviceAuthorization":{"deviceAuthorizationUrl":"d","tokenUrl":"t","scopes":{"a":1}}}}}}"#,
            // `oauth2MetadataUrl` and the flows are for `type: oauth2` only.
            r#""components":{"securitySchemes":{"o":{"type":"apiKey","name":"k","in":"header","x-oauth2MetadataUrl":"https://a.test/.well-known/oauth"}}}"#,
            r#""components":{"securitySchemes":{"o":{"type":"http","scheme":"basic","flows":{"x-deviceAuthorization":{"deviceAuthorizationUrl":"d","tokenUrl":"t","scopes":{}}}}}}"#,
            // An Operation Object has no `enabled`.
            r#""paths":{"/a":{"x-query":{"enabled":true}}}"#,
            // Encoding Objects, with only their own fields.
            r#""components":{"requestBodies":{"B":{"content":{"multipart/mixed":{"x-prefixEncoding":["a"],"x-itemEncoding":{"foo":1}}}}}}"#,
            r#""components":{"requestBodies":{"B":{"content":{"multipart/mixed":{"encoding":{"p":{"x-encoding":{"q":3}}},"x-itemEncoding":{"encoding":{},"prefixEncoding":[]}}}}}}"#,
            // Each entry of `additionalOperations` is an Operation Object,
            // and an `x-` name is an entry too.
            r#""paths":{"/a":{"x-additionalOperations":{"COPY":true,"x-y":1}}}"#,
            r#""paths":{"/a":{"x-additionalOperations":{"COPY":{},"x-y":1}}}"#,
            r#""paths":{"/a":{"x-additionalOperations":{"CO PY":{}}}}"#,
        ] {
            assert!(check_in_document(body, body).is_empty(), "{body}");
        }
    }

    #[test]
    fn object_extensions_with_fields_of_the_wrong_type_stay() {
        for body in [
            // The fields of an Operation Object have fixed types.
            r#""paths":{"/a":{"x-query":{"summary":1,"parameters":5,"responses":"x"}}}"#,
            r#""paths":{"/a":{"x-additionalOperations":{"COPY":{"tags":"a","deprecated":"yes"}}}}"#,
            r#""paths":{"/a":{"x-query":{"servers":[{"description":"no url"}]}}}"#,
            // An Encoding Object has a `style` of four values, and boolean
            // `explode`, and the Encoding Objects in it must fit too.
            r#""components":{"requestBodies":{"R":{"content":{"multipart/mixed":{"x-itemEncoding":{"style":"bogus","explode":"no","contentType":1}}}}}}"#,
            r#""components":{"requestBodies":{"R":{"content":{"multipart/mixed":{"x-itemEncoding":{"itemEncoding":{"explode":1}}}}}}}"#,
            // URLs must be URI references: no space, no non-ASCII letter.
            r#""x-self":"https://ä.test/a","paths":{}"#,
            r#""components":{"securitySchemes":{"o":{"type":"oauth2","x-oauth2MetadataUrl":"https://a.test/x y","flows":{"x-deviceAuthorization":{"deviceAuthorizationUrl":"https://a/ b","tokenUrl":"https://b","scopes":{}}}}}}"#,
        ] {
            assert!(check_in_document(body, body).is_empty(), "{body}");
        }
    }

    #[test]
    fn wrapped_of_a_schema_with_a_list_of_types_becomes_node_type() {
        check_in_document(
            r#""components":{"schemas":{"A":{"type":["array","null"],"items":{},"xml":{"wrapped":true}}}}"#,
            r#""components":{"schemas":{"A":{"type":["array","null"],"items":{},"xml":{"nodeType":"element"}}}}"#,
        );
    }

    #[test]
    fn a_path_item_counts_with_the_path_item_its_ref_leads_to() {
        // The operation of `P` is an operation of `/a` too, with the query
        // parameter of `/a`, so `x-in` stays.
        let body = r##""paths":{"/a":{"$ref":"#/components/pathItems/P","parameters":[{"name":"p","in":"query","schema":{}}]}},"components":{"pathItems":{"P":{"get":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}],"callbacks":{"c":{"{$url}":{"$ref":"#/components/pathItems/P"}}}}}}}"##;
        let notes = check_in_document(body, body);
        assert_eq!(notes.len(), 1);
        assert_eq!((notes[0].level, notes[0].pointer.as_str()), (Level::Warning, "#/components/pathItems/P/get/parameters/0/x-in"));
    }

    #[test]
    fn item_schema_inside_a_schema_is_not_a_subschema() {
        // `itemSchema` is a field of a Media Type Object. In a schema it is
        // an unknown keyword, so its value is data.
        let body = r#""components":{"schemas":{"S":{"type":"string","itemSchema":{"xml":{"x-nodeType":"text"}}}}}"#;
        assert!(check_in_document(body, body).is_empty());
    }

    #[test]
    fn references_follow_every_place_that_moved() {
        // References into a moved component, in another form of the same
        // pointer (`%7B` is `{`), into a list that moved back, into an
        // extension that became a field, and inside extensions. A `$ref`
        // in example data is data and stays.
        let notes = check_in_document(
            r##""paths":{"/a":{"x-query":{"responses":{"200":{"description":"d"}}},"get":{"x-querystring-parameters":[{"name":"q","in":"querystring","content":{"a/b":{}}}],"responses":{"200":{"description":"d","content":{"a/b":{"$ref":"#/components/x-mediaTypes/m"}}}}},"put":{"parameters":[{"name":"h","in":"header"}],"x-querystring-parameters":[{"name":"r","in":"querystring","content":{"a/b":{}}}]}},"/b/{id}":{"x-query":{"responses":{}}}},"components":{"x-mediaTypes":{"m":{"x-itemSchema":{"type":"string"}}},"schemas":{"S":{"$ref":"#/components/x-mediaTypes/m/x-itemSchema","example":{"$ref":"#/components/x-mediaTypes/m"}}}},"x-links":[{"$ref":"#/paths/~1a/x-query"},{"$ref":"#/paths/~1a/get/x-querystring-parameters/0"},{"$ref":"#/paths/~1a/put/x-querystring-parameters/0/content"},{"$ref":"#/paths/~1b~1%7Bid%7D/x-query"},{"$ref":"#/paths/~1b~1{id}/x-query"}]"##,
            r##""paths":{"/a":{"query":{"responses":{"200":{"description":"d"}}},"get":{"parameters":[{"name":"q","in":"querystring","content":{"a/b":{}}}],"responses":{"200":{"description":"d","content":{"a/b":{"$ref":"#/components/mediaTypes/m"}}}}},"put":{"parameters":[{"name":"h","in":"header"},{"name":"r","in":"querystring","content":{"a/b":{}}}]}},"/b/{id}":{"query":{"responses":{}}}},"components":{"mediaTypes":{"m":{"itemSchema":{"type":"string"}}},"schemas":{"S":{"$ref":"#/components/mediaTypes/m/itemSchema","example":{"$ref":"#/components/x-mediaTypes/m"}}}},"x-links":[{"$ref":"#/paths/~1a/query"},{"$ref":"#/paths/~1a/get/parameters/0"},{"$ref":"#/paths/~1a/put/parameters/1/content"},{"$ref":"#/paths/~1b~1%7Bid%7D/query"},{"$ref":"#/paths/~1b~1{id}/query"}]"##,
        );
        assert!(notes.iter().all(|note| note.level == Level::Info));
    }

    #[test]
    fn references_under_names_that_are_also_data_keywords_follow() {
        // `value` and `default` are data in a schema or an example, but as
        // a property name or a response code they are names, and the
        // references under them follow.
        check_in_document(
            r##""paths":{"/a":{"x-query":{"responses":{"default":{"description":"d","content":{"a/b":{"$ref":"#/components/x-mediaTypes/M"}}}}},"get":{"responses":{"200":{"description":"d","content":{"a/b":{"schema":{"properties":{"value":{"$ref":"#/paths/~1a/x-query/responses/default"},"default":{"$ref":"#/components/x-mediaTypes/M/schema"}},"default":{"$ref":"#/components/x-mediaTypes/M"}},"examples":{"e":{"value":{"$ref":"#/components/x-mediaTypes/M"}}}}}}}}}},"components":{"x-mediaTypes":{"M":{"schema":{}}}}"##,
            r##""paths":{"/a":{"query":{"responses":{"default":{"description":"d","content":{"a/b":{"$ref":"#/components/mediaTypes/M"}}}}},"get":{"responses":{"200":{"description":"d","content":{"a/b":{"schema":{"properties":{"value":{"$ref":"#/paths/~1a/query/responses/default"},"default":{"$ref":"#/components/mediaTypes/M/schema"}},"default":{"$ref":"#/components/x-mediaTypes/M"}},"examples":{"e":{"value":{"$ref":"#/components/x-mediaTypes/M"}}}}}}}}}},"components":{"mediaTypes":{"M":{"schema":{}}}}"##,
        );
    }

    #[test]
    fn a_component_whose_name_is_taken_stays_and_so_do_the_references_to_it() {
        // `Q` stays, so the list that uses it stays an extension too (it
        // also has two querystring parameters). Its reference to `A.b`,
        // which moved, follows all the same.
        let notes = check_in_document(
            r##""paths":{"/a":{"get":{"x-querystring-parameters":[{"$ref":"#/components/x-querystring-parameters/Q"},{"$ref":"#/components/x-querystring-parameters/A.b"}]}}},"components":{"x-querystring-parameters":{"Q":{"name":"q","in":"querystring","content":{"t/p":{}}},"A.b":{"name":"r","in":"querystring","content":{"t/p":{}}}},"parameters":{"Q":{"name":"q","in":"query"}},"x-mediaTypes":{"M":{"x-itemSchema":{}},"N":{"$ref":"#/components/x-mediaTypes/M"},"O":{}},"mediaTypes":{"M":{}}}"##,
            r##""paths":{"/a":{"get":{"x-querystring-parameters":[{"$ref":"#/components/x-querystring-parameters/Q"},{"$ref":"#/components/parameters/A.b"}]}}},"components":{"x-querystring-parameters":{"Q":{"name":"q","in":"querystring","content":{"t/p":{}}}},"parameters":{"Q":{"name":"q","in":"query"},"A.b":{"name":"r","in":"querystring","content":{"t/p":{}}}},"x-mediaTypes":{"M":{"x-itemSchema":{}}},"mediaTypes":{"M":{},"N":{"$ref":"#/components/x-mediaTypes/M"},"O":{}}}"##,
        );
        let pointers: Vec<(Level, &str)> = notes.iter().map(|note| (note.level, note.pointer.as_str())).collect();
        assert_eq!(
            pointers,
            vec![
                (Level::Warning, "#/components/x-querystring-parameters"),
                (Level::Info, "#/components/parameters"),
                (Level::Warning, "#/components/x-mediaTypes"),
                (Level::Info, "#/components/mediaTypes"),
                (Level::Warning, "#/paths/~1a/get/x-querystring-parameters"),
            ]
        );
    }

    #[test]
    fn media_type_components_go_back_and_references_follow() {
        let notes = check_in_document(
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"","content":{"a/b":{"$ref":"#/components/x-mediaTypes/M"},"c/d":{"$ref":"#/components/x-mediaTypes/Gone"},"e/f":{"$ref":"#/components/x-mediaTypes/M/schema"}}}}}}},"components":{"schemas":{},"x-mediaTypes":{"M":{"x-itemSchema":{"type":"object"}},"N":{"$ref":"#/components/x-mediaTypes/M"}},"x-other":{"$ref":"#/components/x-mediaTypes/M"}}"##,
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"","content":{"a/b":{"$ref":"#/components/mediaTypes/M"},"c/d":{"$ref":"#/components/x-mediaTypes/Gone"},"e/f":{"$ref":"#/components/mediaTypes/M/schema"}}}}}}},"components":{"schemas":{},"mediaTypes":{"M":{"itemSchema":{"type":"object"}},"N":{"$ref":"#/components/mediaTypes/M"}},"x-other":{"$ref":"#/components/mediaTypes/M"}}"##,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(pointers, vec!["#/components/mediaTypes", "#/components/mediaTypes/M/itemSchema"]);
    }

    #[test]
    fn encoding_extensions_become_the_encodings_of_an_encoding() {
        let notes = check_in_document(
            r#""components":{"requestBodies":{"B":{"content":{"multipart/form-data":{"encoding":{"part":{"x-encoding":{"inner":{"x-itemEncoding":{}}},"x-prefixEncoding":[{"x-encoding":{}}],"x-itemEncoding":[]}}}}}}}"#,
            r#""components":{"requestBodies":{"B":{"content":{"multipart/form-data":{"encoding":{"part":{"encoding":{"inner":{"itemEncoding":{}}},"x-prefixEncoding":[{"x-encoding":{}}],"x-itemEncoding":[]}}}}}}}"#,
        );
        // `prefixEncoding` cannot be next to `encoding` in 3.2, so it stays
        // an extension, and the walk does not go into it.
        let base = "#/components/requestBodies/B/content/multipart~1form-data/encoding/part";
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(pointers, vec![format!("{base}/encoding"), format!("{base}/encoding/inner/itemEncoding")]);

        let notes = check_in_document(
            r#""components":{"requestBodies":{"B":{"content":{"multipart/mixed":{"x-prefixEncoding":[{"x-encoding":{}}],"x-itemEncoding":{"x-itemEncoding":{}}}}}}}"#,
            r#""components":{"requestBodies":{"B":{"content":{"multipart/mixed":{"prefixEncoding":[{"encoding":{}}],"itemEncoding":{"itemEncoding":{}}}}}}}"#,
        );
        assert_eq!(notes.len(), 4);
    }

    #[test]
    fn positional_encodings_stay_extensions_next_to_encoding() {
        // 3.2 does not allow `encoding` next to `prefixEncoding` or
        // `itemEncoding`, in a Media Type or in an Encoding Object.
        let body = r#""components":{"requestBodies":{"B":{"content":{"multipart/mixed":{"encoding":{"a":{"prefixEncoding":[],"x-encoding":{}}},"x-prefixEncoding":[],"x-itemEncoding":{}}}}}}"#;
        assert!(check_in_document(body, body).is_empty());
    }

    #[test]
    fn example_extensions_that_conflict_with_value_fields_stay() {
        // `dataValue` cannot be next to `value`, and `serializedValue`
        // cannot be next to `value` or `externalValue`.
        let notes = check_in_document(
            r#""components":{"examples":{"A":{"value":1,"x-dataValue":1,"x-serializedValue":"1"},"B":{"externalValue":"https://a.test/b","x-dataValue":2,"x-serializedValue":"2"}}}"#,
            r#""components":{"examples":{"A":{"value":1,"x-dataValue":1,"x-serializedValue":"1"},"B":{"externalValue":"https://a.test/b","dataValue":2,"x-serializedValue":"2"}}}"#,
        );
        assert_eq!(notes, vec![info("#/components/examples/B/dataValue", "x-dataValue", "dataValue")]);
    }

    #[test]
    fn additional_operations_with_a_fixed_method_stay_an_extension() {
        let body = r#""paths":{"/a":{"x-additionalOperations":{"COPY":{},"POST":{}}},"/b":{"x-additionalOperations":{"Query":{}}}}"#;
        assert!(check_in_document(body, body).is_empty());
    }

    #[test]
    fn x_style_cookie_becomes_the_style_of_a_cookie_parameter() {
        let notes = check_in_document(
            r#""components":{"parameters":{"C":{"name":"c","in":"cookie","x-style":"cookie"},"D":{"name":"d","in":"cookie","style":"form","x-style":"cookie"},"E":{"name":"e","in":"query","x-style":"cookie"},"F":{"name":"f","in":"cookie","x-style":"other"}}}"#,
            r#""components":{"parameters":{"C":{"name":"c","in":"cookie","style":"cookie"},"D":{"name":"d","in":"cookie","style":"form","x-style":"cookie"},"E":{"name":"e","in":"query","x-style":"cookie"},"F":{"name":"f","in":"cookie","x-style":"other"}}}"#,
        );
        assert_eq!(notes, vec![info("#/components/parameters/C/style", "x-style", "style")]);
    }

    #[test]
    fn x_summary_of_a_tag_goes_before_x_display_name() {
        let notes = check_in_document(
            r#""tags":[{"name":"a","x-displayName":"Shown","x-summary":"Short"}]"#,
            r#""tags":[{"name":"a","x-displayName":"Shown","summary":"Short"}]"#,
        );
        assert_eq!(notes, vec![info("#/tags/0/summary", "x-summary", "summary")]);
    }

    #[test]
    fn an_empty_list_of_tag_groups_stays() {
        let body = r#""x-tagGroups":[],"paths":{}"#;
        assert!(check_in_document(body, body).is_empty());
    }

    #[test]
    fn a_list_of_item_schemas_is_walked() {
        let notes = check_in_document(
            r#""components":{"schemas":{"A":{"items":[{"xml":{"x-nodeType":"text"}},true]}}}"#,
            r#""components":{"schemas":{"A":{"items":[{"xml":{"nodeType":"text"}},true]}}}"#,
        );
        assert_eq!(notes, vec![info("#/components/schemas/A/items/0/xml/nodeType", "x-nodeType", "nodeType")]);
    }

    #[test]
    fn extensions_are_not_entered() {
        let body = r##""x-root":{"$ref":"#/components/x-querystring-parameters/Q","x-query":{}},"paths":{"/a":{"get":{"x-op":{"parameters":[{"x-in":"querystring"}],"x-querystring-parameters":[{"in":"querystring"}]},"responses":{"200":{"description":"d","x-r":{"x-summary":"s"}}}}}},"components":{"x-things":{"T":{"x-query":{}}},"schemas":{"S":{"x-s":{"xml":{"x-nodeType":"text"}}}}}"##;
        assert!(check_in_document(body, body).is_empty());
    }

    #[test]
    fn a_second_run_changes_nothing() {
        let source = r##"{"openapi":"3.1.0","x-self":"https://a.test","tags":[{"name":"a","x-displayName":"A"}],"x-tagGroups":[{"name":"G","tags":["a"]}],"paths":{"/a":{"x-query":{"x-querystring-parameters":[{"$ref":"#/components/x-querystring-parameters/Q"}],"responses":{"200":{"x-summary":"s"}}}}},"components":{"x-querystring-parameters":{"Q":{"name":"q","in":"querystring","content":{"a/b":{}}}},"x-mediaTypes":{"M":{"x-itemSchema":true}}}}"##;
        let (first, notes) = run(source);
        assert!(!notes.is_empty());
        let (second, notes) = run(&first);
        assert_eq!(second, first);
        assert!(notes.is_empty());
    }

    #[test]
    fn it_puts_back_what_the_step_down_takes_out() {
        // A 3.2 document goes down to 3.1 and comes back. The parameters
        // with `in: querystring` come back at the end of their list, and a
        // list of only such parameters comes back as the last key, so the
        // source has them there.
        let source = r##"{"openapi":"3.2.0","$self":"https://a.test/api","info":{"title":"T","version":"1"},"servers":[{"url":"/","name":"main"}],"tags":[{"name":"a","summary":"A","parent":"b","kind":"nav"},{"name":"b","x-displayName":"Bee","summary":"B"}],"paths":{"/a":{"parameters":[{"name":"h","in":"header","schema":{"type":"string"}}],"get":{"parameters":[{"name":"c","in":"cookie","style":"cookie","schema":{"type":"string"}},{"$ref":"#/components/parameters/Q"}],"responses":{"200":{"description":"ok","summary":"OK","content":{"application/jsonl":{"itemSchema":{"type":"object","discriminator":{"propertyName":"t","defaultMapping":"A"},"properties":{"t":{"type":"string","xml":{"nodeType":"cdata"}}}},"itemEncoding":{"contentType":"application/json","encoding":{"p":{"prefixEncoding":[{}]}}}},"multipart/mixed":{"prefixEncoding":[{"itemEncoding":{}}],"examples":{"e":{"externalValue":"https://a.test/e","dataValue":{"a":1}},"f":{"serializedValue":"a=1"}}}}}},"callbacks":{"x-cb":{"{$url}":{"query":{"responses":{"200":{"description":"d","summary":"S"}}}}}}},"query":{"responses":{"200":{"description":"ok"}},"parameters":[{"name":"q","in":"querystring","content":{"application/x-www-form-urlencoded":{"schema":{"type":"object"}}}}]},"additionalOperations":{"PURGE":{"responses":{"204":{"description":"gone"}}}}}},"components":{"parameters":{"P":{"name":"p","in":"path","required":true,"schema":{"type":"string"}},"Q":{"name":"q","in":"querystring","content":{"application/x-www-form-urlencoded":{"schema":{"type":"object"}}}}},"securitySchemes":{"o":{"type":"oauth2","deprecated":true,"oauth2MetadataUrl":"https://a.test/m","flows":{"deviceAuthorization":{"deviceAuthorizationUrl":"https://a.test/d","tokenUrl":"https://a.test/t","scopes":{}}}}},"mediaTypes":{"M":{"itemSchema":{"type":"string"}},"N":{"$ref":"#/components/mediaTypes/M"}}}}"##;
        let mut document = parse(source);
        let mut notes = Vec::new();
        crate::steps::v3_2_to_v3_1::convert(&mut document, &mut notes);
        assert_eq!(Version::of(&document), Some(Version::V3_1));
        notes.clear();
        convert(&mut document, &mut notes);
        assert_eq!(document.to_json(0), parse(source).to_json(0));
        assert!(notes.iter().all(|note| note.level == Level::Info));
    }

    #[test]
    fn x_in_querystring_becomes_in_querystring() {
        // Each operation has one querystring parameter and no query
        // parameter: from its path item, from its own list, or a parameter
        // that says `in: querystring` already.
        let notes = check_in_document(
            r#""paths":{"/a":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}],"get":{"parameters":[{"name":"h","in":"header"}]}},"/b":{"get":{"parameters":[{"name":"r","x-in":"querystring","content":{"a/b":{}}},{"name":"h","in":"header"}]},"put":{"parameters":[{"name":"s","in":"querystring","x-in":"querystring","content":{"a/b":{}}}]}}},"components":{"parameters":{"Q":{"name":"q","x-in":"querystring","in":"query","content":{"a/b":{}}}}}"#,
            r#""paths":{"/a":{"parameters":[{"name":"q","in":"querystring","content":{"a/b":{}}}],"get":{"parameters":[{"name":"h","in":"header"}]}},"/b":{"get":{"parameters":[{"name":"r","in":"querystring","content":{"a/b":{}}},{"name":"h","in":"header"}]},"put":{"parameters":[{"name":"s","in":"querystring","content":{"a/b":{}}}]}}},"components":{"parameters":{"Q":{"name":"q","in":"querystring","content":{"a/b":{}}}}}"#,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(
            pointers,
            vec![
                "#/paths/~1a/parameters/0/in",
                "#/paths/~1b/get/parameters/0/in",
                "#/paths/~1b/put/parameters/0/in",
                "#/components/parameters/Q/in",
            ]
        );
        assert!(notes.iter().all(|note| note.level == Level::Info));
    }

    #[test]
    fn x_in_stays_where_3_2_would_not_allow_a_querystring_parameter() {
        for body in [
            // No `content`, `content` with two media types, or a `schema`.
            r#""components":{"parameters":{"A":{"name":"a","in":"query","x-in":"querystring","schema":{}}}}"#,
            r#""components":{"parameters":{"A":{"name":"a","in":"query","x-in":"querystring","content":{"a/b":{},"c/d":{}}}}}"#,
            r#""components":{"parameters":{"A":{"name":"a","in":"query","x-in":"querystring","content":{"a/b":{}},"schema":{}}}}"#,
            // A field that 3.2 has only for `in: query` or with a `schema`.
            r#""paths":{"/a":{"get":{"parameters":[{"name":"q","in":"query","x-in":"querystring","allowEmptyValue":true,"content":{"a/b":{}}}]}}}"#,
            r#""components":{"parameters":{"A":{"name":"a","in":"query","x-in":"querystring","style":"form","content":{"a/b":{}}}}}"#,
            // Next to a parameter in `query`, or next to another one.
            r#""paths":{"/a":{"get":{"parameters":[{"name":"a","in":"query","x-in":"querystring","content":{"a/b":{}}},{"name":"b","in":"query"}]}}}"#,
            r#""paths":{"/a":{"parameters":[{"name":"a","x-in":"querystring","content":{"a/b":{}}},{"name":"b","x-in":"querystring","content":{"a/b":{}}}]}}"#,
        ] {
            let notes = check_in_document(body, body);
            assert!(!notes.is_empty(), "{body}");
            assert!(notes.iter().all(|note| note.level == Level::Warning && note.pointer.ends_with("/x-in")), "{body}");
        }
    }

    #[test]
    fn x_in_stays_for_another_place_or_another_value() {
        let body = r#""paths":{"/a":{"parameters":[{"name":"q","in":"header","x-in":"querystring"},{"name":"r","in":"query","x-in":"body"},{"name":"s","in":7,"x-in":"querystring"}]}}"#;
        assert!(check_in_document(body, body).is_empty());
    }

    #[test]
    fn media_type_extensions_become_the_streaming_fields() {
        let notes = check_in_document(
            r#""paths":{"/a":{"get":{"responses":{"200":{"description":"ok","content":{"application/jsonl":{"x-itemSchema":{"discriminator":{"propertyName":"t","x-defaultMapping":"A"}},"x-itemEncoding":{"contentType":"application/json"}},"multipart/mixed":{"x-prefixEncoding":[{"headers":{"X-A":{"schema":{"xml":{"x-nodeType":"attribute"}}}}}]}}}}},"post":{"requestBody":{"content":{"text/event-stream":{"x-itemSchema":true}}},"responses":{}}}}"#,
            r#""paths":{"/a":{"get":{"responses":{"200":{"description":"ok","content":{"application/jsonl":{"itemSchema":{"discriminator":{"propertyName":"t","defaultMapping":"A"}},"itemEncoding":{"contentType":"application/json"}},"multipart/mixed":{"prefixEncoding":[{"headers":{"X-A":{"schema":{"xml":{"nodeType":"attribute"}}}}}]}}}}},"post":{"requestBody":{"content":{"text/event-stream":{"itemSchema":true}}},"responses":{}}}}"#,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(
            pointers,
            vec![
                "#/paths/~1a/get/responses/200/content/application~1jsonl/itemSchema",
                "#/paths/~1a/get/responses/200/content/application~1jsonl/itemEncoding",
                "#/paths/~1a/get/responses/200/content/application~1jsonl/itemSchema/discriminator/defaultMapping",
                "#/paths/~1a/get/responses/200/content/multipart~1mixed/prefixEncoding",
                "#/paths/~1a/get/responses/200/content/multipart~1mixed/prefixEncoding/0/headers/X-A/schema/xml/nodeType",
                "#/paths/~1a/post/requestBody/content/text~1event-stream/itemSchema",
            ]
        );
    }

    #[test]
    fn media_type_extensions_of_the_wrong_type_stay() {
        let body = r#""components":{"requestBodies":{"B":{"content":{"a/b":{"x-itemSchema":"no","x-prefixEncoding":{},"x-itemEncoding":[]},"c/d":{"itemSchema":{},"x-itemSchema":{}}}}}}"#;
        assert!(check_in_document(body, body).is_empty());
    }

    #[test]
    fn x_summary_becomes_the_summary_of_a_response() {
        let notes = check_in_document(
            r#""paths":{"/a":{"get":{"x-summary":"not a response","responses":{"default":{"x-summary":"Any","description":"d"}}}}},"components":{"responses":{"R":{"description":"d","x-summary":"S"},"T":{"summary":"kept","x-summary":"other"},"U":{"x-summary":1}}}"#,
            r#""paths":{"/a":{"get":{"x-summary":"not a response","responses":{"default":{"summary":"Any","description":"d"}}}}},"components":{"responses":{"R":{"description":"d","summary":"S"},"T":{"summary":"kept","x-summary":"other"},"U":{"x-summary":1}}}"#,
        );
        assert_eq!(
            notes,
            vec![
                info("#/paths/~1a/get/responses/default/summary", "x-summary", "summary"),
                info("#/components/responses/R/summary", "x-summary", "summary"),
            ]
        );
    }

    #[test]
    fn example_extensions_become_data_value_and_serialized_value() {
        let notes = check_in_document(
            r#""components":{"examples":{"E":{"x-dataValue":{"a":[1,null]},"x-serializedValue":"a=1"},"F":{"x-dataValue":null,"x-serializedValue":5}},"parameters":{"P":{"name":"p","in":"query","examples":{"one":{"x-serializedValue":"p=1"}}}},"headers":{"H":{"content":{"text/plain":{"examples":{"two":{"x-dataValue":2}}}}}}}"#,
            r#""components":{"examples":{"E":{"dataValue":{"a":[1,null]},"serializedValue":"a=1"},"F":{"dataValue":null,"x-serializedValue":5}},"parameters":{"P":{"name":"p","in":"query","examples":{"one":{"serializedValue":"p=1"}}}},"headers":{"H":{"content":{"text/plain":{"examples":{"two":{"dataValue":2}}}}}}}"#,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(
            pointers,
            vec![
                "#/components/parameters/P/examples/one/serializedValue",
                "#/components/examples/E/dataValue",
                "#/components/examples/E/serializedValue",
                "#/components/examples/F/dataValue",
                "#/components/headers/H/content/text~1plain/examples/two/dataValue",
            ]
        );
    }

    #[test]
    fn value_next_to_x_serialized_value_becomes_data_value() {
        let notes = check_in_document(
            r#""components":{"examples":{"E":{"value":{"a":1},"x-serializedValue":"a=1"},"Ext":{"value":1,"externalValue":"https://a.test/e","x-serializedValue":"a"},"Both":{"value":1,"x-dataValue":2,"x-serializedValue":"a"},"Num":{"value":1,"x-serializedValue":5}}}"#,
            r#""components":{"examples":{"E":{"dataValue":{"a":1},"serializedValue":"a=1"},"Ext":{"value":1,"externalValue":"https://a.test/e","x-serializedValue":"a"},"Both":{"value":1,"x-dataValue":2,"x-serializedValue":"a"},"Num":{"value":1,"x-serializedValue":5}}}"#,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(pointers, vec!["#/components/examples/E/dataValue", "#/components/examples/E/serializedValue"]);
    }

    #[test]
    fn media_type_x_description_and_schema_x_discriminator_come_back() {
        check_in_document(
            r##""components":{"schemas":{"D":{"type":"object","x-discriminator":{"x-defaultMapping":"#/components/schemas/D"}},"Map":{"x-discriminator":{"mapping":{"a":"#/components/schemas/D"}}},"Empty":{"x-discriminator":{}},"Bad":{"x-discriminator":{"other":1}},"Kept":{"discriminator":{"propertyName":"k"},"x-discriminator":{"propertyName":"j"}}},"requestBodies":{"B":{"content":{"application/json":{"x-description":"md","schema":{"type":"object"}},"text/plain":{"x-description":5}}}}}"##,
            r##""components":{"schemas":{"D":{"type":"object","discriminator":{"defaultMapping":"#/components/schemas/D"}},"Map":{"discriminator":{"mapping":{"a":"#/components/schemas/D"}}},"Empty":{"x-discriminator":{}},"Bad":{"x-discriminator":{"other":1}},"Kept":{"discriminator":{"propertyName":"k"},"x-discriminator":{"propertyName":"j"}}},"requestBodies":{"B":{"content":{"application/json":{"description":"md","schema":{"type":"object"}},"text/plain":{"x-description":5}}}}}"##,
        );
    }

    /// The 3.0 to 2.0 step writes `x-discriminator` with `propertyName`, and
    /// its mapping points into `#/definitions`. The down step of 3.2 never
    /// writes that form, so it stays an extension.
    #[test]
    fn x_discriminator_with_property_name_stays() {
        let schemas = r##""components":{"schemas":{"Pet":{"x-oneOf":[{"$ref":"#/components/schemas/Cat"}],"x-discriminator":{"propertyName":"kind","mapping":{"cat":"#/definitions/Cat"}}},"V":{"x-discriminator":{"propertyName":"kind"}},"Ext":{"oneOf":[{"type":"object"}],"x-discriminator":{"x-vendor":1}}}}"##;
        check_in_document(schemas, schemas);
    }

    /// A `mapping` in an extension can hold objects, and a `$ref` in them
    /// follows a move.
    #[test]
    fn references_under_an_extension_mapping_follow_the_moves() {
        check_in_document(
            r##""paths":{"/r":{"x-query":{"responses":{}},"x-codegen":{"mapping":{"search":{"$ref":"#/paths/~1r/x-query"},"name":"#/paths/~1r/x-query"},"other":{"search":{"$ref":"#/paths/~1r/x-query"}}}}}"##,
            r##""paths":{"/r":{"query":{"responses":{}},"x-codegen":{"mapping":{"search":{"$ref":"#/paths/~1r/query"},"name":"#/paths/~1r/query"},"other":{"search":{"$ref":"#/paths/~1r/query"}}}}}"##,
        );
    }

    #[test]
    fn operation_ref_and_mapping_follow_the_moves() {
        check_in_document(
            r##""paths":{"/r":{"get":{"responses":{"200":{"description":"d","links":{"q":{"operationRef":"#/paths/~1r/x-query"},"c":{"operationRef":"#/paths/~1r/x-additionalOperations/COPY"}}}}},"x-query":{"responses":{}},"x-additionalOperations":{"COPY":{"responses":{}}}}},"components":{"x-mediaTypes":{"M":{"schema":{"oneOf":[{"type":"object"}],"discriminator":{"propertyName":"k","mapping":{"a":"#/components/x-mediaTypes/M/schema/oneOf/0","b":"Name"},"defaultMapping":"#/components/x-mediaTypes/M/schema/oneOf/0"}}}}}"##,
            r##""paths":{"/r":{"get":{"responses":{"200":{"description":"d","links":{"q":{"operationRef":"#/paths/~1r/query"},"c":{"operationRef":"#/paths/~1r/additionalOperations/COPY"}}}}},"query":{"responses":{}},"additionalOperations":{"COPY":{"responses":{}}}}},"components":{"mediaTypes":{"M":{"schema":{"oneOf":[{"type":"object"}],"discriminator":{"propertyName":"k","mapping":{"a":"#/components/mediaTypes/M/schema/oneOf/0","b":"Name"},"defaultMapping":"#/components/mediaTypes/M/schema/oneOf/0"}}}}}"##,
        );
    }

    /// A 3.2 document with each field that the 3.2 to 3.1 step keeps as an
    /// extension, and the references into the places that move, comes back
    /// from 3.1 as it was.
    #[test]
    fn round_trip_through_3_1_gives_the_document_back() {
        let source = r##"{"openapi":"3.2.0","info":{"title":"t","version":"1"},
            "paths":{"/r":{
              "get":{"responses":{"200":{"description":"d",
                "links":{"q":{"operationRef":"#/paths/~1r/query"},"c":{"operationRef":"#/paths/~1r/additionalOperations/COPY"}},
                "content":{"application/json":{"description":"md","schema":{"type":"object"},
                  "examples":{"e":{"dataValue":{"a":1},"serializedValue":"a=1"}}}}}}},
              "query":{"responses":{"200":{"description":"d"}}},
              "additionalOperations":{"COPY":{"responses":{"200":{"description":"d"}}}}}},
            "components":{
              "schemas":{"D":{"type":"object","discriminator":{"defaultMapping":"#/components/schemas/D"}},
                "Map":{"oneOf":[{"type":"object"}],"discriminator":{"mapping":{"a":"#/components/mediaTypes/M/schema/oneOf/0"}}}},
              "mediaTypes":{"M":{"schema":{"oneOf":[{"type":"object"}],
                "discriminator":{"propertyName":"k","mapping":{"a":"#/components/mediaTypes/M/schema/oneOf/0"}}}}}}}"##;
        let mut document = parse(source);
        let mut notes = Vec::new();
        crate::steps::v3_2_to_v3_1::convert(&mut document, &mut notes);
        assert!(document.to_json(0).contains("x-discriminator"));
        convert(&mut document, &mut notes);
        assert_eq!(document.to_json(0), parse(source).to_json(0));
    }

    #[test]
    fn schema_extensions_are_found_in_every_subschema() {
        let notes = check_in_document(
            r##""components":{"schemas":{"A":{"discriminator":{"propertyName":"t","x-defaultMapping":"B"},"xml":{"x-nodeType":"element"},"properties":{"x-p":{"xml":{"x-nodeType":"text"}}},"items":{"allOf":[{"$ref":"#/components/schemas/B","xml":{"x-nodeType":"cdata"}}]},"$defs":{"D":{"not":{"discriminator":{"x-defaultMapping":"C"}}}},"additionalProperties":false}}}"##,
            r##""components":{"schemas":{"A":{"discriminator":{"propertyName":"t","defaultMapping":"B"},"xml":{"nodeType":"element"},"properties":{"x-p":{"xml":{"nodeType":"text"}}},"items":{"allOf":[{"$ref":"#/components/schemas/B","xml":{"nodeType":"cdata"}}]},"$defs":{"D":{"not":{"discriminator":{"defaultMapping":"C"}}}},"additionalProperties":false}}}"##,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(
            pointers,
            vec![
                "#/components/schemas/A/discriminator/defaultMapping",
                "#/components/schemas/A/xml/nodeType",
                "#/components/schemas/A/items/allOf/0/xml/nodeType",
                "#/components/schemas/A/properties/x-p/xml/nodeType",
                "#/components/schemas/A/$defs/D/not/discriminator/defaultMapping",
            ]
        );
    }

    #[test]
    fn values_of_a_schema_that_are_data_are_not_changed() {
        let body = r#""components":{"schemas":{"A":{"default":{"xml":{"x-nodeType":"a"}},"example":{"discriminator":{"x-defaultMapping":"a"}},"examples":[{"xml":{"x-nodeType":"a"}}],"const":{"xml":{"x-nodeType":"a"}},"enum":[{"xml":{"x-nodeType":"a"}}],"xml":{"x-nodeType":3,"nodeType":"x"},"discriminator":{"x-defaultMapping":["a"]}}}}"#;
        assert!(check_in_document(body, body).is_empty());
    }

    #[test]
    fn security_scheme_extensions_become_the_3_2_fields() {
        let notes = check_in_document(
            r#""components":{"securitySchemes":{"o":{"type":"oauth2","x-deprecated":true,"x-oauth2MetadataUrl":"https://a.test/meta","flows":{"x-deviceAuthorization":{"deviceAuthorizationUrl":"https://a.test/d","tokenUrl":"https://a.test/t","scopes":{}}}},"k":{"type":"apiKey","x-deprecated":"yes","flows":{"deviceAuthorization":{},"x-deviceAuthorization":{}}}}}"#,
            r#""components":{"securitySchemes":{"o":{"type":"oauth2","deprecated":true,"oauth2MetadataUrl":"https://a.test/meta","flows":{"deviceAuthorization":{"deviceAuthorizationUrl":"https://a.test/d","tokenUrl":"https://a.test/t","scopes":{}}}},"k":{"type":"apiKey","x-deprecated":"yes","flows":{"deviceAuthorization":{},"x-deviceAuthorization":{}}}}}"#,
        );
        assert_eq!(
            notes,
            vec![
                info("#/components/securitySchemes/o/deprecated", "x-deprecated", "deprecated"),
                info("#/components/securitySchemes/o/oauth2MetadataUrl", "x-oauth2MetadataUrl", "oauth2MetadataUrl"),
                info("#/components/securitySchemes/o/flows/deviceAuthorization", "x-deviceAuthorization", "deviceAuthorization"),
            ]
        );
    }

    #[test]
    fn x_name_becomes_the_name_of_a_server_everywhere_a_server_can_be() {
        let notes = check_in_document(
            r#""x-name":"root","servers":[{"url":"/","x-name":"main"},{"url":"/b","name":"b","x-name":"other"}],"paths":{"/a":{"servers":[{"url":"/p","x-name":"path"}],"get":{"servers":[{"url":"/o","x-name":"operation"}],"responses":{"200":{"description":"d","links":{"next":{"server":{"url":"/l","x-name":"link"}}}}}}}},"components":{"links":{"L":{"server":{"url":"/c","x-name":"component"}}}}"#,
            r#""x-name":"root","servers":[{"url":"/","name":"main"},{"url":"/b","name":"b","x-name":"other"}],"paths":{"/a":{"servers":[{"url":"/p","name":"path"}],"get":{"servers":[{"url":"/o","name":"operation"}],"responses":{"200":{"description":"d","links":{"next":{"server":{"url":"/l","name":"link"}}}}}}}},"components":{"links":{"L":{"server":{"url":"/c","name":"component"}}}}"#,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(
            pointers,
            vec![
                "#/servers/0/name",
                "#/paths/~1a/servers/0/name",
                "#/paths/~1a/get/responses/200/links/next/server/name",
                "#/paths/~1a/get/servers/0/name",
                "#/components/links/L/server/name",
            ]
        );
    }

    #[test]
    fn tag_extensions_become_parent_kind_and_summary() {
        let notes = check_in_document(
            r#""tags":[{"name":"a","x-displayName":"A","x-parent":"b","x-kind":"audience"},{"name":"b","summary":"B","x-displayName":"Bee"},{"name":"c","x-displayName":3,"x-parent":null}]"#,
            r#""tags":[{"name":"a","summary":"A","parent":"b","kind":"audience"},{"name":"b","summary":"B","x-displayName":"Bee"},{"name":"c","x-displayName":3,"x-parent":null}]"#,
        );
        assert_eq!(
            notes,
            vec![
                info("#/tags/0/kind", "x-kind", "kind"),
                info("#/tags/0/summary", "x-displayName", "summary"),
                info("#/tags/0/parent", "x-parent", "parent"),
            ]
        );
    }

    #[test]
    fn x_parent_stays_when_the_parent_is_not_a_tag_or_makes_a_circle() {
        // `parent` must name a tag of the document, and parents must not
        // make a circle. The first `x-parent` of a circle moves, and the one
        // that would close the circle stays.
        let notes = check_in_document(
            r#""tags":[{"name":"a","x-parent":"missing"},{"name":"b","x-parent":"c"},{"name":"c","x-parent":"b"},{"name":"d","x-parent":"d"}]"#,
            r#""tags":[{"name":"a","x-parent":"missing"},{"name":"b","parent":"c"},{"name":"c","x-parent":"b"},{"name":"d","x-parent":"d"}]"#,
        );
        assert_eq!(notes, vec![info("#/tags/1/parent", "x-parent", "parent")]);
    }

    #[test]
    fn tag_groups_become_parents() {
        let notes = check_in_document(
            r#""tags":[{"name":"pets"},{"name":"store","description":"Store"}],"x-tagGroups":[{"name":"Shop","tags":["pets","store"]},{"name":"Admin","tags":["users"]}],"paths":{}"#,
            r#""tags":[{"name":"pets","parent":"Shop"},{"name":"store","description":"Store","parent":"Shop"},{"name":"Shop","kind":"nav"},{"name":"Admin","kind":"nav"},{"name":"users","parent":"Admin"}],"paths":{}"#,
        );
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].level, Level::Info);
        assert_eq!(notes[0].pointer, "#/tags");
    }

    #[test]
    fn tag_groups_make_the_tags_when_there_are_none() {
        let notes = check_in_document(
            r#""info":{},"x-tagGroups":[{"name":"G","tags":["a"]},{"name":"Empty"}],"paths":{}"#,
            r#""info":{},"tags":[{"name":"G","kind":"nav"},{"name":"a","parent":"G"},{"name":"Empty","kind":"nav"}],"paths":{}"#,
        );
        assert_eq!(notes.len(), 1);
    }

    #[test]
    fn a_group_with_the_name_of_a_tag_uses_that_tag() {
        let notes = check_in_document(
            r#""tags":[{"name":"Pets","description":"d"},{"name":"Food"}],"x-tagGroups":[{"name":"Pets","tags":["Pets","Food"]}]"#,
            r#""tags":[{"name":"Pets","description":"d"},{"name":"Food","parent":"Pets"}]"#,
        );
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].level, Level::Info);
    }

    #[test]
    fn a_tag_with_a_parent_keeps_it_and_the_lost_group_is_a_warning() {
        let notes = check_in_document(
            r#""tags":[{"name":"a","x-parent":"P"},{"name":"P"},{"name":"b","parent":"G"}],"x-tagGroups":[{"name":"G","tags":["a","b"]},{"name":"H","tags":["b"]}]"#,
            r#""tags":[{"name":"a","parent":"P"},{"name":"P"},{"name":"b","parent":"G"},{"name":"G","kind":"nav"},{"name":"H","kind":"nav"}]"#,
        );
        assert_eq!(notes.len(), 4);
        assert_eq!(notes[0], info("#/tags/0/parent", "x-parent", "parent"));
        assert_eq!((notes[1].level, notes[1].pointer.as_str()), (Level::Warning, "#/tags/0"));
        assert!(notes[1].message.contains("`a`") && notes[1].message.contains("`G`"));
        assert_eq!((notes[2].level, notes[2].pointer.as_str()), (Level::Warning, "#/tags/2"));
        assert!(notes[2].message.contains("`H`"));
        assert_eq!((notes[3].level, notes[3].pointer.as_str()), (Level::Info, "#/tags"));
    }

    #[test]
    fn tag_groups_never_make_a_circle_of_parents() {
        // `G` is a child of `a`, so `a` cannot be a child of `G`. The two
        // groups that list each other give a parent only one way.
        let notes = check_in_document(
            r#""tags":[{"name":"G","parent":"a"},{"name":"a"}],"x-tagGroups":[{"name":"G","tags":["a"]},{"name":"X","tags":["Y"]},{"name":"Y","tags":["X"]}]"#,
            r#""tags":[{"name":"G","parent":"a"},{"name":"a"},{"name":"X","kind":"nav"},{"name":"Y","parent":"X"}]"#,
        );
        let warnings: Vec<&str> =
            notes.iter().filter(|note| note.level == Level::Warning).map(|note| note.pointer.as_str()).collect();
        assert_eq!(warnings, vec!["#/tags/1", "#/tags/2"]);
    }

    #[test]
    fn a_circle_of_parents_in_the_source_does_not_hang() {
        let notes = check_in_document(
            r#""tags":[{"name":"a","parent":"b"},{"name":"b","parent":"a"},{"name":"c"}],"x-tagGroups":[{"name":"a","tags":["c"]}]"#,
            r#""tags":[{"name":"a","parent":"b"},{"name":"b","parent":"a"},{"name":"c","parent":"a"}]"#,
        );
        assert_eq!(notes.len(), 1);
    }

    #[test]
    fn tag_groups_of_another_shape_stay() {
        for body in [
            r#""x-tagGroups":{"name":"G"}"#,
            r#""x-tagGroups":[{"name":"G","tags":["a"]},"H"]"#,
            r#""x-tagGroups":[{"tags":["a"]}]"#,
            r#""x-tagGroups":[{"name":"G","tags":"a"}]"#,
            r#""x-tagGroups":[{"name":"G","tags":["a",1]}]"#,
            r#""x-tagGroups":[{"name":"G","tags":["a"],"x-icon":"i"}]"#,
            r#""tags":{"a":{}},"x-tagGroups":[{"name":"G","tags":["a"]}]"#,
        ] {
            assert!(check_in_document(body, body).is_empty(), "{body}");
        }
    }

    #[test]
    fn refs_do_not_change_and_reference_objects_are_left() {
        let body = r##""paths":{"/a":{"$ref":"#/components/pathItems/P","get":{"parameters":[{"$ref":"#/components/parameters/Q","x-in":"querystring"}],"requestBody":{"$ref":"#/components/requestBodies/B"},"responses":{"200":{"$ref":"#/components/responses/R","x-summary":"s"},"201":{"description":"d","content":{"a/b":{"schema":{"$ref":"#/components/schemas/S"},"examples":{"e":{"$ref":"#/components/examples/E","x-dataValue":1}}}},"headers":{"H":{"$ref":"#/components/headers/H"}},"links":{"L":{"$ref":"#/components/links/L"}}}},"callbacks":{"c":{"$ref":"#/components/callbacks/C"}}}}},"components":{"schemas":{"S":{"$ref":"other.json#/definitions/S"}},"securitySchemes":{"s":{"$ref":"#/components/securitySchemes/t","x-deprecated":true}}}"##;
        assert!(check_in_document(body, body).is_empty());
    }

    #[test]
    fn wrong_types_are_left_as_they_are() {
        for body in [
            r#""paths":[{"x-query":{}}]"#,
            r#""paths":{"/a":"x","/b":{"get":[],"parameters":{"x-in":"querystring"},"servers":{"x-name":"n"},"additionalOperations":[{"x-summary":"s"}]},"/c":{"get":{"responses":[{"x-summary":"s"}],"requestBody":7,"parameters":[1,null,[]],"callbacks":[]}}}"#,
            r#""components":[],"servers":{"x-name":"n"},"tags":[1,"a",null],"webhooks":null"#,
            r#""components":{"schemas":{"A":{"properties":[{"xml":{"x-nodeType":"a"}}],"allOf":{"xml":{"x-nodeType":"a"}},"xml":"x","discriminator":[]},"B":true,"C":7},"securitySchemes":{"s":{"flows":["x-deviceAuthorization"]},"t":[]},"examples":{"E":"x"},"responses":{"R":{"content":[],"headers":"h","links":3}}}"#,
        ] {
            assert!(check_in_document(body, body).is_empty(), "{body}");
        }
    }

    #[test]
    fn a_document_that_is_not_an_object_does_not_change() {
        for source in ["[1,2]", "\"text\"", "null", "7"] {
            let (output, notes) = run(source);
            assert_eq!(output, source);
            assert!(notes.is_empty());
        }
    }

    #[test]
    fn a_swagger_field_is_replaced() {
        check(r#"{"info":{},"swagger":"2.0"}"#, r#"{"openapi":"3.2.0","info":{}}"#);
    }

    #[test]
    fn a_very_deep_schema_does_not_use_up_the_stack() {
        let mut schema = parse(r#"{"xml":{"x-nodeType":"text"}}"#);
        for _ in 0..3000 {
            schema = util::object(vec![("not", schema)]);
        }
        let mut document = util::object(vec![
            ("openapi", util::string("3.1.0")),
            ("components", util::object(vec![("schemas", util::object(vec![("A", schema)]))])),
        ]);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);
        // The walk stops before the deepest schema, which is left as it is.
        assert!(notes.is_empty());
        assert_eq!(Version::of(&document), Some(Version::V3_2));

        // A deep value drops by recursion. Take it apart level by level.
        let mut rest = document;
        while let Value::Object(mut members) = rest {
            let Some((_, last)) = members.pop() else { break };
            rest = last;
        }
    }

    #[test]
    fn a_schema_at_the_depth_a_document_can_have_is_converted() {
        let mut schema = parse(r#"{"xml":{"x-nodeType":"text"}}"#);
        for _ in 0..500 {
            schema = util::object(vec![("items", schema)]);
        }
        let mut document = util::object(vec![
            ("openapi", util::string("3.1.0")),
            ("components", util::object(vec![("schemas", util::object(vec![("A", schema)]))])),
        ]);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);
        assert_eq!(notes.len(), 1);
        assert!(notes[0].pointer.ends_with("/items/xml/nodeType"));
    }

    #[test]
    fn it_is_the_inverse_of_what_the_step_down_writes() {
        // Each extension name that the 3.2 to 3.1 step writes, in one document.
        let notes = check_in_document(
            r#""x-self":"https://a.test/api","servers":[{"url":"/","x-name":"main"}],"tags":[{"name":"a","x-displayName":"A","x-parent":"b","x-kind":"nav"},{"name":"b"}],"paths":{"/a":{"x-query":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"application/x-www-form-urlencoded":{"schema":{"type":"object"}}}}],"responses":{"200":{"description":"ok","x-summary":"OK","content":{"application/jsonl":{"x-itemSchema":{"type":"object","discriminator":{"propertyName":"t","x-defaultMapping":"A"},"xml":{"x-nodeType":"element"}},"x-itemEncoding":{},"x-prefixEncoding":[],"examples":{"e":{"x-dataValue":{"t":"A"},"x-serializedValue":"{\"t\":\"A\"}"}}}}}}},"x-additionalOperations":{"PURGE":{"responses":{}}}}},"components":{"securitySchemes":{"o":{"type":"oauth2","x-deprecated":false,"x-oauth2MetadataUrl":"https://a.test/m","flows":{"x-deviceAuthorization":{"deviceAuthorizationUrl":"https://a.test/d","tokenUrl":"https://a.test/t","scopes":{}}}}}}"#,
            r#""$self":"https://a.test/api","servers":[{"url":"/","name":"main"}],"tags":[{"name":"a","summary":"A","parent":"b","kind":"nav"},{"name":"b"}],"paths":{"/a":{"query":{"parameters":[{"name":"q","in":"querystring","content":{"application/x-www-form-urlencoded":{"schema":{"type":"object"}}}}],"responses":{"200":{"description":"ok","summary":"OK","content":{"application/jsonl":{"itemSchema":{"type":"object","discriminator":{"propertyName":"t","defaultMapping":"A"},"xml":{"nodeType":"element"}},"itemEncoding":{},"prefixEncoding":[],"examples":{"e":{"dataValue":{"t":"A"},"serializedValue":"{\"t\":\"A\"}"}}}}}}},"additionalOperations":{"PURGE":{"responses":{}}}}},"components":{"securitySchemes":{"o":{"type":"oauth2","deprecated":false,"oauth2MetadataUrl":"https://a.test/m","flows":{"deviceAuthorization":{"deviceAuthorizationUrl":"https://a.test/d","tokenUrl":"https://a.test/t","scopes":{}}}}}}"#,
        );
        assert_eq!(notes.len(), 19);
        assert!(notes.iter().all(|note| note.level == Level::Info));
    }
}
