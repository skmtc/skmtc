//! Reads strict JSON into a `Value`, in one pass.
//!
//! It reads what `JSON.parse` reads and gives up on anything else, so that
//! the caller can try the YAML parser. For an object with a key twice it
//! does what `JSON.parse` does: the member stays where the key was first,
//! with the value that comes last.

use std::collections::HashMap;

use crate::value::Value;

/// An object with this many members finds a repeated key with a map of its
/// keys. A smaller one compares the keys, which is faster for few.
const INDEXED_OBJECT_LEN: usize = 24;

/// Deeper documents go to the YAML parser, which refuses them.
const MAX_DEPTH: usize = 1024;

/// `None` when `source` is not strict JSON.
pub fn parse(source: &str) -> Option<Value> {
    let mut reader = Reader { source, bytes: source.as_bytes(), at: 0 };
    reader.skip_space();
    // Only text that starts as an object or an array: anything else is a
    // YAML document far more often than a JSON scalar.
    if !matches!(reader.peek(), Some(b'{' | b'[')) {
        return None;
    }
    let value = reader.value(0)?;
    reader.skip_space();
    (reader.at == reader.bytes.len()).then_some(value)
}

struct Reader<'a> {
    source: &'a str,
    bytes: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn peek(&self) -> Option<u8> {
        self.bytes.get(self.at).copied()
    }

    fn skip_space(&mut self) {
        while let Some(b' ' | b'\n' | b'\r' | b'\t') = self.peek() {
            self.at += 1;
        }
    }

    fn eat(&mut self, byte: u8) -> Option<()> {
        (self.peek() == Some(byte)).then(|| self.at += 1)
    }

    fn literal(&mut self, text: &str, value: Value) -> Option<Value> {
        self.bytes[self.at..].starts_with(text.as_bytes()).then(|| {
            self.at += text.len();
            value
        })
    }

    fn value(&mut self, depth: usize) -> Option<Value> {
        match self.peek()? {
            b'{' => self.object(depth),
            b'[' => self.array(depth),
            b'"' => self.string().map(Value::String),
            b't' => self.literal("true", Value::Bool(true)),
            b'f' => self.literal("false", Value::Bool(false)),
            b'n' => self.literal("null", Value::Null),
            _ => self.number(),
        }
    }

    fn object(&mut self, depth: usize) -> Option<Value> {
        if depth >= MAX_DEPTH {
            return None;
        }
        self.at += 1;
        let mut members = Vec::new();
        let mut index: Option<HashMap<Box<str>, usize>> = None;
        self.skip_space();
        if self.eat(b'}').is_some() {
            return Some(Value::Object(members));
        }
        loop {
            self.skip_space();
            let key = self.string()?;
            self.skip_space();
            self.eat(b':')?;
            self.skip_space();
            let value = self.value(depth + 1)?;
            let earlier = match &mut index {
                Some(index) => index.insert(key.clone(), members.len()),
                None => members.iter().position(|(name, _): &(Box<str>, Value)| *name == key),
            };
            match earlier {
                Some(position) => {
                    members[position].1 = value;
                    if let Some(index) = &mut index {
                        index.insert(key, position);
                    }
                }
                None => {
                    members.push((key, value));
                    if index.is_none() && members.len() == INDEXED_OBJECT_LEN {
                        index = Some(members.iter().enumerate().map(|(position, (name, _))| (name.clone(), position)).collect());
                    }
                }
            }
            self.skip_space();
            match self.peek()? {
                b',' => self.at += 1,
                b'}' => {
                    self.at += 1;
                    return Some(Value::Object(members));
                }
                _ => return None,
            }
        }
    }

    fn array(&mut self, depth: usize) -> Option<Value> {
        if depth >= MAX_DEPTH {
            return None;
        }
        self.at += 1;
        let mut items = Vec::new();
        self.skip_space();
        if self.eat(b']').is_some() {
            return Some(Value::Array(items));
        }
        loop {
            self.skip_space();
            items.push(self.value(depth + 1)?);
            self.skip_space();
            match self.peek()? {
                b',' => self.at += 1,
                b']' => {
                    self.at += 1;
                    return Some(Value::Array(items));
                }
                _ => return None,
            }
        }
    }

    /// `-? (0 | [1-9][0-9]*) (\.[0-9]+)? ([eE][-+]?[0-9]+)?`, kept as text.
    fn number(&mut self) -> Option<Value> {
        let start = self.at;
        let _ = self.eat(b'-');
        match self.peek()? {
            b'0' => self.at += 1,
            b'1'..=b'9' => self.digits()?,
            _ => return None,
        }
        if self.eat(b'.').is_some() {
            self.digits()?;
        }
        if let Some(b'e' | b'E') = self.peek() {
            self.at += 1;
            if let Some(b'-' | b'+') = self.peek() {
                self.at += 1;
            }
            self.digits()?;
        }
        Some(Value::Number(self.source[start..self.at].into()))
    }

    /// One digit or more.
    fn digits(&mut self) -> Option<()> {
        let start = self.at;
        while let Some(b'0'..=b'9') = self.peek() {
            self.at += 1;
        }
        (self.at > start).then_some(())
    }

    fn string(&mut self) -> Option<Box<str>> {
        self.eat(b'"')?;
        let start = self.at;
        // Most strings have no escape, and are a part of the source.
        loop {
            match self.peek()? {
                b'"' => {
                    let text = &self.source[start..self.at];
                    self.at += 1;
                    return Some(text.into());
                }
                b'\\' => break,
                0..0x20 => return None,
                _ => self.at += 1,
            }
        }

        let mut text = String::from(&self.source[start..self.at]);
        loop {
            let plain = self.at;
            while !matches!(self.peek()?, b'"' | b'\\' | 0..0x20) {
                self.at += 1;
            }
            text.push_str(&self.source[plain..self.at]);
            match self.peek()? {
                b'"' => {
                    self.at += 1;
                    return Some(text.into());
                }
                b'\\' => {
                    self.at += 1;
                    let escape = self.peek()?;
                    self.at += 1;
                    text.push(match escape {
                        b'"' => '"',
                        b'\\' => '\\',
                        b'/' => '/',
                        b'b' => '\u{8}',
                        b'f' => '\u{c}',
                        b'n' => '\n',
                        b'r' => '\r',
                        b't' => '\t',
                        b'u' => self.unicode()?,
                        _ => return None,
                    });
                }
                _ => return None,
            }
        }
    }

    /// The character of a `\uXXXX` whose `\u` is read, with the second half
    /// of a surrogate pair when there is one. Half a pair alone is not a
    /// character, so that text goes to the YAML parser.
    fn unicode(&mut self) -> Option<char> {
        let high = self.hex4()?;
        if !(0xd800..0xdc00).contains(&high) {
            return char::from_u32(high);
        }
        self.eat(b'\\')?;
        self.eat(b'u')?;
        let low = self.hex4()?;
        if !(0xdc00..0xe000).contains(&low) {
            return None;
        }
        char::from_u32(0x10000 + ((high - 0xd800) << 10) + (low - 0xdc00))
    }

    fn hex4(&mut self) -> Option<u32> {
        let digits = self.source.get(self.at..self.at + 4)?;
        if !digits.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return None;
        }
        self.at += 4;
        u32::from_str_radix(digits, 16).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_every_kind_of_value() {
        let source = r#" { "a" : [ 1 , -2.5e+3 , 0 , true , false , null ] , "b" : { } , "c" : [ ] , "d" : "x" } "#;
        assert_eq!(parse(source).unwrap().to_json(0), r#"{"a":[1,-2.5e+3,0,true,false,null],"b":{},"c":[],"d":"x"}"#);
    }

    #[test]
    fn reads_escapes() {
        let value = parse(r#"["a\"b\\c\/d\n\t\u00e9\ud83d\ude00é"]"#).unwrap();
        assert_eq!(value, Value::Array(vec![Value::String("a\"b\\c/d\n\t\u{e9}\u{1f600}é".into())]));
    }

    #[test]
    fn a_key_that_is_there_twice_has_its_last_value_in_its_first_place() {
        assert_eq!(parse(r#"{"a":1,"b":2,"a":{"c":3}}"#).unwrap().to_json(0), r#"{"a":{"c":3},"b":2}"#);
        // The same for an object large enough to have a map of its keys.
        let members: Vec<String> = (0..40).map(|i| format!(r#""k{i}":{i}"#)).collect();
        let source = format!(r#"{{{},"k3":"x","k39":"y","k3":"z"}}"#, members.join(","));
        let value = parse(&source).unwrap();
        assert_eq!(value.len(), 40);
        assert_eq!(value.position("k3"), Some(3));
        assert_eq!(value.get("k3"), Some(&Value::String("z".into())));
        assert_eq!(value.get("k39"), Some(&Value::String("y".into())));
    }

    #[test]
    fn gives_up_on_what_is_not_strict_json() {
        for source in [
            "",
            "a: 1",
            "\"text\"",
            "{a: 1}",
            "{\"a\": 1,}",
            "[1, 2",
            "[01]",
            "[1.]",
            "[.5]",
            "[+1]",
            "[1e]",
            "['a']",
            "[\"a\nb\"]",
            "[\"\\x\"]",
            "[\"\\ud83d\"]",
            "[1] 2",
            "{\"a\" 1}",
            "[tru]",
        ] {
            assert_eq!(parse(source), None, "{source}");
        }
    }

    #[test]
    fn gives_up_on_deep_nesting() {
        assert!(parse(&format!("{}{}", "[".repeat(1000), "]".repeat(1000))).is_some());
        assert_eq!(parse(&format!("{}{}", "[".repeat(1025), "]".repeat(1025))), None);
    }
}
