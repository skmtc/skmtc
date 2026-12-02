//! The step from OpenAPI 3.1 to 3.0.
//!
//! It follows `deno/openapi-down-convert` (a port of
//! apiture/openapi-down-convert), with two differences. That converter finds
//! schemas by the key names `schema` and `schemas` at any place; this step
//! walks the known structure of an OpenAPI document, so a property or an
//! example with such a name is safe. And where that converter deletes a
//! keyword or stops with an error, this step keeps the keyword as an `x-`
//! extension and adds a note.

use std::collections::HashMap;

use skmtc_overlays::value::Value;

use crate::note::Note;
use crate::util;
use crate::version::Version;

/// How deep the step follows nested schemas and callbacks. Parts below this
/// depth stay as they are, so no document can use up the stack.
const MAX_DEPTH: usize = 1024;

/// Schema keywords of JSON Schema 2020-12 that the Schema Object of 3.0 does
/// not have, each with the extension that keeps it.
const MOVED_KEYWORDS: [(&str, &str); 21] = [
    ("$comment", "x-comment"),
    ("$id", "x-id"),
    ("$anchor", "x-anchor"),
    ("$dynamicAnchor", "x-dynamicAnchor"),
    ("$dynamicRef", "x-dynamicRef"),
    ("$vocabulary", "x-vocabulary"),
    ("$defs", "x-defs"),
    ("unevaluatedProperties", "x-unevaluatedProperties"),
    ("unevaluatedItems", "x-unevaluatedItems"),
    ("patternProperties", "x-patternProperties"),
    ("propertyNames", "x-propertyNames"),
    ("prefixItems", "x-prefixItems"),
    ("contains", "x-contains"),
    ("minContains", "x-minContains"),
    ("maxContains", "x-maxContains"),
    ("if", "x-if"),
    ("then", "x-then"),
    ("else", "x-else"),
    ("dependentSchemas", "x-dependentSchemas"),
    ("dependentRequired", "x-dependentRequired"),
    ("contentSchema", "x-contentSchema"),
];

/// The fixed fields of the Schema Object of 3.0. Any other key of a schema,
/// except an `x-` extension, makes the document invalid in 3.0.
const SCHEMA_FIELDS: [&str; 36] = [
    "title",
    "multipleOf",
    "maximum",
    "exclusiveMaximum",
    "minimum",
    "exclusiveMinimum",
    "maxLength",
    "minLength",
    "pattern",
    "maxItems",
    "minItems",
    "uniqueItems",
    "maxProperties",
    "minProperties",
    "required",
    "enum",
    "type",
    "allOf",
    "oneOf",
    "anyOf",
    "not",
    "items",
    "properties",
    "additionalProperties",
    "description",
    "format",
    "default",
    "nullable",
    "discriminator",
    "readOnly",
    "writeOnly",
    "xml",
    "externalDocs",
    "example",
    "deprecated",
    "$ref",
];

/// The keywords that other parts of the step handle, each with its own note
/// when it has to stay.
const HANDLED_KEYWORDS: [&str; 5] = ["examples", "contentEncoding", "contentMediaType", "prefixItems", "$schema"];

/// The keywords that look at the properties of an object in the same place
/// as `unevaluatedProperties`. With none of them, `unevaluatedProperties`
/// means what `additionalProperties` means.
const IN_PLACE_KEYWORDS: [&str; 11] = [
    "allOf",
    "anyOf",
    "oneOf",
    "$ref",
    "$dynamicRef",
    "$recursiveRef",
    "if",
    "then",
    "else",
    "dependentSchemas",
    "patternProperties",
];

pub fn convert(document: &mut Value, notes: &mut Vec<Note>) {
    util::remove(document, "swagger");
    util::remove(document, "openapi");
    let Value::Object(members) = document else {
        return;
    };
    members.insert(0, ("openapi".into(), util::string(Version::V3_0.text())));

    let mut step = Step { notes, mutual_tls: Vec::new(), role_schemes: Vec::new(), moves: HashMap::new(), removed: HashMap::new(), anchors: Vec::new() };
    step.document(document);
    // The references are rewritten last, when every place that moves is
    // known: a reference can come before the place it points to.
    step.rewrite_refs(document);
}

/// A place that the step moved, so that a `$ref` to it can follow.
struct Move {
    /// How many parts before the last one change as well.
    back: usize,
    /// The new parts in the place of the last `back + 1` parts, as pointer
    /// parts (with `~0` and `~1`).
    to: Vec<String>,
    /// Whether the step moved the place before it walked the parts below
    /// it, so that the moves below are known by the new pointer.
    walked_at_new_place: bool,
}

struct Step<'a> {
    notes: &'a mut Vec<Note>,
    /// The names of the `mutualTLS` security schemes. The step takes them out
    /// of each security requirement.
    mutual_tls: Vec<Box<str>>,
    /// The names of the security schemes that are not `oauth2` or
    /// `openIdConnect`. In 3.0 their security requirements have no roles.
    role_schemes: Vec<Box<str>>,
    /// The places that moved, by their pointer as the walk saw it.
    moves: HashMap<String, Move>,
    /// The places that the step removed, by their pointer as the walk saw
    /// them, with what each one was. A reference to one of them no longer
    /// finds its schema.
    removed: HashMap<String, Gone>,
    /// Each `$anchor` with the pointer of its schema as the walk saw it.
    anchors: Vec<(String, String)>,
}

impl Step<'_> {
    fn document(&mut self, document: &mut Value) {
        const ROOT: &str = "#";

        self.keep_as_extension(document, "jsonSchemaDialect", "x-jsonSchemaDialect", ROOT);

        if let Some(info) = util::get_mut(document, "info") {
            self.keep_as_extension(info, "summary", "x-summary", "#/info");
            if let Some(license) = util::get_mut(info, "license") {
                self.keep_as_extension(license, "identifier", "x-identifier", "#/info/license");
            }
        }

        // The schemes go first: the security requirements of the operations
        // need their names.
        if let Some(components) = util::get_mut(document, "components") {
            self.move_mutual_tls(components);
            self.role_schemes = role_schemes(components);
        }
        self.security(document, ROOT);

        self.each(document, "paths", ROOT, |step, item, at| step.path_item(item, at, 0));
        // 3.0 must have `paths`. 3.1 can leave it out.
        if document.get("paths").is_none() {
            util::set(document, "paths", Value::Object(Vec::new()));
        }

        // The names of webhooks are free, as are those of components.
        self.each_named(document, "webhooks", ROOT, |step, item, at| step.path_item(item, at, 0));
        self.keep_as_extension(document, "webhooks", "x-webhooks", ROOT);

        if let Some(components) = util::get_mut(document, "components") {
            self.components(components);
        }
    }

    fn components(&mut self, components: &mut Value) {
        const AT: &str = "#/components";

        // A component can have any name, also one that starts with `x-`.
        self.each_named(components, "schemas", AT, |step, schema, at| step.schema(schema, at, 0));
        self.each_named(components, "responses", AT, |step, response, at| step.response(response, at, 0));
        self.each_named(components, "parameters", AT, |step, parameter, at| step.parameter(parameter, at, 0));
        self.each_named(components, "headers", AT, |step, header, at| step.parameter(header, at, 0));
        self.each_named(components, "requestBodies", AT, |step, body, at| step.request_body(body, at, 0));
        self.each_named(components, "examples", AT, |step, example, at| {
            step.reference(example, at);
        });
        self.each_named(components, "securitySchemes", AT, |step, scheme, at| {
            step.reference(scheme, at);
        });
        self.each_named(components, "links", AT, |step, link, at| step.link(link, at));
        self.each_named(components, "callbacks", AT, |step, callback, at| step.callback(callback, at, 0));
        self.each_named(components, "pathItems", AT, |step, item, at| step.path_item(item, at, 0));
        self.keep_as_extension(components, "pathItems", "x-pathItems", AT);
    }

    // ---------------------------------------------------------------------
    // The parts of a document that can hold a schema.
    // ---------------------------------------------------------------------

    fn path_item(&mut self, item: &mut Value, pointer: &str, depth: usize) {
        if depth > MAX_DEPTH || util::members(item).is_none() {
            return;
        }
        // A Path Item of 3.0 can have operations next to its `$ref`, so the
        // other keys stay.
        self.each_item(item, "parameters", pointer, |step, parameter, at| step.parameter(parameter, at, depth));
        for method in util::METHODS {
            if let Some(operation) = util::get_mut(item, method) {
                self.operation(operation, &util::child_pointer(pointer, method), depth);
            }
        }
    }

    fn operation(&mut self, operation: &mut Value, pointer: &str, depth: usize) {
        if util::members(operation).is_none() {
            return;
        }
        self.each_item(operation, "parameters", pointer, |step, parameter, at| step.parameter(parameter, at, depth));
        if let Some(body) = util::get_mut(operation, "requestBody") {
            self.request_body(body, &util::child_pointer(pointer, "requestBody"), depth);
        }
        if operation.get("responses").is_none() {
            let response = util::object(vec![("description", util::string(""))]);
            util::set(operation, "responses", util::object(vec![("default", response)]));
            self.notes.push(Note::info(
                pointer,
                "OpenAPI 3.0 must have `responses` in each operation. The operation now has an empty `default` response.",
            ));
        }
        self.each(operation, "responses", pointer, |step, response, at| step.response(response, at, depth));
        // The names of callbacks are free, so `x-done` is a callback too.
        self.each_named(operation, "callbacks", pointer, |step, callback, at| step.callback(callback, at, depth + 1));
        self.security(operation, pointer);
    }

    fn callback(&mut self, callback: &mut Value, pointer: &str, depth: usize) {
        if depth > MAX_DEPTH || self.reference(callback, pointer) {
            return;
        }
        let Some(members) = util::members_mut(callback) else {
            return;
        };
        for (expression, item) in members.iter_mut().filter(|(name, _)| !name.starts_with("x-")) {
            self.path_item(item, &util::child_pointer(pointer, expression), depth + 1);
        }
    }

    /// A Parameter Object or a Header Object: they keep their schema in the
    /// same places.
    fn parameter(&mut self, parameter: &mut Value, pointer: &str, depth: usize) {
        if self.reference(parameter, pointer) {
            return;
        }
        if let Some(schema) = util::get_mut(parameter, "schema") {
            self.schema(schema, &util::child_pointer(pointer, "schema"), depth + 1);
        }
        self.each_named(parameter, "content", pointer, |step, media, at| step.media_type(media, at, depth));
        self.examples_map(parameter, pointer);
    }

    fn request_body(&mut self, body: &mut Value, pointer: &str, depth: usize) {
        if self.reference(body, pointer) {
            return;
        }
        self.each_named(body, "content", pointer, |step, media, at| step.media_type(media, at, depth));
    }

    fn response(&mut self, response: &mut Value, pointer: &str, depth: usize) {
        if self.reference(response, pointer) {
            return;
        }
        self.each_named(response, "headers", pointer, |step, header, at| step.parameter(header, at, depth));
        self.each_named(response, "content", pointer, |step, media, at| step.media_type(media, at, depth));
        self.each_named(response, "links", pointer, |step, link, at| step.link(link, at));
    }

    fn media_type(&mut self, media: &mut Value, pointer: &str, depth: usize) {
        if let Some(schema) = util::get_mut(media, "schema") {
            self.schema(schema, &util::child_pointer(pointer, "schema"), depth + 1);
        }
        self.each_named(media, "encoding", pointer, |step, encoding, at| {
            step.each_named(encoding, "headers", at, |step, header, at| step.parameter(header, at, depth));
        });
        self.examples_map(media, pointer);
    }

    /// The `examples` map of a Media Type, a Parameter or a Header: each
    /// entry can be a Reference Object.
    fn examples_map(&mut self, parent: &mut Value, pointer: &str) {
        self.each_named(parent, "examples", pointer, |step, example, at| {
            step.reference(example, at);
        });
    }

    fn link(&mut self, link: &mut Value, pointer: &str) {
        // The `operationRef` of a link is rewritten with the other
        // references at the end.
        self.reference(link, pointer);
    }

    /// Handles a Reference Object in a place that is not a schema. Returns
    /// whether `value` is one.
    ///
    /// 3.1 lets a reference give its own `summary` and `description`. 3.0
    /// ignores all that is next to `$ref`.
    fn reference(&mut self, value: &mut Value, pointer: &str) -> bool {
        if !matches!(value.get("$ref"), Some(Value::String(_))) {
            return false;
        }
        // The extensions stay on purpose: 3.0 ignores what is next to a
        // `$ref`, so they make no change of meaning, and they keep what the
        // source said.
        let mut moved = false;
        for (key, extension) in [("summary", "x-summary"), ("description", "x-description")] {
            if value.get(extension).is_none() {
                moved |= util::rename(value, key, extension);
            }
        }
        if moved {
            self.notes.push(Note::warning(
                pointer,
                "OpenAPI 3.0 ignores the `summary` and the `description` next to a `$ref`. They are kept as `x-summary` and `x-description`.",
            ));
        }
        true
    }

    // ---------------------------------------------------------------------
    // Security.
    // ---------------------------------------------------------------------

    /// Moves the `mutualTLS` security schemes, which 3.0 does not have, to
    /// `components.x-securitySchemes`.
    fn move_mutual_tls(&mut self, components: &mut Value) {
        const AT: &str = "#/components/securitySchemes";
        // The names that `x-securitySchemes` has already. A scheme with such
        // a name stays where it is, as two members with one name would make
        // one of them get lost. When the extension is not an object, no
        // scheme can go there.
        let taken: Option<Vec<Box<str>>> = match components.get("x-securitySchemes") {
            None => Some(Vec::new()),
            Some(Value::Object(members)) => Some(members.iter().map(|(name, _)| name.clone()).collect()),
            Some(_) => None,
        };
        let Some(schemes) = util::get_mut(components, "securitySchemes").and_then(util::members_mut) else {
            return;
        };
        let mut moved = Vec::new();
        let mut kept = Vec::new();
        for (name, scheme) in std::mem::take(schemes) {
            if util::str_at(&scheme, "type") != Some("mutualTLS") {
                kept.push((name, scheme));
                continue;
            }
            let pointer = util::child_pointer(AT, &name);
            if taken.as_ref().is_some_and(|taken| !taken.contains(&name)) {
                self.notes.push(Note::warning(
                    pointer,
                    "OpenAPI 3.0 has no `mutualTLS` security scheme. The scheme is kept in `components.x-securitySchemes`, and the security requirements no longer name it. Each `security` that named it is kept as `x-security`.",
                ));
                self.moved(AT, &name, 1, vec!["x-securitySchemes".to_string(), util::pointer_part(&name)], false);
                self.mutual_tls.push(name.clone());
                moved.push((name, scheme));
            } else {
                self.notes.push(Note::warning(
                    pointer,
                    "OpenAPI 3.0 has no `mutualTLS` security scheme. `components.x-securitySchemes` has no free place for it, so the scheme stays.",
                ));
                kept.push((name, scheme));
            }
        }
        *schemes = kept;
        if moved.is_empty() {
            return;
        }
        match util::get_mut(components, "x-securitySchemes").and_then(util::members_mut) {
            Some(members) => members.extend(moved),
            None => util::set(components, "x-securitySchemes", Value::Object(moved)),
        }
    }

    /// Makes the `security` of the document or of an operation say what 3.0
    /// can say, and keeps the source as `x-security` when it changes.
    ///
    /// The `mutualTLS` schemes go: a requirement that named only such
    /// schemes goes away, as an empty object would say that a call needs no
    /// security. And the roles of a scheme that is not `oauth2` or
    /// `openIdConnect` go, as 3.0 says that its list MUST be empty.
    fn security(&mut self, parent: &mut Value, pointer: &str) {
        let Some(Value::Array(requirements)) = parent.get("security") else {
            return;
        };
        let names_mutual_tls = requirements.iter().any(|requirement| {
            util::members(requirement).is_some_and(|members| members.iter().any(|(name, _)| self.mutual_tls.contains(name)))
        });
        let has_roles = requirements.iter().any(|requirement| {
            util::members(requirement).is_some_and(|members| {
                members.iter().any(|(name, roles)| {
                    self.role_schemes.contains(name) && matches!(roles, Value::Array(roles) if !roles.is_empty())
                })
            })
        });
        if !names_mutual_tls && !has_roles {
            return;
        }
        let was_empty = requirements.is_empty();
        let kept = parent.get("x-security").is_none();
        if kept {
            let source = Value::Array(requirements.clone());
            util::set(parent, "x-security", source);
        }
        let Some(Value::Array(requirements)) = util::get_mut(parent, "security") else {
            return;
        };
        requirements.retain_mut(|requirement| match requirement {
            Value::Object(members) => {
                let before = members.len();
                members.retain(|(name, _)| !self.mutual_tls.contains(name));
                for (name, roles) in members.iter_mut() {
                    if self.role_schemes.contains(name) && matches!(roles, Value::Array(_)) {
                        *roles = Value::Array(Vec::new());
                    }
                }
                !(members.is_empty() && before > 0)
            }
            _ => true,
        });
        let is_empty = requirements.is_empty();

        let source = if kept {
            " The source requirements are kept as `x-security`."
        } else {
            " `x-security` is in use, so the source requirements are not kept."
        };
        let at = util::child_pointer(pointer, "security");
        if has_roles {
            self.notes.push(Note::warning(
                &at,
                format!("OpenAPI 3.0 takes roles in a security requirement only for `oauth2` and `openIdConnect` schemes. The roles of the other schemes are removed.{source}"),
            ));
        }
        // 3.0 has no way to say that a call needs a client certificate. The
        // empty list says that it needs no security, so the reader must know.
        if is_empty && !was_empty {
            self.notes.push(Note::warning(
                &at,
                format!("Each security requirement named only `mutualTLS` schemes, which OpenAPI 3.0 does not have. `security` is now empty, and in OpenAPI 3.0 that says that the call needs no security.{source}"),
            ));
        }
    }

    // ---------------------------------------------------------------------
    // Schemas.
    // ---------------------------------------------------------------------

    fn schema(&mut self, schema: &mut Value, pointer: &str, depth: usize) {
        if depth > MAX_DEPTH {
            return;
        }
        match schema {
            // 3.0 has no boolean schemas. These objects say the same.
            Value::Bool(true) => {
                *schema = Value::Object(Vec::new());
                return;
            }
            Value::Bool(false) => {
                *schema = util::object(vec![("not", Value::Object(Vec::new()))]);
                return;
            }
            Value::Object(_) => {}
            _ => return,
        }

        let has_items = self.this_schema(schema, pointer, depth);

        // The nested schemas come before the renames, so that the pointers of
        // their notes are places of the source document. The schemas in the
        // keywords that become extensions are converted too: a reader of the
        // extension gets schemas of 3.0, and their references follow the
        // places that move.
        for key in ["properties", "$defs", "patternProperties", "dependentSchemas"] {
            self.each_named(schema, key, pointer, |step, child, at| step.schema(child, at, depth + 1));
        }
        for key in ["items", "not", "additionalProperties"] {
            if key == "items" && has_items {
                continue;
            }
            // `additionalProperties: true` and `false` are valid in 3.0.
            let keeps_boolean = key == "additionalProperties";
            if let Some(child) = util::get_mut(schema, key)
                && !(keeps_boolean && matches!(child, Value::Bool(_)))
            {
                self.schema(child, &util::child_pointer(pointer, key), depth + 1);
            }
        }
        // An extension keeps a boolean schema as it is: no 3.0 tool reads it
        // as a schema, and `x-unevaluatedProperties: false` says the most.
        for key in
            ["if", "then", "else", "contains", "propertyNames", "unevaluatedProperties", "unevaluatedItems", "contentSchema"]
        {
            if let Some(child) = util::get_mut(schema, key)
                && !matches!(child, Value::Bool(_))
            {
                self.schema(child, &util::child_pointer(pointer, key), depth + 1);
            }
        }
        for key in ["allOf", "oneOf", "anyOf", "prefixItems"] {
            self.each_item(schema, key, pointer, |step, child, at| step.schema(child, at, depth + 1));
        }

        self.keywords_and_ref(schema, pointer);
    }

    /// Converts the keywords of one schema after its nested schemas, and
    /// then its `$ref`. Never inlined, as `this_schema`.
    #[inline(never)]
    fn keywords_and_ref(&mut self, schema: &mut Value, pointer: &str) {
        // The extensions that the source had next to a `$ref`. The ones that
        // the step makes from keywords of 2020-12 are not among them.
        let source_extensions: Vec<Box<str>> = match util::members(schema) {
            Some(members) if schema.get("$ref").is_some() => {
                members.iter().filter(|(name, _)| name.starts_with("x-")).map(|(name, _)| name.clone()).collect()
            }
            _ => Vec::new(),
        };
        self.keywords(schema, pointer);
        // The members of `allOf` were walked at their places of the source,
        // before the `$ref` went in front of them.
        let shifted = schema_ref(schema, &source_extensions);
        if shifted > 0 {
            let all_of = util::child_pointer(pointer, "allOf");
            for index in 0..shifted {
                self.moved(&all_of, &index.to_string(), 0, vec![(index + 1).to_string()], false);
            }
        }
    }

    /// Converts the keywords of one schema, before its nested schemas.
    /// Returns whether it gave `items` its value of 3.0 already.
    ///
    /// It is a function of its own, never inlined, so that its locals are
    /// not in each frame of the recursion through `schema`.
    #[inline(never)]
    fn this_schema(&mut self, schema: &mut Value, pointer: &str, depth: usize) -> bool {
        if let Some(anchor) = util::str_at(schema, "$anchor") {
            self.anchors.push((anchor.to_string(), pointer.to_string()));
        }
        const_to_enum(schema);
        self.unevaluated_properties(schema, pointer);
        self.single_type(schema, pointer);
        // The members are walked after this, at their new places.
        for (key, from, to) in fold_null_members(schema) {
            let group = util::child_pointer(pointer, key);
            match to {
                Some(to) => self.moved(&group, &from.to_string(), 0, vec![to.to_string()], true),
                None => {
                    self.removed.insert(util::child_pointer(&group, &from.to_string()), Gone::NullMember);
                }
            }
        }
        self.empty_lists(schema, pointer);
        exclusive_bound(schema, "minimum", "exclusiveMinimum", true);
        exclusive_bound(schema, "maximum", "exclusiveMaximum", false);
        self.examples(schema, pointer);
        self.content(schema, pointer);
        let has_items = self.prefix_items(schema, pointer, depth);
        // 3.0 says that `items` MUST be there for an array. With no `items`
        // any item is valid, and `{}` says the same.
        if util::str_at(schema, "type") == Some("array") && schema.get("items").is_none() {
            util::set(schema, "items", Value::Object(Vec::new()));
        }
        has_items
    }

    /// `unevaluatedProperties` becomes `additionalProperties` when no other
    /// keyword looks at the properties in the same place. Then the two mean
    /// the same (JSON Schema 2020-12, 11.3), and the closed object stays
    /// closed in 3.0.
    fn unevaluated_properties(&mut self, schema: &mut Value, pointer: &str) {
        if schema.get("unevaluatedProperties").is_none()
            || schema.get("additionalProperties").is_some()
            || IN_PLACE_KEYWORDS.iter().any(|key| schema.get(key).is_some())
        {
            return;
        }
        util::rename(schema, "unevaluatedProperties", "additionalProperties");
        self.moved(pointer, "unevaluatedProperties", 0, vec!["additionalProperties".to_string()], true);
    }

    /// 3.0 takes `required` and `enum` only with one value or more. An empty
    /// `required` says nothing, so it goes. An empty `enum` takes no value,
    /// which `not: {}` says too.
    fn empty_lists(&mut self, schema: &mut Value, pointer: &str) {
        if matches!(schema.get("required"), Some(Value::Array(names)) if names.is_empty()) {
            util::remove(schema, "required");
        }
        if !matches!(schema.get("enum"), Some(Value::Array(values)) if values.is_empty()) {
            return;
        }
        let nothing = || util::object(vec![("not", Value::Object(Vec::new()))]);
        match (schema.get("not").is_some(), util::get_mut(schema, "allOf")) {
            (false, _) => {
                util::rename(schema, "enum", "not");
                util::set(schema, "not", Value::Object(Vec::new()));
            }
            (true, Some(Value::Array(all_of))) => {
                all_of.push(nothing());
                util::remove(schema, "enum");
            }
            (true, None) => {
                util::rename(schema, "enum", "allOf");
                util::set(schema, "allOf", Value::Array(vec![nothing()]));
            }
            // `allOf` is not a list: leave the schema.
            (true, Some(_)) => return,
        }
        self.notes.push(Note::info(
            util::child_pointer(pointer, "enum"),
            "OpenAPI 3.0 takes an `enum` only with one value or more. The empty `enum` takes no value, so it is now `not: {}`, which takes no value too.",
        ));
    }

    /// `type: [..]` and `type: "null"` become one `type` and `nullable`.
    ///
    /// 3.0 reads `nullable` only next to a `type`, so `nullable` always goes
    /// into a schema with a `type`.
    fn single_type(&mut self, schema: &mut Value, pointer: &str) {
        let mut names: Vec<Box<str>> = Vec::new();
        let mut has_null = false;
        match schema.get("type") {
            Some(Value::String(name)) if &**name == "null" => has_null = true,
            Some(Value::Array(types)) if !types.is_empty() => {
                for entry in types {
                    match entry {
                        Value::String(name) if &**name == "null" => has_null = true,
                        // `[string, null]` with the JSON value `null` can
                        // only mean the type `null`.
                        Value::Null => has_null = true,
                        Value::String(name) if !names.contains(name) => names.push(name.clone()),
                        Value::String(_) => {}
                        // Not a list of type names: leave it.
                        _ => return,
                    }
                }
            }
            _ => return,
        }

        match names.as_slice() {
            // Only `null` is valid.
            [] => null_only(schema),
            [name] => {
                util::set(schema, "type", Value::String(name.clone()));
                if has_null {
                    util::set(schema, "nullable", Value::Bool(true));
                }
            }
            // Keywords such as `minLength` look only at values of their own
            // type, so they can stay next to the `anyOf`.
            _ => {
                let has_any_of = schema.get("anyOf").is_some();
                // The `items` of the array go into its member of the `anyOf`,
                // so that a reader of that member sees the type of the items.
                // With `prefixItems`, `items` means something else and stays.
                let move_items = !has_any_of && schema.get("prefixItems").is_none();
                let mut items = match move_items {
                    true if names.iter().any(|name| &**name == "array") => util::remove(schema, "items"),
                    _ => None,
                };
                let mut members = Vec::new();
                for (index, name) in names.iter().enumerate() {
                    let mut member = util::object(vec![("type", Value::String(name.clone()))]);
                    // The null case goes into the first member, which has a
                    // type: next to the `anyOf`, 3.0 would ignore it.
                    if has_null && index == 0 {
                        util::set(&mut member, "nullable", Value::Bool(true));
                    }
                    if &**name == "array"
                        && let Some(items) = items.take()
                    {
                        util::set(&mut member, "items", items);
                        let to = vec!["anyOf".to_string(), index.to_string(), "items".to_string()];
                        self.moved(pointer, "items", 0, to, true);
                    }
                    members.push(member);
                }
                let any_of = Value::Array(members);
                match (has_any_of, util::get_mut(schema, "allOf")) {
                    (false, _) => {
                        util::rename(schema, "type", "anyOf");
                        util::set(schema, "anyOf", any_of);
                    }
                    (true, None) => {
                        util::rename(schema, "type", "allOf");
                        util::set(schema, "allOf", Value::Array(vec![util::object(vec![("anyOf", any_of)])]));
                    }
                    (true, Some(Value::Array(all_of))) => {
                        all_of.push(util::object(vec![("anyOf", any_of)]));
                        util::remove(schema, "type");
                    }
                    // `allOf` is not a list: leave the schema.
                    (true, Some(_)) => return,
                }
                self.notes.push(Note::info(
                    util::child_pointer(pointer, "type"),
                    "OpenAPI 3.0 has one `type` for each schema. The types are now the schemas of an `anyOf`.",
                ));
            }
        }
    }

    /// `examples: [..]` becomes `example` with the first one. 3.0 has no
    /// place for the others.
    fn examples(&mut self, schema: &mut Value, pointer: &str) {
        let has_example = schema.get("example").is_some();
        let Value::Object(members) = schema else {
            return;
        };
        let Some(at) = members.iter().position(|(name, _)| &**name == "examples") else {
            return;
        };
        let Some((name, examples)) = members.get_mut(at) else {
            return;
        };
        let first = match examples {
            Value::Array(list) if list.is_empty() => {
                members.remove(at);
                return;
            }
            Value::Array(list) if list.len() == 1 && !has_example => {
                let first = list.pop().unwrap_or(Value::Null);
                *name = "example".into();
                *examples = first;
                return;
            }
            Value::Array(list) if !has_example => list.first().cloned(),
            _ => None,
        };
        if members.iter().any(|(name, _)| &**name == "x-examples") {
            self.notes.push(Note::warning(
                util::child_pointer(pointer, "examples"),
                "OpenAPI 3.0 has no `examples` in a schema. `x-examples` is in use, so `examples` stays.",
            ));
            return;
        }
        if let Some((name, _)) = members.get_mut(at) {
            *name = "x-examples".into();
        }
        if let Some(first) = first {
            members.insert(at, ("example".into(), first));
        }
        self.notes.push(Note::warning(
            util::child_pointer(pointer, "examples"),
            "OpenAPI 3.0 has one `example` for each schema. All the examples are kept as `x-examples`.",
        ));
    }

    /// `contentEncoding: base64` becomes `format: byte`, and
    /// `contentMediaType: application/octet-stream` becomes `format: binary`.
    /// Other values have no place in 3.0.
    fn content(&mut self, schema: &mut Value, pointer: &str) {
        if schema.get("contentEncoding").is_none() && schema.get("contentMediaType").is_none() {
            return;
        }
        // The two keywords say something only about strings. A schema with no
        // type and no other schemas in it gets `type: string`.
        let no_type = schema.get("type").is_none();
        let is_open = no_type && ["$ref", "allOf", "anyOf", "oneOf"].iter().all(|key| schema.get(key).is_none());
        let is_string = util::str_at(schema, "type") == Some("string") || is_open;
        let mut has_format = false;

        if schema.get("contentEncoding").is_some() {
            let is_base64 = util::str_at(schema, "contentEncoding").is_some_and(|text| text.eq_ignore_ascii_case("base64"));
            match (is_string && is_base64, util::str_at(schema, "format")) {
                (true, Some("byte")) => {
                    util::remove(schema, "contentEncoding");
                    has_format = true;
                }
                (true, None) if schema.get("format").is_none() => {
                    util::rename(schema, "contentEncoding", "format");
                    util::set(schema, "format", util::string("byte"));
                    has_format = true;
                }
                _ => self.keep_as_extension(schema, "contentEncoding", "x-contentEncoding", pointer),
            }
        }

        if schema.get("contentMediaType").is_some() {
            let media_type = util::str_at(schema, "contentMediaType").map(str::to_ascii_lowercase);
            let is_binary = media_type.as_deref() == Some("application/octet-stream");
            // A string with the media type of a file, such as `image/png`,
            // and no `contentEncoding` holds the raw bytes of that file. That
            // is what `format: binary` says in 3.0. The media type itself
            // has no place in 3.0 and is kept as an extension.
            let is_file = media_type.as_deref().is_some_and(is_file_media_type)
                && schema.get("contentEncoding").is_none()
                && schema.get("x-contentEncoding").is_none()
                && schema.get("format").is_none();
            if is_string && is_file && !is_binary {
                util::set(schema, "format", util::string("binary"));
                has_format = true;
            }
            match (is_string && is_binary, util::str_at(schema, "format")) {
                // Bytes in base64 are what `format: byte` says already.
                (true, Some("binary" | "byte")) => {
                    util::remove(schema, "contentMediaType");
                    has_format = true;
                }
                (true, None) if schema.get("format").is_none() => {
                    util::rename(schema, "contentMediaType", "format");
                    util::set(schema, "format", util::string("binary"));
                    has_format = true;
                }
                _ => self.keep_as_extension(schema, "contentMediaType", "x-contentMediaType", pointer),
            }
        }

        if has_format && no_type {
            util::set(schema, "type", util::string("string"));
        }
    }

    /// 3.0 cannot give a schema to each position of an array. `items` gets
    /// the nearest thing it can say: each item is valid for one of the
    /// schemas. The schemas with their positions are kept as `x-prefixItems`.
    ///
    /// Returns whether it gave `items` its value of 3.0, so that the caller
    /// does not convert it again.
    fn prefix_items(&mut self, schema: &mut Value, pointer: &str, depth: usize) -> bool {
        if !matches!(schema.get("prefixItems"), Some(Value::Array(_))) || schema.get("x-prefixItems").is_some() {
            return false;
        }
        // In 3.1 `items` is for the items after the prefix. Any other value
        // than a schema is left as it is.
        let closed = match schema.get("items") {
            None | Some(Value::Object(_)) | Some(Value::Bool(true)) => false,
            Some(Value::Bool(false)) => true,
            Some(_) => return false,
        };

        // The schemas are converted before they are copied into `items`.
        self.each_item(schema, "prefixItems", pointer, |step, child, at| step.schema(child, at, depth + 1));
        if let Some(rest) = util::get_mut(schema, "items")
            && !closed
        {
            self.schema(rest, &util::child_pointer(pointer, "items"), depth + 1);
        }

        let Some(Value::Array(prefix)) = schema.get("prefixItems") else {
            return false;
        };
        let count = prefix.len();
        let mut choices = prefix.clone();
        let rest = schema.get("items");
        // After the conversion `items: true` is `{}`.
        let open = match rest {
            None => true,
            Some(Value::Object(members)) => members.is_empty(),
            _ => false,
        };
        let has_rest = rest.is_some() && !closed;
        if closed && count > 0 {
            // `items: false` is gone, and `items` now takes the prefix. A
            // reference to it must not take the prefix too.
            self.removed.insert(util::child_pointer(pointer, "items"), Gone::FalseItems);
        }
        if let Some(rest) = rest
            && !closed
        {
            choices.push(rest.clone());
        }

        let items = if open {
            Value::Object(Vec::new())
        } else if choices.len() > 1 {
            // The schema for the other items is now the last member of the
            // `anyOf`, and a reference to it or below it must follow.
            if has_rest {
                self.moved(pointer, "items", 0, vec!["items".to_string(), "anyOf".to_string(), count.to_string()], false);
            }
            util::object(vec![("anyOf", Value::Array(choices))])
        } else {
            // No prefix and no other items: no item is valid.
            choices.pop().unwrap_or_else(|| util::object(vec![("not", Value::Object(Vec::new()))]))
        };
        util::set(schema, "items", items);

        // `items: false` after a prefix says that the array is no longer than
        // the prefix.
        if closed {
            let is_longer = match schema.get("maxItems") {
                Some(Value::Number(text)) => text.parse::<usize>().map_or(true, |max| max > count),
                _ => true,
            };
            if is_longer {
                util::set(schema, "maxItems", Value::Number(count.to_string().into()));
            }
        }

        util::rename(schema, "prefixItems", "x-prefixItems");
        self.moved(pointer, "prefixItems", 0, vec!["x-prefixItems".to_string()], false);
        self.notes.push(Note::warning(
            util::child_pointer(pointer, "prefixItems"),
            "OpenAPI 3.0 has no `prefixItems`. `items` now takes each of its schemas at any position. The schemas are kept as `x-prefixItems`.",
        ));
        true
    }

    /// The keywords that only JSON Schema 2020-12 has, and any other key
    /// that the Schema Object of 3.0 does not have. Never inlined, as
    /// `this_schema`.
    #[inline(never)]
    fn keywords(&mut self, schema: &mut Value, pointer: &str) {
        for (key, extension) in MOVED_KEYWORDS {
            self.keep_as_extension(schema, key, extension, pointer);
        }
        if util::remove(schema, "$schema").is_some() {
            self.notes.push(Note::info(
                util::child_pointer(pointer, "$schema"),
                "OpenAPI 3.0 has one schema dialect, so `$schema` is removed.",
            ));
        }
        // In 3.1 a schema can have any keyword, such as one of an older
        // draft (`additionalItems`, `$recursiveRef`) or of a vendor. The
        // Schema Object of 3.0 takes only its own fields and extensions.
        let Some(members) = util::members(schema) else {
            return;
        };
        let others: Vec<Box<str>> = members
            .iter()
            .map(|(name, _)| name.clone())
            .filter(|name| {
                !name.starts_with("x-")
                    && !SCHEMA_FIELDS.contains(&&**name)
                    && !HANDLED_KEYWORDS.contains(&&**name)
                    && !MOVED_KEYWORDS.iter().any(|(key, _)| *key == &**name)
            })
            .collect();
        for key in others {
            let extension = format!("x-{}", key.strip_prefix('$').unwrap_or(&key));
            self.keep_as_extension(schema, &key, &extension, pointer);
        }
    }

    // ---------------------------------------------------------------------
    // Helpers.
    // ---------------------------------------------------------------------

    /// Gives the member `key`, which 3.0 does not have, the name `extension`
    /// and adds a warning.
    fn keep_as_extension(&mut self, parent: &mut Value, key: &str, extension: &str, pointer: &str) {
        if parent.get(key).is_none() {
            return;
        }
        let message = if parent.get(extension).is_some() {
            format!("OpenAPI 3.0 has no `{key}`. `{extension}` is in use, so `{key}` stays.")
        } else {
            util::rename(parent, key, extension);
            self.moved(pointer, key, 0, vec![util::pointer_part(extension)], false);
            format!("OpenAPI 3.0 has no `{key}`. It is kept as `{extension}`.")
        };
        self.notes.push(Note::warning(util::child_pointer(pointer, key), message));
    }

    /// Notes that the member `key` of the place at `pointer` moved, so that
    /// the references to it and below it follow. `back` and `to` are as in
    /// `Move`.
    fn moved(&mut self, pointer: &str, key: &str, back: usize, to: Vec<String>, walked_at_new_place: bool) {
        self.moves.insert(util::child_pointer(pointer, key), Move { back, to, walked_at_new_place });
    }

    // ---------------------------------------------------------------------
    // References.
    // ---------------------------------------------------------------------

    /// Rewrites each local reference whose target moved, and each reference
    /// to an `$anchor`, which 3.0 does not have, to the JSON pointer of its
    /// schema. It looks at the whole document, also in extensions, as a
    /// reference there points into the same document.
    ///
    /// The walk reads first and changes after, with its own stack, so that a
    /// deep document cannot use up the call stack.
    fn rewrite_refs(&mut self, document: &mut Value) {
        let mut changes: Vec<(Vec<PathPart>, String)> = Vec::new();
        let mut lost: Vec<String> = Vec::new();
        // The `$ref`s to a place that the step removed. Each becomes a schema
        // of 3.0 that says what that place said.
        let mut inline: Vec<(Vec<PathPart>, Gone)> = Vec::new();
        let mut gone: Vec<(String, Gone)> = Vec::new();
        {
            let mut check = |path: Vec<PathPart>, target: &str| match self.rewrite_target(target) {
                Rewrite::Keep => {}
                Rewrite::To(new) => changes.push((path, new)),
                Rewrite::UnknownAnchor => lost.push(path_pointer(&path)),
                Rewrite::Removed { exact: true, what } if matches!(path.last(), Some(PathPart::Name(name)) if &**name == "$ref") => {
                    inline.push((path, what));
                }
                Rewrite::Removed { what, .. } => gone.push((path_pointer(&path), what)),
            };
            // Each entry has its depth, so that `path` can be cut back to its
            // parent when it is taken from the stack.
            let mut path: Vec<PathPart> = Vec::new();
            let mut stack: Vec<(usize, Option<PathPart>, &Value)> = vec![(0, None, &*document)];
            let with = |path: &[PathPart], more: &[&str]| {
                let mut at = path.to_vec();
                at.extend(more.iter().map(|name| PathPart::Name((*name).into())));
                at
            };
            while let Some((depth, part, value)) = stack.pop() {
                path.truncate(depth.saturating_sub(1));
                if let Some(part) = part {
                    path.push(part);
                }
                match value {
                    Value::Object(members) => {
                        // The members of a map such as `properties` have
                        // free names, so a property named `example` is a
                        // schema, not an example.
                        let names_are_free =
                            matches!(path.last(), Some(PathPart::Name(name)) if NAME_MAPS.contains(&&**name));
                        for (name, child) in members {
                            if !names_are_free && is_data(name, child) {
                                continue;
                            }
                            match child {
                                Value::String(target) if &**name == "$ref" || &**name == "operationRef" => {
                                    check(with(&path, &[&**name]), target);
                                }
                                // The values of `discriminator.mapping` can be
                                // references too.
                                Value::Object(_) if &**name == "discriminator" => {
                                    if let Some(Value::Object(mapping)) = child.get("mapping") {
                                        for (key, target) in mapping {
                                            if let Value::String(target) = target {
                                                check(with(&path, &[&**name, "mapping", &**key]), target);
                                            }
                                        }
                                    }
                                    stack.push((depth + 1, Some(PathPart::Name(name.clone())), child));
                                }
                                _ if child.is_container() => {
                                    stack.push((depth + 1, Some(PathPart::Name(name.clone())), child));
                                }
                                _ => {}
                            }
                        }
                    }
                    Value::Array(items) => {
                        for (index, child) in items.iter().enumerate().filter(|(_, child)| child.is_container()) {
                            stack.push((depth + 1, Some(PathPart::Index(index)), child));
                        }
                    }
                    _ => {}
                }
            }
        }
        for (path, new) in changes {
            if let Some(Value::String(target)) = value_at(document, &path) {
                *target = new.into();
            }
        }
        for (path, what) in inline {
            let pointer = path_pointer(&path);
            let Some((_, parent)) = path.split_last() else {
                continue;
            };
            if let Some(holder) = value_at(document, parent) {
                util::remove(holder, "$ref");
                let text = match what {
                    Gone::NullMember => {
                        null_only(holder);
                        "This reference points to a member that takes only `null`. The step removed that member and put `nullable` on another member, so the reference is replaced with a schema that takes only `null`."
                    }
                    Gone::FalseItems => {
                        util::set(holder, "not", Value::Object(Vec::new()));
                        "This reference points to `items: false` after `prefixItems`. `items` now takes the schemas of the prefix, so the reference is replaced with a schema that takes no value."
                    }
                };
                self.notes.push(Note::info(pointer, text));
            }
        }
        for (pointer, what) in gone {
            let text = match what {
                Gone::NullMember => "This reference points to a member that takes only `null`, or into it. The step removed that member and put `nullable` on another member, so this reference does not point to the same schema now.",
                Gone::FalseItems => "This reference points to `items: false` after `prefixItems`, or into it. `items` now takes the schemas of the prefix, so this reference does not point to the same schema now.",
            };
            self.notes.push(Note::warning(pointer, text));
        }
        for pointer in lost {
            self.notes.push(Note::warning(
                pointer,
                "OpenAPI 3.0 has no `$anchor`, and the step found no schema with this anchor, so this reference points to nothing in OpenAPI 3.0.",
            ));
        }
    }

    /// The new text of a reference into this document.
    fn rewrite_target(&self, target: &str) -> Rewrite {
        // A reference to another document stays: that document is not
        // converted.
        let Some(fragment) = target.strip_prefix('#') else {
            return Rewrite::Keep;
        };
        let decoded = percent_decode(fragment);
        if let Some(path) = decoded.strip_prefix('/') {
            let parts: Vec<&str> = path.split('/').collect();
            // The parts that do not change keep the spelling of the source,
            // with its `%` escapes. A `%2F` makes more parts than the raw
            // text has, and then each part is written again.
            let raw: Vec<&str> = fragment.strip_prefix('/').unwrap_or_default().split('/').collect();
            let raw = (raw.len() == parts.len()).then_some(raw);
            let new = match self.rewrite_parts(&parts, false) {
                Ok(new) => new,
                Err((exact, what)) => return Rewrite::Removed { exact, what },
            };
            if new.iter().enumerate().all(|(index, part)| matches!(part, Part::Source(at) if *at == index))
                && new.len() == parts.len()
            {
                return Rewrite::Keep;
            }
            return Rewrite::To(fragment_text(&new, &parts, raw.as_deref()));
        }
        if decoded.is_empty() {
            return Rewrite::Keep;
        }
        // A plain name is an `$anchor` of 2020-12. 3.0 takes only JSON
        // pointers, so it becomes the pointer of the schema with the anchor.
        match self.anchors.iter().find(|(name, _)| *name == decoded) {
            Some((_, pointer)) => {
                let parts: Vec<&str> = pointer.strip_prefix("#/").unwrap_or_default().split('/').collect();
                match self.rewrite_parts(&parts, true) {
                    Ok(new) => Rewrite::To(fragment_text(&new, &parts, None)),
                    Err((exact, what)) => Rewrite::Removed { exact, what },
                }
            }
            None => Rewrite::UnknownAnchor,
        }
    }

    /// The parts of a pointer, as parts of the converted document.
    ///
    /// A reference has a pointer of the source document. An anchor has the
    /// pointer as the walk saw it (`walk_space`): there the places that the
    /// walk saw at their new place are new already, and only the other
    /// moves apply.
    ///
    /// When the pointer goes through a place that the step removed, it
    /// returns `Err`, with `true` when the pointer ends at that place, and
    /// what the place was.
    fn rewrite_parts(&self, parts: &[&str], walk_space: bool) -> Result<Vec<Part>, (bool, Gone)> {
        // `walked` is the pointer as the walk saw it, which is how `moves`
        // knows each place.
        let mut walked: Vec<String> = Vec::new();
        let mut out: Vec<Part> = Vec::new();
        for (index, part) in parts.iter().enumerate() {
            let key = format!("#/{}", walked.iter().map(String::as_str).chain([*part]).collect::<Vec<_>>().join("/"));
            // A removed null member has its index of the source. The walk
            // never saw it, and it saw the members after it at their new
            // indexes, so in walk space the same key is a member that moved
            // up into its place.
            let removed = self.removed.get(&key).filter(|what| !(walk_space && matches!(what, Gone::NullMember)));
            if let Some(what) = removed {
                return Err((index + 1 == parts.len(), *what));
            }
            match self.moves.get(&key).filter(|found| !(walk_space && found.walked_at_new_place)) {
                Some(found) => {
                    out.truncate(out.len().saturating_sub(found.back));
                    out.extend(found.to.iter().cloned().map(Part::New));
                    if found.walked_at_new_place {
                        walked.truncate(walked.len().saturating_sub(found.back));
                        walked.extend(found.to.iter().cloned());
                    } else {
                        walked.push(part.to_string());
                    }
                }
                None => {
                    out.push(Part::Source(index));
                    walked.push(part.to_string());
                }
            }
        }
        Ok(out)
    }

    /// Calls `visit` for each member of the object at `key`, but not for the
    /// extensions (`x-...`).
    fn each(&mut self, parent: &mut Value, key: &str, pointer: &str, visit: impl Fn(&mut Self, &mut Value, &str)) {
        self.each_named(parent, key, pointer, |step, value, at| {
            let is_extension = at.rsplit('/').next().is_some_and(|name| name.starts_with("x-"));
            if !is_extension {
                visit(step, value, at);
            }
        });
    }

    /// Calls `visit` for each member of the object at `key`. The names are
    /// free, so a name such as `x-rate` is a member like the others.
    fn each_named(&mut self, parent: &mut Value, key: &str, pointer: &str, visit: impl Fn(&mut Self, &mut Value, &str)) {
        let Some(members) = util::get_mut(parent, key).and_then(util::members_mut) else {
            return;
        };
        let base = util::child_pointer(pointer, key);
        for (name, value) in members.iter_mut() {
            visit(self, value, &util::child_pointer(&base, name));
        }
    }

    /// Calls `visit` for each item of the array at `key`.
    fn each_item(&mut self, parent: &mut Value, key: &str, pointer: &str, visit: impl Fn(&mut Self, &mut Value, &str)) {
        let Some(Value::Array(items)) = util::get_mut(parent, key) else {
            return;
        };
        let base = util::child_pointer(pointer, key);
        for (index, value) in items.iter_mut().enumerate() {
            visit(self, value, &format!("{base}/{index}"));
        }
    }
}

/// `const: value` becomes `enum: [value]`.
fn const_to_enum(schema: &mut Value) {
    let Some(constant) = schema.get("const").cloned() else {
        return;
    };
    // In 2020-12 `const` and `enum` both apply, so a value must be in both.
    // When the `enum` does not have the constant, no value is valid, and the
    // empty `enum` says so until `empty_lists` makes it `not: {}`.
    let values = match schema.get("enum") {
        Some(Value::Array(values)) if !values.iter().any(|value| same_value(value, &constant, 0)) => Vec::new(),
        _ => vec![constant.clone()],
    };
    if schema.get("enum").is_some() {
        util::remove(schema, "const");
    } else {
        util::rename(schema, "const", "enum");
    }
    util::set(schema, "enum", Value::Array(values));
    // 3.0 takes `null` only in a schema with `nullable`, and reads
    // `nullable` only next to a `type`. A schema with a type list gets its
    // `nullable` in `single_type`, and one with another type takes no null.
    if constant == Value::Null && schema.get("type").is_none() {
        null_only(schema);
    }
}

/// Makes a schema that takes only `null` say so in 3.0: a `type` (any type
/// does, `string` is the simplest), `nullable`, and an `enum` of `null`.
/// 3.0 has no type `null`, and it reads `nullable` only next to a `type`.
fn null_only(schema: &mut Value) {
    util::set(schema, "type", util::string("string"));
    if schema.get("enum").is_none() {
        util::set(schema, "enum", Value::Array(vec![Value::Null]));
    }
    util::set(schema, "nullable", Value::Bool(true));
}

/// Whether two JSON values are equal: numbers by their value, objects with
/// their members in any order. Past `MAX_DEPTH` the values count as equal,
/// so that a value too deep to compare keeps the `const`.
fn same_value(a: &Value, b: &Value, depth: usize) -> bool {
    if depth > MAX_DEPTH {
        return true;
    }
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => match (a.parse::<f64>(), b.parse::<f64>()) {
            (Ok(a), Ok(b)) => a == b,
            _ => a == b,
        },
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(a, b)| same_value(a, b, depth + 1))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter().all(|(name, a)| b.iter().any(|(other, b)| other == name && same_value(a, b, depth + 1)))
        }
        _ => a == b,
    }
}

/// Whether a media type is that of a file, not of text.
fn is_file_media_type(media_type: &str) -> bool {
    let essence = media_type.split(';').next().unwrap_or_default().trim();
    const TEXT: [&str; 8] = [
        "application/json",
        "application/xml",
        "application/javascript",
        "application/x-www-form-urlencoded",
        "application/yaml",
        "application/x-yaml",
        "application/graphql",
        "application/x-ndjson",
    ];
    !(essence.starts_with("text/")
        || essence.ends_with("+json")
        || essence.ends_with("+xml")
        || essence.ends_with("+yaml")
        || TEXT.contains(&essence))
}

/// The names of the security schemes whose requirements take no roles in
/// 3.0: all but `oauth2` and `openIdConnect`. A scheme that is a `$ref` to
/// another scheme of the document has the type of that one. A scheme with
/// no known type is not in the list, so its requirements stay.
fn role_schemes(components: &Value) -> Vec<Box<str>> {
    const PREFIX: &str = "#/components/securitySchemes/";
    let Some(schemes) = components.get("securitySchemes").and_then(util::members) else {
        return Vec::new();
    };
    let type_of = |scheme: &Value| -> Option<String> {
        if let Some(kind) = util::str_at(scheme, "type") {
            return Some(kind.to_string());
        }
        // One step only, so that two schemes that point to each other end.
        let name = util::str_at(scheme, "$ref")?.strip_prefix(PREFIX)?;
        let name = percent_decode(name).replace("~1", "/").replace("~0", "~");
        let target = schemes.iter().find(|(other, _)| **other == *name).map(|(_, target)| target)?;
        util::str_at(target, "type").map(str::to_string)
    };
    schemes
        .iter()
        .filter(|(_, scheme)| matches!(type_of(scheme).as_deref(), Some("apiKey" | "http")))
        .map(|(name, _)| name.clone())
        .collect()
}

/// Whether a schema of 3.1 takes only `null`.
fn is_null_schema(schema: &Value) -> bool {
    match schema.get("type") {
        Some(Value::String(name)) => &**name == "null",
        Some(Value::Array(types)) => !types.is_empty() && types.iter().all(|entry| util::as_str(entry) == Some("null")),
        Some(_) => false,
        None => {
            schema.get("const") == Some(&Value::Null)
                || matches!(schema.get("enum"), Some(Value::Array(values)) if values.as_slice() == [Value::Null])
        }
    }
}

/// Whether a member of a group is only a null schema, with nothing of its
/// own such as a `description` that would get lost when it goes away.
fn is_bare_null_schema(schema: &Value) -> bool {
    is_null_schema(schema)
        && util::members(schema)
            .is_some_and(|members| members.iter().all(|(name, _)| matches!(&**name, "type" | "const" | "enum")))
}

/// Whether a member of a group can take the null case: an inline schema
/// with one `type` and nothing that could reject `null` next to it.
fn can_take_null(schema: &Value) -> bool {
    matches!(util::str_at(schema, "type"), Some(name) if name != "null")
        && ["$ref", "enum", "const", "not", "allOf", "anyOf", "oneOf"].iter().all(|key| schema.get(key).is_none())
}

/// `oneOf: [{type: string}, {type: "null"}]` becomes
/// `oneOf: [{type: string, nullable: true}]`, and the same for `anyOf`.
///
/// 3.0 reads `nullable` only next to a `type`, so it goes into a member
/// with a type, not next to the group. When no member can take it (all are
/// `$ref`s, for example), the null members stay, and each becomes a schema
/// of 3.0 that takes only `null` when the step gets to it. A null member
/// with keywords of its own, such as a `description`, stays too, so that
/// nothing of it gets lost.
///
/// Returns each member that moves or goes: its group, its index, and its
/// new index, or `None` when it was removed.
fn fold_null_members(schema: &mut Value) -> Vec<(&'static str, usize, Option<usize>)> {
    let mut shifts = Vec::new();
    for key in ["oneOf", "anyOf"] {
        let Some(Value::Array(members)) = util::get_mut(schema, key) else {
            continue;
        };
        let nulls = members.iter().filter(|member| is_bare_null_schema(member)).count();
        // A group of only null schemas stays.
        if nulls == 0 || members.iter().all(is_null_schema) {
            continue;
        }
        let Some(carrier) = members.iter().position(can_take_null) else {
            continue;
        };
        if let Some(member) = members.get_mut(carrier) {
            util::set(member, "nullable", Value::Bool(true));
        }
        // The members after a removed one move up, and a reference to one
        // of them must follow. A reference to a removed one must not find
        // the member that now has its index.
        let mut at = 0;
        for (index, member) in members.iter().enumerate() {
            if is_bare_null_schema(member) {
                shifts.push((key, index, None));
                continue;
            }
            if index != at {
                shifts.push((key, index, Some(at)));
            }
            at += 1;
        }
        members.retain(|member| !is_bare_null_schema(member));
    }
    shifts
}

/// `exclusiveMinimum: 5` becomes `minimum: 5, exclusiveMinimum: true`. With
/// a `minimum` also there, the bound that allows less stays.
fn exclusive_bound(schema: &mut Value, inclusive: &str, exclusive: &str, is_minimum: bool) {
    // A boolean is the form of 3.0 already.
    let Some(Value::Number(limit)) = schema.get(exclusive) else {
        return;
    };
    let limit = limit.clone();
    let exclusive_wins = match schema.get(inclusive) {
        Some(Value::Number(bound)) => match (limit.parse::<f64>(), bound.parse::<f64>()) {
            (Ok(limit), Ok(bound)) if is_minimum => limit >= bound,
            (Ok(limit), Ok(bound)) => limit <= bound,
            _ => true,
        },
        _ => true,
    };
    if !exclusive_wins {
        util::remove(schema, exclusive);
        return;
    }
    util::set(schema, exclusive, Value::Bool(true));
    if schema.get(inclusive).is_some() {
        util::set(schema, inclusive, Value::Number(limit));
    } else if let Value::Object(members) = schema
        && let Some(at) = members.iter().position(|(name, _)| &**name == exclusive)
    {
        members.insert(at, (inclusive.into(), Value::Number(limit)));
    }
}

/// 3.0 ignores the keywords next to a `$ref` in a schema, and 3.1 does not.
/// `{$ref, ...}` becomes `{allOf: [{$ref}], ...}`, which says in 3.0 what the
/// source said. The extensions of the source alone are no reason for that,
/// as the source had them next to the `$ref` too. An extension that the step
/// made, such as `x-id` from `$id`, is: 3.0 does not let a Reference Object
/// have other members, and the source did not put it there.
///
/// Returns how many members of an `allOf` that was there moved one place
/// down.
fn schema_ref(schema: &mut Value, source_extensions: &[Box<str>]) -> usize {
    let Value::Object(members) = schema else {
        return 0;
    };
    let Some(at) = members.iter().position(|(name, _)| &**name == "$ref") else {
        return 0;
    };
    let Some((_, Value::String(target))) = members.get_mut(at) else {
        return 0;
    };
    let reference = util::object(vec![("$ref", Value::String(target.clone()))]);

    let has_siblings = members.iter().any(|(name, _)| &**name != "$ref" && !source_extensions.contains(name));
    if !has_siblings {
        return 0;
    }
    match members.iter_mut().find(|(name, _)| &**name == "allOf") {
        None => {
            if let Some(member) = members.get_mut(at) {
                *member = ("allOf".into(), Value::Array(vec![reference]));
            }
            0
        }
        Some((_, Value::Array(all_of))) => {
            let shifted = all_of.len();
            all_of.insert(0, reference);
            members.remove(at);
            shifted
        }
        // `allOf` is not a list: leave the schema.
        Some(_) => 0,
    }
}

/// One part of the place of a value in the document.
#[derive(Clone)]
enum PathPart {
    Name(Box<str>),
    Index(usize),
}

/// The keys whose objects have free names, not keywords.
const NAME_MAPS: [&str; 28] = [
    "properties",
    "patternProperties",
    "x-patternProperties",
    "$defs",
    "x-defs",
    "dependentSchemas",
    "x-dependentSchemas",
    "definitions",
    "schemas",
    "responses",
    "parameters",
    "examples",
    "requestBodies",
    "headers",
    "securitySchemes",
    "x-securitySchemes",
    "links",
    "callbacks",
    "pathItems",
    "x-pathItems",
    "paths",
    "webhooks",
    "x-webhooks",
    "content",
    "encoding",
    "mapping",
    "scopes",
    "variables",
];

/// Whether the member `name` holds data of the API, such as an example or a
/// default value. A `$ref` in such data is a value like any other and does
/// not point into the document, so it does not change.
fn is_data(name: &str, value: &Value) -> bool {
    match name {
        "example" | "default" | "enum" | "const" | "value" => true,
        // In a schema `examples` is a list of values. In a Media Type it is a
        // map of Example Objects, which can be references.
        "examples" | "x-examples" => matches!(value, Value::Array(_)),
        _ => false,
    }
}

/// One part of a rewritten pointer.
enum Part {
    /// The part of the source pointer at this index.
    Source(usize),
    /// A new part, as a pointer part (with `~0` and `~1`).
    New(String),
}

/// The fragment `#/...` of a rewritten pointer. A part of the source keeps
/// its raw text when there is one. Any other part gets `%` escapes where a
/// URI fragment cannot have the character as it is.
fn fragment_text(new: &[Part], parts: &[&str], raw: Option<&[&str]>) -> String {
    let mut out = String::from("#");
    for part in new {
        out.push('/');
        match part {
            Part::Source(index) => match (raw.and_then(|raw| raw.get(*index)), parts.get(*index)) {
                (Some(raw), _) => out.push_str(raw),
                (None, Some(part)) => push_escaped(&mut out, part),
                (None, None) => {}
            },
            Part::New(text) => push_escaped(&mut out, text),
        }
    }
    out
}

/// Adds `text` with each byte that RFC 3986 does not allow in a fragment as
/// `%XX`.
fn push_escaped(out: &mut String, text: &str) {
    for byte in text.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~!$&'()*+,;=:@/?".contains(&byte) {
            out.push(char::from(byte));
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
}

/// What happens to one reference.
enum Rewrite {
    Keep,
    To(String),
    /// A reference to an `$anchor` that the step did not find.
    UnknownAnchor,
    /// A reference to a place that the step removed (`exact`) or below it.
    Removed { exact: bool, what: Gone },
}

/// What a place that the step removed was.
#[derive(Clone, Copy)]
enum Gone {
    /// A member of `oneOf` or `anyOf` that took only `null`.
    NullMember,
    /// `items: false` after `prefixItems`.
    FalseItems,
}

/// The JSON pointer of a place, for a note.
fn path_pointer(path: &[PathPart]) -> String {
    let mut pointer = String::from("#");
    for part in path {
        match part {
            PathPart::Name(name) => pointer = util::child_pointer(&pointer, name),
            PathPart::Index(index) => pointer = format!("{pointer}/{index}"),
        }
    }
    pointer
}

/// The value at a place, to change.
fn value_at<'a>(document: &'a mut Value, path: &[PathPart]) -> Option<&'a mut Value> {
    let mut value = document;
    for part in path {
        value = match (part, value) {
            (PathPart::Name(name), value) => util::get_mut(value, name)?,
            (PathPart::Index(index), Value::Array(items)) => items.get_mut(*index)?,
            _ => return None,
        };
    }
    Some(value)
}

/// The fragment of a URI with each `%XX` as its byte. A fragment that is
/// not valid UTF-8 after that stays as it is.
fn percent_decode(text: &str) -> String {
    if !text.contains('%') {
        return text.to_string();
    }
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = bytes
            .get(at + 1..at + 3)
            .filter(|pair| pair.iter().all(u8::is_ascii_hexdigit))
            .and_then(|pair| std::str::from_utf8(pair).ok());
        match (bytes[at], hex.and_then(|pair| u8::from_str_radix(pair, 16).ok())) {
            (b'%', Some(byte)) => {
                out.push(byte);
                at += 3;
            }
            (byte, _) => {
                out.push(byte);
                at += 1;
            }
        }
    }
    String::from_utf8(out).unwrap_or_else(|_| text.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::note::Level;

    fn parse(json: &str) -> Value {
        Value::parse(json.to_string()).unwrap()
    }

    fn run(json: &str) -> (Value, Vec<Note>) {
        let mut document = parse(json);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);
        (document, notes)
    }

    /// Converts `source` and compares the result with `expected`.
    fn document_case(source: &str, expected: &str) -> Vec<Note> {
        let (document, notes) = run(source);
        assert_eq!(document.to_json(0), parse(expected).to_json(0));
        notes
    }

    fn with_schema(openapi: &str, schema: &str) -> String {
        format!(
            r#"{{"openapi":"{openapi}","info":{{"title":"T","version":"1"}},"paths":{{}},"components":{{"schemas":{{"A":{schema}}}}}}}"#
        )
    }

    /// Converts a document that has `source` as the schema `A` and compares
    /// that schema with `expected`.
    fn schema_case(source: &str, expected: &str) -> Vec<Note> {
        document_case(&with_schema("3.1.0", source), &with_schema(Version::V3_0.text(), expected))
    }

    fn warning(pointer: &str, message: &str) -> Note {
        Note::warning(pointer, message)
    }

    fn kept(pointer: &str, key: &str, extension: &str) -> Note {
        warning(pointer, &format!("OpenAPI 3.0 has no `{key}`. It is kept as `{extension}`."))
    }

    // --- The version field and the document -------------------------------

    #[test]
    fn sets_the_version_first() {
        let notes = document_case(
            r#"{"info":{"title":"T","version":"1"},"openapi":"3.1.0","paths":{}}"#,
            r#"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{}}"#,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn a_document_with_nothing_to_convert_changes_only_its_version() {
        let body = r##""info":{"title":"T","version":"1","license":{"name":"MIT","url":"https://mit.example"}},"paths":{"/pets/{id}":{"parameters":[{"name":"id","in":"path","required":true,"schema":{"type":"string"}}],"get":{"x-internal":true,"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"},"examples":{"one":{"value":{"examples":[1,2],"const":3}}}}}}}}}},"components":{"schemas":{"Pet":{"type":"object","required":["name"],"properties":{"name":{"type":"string","minLength":1,"example":"Rex"},"age":{"type":"integer","minimum":0,"exclusiveMinimum":true,"nullable":true},"tags":{"type":"array","items":{"type":"string"}},"extra":{"type":"object","additionalProperties":false}}}},"securitySchemes":{"key":{"type":"apiKey","in":"header","name":"X-Key"}}},"security":[{"key":[]}],"x-top":{"type":["a","null"]}"##;
        let notes = document_case(&format!(r#"{{"openapi":"3.1.0",{body}}}"#), &format!(r#"{{"openapi":"3.0.4",{body}}}"#));
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn adds_paths_when_the_document_has_none() {
        let notes = document_case(
            r#"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"components":{}}"#,
            r#"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"components":{},"paths":{}}"#,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn keeps_what_only_the_info_of_3_1_has_as_extensions() {
        let notes = document_case(
            r#"{"openapi":"3.1.0","jsonSchemaDialect":"https://json-schema.org/draft/2020-12/schema","info":{"title":"T","summary":"Short","version":"1","license":{"name":"MIT","identifier":"MIT"}},"paths":{}}"#,
            r#"{"openapi":"3.0.4","x-jsonSchemaDialect":"https://json-schema.org/draft/2020-12/schema","info":{"title":"T","x-summary":"Short","version":"1","license":{"name":"MIT","x-identifier":"MIT"}},"paths":{}}"#,
        );
        assert_eq!(
            notes,
            vec![
                kept("#/jsonSchemaDialect", "jsonSchemaDialect", "x-jsonSchemaDialect"),
                kept("#/info/summary", "summary", "x-summary"),
                kept("#/info/license/identifier", "identifier", "x-identifier"),
            ]
        );
    }

    #[test]
    fn keeps_webhooks_as_an_extension_with_their_schemas_converted() {
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"webhooks":{"newPet":{"post":{"requestBody":{"content":{"application/json":{"schema":{"type":["string","null"]}}}},"responses":{"200":{"description":"ok"}}}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"x-webhooks":{"newPet":{"post":{"requestBody":{"content":{"application/json":{"schema":{"type":"string","nullable":true}}}},"responses":{"200":{"description":"ok"}}}}}}"##,
        );
        assert_eq!(notes, vec![kept("#/webhooks", "webhooks", "x-webhooks")]);
    }

    #[test]
    fn keeps_component_path_items_as_an_extension_and_rewrites_their_refs() {
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{"/a":{"$ref":"#/components/pathItems/Shared"},"/b":{"$ref":"#/components/pathItemsOther/X","get":{"responses":{"200":{"description":"ok","links":{"next":{"operationRef":"#/components/pathItems/Shared/get"}}}}}}},"components":{"pathItems":{"Shared":{"get":{"parameters":[{"name":"q","in":"query","schema":{"const":"x"}}],"responses":{"200":{"description":"ok"}}}}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{"/a":{"$ref":"#/components/x-pathItems/Shared"},"/b":{"$ref":"#/components/pathItemsOther/X","get":{"responses":{"200":{"description":"ok","links":{"next":{"operationRef":"#/components/x-pathItems/Shared/get"}}}}}}},"components":{"x-pathItems":{"Shared":{"get":{"parameters":[{"name":"q","in":"query","schema":{"enum":["x"]}}],"responses":{"200":{"description":"ok"}}}}}}}"##,
        );
        assert_eq!(notes, vec![kept("#/components/pathItems", "pathItems", "x-pathItems")]);
    }

    #[test]
    fn rewrites_refs_to_webhooks_and_to_defs() {
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{"/a":{"$ref":"#/webhooks/w"},"/b":{"$ref":"#/components/pathItems/P"},"/c":{"$ref":"#/webhooksOther/a"},"/d":{"$ref":"other.yaml#/$defs/B"},"/e":{"$ref":"#"}},"webhooks":{"w":{}},"components":{"pathItems":{"P":{}},"schemas":{"A":{"$defs":{"B":{"$defs":{"C":{"type":"string"}}}}},"R":{"$ref":"#/components/schemas/A/$defs/B/$defs/C"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{"/a":{"$ref":"#/x-webhooks/w"},"/b":{"$ref":"#/components/x-pathItems/P"},"/c":{"$ref":"#/webhooksOther/a"},"/d":{"$ref":"other.yaml#/$defs/B"},"/e":{"$ref":"#"}},"x-webhooks":{"w":{}},"components":{"x-pathItems":{"P":{}},"schemas":{"A":{"x-defs":{"B":{"x-defs":{"C":{"type":"string"}}}}},"R":{"$ref":"#/components/schemas/A/x-defs/B/x-defs/C"}}}}"##,
        );
        assert_eq!(notes.len(), 4);
    }

    #[test]
    fn decodes_percent_escapes() {
        assert_eq!(percent_decode("/a%24defs/%7Bid%7D"), "/a$defs/{id}");
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz%2"), "%zz%2");
        // Bytes that are not UTF-8 leave the text as it is.
        assert_eq!(percent_decode("%ff"), "%ff");
    }

    #[test]
    fn a_ref_into_a_place_that_stays_is_not_rewritten() {
        // Regression: each extension is in use, so nothing moves and the
        // references kept pointing at the old places only by luck before.
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"webhooks":{"w":{"post":{"responses":{"200":{"description":"ok"}}}}},"x-webhooks":{"old":1},"paths":{"/a":{"$ref":"#/webhooks/w"},"/b":{"$ref":"#/components/pathItems/P"}},"components":{"pathItems":{"P":{}},"x-pathItems":1,"schemas":{"A":{"$defs":{"B":{"type":"string"}},"x-defs":{"mine":1},"properties":{"b":{"$ref":"#/components/schemas/A/$defs/B"}}}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"webhooks":{"w":{"post":{"responses":{"200":{"description":"ok"}}}}},"x-webhooks":{"old":1},"paths":{"/a":{"$ref":"#/webhooks/w"},"/b":{"$ref":"#/components/pathItems/P"}},"components":{"pathItems":{"P":{}},"x-pathItems":1,"schemas":{"A":{"$defs":{"B":{"type":"string"}},"x-defs":{"mine":1},"properties":{"b":{"$ref":"#/components/schemas/A/$defs/B"}}}}}}"##,
        );
        assert_eq!(notes.len(), 3);
        assert!(notes.iter().all(|note| note.level == Level::Warning));
    }

    #[test]
    fn gives_an_operation_with_no_responses_a_default_response() {
        let notes = document_case(
            r#"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"summary":"S"}}}}"#,
            r#"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"summary":"S","responses":{"default":{"description":""}}}}}}"#,
        );
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].level, Level::Info);
        assert_eq!(notes[0].pointer, "#/paths/~1a/get");
    }

    // --- References that are not schemas ----------------------------------

    #[test]
    fn keeps_the_summary_and_description_of_a_reference_as_extensions() {
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"parameters":[{"$ref":"#/components/parameters/Q","description":"Mine"}],"responses":{"200":{"$ref":"#/components/responses/Ok","summary":"S","description":"D"}}}}},"components":{"responses":{"Ok":{"description":"ok"}},"parameters":{"Q":{"name":"q","in":"query","schema":{"type":"string"}}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"parameters":[{"$ref":"#/components/parameters/Q","x-description":"Mine"}],"responses":{"200":{"$ref":"#/components/responses/Ok","x-summary":"S","x-description":"D"}}}}},"components":{"responses":{"Ok":{"description":"ok"}},"parameters":{"Q":{"name":"q","in":"query","schema":{"type":"string"}}}}}"##,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(pointers, ["#/paths/~1a/get/parameters/0", "#/paths/~1a/get/responses/200"]);
        assert!(notes.iter().all(|note| note.level == Level::Warning));
    }

    #[test]
    fn converts_schemas_in_every_place_of_an_operation() {
        let null_string = r#"{"type":["string","null"]}"#;
        let nullable = r#"{"type":"string","nullable":true}"#;
        let body = |schema: &str| {
            format!(
                r#""info":{{"title":"T","version":"1"}},"paths":{{"/a":{{"parameters":[{{"name":"p","in":"query","schema":{schema}}}],"post":{{"parameters":[{{"name":"c","in":"query","content":{{"application/json":{{"schema":{schema}}}}}}}],"requestBody":{{"content":{{"multipart/form-data":{{"schema":{schema},"encoding":{{"file":{{"headers":{{"X-H":{{"schema":{schema}}}}}}}}}}}}}}},"responses":{{"200":{{"description":"ok","headers":{{"X-R":{{"schema":{schema}}}}},"content":{{"application/json":{{"schema":{schema}}}}}}}}},"callbacks":{{"done":{{"{{$request.body#/url}}":{{"post":{{"responses":{{"200":{{"description":"ok","content":{{"application/json":{{"schema":{schema}}}}}}}}}}}}}}}}}}}}}}},"components":{{"responses":{{"R":{{"description":"r","content":{{"a/b":{{"schema":{schema}}}}}}}}},"parameters":{{"P":{{"name":"p","in":"query","schema":{schema}}}}},"headers":{{"H":{{"schema":{schema}}}}},"requestBodies":{{"B":{{"content":{{"a/b":{{"schema":{schema}}}}}}}}},"callbacks":{{"C":{{"{{$url}}":{{"get":{{"parameters":[{{"name":"p","in":"query","schema":{schema}}}],"responses":{{"200":{{"description":"ok"}}}}}}}}}}}}}}"#
            )
        };
        let notes = document_case(
            &format!(r#"{{"openapi":"3.1.0",{}}}"#, body(null_string)),
            &format!(r#"{{"openapi":"3.0.4",{}}}"#, body(nullable)),
        );
        assert_eq!(notes, Vec::new());
    }

    // --- Security ----------------------------------------------------------

    #[test]
    fn moves_mutual_tls_schemes_and_takes_them_out_of_the_requirements() {
        let notes = document_case(
            r#"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"security":[{"mtls":[]},{"key":[]},{"mtls":[],"key":[]},{}],"paths":{"/a":{"get":{"security":[{"mtls":[]}],"responses":{"200":{"description":"ok"}}}}},"components":{"securitySchemes":{"mtls":{"type":"mutualTLS","description":"Client cert"},"key":{"type":"apiKey","in":"header","name":"X-Key"}}}}"#,
            r#"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"security":[{"key":[]},{"key":[]},{}],"paths":{"/a":{"get":{"security":[],"responses":{"200":{"description":"ok"}},"x-security":[{"mtls":[]}]}}},"components":{"securitySchemes":{"key":{"type":"apiKey","in":"header","name":"X-Key"}},"x-securitySchemes":{"mtls":{"type":"mutualTLS","description":"Client cert"}}},"x-security":[{"mtls":[]},{"key":[]},{"mtls":[],"key":[]},{}]}"#,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        // The operation now says that it needs no security, so it has a note
        // of its own.
        assert_eq!(pointers, ["#/components/securitySchemes/mtls", "#/paths/~1a/get/security"]);
        assert!(notes.iter().all(|note| note.level == Level::Warning));
    }

    #[test]
    fn a_security_that_becomes_empty_says_so_in_a_note() {
        // Regression: `security: []` says that a call needs no security, and
        // the note did not say so.
        let notes = document_case(
            r#"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"security":[{"mtls":[]}],"paths":{},"components":{"securitySchemes":{"mtls":{"type":"mutualTLS"}}}}"#,
            r#"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"security":[],"paths":{},"components":{"securitySchemes":{},"x-securitySchemes":{"mtls":{"type":"mutualTLS"}}},"x-security":[{"mtls":[]}]}"#,
        );
        assert_eq!(notes.len(), 2);
        assert_eq!(notes[1].pointer, "#/security");
        assert!(notes[1].message.contains("needs no security"));
    }

    #[test]
    fn roles_of_schemes_that_are_not_oauth2_go() {
        // Regression: 3.0 says that the list MUST be empty for these schemes.
        let notes = document_case(
            r#"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"security":[{"key":["admin"],"basic":["read"],"oauth":["write"]}],"responses":{"200":{"description":"ok"}}}}},"components":{"securitySchemes":{"key":{"type":"apiKey","in":"header","name":"X-Key"},"basic":{"type":"http","scheme":"basic"},"oauth":{"type":"oauth2","flows":{}}}}}"#,
            r#"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"security":[{"key":[],"basic":[],"oauth":["write"]}],"responses":{"200":{"description":"ok"}},"x-security":[{"key":["admin"],"basic":["read"],"oauth":["write"]}]}}},"components":{"securitySchemes":{"key":{"type":"apiKey","in":"header","name":"X-Key"},"basic":{"type":"http","scheme":"basic"},"oauth":{"type":"oauth2","flows":{}}}}}"#,
        );
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].pointer, "#/paths/~1a/get/security");
    }

    #[test]
    fn a_mutual_tls_scheme_whose_name_is_taken_stays() {
        // Regression: the scheme went into `x-securitySchemes` next to a
        // member with the same name, which gave a duplicate key.
        let notes = document_case(
            r#"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"security":[{"mtls":[]}],"paths":{},"components":{"x-securitySchemes":{"mtls":{"type":"x"}},"securitySchemes":{"mtls":{"type":"mutualTLS"}}}}"#,
            r#"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"security":[{"mtls":[]}],"paths":{},"components":{"x-securitySchemes":{"mtls":{"type":"x"}},"securitySchemes":{"mtls":{"type":"mutualTLS"}}}}"#,
        );
        assert_eq!(notes.len(), 1);
        assert!(notes[0].message.contains("the scheme stays"));
    }

    // --- Schema: types and null -------------------------------------------

    #[test]
    fn a_type_array_with_null_becomes_nullable() {
        let notes = schema_case(r#"{"type":["string","null"],"minLength":1}"#, r#"{"type":"string","minLength":1,"nullable":true}"#);
        assert_eq!(notes, Vec::new());
        schema_case(r#"{"type":["null","integer"]}"#, r#"{"type":"integer","nullable":true}"#);
    }

    #[test]
    fn a_type_array_with_one_type_becomes_that_type() {
        let notes = schema_case(r#"{"type":["string"]}"#, r#"{"type":"string"}"#);
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn a_type_array_with_several_types_becomes_an_any_of() {
        let notes = schema_case(
            r#"{"description":"D","type":["string","integer","null"],"minLength":2}"#,
            r#"{"description":"D","anyOf":[{"type":"string","nullable":true},{"type":"integer"}],"minLength":2}"#,
        );
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].level, Level::Info);
        assert_eq!(notes[0].pointer, "#/components/schemas/A/type");
    }

    #[test]
    fn several_types_next_to_an_any_of_go_into_an_all_of() {
        schema_case(
            r#"{"type":["string","number"],"anyOf":[{"minLength":1},{"minimum":1}]}"#,
            r#"{"allOf":[{"anyOf":[{"type":"string"},{"type":"number"}]}],"anyOf":[{"minLength":1},{"minimum":1}]}"#,
        );
        schema_case(
            r#"{"type":["string","number"],"anyOf":[{"minLength":1}],"allOf":[{"title":"T"}]}"#,
            r#"{"anyOf":[{"minLength":1}],"allOf":[{"title":"T"},{"anyOf":[{"type":"string"},{"type":"number"}]}]}"#,
        );
    }

    #[test]
    fn the_null_type_alone_becomes_a_nullable_enum() {
        // 3.0 reads `nullable` only next to a `type`.
        let notes = schema_case(r#"{"type":"null"}"#, r#"{"type":"string","enum":[null],"nullable":true}"#);
        assert_eq!(notes, Vec::new());
        schema_case(
            r#"{"type":["null"],"description":"D"}"#,
            r#"{"type":"string","description":"D","enum":[null],"nullable":true}"#,
        );
        schema_case(r#"{"type":"null","enum":[null]}"#, r#"{"type":"string","enum":[null],"nullable":true}"#);
    }

    #[test]
    fn a_null_member_next_to_refs_stays_as_a_typed_null_schema() {
        // Regression: the group got `nullable` with no `type`, which 3.0
        // ignores, so `null` was no longer valid.
        let notes = schema_case(
            r##"{"oneOf":[{"$ref":"#/components/schemas/B"},{"type":"null"}]}"##,
            r##"{"oneOf":[{"$ref":"#/components/schemas/B"},{"type":"string","enum":[null],"nullable":true}]}"##,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn a_null_member_goes_into_a_member_with_a_type() {
        // Regression: the Pydantic shape `anyOf: [X, {type: null}]` gave
        // `nullable` next to the `anyOf`, with no `type`.
        let notes = document_case(
            &with_schema("3.1.0", r#"{"type":"object","properties":{"s":{"anyOf":[{"type":"string"},{"type":"null"}]}},"example":{"s":null}}"#),
            &with_schema("3.0.4", r#"{"type":"object","properties":{"s":{"anyOf":[{"type":"string","nullable":true}]}},"example":{"s":null}}"#),
        );
        assert_eq!(notes, Vec::new());
        // A member that could reject `null` next to its type does not take it.
        schema_case(
            r##"{"oneOf":[{"type":"string","enum":["a"]},{"$ref":"#/components/schemas/B"},{"type":"integer"},{"type":"null"}]}"##,
            r##"{"oneOf":[{"type":"string","enum":["a"]},{"$ref":"#/components/schemas/B"},{"type":"integer","nullable":true}]}"##,
        );
    }

    #[test]
    fn a_null_member_with_keywords_of_its_own_stays() {
        // Regression: the `description` of the null member got lost.
        schema_case(
            r#"{"anyOf":[{"type":"string"},{"type":"null","description":"none"},{"type":"integer"}]}"#,
            r#"{"anyOf":[{"type":"string"},{"type":"string","description":"none","enum":[null],"nullable":true},{"type":"integer"}]}"#,
        );
    }

    #[test]
    fn an_enum_of_null_and_a_const_of_null_are_null_members() {
        schema_case(r#"{"oneOf":[{"type":"string"},{"enum":[null]}]}"#, r#"{"oneOf":[{"type":"string","nullable":true}]}"#);
        schema_case(r#"{"anyOf":[{"type":"string"},{"const":null}]}"#, r#"{"anyOf":[{"type":"string","nullable":true}]}"#);
        // With a type, the enum is not a null schema.
        schema_case(
            r#"{"oneOf":[{"type":"string"},{"type":"string","enum":[null]}]}"#,
            r#"{"oneOf":[{"type":"string"},{"type":"string","enum":[null]}]}"#,
        );
    }

    #[test]
    fn null_members_fold_in_nested_schemas() {
        schema_case(
            r#"{"type":"object","properties":{"a":{"type":"array","items":{"oneOf":[{"type":"number"},{"type":"null"}]}}}}"#,
            r#"{"type":"object","properties":{"a":{"type":"array","items":{"oneOf":[{"type":"number","nullable":true}]}}}}"#,
        );
    }

    #[test]
    fn a_group_of_only_null_members_stays_with_nullable_enums() {
        let notes = schema_case(r#"{"oneOf":[{"type":"null"}]}"#, r#"{"oneOf":[{"type":"string","enum":[null],"nullable":true}]}"#);
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn several_types_with_null_put_nullable_into_a_member() {
        // Regression: `nullable` sat next to the `anyOf`, with no `type`.
        schema_case(
            r#"{"type":["string","integer","null"]}"#,
            r#"{"anyOf":[{"type":"string","nullable":true},{"type":"integer"}]}"#,
        );
    }

    // --- Schema: const, bounds, examples ----------------------------------

    #[test]
    fn const_becomes_an_enum_of_one_value() {
        let notes = schema_case(
            r#"{"type":"object","properties":{"kind":{"type":"string","const":"cat"},"zero":{"const":0},"no":{"const":false},"deep":{"allOf":[{"const":{"a":1}}]}}}"#,
            r#"{"type":"object","properties":{"kind":{"type":"string","enum":["cat"]},"zero":{"enum":[0]},"no":{"enum":[false]},"deep":{"allOf":[{"enum":[{"a":1}]}]}}}"#,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn const_wins_over_an_enum_and_a_null_const_is_nullable() {
        schema_case(r#"{"enum":["a","b"],"const":"a"}"#, r#"{"enum":["a"]}"#);
        schema_case(r#"{"const":null}"#, r#"{"enum":[null],"type":"string","nullable":true}"#);
        // A type that is not null takes no null, in 3.1 as in 3.0.
        schema_case(r#"{"type":"integer","const":null}"#, r#"{"type":"integer","enum":[null]}"#);
    }

    #[test]
    fn a_const_that_is_not_in_the_enum_takes_no_value() {
        // Regression: the `const` replaced the `enum`, so "c" became valid.
        let notes = schema_case(r#"{"enum":["a","b"],"const":"c"}"#, r#"{"not":{}}"#);
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].level, Level::Info);
        // Numbers are equal by value, objects with their members in any order.
        schema_case(r#"{"enum":[1.0,2],"const":1}"#, r#"{"enum":[1]}"#);
        schema_case(r#"{"enum":[{"a":1,"b":2}],"const":{"b":2,"a":1}}"#, r#"{"enum":[{"b":2,"a":1}]}"#);
    }

    #[test]
    fn empty_required_and_enum_lists_go() {
        // Regression: 3.0 takes `required` and `enum` only with one value or
        // more.
        let notes = schema_case(
            r#"{"type":"object","required":[],"properties":{"s":{"type":"string","enum":[]}}}"#,
            r#"{"type":"object","properties":{"s":{"type":"string","not":{}}}}"#,
        );
        assert_eq!(notes.len(), 1);
        // With a `not` there already, the empty enum goes into an `allOf`.
        schema_case(r#"{"enum":[],"not":{"type":"string"}}"#, r#"{"allOf":[{"not":{}}],"not":{"type":"string"}}"#);
        schema_case(
            r#"{"enum":[],"not":{"type":"string"},"allOf":[{"minimum":1}]}"#,
            r#"{"not":{"type":"string"},"allOf":[{"minimum":1},{"not":{}}]}"#,
        );
    }

    #[test]
    fn a_numeric_exclusive_bound_becomes_a_bound_with_a_boolean() {
        let notes = schema_case(
            r#"{"type":"number","exclusiveMinimum":0,"exclusiveMaximum":1.5e2}"#,
            r#"{"type":"number","minimum":0,"exclusiveMinimum":true,"maximum":1.5e2,"exclusiveMaximum":true}"#,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn the_stricter_of_an_exclusive_and_an_inclusive_bound_stays() {
        // The exclusive bound is stricter, also when the two are equal.
        schema_case(r#"{"minimum":1,"exclusiveMinimum":5}"#, r#"{"minimum":5,"exclusiveMinimum":true}"#);
        schema_case(r#"{"minimum":5,"exclusiveMinimum":5.0}"#, r#"{"minimum":5.0,"exclusiveMinimum":true}"#);
        schema_case(r#"{"maximum":10,"exclusiveMaximum":7}"#, r#"{"maximum":7,"exclusiveMaximum":true}"#);
        // The inclusive bound is stricter.
        schema_case(r#"{"minimum":9,"exclusiveMinimum":5}"#, r#"{"minimum":9}"#);
        schema_case(r#"{"maximum":3,"exclusiveMaximum":7}"#, r#"{"maximum":3}"#);
    }

    #[test]
    fn a_boolean_exclusive_bound_stays() {
        schema_case(r#"{"minimum":1,"exclusiveMinimum":true}"#, r#"{"minimum":1,"exclusiveMinimum":true}"#);
    }

    #[test]
    fn one_example_of_examples_becomes_the_example() {
        let notes = schema_case(
            r#"{"type":"object","examples":[{"id":1}],"properties":{"examples":{"type":"string","examples":["x"]}}}"#,
            r#"{"type":"object","example":{"id":1},"properties":{"examples":{"type":"string","example":"x"}}}"#,
        );
        assert_eq!(notes, Vec::new());
        schema_case(r#"{"type":"string","examples":[]}"#, r#"{"type":"string"}"#);
    }

    #[test]
    fn several_examples_are_kept_as_an_extension() {
        let message = "OpenAPI 3.0 has one `example` for each schema. All the examples are kept as `x-examples`.";
        let notes = schema_case(
            r#"{"type":"string","examples":["a","b"],"minLength":1}"#,
            r#"{"type":"string","example":"a","x-examples":["a","b"],"minLength":1}"#,
        );
        assert_eq!(notes, vec![warning("#/components/schemas/A/examples", message)]);

        // An `example` that is there already stays.
        let notes = schema_case(r#"{"example":"z","examples":["a"]}"#, r#"{"example":"z","x-examples":["a"]}"#);
        assert_eq!(notes, vec![warning("#/components/schemas/A/examples", message)]);

        // Not a list.
        let notes = schema_case(r#"{"examples":{"a":1}}"#, r#"{"x-examples":{"a":1}}"#);
        assert_eq!(notes.len(), 1);
    }

    // --- Schema: content keywords -----------------------------------------

    #[test]
    fn base64_content_becomes_the_byte_format() {
        let notes = schema_case(r#"{"type":"string","contentEncoding":"base64"}"#, r#"{"type":"string","format":"byte"}"#);
        assert_eq!(notes, Vec::new());
        let notes = schema_case(
            r#"{"type":"string","format":"byte","contentEncoding":"base64"}"#,
            r#"{"type":"string","format":"byte"}"#,
        );
        assert_eq!(notes, Vec::new());
        schema_case(r#"{"type":["string","null"],"contentEncoding":"base64"}"#, r#"{"type":"string","format":"byte","nullable":true}"#);
    }

    #[test]
    fn an_encoding_that_3_0_cannot_say_is_kept_as_an_extension() {
        let notes = schema_case(
            r#"{"type":"string","format":"uuid","contentEncoding":"base64"}"#,
            r#"{"type":"string","format":"uuid","x-contentEncoding":"base64"}"#,
        );
        assert_eq!(notes, vec![kept("#/components/schemas/A/contentEncoding", "contentEncoding", "x-contentEncoding")]);
        let notes = schema_case(r#"{"type":"string","contentEncoding":"base32"}"#, r#"{"type":"string","x-contentEncoding":"base32"}"#);
        assert_eq!(notes.len(), 1);
        let notes = schema_case(r#"{"type":"integer","contentEncoding":"base64"}"#, r#"{"type":"integer","x-contentEncoding":"base64"}"#);
        assert_eq!(notes.len(), 1);
    }

    #[test]
    fn octet_stream_content_becomes_the_binary_format() {
        let notes = schema_case(
            r#"{"type":"string","contentMediaType":"application/octet-stream"}"#,
            r#"{"type":"string","format":"binary"}"#,
        );
        assert_eq!(notes, Vec::new());
        schema_case(
            r#"{"type":"string","format":"binary","contentMediaType":"application/octet-stream"}"#,
            r#"{"type":"string","format":"binary"}"#,
        );
        // Bytes in base64.
        let notes = schema_case(
            r#"{"type":"string","contentMediaType":"application/octet-stream","contentEncoding":"base64"}"#,
            r#"{"type":"string","format":"byte"}"#,
        );
        assert_eq!(notes, Vec::new());
        // A schema with no type.
        schema_case(r#"{"contentMediaType":"application/octet-stream"}"#, r#"{"format":"binary","type":"string"}"#);
    }

    #[test]
    fn a_media_type_that_3_0_cannot_say_is_kept_as_an_extension() {
        let notes = schema_case(
            r#"{"type":"string","contentMediaType":"image/png","contentEncoding":"base64"}"#,
            r#"{"type":"string","x-contentMediaType":"image/png","format":"byte"}"#,
        );
        assert_eq!(notes, vec![kept("#/components/schemas/A/contentMediaType", "contentMediaType", "x-contentMediaType")]);
        let notes = schema_case(
            r#"{"type":"string","format":"date","contentMediaType":"application/octet-stream"}"#,
            r#"{"type":"string","format":"date","x-contentMediaType":"application/octet-stream"}"#,
        );
        assert_eq!(notes.len(), 1);
        let notes = schema_case(
            r#"{"type":"string","contentMediaType":"application/json","contentSchema":{"type":["object","null"]}}"#,
            r#"{"type":"string","x-contentMediaType":"application/json","x-contentSchema":{"type":"object","nullable":true}}"#,
        );
        assert_eq!(notes.len(), 2);
    }

    // --- Schema: keywords that 3.0 does not have --------------------------

    #[test]
    fn keywords_of_json_schema_2020_12_are_kept_as_extensions() {
        let notes = schema_case(
            r#"{"$id":"https://example.com/a","$anchor":"a","type":"object","unevaluatedProperties":false,"patternProperties":{"^x":{"type":"string"}},"propertyNames":{"pattern":"^[a-z]+$"},"dependentSchemas":{"a":{"required":["b"]}},"dependentRequired":{"a":["b"]},"if":{"required":["a"]},"then":{"required":["b"]},"else":{"required":["c"]}}"#,
            r#"{"x-id":"https://example.com/a","x-anchor":"a","type":"object","x-unevaluatedProperties":false,"x-patternProperties":{"^x":{"type":"string"}},"x-propertyNames":{"pattern":"^[a-z]+$"},"x-dependentSchemas":{"a":{"required":["b"]}},"x-dependentRequired":{"a":["b"]},"x-if":{"required":["a"]},"x-then":{"required":["b"]},"x-else":{"required":["c"]}}"#,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(
            pointers,
            [
                "#/components/schemas/A/$id",
                "#/components/schemas/A/$anchor",
                "#/components/schemas/A/unevaluatedProperties",
                "#/components/schemas/A/patternProperties",
                "#/components/schemas/A/propertyNames",
                "#/components/schemas/A/if",
                "#/components/schemas/A/then",
                "#/components/schemas/A/else",
                "#/components/schemas/A/dependentSchemas",
                "#/components/schemas/A/dependentRequired",
            ]
        );
        assert!(notes.iter().all(|note| note.level == Level::Warning));
        assert_eq!(notes[3], kept("#/components/schemas/A/patternProperties", "patternProperties", "x-patternProperties"));
    }

    #[test]
    fn array_keywords_of_json_schema_2020_12_are_kept_as_extensions() {
        let notes = schema_case(
            r#"{"type":"array","items":{"type":"string"},"contains":{"const":"a"},"minContains":1,"maxContains":2,"unevaluatedItems":false}"#,
            r#"{"type":"array","items":{"type":"string"},"x-contains":{"enum":["a"]},"x-minContains":1,"x-maxContains":2,"x-unevaluatedItems":false}"#,
        );
        assert_eq!(notes.len(), 4);
    }

    #[test]
    fn a_keyword_stays_when_its_extension_is_in_use() {
        let notes = schema_case(r#"{"$id":"a","x-id":"mine"}"#, r#"{"$id":"a","x-id":"mine"}"#);
        assert_eq!(
            notes,
            vec![warning("#/components/schemas/A/$id", "OpenAPI 3.0 has no `$id`. `x-id` is in use, so `$id` stays.")]
        );
    }

    #[test]
    fn the_schema_keyword_goes_and_the_comment_is_kept() {
        let notes = schema_case(
            r#"{"$schema":"https://json-schema.org/draft/2020-12/schema","$comment":"Why","type":"object","properties":{"a":{"$comment":"Nested","type":"string"}}}"#,
            r#"{"x-comment":"Why","type":"object","properties":{"a":{"x-comment":"Nested","type":"string"}}}"#,
        );
        let got: Vec<(Level, &str)> = notes.iter().map(|note| (note.level, note.pointer.as_str())).collect();
        assert_eq!(
            got,
            [
                (Level::Warning, "#/components/schemas/A/properties/a/$comment"),
                (Level::Warning, "#/components/schemas/A/$comment"),
                (Level::Info, "#/components/schemas/A/$schema"),
            ]
        );
    }

    #[test]
    fn defs_are_kept_converted_and_their_refs_follow() {
        let notes = schema_case(
            r##"{"type":"object","properties":{"b":{"$ref":"#/components/schemas/A/$defs/B"}},"$defs":{"B":{"type":["string","null"]}}}"##,
            r##"{"type":"object","properties":{"b":{"$ref":"#/components/schemas/A/x-defs/B"}},"x-defs":{"B":{"type":"string","nullable":true}}}"##,
        );
        assert_eq!(notes, vec![kept("#/components/schemas/A/$defs", "$defs", "x-defs")]);
    }

    #[test]
    fn prefix_items_become_items_that_take_each_of_the_schemas() {
        let message = "OpenAPI 3.0 has no `prefixItems`. `items` now takes each of its schemas at any position. The schemas are kept as `x-prefixItems`.";
        // A closed tuple.
        let notes = schema_case(
            r#"{"type":"array","prefixItems":[{"type":"string"},{"type":["number","null"]}],"items":false}"#,
            r#"{"type":"array","x-prefixItems":[{"type":"string"},{"type":"number","nullable":true}],"items":{"anyOf":[{"type":"string"},{"type":"number","nullable":true}]},"maxItems":2}"#,
        );
        assert_eq!(notes, vec![warning("#/components/schemas/A/prefixItems", message)]);

        // A tuple with a schema for the other items.
        schema_case(
            r#"{"type":"array","prefixItems":[{"type":"string"}],"items":{"type":"integer"},"maxItems":5}"#,
            r#"{"type":"array","x-prefixItems":[{"type":"string"}],"items":{"anyOf":[{"type":"string"},{"type":"integer"}]},"maxItems":5}"#,
        );

        // A tuple that takes anything after the prefix.
        schema_case(
            r#"{"type":"array","prefixItems":[{"type":"string"}]}"#,
            r#"{"type":"array","x-prefixItems":[{"type":"string"}],"items":{}}"#,
        );

        // A closed tuple of one item, with a `maxItems` that is too high.
        schema_case(
            r#"{"type":"array","maxItems":4,"prefixItems":[{"const":1}],"items":false}"#,
            r#"{"type":"array","maxItems":1,"x-prefixItems":[{"enum":[1]}],"items":{"enum":[1]}}"#,
        );
    }

    #[test]
    fn boolean_schemas_become_objects() {
        let notes = schema_case(
            r#"{"type":"object","properties":{"any":true,"none":false},"additionalProperties":false,"not":true,"allOf":[true]}"#,
            r#"{"type":"object","properties":{"any":{},"none":{"not":{}}},"additionalProperties":false,"not":{},"allOf":[{}]}"#,
        );
        assert_eq!(notes, Vec::new());
        schema_case(r#"{"type":"array","items":true}"#, r#"{"type":"array","items":{}}"#);
        schema_case(r#"{"additionalProperties":{"type":["string","null"]}}"#, r#"{"additionalProperties":{"type":"string","nullable":true}}"#);
    }

    // --- Schema: $ref ------------------------------------------------------

    #[test]
    fn a_schema_ref_with_keywords_next_to_it_goes_into_an_all_of() {
        let notes = schema_case(
            r##"{"description":"A B","title":"B","$ref":"#/components/schemas/B","x-keep":1}"##,
            r##"{"description":"A B","title":"B","allOf":[{"$ref":"#/components/schemas/B"}],"x-keep":1}"##,
        );
        assert_eq!(notes, Vec::new());
        schema_case(
            r##"{"$ref":"#/components/schemas/B","allOf":[{"minLength":1}]}"##,
            r##"{"allOf":[{"$ref":"#/components/schemas/B"},{"minLength":1}]}"##,
        );
        // A property keeps its own description next to the reference.
        schema_case(
            r##"{"type":"object","properties":{"b":{"description":"Mine","$ref":"#/components/schemas/B"}}}"##,
            r##"{"type":"object","properties":{"b":{"description":"Mine","allOf":[{"$ref":"#/components/schemas/B"}]}}}"##,
        );
    }

    #[test]
    fn a_schema_ref_alone_or_with_extensions_stays() {
        let notes = schema_case(r##"{"$ref":"#/components/schemas/B"}"##, r##"{"$ref":"#/components/schemas/B"}"##);
        assert_eq!(notes, Vec::new());
        schema_case(r##"{"$ref":"#/components/schemas/B","x-a":1}"##, r##"{"$ref":"#/components/schemas/B","x-a":1}"##);
    }

    #[test]
    fn a_property_with_the_name_of_a_keyword_is_a_schema() {
        schema_case(
            r#"{"type":"object","properties":{"const":{"type":"string","const":"a"},"$ref":{"type":["string","null"]},"x-rate":{"type":["integer","null"]}}}"#,
            r#"{"type":"object","properties":{"const":{"type":"string","enum":["a"]},"$ref":{"type":"string","nullable":true},"x-rate":{"type":"integer","nullable":true}}}"#,
        );
    }

    #[test]
    fn values_of_enum_default_and_example_do_not_change() {
        schema_case(
            r#"{"enum":[{"type":["a","null"]}],"default":{"const":1},"example":{"examples":[1],"$ref":"x"}}"#,
            r#"{"enum":[{"type":["a","null"]}],"default":{"const":1},"example":{"examples":[1],"$ref":"x"}}"#,
        );
    }

    // --- Malformed input ---------------------------------------------------

    #[test]
    fn a_document_that_is_not_an_object_does_not_change() {
        for source in ["[1,2]", "\"text\"", "null", "3"] {
            let (document, notes) = run(source);
            assert_eq!(document.to_json(0), parse(source).to_json(0));
            assert_eq!(notes, Vec::new());
        }
    }

    #[test]
    fn wrong_types_in_the_document_stay_as_they_are() {
        let body = r#""info":"text","paths":{"/a":"text","/b":{"parameters":{"a":1},"get":[1],"post":{"parameters":[1,"a",null],"requestBody":7,"responses":[1],"callbacks":{"c":"text","d":{"e":3}},"security":{"a":1}}},"/c":{"$ref":7,"get":{"responses":{"200":"text","201":{"headers":[1],"content":{"a/b":"text","c/d":{"schema":"text","encoding":{"f":3,"g":{"headers":"h"}}}},"links":{"l":4}}}}}},"webhooks":[1],"components":{"schemas":["a"],"responses":3,"parameters":{"P":"text"},"headers":null,"requestBodies":{"B":[1]},"examples":{"E":1},"securitySchemes":{"s":"text","t":{"type":7}},"links":"l","callbacks":{"C":1},"pathItems":"text"},"security":"text""#;
        let notes = document_case(
            &format!(r#"{{"openapi":"3.1.0",{body}}}"#),
            &format!(r#"{{"openapi":"3.0.4",{}}}"#, body.replace("\"webhooks\"", "\"x-webhooks\"").replace("\"pathItems\"", "\"x-pathItems\"")),
        );
        assert_eq!(notes.len(), 2);
    }

    #[test]
    fn wrong_types_in_a_schema_stay_as_they_are() {
        let schema = r#"{"type":[1,"null"],"properties":["a"],"items":[{"type":"string"}],"allOf":{"a":1},"oneOf":"text","anyOf":3,"not":"text","additionalProperties":7,"exclusiveMinimum":"5","exclusiveMaximum":null,"enum":"text","nullable":"yes","format":7,"maxItems":"many"}"#;
        let notes = schema_case(schema, schema);
        assert_eq!(notes, Vec::new());

        schema_case(r#"{"type":[]}"#, r#"{"type":[]}"#);
        schema_case(r#"{"type":7}"#, r#"{"type":7}"#);
        schema_case(r##"{"$ref":7,"title":"T"}"##, r##"{"$ref":7,"title":"T"}"##);
        schema_case(r##"{"$ref":"#/a","allOf":"text"}"##, r##"{"$ref":"#/a","allOf":"text"}"##);
        // A schema that is not an object and not a boolean.
        schema_case(r#"{"properties":{"a":"text","b":null,"c":[true]}}"#, r#"{"properties":{"a":"text","b":null,"c":[true]}}"#);
        // The keywords are kept with any value.
        let notes = schema_case(r#"{"prefixItems":"text","contentEncoding":7}"#, r#"{"x-prefixItems":"text","x-contentEncoding":7}"#);
        assert_eq!(notes.len(), 2);
    }

    #[test]
    fn a_schema_that_is_too_deep_does_not_stop_the_step() {
        // The reader of JSON stops at 1024 levels, so the value is built here.
        // Each level is a schema in `not` and in `properties`. `MAX_DEPTH`
        // bounds the walk. A release build runs it on a stack of 1 MiB.
        // This test does not check the wasm module.
        let level = |inner: Value| {
            util::object(vec![
                ("type", parse(r#"["object","null"]"#)),
                ("properties", util::object(vec![("a", inner.clone())])),
                ("not", inner),
            ])
        };
        let mut schema = parse(r#"{"type":["string","null"]}"#);
        for _ in 0..12 {
            schema = level(schema);
        }
        // Past 12 levels the copies above grow too fast, so the rest is a
        // chain.
        for _ in 0..10000 {
            schema = util::object(vec![("type", parse(r#"["object","null"]"#)), ("not", schema)]);
        }
        let mut document = parse(&with_schema("3.1.0", "{}"));
        if let Some(components) = util::get_mut(&mut document, "components")
            && let Some(schemas) = util::get_mut(components, "schemas")
        {
            util::set(schemas, "A", schema);
        }
        // A debug build has much larger frames. With the bound, the walk
        // needs about 2 MiB there. With no bound, 3000 levels already need
        // more than 4 MiB, so on 4 MiB the 10000 levels make the test fail.
        let stack_size = if cfg!(debug_assertions) { 4 << 20 } else { 1 << 20 };
        let worker = std::thread::Builder::new().stack_size(stack_size).spawn(move || {
            let mut notes = Vec::new();
            convert(&mut document, &mut notes);
            let top = document.get("components").and_then(|c| c.get("schemas")).and_then(|s| s.get("A"));
            let result = top.map(|top| (util::str_at(top, "type").map(str::to_string), top.get("nullable").cloned()));
            // Dropping a value 3000 levels deep is recursive too: that is a
            // limit of `Value`, not of this step, so the test leaks it.
            std::mem::forget(document);
            result
        });
        let result = worker.unwrap().join().unwrap();
        assert_eq!(result, Some((Some("object".to_string()), Some(Value::Bool(true)))));
    }

    // --- Regressions --------------------------------------------------------

    #[test]
    fn a_ref_to_a_removed_null_member_becomes_a_schema_that_takes_only_null() {
        // Regression: the reference kept index 0, which then named the
        // string member.
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"OO":{"oneOf":[{"type":"null"},{"type":"string"}]},"R":{"$ref":"#/components/schemas/OO/oneOf/0"},"S":{"$ref":"#/components/schemas/OO/oneOf/1"},"U":{"$ref":"#/components/schemas/OO/oneOf/0/type"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"OO":{"oneOf":[{"type":"string","nullable":true}]},"R":{"type":"string","enum":[null],"nullable":true},"S":{"$ref":"#/components/schemas/OO/oneOf/0"},"U":{"$ref":"#/components/schemas/OO/oneOf/0/type"}}}}"##,
        );
        let pointers: Vec<(Level, &str)> = notes.iter().map(|note| (note.level, &*note.pointer)).collect();
        assert_eq!(
            pointers,
            vec![(Level::Info, "#/components/schemas/R/$ref"), (Level::Warning, "#/components/schemas/U/$ref")]
        );
    }

    #[test]
    fn refs_into_the_items_after_a_prefix_follow_them_into_the_any_of() {
        // Regression: `items` became an `anyOf` with no move, so a reference
        // below it pointed to nothing and one to it took the prefix too.
        document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"T":{"type":"array","prefixItems":[{"type":"string"}],"items":{"type":"object","properties":{"x":{"type":"integer"}}}},"R0":{"$ref":"#/components/schemas/T/items"},"R1":{"$ref":"#/components/schemas/T/items/properties/x"},"R2":{"$ref":"#/components/schemas/T/prefixItems/0"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"T":{"type":"array","x-prefixItems":[{"type":"string"}],"items":{"anyOf":[{"type":"string"},{"type":"object","properties":{"x":{"type":"integer"}}}]}},"R0":{"$ref":"#/components/schemas/T/items/anyOf/1"},"R1":{"$ref":"#/components/schemas/T/items/anyOf/1/properties/x"},"R2":{"$ref":"#/components/schemas/T/x-prefixItems/0"}}}}"##,
        );
    }

    #[test]
    fn a_ref_to_items_false_after_a_prefix_becomes_a_schema_that_takes_nothing() {
        // Regression: `items: false` became the schema of the prefix, and a
        // reference to it took a string with no note.
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"C":{"type":"array","prefixItems":[{"type":"string"}],"items":false},"D":{"type":"array","prefixItems":[{"type":"string"},{"type":"integer"}],"items":false},"RC":{"$ref":"#/components/schemas/C/items"},"RD":{"description":"d","$ref":"#/components/schemas/D/items"}},"links":{"L":{"operationRef":"#/components/schemas/D/items"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"C":{"type":"array","x-prefixItems":[{"type":"string"}],"items":{"type":"string"},"maxItems":1},"D":{"type":"array","x-prefixItems":[{"type":"string"},{"type":"integer"}],"items":{"anyOf":[{"type":"string"},{"type":"integer"}]},"maxItems":2},"RC":{"not":{}},"RD":{"description":"d","allOf":[{"not":{}}]}},"links":{"L":{"operationRef":"#/components/schemas/D/items"}}}}"##,
        );
        let pointers: Vec<(Level, &str)> =
            notes.iter().filter(|note| !note.pointer.ends_with("/prefixItems")).map(|note| (note.level, &*note.pointer)).collect();
        assert_eq!(
            pointers,
            vec![
                (Level::Info, "#/components/schemas/RD/allOf/0/$ref"),
                (Level::Info, "#/components/schemas/RC/$ref"),
                (Level::Warning, "#/components/links/L/operationRef"),
            ]
        );
    }

    #[test]
    fn schemas_in_keywords_kept_as_extensions_are_converted_and_their_refs_follow() {
        // Regression: the schemas under `patternProperties`, `if` and the
        // like stayed 3.1, and a `$ref` in them to `$defs` broke.
        let notes = schema_case(
            r##"{"$defs":{"B":{"type":"string"}},"patternProperties":{"^a":{"$ref":"#/components/schemas/A/$defs/B","description":"d"}},"if":{"type":["string","null"]},"then":true,"dependentSchemas":{"a":{"const":1}},"unevaluatedProperties":false,"propertyNames":{"examples":["a","b"]}}"##,
            r##"{"x-defs":{"B":{"type":"string"}},"x-patternProperties":{"^a":{"allOf":[{"$ref":"#/components/schemas/A/x-defs/B"}],"description":"d"}},"x-if":{"type":"string","nullable":true},"x-then":true,"x-dependentSchemas":{"a":{"enum":[1]}},"x-unevaluatedProperties":false,"x-propertyNames":{"example":"a","x-examples":["a","b"]}}"##,
        );
        assert_eq!(notes.len(), 8);
    }

    #[test]
    fn a_comment_stays_with_a_warning_when_x_comment_is_in_use() {
        // Regression: the `$comment` stayed with no note.
        let notes = schema_case(r#"{"$comment":"a","x-comment":"b"}"#, r#"{"$comment":"a","x-comment":"b"}"#);
        assert_eq!(
            notes,
            vec![warning(
                "#/components/schemas/A/$comment",
                "OpenAPI 3.0 has no `$comment`. `x-comment` is in use, so `$comment` stays."
            )]
        );
    }

    #[test]
    fn a_closed_tuple_with_no_prefix_takes_no_items() {
        // Regression: `items: false` was set and never converted.
        schema_case(
            r#"{"type":"array","prefixItems":[],"items":false}"#,
            r#"{"type":"array","x-prefixItems":[],"items":{"not":{}},"maxItems":0}"#,
        );
    }

    #[test]
    fn prefix_items_next_to_items_that_are_not_a_schema_are_kept_as_an_extension() {
        let notes = schema_case(
            r#"{"type":"array","prefixItems":[{"const":1}],"items":[1]}"#,
            r#"{"type":"array","x-prefixItems":[{"enum":[1]}],"items":[1]}"#,
        );
        assert_eq!(notes, vec![kept("#/components/schemas/A/prefixItems", "prefixItems", "x-prefixItems")]);
    }

    #[test]
    fn references_in_example_maps_keep_their_summary_as_extensions() {
        // Regression: the `examples` of a media type and of a parameter were
        // not visited.
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"parameters":[{"name":"q","in":"query","schema":{"type":"string"},"examples":{"e":{"$ref":"#/components/examples/E","summary":"S"}}}],"responses":{"200":{"description":"ok","content":{"application/json":{"examples":{"e":{"$ref":"#/components/examples/E","description":"D"},"f":{"value":{"summary":1}}}}}}}}}},"components":{"examples":{"E":{"value":1}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"parameters":[{"name":"q","in":"query","schema":{"type":"string"},"examples":{"e":{"$ref":"#/components/examples/E","x-summary":"S"}}}],"responses":{"200":{"description":"ok","content":{"application/json":{"examples":{"e":{"$ref":"#/components/examples/E","x-description":"D"},"f":{"value":{"summary":1}}}}}}}}}},"components":{"examples":{"E":{"value":1}}}}"##,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(
            pointers,
            ["#/paths/~1a/get/parameters/0/examples/e", "#/paths/~1a/get/responses/200/content/application~1json/examples/e"]
        );
    }

    #[test]
    fn discriminator_mappings_follow_the_defs() {
        schema_case(
            r##"{"$defs":{"B":{"type":"object"}},"oneOf":[{"$ref":"#/components/schemas/A/$defs/B"}],"discriminator":{"propertyName":"k","mapping":{"b":"#/components/schemas/A/$defs/B","c":"C"}}}"##,
            r##"{"x-defs":{"B":{"type":"object"}},"oneOf":[{"$ref":"#/components/schemas/A/x-defs/B"}],"discriminator":{"propertyName":"k","mapping":{"b":"#/components/schemas/A/x-defs/B","c":"C"}}}"##,
        );
    }

    #[test]
    fn callbacks_and_webhooks_with_names_that_start_with_x_are_converted() {
        // Regression: the names of callbacks and of webhooks are free, but
        // the step skipped those that start with `x-`.
        document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"responses":{"200":{"description":"ok"}},"callbacks":{"x-done":{"{$url}":{"post":{"requestBody":{"content":{"a/b":{"schema":{"const":1}}}},"responses":{"200":{"description":"ok"}}}}}}}}},"webhooks":{"x-new":{"post":{"requestBody":{"content":{"a/b":{"schema":{"const":2}}}},"responses":{"200":{"description":"ok"}}}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"responses":{"200":{"description":"ok"}},"callbacks":{"x-done":{"{$url}":{"post":{"requestBody":{"content":{"a/b":{"schema":{"enum":[1]}}}},"responses":{"200":{"description":"ok"}}}}}}}}},"x-webhooks":{"x-new":{"post":{"requestBody":{"content":{"a/b":{"schema":{"enum":[2]}}}},"responses":{"200":{"description":"ok"}}}}}}"##,
        );
    }

    #[test]
    fn a_ref_with_examples_becomes_an_all_of_with_one_example() {
        // Ported from the reference: "resolves $ref schema examples to a
        // single example".
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"a":{"type":"string","examples":["foo","bar"]},"b":{"description":"a B string","title":"a B string","$ref":"#/components/schemas/a","examples":["Foo","Bar"]}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"a":{"type":"string","example":"foo","x-examples":["foo","bar"]},"b":{"description":"a B string","title":"a B string","allOf":[{"$ref":"#/components/schemas/a"}],"example":"Foo","x-examples":["Foo","Bar"]}}}}"##,
        );
        assert_eq!(notes.len(), 2);
    }

    #[test]
    fn keywords_that_3_0_does_not_have_are_kept_as_extensions() {
        // Regression: only a fixed list of keywords moved, so keywords of
        // older drafts and of vendors made the output invalid.
        let notes = schema_case(
            r##"{"type":"string","is_image":true,"additionalItems":false,"$recursiveRef":"#","x-own":1,"nullable":true}"##,
            r##"{"type":"string","x-is_image":true,"x-additionalItems":false,"x-recursiveRef":"#","x-own":1,"nullable":true}"##,
        );
        let pointers: Vec<&str> = notes.iter().map(|note| note.pointer.as_str()).collect();
        assert_eq!(
            pointers,
            [
                "#/components/schemas/A/is_image",
                "#/components/schemas/A/additionalItems",
                "#/components/schemas/A/$recursiveRef",
            ]
        );
        assert!(notes.iter().all(|note| note.level == Level::Warning));
    }

    #[test]
    fn an_array_gets_items() {
        // Regression: 3.0 says that `items` MUST be there for an array.
        schema_case(r#"{"type":"array"}"#, r#"{"type":"array","items":{}}"#);
        schema_case(r#"{"type":["array","string"]}"#, r#"{"anyOf":[{"type":"array","items":{}},{"type":"string"}]}"#);
        // The `items` of the source go into the array member.
        schema_case(
            r#"{"type":["string","array"],"items":{"type":["string","null"]},"minItems":1}"#,
            r#"{"anyOf":[{"type":"string"},{"type":"array","items":{"type":"string","nullable":true}}],"minItems":1}"#,
        );
    }

    #[test]
    fn unevaluated_properties_with_nothing_in_place_become_additional_properties() {
        // Regression: the closed object became open in 3.0.
        let notes = schema_case(
            r#"{"type":"object","properties":{"a":{"type":"string"}},"unevaluatedProperties":{"type":["integer","null"]}}"#,
            r#"{"type":"object","properties":{"a":{"type":"string"}},"additionalProperties":{"type":"integer","nullable":true}}"#,
        );
        assert_eq!(notes, Vec::new());
        // With an `allOf`, the two keywords mean different things.
        let notes = schema_case(
            r#"{"allOf":[{"properties":{"a":{}}}],"unevaluatedProperties":false}"#,
            r#"{"allOf":[{"properties":{"a":{}}}],"x-unevaluatedProperties":false}"#,
        );
        assert_eq!(notes.len(), 1);
        // A reference into it follows.
        document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"unevaluatedProperties":{"$defs":{"C":{}}}},"B":{"$ref":"#/components/schemas/A/unevaluatedProperties/$defs/C"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"additionalProperties":{"x-defs":{"C":{}}}},"B":{"$ref":"#/components/schemas/A/additionalProperties/x-defs/C"}}}}"##,
        );
    }

    #[test]
    fn a_property_named_defs_is_not_renamed_in_a_ref() {
        // Regression: each `$defs` part of a pointer became `x-defs`, also
        // the name of a property, which the walk does not rename.
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"type":"object","properties":{"$defs":{"type":"object","properties":{"b":{"type":"string"}}}}},"B":{"$ref":"#/components/schemas/A/properties/$defs/properties/b"},"$defs":{"type":"string"},"C":{"$ref":"#/components/schemas/$defs"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"type":"object","properties":{"$defs":{"type":"object","properties":{"b":{"type":"string"}}}}},"B":{"$ref":"#/components/schemas/A/properties/$defs/properties/b"},"$defs":{"type":"string"},"C":{"$ref":"#/components/schemas/$defs"}}}}"##,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn refs_follow_moves_below_moves_in_extensions_and_with_percent_escapes() {
        // The `items` of `B` move into its array member, below a `$defs`
        // that becomes `x-defs`, and a `$defs` below them moves too.
        document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"$defs":{"B":{"type":["string","array"],"items":{"$defs":{"C":{"type":"integer"}}}}}},"D":{"$ref":"#/components/schemas/A/$defs/B/items/$defs/C"},"E":{"$ref":"#/components/schemas/A/%24defs/B"},"F":{"x-ref":{"$ref":"#/components/schemas/A/$defs/B"}}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"x-defs":{"B":{"anyOf":[{"type":"string"},{"type":"array","items":{"x-defs":{"C":{"type":"integer"}}}}]}}},"D":{"$ref":"#/components/schemas/A/x-defs/B/anyOf/1/items/x-defs/C"},"E":{"$ref":"#/components/schemas/A/x-defs/B"},"F":{"x-ref":{"$ref":"#/components/schemas/A/x-defs/B"}}}}}"##,
        );
    }

    #[test]
    fn a_ref_to_an_anchor_becomes_a_pointer() {
        // Regression: `#a` pointed to nothing in 3.0, which has no anchors.
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"$defs":{"N":{"$anchor":"a","type":"string"}}},"B":{"$ref":"#a"},"C":{"$ref":"#nowhere"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"x-defs":{"N":{"x-anchor":"a","type":"string"}}},"B":{"$ref":"#/components/schemas/A/x-defs/N"},"C":{"$ref":"#nowhere"}}}}"##,
        );
        let last = notes.last().map(|note| note.pointer.as_str());
        assert_eq!(last, Some("#/components/schemas/C/$ref"));
    }

    #[test]
    fn a_string_with_the_media_type_of_a_file_is_binary() {
        // Regression: `contentMediaType: image/png` became a text string.
        let notes = schema_case(
            r#"{"type":"string","contentMediaType":"image/png"}"#,
            r#"{"type":"string","x-contentMediaType":"image/png","format":"binary"}"#,
        );
        assert_eq!(notes, vec![kept("#/components/schemas/A/contentMediaType", "contentMediaType", "x-contentMediaType")]);
        // Text stays text.
        schema_case(
            r#"{"type":"string","contentMediaType":"application/json"}"#,
            r#"{"type":"string","x-contentMediaType":"application/json"}"#,
        );
        schema_case(r#"{"type":"string","contentMediaType":"text/html"}"#, r#"{"type":"string","x-contentMediaType":"text/html"}"#);
    }

    #[test]
    fn refs_follow_members_of_a_group_that_move() {
        // The null member goes, so the member after it moves up. The `$ref`
        // goes in front of the `allOf`, so its members move down.
        document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"anyOf":[{"type":"null"},{"type":"object","properties":{"p":{"$defs":{"q":{"type":"string"}}}}}]},"B":{"$ref":"#/components/schemas/X","description":"d","allOf":[{"properties":{"z":{"$defs":{"w":{"type":"string"}}}}}]},"R1":{"$ref":"#/components/schemas/A/anyOf/1/properties/p/$defs/q"},"R2":{"$ref":"#/components/schemas/B/allOf/0/properties/z/$defs/w"},"X":{}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"anyOf":[{"type":"object","properties":{"p":{"x-defs":{"q":{"type":"string"}}}},"nullable":true}]},"B":{"description":"d","allOf":[{"$ref":"#/components/schemas/X"},{"properties":{"z":{"x-defs":{"w":{"type":"string"}}}}}]},"R1":{"$ref":"#/components/schemas/A/anyOf/0/properties/p/x-defs/q"},"R2":{"$ref":"#/components/schemas/B/allOf/1/properties/z/x-defs/w"},"X":{}}}}"##,
        );
    }

    #[test]
    fn a_ref_to_an_anchor_in_a_member_that_moved_finds_it() {
        // The anchor is in the third member, which becomes the second.
        document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"anyOf":[{"type":"null"},{"type":"string"},{"$anchor":"o","type":"object"}]},"R":{"$ref":"#o"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"anyOf":[{"type":"string","nullable":true},{"x-anchor":"o","type":"object"}]},"R":{"$ref":"#/components/schemas/A/anyOf/1"}}}}"##,
        );
    }

    #[test]
    fn a_ref_to_an_anchor_that_moved_to_the_index_of_a_removed_null_member_finds_it() {
        // Regression: the anchor's pointer has the new index, which is the
        // index of the removed null member in the source. The step took it
        // for that member and wrote a schema that takes only `null`.
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"OO":{"oneOf":[{"type":"null"},{"$anchor":"s","type":"string"}]},"R":{"$ref":"#s"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"OO":{"oneOf":[{"x-anchor":"s","type":"string","nullable":true}]},"R":{"$ref":"#/components/schemas/OO/oneOf/0"}}}}"##,
        );
        assert!(notes.iter().all(|note| !note.message.contains("only `null`")));
        // The same one level down, in `items` after `prefixItems`.
        document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"T":{"type":"array","prefixItems":[{"type":"integer"}],"items":{"anyOf":[{"type":"null"},{"$anchor":"s","type":"string"}]}},"R":{"$ref":"#s"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"T":{"type":"array","x-prefixItems":[{"type":"integer"}],"items":{"anyOf":[{"type":"integer"},{"anyOf":[{"x-anchor":"s","type":"string","nullable":true}]}]}},"R":{"$ref":"#/components/schemas/T/items/anyOf/1/anyOf/0"}}}}"##,
        );
    }

    #[test]
    fn a_rewritten_ref_keeps_its_percent_escapes() {
        document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"$defs":{"c d":{"type":"string"}}},"R":{"$ref":"#/components/schemas/A/%24defs/c%20d"},"S":{"$ref":"#/components/schemas/A/$defs/c%20d"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"x-defs":{"c d":{"type":"string"}}},"R":{"$ref":"#/components/schemas/A/x-defs/c%20d"},"S":{"$ref":"#/components/schemas/A/x-defs/c%20d"}}}}"##,
        );
        // A new part gets escapes too.
        document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"$defs":{"c d":{"$anchor":"a"}}},"R":{"$ref":"#a"}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},"components":{"schemas":{"A":{"x-defs":{"c d":{"x-anchor":"a"}}},"R":{"$ref":"#/components/schemas/A/x-defs/c%20d"}}}}"##,
        );
    }

    #[test]
    fn refs_in_example_data_do_not_change() {
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"responses":{"default":{"$ref":"#/components/responses/R"},"200":{"description":"ok","content":{"a/b":{"example":{"$ref":"#/components/schemas/A/$defs/B"},"schema":{"$ref":"#/components/schemas/A/$defs/B"}},"c/d":{"examples":{"default":{"$ref":"#/components/examples/E"},"e":{"value":{"$ref":"#nope"}}}}}}}}}},"components":{"responses":{"R":{"description":"r"}},"examples":{"E":{"value":1}},"schemas":{"A":{"$defs":{"B":{"type":"string"}},"default":{"$ref":"#/components/schemas/A/$defs/B"},"properties":{"default":{"$ref":"#/components/schemas/A/$defs/B"}}}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{"/a":{"get":{"responses":{"default":{"$ref":"#/components/responses/R"},"200":{"description":"ok","content":{"a/b":{"example":{"$ref":"#/components/schemas/A/$defs/B"},"schema":{"$ref":"#/components/schemas/A/x-defs/B"}},"c/d":{"examples":{"default":{"$ref":"#/components/examples/E"},"e":{"value":{"$ref":"#nope"}}}}}}}}}},"components":{"responses":{"R":{"description":"r"}},"examples":{"E":{"value":1}},"schemas":{"A":{"x-defs":{"B":{"type":"string"}},"default":{"$ref":"#/components/schemas/A/$defs/B"},"properties":{"default":{"$ref":"#/components/schemas/A/x-defs/B"}}}}}}"##,
        );
        // No warning about an anchor in the example value.
        assert_eq!(notes, vec![kept("#/components/schemas/A/$defs", "$defs", "x-defs")]);
    }

    #[test]
    fn roles_of_a_scheme_that_is_a_ref_to_an_api_key_go() {
        let (document, _) = run(
            r##"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"security":[{"r":["admin"]}],"paths":{},"components":{"securitySchemes":{"key":{"type":"apiKey","in":"header","name":"X"},"r":{"$ref":"#/components/securitySchemes/key"},"loop":{"$ref":"#/components/securitySchemes/loop"}}}}"##,
        );
        assert_eq!(document.get("security").map(|value| value.to_json(0)), Some(r#"[{"r":[]}]"#.to_string()));
    }

    #[test]
    fn an_extension_that_the_step_makes_next_to_a_ref_moves_the_ref_into_an_all_of() {
        let notes = schema_case(
            r##"{"$ref":"#/components/schemas/B","$id":"https://example.com/b","$schema":"https://json-schema.org/draft/2020-12/schema","x-a":1}"##,
            r##"{"allOf":[{"$ref":"#/components/schemas/B"}],"x-id":"https://example.com/b","x-a":1}"##,
        );
        assert_eq!(notes.len(), 2);
    }

    #[test]
    fn a_json_null_in_a_type_list_is_the_null_type() {
        schema_case(r#"{"type":["string",null]}"#, r#"{"type":"string","nullable":true}"#);
    }

    #[test]
    fn converting_a_converted_document_changes_nothing_more() {
        let source = r##"{"openapi":"3.1.0","info":{"title":"T","version":"1","summary":"S"},"paths":{"/a":{"get":{"security":[{"m":[]}],"responses":{"200":{"description":"ok","content":{"a/b":{"schema":{"$ref":"#/components/schemas/A/$defs/B","description":"d"}}}}}}}},"webhooks":{"w":{}},"components":{"securitySchemes":{"m":{"type":"mutualTLS"}},"schemas":{"A":{"$defs":{"B":{"type":["string","integer","null"],"examples":[1,2],"exclusiveMinimum":0,"$comment":"c"}},"prefixItems":[{"const":1}],"items":false}}}}"##;
        let (once, _) = run(source);
        let mut twice = once.clone();
        let mut notes = Vec::new();
        convert(&mut twice, &mut notes);
        assert_eq!(twice.to_json(0), once.to_json(0));
        assert_eq!(notes, Vec::new());
    }

    // --- A larger document -------------------------------------------------

    #[test]
    fn converts_a_larger_document() {
        let notes = document_case(
            r##"{"openapi":"3.1.0","info":{"title":"Pets","version":"1","license":{"name":"Apache 2.0","identifier":"Apache-2.0"}},"paths":{"/pets":{"get":{"parameters":[{"name":"limit","in":"query","schema":{"type":["integer","null"],"exclusiveMinimum":0,"examples":[10]}}],"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"type":"array","items":{"$ref":"#/components/schemas/Pet"}}}}}}},"post":{"requestBody":{"content":{"application/octet-stream":{"schema":{"contentMediaType":"application/octet-stream"}}}},"responses":{"201":{"description":"made"}}}}},"components":{"schemas":{"Pet":{"type":"object","properties":{"id":{"type":"string","$comment":"uuid soon"},"kind":{"const":"pet"},"owner":{"oneOf":[{"$ref":"#/components/schemas/Owner"},{"type":"null"}]},"photo":{"type":"string","contentEncoding":"base64"}}},"Owner":{"type":"object","properties":{"name":{"type":["string","null"]}}}}}}"##,
            r##"{"openapi":"3.0.4","info":{"title":"Pets","version":"1","license":{"name":"Apache 2.0","x-identifier":"Apache-2.0"}},"paths":{"/pets":{"get":{"parameters":[{"name":"limit","in":"query","schema":{"type":"integer","minimum":0,"exclusiveMinimum":true,"example":10,"nullable":true}}],"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"type":"array","items":{"$ref":"#/components/schemas/Pet"}}}}}}},"post":{"requestBody":{"content":{"application/octet-stream":{"schema":{"format":"binary","type":"string"}}}},"responses":{"201":{"description":"made"}}}}},"components":{"schemas":{"Pet":{"type":"object","properties":{"id":{"type":"string","x-comment":"uuid soon"},"kind":{"enum":["pet"]},"owner":{"oneOf":[{"$ref":"#/components/schemas/Owner"},{"type":"string","enum":[null],"nullable":true}]},"photo":{"type":"string","format":"byte"}}},"Owner":{"type":"object","properties":{"name":{"type":"string","nullable":true}}}}}}"##,
        );
        assert_eq!(
            notes,
            vec![
                kept("#/info/license/identifier", "identifier", "x-identifier"),
                kept("#/components/schemas/Pet/properties/id/$comment", "$comment", "x-comment"),
            ]
        );
    }
}
