//! OpenAPI 3.0 to 3.1.
//!
//! The two versions have the same document layout. What changes is the
//! schema: 3.1 uses JSON Schema 2020-12, so `nullable`, the boolean
//! `exclusiveMinimum` and `exclusiveMaximum`, the schema `example`, and the
//! formats `byte` and `binary` get their 3.1 form in every schema of the
//! document. Outside the schemas, `x-webhooks` becomes `webhooks`.
//!
//! 3.1 can say all that 3.0 can, so the notes of this step are rare.

use skmtc_overlays::value::Value;

use crate::note::Note;
use crate::util;
use crate::version::Version;

/// The walk stops below this many levels of the document. The release build
/// aborts on a stack overflow, so the recursion must have an end.
const MAX_DEPTH: usize = 1024;

pub fn convert(document: &mut Value, notes: &mut Vec<Note>) {
    util::remove(document, "swagger");
    util::remove(document, "openapi");
    let Value::Object(members) = document else {
        return;
    };
    members.insert(0, ("openapi".into(), util::string(Version::V3_1.text())));

    // `x-webhooks` is the name that 3.0 documents use for what 3.1 has as
    // `webhooks`. A document that has the two keeps the two.
    let webhooks_are_object = matches!(document.get("x-webhooks"), Some(Value::Object(_)));
    if webhooks_are_object && document.get("webhooks").is_none() && util::rename(document, "x-webhooks", "webhooks") {
        notes.push(Note::info("#/webhooks", "`x-webhooks` is now `webhooks`, which OpenAPI 3.1 has for it."));
        move_webhook_refs(document);
    }

    let mut walk = Walk { notes, pointer: String::from("#"), stopped: false };
    walk.map(document, "paths", 0, true, Walk::path_item);
    // `webhooks` is a plain map of names, so an `x-` key is a webhook there.
    walk.map(document, "webhooks", 0, false, Walk::path_item);
    walk.key(document, "components", 0, Walk::components);
}

/// What the keys of an object are, for `move_webhook_refs`.
#[derive(Clone, Copy)]
enum Place {
    /// The document itself.
    Root,
    /// The `components` object: each member is a map of names.
    Components,
    /// A map of names, such as `properties`: no key is a keyword here.
    Names,
    /// Any other object: its keys are keywords and `x-` extensions.
    Plain,
}

/// Keys that hold data and not parts of the document. A `$ref` in them is
/// not a reference.
const DATA_KEYS: [&str; 6] = ["example", "examples", "default", "enum", "const", "value"];

/// Points each `$ref` to `#/x-webhooks` at `#/webhooks`, after the move.
/// Extensions and data are not read. The walk has its own stack, so a deep
/// document cannot overflow the stack of the program.
fn move_webhook_refs(document: &mut Value) {
    let mut stack = vec![(document, Place::Root)];
    while let Some((value, place)) = stack.pop() {
        match value {
            Value::Array(items) => stack.extend(items.iter_mut().map(|item| (item, Place::Plain))),
            Value::Object(members) => {
                for (name, child) in members.iter_mut() {
                    let key = &**name;
                    let next = match place {
                        Place::Names => Place::Plain,
                        _ if key.starts_with("x-") || DATA_KEYS.contains(&key) => continue,
                        Place::Root if key == "components" => Place::Components,
                        Place::Root if key == "webhooks" => Place::Names,
                        Place::Components => Place::Names,
                        _ if key == "properties" => Place::Names,
                        _ => {
                            if key == "$ref" {
                                move_webhook_ref(child);
                            }
                            Place::Plain
                        }
                    };
                    stack.push((child, next));
                }
            }
            _ => {}
        }
    }
}

fn move_webhook_ref(reference: &mut Value) {
    let Value::String(text) = reference else {
        return;
    };
    if let Some(rest) = text.strip_prefix("#/x-webhooks")
        && (rest.is_empty() || rest.starts_with('/'))
    {
        *text = format!("#/webhooks{rest}").into();
    }
}

/// A visit of one value of the document, at a depth.
type Visit<'a> = fn(&mut Walk<'a>, &mut Value, usize);

/// Goes to every schema of the document. It follows the layout of the
/// document, and does not look for schema keywords in other places: an
/// `example` of a parameter and a property with the name `nullable` are not
/// schema keywords.
struct Walk<'a> {
    notes: &'a mut Vec<Note>,
    /// The JSON pointer of the value that the walk is at.
    pointer: String,
    /// The depth limit was reached, and its note is written.
    stopped: bool,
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
        self.map(value, "headers", depth, false, Walk::parameter);
        self.map(value, "requestBodies", depth, false, Walk::content);
        self.map(value, "responses", depth, false, Walk::response);
        self.map(value, "callbacks", depth, false, Walk::callback);
        // 3.0 has no `pathItems`. A document that has them gets them converted.
        self.map(value, "pathItems", depth, false, Walk::path_item);
    }

    fn path_item(&mut self, value: &mut Value, depth: usize) {
        self.list(value, "parameters", depth, Walk::parameter);
        for method in util::METHODS {
            self.key(value, method, depth, Walk::operation);
        }
    }

    fn operation(&mut self, value: &mut Value, depth: usize) {
        self.list(value, "parameters", depth, Walk::parameter);
        self.key(value, "requestBody", depth, Walk::content);
        self.map(value, "responses", depth, true, Walk::response);
        self.map(value, "callbacks", depth, false, Walk::callback);
    }

    /// A Callback Object: a Path Item for each expression.
    fn callback(&mut self, value: &mut Value, depth: usize) {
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
        self.map(value, "headers", depth, false, Walk::parameter);
        self.content(value, depth);
    }

    /// A Parameter Object or a Header Object: the two keep their schema in
    /// the same places.
    fn parameter(&mut self, value: &mut Value, depth: usize) {
        self.key(value, "schema", depth, Walk::schema);
        self.content(value, depth);
    }

    /// The `content` of a parameter, a header, a request body or a response.
    fn content(&mut self, value: &mut Value, depth: usize) {
        self.map(value, "content", depth, false, Walk::media_type);
    }

    fn media_type(&mut self, value: &mut Value, depth: usize) {
        self.key(value, "schema", depth, Walk::schema);
        self.map(value, "encoding", depth, false, Walk::encoding);
    }

    fn encoding(&mut self, value: &mut Value, depth: usize) {
        self.map(value, "headers", depth, false, Walk::parameter);
    }

    /// Converts a schema, and first the schemas in it.
    fn schema(&mut self, value: &mut Value, depth: usize) {
        if !matches!(value, Value::Object(_)) {
            return;
        }
        self.map(value, "properties", depth, false, Walk::schema);
        for key in ["items", "additionalProperties", "not"] {
            self.key(value, key, depth, Walk::schema);
        }
        for key in ["allOf", "oneOf", "anyOf"] {
            self.list(value, key, depth, Walk::schema);
        }

        self.exclusive_bound(value, "exclusiveMinimum", "minimum");
        self.exclusive_bound(value, "exclusiveMaximum", "maximum");
        example(value);
        binary_format(value);
        nullable(value);
    }

    /// In 3.0 `exclusiveMinimum: true` changes what `minimum` means. In 3.1
    /// `exclusiveMinimum` is the bound itself. The same for the maximum.
    fn exclusive_bound(&mut self, schema: &mut Value, exclusive: &str, bound: &str) {
        match schema.get(exclusive) {
            // `false` is the default of 3.0, and 3.1 has no boolean here.
            Some(Value::Bool(false)) => {
                util::remove(schema, exclusive);
            }
            Some(Value::Bool(true)) => {
                if matches!(schema.get(bound), Some(Value::Number(_))) {
                    if let Some(number) = util::remove(schema, bound) {
                        util::set(schema, exclusive, number);
                    }
                } else {
                    // There is no bound to make exclusive, so the keyword
                    // did nothing in 3.0.
                    util::remove(schema, exclusive);
                    self.notes.push(Note::info(
                        self.pointer.clone(),
                        format!("`{exclusive}: true` had no `{bound}` to apply to. It is removed."),
                    ));
                }
            }
            _ => {}
        }
    }
}

/// `example: value` becomes `examples: [value]`, in the same place. 3.1
/// still reads `example`, so a schema that has `examples` too keeps the two.
fn example(schema: &mut Value) {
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
    }
}

/// The formats of 3.0 for bytes become the JSON Schema keywords for them:
/// `byte` is `contentEncoding: base64`, and `binary` is
/// `contentMediaType: application/octet-stream`.
fn binary_format(schema: &mut Value) {
    let is_string = match schema.get("type") {
        // Many documents give the format with no type.
        None => true,
        Some(Value::String(name)) => &**name == "string",
        Some(Value::Array(names)) => names.iter().any(|name| util::as_str(name) == Some("string")),
        Some(_) => false,
    };
    if !is_string {
        return;
    }
    let (keyword, text) = match util::str_at(schema, "format") {
        Some("byte" | "base64") => ("contentEncoding", "base64"),
        Some("binary") => ("contentMediaType", "application/octet-stream"),
        _ => return,
    };
    // A schema that says the keyword already keeps what it says.
    if schema.get(keyword).is_some() {
        return;
    }
    util::rename(schema, "format", keyword);
    util::set(schema, keyword, util::string(text));
}

/// 3.1 has no `nullable`: `null` is one of the types.
fn nullable(schema: &mut Value) {
    match schema.get("nullable") {
        // `false` is the default of 3.0.
        Some(Value::Bool(false)) => {
            util::remove(schema, "nullable");
            return;
        }
        Some(Value::Bool(true)) => {
            util::remove(schema, "nullable");
        }
        _ => return,
    }

    let has_type = schema.get("type").is_some();
    let refers = ["$ref", "allOf", "oneOf", "anyOf"].iter().any(|key| schema.get(key).is_some());

    // With no type of its own, the schema gets its type from the schemas it
    // refers to, and `null` cannot be added to them here. So `null` becomes
    // a choice next to the schema.
    if !has_type && refers {
        let inner = std::mem::replace(schema, Value::Null);
        let null = util::object(vec![("type", util::string("null"))]);
        *schema = util::object(vec![("anyOf", Value::Array(vec![inner, null]))]);
        return;
    }

    // An enum allows only its values, so `null` must be one of them.
    if let Some(Value::Array(values)) = util::get_mut(schema, "enum")
        && !values.contains(&Value::Null)
    {
        values.push(Value::Null);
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
        let rest = r##""info":{"title":"T","version":"1","license":{"name":"MIT"}},"x-root":{"nullable":true},"paths":{"/pets":{"x-path":{"example":1},"get":{"parameters":[{"name":"limit","in":"query","example":5,"schema":{"type":"integer","minimum":1}}],"responses":{"200":{"description":"ok","content":{"application/json":{"example":{"nullable":true},"schema":{"$ref":"#/components/schemas/Pet","description":"A pet"}}}}}}}},"components":{"schemas":{"Pet":{"type":"object","required":["name"],"properties":{"name":{"type":"string"},"nullable":{"type":"boolean"},"example":{"type":"string"}}}}}}"##;
        let notes = check(&format!(r#"{{"openapi":"3.0.3",{rest}"#), &format!(r#"{{"openapi":"3.1.2",{rest}"#));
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
    fn nullable_adds_null_to_the_enum() {
        check_schema(r#"{"type":"string","enum":["a","b"],"nullable":true}"#, r#"{"type":["string","null"],"enum":["a","b",null]}"#);
        check_schema(r#"{"type":"string","enum":["a",null],"nullable":true}"#, r#"{"type":["string","null"],"enum":["a",null]}"#);
        check_schema(r#"{"enum":[1,2],"nullable":true}"#, r#"{"enum":[1,2,null]}"#);
    }

    #[test]
    fn nullable_with_no_type_and_nothing_referred_to_is_removed() {
        check_schema(r#"{"nullable":true,"description":"Any value"}"#, r#"{"description":"Any value"}"#);
    }

    #[test]
    fn nullable_with_a_ref_or_a_composition_and_no_type_becomes_any_of() {
        check_schema(
            r##"{"$ref":"#/components/schemas/A","nullable":true}"##,
            r##"{"anyOf":[{"$ref":"#/components/schemas/A"},{"type":"null"}]}"##,
        );
        check_schema(
            r##"{"description":"d","allOf":[{"$ref":"#/components/schemas/A"}],"nullable":true}"##,
            r##"{"anyOf":[{"description":"d","allOf":[{"$ref":"#/components/schemas/A"}]},{"type":"null"}]}"##,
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

    #[test]
    fn nullable_with_a_type_and_a_composition_changes_the_type() {
        check_schema(
            r#"{"type":"object","nullable":true,"allOf":[{"type":"object"}]}"#,
            r#"{"type":["object","null"],"allOf":[{"type":"object"}]}"#,
        );
    }

    #[test]
    fn nullable_with_a_type_that_has_null_already_is_removed() {
        check_schema(r#"{"type":["string","null"],"nullable":true}"#, r#"{"type":["string","null"]}"#);
        check_schema(r#"{"type":["string","integer"],"nullable":true}"#, r#"{"type":["string","integer","null"]}"#);
        check_schema(r#"{"type":"null","nullable":true}"#, r#"{"type":"null"}"#);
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
            r##"{"openapi":"3.1.2","webhooks":{"a":{"$ref":"#/webhooks/b"},"b":{}},"paths":{"/p":{"$ref":"#/webhooks/a","x-ext":{"$ref":"#/x-webhooks/a"},"get":{"responses":{"200":{"description":"d","content":{"a/b":{"example":{"$ref":"#/x-webhooks/a"}}}}}}}},"components":{"schemas":{"x-S":{"$ref":"#/webhooks"},"T":{"properties":{"x-p":{"$ref":"#/webhooks/a"},"default":{"$ref":"#/x-webhooks-other/a"}},"default":{"$ref":"#/x-webhooks/a"}}}}}"##,
        );
        assert_eq!(notes.len(), 1);
        // With no move, the refs stay.
        let rest = r##""x-webhooks":{"a":{}},"webhooks":{"b":{"$ref":"#/x-webhooks/a"}}}"##;
        check(&format!(r#"{{"openapi":"3.0.3",{rest}"#), &format!(r#"{{"openapi":"3.1.2",{rest}"#));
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
        let source = r##"{"openapi":"3.0.3","x-webhooks":{"a":{"$ref":"#/x-webhooks/a"}},"components":{"schemas":{"S":{"type":"number","nullable":true,"minimum":1,"exclusiveMinimum":true,"example":1,"enum":[1],"properties":{"a":{"$ref":"#/components/schemas/S","nullable":true},"b":{"type":"string","format":"byte"}}}}}}"##;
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
        let rest = r#""paths":["a"],"webhooks":3,"components":{"schemas":{"A":"text","B":["x"],"C":true,"D":{"type":"object","properties":["a"],"items":"x","allOf":{"nullable":true},"not":5,"additionalProperties":true,"nullable":"yes","exclusiveMinimum":"true","minimum":"1","format":7,"enum":"a"},"E":{"type":7,"format":"binary"},"F":{"type":{"a":1},"format":"byte"}},"parameters":"p","headers":[1],"requestBodies":{"B":{"content":"c"}},"responses":{"R":{"headers":3,"content":{"a/b":{"schema":null,"encoding":[]}}}},"callbacks":{"C":[1],"D":{"e":"x"}}}}"#;
        let notes = check(&format!(r#"{{"openapi":"3.0.3",{rest}"#), &format!(r#"{{"openapi":"3.1.2",{rest}"#));
        assert!(notes.is_empty());
        let notes = check(
            r#"{"openapi":"3.0.3","paths":{"/a":"x","/b":{"parameters":{"a":1},"get":[1],"post":{"parameters":"p","requestBody":7,"responses":[],"callbacks":"c"}}},"components":"none"}"#,
            r#"{"openapi":"3.1.2","paths":{"/a":"x","/b":{"parameters":{"a":1},"get":[1],"post":{"parameters":"p","requestBody":7,"responses":[],"callbacks":"c"}}},"components":"none"}"#,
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
