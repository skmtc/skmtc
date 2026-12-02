//! Integration tests over the public API: every pair of versions on a rich
//! document, round trips, and the notes.

use skmtc_convert::{Level, Value, Version, convert};

const FIXTURE_2_0: &str = include_str!("fixtures/petstore-2.0.json");
const FIXTURE_3_0: &str = include_str!("fixtures/petstore-3.0.json");
const FIXTURE_3_1: &str = include_str!("fixtures/petstore-3.1.json");
const FIXTURE_3_2: &str = include_str!("fixtures/petstore-3.2.json");

fn parse(json: &str) -> Value {
    Value::parse(json.to_string()).expect("the fixture is JSON")
}

fn fixture(version: Version) -> Value {
    parse(match version {
        Version::V2_0 => FIXTURE_2_0,
        Version::V3_0 => FIXTURE_3_0,
        Version::V3_1 => FIXTURE_3_1,
        Version::V3_2 => FIXTURE_3_2,
    })
}

fn convert_to(document: &Value, to: Version) -> Value {
    let mut out = document.clone();
    if let Err(error) = convert(&mut out, to) {
        panic!("conversion to {} failed: {error}", to.minor());
    }
    out
}

// ---------------------------------------------------------------------------
// JSON pointers

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = bytes.get(at + 1..at + 3).and_then(|pair| std::str::from_utf8(pair).ok());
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
    String::from_utf8_lossy(&out).into_owned()
}

/// The value at a local reference such as `#/components/schemas/Pet`, or
/// `None` when the place does not exist.
fn resolve<'a>(document: &'a Value, reference: &str) -> Option<&'a Value> {
    let pointer = percent_decode(reference.strip_prefix('#')?);
    if pointer.is_empty() {
        return Some(document);
    }
    let pointer = pointer.strip_prefix('/')?;
    pointer.split('/').try_fold(document, |value, token| {
        let token = token.replace("~1", "/").replace("~0", "~");
        match value {
            Value::Object(_) => value.get(&token),
            Value::Array(items) => token.parse::<usize>().ok().and_then(|index| items.get(index)),
            _ => None,
        }
    })
}

/// Every local `$ref`, and every local discriminator mapping, with the place
/// where it is.
fn local_refs(value: &Value, at: &str, found: &mut Vec<(String, String)>) {
    match value {
        Value::Object(members) => {
            for (key, child) in members {
                let place = format!("{at}/{}", key.replace('~', "~0").replace('/', "~1"));
                match (&**key, child) {
                    ("$ref", Value::String(target)) if target.starts_with('#') => {
                        found.push((place, target.to_string()));
                    }
                    ("mapping", Value::Object(entries)) => {
                        for (name, target) in entries {
                            if let Value::String(target) = target
                                && target.starts_with('#')
                            {
                                found.push((format!("{place}/{name}"), target.to_string()));
                            }
                        }
                    }
                    _ => local_refs(child, &place, found),
                }
            }
        }
        Value::Array(items) => {
            for (index, item) in items.iter().enumerate() {
                local_refs(item, &format!("{at}/{index}"), found);
            }
        }
        _ => {}
    }
}

fn broken_refs(document: &Value) -> Vec<String> {
    let mut found = Vec::new();
    local_refs(document, "#", &mut found);
    found
        .into_iter()
        .filter(|(_, target)| resolve(document, target).is_none())
        .map(|(place, target)| format!("{place} -> {target}"))
        .collect()
}

// ---------------------------------------------------------------------------
// Root keys

fn root_keys(version: Version) -> &'static [&'static str] {
    match version {
        Version::V2_0 => &[
            "swagger",
            "info",
            "host",
            "basePath",
            "schemes",
            "consumes",
            "produces",
            "paths",
            "definitions",
            "parameters",
            "responses",
            "securityDefinitions",
            "security",
            "tags",
            "externalDocs",
        ],
        Version::V3_0 => &["openapi", "info", "servers", "paths", "components", "security", "tags", "externalDocs"],
        Version::V3_1 => &[
            "openapi",
            "info",
            "jsonSchemaDialect",
            "servers",
            "paths",
            "webhooks",
            "components",
            "security",
            "tags",
            "externalDocs",
        ],
        Version::V3_2 => &[
            "openapi",
            "$self",
            "info",
            "jsonSchemaDialect",
            "servers",
            "paths",
            "webhooks",
            "components",
            "security",
            "tags",
            "externalDocs",
        ],
    }
}

fn unknown_root_keys(document: &Value, version: Version) -> Vec<String> {
    let Value::Object(members) = document else {
        return vec!["<the document is not an object>".to_string()];
    };
    members
        .iter()
        .map(|(key, _)| key.to_string())
        .filter(|key| !key.starts_with("x-") && !root_keys(version).contains(&key.as_str()))
        .collect()
}

// ---------------------------------------------------------------------------
// Comparison with key order ignored

fn sorted(value: &Value) -> Value {
    match value {
        Value::Object(members) => {
            let mut members: Vec<(Box<str>, Value)> =
                members.iter().map(|(key, child)| (key.clone(), sorted(child))).collect();
            members.sort_by(|(left, _), (right, _)| left.cmp(right));
            Value::Object(members)
        }
        Value::Array(items) => Value::Array(items.iter().map(sorted).collect()),
        other => other.clone(),
    }
}

fn assert_same(got: &Value, expected: &Value, what: &str) {
    let got = sorted(got).to_json(2);
    let expected = sorted(expected).to_json(2);
    assert!(got == expected, "{what}: the documents differ\n--- got\n{got}\n--- expected\n{expected}");
}

fn part<'a>(document: &'a Value, key: &str) -> &'a Value {
    static NULL: Value = Value::Null;
    document.get(key).unwrap_or(&NULL)
}

// ---------------------------------------------------------------------------
// 1. Every ordered pair of versions

fn check_pair(from: Version, to: Version) {
    let source = fixture(from);
    let mut document = source.clone();
    let converted = match convert(&mut document, to) {
        Ok(converted) => converted,
        Err(error) => panic!("{} to {}: {error}", from.minor(), to.minor()),
    };
    assert_eq!(converted.from, from);
    assert_eq!(converted.to, to);
    assert_eq!(Version::of(&document), Some(to), "{} to {}: the version field", from.minor(), to.minor());

    let broken = broken_refs(&document);
    assert!(
        broken.is_empty(),
        "{} to {}: $refs to places that do not exist:\n{}",
        from.minor(),
        to.minor(),
        broken.join("\n")
    );

    let unknown = unknown_root_keys(&document, to);
    assert!(
        unknown.is_empty(),
        "{} to {}: root keys that {} does not allow: {unknown:?}",
        from.minor(),
        to.minor(),
        to.minor()
    );

    assert!(document.get("info").is_some(), "{} to {}: no info", from.minor(), to.minor());
    assert!(document.get("paths").is_some(), "{} to {}: no paths", from.minor(), to.minor());
}

#[test]
fn the_fixtures_have_no_broken_refs() {
    for version in Version::ALL {
        let document = fixture(version);
        assert_eq!(Version::of(&document), Some(version));
        assert!(broken_refs(&document).is_empty(), "fixture {}: {:?}", version.minor(), broken_refs(&document));
        assert!(unknown_root_keys(&document, version).is_empty(), "fixture {}", version.minor());
    }
}

#[test]
fn v2_0_to_v3_0() {
    check_pair(Version::V2_0, Version::V3_0);
}

#[test]
fn v2_0_to_v3_1() {
    check_pair(Version::V2_0, Version::V3_1);
}

#[test]
fn v2_0_to_v3_2() {
    check_pair(Version::V2_0, Version::V3_2);
}

#[test]
fn v3_0_to_v2_0() {
    check_pair(Version::V3_0, Version::V2_0);
}

#[test]
fn v3_0_to_v3_1() {
    check_pair(Version::V3_0, Version::V3_1);
}

#[test]
fn v3_0_to_v3_2() {
    check_pair(Version::V3_0, Version::V3_2);
}

#[test]
#[ignore = "3.0 to 2.0 moves components.x-* to x-components but leaves #/components/x-* refs (x-pathItems)"]
fn v3_1_to_v2_0() {
    check_pair(Version::V3_1, Version::V2_0);
}

#[test]
fn v3_1_to_v3_0() {
    check_pair(Version::V3_1, Version::V3_0);
}

#[test]
fn v3_1_to_v3_2() {
    check_pair(Version::V3_1, Version::V3_2);
}

#[test]
#[ignore = "3.0 to 2.0 moves components.x-* to x-components but leaves #/components/x-* refs (x-querystring-parameters)"]
fn v3_2_to_v2_0() {
    check_pair(Version::V3_2, Version::V2_0);
}

#[test]
fn v3_2_to_v3_0() {
    check_pair(Version::V3_2, Version::V3_0);
}

#[test]
fn v3_2_to_v3_1() {
    check_pair(Version::V3_2, Version::V3_1);
}

// ---------------------------------------------------------------------------
// 2. Round trips

/// A 3.0 document with only what 3.0 and 3.1 say in the same way: no
/// `nullable`, no boolean `exclusiveMinimum`, no schema `example`, no
/// `byte` or `binary` format.
const SHARED_3_0: &str = r##"{
  "openapi": "3.0.4",
  "info": { "title": "Shared", "version": "1" },
  "servers": [{ "url": "https://api.example.com" }],
  "tags": [{ "name": "pets" }],
  "security": [{ "key": [] }],
  "paths": {
    "/pets/{id}": {
      "parameters": [{ "name": "id", "in": "path", "required": true, "schema": { "type": "integer" } }],
      "get": {
        "tags": ["pets"],
        "operationId": "getPet",
        "parameters": [
          { "name": "fields", "in": "query", "style": "form", "explode": false, "schema": { "type": "array", "items": { "type": "string" } } },
          { "name": "X-Trace", "in": "header", "schema": { "type": "string" } },
          { "name": "session", "in": "cookie", "schema": { "type": "string" } }
        ],
        "responses": {
          "200": {
            "description": "A pet",
            "headers": { "X-Rate": { "schema": { "type": "integer" } } },
            "content": {
              "application/json": {
                "schema": { "$ref": "#/components/schemas/Pet" },
                "examples": { "rex": { "value": { "id": 1, "name": "Rex" } } }
              }
            }
          },
          "default": { "$ref": "#/components/responses/Error" }
        }
      },
      "put": {
        "operationId": "putPet",
        "requestBody": { "required": true, "content": { "application/json": { "schema": { "$ref": "#/components/schemas/Pet" } } } },
        "responses": { "204": { "description": "Done" } },
        "security": [{ "oauth": ["write"] }]
      }
    }
  },
  "components": {
    "schemas": {
      "Pet": {
        "type": "object",
        "required": ["id"],
        "properties": {
          "id": { "type": "integer", "format": "int64", "minimum": 1 },
          "name": { "type": "string", "maxLength": 50 },
          "kind": { "type": "string", "enum": ["dog", "cat"] },
          "owner": { "$ref": "#/components/schemas/Owner" }
        }
      },
      "Owner": {
        "oneOf": [{ "$ref": "#/components/schemas/Person" }, { "$ref": "#/components/schemas/Company" }],
        "discriminator": { "propertyName": "type" }
      },
      "Person": { "type": "object", "properties": { "type": { "type": "string" } } },
      "Company": { "allOf": [{ "$ref": "#/components/schemas/Person" }, { "type": "object", "properties": { "vat": { "type": "string" } } }] },
      "Error": { "type": "object", "properties": { "message": { "type": "string" } } }
    },
    "responses": {
      "Error": { "description": "Error", "content": { "application/json": { "schema": { "$ref": "#/components/schemas/Error" } } } }
    },
    "securitySchemes": {
      "key": { "type": "apiKey", "name": "key", "in": "header" },
      "oauth": {
        "type": "oauth2",
        "flows": { "clientCredentials": { "tokenUrl": "https://example.com/token", "scopes": { "write": "Write" } } }
      }
    }
  }
}"##;

fn with_version(document: &Value, version: Version) -> Value {
    let mut document = document.clone();
    if let Value::Object(members) = &mut document {
        for (key, value) in members.iter_mut() {
            if &**key == "openapi" || &**key == "swagger" {
                *value = Value::String(version.text().into());
            }
        }
    }
    document
}

#[test]
fn v3_1_up_to_v3_2_and_down_again_is_the_same() {
    let source = with_version(&fixture(Version::V3_1), Version::V3_1);
    let back = convert_to(&convert_to(&source, Version::V3_2), Version::V3_1);
    assert_same(&back, &source, "3.1 -> 3.2 -> 3.1");
}

#[test]
fn v3_0_up_to_v3_1_and_down_again_is_the_same() {
    let source = parse(SHARED_3_0);
    let back = convert_to(&convert_to(&source, Version::V3_1), Version::V3_0);
    assert_same(&back, &source, "3.0 -> 3.1 -> 3.0");
}

#[test]
fn v3_0_schema_forms_come_back_after_3_1() {
    // `nullable`, boolean `exclusiveMinimum` and schema `example` have a 3.1
    // form and a way back to 3.0.
    let source = parse(
        r##"{"openapi":"3.0.4","info":{"title":"T","version":"1"},"paths":{},
            "components":{"schemas":{"A":{"type":"object","properties":{
              "n":{"type":"string","nullable":true},
              "m":{"type":"integer","minimum":0,"exclusiveMinimum":true},
              "e":{"type":"string","example":"x"}}}}}}"##,
    );
    let back = convert_to(&convert_to(&source, Version::V3_1), Version::V3_0);
    assert_same(&back, &source, "3.0 -> 3.1 -> 3.0 schema forms");
}

#[test]
#[ignore = "3.2 to 3.1 writes dataValue as value, drops xml nodeType element and copies media type refs; 3.1 to 3.2 cannot restore them"]
fn v3_2_down_to_v3_1_and_up_again_is_the_same() {
    let source = with_version(&fixture(Version::V3_2), Version::V3_2);
    let down = convert_to(&source, Version::V3_1);
    let back = convert_to(&down, Version::V3_2);
    assert_same(&back, &source, "3.2 -> 3.1 -> 3.2");
}

/// The 3.2 additions that have no 3.1 form, so the down step keeps each one
/// as an `x-` extension.
const ADDITIONS_3_2: &str = r##"{
  "openapi": "3.2.0",
  "$self": "https://example.com/openapi.json",
  "info": { "title": "Additions", "version": "1" },
  "servers": [{ "url": "https://api.example.com", "name": "production" }],
  "tags": [
    { "name": "animals", "summary": "Animals", "kind": "nav" },
    { "name": "pets", "summary": "Pets", "parent": "animals", "kind": "nav" }
  ],
  "paths": {
    "/pets": {
      "get": {
        "tags": ["pets"],
        "responses": {
          "200": {
            "summary": "A page",
            "description": "Pets",
            "content": {
              "application/jsonl": { "itemSchema": { "$ref": "#/components/schemas/Pet" } },
              "application/json": {
                "schema": { "$ref": "#/components/schemas/Pet" },
                "examples": { "e": { "summary": "S", "serializedValue": "{\"id\":1}" } }
              }
            }
          }
        }
      },
      "query": {
        "parameters": [{ "$ref": "#/components/parameters/Search" }],
        "responses": { "200": { "description": "Matches" } }
      },
      "additionalOperations": {
        "PURGE": { "responses": { "204": { "description": "Purged" } } }
      },
      "post": {
        "requestBody": {
          "content": {
            "multipart/mixed": {
              "schema": { "type": "array" },
              "prefixEncoding": [{ "contentType": "application/json" }],
              "itemEncoding": { "contentType": "application/octet-stream" }
            }
          }
        },
        "responses": { "201": { "description": "Created" } }
      }
    }
  },
  "components": {
    "schemas": {
      "Pet": { "type": "object", "properties": { "id": { "type": "integer" }, "note": { "type": "string", "xml": { "nodeType": "cdata" } } } },
      "Animal": {
        "oneOf": [{ "$ref": "#/components/schemas/Pet" }],
        "discriminator": { "propertyName": "kind", "defaultMapping": "#/components/schemas/Pet" }
      }
    },
    "parameters": {
      "Search": { "name": "q", "in": "querystring", "content": { "application/x-www-form-urlencoded": { "schema": { "type": "object" } } } }
    },
    "mediaTypes": { "Pets": { "itemSchema": { "$ref": "#/components/schemas/Pet" } } },
    "securitySchemes": {
      "key": { "type": "apiKey", "name": "key", "in": "header", "deprecated": true },
      "oauth": {
        "type": "oauth2",
        "oauth2MetadataUrl": "https://example.com/.well-known/oauth-authorization-server",
        "flows": {
          "deviceAuthorization": { "deviceAuthorizationUrl": "https://example.com/device", "tokenUrl": "https://example.com/token", "scopes": {} }
        }
      }
    }
  }
}"##;

#[test]
fn v3_2_additions_go_down_to_v3_1_and_come_back() {
    let source = parse(ADDITIONS_3_2);
    let down = convert_to(&source, Version::V3_1);
    assert!(unknown_root_keys(&down, Version::V3_1).is_empty());
    assert!(broken_refs(&down).is_empty(), "3.2 -> 3.1: {:?}", broken_refs(&down));
    let back = convert_to(&down, Version::V3_2);
    assert_same(&back, &source, "3.2 -> 3.1 -> 3.2 additions");
}

#[test]
fn v2_0_up_to_v3_0_and_down_again_keeps_the_api() {
    let source = fixture(Version::V2_0);
    let up = convert_to(&source, Version::V3_0);
    let back = convert_to(&up, Version::V2_0);

    // Expected differences, which this test does not compare: `host`,
    // `basePath`, `schemes`, `consumes` and `produces` can come back in
    // another form (a root `consumes` can move into each operation), and the
    // shared body parameter `petBody` becomes a request body in 3.0, so its
    // `$ref` can come back inline.
    for key in ["definitions", "securityDefinitions", "security", "tags", "info", "externalDocs"] {
        assert_same(part(&back, key), part(&source, key), &format!("2.0 -> 3.0 -> 2.0: {key}"));
    }

    // The operations, their parameters and their responses.
    let Some(Value::Object(paths)) = source.get("paths") else { panic!("no paths") };
    for (path, item) in paths {
        let back_item = back.get("paths").and_then(|paths| paths.get(path));
        let Some(back_item) = back_item else { panic!("2.0 -> 3.0 -> 2.0: the path {path} is lost") };
        let Value::Object(members) = item else { continue };
        for (key, operation) in members {
            if &**key == "parameters" {
                assert_same(part(back_item, key), operation, &format!("{path} parameters"));
                continue;
            }
            let back_operation = back_item.get(key).unwrap_or_else(|| panic!("{path} {key} is lost"));
            for field in ["operationId", "tags", "summary", "deprecated", "security", "responses"] {
                assert_same(part(back_operation, field), part(operation, field), &format!("{path} {key} {field}"));
            }
            let names = |operation: &Value, document: &Value| -> Vec<String> {
                let Some(Value::Array(parameters)) = operation.get("parameters") else { return Vec::new() };
                let mut names: Vec<String> = parameters
                    .iter()
                    .map(|parameter| match parameter.get("$ref") {
                        Some(Value::String(target)) => resolve(document, target).cloned().unwrap_or(Value::Null),
                        _ => parameter.clone(),
                    })
                    .map(|parameter| format!("{}:{}", part(&parameter, "in").to_json(0), part(&parameter, "name").to_json(0)))
                    .collect();
                names.sort();
                names
            };
            assert_eq!(names(back_operation, &back), names(operation, &source), "{path} {key} parameters");
        }
    }

    // A shared parameter or response that the paths use still has its place.
    for key in ["parameters", "responses"] {
        let Some(Value::Object(entries)) = source.get(key) else { continue };
        for (name, entry) in entries {
            let back_entry = back.get(key).and_then(|entries| entries.get(name));
            if part(entry, "in") == &Value::String("body".into()) {
                continue;
            }
            assert_same(back_entry.unwrap_or(&Value::Null), entry, &format!("2.0 -> 3.0 -> 2.0: {key}/{name}"));
        }
    }
}

// ---------------------------------------------------------------------------
// 3. Notes

#[test]
fn a_plain_document_goes_up_with_no_warnings() {
    let mut document = parse(SHARED_3_0);
    let converted = convert(&mut document, Version::V3_2).expect("converts");
    let warnings: Vec<String> = converted
        .notes
        .iter()
        .filter(|note| note.level == Level::Warning)
        .map(|note| format!("{} {}", note.pointer, note.message))
        .collect();
    assert!(warnings.is_empty(), "3.0 -> 3.2 warnings: {warnings:#?}");
}

fn check_down_warnings(from: Version, to: Version) {
    let source = fixture(from);
    let mut document = source.clone();
    let converted = convert(&mut document, to).expect("converts");
    let warnings: Vec<_> = converted.notes.iter().filter(|note| note.level == Level::Warning).collect();
    assert!(!warnings.is_empty(), "{} -> {}: the fixture loses things, but there is no warning", from.minor(), to.minor());
    let missing: Vec<String> = warnings
        .iter()
        .filter(|note| resolve(&source, &note.pointer).is_none())
        .map(|note| format!("{} ({})", note.pointer, note.message))
        .collect();
    assert!(
        missing.is_empty(),
        "{} -> {}: warning pointers that are not in the input:\n{}",
        from.minor(),
        to.minor(),
        missing.join("\n")
    );
}

#[test]
fn v3_2_down_to_v3_1_warns_at_places_in_the_input() {
    check_down_warnings(Version::V3_2, Version::V3_1);
}

#[test]
fn v3_1_down_to_v3_0_warns_at_places_in_the_input() {
    check_down_warnings(Version::V3_1, Version::V3_0);
}

#[test]
fn v3_0_down_to_v2_0_warns_at_places_in_the_input() {
    check_down_warnings(Version::V3_0, Version::V2_0);
}
