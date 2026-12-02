//! The step from OpenAPI 3.1 to 3.0.
//!
//! It follows `deno/openapi-down-convert` (a port of
//! apiture/openapi-down-convert), with two differences. That converter finds
//! schemas by the key names `schema` and `schemas` at any place; this step
//! walks the known structure of an OpenAPI document, so a property or an
//! example with such a name is safe. And where that converter deletes a
//! keyword or stops with an error, this step keeps the keyword as an `x-`
//! extension and adds a note.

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

pub fn convert(document: &mut Value, notes: &mut Vec<Note>) {
    util::remove(document, "swagger");
    util::remove(document, "openapi");
    let Value::Object(members) = document else {
        return;
    };
    members.insert(0, ("openapi".into(), util::string(Version::V3_0.text())));

    let moves = Moves::of(document);
    let mut step = Step { notes, mutual_tls: Vec::new(), moves };
    step.document(document);
}

/// The places that the step moves, so that a `$ref` to them can follow.
/// A place moves only when its extension is free: when the extension is in
/// use, the place stays and so must the references to it.
struct Moves {
    webhooks: bool,
    path_items: bool,
    /// The pointers of the objects that have `$defs` and `x-defs` both. Their
    /// `$defs` stays.
    defs_stay: Vec<String>,
}

impl Moves {
    fn of(document: &Value) -> Moves {
        let components = document.get("components");
        let moves = |parent: Option<&Value>, key: &str, extension: &str| {
            parent.is_some_and(|parent| parent.get(key).is_some() && parent.get(extension).is_none())
        };
        Moves {
            webhooks: moves(Some(document), "webhooks", "x-webhooks"),
            path_items: moves(components, "pathItems", "x-pathItems"),
            defs_stay: defs_that_stay(document),
        }
    }
}

struct Step<'a> {
    notes: &'a mut Vec<Note>,
    /// The names of the `mutualTLS` security schemes. The step takes them out
    /// of each security requirement.
    mutual_tls: Vec<Box<str>>,
    moves: Moves,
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
        }
        self.strip_security(document);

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
        rewrite_ref_at(item, "$ref", &self.moves);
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
        self.strip_security(operation);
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
        if !self.reference(link, pointer) {
            rewrite_ref_at(link, "operationRef", &self.moves);
        }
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
        rewrite_ref_at(value, "$ref", &self.moves);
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
        // The schemes stay where they are when the extension is in use for
        // something that is not an object.
        if matches!(components.get("x-securitySchemes"), Some(other) if util::members(other).is_none()) {
            return;
        }
        let Some(schemes) = util::get_mut(components, "securitySchemes").and_then(util::members_mut) else {
            return;
        };
        let (moved, kept): (Vec<_>, Vec<_>) =
            std::mem::take(schemes).into_iter().partition(|(_, scheme)| util::str_at(scheme, "type") == Some("mutualTLS"));
        *schemes = kept;
        if moved.is_empty() {
            return;
        }
        for (name, _) in &moved {
            self.mutual_tls.push(name.clone());
            self.notes.push(Note::warning(
                util::child_pointer("#/components/securitySchemes", name),
                "OpenAPI 3.0 has no `mutualTLS` security scheme. The scheme is kept in `components.x-securitySchemes`, and the security requirements no longer name it. Each `security` that named it is kept as `x-security`.",
            ));
        }
        match util::get_mut(components, "x-securitySchemes").and_then(util::members_mut) {
            Some(members) => members.extend(moved),
            None => util::set(components, "x-securitySchemes", Value::Object(moved)),
        }
    }

    /// Takes the `mutualTLS` schemes out of the `security` of the document
    /// or of an operation. A requirement that named only such schemes goes
    /// away: as an empty object it would say that a call needs no security.
    /// The `security` of the source is kept as `x-security`, as the
    /// requirements without the scheme say less than the source did.
    fn strip_security(&mut self, parent: &mut Value) {
        if self.mutual_tls.is_empty() {
            return;
        }
        let Some(Value::Array(requirements)) = parent.get("security") else {
            return;
        };
        let names_scheme = requirements.iter().any(|requirement| {
            util::members(requirement).is_some_and(|members| members.iter().any(|(name, _)| self.mutual_tls.contains(name)))
        });
        if !names_scheme {
            return;
        }
        if parent.get("x-security").is_none() {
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
                !(members.is_empty() && before > 0)
            }
            _ => true,
        });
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

        const_to_enum(schema);
        self.single_type(schema, pointer);
        fold_null_members(schema);
        exclusive_bound(schema, "minimum", "exclusiveMinimum", true);
        exclusive_bound(schema, "maximum", "exclusiveMaximum", false);
        self.examples(schema, pointer);
        self.content(schema, pointer);
        let has_items = self.prefix_items(schema, pointer, depth);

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
        self.discriminator(schema);

        self.keywords(schema, pointer);
        schema_ref(schema, &self.moves);
    }

    /// The values of `discriminator.mapping` can be references.
    fn discriminator(&mut self, schema: &mut Value) {
        let Some(mapping) =
            util::get_mut(schema, "discriminator").and_then(|discriminator| util::get_mut(discriminator, "mapping"))
        else {
            return;
        };
        let Some(members) = util::members_mut(mapping) else {
            return;
        };
        for (_, target) in members.iter_mut() {
            if let Value::String(text) = target
                && let Some(moved) = rewrite_ref(text, &self.moves)
            {
                *text = moved.into();
            }
        }
    }

    /// `type: [..]` and `type: "null"` become one `type` and `nullable`.
    fn single_type(&mut self, schema: &mut Value, pointer: &str) {
        let mut names: Vec<Box<str>> = Vec::new();
        let mut has_null = false;
        match schema.get("type") {
            Some(Value::String(name)) if &**name == "null" => has_null = true,
            Some(Value::Array(types)) if !types.is_empty() => {
                for entry in types {
                    match entry {
                        Value::String(name) if &**name == "null" => has_null = true,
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
            // Only `null` is valid. Without a type, 3.0 says so with an enum.
            [] => {
                if schema.get("enum").is_some() {
                    util::remove(schema, "type");
                } else {
                    util::rename(schema, "type", "enum");
                    util::set(schema, "enum", Value::Array(vec![Value::Null]));
                }
            }
            [name] => util::set(schema, "type", Value::String(name.clone())),
            // Keywords such as `minLength` look only at values of their own
            // type, so they can stay next to the `anyOf`.
            _ => {
                let any_of =
                    Value::Array(names.iter().map(|name| util::object(vec![("type", Value::String(name.clone()))])).collect());
                let has_any_of = schema.get("anyOf").is_some();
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
        if has_null {
            util::set(schema, "nullable", Value::Bool(true));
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
            let is_binary = util::str_at(schema, "contentMediaType")
                .is_some_and(|text| text.eq_ignore_ascii_case("application/octet-stream"));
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
        if let Some(rest) = rest
            && !closed
        {
            choices.push(rest.clone());
        }

        let items = if open {
            Value::Object(Vec::new())
        } else if choices.len() > 1 {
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
        self.notes.push(Note::warning(
            util::child_pointer(pointer, "prefixItems"),
            "OpenAPI 3.0 has no `prefixItems`. `items` now takes each of its schemas at any position. The schemas are kept as `x-prefixItems`.",
        ));
        true
    }

    /// The keywords that only JSON Schema 2020-12 has.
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
            format!("OpenAPI 3.0 has no `{key}`. It is kept as `{extension}`.")
        };
        self.notes.push(Note::warning(util::child_pointer(pointer, key), message));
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
    // 3.0 takes `null` only in a schema with `nullable`.
    let is_null = constant == Value::Null;
    if schema.get("enum").is_some() {
        util::remove(schema, "const");
    } else {
        util::rename(schema, "const", "enum");
    }
    util::set(schema, "enum", Value::Array(vec![constant]));
    if is_null {
        util::set(schema, "nullable", Value::Bool(true));
    }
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

/// `oneOf: [A, {type: "null"}]` becomes `oneOf: [A]` and `nullable: true`,
/// and the same for `anyOf`. The group stays also with one member: 3.0
/// ignores a `nullable` that is next to a `$ref`.
fn fold_null_members(schema: &mut Value) {
    for key in ["oneOf", "anyOf"] {
        let Some(Value::Array(members)) = util::get_mut(schema, key) else {
            continue;
        };
        let nulls = members.iter().filter(|member| is_null_schema(member)).count();
        // A group of only null schemas stays. Each of them becomes a
        // nullable enum when the step gets to it.
        if nulls == 0 || nulls == members.len() {
            continue;
        }
        members.retain(|member| !is_null_schema(member));
        util::set(schema, "nullable", Value::Bool(true));
    }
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
/// source said. Extensions alone are no reason for that.
fn schema_ref(schema: &mut Value, moves: &Moves) {
    let Value::Object(members) = schema else {
        return;
    };
    let Some(at) = members.iter().position(|(name, _)| &**name == "$ref") else {
        return;
    };
    let Some((_, Value::String(target))) = members.get_mut(at) else {
        return;
    };
    if let Some(moved) = rewrite_ref(target, moves) {
        *target = moved.into();
    }
    let reference = util::object(vec![("$ref", Value::String(target.clone()))]);

    let has_siblings = members.iter().any(|(name, _)| &**name != "$ref" && !name.starts_with("x-"));
    if !has_siblings {
        return;
    }
    match members.iter_mut().find(|(name, _)| &**name == "allOf") {
        None => {
            if let Some(member) = members.get_mut(at) {
                *member = ("allOf".into(), Value::Array(vec![reference]));
            }
        }
        Some((_, Value::Array(all_of))) => {
            all_of.insert(0, reference);
            members.remove(at);
        }
        // `allOf` is not a list: leave the schema.
        Some(_) => {}
    }
}

/// Rewrites the reference at `key` when the place it points to moves.
fn rewrite_ref_at(parent: &mut Value, key: &str, moves: &Moves) {
    if let Some(Value::String(target)) = util::get_mut(parent, key)
        && let Some(moved) = rewrite_ref(target, moves)
    {
        *target = moved.into();
    }
}

/// The new text of a reference into this document, when the step moves the
/// place it points to. `None` when the reference stays as it is.
fn rewrite_ref(target: &str, moves: &Moves) -> Option<String> {
    let path = target.strip_prefix("#/")?;
    // `source` is the pointer of the source document up to the part, which
    // is what `defs_stay` holds.
    let mut source = String::from("#");
    let mut moved = String::from("#");
    for (index, part) in path.split('/').enumerate() {
        let new = match part {
            "webhooks" if index == 0 && moves.webhooks => "x-webhooks",
            "pathItems" if index == 1 && source == "#/components" && moves.path_items => "x-pathItems",
            "$defs" if !moves.defs_stay.contains(&source) => "x-defs",
            _ => part,
        };
        moved.push('/');
        moved.push_str(new);
        source.push('/');
        source.push_str(part);
    }
    (moved != target).then_some(moved)
}

/// The pointers of the objects that have both `$defs` and `x-defs`. The walk
/// keeps its own stack, so a deep document cannot use up the call stack.
fn defs_that_stay(document: &Value) -> Vec<String> {
    enum Part<'a> {
        Name(&'a str),
        Index(usize),
    }
    let mut found = Vec::new();
    let mut path: Vec<Part> = Vec::new();
    let mut stack: Vec<(usize, Option<Part>, &Value)> = vec![(0, None, document)];
    while let Some((depth, part, value)) = stack.pop() {
        path.truncate(depth.saturating_sub(1));
        if let Some(part) = part {
            path.push(part);
        }
        match value {
            Value::Object(members) => {
                if value.get("$defs").is_some() && value.get("x-defs").is_some() {
                    let mut pointer = String::from("#");
                    for part in &path {
                        match part {
                            Part::Name(name) => pointer = util::child_pointer(&pointer, name),
                            Part::Index(index) => pointer = format!("{pointer}/{index}"),
                        }
                    }
                    found.push(pointer);
                }
                for (name, child) in members.iter().filter(|(_, child)| child.is_container()) {
                    stack.push((depth + 1, Some(Part::Name(name)), child));
                }
            }
            Value::Array(items) => {
                for (index, child) in items.iter().enumerate().filter(|(_, child)| child.is_container()) {
                    stack.push((depth + 1, Some(Part::Index(index)), child));
                }
            }
            _ => {}
        }
    }
    found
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
        let moves = Moves { webhooks: true, path_items: true, defs_stay: Vec::new() };
        let rewrite = |target: &str| rewrite_ref(target, &moves);
        assert_eq!(rewrite("#/webhooks/newPet"), Some("#/x-webhooks/newPet".to_string()));
        assert_eq!(rewrite("#/webhooks"), Some("#/x-webhooks".to_string()));
        assert_eq!(rewrite("#/webhooksOther/a"), None);
        assert_eq!(rewrite("#/components/pathItems/P"), Some("#/components/x-pathItems/P".to_string()));
        assert_eq!(rewrite("#/paths/pathItems"), None);
        assert_eq!(
            rewrite("#/components/schemas/A/$defs/B/$defs/C"),
            Some("#/components/schemas/A/x-defs/B/x-defs/C".to_string())
        );
        assert_eq!(rewrite("#/components/schemas/Pet"), None);
        assert_eq!(rewrite("other.yaml#/$defs/B"), None);
        assert_eq!(rewrite("#"), None);
        assert_eq!(rewrite("#anchor"), None);
    }

    #[test]
    fn a_ref_follows_only_the_places_that_move() {
        let moves = Moves {
            webhooks: false,
            path_items: false,
            defs_stay: vec!["#/components/schemas/A".to_string()],
        };
        let rewrite = |target: &str| rewrite_ref(target, &moves);
        assert_eq!(rewrite("#/webhooks/newPet"), None);
        assert_eq!(rewrite("#/components/pathItems/P"), None);
        assert_eq!(rewrite("#/components/schemas/A/$defs/B"), None);
        assert_eq!(
            rewrite("#/components/schemas/A/$defs/B/$defs/C"),
            Some("#/components/schemas/A/$defs/B/x-defs/C".to_string())
        );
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
    fn finds_the_objects_whose_defs_stay() {
        let document = parse(r#"{"a":{"b~/c":[{"$defs":{},"x-defs":{}}]},"$defs":{},"d":{"$defs":{}}}"#);
        assert_eq!(defs_that_stay(&document), ["#/a/b~0~1c/0"]);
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
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].level, Level::Warning);
        assert_eq!(notes[0].pointer, "#/components/securitySchemes/mtls");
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
            r#"{"description":"D","anyOf":[{"type":"string"},{"type":"integer"}],"minLength":2,"nullable":true}"#,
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
        let notes = schema_case(r#"{"type":"null"}"#, r#"{"enum":[null],"nullable":true}"#);
        assert_eq!(notes, Vec::new());
        schema_case(r#"{"type":["null"],"description":"D"}"#, r#"{"enum":[null],"description":"D","nullable":true}"#);
        schema_case(r#"{"type":"null","enum":[null]}"#, r#"{"enum":[null],"nullable":true}"#);
    }

    #[test]
    fn a_null_member_of_one_of_becomes_nullable() {
        let notes = schema_case(
            r##"{"oneOf":[{"$ref":"#/components/schemas/B"},{"type":"null"}]}"##,
            r##"{"oneOf":[{"$ref":"#/components/schemas/B"}],"nullable":true}"##,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn a_null_member_of_any_of_becomes_nullable_and_the_others_stay() {
        schema_case(
            r#"{"anyOf":[{"type":"string"},{"type":"null","description":"none"},{"type":"integer"}]}"#,
            r#"{"anyOf":[{"type":"string"},{"type":"integer"}],"nullable":true}"#,
        );
    }

    #[test]
    fn an_enum_of_null_and_a_const_of_null_are_null_members() {
        schema_case(r#"{"oneOf":[{"type":"string"},{"enum":[null]}]}"#, r#"{"oneOf":[{"type":"string"}],"nullable":true}"#);
        schema_case(r#"{"anyOf":[{"type":"string"},{"const":null}]}"#, r#"{"anyOf":[{"type":"string"}],"nullable":true}"#);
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
            r#"{"type":"object","properties":{"a":{"type":"array","items":{"oneOf":[{"type":"number"}],"nullable":true}}}}"#,
        );
    }

    #[test]
    fn a_group_of_only_null_members_stays_with_nullable_enums() {
        let notes = schema_case(r#"{"oneOf":[{"type":"null"}]}"#, r#"{"oneOf":[{"enum":[null],"nullable":true}]}"#);
        assert_eq!(notes, Vec::new());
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
        schema_case(r#"{"const":null}"#, r#"{"enum":[null],"nullable":true}"#);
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
        // Each level is a schema in `not` and in `properties`, and the step
        // runs on a stack of 1 MiB, the stack of a wasm module.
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
        for _ in 0..3000 {
            schema = util::object(vec![("type", parse(r#"["object","null"]"#)), ("not", schema)]);
        }
        let mut document = parse(&with_schema("3.1.0", "{}"));
        if let Some(components) = util::get_mut(&mut document, "components")
            && let Some(schemas) = util::get_mut(components, "schemas")
        {
            util::set(schemas, "A", schema);
        }
        let worker = std::thread::Builder::new().stack_size(1 << 20).spawn(move || {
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
            r##"{"openapi":"3.0.4","info":{"title":"Pets","version":"1","license":{"name":"Apache 2.0","x-identifier":"Apache-2.0"}},"paths":{"/pets":{"get":{"parameters":[{"name":"limit","in":"query","schema":{"type":"integer","minimum":0,"exclusiveMinimum":true,"example":10,"nullable":true}}],"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"type":"array","items":{"$ref":"#/components/schemas/Pet"}}}}}}},"post":{"requestBody":{"content":{"application/octet-stream":{"schema":{"format":"binary","type":"string"}}}},"responses":{"201":{"description":"made"}}}}},"components":{"schemas":{"Pet":{"type":"object","properties":{"id":{"type":"string","x-comment":"uuid soon"},"kind":{"enum":["pet"]},"owner":{"oneOf":[{"$ref":"#/components/schemas/Owner"}],"nullable":true},"photo":{"type":"string","format":"byte"}}},"Owner":{"type":"object","properties":{"name":{"type":"string","nullable":true}}}}}}"##,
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
