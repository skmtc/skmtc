//! OpenAPI 3.1 to 3.2.
//!
//! 3.2 can say all that 3.1 says, so a valid 3.1 document is a valid 3.2
//! document when the `openapi` field says 3.2. This step sets the version
//! and then moves known `x-` extensions to the 3.2 fields that replace them:
//!
//! - the extensions that the 3.2 to 3.1 step writes for the 3.2 fields that
//!   3.1 does not have (`x-query`, `x-self`, `x-itemSchema` and so on), so a
//!   document that went down to 3.1 comes back as it was;
//! - `x-tagGroups` and `x-displayName` of Redoc, which 3.2 says with the tag
//!   fields `parent`, `kind` and `summary`.
//!
//! An extension moves only in the object that has the 3.2 field (`x-name`
//! only in a Server Object, for example), only when its value has the type
//! of that field, and only when the 3.2 field is not there. Nothing else
//! changes.
//!
//! The 3.2 to 3.1 step also moves two kinds of components out of the way:
//! the parameters with `in: querystring` (to `x-querystring-parameters`) and
//! `components.mediaTypes` (to `x-mediaTypes`). This step moves them back,
//! and a `$ref` to an entry that moved back points to the new place.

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

    let mut walker = Walker {
        notes,
        pointer: String::from("#"),
        querystring: HashSet::new(),
        media_types: HashSet::new(),
        querystring_fits: true,
    };
    walker.document(document);
}

/// Where the 3.2 to 3.1 step keeps the parameters with `in: querystring`: a
/// list in an operation or a path item, and a map in the components.
const QUERYSTRING_PARAMETERS: &str = "x-querystring-parameters";
const QUERYSTRING_REFS: &str = "#/components/x-querystring-parameters/";
const PARAMETER_REFS: &str = "#/components/parameters/";

/// Where the 3.2 to 3.1 step keeps `components.mediaTypes`.
const X_MEDIA_TYPES: &str = "x-mediaTypes";
const X_MEDIA_TYPE_REFS: &str = "#/components/x-mediaTypes/";
const MEDIA_TYPE_REFS: &str = "#/components/mediaTypes/";

/// A function that visits one value. The number is the depth of the value in
/// the document.
type Visit<'n> = fn(&mut Walker<'n>, &mut Value, usize);

/// Goes through the document by the structure of OpenAPI, so that each
/// extension is looked for only in the objects that can have the 3.2 field.
struct Walker<'n> {
    notes: &'n mut Vec<Note>,
    /// The JSON pointer of the value that is visited now.
    pointer: String,
    /// The names of the entries that moved from
    /// `components.x-querystring-parameters` back to `components.parameters`.
    querystring: HashSet<String>,
    /// The names of the entries that moved from `components.x-mediaTypes`
    /// back to `components.mediaTypes`.
    media_types: HashSet<String>,
    /// Whether the parameter list that is visited now can take a parameter
    /// with `in: querystring`. 3.2 allows at most one such parameter in a
    /// list, and none next to a parameter with `in: query`.
    querystring_fits: bool,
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

/// The keys of a schema that hold one schema.
const SCHEMA_KEYS: [&str; 13] = [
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
    "itemSchema",
];

/// The keys of a schema that hold a list of schemas. `items` was a list in
/// old JSON Schema, so it is in the two lists.
const SCHEMA_LIST_KEYS: [&str; 5] = ["allOf", "anyOf", "oneOf", "prefixItems", "items"];

/// For a `$ref` of `value` that points to an entry of the component map
/// `from`: points it to the same entry of the map `to`, when that entry is
/// one of `moved`. A reference to an entry that did not move stays right.
fn follow_moved(value: &mut Value, from: &str, to: &str, moved: &HashSet<String>) {
    let Some(tail) = util::str_at(value, "$ref").and_then(|reference| reference.strip_prefix(from)) else {
        return;
    };
    if tail.is_empty() || tail.contains('/') || !moved.contains(&tail.replace("~1", "/").replace("~0", "~")) {
        return;
    }
    let reference = format!("{to}{tail}");
    util::set(value, "$ref", util::string(&reference));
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

/// Whether a parameter with `x-in: querystring` could have `in: querystring`
/// in this list of parameters: it is the only one, and no other parameter
/// of the list is in `query`. A reference is not followed.
fn list_fits_querystring(owner: &Value) -> bool {
    let Some(Value::Array(items)) = owner.get("parameters") else {
        return true;
    };
    let is_candidate =
        |item: &Value| util::str_at(item, "x-in") == Some("querystring") || util::str_at(item, "in") == Some("querystring");
    let candidates = items.iter().filter(|item| is_candidate(item)).count();
    let queries = items.iter().filter(|item| !is_candidate(item) && util::str_at(item, "in") == Some("query")).count();
    candidates <= 1 && queries == 0
}

/// 3.2 says a parameter with `in: querystring` has `content` with exactly
/// one media type, and no `schema`.
fn has_querystring_shape(parameter: &Value) -> bool {
    parameter.get("schema").is_none() && matches!(parameter.get("content"), Some(Value::Object(entries)) if entries.len() == 1)
}

/// 3.2 has no entry of `additionalOperations` for a method that a fixed field
/// of the Path Item holds, such as `POST`.
fn fits_additional_operations(value: &Value) -> bool {
    util::members(value).is_some_and(|members| {
        members.iter().all(|(method, _)| {
            !util::METHODS.iter().chain(["query"].iter()).any(|fixed| method.eq_ignore_ascii_case(fixed))
        })
    })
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
        self.notes.push(Note::info(
            util::child_pointer(&self.pointer, to),
            format!("The extension `{from}` is now the 3.2 field `{to}`."),
        ));
        true
    }

    /// Moves the entries of the component map `from` back to the map `to`,
    /// and returns their names. An entry whose name `to` has already stays,
    /// and so does one that is not an object. Nothing moves when `from` or
    /// `to` is not an object.
    fn restore_components(&mut self, components: &mut Value, from: &str, to: &str) -> HashSet<String> {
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
            if is_object(&value) && taken.insert(name.to_string()) {
                names.insert(name.to_string());
                moved.push((name, value));
            } else {
                kept.push((name, value));
            }
        }
        let none_kept = kept.is_empty();
        *entries = kept;
        if moved.is_empty() {
            return names;
        }

        let count = moved.len();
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
    /// operation or a path item back at the end of its `parameters`. All is
    /// left as it is when an item is not such a parameter.
    fn restore_querystring(&mut self, owner: &mut Value) {
        let Some(Value::Array(items)) = owner.get(QUERYSTRING_PARAMETERS) else {
            return;
        };
        if items.is_empty() || !items.iter().all(is_querystring_parameter) {
            return;
        }
        match owner.get("parameters") {
            None => {
                util::rename(owner, QUERYSTRING_PARAMETERS, "parameters");
            }
            Some(Value::Array(_)) => {
                let Some(Value::Array(moved)) = util::remove(owner, QUERYSTRING_PARAMETERS) else {
                    return;
                };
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
        self.upgrade(root, "x-self", "$self", is_string);
        // The components move back before the walk, so that the walk knows
        // which references to point to the new place.
        if let Some(components) = util::get_mut(root, "components") {
            self.querystring = self.restore_components(components, QUERYSTRING_PARAMETERS, "parameters");
            self.media_types = self.restore_components(components, X_MEDIA_TYPES, "mediaTypes");
        }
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
        // A component parameter is in no list, so only its own shape counts.
        self.querystring_fits = true;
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
        self.upgrade(path_item, "x-query", "query", is_object);
        self.upgrade(path_item, "x-additionalOperations", "additionalOperations", fits_additional_operations);
        self.restore_querystring(path_item);
        self.querystring_fits = list_fits_querystring(path_item);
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
        self.querystring_fits = list_fits_querystring(operation);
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
        if is_reference(parameter) {
            follow_moved(parameter, QUERYSTRING_REFS, PARAMETER_REFS, &self.querystring);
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
        // A parameter that 3.2 would not allow in `querystring` keeps the
        // extension, so the document stays valid.
        if util::str_at(parameter, "x-in") != Some("querystring")
            || !self.querystring_fits
            || !has_querystring_shape(parameter)
        {
            return;
        }
        match parameter.get("in") {
            None => {
                util::rename(parameter, "x-in", "in");
            }
            Some(Value::String(place)) if &**place == "query" || &**place == "querystring" => {
                util::remove(parameter, "x-in");
                util::set(parameter, "in", util::string("querystring"));
            }
            // The parameter has another place, and that must not change.
            Some(_) => return,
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
        if is_reference(media_type) {
            follow_moved(media_type, X_MEDIA_TYPE_REFS, MEDIA_TYPE_REFS, &self.media_types);
            return;
        }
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
            self.upgrade(encoding, "x-encoding", "encoding", is_object);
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
        self.upgrade(parent, "x-prefixEncoding", "prefixEncoding", is_array);
        self.upgrade(parent, "x-itemEncoding", "itemEncoding", is_object);
    }

    /// 3.2 does not allow `dataValue` next to `value`, nor `serializedValue`
    /// next to `value` or `externalValue`. In those cases the extension stays.
    fn example(&mut self, example: &mut Value, _depth: usize) {
        if is_reference(example) {
            return;
        }
        if example.get("value").is_some() {
            return;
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
        self.upgrade(scheme, "x-oauth2MetadataUrl", "oauth2MetadataUrl", is_string);
        self.at(scheme, "flows", depth, |walker, flows, _| {
            walker.upgrade(flows, "x-deviceAuthorization", "deviceAuthorization", is_object);
        });
    }

    /// A schema can have a `$ref` and other keywords in 3.1, so a schema
    /// with a `$ref` is visited as any other.
    fn schema(&mut self, schema: &mut Value, depth: usize) {
        if !is_object(schema) {
            return;
        }
        self.at(schema, "discriminator", depth, |walker, discriminator, _| {
            walker.upgrade(discriminator, "x-defaultMapping", "defaultMapping", is_string);
        });
        self.at(schema, "xml", depth, |walker, xml, _| {
            walker.upgrade(xml, "x-nodeType", "nodeType", is_string);
        });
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
            r##""paths":{"/a":{"x-querystring-parameters":[{"name":"q","in":"querystring","content":{"a/b":{"x-itemSchema":{}}}}],"get":{"parameters":[{"name":"h","in":"header"}],"responses":{},"x-querystring-parameters":[{"$ref":"#/components/x-querystring-parameters/Q"}]}}},"components":{"x-querystring-parameters":{"Q":{"name":"q","in":"querystring","content":{}},"R":{"$ref":"#/components/x-querystring-parameters/Q"}}}"##,
            r##""paths":{"/a":{"parameters":[{"name":"q","in":"querystring","content":{"a/b":{"itemSchema":{}}}}],"get":{"parameters":[{"name":"h","in":"header"},{"$ref":"#/components/parameters/Q"}],"responses":{}}}},"components":{"parameters":{"Q":{"name":"q","in":"querystring","content":{}},"R":{"$ref":"#/components/parameters/Q"}}}"##,
        );
        let pointers: Vec<(Level, &str)> = notes.iter().map(|note| (note.level, note.pointer.as_str())).collect();
        assert_eq!(
            pointers,
            vec![
                (Level::Info, "#/components/parameters"),
                (Level::Info, "#/paths/~1a/parameters"),
                (Level::Info, "#/paths/~1a/parameters/0/content/a~1b/itemSchema"),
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
            r#""paths":{"/a":{"get":{"parameters":{"a":1},"x-querystring-parameters":[{"name":"q","in":"querystring"}]}}}"#,
            r#""components":{"x-querystring-parameters":[{"name":"q","in":"querystring"}]}"#,
            r#""components":{"parameters":[],"x-querystring-parameters":{"Q":{"name":"q","in":"querystring"}}}"#,
            r#""components":{"x-querystring-parameters":{"Q":"q","R":null},"x-mediaTypes":{"M":[]}}"#,
        ] {
            assert!(check_in_document(body, body).is_empty(), "{body}");
        }
    }

    #[test]
    fn a_component_whose_name_is_taken_stays_and_so_do_the_references_to_it() {
        let notes = check_in_document(
            r##""paths":{"/a":{"get":{"x-querystring-parameters":[{"$ref":"#/components/x-querystring-parameters/Q"},{"$ref":"#/components/x-querystring-parameters/a~1b"}]}}},"components":{"x-querystring-parameters":{"Q":{"name":"q","in":"querystring"},"a/b":{"name":"r","in":"querystring"}},"parameters":{"Q":{"name":"q","in":"query"}},"x-mediaTypes":{"M":{"x-itemSchema":{}},"N":{"$ref":"#/components/x-mediaTypes/M"},"O":{}},"mediaTypes":{"M":{}}}"##,
            r##""paths":{"/a":{"get":{"parameters":[{"$ref":"#/components/x-querystring-parameters/Q"},{"$ref":"#/components/parameters/a~1b"}]}}},"components":{"x-querystring-parameters":{"Q":{"name":"q","in":"querystring"}},"parameters":{"Q":{"name":"q","in":"query"},"a/b":{"name":"r","in":"querystring"}},"x-mediaTypes":{"M":{"x-itemSchema":{}}},"mediaTypes":{"M":{},"N":{"$ref":"#/components/x-mediaTypes/M"},"O":{}}}"##,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(pointers, vec!["#/components/parameters", "#/components/mediaTypes", "#/paths/~1a/get/parameters"]);
        assert!(notes.iter().all(|note| note.level == Level::Info));
    }

    #[test]
    fn media_type_components_go_back_and_references_follow() {
        let notes = check_in_document(
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"","content":{"a/b":{"$ref":"#/components/x-mediaTypes/M"},"c/d":{"$ref":"#/components/x-mediaTypes/Gone"},"e/f":{"$ref":"#/components/x-mediaTypes/M/schema"}}}}}}},"components":{"schemas":{},"x-mediaTypes":{"M":{"x-itemSchema":{"type":"object"}},"N":{"$ref":"#/components/x-mediaTypes/M"}},"x-other":{"$ref":"#/components/x-mediaTypes/M"}}"##,
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"","content":{"a/b":{"$ref":"#/components/mediaTypes/M"},"c/d":{"$ref":"#/components/x-mediaTypes/Gone"},"e/f":{"$ref":"#/components/x-mediaTypes/M/schema"}}}}}}},"components":{"schemas":{},"mediaTypes":{"M":{"itemSchema":{"type":"object"}},"N":{"$ref":"#/components/mediaTypes/M"}},"x-other":{"$ref":"#/components/x-mediaTypes/M"}}"##,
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
        let source = r##"{"openapi":"3.1.0","x-self":"https://a.test","tags":[{"name":"a","x-displayName":"A"}],"x-tagGroups":[{"name":"G","tags":["a"]}],"paths":{"/a":{"x-query":{"x-querystring-parameters":[{"$ref":"#/components/x-querystring-parameters/Q"}],"responses":{"200":{"x-summary":"s"}}}}},"components":{"x-querystring-parameters":{"Q":{"name":"q","in":"querystring"}},"x-mediaTypes":{"M":{"x-itemSchema":true}}}}"##;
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
        let source = r##"{"openapi":"3.2.0","$self":"https://a.test/api","info":{"title":"T","version":"1"},"servers":[{"url":"/","name":"main"}],"tags":[{"name":"a","summary":"A","parent":"b","kind":"nav"},{"name":"b","x-displayName":"Bee","summary":"B"}],"paths":{"/a":{"parameters":[{"name":"h","in":"header","schema":{"type":"string"}},{"$ref":"#/components/parameters/Q"}],"get":{"parameters":[{"name":"c","in":"cookie","style":"cookie","schema":{"type":"string"}}],"responses":{"200":{"description":"ok","summary":"OK","content":{"application/jsonl":{"itemSchema":{"type":"object","discriminator":{"propertyName":"t","defaultMapping":"A"},"properties":{"t":{"type":"string","xml":{"nodeType":"cdata"}}}},"itemEncoding":{"contentType":"application/json","encoding":{"p":{"prefixEncoding":[{}]}}}},"multipart/mixed":{"prefixEncoding":[{"itemEncoding":{}}],"examples":{"e":{"externalValue":"https://a.test/e","dataValue":{"a":1}},"f":{"serializedValue":"a=1"}}}}}},"callbacks":{"x-cb":{"{$url}":{"query":{"responses":{"200":{"description":"d","summary":"S"}}}}}}},"query":{"responses":{"200":{"description":"ok"}},"parameters":[{"name":"q","in":"querystring","content":{"application/x-www-form-urlencoded":{"schema":{"type":"object"}}}}]},"additionalOperations":{"PURGE":{"responses":{"204":{"description":"gone"}}}}}},"components":{"parameters":{"P":{"name":"p","in":"path","required":true,"schema":{"type":"string"}},"Q":{"name":"q","in":"querystring","content":{"application/x-www-form-urlencoded":{"schema":{"type":"object"}}}}},"securitySchemes":{"o":{"type":"oauth2","deprecated":true,"oauth2MetadataUrl":"https://a.test/m","flows":{"deviceAuthorization":{"deviceAuthorizationUrl":"https://a.test/d","tokenUrl":"https://a.test/t","scopes":{}}}}},"mediaTypes":{"M":{"itemSchema":{"type":"string"}},"N":{"$ref":"#/components/mediaTypes/M"}}}}"##;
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
        let notes = check_in_document(
            r#""paths":{"/a":{"parameters":[{"name":"q","in":"query","x-in":"querystring","content":{"a/b":{}}}],"get":{"parameters":[{"name":"r","x-in":"querystring","content":{"a/b":{}}},{"name":"h","in":"header"}]},"put":{"parameters":[{"name":"s","in":"querystring","x-in":"querystring","content":{"a/b":{}}}]}}},"components":{"parameters":{"Q":{"name":"q","x-in":"querystring","in":"query","content":{"a/b":{}}}}}"#,
            r#""paths":{"/a":{"parameters":[{"name":"q","in":"querystring","content":{"a/b":{}}}],"get":{"parameters":[{"name":"r","in":"querystring","content":{"a/b":{}}},{"name":"h","in":"header"}]},"put":{"parameters":[{"name":"s","in":"querystring","content":{"a/b":{}}}]}}},"components":{"parameters":{"Q":{"name":"q","in":"querystring","content":{"a/b":{}}}}}"#,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(
            pointers,
            vec![
                "#/paths/~1a/parameters/0/in",
                "#/paths/~1a/get/parameters/0/in",
                "#/paths/~1a/put/parameters/0/in",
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
            // Next to a parameter in `query`, or next to another one.
            r#""paths":{"/a":{"get":{"parameters":[{"name":"a","in":"query","x-in":"querystring","content":{"a/b":{}}},{"name":"b","in":"query"}]}}}"#,
            r#""paths":{"/a":{"parameters":[{"name":"a","x-in":"querystring","content":{"a/b":{}}},{"name":"b","x-in":"querystring","content":{"a/b":{}}}]}}"#,
        ] {
            assert!(check_in_document(body, body).is_empty(), "{body}");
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
