//! A JSON value that can change.
//!
//! An object keeps its members in the order of the source. A number keeps
//! the text it has in the source, so a large or a long one is written back
//! as it was read.

use skmtc_lint::diagnostics::parser_diagnostics;
use skmtc_lint::doc::{Document, Kind};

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
    /// Reads JSON or YAML. The error says where the parser stopped.
    ///
    /// Strict JSON is read here, in one pass. Any other text goes to the
    /// parser of `skmtc-lint`, which reads YAML. That parser builds a
    /// document for lint results first, with the place of each value in the
    /// source, so it takes about three times as long for the same JSON.
    pub fn parse(source: String) -> Result<Value, String> {
        if let Some(value) = crate::json::parse(&source) {
            return Ok(value);
        }
        let doc = Document::read(source).map_err(|error| error.to_string())?;
        // That parser reads on after a syntax error, because a linter reports
        // every problem. Here a document with one is not read at all: an
        // overlay must not apply to half of a document.
        if let Some(error) = parser_diagnostics(&doc).iter().find(|result| result.severity == 0) {
            return Err(format!("{} (line {})", error.message, error.start.line + 1));
        }
        Ok(from_document(&doc, doc.root))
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

fn from_document(doc: &Document, id: u32) -> Value {
    let node = doc.node(id);
    let text = &doc.source[node.start as usize..node.end as usize];
    match node.kind {
        Kind::Null => Value::Null,
        Kind::Bool => Value::Bool(text == "true"),
        Kind::Number => Value::Number(text.into()),
        Kind::String => Value::String(doc.str_value(id).unwrap_or_default().into()),
        Kind::Array => Value::Array(doc.array_items(id).iter().map(|&item| from_document(doc, item)).collect()),
        Kind::Object => Value::Object(
            doc.object_entries(id).iter().map(|entry| (doc.key_in(id, entry).into(), from_document(doc, entry.value))).collect(),
        ),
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
    fn writes_the_layout_of_json_stringify() {
        let value = Value::parse(r#"{"a":[1,{"b":[]}],"c":{}}"#.to_string()).unwrap();
        assert_eq!(value.to_json(2), "{\n  \"a\": [\n    1,\n    {\n      \"b\": []\n    }\n  ],\n  \"c\": {}\n}");
    }

    #[test]
    fn escapes_control_characters() {
        let mut out = String::new();
        push_json_string(&mut out, "a\"b\\c\u{1}d\té");
        assert_eq!(out, "\"a\\\"b\\\\c\\u0001d\\té\"");
    }
}
