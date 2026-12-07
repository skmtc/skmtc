//! A JSON value that can change.
//!
//! An object keeps its members in the order of the source. A number keeps
//! the text it has in the source, so a large or a long one is written back
//! as it was read.

use skmtc_lint::yaml::{Values, read_values};

const NOT_JSON: &str = "The document starts with `{` and is not JSON that the overlays can read. \
    They read what JSON.parse reads, but for a string with half of a surrogate pair (such as \"\\ud83d\") and for more than 1024 levels.";

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Null,
    Bool(bool),
    /// The JSON text of the number.
    Number(Box<str>),
    String(Box<str>),
    Array(Vec<Value>),
    Object(Vec<(Box<str>, Value)>),
}

impl Value {
    /// Reads JSON or YAML. The error says why the document cannot be read.
    ///
    /// Strict JSON is read here, in one pass. Any other text goes to the
    /// YAML reader of `skmtc-lint`, which makes the values with no places
    /// (`read_values`). It refuses a document with a syntax error or with a
    /// key twice: an overlay must not apply to half of a document.
    pub fn parse(source: String) -> Result<Value, String> {
        match crate::json::parse(&source) {
            Some(value) => Ok(value),
            None => read_values(source, &mut FromYaml),
        }
    }

    /// Reads the document that the overlays apply to.
    ///
    /// Text that starts with `{` is JSON for the CLI (`stringToSchema`), so it
    /// is read as JSON or not at all. With the YAML reader as a second try,
    /// text that `JSON.parse` refuses would be read, and text that it reads
    /// would change: that reader gives U+FFFD for half of a surrogate pair.
    ///
    /// `json::parse` reads what `JSON.parse` reads, but for two cases that it
    /// refuses: a string with half of a surrogate pair, which a Rust string
    /// cannot hold, and more than 1024 levels.
    pub fn parse_document(source: String) -> Result<Value, String> {
        if !source.trim_start().starts_with('{') {
            return Value::parse(source);
        }
        crate::json::parse(&source).ok_or_else(|| NOT_JSON.to_string())
    }

    /// The position of `key` in an object.
    pub fn position(&self, key: &str) -> Option<usize> {
        match self {
            Value::Object(members) => members.iter().position(|(name, _)| &**name == key),
            _ => None,
        }
    }

    /// The value of `key` in an object.
    pub fn get(&self, key: &str) -> Option<&Value> {
        match self {
            Value::Object(members) => members.iter().find(|(name, _)| &**name == key).map(|(_, value)| value),
            _ => None,
        }
    }

    /// The child at a position: an item of an array, or the value of a
    /// member of an object.
    pub fn child(&self, position: usize) -> Option<&Value> {
        match self {
            Value::Array(items) => items.get(position),
            Value::Object(members) => members.get(position).map(|(_, value)| value),
            _ => None,
        }
    }

    pub fn child_mut(&mut self, position: usize) -> Option<&mut Value> {
        match self {
            Value::Array(items) => items.get_mut(position),
            Value::Object(members) => members.get_mut(position).map(|(_, value)| value),
            _ => None,
        }
    }

    /// How many children an array or an object has.
    pub fn len(&self) -> usize {
        match self {
            Value::Array(items) => items.len(),
            Value::Object(members) => members.len(),
            _ => 0,
        }
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    pub fn is_container(&self) -> bool {
        matches!(self, Value::Array(_) | Value::Object(_))
    }

    pub fn is_object(&self) -> bool {
        matches!(self, Value::Object(_))
    }

    /// The value at a path of child positions.
    pub fn at(&self, path: &[u32]) -> Option<&Value> {
        path.iter().try_fold(self, |value, &position| value.child(position as usize))
    }

    /// The value at a path of child positions.
    pub fn at_mut(&mut self, path: &[u32]) -> Option<&mut Value> {
        path.iter().try_fold(self, |value, &position| value.child_mut(position as usize))
    }

    /// Writes JSON. With an `indent` above 0, in the layout of
    /// `JSON.stringify(value, null, indent)`.
    pub fn to_json(&self, indent: usize) -> String {
        let mut out = String::new();
        self.write_json(indent, 0, &mut out);
        out
    }

    /// `to_json`, added to `out`. A caller that knows about how long the
    /// JSON is gives `out` that room first, so it does not grow many times.
    pub fn push_json(&self, indent: usize, out: &mut String) {
        self.write_json(indent, 0, out);
    }

    fn write_json(&self, indent: usize, depth: usize, out: &mut String) {
        match self {
            Value::Null => out.push_str("null"),
            Value::Bool(true) => out.push_str("true"),
            Value::Bool(false) => out.push_str("false"),
            Value::Number(text) => out.push_str(text),
            Value::String(text) => push_json_string(out, text),
            Value::Array(items) if items.is_empty() => out.push_str("[]"),
            Value::Object(members) if members.is_empty() => out.push_str("{}"),
            Value::Array(items) => {
                out.push('[');
                for (i, item) in items.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    push_line(out, indent, depth + 1);
                    item.write_json(indent, depth + 1, out);
                }
                push_line(out, indent, depth);
                out.push(']');
            }
            Value::Object(members) => {
                out.push('{');
                for (i, (key, value)) in members.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    push_line(out, indent, depth + 1);
                    push_json_string(out, key);
                    out.push(':');
                    if indent > 0 {
                        out.push(' ');
                    }
                    value.write_json(indent, depth + 1, out);
                }
                push_line(out, indent, depth);
                out.push('}');
            }
        }
    }
}

/// Two values are the same JSON: numbers by their value (`1` and `1.0`),
/// and objects with no regard to the order of their members.
pub fn json_equal(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => a == b || matches!((a.parse::<f64>(), b.parse::<f64>()), (Ok(a), Ok(b)) if a == b),
        (Value::Array(a), Value::Array(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| json_equal(a, b)),
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len() && a.iter().all(|(key, a)| b.iter().find(|(name, _)| name == key).is_some_and(|(_, b)| json_equal(a, b)))
        }
        (Value::Array(_) | Value::Object(_) | Value::Number(_), _) => false,
        _ => a == b,
    }
}

fn push_line(out: &mut String, indent: usize, depth: usize) {
    if indent > 0 {
        out.push('\n');
        out.extend(std::iter::repeat_n(' ', indent * depth));
    }
}

/// Appends `text` as a JSON string.
pub fn push_json_string(out: &mut String, text: &str) {
    out.push('"');
    // Most strings need no escape, and are added in one piece.
    if !text.bytes().any(|byte| byte < 0x20 || byte == b'"' || byte == b'\\') {
        out.push_str(text);
        out.push('"');
        return;
    }
    let mut plain = 0;
    for (at, byte) in text.bytes().enumerate() {
        let escape = match byte {
            b'"' => "\\\"",
            b'\\' => "\\\\",
            b'\n' => "\\n",
            b'\r' => "\\r",
            b'\t' => "\\t",
            0x08 => "\\b",
            0x0c => "\\f",
            0..0x20 => "",
            _ => continue,
        };
        out.push_str(&text[plain..at]);
        plain = at + 1;
        if escape.is_empty() {
            out.push_str(&format!("\\u{byte:04x}"));
        } else {
            out.push_str(escape);
        }
    }
    out.push_str(&text[plain..]);
    out.push('"');
}

/// Makes a `Value` for each value that the YAML reader finds.
struct FromYaml;

impl Values for FromYaml {
    type Value = Value;

    fn null(&mut self) -> Value {
        Value::Null
    }

    fn boolean(&mut self, value: bool) -> Value {
        Value::Bool(value)
    }

    /// `.nan` and `.inf` have no JSON text. They are `null`, as in
    /// `JSON.stringify`.
    fn number(&mut self, text: &str) -> Value {
        match text {
            "NaN" | "Infinity" | "-Infinity" => Value::Null,
            _ => Value::Number(text.into()),
        }
    }

    fn string(&mut self, text: &str) -> Value {
        Value::String(text.into())
    }

    fn array(&mut self, items: Vec<Value>) -> Value {
        Value::Array(items)
    }

    fn object(&mut self, members: Vec<(String, Value)>) -> Value {
        Value::Object(members.into_iter().map(|(key, value)| (key.into(), value)).collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_json_and_writes_it_back() {
        let source = r#"{"a":[1,2.50,-3e2],"b":{"c":"x\ny","d":null,"e":true},"f":[],"g":{}}"#;
        assert_eq!(Value::parse(source.to_string()).unwrap().to_json(0), source);
    }

    #[test]
    fn reads_yaml_keys_that_are_not_strings_and_numbers_with_no_json_text() {
        let value = Value::parse("responses:\n  200: ok\nmax: .inf\nbig: 12345678901234567890\n".to_string()).unwrap();
        assert_eq!(value.to_json(0), r#"{"responses":{"200":"ok"},"max":null,"big":12345678901234567000}"#);
    }

    #[test]
    fn reads_yaml() {
        let value = Value::parse("a:\n  - 1\n  - two\nb: {c: true}\n".to_string()).unwrap();
        assert_eq!(value.to_json(0), r#"{"a":[1,"two"],"b":{"c":true}}"#);
    }

    #[test]
    fn refuses_a_document_with_a_syntax_error() {
        for source in ["{\"a\": [1, 2", "a:\n  - 1\n b: 2\n", "a: [1, 2\n", "a: 1\na: 2\n"] {
            assert!(Value::parse(source.to_string()).is_err(), "{source}");
        }
    }

    #[test]
    fn a_document_that_starts_as_json_is_json_or_nothing() {
        // The YAML reader takes each of these. For a document it is not asked.
        for source in ["{a: 1}", "{\"a\": \"\\ud83d\"}", " {\"a\": 1,}"] {
            assert!(Value::parse(source.to_string()).is_ok(), "{source}");
            assert_eq!(Value::parse_document(source.to_string()), Err(NOT_JSON.to_string()), "{source}");
        }
        assert_eq!(Value::parse_document("{\"a\": 1}".to_string()).unwrap().to_json(0), r#"{"a":1}"#);
        assert_eq!(Value::parse_document("a: 1\n".to_string()).unwrap().to_json(0), r#"{"a":1}"#);
    }

    #[test]
    fn writes_the_layout_of_json_stringify() {
        let value = Value::parse(r#"{"a":[1,{"b":[]}],"c":{}}"#.to_string()).unwrap();
        assert_eq!(value.to_json(2), "{\n  \"a\": [\n    1,\n    {\n      \"b\": []\n    }\n  ],\n  \"c\": {}\n}");
    }

    #[test]
    fn json_equal_compares_numbers_by_value_and_objects_without_order() {
        let read = |source: &str| Value::parse(source.to_string()).unwrap();
        assert!(json_equal(&read(r#"{"a":1,"b":[1.0,{"c":null}]}"#), &read(r#"{"b":[1,{"c":null}],"a":1e0}"#)));
        assert!(!json_equal(&read(r#"{"a":[1,2]}"#), &read(r#"{"a":[2,1]}"#)));
        assert!(!json_equal(&read(r#"{"a":1}"#), &read(r#"{"a":1,"b":2}"#)));
        assert!(!json_equal(&read(r#"["1"]"#), &read("[1]")));
    }

    #[test]
    fn escapes_control_characters() {
        let mut out = String::new();
        push_json_string(&mut out, "a\"b\\c\u{1}d\té");
        assert_eq!(out, "\"a\\\"b\\\\c\\u0001d\\té\"");
    }
}
