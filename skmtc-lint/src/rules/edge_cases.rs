//! The rules of `skmtc:edge-cases`: the places in an OpenAPI 3 document that
//! Skmtc reads in another way than the OpenAPI rules say, reads with a loss,
//! or removes.
//!
//! Each rule is one edge case, and its message says what Skmtc does there.
//! The record of the decisions is `deno/core/parse/openapiEdgeCases.test.ts`;
//! `deno/docs/reference/openapi-edge-cases.md` explains each one.
//!
//! The rules read the document as it is written. They do not follow a
//! `$ref`: its target is read at its own place. The rules for an `allOf`
//! whose members contradict are different: they read each member with its
//! `$ref` followed (`participants`), because Skmtc merges those schemas into
//! one. They compare the members, the properties that two members share and
//! the items of two arrays. They do not merge them.

use super::Finding;
use crate::doc::{Document, Kind};

const METHODS: [&str; 9] = ["get", "put", "post", "delete", "options", "head", "patch", "trace", "query"];

/// Keywords whose value is one schema.
const SCHEMA_KEYS: [&str; 12] =
    ["items", "additionalProperties", "not", "if", "then", "else", "contains", "propertyNames", "unevaluatedProperties", "unevaluatedItems", "contentSchema", "additionalItems"];
/// Keywords whose value is a list of schemas.
const SCHEMA_LIST_KEYS: [&str; 5] = ["allOf", "anyOf", "oneOf", "prefixItems", "items"];
/// Keywords whose value is a map of schemas.
const SCHEMA_MAP_KEYS: [&str; 5] = ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas"];

/// Keywords that Skmtc has no form for. It leaves each one out.
const NOT_READ: [&str; 9] = ["patternProperties", "prefixItems", "if", "then", "else", "contains", "dependentRequired", "dependentSchemas", "xml"];
/// Keywords that say nothing to Skmtc in a schema that has no type.
const NEED_A_TYPE: [&str; 13] = [
    "minLength",
    "maxLength",
    "pattern",
    "minimum",
    "maximum",
    "multipleOf",
    "minItems",
    "maxItems",
    "uniqueItems",
    "required",
    "additionalProperties",
    "minProperties",
    "maxProperties",
];
/// With one of these a schema has a type, or Skmtc gives it one.
const GIVE_A_TYPE: [&str; 14] = ["type", "$ref", "allOf", "anyOf", "oneOf", "not", "properties", "items", "enum", "const", "format", "default", "example", "examples"];

/// The schemas and operations of a document, with the path of each.
#[derive(Default)]
struct Places {
    schemas: Vec<(Vec<String>, u32)>,
    operations: Vec<(Vec<String>, u32)>,
    path_items: Vec<(Vec<String>, u32)>,
}

struct Reader<'d> {
    doc: &'d Document,
    path: Vec<String>,
    places: Places,
}

impl Reader<'_> {
    fn is_object(&self, id: u32) -> bool {
        self.doc.node(id).kind == Kind::Object
    }

    fn is_ref(&self, id: u32) -> bool {
        self.doc.get(id, "$ref").is_some_and(|r| self.doc.node(r).kind == Kind::String)
    }

    /// Calls `read` for the value of `key`, with the path at it.
    fn field(&mut self, id: u32, key: &str, read: fn(&mut Self, u32)) {
        if let Some(value) = self.doc.get(id, key) {
            self.path.push(key.to_string());
            read(self, value);
            self.path.pop();
        }
    }

    /// Calls `read` for each value of the object or the array at `key`.
    fn each(&mut self, id: u32, key: &str, read: fn(&mut Self, u32)) {
        let Some(values) = self.doc.get(id, key) else { return };
        self.path.push(key.to_string());
        let doc = self.doc;
        for entry in doc.object_entries(values) {
            self.path.push(doc.key(entry).into_owned());
            read(self, entry.value);
            self.path.pop();
        }
        for (i, &item) in doc.array_items(values).iter().enumerate() {
            self.path.push(i.to_string());
            read(self, item);
            self.path.pop();
        }
        self.path.pop();
    }

    fn schema(&mut self, id: u32) {
        if !self.is_object(id) {
            return;
        }
        self.places.schemas.push((self.path.clone(), id));
        for key in SCHEMA_KEYS {
            if self.doc.get(id, key).is_some_and(|value| self.is_object(value)) {
                self.field(id, key, Self::schema);
            }
        }
        for key in SCHEMA_LIST_KEYS {
            if self.doc.get(id, key).is_some_and(|value| self.doc.node(value).kind == Kind::Array) {
                self.each(id, key, Self::schema);
            }
        }
        for key in SCHEMA_MAP_KEYS {
            if self.doc.get(id, key).is_some_and(|value| self.is_object(value)) {
                self.each(id, key, Self::schema);
            }
        }
    }

    fn media_type(&mut self, id: u32) {
        if self.is_ref(id) {
            return;
        }
        self.field(id, "schema", Self::schema);
        self.field(id, "itemSchema", Self::schema);
        self.each(id, "encoding", |reader, encoding| reader.each(encoding, "headers", Self::parameter));
    }

    /// A parameter or a header.
    fn parameter(&mut self, id: u32) {
        if self.is_ref(id) {
            return;
        }
        self.field(id, "schema", Self::schema);
        self.each(id, "content", Self::media_type);
    }

    fn request_body(&mut self, id: u32) {
        if !self.is_ref(id) {
            self.each(id, "content", Self::media_type);
        }
    }

    fn response(&mut self, id: u32) {
        if self.is_ref(id) {
            return;
        }
        self.each(id, "content", Self::media_type);
        self.each(id, "headers", Self::parameter);
    }

    fn operation(&mut self, id: u32) {
        if !self.is_object(id) {
            return;
        }
        self.places.operations.push((self.path.clone(), id));
        self.each(id, "parameters", Self::parameter);
        self.field(id, "requestBody", Self::request_body);
        self.each(id, "responses", Self::response);
        self.each(id, "callbacks", Self::callback);
    }

    fn callback(&mut self, id: u32) {
        if self.is_ref(id) {
            return;
        }
        let doc = self.doc;
        for entry in doc.object_entries(id) {
            self.path.push(doc.key(entry).into_owned());
            self.path_item(entry.value);
            self.path.pop();
        }
    }

    fn path_item(&mut self, id: u32) {
        if !self.is_object(id) {
            return;
        }
        self.places.path_items.push((self.path.clone(), id));
        self.each(id, "parameters", Self::parameter);
        for method in METHODS {
            self.field(id, method, Self::operation);
        }
        self.each(id, "additionalOperations", Self::operation);
    }

    fn document(&mut self) {
        let root = self.doc.root;
        self.each(root, "paths", Self::path_item);
        self.each(root, "webhooks", Self::path_item);
        self.field(root, "components", |reader, components| {
            reader.each(components, "schemas", Self::schema);
            reader.each(components, "parameters", Self::parameter);
            reader.each(components, "headers", Self::parameter);
            reader.each(components, "requestBodies", Self::request_body);
            reader.each(components, "responses", Self::response);
            reader.each(components, "mediaTypes", Self::media_type);
            reader.each(components, "pathItems", Self::path_item);
            reader.each(components, "callbacks", Self::callback);
        });
    }
}

fn places(doc: &Document) -> Places {
    let mut reader = Reader { doc, path: Vec::new(), places: Places::default() };
    if reader.is_object(doc.root) {
        reader.document();
    }
    reader.places
}

/// One schema of the document, as it is written.
struct Schema<'d> {
    doc: &'d Document,
    path: &'d [String],
    id: u32,
}

impl Schema<'_> {
    fn get(&self, key: &str) -> Option<u32> {
        self.doc.get(self.id, key)
    }

    fn has(&self, key: &str) -> bool {
        self.get(key).is_some()
    }

    fn has_any(&self, keys: &[&str]) -> bool {
        keys.iter().any(|key| self.has(key))
    }

    fn kind(&self, key: &str) -> Option<Kind> {
        self.get(key).map(|value| self.doc.node(value).kind)
    }

    fn is_bool(&self, key: &str, expected: bool) -> bool {
        let text = if expected { "true" } else { "false" };
        self.get(key).is_some_and(|value| {
            let node = self.doc.node(value);
            node.kind == Kind::Bool && self.doc.source[node.start as usize..].starts_with(text)
        })
    }

    /// The `type`, when it is one name.
    fn type_name(&self) -> Option<String> {
        self.get("type").and_then(|value| self.doc.str_value(value)).map(|name| name.into_owned())
    }

    /// The `type`, when it is a list of names.
    fn type_list(&self) -> Option<Vec<String>> {
        let value = self.get("type").filter(|&value| self.doc.node(value).kind == Kind::Array)?;
        Some(self.doc.array_items(value).iter().filter_map(|&item| self.doc.str_value(item)).map(|name| name.into_owned()).collect())
    }

    /// The members of an `enum`, an `allOf`, an `anyOf` or a `oneOf`.
    fn list(&self, key: &str) -> Option<&[u32]> {
        self.get(key).filter(|&value| self.doc.node(value).kind == Kind::Array).map(|value| self.doc.array_items(value))
    }

    /// Whether the keyword holds one member, and that member is a `$ref`.
    fn is_one_ref(&self, key: &str) -> bool {
        self.list(key).is_some_and(|members| matches!(members, [only] if self.doc.get(*only, "$ref").is_some()))
    }

    fn is_composed(&self) -> bool {
        self.has_any(&["allOf", "anyOf", "oneOf"])
    }

    fn finding(&self, extra: &[&str], message: impl Into<String>) -> Finding {
        Finding { path: self.path.iter().cloned().chain(extra.iter().map(|segment| segment.to_string())).collect(), message: message.into() }
    }
}

/// The findings of `check` for each schema.
fn in_schemas(doc: &Document, check: impl Fn(&Schema<'_>, &mut Vec<Finding>)) -> Vec<Finding> {
    let places = places(doc);
    let mut found = Vec::new();
    for (path, id) in &places.schemas {
        check(&Schema { doc, path, id: *id }, &mut found);
    }
    found
}

fn is_null(doc: &Document, id: u32) -> bool {
    doc.node(id).kind == Kind::Null
}

/// Whether a value has the JSON type that a `type` names. `None` for a type
/// that the rules here do not compare.
fn has_type(doc: &Document, id: u32, name: &str) -> Option<bool> {
    let node = doc.node(id);
    let is_whole = || doc.source[node.start as usize..node.end as usize].parse::<f64>().is_ok_and(|number| number.is_finite() && number.trunc() == number);
    match name {
        "string" => Some(node.kind == Kind::String),
        "boolean" => Some(node.kind == Kind::Bool),
        "number" => Some(node.kind == Kind::Number),
        "integer" => Some(node.kind == Kind::Number && is_whole()),
        "array" => Some(node.kind == Kind::Array),
        _ => None,
    }
}

pub fn not(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.has("not") {
            found.push(schema.finding(
                &["not"],
                "Skmtc removes this schema, and everything that refers to it: it has no form for \"not\". With \"parse.not\": \"unknown\" in skmtc.config.json, it keeps the schema and reads \"not\" as any value.",
            ));
        }
    })
}

pub fn exclusive_bound_number(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        for key in ["exclusiveMinimum", "exclusiveMaximum"] {
            if schema.kind(key) == Some(Kind::Number) {
                found.push(schema.finding(
                    &[key],
                    format!("Skmtc removes this schema, and everything that refers to it: in OpenAPI 3.0 \"{key}\" is true or false, beside \"{}\".", if key == "exclusiveMinimum" { "minimum" } else { "maximum" }),
                ));
            }
        }
    })
}

pub fn keyword_not_read(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        for key in NOT_READ {
            if schema.has(key) {
                found.push(schema.finding(&[key], format!("Skmtc does not read \"{key}\". It reads the schema without it.")));
            }
        }
        if schema.has("discriminator") && !schema.has_any(&["oneOf", "anyOf"]) {
            found.push(schema.finding(&["discriminator"], "Skmtc reads a \"discriminator\" only beside a \"oneOf\" or an \"anyOf\". It reads this schema without it."));
        }
        if schema.has("unevaluatedProperties") && schema.is_composed() {
            found.push(schema.finding(&["unevaluatedProperties"], "Skmtc does not read \"unevaluatedProperties\" beside an \"allOf\", an \"anyOf\" or a \"oneOf\". It reads the schema without it."));
        }
    })
}

pub fn keyword_without_type(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.has_any(&GIVE_A_TYPE) {
            return;
        }
        for key in NEED_A_TYPE {
            if schema.has(key) {
                found.push(schema.finding(&[key], format!("Skmtc reads this schema as any value, and does not read \"{key}\": the schema has no \"type\". Add the \"type\".")));
            }
        }
    })
}

pub fn properties_without_type(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.kind("properties") == Some(Kind::Object) && !schema.has_any(&["type", "$ref"]) && !schema.is_composed() {
            found.push(schema.finding(&[], "Skmtc reads this schema as an object. By the rules, a value that is not an object is valid too, because the schema has no \"type\"."));
        }
    })
}

pub fn items_without_type(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.kind("items") == Some(Kind::Object) && !schema.has_any(&["type", "$ref"]) && !schema.is_composed() {
            found.push(schema.finding(&[], "Skmtc reads this schema as an array. By the rules, a value that is not an array is valid too, because the schema has no \"type\"."));
        }
    })
}

pub fn required_boolean(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.kind("required") == Some(Kind::Bool) {
            found.push(schema.finding(&["required"], "Skmtc does not read this \"required\": in a schema it is a list of property names, on the object that has the properties."));
        }
    })
}

pub fn default_type_mismatch(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let (Some(name), Some(default)) = (schema.type_name(), schema.get("default")) else { return };
        let is_other = match is_null(doc, default) {
            true => !allows_null(schema),
            false => has_type(doc, default, &name) == Some(false),
        };
        if is_other {
            found.push(schema.finding(&["default"], format!("Skmtc removes this \"default\": its value is not of the type \"{name}\".")));
        }
    })
}

pub fn enum_type_mismatch(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let (Some(name), Some(members)) = (schema.type_name(), schema.list("enum")) else { return };
        if name == "array" {
            return;
        }
        let other = members.iter().position(|&member| !is_null(doc, member) && has_type(doc, member, &name) == Some(false));
        if let Some(index) = other {
            found.push(schema.finding(&["enum", &index.to_string()], format!("Skmtc removes this \"enum\", so any value of the type \"{name}\" is valid: this value is not of that type.")));
        }
    })
}

/// Whether a schema says that null is valid, in the way of 3.0 or of 3.1.
fn allows_null(schema: &Schema<'_>) -> bool {
    (schema.is_bool("nullable", true) && schema.has("type")) || schema.type_list().is_some_and(|names| names.iter().any(|name| name == "null"))
}

pub fn enum_null_without_nullable(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let Some(members) = schema.list("enum") else { return };
        let is_typed = schema.type_name().is_some_and(|name| name != "null") || schema.type_list().is_some();
        let null = members.iter().position(|&member| is_null(doc, member));
        if let Some(index) = null.filter(|_| is_typed && !allows_null(schema) && !schema.is_bool("nullable", true)) {
            found.push(schema.finding(&["enum", &index.to_string()], "Skmtc removes null from this \"enum\", so null is not valid: the \"type\" does not allow it. Say that the schema is nullable."));
        }
    })
}

pub fn nullable_enum_without_null(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let Some(members) = schema.list("enum") else { return };
        if allows_null(schema) && !members.is_empty() && !members.iter().any(|&member| is_null(doc, member)) {
            found.push(schema.finding(&["enum"], "Skmtc reads null as valid here, because the schema is nullable. By the rules null is not valid: the \"enum\" does not list it."));
        }
    })
}

pub fn nullable_beside_ref(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.has("$ref") && schema.has("nullable") {
            found.push(schema.finding(&["nullable"], "Skmtc does not read this \"nullable\": OpenAPI 3.0 ignores each keyword beside a \"$ref\". For the target or null, write \"nullable: true\" beside an \"allOf\" of the \"$ref\"."));
        }
    })
}

pub fn nullable_in_3_1(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.is_bool("nullable", true) {
            found.push(schema.finding(&["nullable"], "Skmtc reads null as valid here. By the rules it is not: OpenAPI 3.1 and later have no \"nullable\". Write the type \"null\" instead."));
        }
    })
}

pub fn null_type_in_3_0(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.type_name().as_deref() == Some("null") {
            found.push(schema.finding(&["type"], "OpenAPI 3.0 has no type \"null\". Skmtc leaves this schema out of a \"oneOf\" or an \"anyOf\", so null is not valid there, and reads it as any value in other places. Write \"nullable: true\" instead."));
        }
    })
}

pub fn type_list_in_3_0(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.kind("type") == Some(Kind::Array) {
            found.push(schema.finding(&["type"], "Skmtc reads this schema as any value: in OpenAPI 3.0 a \"type\" is one name. Write a \"oneOf\" with a schema for each type."));
        }
    })
}

pub fn const_in_3_0(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.has("const") {
            found.push(schema.finding(&["const"], "Skmtc does not read this \"const\": OpenAPI 3.0 has no such keyword. Write an \"enum\" of one value."));
        }
    })
}

pub fn nullable_beside_single_allof(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.is_bool("nullable", true) && !schema.has("$ref") && schema.is_one_ref("allOf") {
            found.push(schema.finding(&["nullable"], "Skmtc reads this schema as the target or null. By the rules null is valid only when the target accepts it."));
        }
    })
}

pub fn type_beside_single_ref(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let composed = ["allOf", "anyOf", "oneOf"].into_iter().find(|key| schema.is_one_ref(key));
        if let Some(key) = composed.filter(|_| schema.has("type") && !schema.has("$ref")) {
            found.push(schema.finding(&["type"], format!("Skmtc has no decided reading for a \"type\" beside a \"{key}\" of one \"$ref\". Today the \"type\" does not narrow the target, and it can keep a null that the target allows. Do not depend on it.")));
        }
    })
}

pub fn additional_properties_beside_allof(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.is_bool("additionalProperties", false) && schema.list("allOf").is_some_and(|members| !members.is_empty()) {
            found.push(schema.finding(&["additionalProperties"], "Skmtc reads this as an object with the properties of each \"allOf\" member and no others. By the rules the keyword sees only the properties beside it, so no value with a property of a member is valid."));
        }
    })
}

/// The schemas that an `allOf` merges into one: each member with its `$ref`
/// followed, and the members of an `allOf` that a member has. Each schema is
/// there once, so a member that leads back to itself ends.
fn participants(doc: &Document, members: &[u32]) -> Vec<u32> {
    let mut found: Vec<u32> = Vec::new();
    let mut next: Vec<u32> = members.iter().rev().copied().collect();
    while let Some(member) = next.pop() {
        let schema = doc.deref(member);
        if doc.node(schema).kind != Kind::Object || found.contains(&schema) {
            continue;
        }
        found.push(schema);
        if let Some(inner) = doc.get(schema, "allOf").filter(|&inner| doc.node(inner).kind == Kind::Array) {
            next.extend(doc.array_items(inner).iter().rev());
        }
    }
    found
}

/// The types that a schema names, without `null`: null is valid when one
/// member of an `allOf` allows it, so it is no conflict.
fn named_types(doc: &Document, id: u32) -> Vec<String> {
    let Some(value) = doc.get(id, "type") else { return Vec::new() };
    let names: Vec<String> = match doc.node(value).kind {
        Kind::Array => doc.array_items(value).iter().filter_map(|&item| doc.str_value(item)).map(|name| name.into_owned()).collect(),
        _ => doc.str_value(value).map(|name| name.into_owned()).into_iter().collect(),
    };
    names.into_iter().filter(|name| name != "null").collect()
}

/// Whether a value can have a type of each list. Each integer is a number.
fn share_a_type(first: &[String], second: &[String]) -> bool {
    let is_numeric = |name: &String| name == "integer" || name == "number";
    first.iter().any(|name| second.contains(name) || (is_numeric(name) && second.iter().any(is_numeric)))
}

/// Two lists that have nothing in common, and where they are: the names of
/// the properties that lead there, with `[]` for the items of an array.
struct Conflict<T> {
    first: Vec<T>,
    second: Vec<T>,
    place: Vec<String>,
}

impl<T> Conflict<T> {
    /// Where the conflict is, for a message: nothing for the members
    /// themselves, or the property in them.
    fn place(&self) -> String {
        match self.place.is_empty() {
            true => String::new(),
            false => format!(" at the property \"{}\"", self.place.join(".").replace(".[]", "[]")),
        }
    }
}

/// How deep the rules look into the properties that members share.
const MAX_SHARED_DEPTH: usize = 8;

/// The first conflict between the schemas that an `allOf` of `members`
/// merges. `read` gives what a schema says, and `share` says whether two
/// schemas can both hold. Skmtc merges a property that two members have, and
/// the items of two arrays, so the rule compares those in the same way.
fn first_conflict<T: Clone>(
    doc: &Document,
    members: &[u32],
    read: &dyn Fn(&Document, u32) -> Option<Vec<T>>,
    share: &dyn Fn(&[T], &[T]) -> bool,
    place: &mut Vec<String>,
) -> Option<Conflict<T>> {
    let schemas = participants(doc, members);
    let said: Vec<Vec<T>> = schemas.iter().filter_map(|&schema| read(doc, schema)).collect();
    let direct = said.iter().enumerate().find_map(|(index, first)| said[index + 1..].iter().find(|second| !share(first, second)).map(|second| (first, second)));
    if let Some((first, second)) = direct {
        return Some(Conflict { first: first.clone(), second: second.clone(), place: place.clone() });
    }
    if place.len() >= MAX_SHARED_DEPTH {
        return None;
    }
    let mut shared: Vec<(String, Vec<u32>)> = Vec::new();
    for &schema in &schemas {
        let properties = doc.get(schema, "properties").filter(|&properties| doc.node(properties).kind == Kind::Object);
        for entry in properties.map(|properties| doc.object_entries(properties)).unwrap_or_default() {
            let name = doc.key(entry).into_owned();
            match shared.iter_mut().find(|(known, _)| *known == name) {
                Some((_, values)) => values.push(entry.value),
                None => shared.push((name, vec![entry.value])),
            }
        }
    }
    let items: Vec<u32> = schemas.iter().filter_map(|&schema| doc.get(schema, "items")).filter(|&items| doc.node(items).kind == Kind::Object).collect();
    shared.push(("[]".to_string(), items));
    shared.into_iter().filter(|(_, values)| values.len() > 1).find_map(|(name, values)| {
        place.push(name);
        let found = first_conflict(doc, &values, read, share, place);
        place.pop();
        found
    })
}

/// The schemas that the `allOf` of a schema merges, for the rules of a
/// conflict. `None` for a schema with no `allOf`, and for one that Skmtc does
/// not read. Skmtc merges the keywords beside an `allOf` of two members or
/// more as one member more. Beside an `allOf` of one member it reports no
/// conflict (see `skmtc-type-beside-single-ref`).
fn merged_members(schema: &Schema<'_>) -> Option<Vec<u32>> {
    let members = schema.list("allOf").filter(|_| !is_in_callbacks(schema.path))?;
    let beside = (members.len() > 1).then_some(schema.id);
    Some(members.iter().copied().chain(beside).collect())
}

/// Whether a path is in the `callbacks` of an operation, or in
/// `components.callbacks`. Skmtc does not read callbacks, so it removes
/// nothing there.
fn is_in_callbacks(path: &[String]) -> bool {
    let at = |index: usize, name: &str| path.get(index).is_some_and(|segment| segment == name);
    match path.first().map(String::as_str) {
        Some("paths" | "webhooks") => at(3, "callbacks"),
        Some("components") => at(1, "callbacks") || (at(1, "pathItems") && at(4, "callbacks")),
        _ => false,
    }
}

pub fn allof_type_conflict(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let Some(members) = merged_members(schema) else { return };
        let members = members.as_slice();
        let read = |doc: &Document, member: u32| Some(named_types(doc, member)).filter(|names| !names.is_empty());
        if let Some(conflict) = first_conflict(doc, members, &read, &share_a_type, &mut Vec::new()) {
            found.push(schema.finding(
                &["allOf"],
                format!(
                    "Skmtc removes this schema, and everything that refers to it: members of the \"allOf\" have the types \"{}\" and \"{}\"{}, so no value is valid. With \"parse.allOf\": \"latestWins\" in skmtc.config.json, it keeps the schema with the keywords of the later member.",
                    conflict.first.join(", "),
                    conflict.second.join(", "),
                    conflict.place()
                ),
            ));
        }
    })
}

/// The values of an `enum`, each as its kind and its text. `None` for an
/// `enum` with an object or an array, which the rules here do not compare.
fn enum_values(doc: &Document, id: u32) -> Option<Vec<(Kind, String)>> {
    let list = doc.get(id, "enum").filter(|&list| doc.node(list).kind == Kind::Array)?;
    doc.array_items(list)
        .iter()
        .map(|&item| {
            let node = doc.node(item);
            let text = &doc.source[node.start as usize..node.end as usize];
            match node.kind {
                Kind::Object | Kind::Array => None,
                Kind::String => doc.str_value(item).map(|value| (Kind::String, value.into_owned())),
                Kind::Number => Some((Kind::Number, text.parse::<f64>().map_or_else(|_| text.to_string(), |number| number.to_string()))),
                kind => Some((kind, text.to_string())),
            }
        })
        .collect()
}

pub fn allof_enum_conflict(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let Some(members) = merged_members(schema) else { return };
        let members = members.as_slice();
        let share = |first: &[(Kind, String)], second: &[(Kind, String)]| first.iter().any(|value| second.contains(value));
        if let Some(conflict) = first_conflict(doc, members, &enum_values, &share, &mut Vec::new()) {
            found.push(schema.finding(
                &["allOf"],
                format!(
                    "Skmtc removes this schema, and everything that refers to it: two members of the \"allOf\" have an \"enum\"{}, and the two share no value, so no value is valid. With \"parse.allOf\": \"latestWins\" in skmtc.config.json, it keeps the schema with the \"enum\" of the later member.",
                    conflict.place()
                ),
            ));
        }
    })
}

pub fn callbacks(doc: &Document) -> Vec<Finding> {
    let mut found = Vec::new();
    for (path, id) in places(doc).operations {
        if doc.get(id, "callbacks").is_some() {
            let path = path.into_iter().chain(["callbacks".to_string()]).collect();
            found.push(Finding { path, message: "Skmtc does not read \"callbacks\". Generators get the operation without them.".to_string() });
        }
    }
    found
}

pub fn additional_operations(doc: &Document) -> Vec<Finding> {
    let mut found = Vec::new();
    for (path, id) in places(doc).path_items {
        let Some(operations) = doc.get(id, "additionalOperations") else { continue };
        for entry in doc.object_entries(operations) {
            let method = doc.key(entry).into_owned();
            let message = format!("Skmtc leaves out this operation: it does not read the method \"{method}\" of \"additionalOperations\".");
            found.push(Finding { path: path.iter().cloned().chain(["additionalOperations".to_string(), method]).collect(), message });
        }
    }
    found
}

pub fn mutual_tls(doc: &Document) -> Vec<Finding> {
    let schemes = doc.get(doc.root, "components").and_then(|components| doc.get(components, "securitySchemes"));
    let mut found = Vec::new();
    for entry in schemes.map(|schemes| doc.object_entries(schemes)).unwrap_or_default() {
        let is_mutual_tls = doc.get(entry.value, "type").and_then(|value| doc.str_value(value)).is_some_and(|name| name == "mutualTLS");
        if is_mutual_tls {
            let path = ["components", "securitySchemes", &doc.key(entry), "type"].map(str::to_string).to_vec();
            found.push(Finding { path, message: "Skmtc removes this security scheme: it has no form for \"mutualTLS\". It keeps the operations that name the scheme.".to_string() });
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use crate::session::Session;

    /// The results for a fixture, one to a line: severity, rule and path.
    fn results(version: &str) -> String {
        let folder = format!("{}/fixtures/edge-cases", env!("CARGO_MANIFEST_DIR"));
        let read = |name: &str| std::fs::read_to_string(format!("{folder}/{name}")).expect("a fixture");
        let mut session = Session::new("", read(&format!("{version}.json"))).expect("a document");
        session.set_ruleset("/ruleset.yaml", read("ruleset.yaml"));
        let ready = session.ready();
        assert!(ready.problems.is_empty(), "the ruleset is read");
        ready.lint().iter().map(|result| format!("{} {} {}\n", result.severity, result.code, result.path.join("/"))).collect()
    }

    fn expected(version: &str) -> String {
        std::fs::read_to_string(format!("{}/fixtures/edge-cases/{version}.expected.txt", env!("CARGO_MANIFEST_DIR"))).expect("the expected results")
    }

    // Each fixture has a schema for each edge case of its version, and
    // schemas that are near one and are none (`Plain`, `ExampleIsData`,
    // `DiscriminatorOnUnion`, `ExclusiveFlag`, `NullableEnumWithNull`).
    #[test]
    fn finds_each_edge_case_of_3_0() {
        assert_eq!(results("3.0"), expected("3.0"));
    }

    #[test]
    fn finds_each_edge_case_of_3_1() {
        assert_eq!(results("3.1"), expected("3.1"));
    }

    #[test]
    fn finds_each_edge_case_of_3_2() {
        assert_eq!(results("3.2"), expected("3.2"));
    }

    /// The codes of the results for the 3.0 fixture with a ruleset, and what
    /// is wrong with the ruleset.
    fn with_ruleset(ruleset: &str) -> (Vec<String>, Vec<String>) {
        let source = std::fs::read_to_string(format!("{}/fixtures/edge-cases/3.0.json", env!("CARGO_MANIFEST_DIR"))).expect("a fixture");
        let mut session = Session::new("", source).expect("a document");
        session.set_ruleset("/ruleset.yaml", ruleset.to_string());
        let ready = session.ready();
        let codes = ready.lint().iter().map(|result| format!("{} {}", result.severity, result.code)).collect();
        (codes, ready.problems.iter().map(|problem| problem.message.clone()).collect())
    }

    #[test]
    fn a_ruleset_changes_an_edge_case_rule() {
        let (codes, problems) = with_ruleset("extends: [[spectral:oas, off], skmtc:edge-cases]\nrules: {skmtc-callbacks: off, skmtc-not: warn}\n");
        assert_eq!(problems, Vec::<String>::new());
        assert!(codes.contains(&"1 skmtc-not".to_string()));
        assert!(!codes.iter().any(|code| code.ends_with("skmtc-callbacks")));
    }

    #[test]
    fn a_ruleset_takes_one_edge_case_rule() {
        let (codes, problems) = with_ruleset("extends: [[spectral:oas, off], [skmtc:edge-cases, off]]\nrules: {skmtc-not: true}\n");
        assert_eq!(problems, Vec::<String>::new());
        assert_eq!(codes, ["0 skmtc-not"]);
    }

    #[test]
    fn a_ruleset_without_the_edge_cases_has_no_such_rule_to_change() {
        let (_, problems) = with_ruleset("extends: spectral:oas\nrules: {skmtc-not: off}\n");
        assert_eq!(problems, ["There is no rule \"skmtc-not\" to change."]);
    }

    #[test]
    fn runs_no_edge_case_rule_without_the_ruleset() {
        let source = std::fs::read_to_string(format!("{}/fixtures/edge-cases/3.0.json", env!("CARGO_MANIFEST_DIR"))).expect("a fixture");
        let doc = crate::doc::Document::parse(source).expect("a document");
        assert!(crate::lint::lint(&doc).iter().all(|result| !result.code.starts_with("skmtc-")));
    }
}
