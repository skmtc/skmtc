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
const NOT_READ: [&str; 10] = ["patternProperties", "prefixItems", "if", "then", "else", "contains", "dependentRequired", "dependentSchemas", "propertyNames", "xml"];
/// The keywords of each type of value. Skmtc reads a keyword only in a schema
/// of its type: `format` in a string, a number or an integer.
const KEYWORDS_OF_A_TYPE: [(&str, &[&str]); 4] = [
    ("string", &["minLength", "maxLength", "pattern"]),
    ("number", &["minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"]),
    ("array", &["items", "minItems", "maxItems", "uniqueItems"]),
    ("object", &["properties", "required", "additionalProperties", "minProperties", "maxProperties"]),
];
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

/// The member of a `oneOf` or an `anyOf` that a schema is, or is in through
/// `allOf` members only, with the keyword of the union. Skmtc merges an
/// `allOf` of a member into the member.
fn union_member(path: &[String]) -> Option<(&[String], &str)> {
    let is_member_of = |path: &[String], keys: &[&str]| path.len() > 1 && keys.contains(&path[path.len() - 2].as_str()) && path[path.len() - 1].parse::<usize>().is_ok();
    let mut member = path;
    while is_member_of(member, &["allOf"]) {
        member = &member[..member.len() - 2];
    }
    is_member_of(member, &["oneOf", "anyOf"]).then(|| (member, member[member.len() - 2].as_str()))
}

/// The message for a case that a parse setting controls: the case, then a
/// line for each value of the setting. A format with one line for a result
/// writes the lines as one line.
///
/// By default Skmtc removes the schema. In a member of a `oneOf` or an
/// `anyOf` it leaves the member out, and removes the schema when no member
/// is left. The message says so by the position of the schema. It does not
/// work out which of the two occurs.
fn by_setting(schema: &Schema<'_>, case: &str, setting: &str, value: &str, then: &str) -> String {
    let (strict, kept) = match union_member(schema.path) {
        Some((_, key)) => (format!("Skmtc leaves the member of the \"{key}\" that has this out of the union, and removes the schema when the union has no member left"), "the member"),
        None => ("Skmtc removes this schema, and everything that refers to it".to_string(), "the schema"),
    };
    format!("{case} The setting \"parse.{setting}\" in skmtc.config.json controls what Skmtc does with it:\n- \"strict\" (the default): {strict}.\n- \"{value}\": Skmtc keeps {kept} {then}.")
}

/// The findings of `check` for each schema that Skmtc reads.
fn in_read_schemas(doc: &Document, check: impl Fn(&Schema<'_>, &mut Vec<Finding>)) -> Vec<Finding> {
    let is_3_0 = is_3_0(doc);
    let places = places(doc);
    let mut found = Vec::new();
    // In OpenAPI 3.0, Skmtc does not read what is beside a `$ref`.
    let has_ref = |id: u32| doc.get(id, "$ref").is_some_and(|value| doc.node(value).kind == Kind::String);
    for (path, id) in places.schemas.iter().filter(|(path, id)| !is_not_read(path, is_3_0) && !(is_3_0 && has_ref(*id))) {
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

/// Why a `not` is a case, for the message of `skmtc-not`. The case is the
/// keyword, and not what Skmtc does with it: that is a parse setting.
const NOT_IS_A_CASE: &str = "\"not\" says which values are not valid. Generated code has no type for \"each value but these\", and can do few useful checks with it.";

pub fn not(doc: &Document) -> Vec<Finding> {
    in_read_schemas(doc, |schema, found| {
        if schema.has("not") {
            found.push(schema.finding(&["not"], by_setting(schema, NOT_IS_A_CASE, "not", "unknown", "and reads \"not\" as any value")));
        }
    })
}

pub fn exclusive_bound_number(doc: &Document) -> Vec<Finding> {
    in_read_schemas(doc, |schema, found| {
        // In a schema of another type, Skmtc leaves the keyword out and keeps the schema.
        let is_number = schema.type_name().is_some_and(|name| name == "number" || name == "integer");
        for (key, bound) in [("exclusiveMinimum", "minimum"), ("exclusiveMaximum", "maximum")] {
            if schema.kind(key) == Some(Kind::Number) && is_number {
                found.push(schema.finding(
                    &[key],
                    format!("In OpenAPI 3.0 \"{key}\" is true or false, beside \"{bound}\". Here it is a number, which is the form of OpenAPI 3.1. Skmtc removes this schema, and everything that refers to it. Write the number as \"{bound}\", with \"{key}: true\"."),
                ));
            }
        }
    })
}

/// What a keyword of `NOT_READ` says. Skmtc has no form for it.
fn why_not_read(key: &str) -> String {
    let no_type = "Skmtc has no form for that.";
    match key {
        "patternProperties" => format!("\"{key}\" gives a schema to each property whose name matches a pattern. {no_type}"),
        "prefixItems" => format!("\"{key}\" gives a schema to each position of an array. Skmtc has no form for that."),
        "if" | "then" | "else" => format!("\"{key}\" is part of a condition: what is valid depends on the value itself. {no_type}"),
        "contains" => format!("\"{key}\" says that one item or more of an array matches a schema. {no_type}"),
        "dependentRequired" => format!("\"{key}\" makes properties required only when another property is there. {no_type}"),
        "dependentSchemas" => format!("\"{key}\" adds a schema only when a property is there. {no_type}"),
        "propertyNames" => format!("\"{key}\" is a schema for the names of the properties. {no_type}"),
        "xml" => format!("\"{key}\" says how the value is written as XML. Skmtc has no form for that."),
        _ => format!("Skmtc has no form for \"{key}\"."),
    }
}

/// The type that a keyword is about, with its article.
fn type_of_keyword(key: &str) -> &'static str {
    match KEYWORDS_OF_A_TYPE.iter().find(|(_, keys)| keys.contains(&key)).map(|(of, _)| *of) {
        Some("string") => "a string",
        Some("number") => "a number",
        Some("array") => "an array",
        _ => "an object",
    }
}

pub fn keyword_not_read(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        for key in NOT_READ {
            if schema.has(key) {
                found.push(schema.finding(&[key], format!("{} Skmtc reads the schema without it.", why_not_read(key))));
            }
        }
        if schema.has("discriminator") && !schema.has_any(&["oneOf", "anyOf"]) {
            found.push(schema.finding(&["discriminator"], "This \"discriminator\" is in a schema with no \"oneOf\" and no \"anyOf\". Skmtc reads a \"discriminator\" only beside one of them, and reads this schema without it."));
        }
        if schema.has("unevaluatedProperties") && schema.is_composed() {
            found.push(schema.finding(&["unevaluatedProperties"], "Beside an \"allOf\", an \"anyOf\" or a \"oneOf\", \"unevaluatedProperties\" is about the properties of each member too. Skmtc has no form for that, and reads the schema without it."));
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
                found.push(schema.finding(&[key], format!("\"{key}\" says something about {} only, and this schema has no \"type\". Skmtc reads the schema as any value, without the keyword. Add the \"type\".", type_of_keyword(key))));
            }
        }
    })
}

/// The type names that Skmtc has a form for. It reads a schema with another
/// name, such as `file`, by its other keywords.
const TYPE_NAMES: [&str; 6] = ["string", "number", "integer", "boolean", "array", "object"];

/// A schema with a type and a keyword of another type, such as `minimum` in
/// a string. By the rules the keyword says nothing about a value of the
/// schema, and Skmtc leaves it out. The author frequently meant another type.
///
/// No case beside a `$ref` or an `allOf` of one `$ref`: Skmtc reads the
/// keyword with the schema that the `$ref` names. No case for a keyword of
/// one of the types, when `type` is a list.
pub fn keyword_of_another_type(doc: &Document) -> Vec<Finding> {
    let is_3_0 = is_3_0(doc);
    in_schemas(doc, |schema, found| {
        if schema.has("$ref") || schema.is_one_ref("allOf") {
            return;
        }
        // In OpenAPI 3.0 a list is no `type`, and Skmtc reads the schema by its other keywords.
        let list = || schema.type_list().filter(|_| !is_3_0);
        let names: Vec<String> = schema.type_name().map(|name| vec![name]).or_else(list).unwrap_or_default();
        let names: Vec<&str> = names.iter().map(String::as_str).filter(|name| *name != "null").collect();
        if names.is_empty() || names.iter().any(|name| !TYPE_NAMES.contains(name)) {
            return;
        }
        // An integer is a number.
        let is_named = |of: &str| names.iter().any(|name| *name == of || (of == "number" && *name == "integer"));
        let quoted: Vec<String> = names.iter().map(|name| format!("\"{name}\"")).collect();
        let has = format!("this schema has the type {}", quoted.join(" or "));
        for (of, keys) in KEYWORDS_OF_A_TYPE {
            for key in keys.iter().filter(|_| !is_named(of)) {
                // A `required` of true or false is the case of `skmtc-required-boolean`.
                let is_other_case = *key == "required" && schema.kind("required") == Some(Kind::Bool);
                if schema.has(key) && !is_other_case {
                    let article = if of == "string" || of == "number" { "a" } else { "an" };
                    found.push(schema.finding(&[key], format!("\"{key}\" is a keyword of {article} {of}, and {has}. By the rules it says nothing about a value of this type. Skmtc reads the schema without it. Correct the \"type\", or remove the keyword.")));
                }
            }
        }
        if schema.has("format") && !is_named("string") && !is_named("number") {
            found.push(schema.finding(&["format"], format!("A \"format\" has a meaning for a string, a number or an integer, and {has}. Skmtc reads the schema without it. Correct the \"type\", or remove the keyword.")));
        }
    })
}

fn is_3_0(doc: &Document) -> bool {
    super::formats_of(doc).contains(&super::Format::Oas3_0)
}

/// Keywords whose schemas Skmtc does not read. What is below one of them
/// removes nothing.
const BELOW_NOT_READ: [&str; 13] = ["propertyNames", "patternProperties", "$defs", "definitions", "dependentSchemas", "if", "then", "else", "contains", "prefixItems", "not", "unevaluatedItems", "additionalItems"];

/// Whether a schema is in a part of the document that Skmtc does not read:
/// callbacks, `additionalOperations`, `components.pathItems`, or below a
/// keyword that it leaves out. In OpenAPI 3.0 `unevaluatedProperties` is
/// such a keyword.
fn is_not_read(path: &[String], is_3_0: bool) -> bool {
    let at = |index: usize, name: &str| path.get(index).is_some_and(|segment| segment == name);
    let in_components = at(0, "components");
    let in_path_items = in_components && at(1, "pathItems");
    let in_more_operations = !in_components && at(2, "additionalOperations");
    is_in_callbacks(path) || in_path_items || in_more_operations || is_below_not_read(path, in_components, is_3_0)
}

/// Whether a keyword of `BELOW_NOT_READ` is in a path. A name of a property
/// or of a component is no keyword.
fn is_below_not_read(path: &[String], in_components: bool, is_3_0: bool) -> bool {
    // The keywords of a schema start after `components.schemas.<name>`, or
    // after the first `schema` of another place. Before that, a segment such
    // as the name of a webhook or of a header is no keyword.
    let in_schemas = in_components && path.get(1).is_some_and(|segment| segment == "schemas");
    let start = if in_schemas { Some(3) } else { path.iter().skip(2).position(|segment| segment == "schema").map(|index| index + 3) };
    let Some(start) = start else { return false };
    let mut is_name = false;
    for segment in path.iter().skip(start) {
        if is_name {
            is_name = false;
        } else if BELOW_NOT_READ.contains(&segment.as_str()) || (is_3_0 && segment == "unevaluatedProperties") {
            return true;
        } else {
            is_name = segment == "properties";
        }
    }
    false
}

/// Whether no value is valid for a schema, because a `oneOf` or an `anyOf`
/// of it has no member that Skmtc keeps. Skmtc leaves such a schema out of
/// the `oneOf` or `anyOf` that it is a member of.
fn first_empty_union(doc: &Document, id: u32) -> Option<&'static str> {
    if doc.get(id, "$ref").is_some() {
        return None;
    }
    let members = |key: &str| doc.get(id, key).filter(|&value| doc.node(value).kind == Kind::Array).map(|value| doc.array_items(value));
    ["oneOf", "anyOf"].into_iter().find(|key| members(key).is_some_and(|members| members.iter().all(|&member| first_empty_union(doc, member).is_some())))
}

/// A `oneOf` or an `anyOf` with no member. No value is valid for it, and
/// Skmtc removes the schema. Skmtc reads an `allOf` with no member as a
/// schema with no `allOf`.
///
/// No case where Skmtc keeps the schema: beside a `$ref` or an `allOf` of
/// one `$ref` it leaves the keyword out, and it leaves such a schema out of
/// a `oneOf` or an `anyOf` that has another member.
pub fn empty_union(doc: &Document) -> Vec<Finding> {
    let is_3_0 = is_3_0(doc);
    in_schemas(doc, |schema, found| {
        let is_member = schema.path.len() > 1 && ["oneOf", "anyOf"].contains(&schema.path[schema.path.len() - 2].as_str());
        if is_member || is_not_read(schema.path, is_3_0) || schema.is_one_ref("allOf") {
            return;
        }
        if let Some(key) = first_empty_union(doc, schema.id) {
            let cause = if schema.list(key).is_some_and(|members| members.is_empty()) { "has no member" } else { "has no member that has a member itself" };
            found.push(schema.finding(&[key], format!("This \"{key}\" {cause}, so no value is valid for the schema. Skmtc removes the schema, and everything that refers to it. Add the members, or remove the \"{key}\".")));
        }
    })
}

pub fn properties_without_type(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.kind("properties") == Some(Kind::Object) && !schema.has_any(&["type", "$ref"]) && !schema.is_composed() {
            found.push(schema.finding(&[], "This schema has \"properties\" and no \"type\". By the rules a value that is not an object is valid too. Skmtc reads the schema as an object, which is what the author means. Add the type \"object\"."));
        }
    })
}

pub fn items_without_type(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.kind("items") == Some(Kind::Object) && !schema.has_any(&["type", "$ref"]) && !schema.is_composed() {
            found.push(schema.finding(&[], "This schema has \"items\" and no \"type\". By the rules a value that is not an array is valid too. Skmtc reads the schema as an array, which is what the author means. Add the type \"array\"."));
        }
    })
}

pub fn required_boolean(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.kind("required") == Some(Kind::Bool) {
            let change = if schema.is_bool("required", true) { "Put the name of this property in the \"required\" list of its object." } else { "Remove it: a property is optional when its name is not in that list." };
            found.push(schema.finding(&["required"], format!("In a schema, \"required\" is a list of property names, on the object that has the properties. Here it is true or false. Skmtc reads the schema without it. {change}")));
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
            found.push(schema.finding(&["default"], format!("The value of this \"default\" is not of the type \"{name}\". Skmtc reads the schema without the \"default\". Correct the value, or the \"type\".")));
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
            found.push(schema.finding(&["enum", &index.to_string()], format!("This value of the \"enum\" is not of the type \"{name}\". Skmtc reads the schema without the \"enum\", so any value of that type is valid. Correct the value, or the \"type\".")));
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
            found.push(schema.finding(&["enum", &index.to_string()], "This \"enum\" has null, and the \"type\" does not allow null. Skmtc takes null out of the \"enum\", so null is not valid. Say that the schema is nullable."));
        }
    })
}

pub fn nullable_enum_without_null(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let Some(members) = schema.list("enum") else { return };
        if allows_null(schema) && !members.is_empty() && !members.iter().any(|&member| is_null(doc, member)) {
            found.push(schema.finding(&["enum"], "This schema is nullable, and its \"enum\" does not list null. By the rules null is not valid. Skmtc reads null as valid, which is what the author means. Add null to the \"enum\"."));
        }
    })
}

pub fn nullable_beside_ref(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.has("$ref") && schema.has("nullable") {
            found.push(schema.finding(&["nullable"], "In OpenAPI 3.0 a keyword beside a \"$ref\" has no effect, so this \"nullable\" says nothing. Skmtc reads the \"$ref\" without it. For the target or null, write \"nullable: true\" beside an \"allOf\" of the \"$ref\"."));
        }
    })
}

pub fn nullable_in_3_1(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.is_bool("nullable", true) {
            found.push(schema.finding(&["nullable"], "OpenAPI 3.1 and later have no \"nullable\", so by the rules null is not valid here. Skmtc reads null as valid, which is what the author means. Write the type \"null\" instead."));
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
            found.push(schema.finding(&["type"], "In OpenAPI 3.0 a \"type\" is one name, and this one is a list. Skmtc reads the schema as any value. Write a \"oneOf\" with a schema for each type. For null, write \"nullable: true\"."));
        }
    })
}

pub fn const_in_3_0(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.has("const") {
            found.push(schema.finding(&["const"], "OpenAPI 3.0 has no \"const\". Skmtc reads the schema without it. Write an \"enum\" of one value."));
        }
    })
}

pub fn nullable_beside_single_allof(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.is_bool("nullable", true) && !schema.has("$ref") && schema.is_one_ref("allOf") {
            found.push(schema.finding(&["nullable"], "This \"nullable\" is beside an \"allOf\" of one \"$ref\". By the rules null is valid only when the target accepts it. Skmtc reads the schema as the target or null, which is what the author means."));
        }
    })
}

pub fn type_beside_single_ref(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let composed = ["allOf", "anyOf", "oneOf"].into_iter().find(|key| schema.is_one_ref(key));
        if let Some(key) = composed.filter(|_| schema.has("type") && !schema.has("$ref")) {
            found.push(schema.finding(&["type"], format!("This \"type\" is beside {} \"{key}\" of one \"$ref\". It can say the type of the target again, or it can limit the target. Skmtc has no decided reading for it, and what it does is not the same for each form. Do not depend on it: write the \"type\" in the target.", if key == "oneOf" { "a" } else { "an" })));
        }
    })
}

/// The members of the `oneOf` or the `anyOf` of a schema whose type is not
/// a type that the `type` beside the union names: the index and the types
/// of each, and whether they are all the members of the union. A member is
/// read with its `$ref` followed, also a `$ref` in a cycle.
///
/// Nothing for a union of one `$ref`, which is the case of
/// `skmtc-type-beside-single-ref`. No member with no type, or with the type
/// `null` only.
fn members_of_another_type(doc: &Document, schema: &Schema, key: &str, beside: &[String]) -> (Vec<(usize, Vec<String>)>, bool) {
    let members = schema.list(key).filter(|_| !schema.is_one_ref(key)).unwrap_or_default();
    // Null is valid for a member that allows it, when the schema allows it too.
    let null_beside = allows_null(schema);
    let followed = members.iter().map(|&member| doc.follow(member)).enumerate();
    let of_another = followed.filter(|&(_, member)| !(null_beside && allows_null(&Schema { doc, path: &[], id: member }))).map(|(index, member)| (index, named_types(doc, member)));
    let excluded: Vec<(usize, Vec<String>)> = of_another.filter(|(_, of_member)| !of_member.is_empty() && !share_a_type(beside, of_member)).collect();
    let is_each = !members.is_empty() && excluded.len() == members.len();
    (excluded, is_each)
}

/// A member of a `oneOf` or an `anyOf` whose type is not a type that the
/// `type` beside the union names, such as a string member beside
/// `type: object`. By the rules a value must have the two types, so no value
/// is valid for the member.
///
/// No case for a union where each member is such a member: that is the case
/// of `skmtc-type-beside-union-excludes-each-member`.
pub fn type_beside_union_excludes_member(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let beside = named_types(doc, schema.id);
        if beside.is_empty() || schema.has("$ref") {
            return;
        }
        for key in ["oneOf", "anyOf"] {
            let (excluded, is_each) = members_of_another_type(doc, schema, key, &beside);
            for (index, of_member) in excluded.into_iter().filter(|_| !is_each) {
                found.push(schema.finding(
                    &[key, &index.to_string()],
                    format!(
                        "This member has the type \"{}\", and the \"type\" beside the \"{key}\" is \"{}\". By the rules a value must have the two types, so no value is valid for the member. If a value of the member is valid, correct the \"type\" beside the \"{key}\", or remove it. If not, remove the member.",
                        of_member.join(", "),
                        beside.join(", ")
                    ),
                ));
            }
        }
    })
}

/// A `oneOf` or an `anyOf` where the type of each member is not a type that
/// the `type` beside the union names. No value is valid for a member, so no
/// value is valid for the schema.
pub fn type_beside_union_excludes_each_member(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        let beside = named_types(doc, schema.id);
        if beside.is_empty() || schema.has("$ref") {
            return;
        }
        for key in ["oneOf", "anyOf"] {
            if members_of_another_type(doc, schema, key, &beside).1 {
                found.push(schema.finding(
                    &[key],
                    format!(
                        "The \"type\" beside this \"{key}\" is \"{}\", and each member has another type. By the rules a value must have the type beside the union and the type of one member, so no value is valid for the schema. Correct the \"type\" beside the \"{key}\", or remove it.",
                        beside.join(", ")
                    ),
                ));
            }
        }
    })
}

pub fn additional_properties_beside_allof(doc: &Document) -> Vec<Finding> {
    in_schemas(doc, |schema, found| {
        if schema.is_bool("additionalProperties", false) && schema.list("allOf").is_some_and(|members| !members.is_empty()) {
            found.push(schema.finding(&["additionalProperties"], "This \"additionalProperties\" is beside an \"allOf\". By the rules the keyword sees only the properties beside it, so no value with a property of a member is valid. Skmtc reads an object with the properties of each member and no others, which is what the author means."));
        }
    })
}

/// The schemas that an `allOf` merges into one: each member with its `$ref`
/// followed, and the members of an `allOf` that a member has. Each schema is
/// there once, so a member that leads back to itself ends. A `$ref` of
/// `kept` is no member here: Skmtc keeps it and does not merge its target.
fn participants(doc: &Document, members: &[u32], kept: &[u32]) -> Vec<u32> {
    let mut found: Vec<u32> = Vec::new();
    let mut next: Vec<u32> = members.iter().rev().copied().collect();
    while let Some(member) = next.pop() {
        if kept.binary_search(&member).is_ok() {
            continue;
        }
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
/// member of an `allOf` allows it, so it is no conflict. A schema that
/// allows null and whose `enum` has only null names no type: null is its
/// one value.
fn named_types(doc: &Document, id: u32) -> Vec<String> {
    let Some(value) = doc.get(id, "type") else { return Vec::new() };
    let names: Vec<String> = match doc.node(value).kind {
        Kind::Array => doc.array_items(value).iter().filter_map(|&item| doc.str_value(item)).map(|name| name.into_owned()).collect(),
        _ => doc.str_value(value).map(|name| name.into_owned()).into_iter().collect(),
    };
    let allows_null = names.iter().any(|name| name == "null") || doc.get(id, "nullable").is_some_and(|flag| {
        let node = doc.node(flag);
        &doc.source[node.start as usize..node.end as usize] == "true"
    });
    let is_null_only = enum_values(doc, id).is_some_and(|values| !values.is_empty() && values.iter().all(|(kind, _)| *kind == Kind::Null));
    if allows_null && is_null_only {
        return Vec::new();
    }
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
            // The items of the schema itself have no property to name.
            false if self.place.iter().all(|step| step == "[]") => " in the items".to_string(),
            false => format!(" at the property \"{}\"", self.place.join(".").replace(".[]", "[]")),
        }
    }

    /// Where no value is valid: the schema, or only the place that the message names.
    fn where_no_value(&self) -> &'static str {
        if self.place.is_empty() { "for the schema" } else { "there" }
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
    kept: &[u32],
    place: &mut Vec<String>,
) -> Option<Conflict<T>> {
    let schemas = participants(doc, members, kept);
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
        let found = first_conflict(doc, &values, read, share, kept, place);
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
        Some("paths" | "webhooks") => at(3, "callbacks") || (at(2, "additionalOperations") && at(4, "callbacks")),
        Some("components") => at(1, "callbacks") || (at(1, "pathItems") && (at(4, "callbacks") || (at(3, "additionalOperations") && at(5, "callbacks")))),
        _ => false,
    }
}

pub fn allof_type_conflict(doc: &Document) -> Vec<Finding> {
    let kept = RefGraph::of(doc).kept_refs();
    in_read_schemas(doc, |schema, found| {
        let Some(members) = merged_members(schema) else { return };
        let members = members.as_slice();
        let read = |doc: &Document, member: u32| Some(named_types(doc, member)).filter(|names| !names.is_empty());
        if let Some(conflict) = first_conflict(doc, members, &read, &share_a_type, &kept, &mut Vec::new()) {
            let case = format!("Members of this \"allOf\" have the types \"{}\" and \"{}\"{}, so no value is valid {}.", conflict.first.join(", "), conflict.second.join(", "), conflict.place(), conflict.where_no_value());
            found.push(schema.finding(&["allOf"], by_setting(schema, &case, "allOf", "latestWins", "and the later member wins where the two contradict")));
        }
    })
}

/// The values of an `enum`, each as its kind and its text. A `const` is an
/// `enum` of one value. `None` for a value that is an object or an array,
/// which the rules here do not compare.
fn enum_values(doc: &Document, id: u32) -> Option<Vec<(Kind, String)>> {
    let list = doc.get(id, "enum").filter(|&list| doc.node(list).kind == Kind::Array);
    let values: Vec<u32> = match list {
        Some(list) => doc.array_items(list).to_vec(),
        None => vec![doc.get(id, "const")?],
    };
    values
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
    let kept = RefGraph::of(doc).kept_refs();
    in_read_schemas(doc, |schema, found| {
        let Some(members) = merged_members(schema) else { return };
        let members = members.as_slice();
        let share = |first: &[(Kind, String)], second: &[(Kind, String)]| first.iter().any(|value| second.contains(value));
        if let Some(conflict) = first_conflict(doc, members, &enum_values, &share, &kept, &mut Vec::new()) {
            let case = format!("Two members of this \"allOf\" have an \"enum\"{}, and the two share no value, so no value is valid {}.", conflict.place(), conflict.where_no_value());
            found.push(schema.finding(&["allOf"], by_setting(schema, &case, "allOf", "latestWins", "with the \"enum\" of the later member")));
        }
    })
}

/// One step from a schema to a member of its `allOf`, `anyOf` or `oneOf`.
struct Step {
    keyword: &'static str,
    /// The schema that the member is, with its `$ref` followed.
    member: u32,
    /// The name of the component that the member refers to, when it is a `$ref`.
    name: Option<String>,
}

/// The members of the `allOf`, the `anyOf` and the `oneOf` of a schema.
fn composition_steps(doc: &Document, id: u32) -> Vec<Step> {
    let mut steps = Vec::new();
    for keyword in ["allOf", "anyOf", "oneOf"] {
        let members = doc.get(id, keyword).filter(|&list| doc.node(list).kind == Kind::Array).map(|list| doc.array_items(list)).unwrap_or_default();
        for &member in members {
            let name = doc.get(member, "$ref").and_then(|text| doc.str_value(text)).and_then(|text| text.rsplit('/').next().map(str::to_string));
            steps.push(Step { keyword, member: doc.follow(member), name });
        }
    }
    steps
}

/// The steps that lead from `current` back to `start` through members only,
/// or `None`. `seen` has each schema that the search has read.
fn steps_back(doc: &Document, start: u32, current: u32, seen: &mut Vec<u32>) -> Option<Vec<Step>> {
    for step in composition_steps(doc, current) {
        if step.member == start {
            return Some(vec![step]);
        }
        if doc.node(step.member).kind != Kind::Object || seen.contains(&step.member) {
            continue;
        }
        seen.push(step.member);
        if let Some(mut rest) = steps_back(doc, start, step.member, seen) {
            rest.insert(0, step);
            return Some(rest);
        }
    }
    None
}

/// A cycle of members: a schema whose `allOf`, `anyOf` or `oneOf` leads back
/// to it through members only, with no property and no array between.
struct MemberCycle {
    /// The first schema of the cycle in the document that has a way back.
    id: u32,
    /// The path of that schema in the document.
    path: Vec<String>,
    /// The way from that schema back to it.
    steps: Vec<Step>,
}

impl MemberCycle {
    /// The schema that each step starts at: the first schema, then the member
    /// of each step but the last.
    fn starts(&self) -> Vec<u32> {
        std::iter::once(self.id).chain(self.steps[..self.steps.len() - 1].iter().map(|step| step.member)).collect()
    }

    /// The name of the schema that each step starts at. A member that is
    /// written in place has none.
    fn names(&self) -> Vec<Option<String>> {
        std::iter::once(self.path.last().cloned()).chain(self.steps[..self.steps.len() - 1].iter().map(|step| step.name.clone())).collect()
    }

    /// The cycle goes through a union and then through an `allOf`: a schema
    /// with an `anyOf` or a `oneOf` of schemas that have it in their `allOf`.
    /// A schema whose own `allOf` has a union with the schema in it is not
    /// one: that schema is a member of itself.
    fn is_union_of_its_extensions(&self) -> bool {
        let has_all_of = self.steps.iter().any(|step| step.keyword == "allOf");
        let has_union = self.steps.iter().any(|step| step.keyword != "allOf");
        let named = self.names().iter().flatten().count();
        has_all_of && has_union && (named > 1 || self.steps[0].keyword != "allOf")
    }
}

fn quoted(names: &[&String]) -> String {
    match names.is_empty() {
        true => "a member with no name".to_string(),
        false => names.iter().map(|name| format!("\"{name}\"")).collect::<Vec<_>>().join(", "),
    }
}

/// One cycle of members for each such cycle of the document. A cycle through
/// a property is a value that holds a value of its own type, such as a tree,
/// and is not here.
fn member_cycles(doc: &Document) -> Vec<MemberCycle> {
    let graph = RefGraph::of(doc);
    let [members, _, _] = graph.all_cycles();
    let mut reported = Vec::new();
    let mut cycles = Vec::new();
    for (node, (id, path)) in graph.nodes.iter().enumerate() {
        let Some(cycle) = members[node].filter(|cycle| !reported.contains(cycle)) else { continue };
        // A schema that is only a `$ref` has no member to go through. The
        // result is at the first schema of the cycle that has one.
        let Some(steps) = steps_back(doc, *id, *id, &mut vec![*id]) else { continue };
        reported.push(cycle);
        cycles.push(MemberCycle { id: *id, path: path.clone(), steps });
    }
    cycles
}

const MEMBER_CYCLE_RESULT: &str =
    "No type can say this.\n- Result: Skmtc reports no issue for most such cycles. A generator then writes a type that contains itself as a member, which does not work.";
const WITH_AN_OVERLAY: &str = "- When you cannot change the document, make this change with an overlay.";

/// A schema that is a member of itself (`skmtc-member-of-itself`): each step
/// of the cycle is of one kind, such as a schema with itself in its `oneOf`.
/// A union of the schemas that extend it is another case.
pub fn member_of_itself(doc: &Document) -> Vec<Finding> {
    let mut found = Vec::new();
    for cycle in member_cycles(doc).into_iter().filter(|cycle| !cycle.is_union_of_its_extensions()) {
        let first = cycle.steps[0].keyword;
        let names = cycle.names();
        let later: Vec<&String> = names[1..].iter().flatten().collect();
        let members = doc.get(cycle.id, first).map(|list| doc.array_items(list).len()).unwrap_or_default();
        let (way, solution) = match (cycle.steps.len(), members) {
            // Without its one member, the keyword would have an empty list, and Skmtc removes such a schema.
            (1, 1) => (
                format!("the one member of its \"{first}\" is a \"$ref\" to the schema itself"),
                format!("- Solution: remove the \"{first}\" from the schema. The other keywords of the schema say what a value is."),
            ),
            (1, _) => (
                format!("its \"{first}\" has a \"$ref\" to the schema itself"),
                format!("- Solution: remove that member from the \"{first}\". The other members and keywords of the schema say what a value is."),
            ),
            _ => (
                format!("its \"{first}\" leads back to it through {}, with no property between", quoted(&later)),
                "- Solution: remove one \"$ref\" of the cycle, so that no schema leads back to itself.".to_string(),
            ),
        };
        found.push(Finding {
            path: cycle.path.iter().cloned().chain([first.to_string()]).collect(),
            message: format!("This schema is a member of itself: {way}. {MEMBER_CYCLE_RESULT}\n{solution}\n{WITH_AN_OVERLAY}"),
        });
    }
    found
}

/// A union of the schemas that extend it (`skmtc-variant-extends-union`): a
/// parent with an `anyOf` or a `oneOf` of variants, where each variant has
/// the parent in its `allOf`. Some tools write a tagged union in this form.
pub fn variant_extends_union(doc: &Document) -> Vec<Finding> {
    let mut found = Vec::new();
    for cycle in member_cycles(doc).into_iter().filter(MemberCycle::is_union_of_its_extensions) {
        let first = cycle.steps[0].keyword;
        let (names, starts) = (cycle.names(), cycle.starts());
        let at = cycle.steps.iter().position(|step| step.keyword != "allOf").unwrap_or_default();
        let union = cycle.steps[at].keyword;
        // The union can be in a member that is written in place. The parent
        // is then the schema with a name that the member is in.
        let parent_at = (0..=at).rev().find(|&index| names[index].is_some()).unwrap_or_default();
        let parent = quoted(&names[parent_at].iter().collect::<Vec<_>>());
        let variants: Vec<&String> = names.iter().enumerate().filter(|(index, _)| *index != parent_at).filter_map(|(_, name)| name.as_ref()).collect();
        let has_own = ["properties", "required", "additionalProperties"].iter().any(|keyword| doc.get(starts[parent_at], keyword).is_some());
        // The `discriminator` stays with the union: Skmtc reads it only there.
        let solution = match has_own {
            true => format!(
                "- Solution: move the keywords of {parent} that say what each variant has, such as \"properties\" and \"required\", to a new base schema. Keep the \"{union}\" and the \"discriminator\" in {parent}. Then let each variant have the base in its \"allOf\", in place of {parent}."
            ),
            false => format!("- Solution: remove {parent} from the \"allOf\" of each variant. {parent} has no properties of its own, so a variant gets nothing from it."),
        };
        found.push(Finding {
            path: cycle.path.iter().cloned().chain([first.to_string()]).collect(),
            message: format!(
                "{parent} is a union of schemas that extend it: its \"{union}\" leads to {}, and an \"allOf\" there leads back to {parent}. {MEMBER_CYCLE_RESULT}\n{solution}\n{WITH_AN_OVERLAY}",
                quoted(&variants)
            ),
        });
    }
    found
}

/// A `$ref` inside a schema that other schemas refer to, and the way from
/// that schema down to it.
struct RefEdge {
    /// The schema that the `$ref` is in: a schema component, or another
    /// target of a `$ref`. A number of `RefGraph::nodes`.
    from: usize,
    /// The schema that the `$ref` points at.
    to: usize,
    /// The schema that has the `$ref` keyword.
    at: u32,
    /// The path of the `$ref` in the document.
    path: Vec<String>,
    /// The way has a property, the items of an array or another keyword
    /// that holds a value. Without one, the `$ref` is a member of the schema.
    through_value: bool,
    /// A value can leave the way out: it has a property that is not
    /// required, an array, or an `anyOf` or a `oneOf`.
    can_end: bool,
    /// The `$ref` is a member of an `allOf`.
    in_all_of: bool,
}

/// Whether a schema allows null or a value that is no object: `nullable`, or
/// a `type` list with a name other than `object`.
fn allows_another_type(doc: &Document, id: u32) -> bool {
    let is_nullable = doc.get(id, "nullable").is_some_and(|value| doc.node(value).kind == Kind::Bool && &doc.source[doc.node(value).start as usize..doc.node(value).end as usize] == "true");
    let has_other = doc.get(id, "type").filter(|&list| doc.node(list).kind == Kind::Array).is_some_and(|list| doc.array_items(list).iter().any(|&name| doc.str_value(name).is_some_and(|name| name != "object")));
    is_nullable || has_other
}

/// The schemas that `$ref`s point at, and the `$ref`s in each. Skmtc finds
/// the `$ref`s of a cycle in the same graph (`core/parse/toCyclicRefs.ts`).
struct RefGraph {
    /// The schema and its path in the document.
    nodes: Vec<(u32, Vec<String>)>,
    edges: Vec<RefEdge>,
}

/// The way from a schema down to where the walk is.
#[derive(Clone, Copy)]
struct Way {
    through_value: bool,
    can_end: bool,
    in_all_of: bool,
}

impl RefGraph {
    fn of(doc: &Document) -> RefGraph {
        let mut graph = RefGraph { nodes: Vec::new(), edges: Vec::new() };
        let schemas = doc.get(doc.root, "components").and_then(|components| doc.get(components, "schemas"));
        for entry in schemas.map(|schemas| doc.object_entries(schemas)).unwrap_or_default() {
            graph.node(doc, entry.value, &["components".to_string(), "schemas".to_string(), doc.key(entry).into_owned()]);
        }
        // `nodes` grows while it is read: a schema can refer to one that no component is.
        let mut next = 0;
        while next < graph.nodes.len() {
            let (id, mut path) = graph.nodes[next].clone();
            graph.read(doc, next, id, Way { through_value: false, can_end: false, in_all_of: false }, &mut path);
            next += 1;
        }
        graph
    }

    /// The number of the schema `id`, which is new when no `$ref` was read to it before.
    fn node(&mut self, doc: &Document, id: u32, path: &[String]) -> Option<usize> {
        if doc.node(id).kind != Kind::Object {
            return None;
        }
        let known = self.nodes.iter().position(|(node, _)| *node == id);
        Some(known.unwrap_or_else(|| {
            self.nodes.push((id, path.to_vec()));
            self.nodes.len() - 1
        }))
    }

    /// Reads the `$ref`s in the schema `id`, which is in the schema `from`.
    fn read(&mut self, doc: &Document, from: usize, id: u32, way: Way, path: &mut Vec<String>) {
        if doc.node(id).kind != Kind::Object {
            return;
        }
        if let Some((target, target_path)) = doc.ref_step(id) {
            let target_path = target_path.to_vec();
            if let Some(to) = self.node(doc, target, &target_path) {
                self.edges.push(RefEdge { from, to, at: id, path: path.clone(), through_value: way.through_value, can_end: way.can_end, in_all_of: way.in_all_of });
            }
            return;
        }
        // Null, or a value of another type, is a value with an end.
        let way = Way { can_end: way.can_end || allows_another_type(doc, id), ..way };
        let required: Vec<String> = doc
            .get(id, "required")
            .filter(|&list| doc.node(list).kind == Kind::Array)
            .map(|list| doc.array_items(list).iter().filter_map(|&name| doc.str_value(name)).map(|name| name.into_owned()).collect())
            .unwrap_or_default();
        for entry in doc.object_entries(id) {
            let key = doc.key(entry).into_owned();
            let value = entry.value;
            let kind = doc.node(value).kind;
            path.push(key.clone());
            match key.as_str() {
                "allOf" | "anyOf" | "oneOf" if kind == Kind::Array => {
                    // Skmtc reads an `allOf` of one member as that member, and makes no intersection.
                    let members = doc.array_items(value);
                    let inner = Way { through_value: way.through_value, can_end: way.can_end || key != "allOf", in_all_of: key == "allOf" && members.len() > 1 };
                    for (index, &member) in members.iter().enumerate() {
                        path.push(index.to_string());
                        self.read(doc, from, member, inner, path);
                        path.pop();
                    }
                }
                "properties" if kind == Kind::Object => {
                    for property in doc.object_entries(value) {
                        let name = doc.key(property).into_owned();
                        let inner = Way { through_value: true, can_end: way.can_end || !required.contains(&name), in_all_of: false };
                        path.push(name);
                        self.read(doc, from, property.value, inner, path);
                        path.pop();
                    }
                }
                _ if SCHEMA_MAP_KEYS.contains(&key.as_str()) && kind == Kind::Object => {
                    for member in doc.object_entries(value) {
                        path.push(doc.key(member).into_owned());
                        self.read(doc, from, member.value, Way { through_value: true, can_end: true, in_all_of: false }, path);
                        path.pop();
                    }
                }
                _ if SCHEMA_LIST_KEYS.contains(&key.as_str()) && kind == Kind::Array => {
                    for (index, &member) in doc.array_items(value).iter().enumerate() {
                        path.push(index.to_string());
                        self.read(doc, from, member, Way { through_value: true, can_end: true, in_all_of: false }, path);
                        path.pop();
                    }
                }
                _ if SCHEMA_KEYS.contains(&key.as_str()) && kind == Kind::Object => {
                    self.read(doc, from, value, Way { through_value: true, can_end: true, in_all_of: false }, path);
                }
                _ => {}
            }
            path.pop();
        }
    }

    /// For each schema, the number of its cycle among the edges that `take`
    /// accepts, or `None` for a schema that is in no cycle. Two schemas have
    /// one number when each leads to the other.
    fn cycles(&self, take: impl Fn(&RefEdge) -> bool) -> Vec<Option<usize>> {
        let count = self.nodes.len();
        let mut forward: Vec<Vec<usize>> = vec![Vec::new(); count];
        let mut backward: Vec<Vec<usize>> = vec![Vec::new(); count];
        for edge in self.edges.iter().filter(|edge| take(edge)) {
            forward[edge.from].push(edge.to);
            backward[edge.to].push(edge.from);
        }
        // Kosaraju, with a list in place of the call stack: first the order in
        // which the walks of the schemas end, then the sets from the last one.
        let mut order: Vec<usize> = Vec::with_capacity(count);
        let mut seen = vec![false; count];
        for root in 0..count {
            if seen[root] {
                continue;
            }
            seen[root] = true;
            let mut open: Vec<(usize, usize)> = vec![(root, 0)];
            while let Some((node, next)) = open.pop() {
                match forward[node].get(next) {
                    Some(&to) => {
                        open.push((node, next + 1));
                        if !seen[to] {
                            seen[to] = true;
                            open.push((to, 0));
                        }
                    }
                    None => order.push(node),
                }
            }
        }
        let mut set: Vec<Option<usize>> = vec![None; count];
        let mut sizes: Vec<usize> = Vec::new();
        for &root in order.iter().rev() {
            if set[root].is_some() {
                continue;
            }
            let number = sizes.len();
            let mut size = 0;
            let mut open = vec![root];
            set[root] = Some(number);
            while let Some(node) = open.pop() {
                size += 1;
                for &from in &backward[node] {
                    if set[from].is_none() {
                        set[from] = Some(number);
                        open.push(from);
                    }
                }
            }
            sizes.push(size);
        }
        (0..count).map(|node| set[node].filter(|&number| sizes[number] > 1 || forward[node].contains(&node))).collect()
    }

    /// The `$ref`s of a cycle, each as the schema that has the keyword, in
    /// order. Skmtc keeps such a `$ref` in an `allOf` and does not merge its
    /// target (`parse.intersections`, by default `cycles`).
    fn kept_refs(&self) -> Vec<u32> {
        let all = self.cycles(|_| true);
        let mut kept: Vec<u32> = self.edges.iter().filter(|edge| all[edge.from].is_some() && all[edge.from] == all[edge.to]).map(|edge| edge.at).collect();
        kept.sort_unstable();
        kept
    }

    /// The cycles through members only, through required values only, and
    /// through each `$ref`.
    fn all_cycles(&self) -> [Vec<Option<usize>>; 3] {
        [self.cycles(|edge| !edge.through_value), self.cycles(|edge| !edge.can_end), self.cycles(|_| true)]
    }
}

/// A cycle where each way back goes through a required property, so a valid
/// value has no end. A cycle through members only is another case
/// (`skmtc-member-of-itself`). One result for each cycle, at its first schema
/// in the document.
pub fn required_cycle(doc: &Document) -> Vec<Finding> {
    let graph = RefGraph::of(doc);
    let [members, required, _] = graph.all_cycles();
    let mut found = Vec::new();
    for (node, (_, path)) in graph.nodes.iter().enumerate() {
        let is_first = !required[..node].contains(&required[node]);
        if required[node].is_some() && members[node].is_none() && is_first {
            found.push(Finding {
                path: path.clone(),
                message: "No value with an end is valid for this schema: each way back to it goes through a required property. Skmtc reads the schema as it is written. Make one property of the cycle optional.".to_string(),
            });
        }
    }
    found
}

/// A `$ref` in an `allOf` whose target leads back to the schema that the
/// `allOf` is in. Skmtc keeps such a `$ref` (`parse.intersections`, by
/// default `cycles`).
pub fn allof_member_in_cycle(doc: &Document) -> Vec<Finding> {
    let graph = RefGraph::of(doc);
    let [members, _, all] = graph.all_cycles();
    let mut found = Vec::new();
    for edge in &graph.edges {
        let is_in_cycle = all[edge.from].is_some() && all[edge.from] == all[edge.to];
        let is_member_of_itself = members[edge.from].is_some() && members[edge.from] == members[edge.to];
        if edge.in_all_of && is_in_cycle && !is_member_of_itself {
            found.push(Finding {
                path: edge.path.clone(),
                message: "The target of this \"$ref\" leads back to the schema that has this \"allOf\", so a merge of the two can need its own result. The setting \"parse.intersections\" in skmtc.config.json controls what Skmtc does with it:\n- \"cycles\" (the default): Skmtc keeps the \"$ref\". A generator gets an intersection of the \"$ref\" and the other members.\n- \"merge\": Skmtc merges the target where it can. A merge that needs its own result removes the schema.\n- \"all\": Skmtc keeps each \"$ref\" of an \"allOf\", also where the target does not lead back.".to_string(),
            });
        }
    }
    found
}

pub fn callbacks(doc: &Document) -> Vec<Finding> {
    let mut found = Vec::new();
    for (path, id) in places(doc).operations {
        if doc.get(id, "callbacks").is_some() {
            let path = path.into_iter().chain(["callbacks".to_string()]).collect();
            found.push(Finding { path, message: "\"callbacks\" are requests that the API sends to the client. Skmtc has no form for them: generators get the operation without its callbacks.".to_string() });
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
            let message = format!("\"additionalOperations\" has the operations with a method that OpenAPI has no field for, here \"{method}\". Skmtc has no form for such a method, and leaves this operation out.");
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
            found.push(Finding { path, message: "With \"mutualTLS\" the client proves who it is with a certificate. Skmtc has no form for it: it removes this security scheme, and keeps the operations that name it.".to_string() });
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
    /// The rule, the path and the message of each result for the schemas of a document.
    fn messages(openapi: &str, schemas: &str) -> Vec<(String, String, String)> {
        let source = format!(r#"{{"openapi":"{openapi}","info":{{"title":"t","version":"1"}},"paths":{{}},"components":{{"schemas":{schemas}}}}}"#);
        let ruleset = std::fs::read_to_string(format!("{}/fixtures/edge-cases/ruleset.yaml", env!("CARGO_MANIFEST_DIR"))).expect("a ruleset");
        let mut session = Session::new("", source).expect("a document");
        session.set_ruleset("/ruleset.yaml", ruleset);
        let in_schemas = |path: &[String]| path.get(2..).map(|rest| rest.join("/"));
        session.ready().lint().iter().filter_map(|result| Some((result.code.to_string(), in_schemas(&result.path)?, result.message.to_string()))).collect()
    }

    const NOT: &str = r#"{"type":"string","not":{"type":"string","enum":["a"]}}"#;
    const IN_MEMBER: &str = "Skmtc leaves the member of the";
    const NO_MEMBER: &str = "Skmtc removes this schema, and everything that refers to it.";

    #[test]
    fn the_message_of_a_not_names_the_case_and_the_setting() {
        let found = messages("3.1.0", &format!(r#"{{"Plain":{NOT},"X":{{"oneOf":[{NOT},{{"type":"boolean"}}]}},"Y":{{"anyOf":[{NOT}]}}}}"#));
        let [(rule, path, plain), (_, in_one_of, one_of), (_, _, any_of)] = found.as_slice() else { panic!("three results: {found:?}") };
        assert_eq!((rule.as_str(), path.as_str(), in_one_of.as_str()), ("skmtc-not", "Plain/not", "X/oneOf/0/not"));
        let case = "\"not\" says which values are not valid. Generated code has no type for \"each value but these\", and can do few useful checks with it. The setting \"parse.not\" in skmtc.config.json controls what Skmtc does with it:\n- \"strict\" (the default): ";
        assert!(plain.starts_with(&format!("{case}Skmtc removes this schema, and everything that refers to it.\n- \"unknown\": Skmtc keeps the schema and reads \"not\" as any value. See https://")), "{plain}");
        assert!(one_of.starts_with(&format!("{case}Skmtc leaves the member of the \"oneOf\" that has this out of the union, and removes the schema when the union has no member left.\n- \"unknown\": Skmtc keeps the member and reads \"not\" as any value. See https://")), "{one_of}");
        assert!(any_of.contains("leaves the member of the \"anyOf\" that has this out of the union"), "{any_of}");
    }

    #[test]
    fn the_message_of_a_conflict_names_the_case_and_the_setting() {
        let types = r#"{"allOf":[{"type":"string"},{"type":"number"}]}"#;
        let enums = r#"{"allOf":[{"type":"string","enum":["a"]},{"type":"string","enum":["b"]}]}"#;
        let found = messages("3.1.0", &format!(r#"{{"Plain":{types},"X":{{"oneOf":[{types},{{"type":"boolean"}}]}},"Y":{{"oneOf":[{enums},{{"type":"boolean"}}]}}}}"#));
        let [(type_rule, _, plain), (_, _, of_types), (enum_rule, _, of_enums)] = found.as_slice() else { panic!("three results: {found:?}") };
        assert_eq!((type_rule.as_str(), enum_rule.as_str()), ("skmtc-allof-type-conflict", "skmtc-allof-enum-conflict"));
        let case = "Members of this \"allOf\" have the types \"string\" and \"number\", so no value is valid for the schema. The setting \"parse.allOf\" in skmtc.config.json controls what Skmtc does with it:\n- \"strict\" (the default): ";
        assert!(plain.starts_with(&format!("{case}Skmtc removes this schema, and everything that refers to it.\n- \"latestWins\": Skmtc keeps the schema and the later member wins where the two contradict. See https://")), "{plain}");
        assert!(of_types.starts_with(&format!("{case}Skmtc leaves the member of the \"oneOf\" that has this out of the union, and removes the schema when the union has no member left.\n- \"latestWins\": Skmtc keeps the member and the later member wins where the two contradict. See https://")), "{of_types}");
        assert!(of_enums.starts_with("Two members of this \"allOf\" have an \"enum\", and the two share no value, so no value is valid for the schema. The setting \"parse.allOf\" in skmtc.config.json controls") && of_enums.contains("\n- \"latestWins\": Skmtc keeps the member with the \"enum\" of the later member."), "{of_enums}");
    }

    #[test]
    fn a_conflict_at_a_property_is_about_that_property() {
        let schemas = r#"{"X":{"allOf":[{"type":"object","properties":{"id":{"type":"number"}}},{"type":"object","properties":{"id":{"type":"string"}}}]}}"#;
        let found = messages("3.1.0", schemas);
        let [(_, _, message)] = found.as_slice() else { panic!("one result: {found:?}") };
        assert!(message.starts_with("Members of this \"allOf\" have the types \"number\" and \"string\" at the property \"id\", so no value is valid there. The setting"), "{message}");

        // A place in the items of an array is no property, and a value with no item is valid.
        let in_items = r#"{"X":{"allOf":[{"type":"array","items":{"type":"number"}},{"type":"array","items":{"type":"string"}}]},"Y":{"allOf":[{"type":"object","properties":{"kinds":{"type":"array","items":{"type":"string","enum":["a"]}}}},{"type":"object","properties":{"kinds":{"type":"array","items":{"type":"string","enum":["b"]}}}}]}}"#;
        let found = messages("3.1.0", in_items);
        let of = |rule: &str| found.iter().find(|(code, _, _)| code == rule).map(|(_, _, message)| message.clone()).unwrap_or_default();
        assert!(of("skmtc-allof-type-conflict").starts_with("Members of this \"allOf\" have the types \"number\" and \"string\" in the items, so no value is valid there. The setting"), "{}", of("skmtc-allof-type-conflict"));
        assert!(of("skmtc-allof-enum-conflict").starts_with("Two members of this \"allOf\" have an \"enum\" at the property \"kinds[]\", and the two share no value, so no value is valid there. The setting \"parse.allOf\""), "{}", of("skmtc-allof-enum-conflict"));
    }

    #[test]
    fn the_message_of_an_all_of_member_in_a_cycle_has_each_value_of_the_setting() {
        let schemas = r##"{"A":{"allOf":[{"$ref":"#/components/schemas/B"},{"type":"object"}]},"B":{"type":"object","properties":{"a":{"$ref":"#/components/schemas/A"}}}}"##;
        let found = messages("3.1.0", schemas);
        let cycle: Vec<_> = found.iter().filter(|(rule, _, _)| rule == "skmtc-allof-member-in-cycle").collect();
        let [(_, _, message)] = cycle.as_slice() else { panic!("one result: {found:?}") };
        assert!(message.starts_with("The target of this \"$ref\" leads back to the schema that has this \"allOf\", so a merge of the two can need its own result. The setting \"parse.intersections\" in skmtc.config.json controls what Skmtc does with it:\n- \"cycles\" (the default): Skmtc keeps the \"$ref\". A generator gets an intersection of the \"$ref\" and the other members.\n"), "{message}");
        assert!(message.contains("\n- \"merge\": Skmtc merges the target where it can. A merge that needs its own result removes the schema.\n- \"all\": Skmtc keeps each \"$ref\" of an \"allOf\", also where the target does not lead back. See https://"), "{message}");
    }

    #[test]
    fn a_message_names_the_keyword_of_its_own_result() {
        let bounds = messages("3.0.3", r#"{"Low":{"type":"number","exclusiveMinimum":1},"High":{"type":"number","exclusiveMaximum":9}}"#);
        let of = |found: &[(String, String, String)], name: &str| found.iter().find(|(_, path, _)| path.starts_with(&format!("{name}/"))).map(|(_, _, message)| message.clone()).unwrap_or_default();
        assert!(of(&bounds, "Low").contains("Write the number as \"minimum\", with \"exclusiveMinimum: true\"."), "{}", of(&bounds, "Low"));
        assert!(of(&bounds, "High").contains("Write the number as \"maximum\", with \"exclusiveMaximum: true\"."), "{}", of(&bounds, "High"));

        let types = messages("3.1.0", r#"{"S":{"pattern":"a"},"N":{"multipleOf":2},"A":{"uniqueItems":true},"O":{"minProperties":1}}"#);
        for (name, of_type) in [("S", "a string"), ("N", "a number"), ("A", "an array"), ("O", "an object")] {
            assert!(of(&types, name).contains(&format!("says something about {of_type} only, and this schema has no \"type\"")), "{name}: {}", of(&types, name));
        }

        let keywords = messages("3.1.0", r#"{"X":{"type":"object","patternProperties":{"^a":{"type":"string"}},"propertyNames":{"type":"string"},"dependentRequired":{"a":["b"]}}}"#);
        let texts: Vec<&str> = keywords.iter().filter(|(rule, _, _)| rule == "skmtc-keyword-not-read").map(|(_, _, message)| message.as_str()).collect();
        assert!(texts.iter().any(|text| text.starts_with("\"patternProperties\" gives a schema to each property whose name matches a pattern. Skmtc has no form for that. Skmtc reads the schema without it.")), "{texts:?}");
        assert!(texts.iter().any(|text| text.starts_with("\"propertyNames\" is a schema for the names of the properties.")), "{texts:?}");
        assert!(texts.iter().any(|text| text.starts_with("\"dependentRequired\" makes properties required only when another property is there.")), "{texts:?}");

        let others = messages("3.0.3", r##"{"Str":{"type":"string"},"D":{"type":"object","discriminator":{"propertyName":"kind"}},"T":{"type":"string","anyOf":[{"$ref":"#/components/schemas/Str"}]},"L":{"type":["string","null"]}}"##);
        let text = |rule: &str| others.iter().find(|(code, _, _)| code == rule).map(|(_, _, message)| message.clone()).unwrap_or_default();
        assert!(text("skmtc-keyword-not-read").starts_with("This \"discriminator\" is in a schema with no \"oneOf\" and no \"anyOf\". Skmtc reads a \"discriminator\" only beside one of them, and reads this schema without it."), "{}", text("skmtc-keyword-not-read"));
        assert!(text("skmtc-type-beside-single-ref").starts_with("This \"type\" is beside an \"anyOf\" of one \"$ref\". It can say the type of the target again, or it can limit the target. Skmtc has no decided reading for it, and what it does is not the same for each form. Do not depend on it: write the \"type\" in the target."), "{}", text("skmtc-type-beside-single-ref"));
        assert!(text("skmtc-type-list-in-3-0").contains("Write a \"oneOf\" with a schema for each type. For null, write \"nullable: true\"."), "{}", text("skmtc-type-list-in-3-0"));
    }

    #[test]
    fn a_member_with_an_enum_of_only_null_names_no_type() {
        let null_only = r#"{"type":"number","enum":[null],"nullable":true}"#;
        let text = r#"{"type":"string","nullable":true}"#;
        let schemas = format!(r#"{{"AtProperty":{{"allOf":[{{"type":"object","properties":{{"p":{null_only}}}}},{{"type":"object","properties":{{"p":{text}}}}}]}},"Members":{{"allOf":[{null_only},{text}]}},"Conflict":{{"allOf":[{{"type":"number","enum":[null,1]}},{{"type":"string"}}]}},"NullNotAllowed":{{"allOf":[{{"type":"number","enum":[null]}},{{"type":"string"}}]}}}}"#);
        for openapi in ["3.0.3", "3.1.0", "3.2.0"] {
            let found = messages(openapi, &schemas);
            let places: Vec<&str> = found.iter().filter(|(rule, _, _)| rule == "skmtc-allof-type-conflict").map(|(_, path, _)| path.as_str()).collect();
            assert_eq!(places, ["Conflict/allOf", "NullNotAllowed/allOf"], "{openapi}: {found:?}");
        }
    }

    #[test]
    fn a_required_of_false_is_to_remove() {
        let schemas = r#"{"X":{"type":"object","properties":{"a":{"type":"string","required":true},"b":{"type":"string","required":false}}}}"#;
        let found = messages("3.1.0", schemas);
        let of = |name: &str| found.iter().find(|(rule, path, _)| rule == "skmtc-required-boolean" && path.contains(&format!("/{name}/"))).map(|(_, _, message)| message.clone()).unwrap_or_default();
        assert!(of("a").contains("Put the name of this property in the \"required\" list of its object."), "{}", of("a"));
        assert!(of("b").contains("Remove it: a property is optional when its name is not in that list."), "{}", of("b"));
    }

    #[test]
    fn a_member_is_a_member_through_all_of_members_only() {
        let schemas = format!(
            r#"{{"Through":{{"oneOf":[{{"allOf":[{{"allOf":[{NOT},{{"type":"string"}}]}},{{"type":"string"}}]}}]}},"InUnion":{{"oneOf":[{{"oneOf":[{NOT}]}}]}},"Property":{{"oneOf":[{{"type":"object","properties":{{"p":{NOT}}}}}]}},"Items":{{"oneOf":[{{"type":"array","items":{NOT}}}]}},"Named":{{"type":"object","properties":{{"oneOf":{NOT},"0":{NOT}}}}},"Plain":{NOT},"InAllOf":{{"allOf":[{NOT},{{"type":"string"}}]}}}}"#
        );
        let found = messages("3.1.0", &schemas);
        let is_member = |name: &str| {
            let results: Vec<_> = found.iter().filter(|(rule, path, _)| rule == "skmtc-not" && path.starts_with(&format!("{name}/"))).collect();
            assert!(!results.is_empty(), "a result for {name}");
            results.iter().all(|(_, _, message)| message.contains(IN_MEMBER))
        };
        assert!(is_member("Through") && is_member("InUnion"));
        for name in ["Property", "Items", "Named", "Plain", "InAllOf"] {
            assert!(!is_member(name), "{name} is no member of a union");
            assert!(found.iter().any(|(_, path, message)| path.starts_with(&format!("{name}/")) && message.contains(NO_MEMBER)), "{name}");
        }
    }

    #[test]
    fn in_3_0_a_schema_with_a_ref_that_is_a_string_has_no_result() {
        let schemas = |reference: &str| format!(r#"{{"Obj":{{"type":"object"}},"X":{{"$ref":{reference},"not":{{"type":"string"}}}}}}"#);
        let count = |openapi: &str, reference: &str| messages(openapi, &schemas(reference)).iter().filter(|(rule, _, _)| rule == "skmtc-not").count();
        assert_eq!(count("3.0.3", r##""#/components/schemas/Obj""##), 0);
        assert_eq!(count("3.1.0", r##""#/components/schemas/Obj""##), 1);
        // A `$ref` that is no string is no reference.
        assert_eq!(count("3.0.3", "5"), 1);
    }

    #[test]
    fn a_member_of_a_union_with_another_type_than_the_type_beside_the_union_has_a_result() {
        let schemas = r##"{"X":{"type":"object","oneOf":[{"type":"string"},{"type":"object"}]},"Same":{"type":"number","anyOf":[{"type":"integer"},{"type":"number"}]},"NoType":{"oneOf":[{"type":"string"},{"type":"object"}]},"OneRef":{"type":"object","oneOf":[{"$ref":"#/components/schemas/Text"}]},"Text":{"type":"string"}}"##;
        let found = messages("3.1.0", schemas);
        let of_rule: Vec<_> = found.iter().filter(|(rule, _, _)| rule == "skmtc-type-beside-union-excludes-member").collect();
        let [(_, path, message)] = of_rule.as_slice() else { panic!("one result: {found:?}") };
        assert_eq!(path, "X/oneOf/0");
        assert!(message.starts_with("This member has the type \"string\", and the \"type\" beside the \"oneOf\" is \"object\". By the rules a value must have the two types, so no value is valid for the member. If a value of the member is valid, correct the \"type\" beside the \"oneOf\", or remove it. If not, remove the member. See https://"), "{message}");
    }

    // `List` leads back to `Node`, so the `$ref` of the member is in a cycle.
    #[test]
    fn a_member_in_a_ref_cycle_with_another_type_than_the_type_beside_the_union_has_a_result() {
        let schemas = r##"{"Node":{"type":"object","oneOf":[{"$ref":"#/components/schemas/List"},{"type":"object"}]},"List":{"type":"array","items":{"$ref":"#/components/schemas/Node"}}}"##;
        let found = messages("3.1.0", schemas);
        let paths: Vec<&str> = found.iter().filter(|(rule, _, _)| rule == "skmtc-type-beside-union-excludes-member").map(|(_, path, _)| path.as_str()).collect();
        assert_eq!(paths, ["Node/oneOf/0"]);
    }

    // Null is valid for `A`: the type beside the union allows it, and so
    // does the first member. No value is valid for the integer member.
    #[test]
    fn a_member_that_allows_null_beside_a_type_that_allows_null_is_no_case() {
        let in_3_1 = r##"{"A":{"type":["object","null"],"anyOf":[{"type":["string","null"]},{"type":"integer"}]}}"##;
        let in_3_0 = r##"{"A":{"type":"object","nullable":true,"anyOf":[{"type":"string","nullable":true},{"type":"integer"}]}}"##;
        for (openapi, schemas) in [("3.1.0", in_3_1), ("3.0.3", in_3_0)] {
            let found = messages(openapi, schemas);
            let of_rules: Vec<(&str, &str)> = found.iter().filter(|(rule, _, _)| rule.starts_with("skmtc-type-beside-union")).map(|(rule, path, _)| (rule.as_str(), path.as_str())).collect();
            assert_eq!(of_rules, [("skmtc-type-beside-union-excludes-member", "A/anyOf/1")], "{openapi}");
        }
    }

    // `Some` has a member of the type beside the union, and `OneMember` has
    // one member, which is no `$ref`.
    #[test]
    fn a_union_where_each_member_has_another_type_than_the_type_beside_it_has_one_result() {
        let schemas = r##"{"Page":{"type":"object","oneOf":[{"type":"string"},{"type":"array","items":{"type":"string"}}]},"Some":{"type":"object","oneOf":[{"type":"string"},{"type":"object"}]},"OneMember":{"type":"object","anyOf":[{"type":"string"}]}}"##;
        let found = messages("3.0.3", schemas);
        let of_each: Vec<(&str, &str)> = found.iter().filter(|(rule, _, _)| rule == "skmtc-type-beside-union-excludes-each-member").map(|(_, path, message)| (path.as_str(), message.as_str())).collect();
        let [(path, message), (of_one_member, _)] = of_each.as_slice() else { panic!("two results: {found:?}") };
        assert_eq!((*path, *of_one_member), ("Page/oneOf", "OneMember/anyOf"));
        assert!(message.starts_with("The \"type\" beside this \"oneOf\" is \"object\", and each member has another type. By the rules a value must have the type beside the union and the type of one member, so no value is valid for the schema. Correct the \"type\" beside the \"oneOf\", or remove it. See https://"), "{message}");
        let of_member: Vec<&str> = found.iter().filter(|(rule, _, _)| rule == "skmtc-type-beside-union-excludes-member").map(|(_, path, _)| path.as_str()).collect();
        assert_eq!(of_member, ["Some/oneOf/0"]);
    }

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
        assert!(!codes.is_empty());
        assert!(codes.iter().all(|code| code == "0 skmtc-not"));
    }

    #[test]
    fn a_ruleset_without_the_edge_cases_has_no_such_rule_to_change() {
        let (_, problems) = with_ruleset("extends: spectral:oas\nrules: {skmtc-not: off}\n");
        assert_eq!(problems, ["There is no rule \"skmtc-not\" to change."]);
    }

    #[test]
    fn a_message_ends_with_the_address_of_the_entry_for_its_rule() {
        let source = std::fs::read_to_string(format!("{}/fixtures/edge-cases/3.0.json", env!("CARGO_MANIFEST_DIR"))).expect("a fixture");
        let mut session = Session::new("", source).expect("a document");
        session.set_ruleset("/ruleset.yaml", "extends: [spectral:oas, skmtc:edge-cases]\n".to_string());
        let results = session.ready().lint();
        let not = results.iter().find(|result| result.code == "skmtc-not").expect("a result of skmtc-not");
        assert!(not.message.ends_with(" See https://docs.skmtc.dev/docs/openapi-edge-cases#skmtc-not"), "{}", not.message);
        let of_spectral = results.iter().filter(|result| !result.code.starts_with("skmtc-"));
        assert!(of_spectral.into_iter().all(|result| !result.message.contains("docs.skmtc.dev")));
    }

    #[test]
    fn runs_no_edge_case_rule_without_the_ruleset() {
        let source = std::fs::read_to_string(format!("{}/fixtures/edge-cases/3.0.json", env!("CARGO_MANIFEST_DIR"))).expect("a fixture");
        let doc = crate::doc::Document::parse(source).expect("a document");
        assert!(crate::lint::lint(&doc).iter().all(|result| !result.code.starts_with("skmtc-")));
    }
}
