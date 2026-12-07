//! Reads an Overlay document: checks that it is one, and gives its actions.
//!
//! The checks are those of the schema of each version of the Overlay
//! Specification (`schemas/v1.0`, `schemas/v1.1` and the schema of 1.2 in
//! OAI/Overlay-Specification), and of the text of the specification where
//! it says more than the schema. `tests/overlay_spec.rs` runs the tests of
//! those schemas.
//!
//! A version has only its own fields. `copy` is a field of 1.1, and
//! `$self`, `components` and an action with a `$ref` are of 1.2: in an
//! Overlay of an earlier version each is a field that the version does not
//! have, and the document is refused.
//!
//! `format: uri-reference` of the schemas is not checked: for JSON Schema
//! 2020-12 a `format` says what a value is for, and refuses nothing.

use std::collections::HashMap;

use crate::value::Value;

/// The version of the Overlay Specification that a document is written for.
/// The last number of `overlay` (`1.1.3`) changes nothing.
#[derive(Clone, Copy, Debug, PartialEq, PartialOrd)]
pub enum Version {
    V1_0,
    V1_1,
    V1_2,
}

impl Version {
    fn name(self) -> &'static str {
        match self {
            Version::V1_0 => "1.0",
            Version::V1_1 => "1.1",
            Version::V1_2 => "1.2",
        }
    }
}

/// One action. For an action with a `$ref`, the fields other than the
/// target are those of the reusable action that it names.
#[derive(Debug, PartialEq)]
pub struct Action<'a> {
    pub target: &'a str,
    pub update: Option<&'a Value>,
    pub copy: Option<&'a str>,
    pub remove: bool,
}

/// An Overlay document that passed the checks.
#[derive(Debug)]
pub struct Overlay<'a> {
    pub version: Version,
    pub actions: Vec<Action<'a>>,
}

type Members = [(Box<str>, Value)];

/// The fields of an Action Object other than `target`.
#[derive(Clone, Copy, Default)]
struct Fields<'a> {
    update: Option<&'a Value>,
    copy: Option<&'a str>,
    remove: bool,
}

impl<'a> Overlay<'a> {
    /// The error says why the document is not an Overlay.
    pub fn read(document: &'a Value) -> Result<Overlay<'a>, String> {
        read(document).map_err(|reason| format!("The document is not an Overlay: {reason}"))
    }
}

fn read(document: &Value) -> Result<Overlay<'_>, String> {
    let Value::Object(root) = document else { return Err("it is not an object.".to_string()) };

    let version = match get(root, "overlay") {
        None => return Err("it has no `overlay` version.".to_string()),
        Some(Value::String(text)) => read_version(text).ok_or_else(|| {
            format!("`overlay` is \"{text}\". It must be a version of the Overlay Specification that starts with 1.0, 1.1 or 1.2, such as 1.2.0.")
        })?,
        Some(_) => return Err("`overlay` must be a string, such as \"1.2.0\".".to_string()),
    };

    let known: &[&str] = match version {
        Version::V1_2 => &["overlay", "info", "extends", "actions", "$self", "components"],
        _ => &["overlay", "info", "extends", "actions"],
    };
    check_fields(root, "The document", known, version)?;

    read_info(get(root, "info"), version)?;
    for name in ["extends", "$self"] {
        if let Some(value) = get(root, name) {
            let text = string(value, name)?;
            // A fragment names a part of a document. These name a whole one.
            if version == Version::V1_2 && text.contains('#') {
                return Err(format!("`{name}` must not have a fragment (`#`)."));
            }
        }
    }

    let reusable = match get(root, "components") {
        Some(components) => read_components(components, version)?,
        None => HashMap::new(),
    };

    let actions = match get(root, "actions") {
        None => return Err("it has no `actions` list.".to_string()),
        Some(Value::Array(actions)) if actions.is_empty() => return Err("`actions` must have one action or more.".to_string()),
        Some(Value::Array(actions)) => actions,
        Some(_) => return Err("`actions` must be a list.".to_string()),
    };
    check_unique(actions)?;

    let actions = actions
        .iter()
        .enumerate()
        .map(|(index, action)| read_action(action, &format!("actions[{index}]"), version, &reusable))
        .collect::<Result<_, _>>()?;

    Ok(Overlay { version, actions })
}

/// `1.0.x`, `1.1.x` or `1.2.x`, where `x` is one digit or more.
fn read_version(text: &str) -> Option<Version> {
    let (minor, patch) = text.strip_prefix("1.")?.split_once('.')?;
    if patch.is_empty() || !patch.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    match minor {
        "0" => Some(Version::V1_0),
        "1" => Some(Version::V1_1),
        "2" => Some(Version::V1_2),
        _ => None,
    }
}

fn get<'a>(members: &'a Members, key: &str) -> Option<&'a Value> {
    members.iter().find(|(name, _)| &**name == key).map(|(_, value)| value)
}

fn object<'a>(value: &'a Value, at: &str) -> Result<&'a Members, String> {
    match value {
        Value::Object(members) => Ok(members),
        _ => Err(format!("`{at}` must be an object.")),
    }
}

fn string<'a>(value: &'a Value, at: &str) -> Result<&'a str, String> {
    match value {
        Value::String(text) => Ok(text),
        _ => Err(format!("`{at}` must be a string.")),
    }
}

/// The string of a field that an object can have.
fn optional_string<'a>(members: &'a Members, key: &str, at: &str) -> Result<Option<&'a str>, String> {
    get(members, key).map(|value| string(value, &format!("{at}.{key}"))).transpose()
}

/// Each field is one of `known`, or an extension (`x-`).
fn check_fields(members: &Members, at: &str, known: &[&str], version: Version) -> Result<(), String> {
    match members.iter().find(|(key, _)| !known.contains(&&**key) && !key.starts_with("x-")) {
        Some((key, _)) => {
            let at = if at == "The document" { at.to_string() } else { format!("`{at}`") };
            Err(format!("{at} has the field `{key}`, which is not a field there in Overlay {}. An extension starts with `x-`.", version.name()))
        }
        None => Ok(()),
    }
}

fn read_info(info: Option<&Value>, version: Version) -> Result<(), String> {
    let Some(info) = info else { return Err("it has no `info`.".to_string()) };
    let info = object(info, "info")?;
    let known: &[&str] = if version == Version::V1_0 { &["title", "version"] } else { &["title", "version", "description"] };
    check_fields(info, "info", known, version)?;
    for name in ["title", "version"] {
        if optional_string(info, name, "info")?.is_none() {
            return Err(format!("`info` has no `{name}`."));
        }
    }
    optional_string(info, "description", "info")?;
    Ok(())
}

/// The reusable actions of `components.actions`, by their keys.
fn read_components(components: &Value, version: Version) -> Result<HashMap<&str, Fields<'_>>, String> {
    let components = object(components, "components")?;
    check_fields(components, "components", &["actions"], version)?;
    let Some(actions) = get(components, "actions") else { return Ok(HashMap::new()) };

    object(actions, "components.actions")?
        .iter()
        .map(|(key, action)| {
            let at = format!("components.actions.{key}");
            let action = object(action, &at)?;
            check_fields(action, &at, &["description", "fields"], version)?;
            optional_string(action, "description", &at)?;
            let fields = match get(action, "fields") {
                Some(fields) => {
                    let at = format!("{at}.fields");
                    let fields = object(fields, &at)?;
                    // No `target`: the action that names this one gives it.
                    check_fields(fields, &at, &["description", "update", "copy", "remove"], version)?;
                    optional_string(fields, "description", &at)?;
                    read_fields(fields, &at)?
                }
                None => Fields::default(),
            };
            Ok((&**key, fields))
        })
        .collect()
}

fn read_fields<'a>(members: &'a Members, at: &str) -> Result<Fields<'a>, String> {
    let remove = match get(members, "remove") {
        None => false,
        Some(Value::Bool(remove)) => *remove,
        Some(_) => return Err(format!("`{at}.remove` must be `true` or `false`.")),
    };
    Ok(Fields { update: get(members, "update"), copy: optional_string(members, "copy", at)?, remove })
}

fn read_action<'a>(action: &'a Value, at: &str, version: Version, reusable: &HashMap<&str, Fields<'a>>) -> Result<Action<'a>, String> {
    let members = object(action, at)?;
    let reference = if version == Version::V1_2 { get(members, "$ref") } else { None };

    let fields = match reference {
        // A Reusable Action Reference Object: the action that it names, for
        // the target that it gives.
        Some(reference) => {
            check_fields(members, at, &["$ref", "target", "description"], version)?;
            let reference = string(reference, &format!("{at}.$ref"))?;
            read_reference(reference, reusable).map_err(|reason| format!("`{at}.$ref` is \"{reference}\". {reason}"))?
        }
        None => {
            let known: &[&str] =
                if version == Version::V1_0 { &["target", "description", "update", "remove"] } else { &["target", "description", "update", "copy", "remove"] };
            check_fields(members, at, known, version)?;
            read_fields(members, at)?
        }
    };

    optional_string(members, "description", at)?;
    let target = optional_string(members, "target", at)?.ok_or_else(|| format!("`{at}` has no `target`."))?;
    if !target.starts_with('$') {
        return Err(format!("`{at}.target` is \"{target}\". A target is a JSONPath, which starts with `$`."));
    }

    Ok(Action { target, update: fields.update, copy: fields.copy, remove: fields.remove })
}

/// The reusable action that a `$ref` names: `#/components/actions/<key>`,
/// with `~1` for a `/` of the key and `~0` for a `~` (RFC 6901).
fn read_reference<'a>(reference: &str, reusable: &HashMap<&str, Fields<'a>>) -> Result<Fields<'a>, String> {
    const PREFIX: &str = "#/components/actions/";
    let token = reference.strip_prefix(PREFIX).filter(|token| !token.is_empty() && !token.contains('/'));
    let Some(token) = token else {
        return Err(format!("It must be `{PREFIX}` and the key of a reusable action, with `~1` for a `/` of the key and `~0` for a `~`."));
    };

    let mut key = String::with_capacity(token.len());
    let mut chars = token.chars();
    while let Some(char) = chars.next() {
        match (char, if char == '~' { chars.next() } else { None }) {
            ('~', Some('0')) => key.push('~'),
            ('~', Some('1')) => key.push('/'),
            ('~', _) => return Err("A `~` of the key must be `~0`, and a `/` must be `~1`.".to_string()),
            (char, _) => key.push(char),
        }
    }

    // The reference is a URI fragment, which can have `%20` for a space.
    let found = reusable.get(key.as_str()).or_else(|| percent_decode(&key).and_then(|key| reusable.get(key.as_str())));
    found.copied().ok_or_else(|| format!("`components.actions` has no reusable action `{key}`."))
}

/// `text` with each `%XX` as its byte. `None` when it has none, or when the
/// result is not UTF-8.
fn percent_decode(text: &str) -> Option<String> {
    if !text.contains('%') {
        return None;
    }
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = (bytes[at] == b'%').then(|| text.get(at + 1..at + 3)).flatten().and_then(|hex| u8::from_str_radix(hex, 16).ok());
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
    String::from_utf8(out).ok()
}

/// No two actions are the same (`uniqueItems` of the schemas).
fn check_unique(actions: &[Value]) -> Result<(), String> {
    let mut seen: HashMap<String, usize> = HashMap::with_capacity(actions.len());
    for (index, action) in actions.iter().enumerate() {
        let mut text = String::new();
        push_canonical(action, &mut text);
        if let Some(first) = seen.insert(text, index) {
            return Err(format!("`actions[{index}]` is the same as `actions[{first}]`. Each action must be different."));
        }
    }
    Ok(())
}

/// JSON text that is the same for two values that are the same JSON: the
/// members of an object in the order of their keys, and a number by its
/// value.
fn push_canonical(value: &Value, out: &mut String) {
    match value {
        Value::Number(text) => match text.parse::<f64>() {
            Ok(number) => out.push_str(&number.to_string()),
            Err(_) => out.push_str(text),
        },
        Value::Array(items) => {
            out.push('[');
            for item in items {
                push_canonical(item, out);
                out.push(',');
            }
            out.push(']');
        }
        Value::Object(members) => {
            let mut members: Vec<&(Box<str>, Value)> = members.iter().collect();
            members.sort_by(|a, b| a.0.cmp(&b.0));
            out.push('{');
            for (key, value) in members {
                crate::value::push_json_string(out, key);
                out.push(':');
                push_canonical(value, out);
                out.push(',');
            }
            out.push('}');
        }
        other => other.push_json(0, out),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(source: &str) -> Result<(Version, Vec<String>), String> {
        let document = Value::parse(source.to_string()).unwrap();
        let overlay = Overlay::read(&document)?;
        let actions = overlay
            .actions
            .iter()
            .map(|action| format!("{} update={} copy={:?} remove={}", action.target, action.update.map_or("-".to_string(), |update| update.to_json(0)), action.copy, action.remove))
            .collect();
        Ok((overlay.version, actions))
    }

    fn why(source: &str) -> String {
        read(source).unwrap_err().replace("The document is not an Overlay: ", "")
    }

    const HEAD: &str = "info: {title: T, version: '1'}\n";

    #[test]
    fn reads_each_version() {
        for (text, version) in [("1.0.0", Version::V1_0), ("1.0.12", Version::V1_0), ("1.1.0", Version::V1_1), ("1.2.3", Version::V1_2)] {
            assert_eq!(read(&format!("overlay: {text}\n{HEAD}actions: [{{target: $}}]")).unwrap().0, version);
        }
        for text in ["'1.0'", "1.3.0", "2.0.0", "1.2.x", "1.2.", "1.2.0-rc1"] {
            assert!(why(&format!("overlay: {text}\n{HEAD}actions: [{{target: $}}]")).starts_with("`overlay`"), "{text}");
        }
    }

    #[test]
    fn says_what_is_wrong() {
        assert_eq!(why("[1]"), "it is not an object.");
        assert_eq!(why("openapi: 3.1.0"), "it has no `overlay` version.");
        assert_eq!(why("overlay: 1.1.0\nactions: [{target: $}]"), "it has no `info`.");
        assert_eq!(why("overlay: 1.1.0\ninfo: {title: T}\nactions: [{target: $}]"), "`info` has no `version`.");
        assert_eq!(why(&format!("overlay: 1.1.0\n{HEAD}")), "it has no `actions` list.");
        assert_eq!(why(&format!("overlay: 1.1.0\n{HEAD}actions: []")), "`actions` must have one action or more.");
        assert_eq!(why(&format!("overlay: 1.1.0\n{HEAD}actions: [{{update: 1}}]")), "`actions[0]` has no `target`.");
        assert_eq!(why(&format!("overlay: 1.1.0\n{HEAD}actions: [{{target: $, remove: 1}}]")), "`actions[0].remove` must be `true` or `false`.");
        assert_eq!(
            why(&format!("overlay: 1.1.0\n{HEAD}actions: [{{target: info}}]")),
            "`actions[0].target` is \"info\". A target is a JSONPath, which starts with `$`."
        );
        assert_eq!(
            why(&format!("overlay: 1.1.0\n{HEAD}actions: [{{target: $.a, update: {{b: 1, c: 2}}}}, {{target: $}}, {{update: {{c: 2.0, b: 1}}, target: $.a}}]")),
            "`actions[2]` is the same as `actions[0]`. Each action must be different."
        );
    }

    #[test]
    fn a_version_has_only_its_own_fields() {
        assert_eq!(
            why(&format!("overlay: 1.0.0\n{HEAD}actions: [{{target: $.a, copy: $.b}}]")),
            "`actions[0]` has the field `copy`, which is not a field there in Overlay 1.0. An extension starts with `x-`."
        );
        assert_eq!(
            why(&format!("overlay: 1.1.0\n{HEAD}components: {{}}\nactions: [{{target: $}}]")),
            "The document has the field `components`, which is not a field there in Overlay 1.1. An extension starts with `x-`."
        );
        assert!(why("overlay: 1.0.0\ninfo: {title: T, version: '1', description: D}\nactions: [{target: $}]").starts_with("`info` has the field `description`"));
        assert!(read(&format!("overlay: 1.1.0\n{HEAD}x-a: 1\nactions: [{{target: $.a, copy: $.b, x-b: 2}}]")).is_ok());
        assert!(read(&format!("overlay: 1.2.0\n{HEAD}$self: a.yaml\nextends: ../b.yaml\ncomponents: {{x-c: 1}}\nactions: [{{target: $}}]")).is_ok());
        assert_eq!(why(&format!("overlay: 1.2.0\n{HEAD}extends: b.yaml#/info\nactions: [{{target: $}}]")), "`extends` must not have a fragment (`#`).");
        assert!(read(&format!("overlay: 1.1.0\n{HEAD}extends: b.yaml#/info\nactions: [{{target: $}}]")).is_ok());
    }

    #[test]
    fn an_action_with_a_ref_has_the_fields_of_the_reusable_action() {
        let source = format!(
            "overlay: 1.2.0\n{HEAD}components:\n  actions:\n    'a/b~c d':\n      description: D\n      fields: {{update: {{x: 1}}, description: E}}\n    gone: {{fields: {{remove: true}}}}\n    empty: {{}}\n\
             actions:\n  - {{$ref: '#/components/actions/a~1b~0c%20d', target: $.one, description: F}}\n  - {{$ref: '#/components/actions/gone', target: $.two}}\n  - {{$ref: '#/components/actions/empty', target: $.three}}\n"
        );
        assert_eq!(
            read(&source).unwrap().1,
            ["$.one update={\"x\":1} copy=None remove=false", "$.two update=- copy=None remove=true", "$.three update=- copy=None remove=false"]
        );
    }

    #[test]
    fn a_ref_that_names_nothing_is_refused() {
        let with = |action: &str| format!("overlay: 1.2.0\n{HEAD}components: {{actions: {{a: {{fields: {{remove: true}}}}}}}}\nactions: [{action}]");
        assert_eq!(
            why(&with("{$ref: '#/components/actions/b', target: $}")),
            "`actions[0].$ref` is \"#/components/actions/b\". `components.actions` has no reusable action `b`."
        );
        assert!(why(&with("{$ref: '#/components/other/a', target: $}")).contains("It must be `#/components/actions/`"));
        assert!(why(&with("{$ref: '#/components/actions/a~2', target: $}")).contains("A `~` of the key must be `~0`"));
        assert_eq!(why(&with("{$ref: '#/components/actions/a'}")), "`actions[0]` has no `target`.");
        assert!(why(&with("{$ref: '#/components/actions/a', target: $, remove: true}")).starts_with("`actions[0]` has the field `remove`"));
        assert!(why(&format!("overlay: 1.2.0\n{HEAD}components: {{actions: {{a: {{fields: {{target: $}}}}}}}}\nactions: [{{target: $}}]")).starts_with("`components.actions.a.fields` has the field `target`"));
    }
}
