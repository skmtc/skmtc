//! Reads a YAML document into a `Value`, as YAML 1.2 says.
//!
//! The `saphyr-parser` crate reads the syntax: `tests/yaml_suite.rs` runs
//! the YAML Test Suite against it through this module. This module gives
//! each node its value, with the Core Schema of YAML 1.2.2 (section 10.3):
//!
//! - A plain scalar is `null`, a boolean, an integer (`12`, `0o14`, `0xC`),
//!   a floating point number (`1.5`, `.5`, `1e3`) or a string. So
//!   `2024-01-15`, `yes` and `1:30` are strings, and `017` is 17.
//! - A scalar in quotes, and a block scalar, is a string.
//! - A tag of the Core Schema gives its type: `!!str 3` is a string.
//!
//! A number keeps the text of the document where that text is a JSON
//! number (`1.0`, `9223372036854775807`). Where it is not, the number is
//! written again with the same value (`+5`, `.5`, `0x1F`).
//!
//! An OpenAPI document holds what JSON holds, so where YAML has more, this
//! module decides:
//!
//! - `.inf`, `-.inf` and `.nan` are `null`, as in `JSON.stringify`.
//! - A key is a string: the text of a key that is a number, a boolean or
//!   `null`. A key that is a map or a list is an error.
//! - A tag that is not of the Core Schema is an error, and so is a tag for
//!   a type that JSON does not have (`!!binary`, `!!set`).
//! - The text has one document. A second one is an error.
//! - A key that a map has twice is an error.
//!
//! JSON writes a character above U+FFFF as two `\u` escapes, and a string
//! in double quotes can come from JSON. So `"\ud83d\ude00"` is one
//! character, as in `JSON.parse`. Half of such a pair is an error.
//!
//! The text is the limit on the values of a document. Only the values that
//! anchors and aliases make have a limit of their own (`MAX_COPIES`), and
//! maps and lists have a limit on how many are open (`MAX_DEPTH`).
//!
//! One thing is not of YAML 1.2: the merge key `<<` of YAML 1.1 merges, as
//! in the other YAML readers for OpenAPI. A key of the map itself takes the
//! place of a key that `<<` brings, and of two maps of one `<<` the first
//! one wins.

use std::collections::{HashMap, HashSet};

use saphyr_parser::{Event, Parser, ScalarStyle, Tag};

use crate::value::Value;

/// The most values that the anchors and the aliases of one document make.
/// An alias makes the values of its anchor again, so a small text can ask
/// for a great many. The values that the text itself has are not counted:
/// the length of the text is their limit.
const MAX_COPIES: usize = 5_000_000;

/// The most maps and lists that are open at a time. The writer of JSON and
/// the steps of `skmtc-convert` call themselves for each.
const MAX_DEPTH: usize = 1024;

/// A map with more members than this has an index of its keys.
const INDEX_FROM: usize = 24;

const CORE: &str = "tag:yaml.org,2002:";

/// What the parser says for `"\ud83d"`: it reads each `\u` as one character.
const BAD_ESCAPE: &str = "invalid Unicode character escape code";

/// A map or a list that is open.
enum Frame {
    List { items: Vec<Value>, anchor: usize },
    Map(Map),
}

struct Map {
    members: Vec<(Box<str>, Value)>,
    /// The place of each key in `members`, for a map with many members.
    /// Without it, the search for a key twice takes the square of the time.
    index: Option<HashMap<Box<str>, usize>>,
    /// The keys that a merge key brought. A key of the map takes their place.
    merged: HashSet<Box<str>>,
    /// The key that waits for its value.
    key: Option<Key>,
    anchor: usize,
}

impl Map {
    fn new(anchor: usize) -> Map {
        Map { members: Vec::new(), index: None, merged: HashSet::new(), key: None, anchor }
    }

    fn position(&self, name: &str) -> Option<usize> {
        match &self.index {
            Some(index) => index.get(name).copied(),
            None => self.members.iter().position(|(member, _)| &**member == name),
        }
    }

    fn push(&mut self, name: Box<str>, value: Value) {
        if let Some(index) = &mut self.index {
            index.insert(name.clone(), self.members.len());
        }
        self.members.push((name, value));
        if self.index.is_none() && self.members.len() > INDEX_FROM {
            self.index = Some(self.members.iter().enumerate().map(|(at, (member, _))| (member.clone(), at)).collect());
        }
    }
}

enum Key {
    Name(Box<str>, usize),
    /// `<<`, with its line.
    Merge(usize),
}

/// A node that is complete.
struct Node {
    value: Value,
    /// The text of a scalar that is `null` only as a value: `.inf` and
    /// `.nan`. As a key it is its text.
    key_text: Option<Box<str>>,
    /// A plain `<<` with no tag.
    merge_key: bool,
    line: usize,
}

struct Reader {
    stack: Vec<Frame>,
    /// The value of each anchor, with how many values it has.
    anchors: HashMap<usize, (Value, usize)>,
    /// Whether the text has a `*` at all. With none, it has no alias, so no
    /// anchor is kept. Most OpenAPI documents have one (`**` in a
    /// description, `*/*`), so for them each anchor is kept.
    aliases: bool,
    /// How many values the anchors and the aliases made.
    copies: usize,
    root: Option<Value>,
}

/// Why a text was not read.
struct Failure {
    message: String,
    /// The parser refused a `\u` escape, which can be half of a pair.
    bad_escape: bool,
}

impl From<String> for Failure {
    fn from(message: String) -> Failure {
        Failure { message, bad_escape: false }
    }
}

/// Reads one YAML document. The error says what is wrong, with its line.
pub fn parse(source: &str) -> Result<Value, String> {
    let failure = match read(source, &[]) {
        Ok((value, _)) => return Ok(value),
        Err(failure) => failure,
    };
    if !failure.bad_escape {
        return Err(failure.message);
    }

    // JSON writes a character above U+FFFF as two `\u` escapes, and a YAML
    // document can have a string that came from JSON. The parser refuses
    // them, so each pair is written as one `\U` escape. The text is not
    // read for this, so a pair outside a string in double quotes changes
    // too: one more read finds the pairs in such strings, and the others
    // are put back. So the text is read three times at most, however many
    // strings have a pair.
    let (all, places) = with_surrogate_pairs(source, None);
    if places.is_empty() {
        return Err(failure.message);
    }
    let (value, quoted) = read(&all, &places).map_err(|failure| failure.message)?;
    if quoted.iter().all(|&quoted| quoted) {
        return Ok(value);
    }
    let (some, _) = with_surrogate_pairs(source, Some(&quoted));
    read(&some, &[]).map(|(value, _)| value).map_err(|failure| failure.message)
}

/// Reads the text. `places` are the places of the `\U` escapes that
/// `with_surrogate_pairs` wrote, in order and counted in characters. For
/// each, whether it is in a string in double quotes.
fn read(source: &str, places: &[usize]) -> Result<(Value, Vec<bool>), Failure> {
    let mut quoted = vec![false; places.len()];
    let mut reader =
        Reader { stack: Vec::new(), anchors: HashMap::new(), aliases: source.contains('*'), copies: 0, root: None };
    let mut documents = 0;

    for event in Parser::new_from_str(source) {
        let (event, span) = event.map_err(|error| Failure {
            message: format!("{} (line {})", capitalized(error.info()), error.marker().line()),
            bad_escape: error.info().contains(BAD_ESCAPE),
        })?;
        let line = span.start.line();
        match event {
            Event::DocumentStart(_) => {
                documents += 1;
                if documents > 1 {
                    return Err(format!("The text has more than one YAML document (line {line})").into());
                }
            }
            Event::Scalar(text, style, anchor, tag) => {
                if style == ScalarStyle::DoubleQuoted && !places.is_empty() {
                    let from = places.partition_point(|&place| place < span.start.index());
                    let to = places.partition_point(|&place| place < span.end.index());
                    quoted[from..to].fill(true);
                }
                let value = scalar(&text, style, tag.as_deref()).map_err(|error| format!("{error} (line {line})"))?;
                let merge_key = style == ScalarStyle::Plain && tag.is_none() && text == "<<";
                let key_text = (value == Value::Null && !is_null(&text)).then(|| text.as_ref().into());
                reader.complete(Node { value, key_text, merge_key, line }, anchor)?;
            }
            Event::Alias(anchor) => {
                let Some((value, size)) = reader.anchors.get(&anchor) else {
                    return Err(format!("An alias names a value that it is in (line {line})").into());
                };
                let (size, value) = (*size, value);
                // Before the copy is made, which a great many aliases ask for.
                if reader.copies + size > MAX_COPIES {
                    return Err(too_many_copies(line).into());
                }
                let node = Node { value: value.clone(), key_text: None, merge_key: false, line };
                reader.copies += size;
                reader.complete(node, 0)?;
            }
            Event::SequenceStart(anchor, tag) => {
                collection_tag(tag.as_deref(), "seq").map_err(|error| format!("{error} (line {line})"))?;
                reader.open(Frame::List { items: Vec::new(), anchor }, line)?;
            }
            Event::MappingStart(anchor, tag) => {
                collection_tag(tag.as_deref(), "map").map_err(|error| format!("{error} (line {line})"))?;
                reader.open(Frame::Map(Map::new(anchor)), line)?;
            }
            Event::SequenceEnd | Event::MappingEnd => reader.close(line)?,
            Event::StreamStart | Event::StreamEnd | Event::DocumentEnd | Event::Nothing => {}
        }
    }

    Ok((reader.root.unwrap_or(Value::Null), quoted))
}

fn too_many_copies(line: usize) -> String {
    format!("The anchors and the aliases of the document make more than {MAX_COPIES} values (line {line})")
}

/// The text with surrogate pairs as one `\U` escape each: `\ud83d\ude00`
/// becomes `\U0001F600`. With `keep`, only the pairs that it says `true`
/// for change, by their order in the text. Also gives the place of each
/// `\U` escape in the text that it gives, counted in characters.
fn with_surrogate_pairs(source: &str, keep: Option<&[bool]>) -> (String, Vec<usize>) {
    let bytes = source.as_bytes();
    let unit = |from: usize| -> Option<u32> {
        let digits = source.get(from + 2..from + 6)?;
        (bytes[from] == b'\\' && bytes[from + 1] == b'u').then(|| u32::from_str_radix(digits, 16).ok())?
    };

    let mut text = String::with_capacity(source.len());
    let mut places = Vec::new();
    // Characters in `text` so far.
    let mut length = 0;
    let mut copied = 0;
    let mut at = 0;
    let mut pair = 0;
    while at < bytes.len() {
        if bytes[at] != b'\\' {
            at += 1;
            continue;
        }
        match (unit(at), unit(at + 6)) {
            (Some(high @ 0xD800..=0xDBFF), Some(low @ 0xDC00..=0xDFFF)) => {
                let change = keep.is_none_or(|keep| keep.get(pair).copied().unwrap_or(false));
                pair += 1;
                if change {
                    length += source[copied..at].chars().count();
                    text.push_str(&source[copied..at]);
                    places.push(length);
                    text.push_str(&format!("\\U{:08X}", 0x10000 + ((high - 0xD800) << 10) + (low - 0xDC00)));
                    length += 10;
                    copied = at + 12;
                }
                at += 12;
            }
            // An escape takes the character after `\` with it: `\\` and `\"`.
            _ => at += 2,
        }
    }
    text.push_str(&source[copied..]);
    (text, places)
}

impl Reader {
    fn open(&mut self, frame: Frame, line: usize) -> Result<(), String> {
        if self.stack.len() >= MAX_DEPTH {
            return Err(format!("More than {MAX_DEPTH} maps and lists are open (line {line})"));
        }
        self.stack.push(frame);
        Ok(())
    }

    fn close(&mut self, line: usize) -> Result<(), String> {
        let (value, anchor) = match self.stack.pop() {
            Some(Frame::List { items, anchor }) => (Value::Array(items), anchor),
            Some(Frame::Map(map)) => (Value::Object(map.members), map.anchor),
            None => return Ok(()),
        };
        self.complete(Node { value, key_text: None, merge_key: false, line }, anchor)
    }

    /// Puts a node into the map or the list that is open, or makes it the
    /// document.
    fn complete(&mut self, node: Node, anchor: usize) -> Result<(), String> {
        // The copy for the aliases of the anchor. It counts as the copy of
        // an alias does: an anchor in an anchor is a copy for each level.
        if anchor > 0 && self.aliases {
            let size = size_of(&node.value);
            if self.copies + size > MAX_COPIES {
                return Err(too_many_copies(node.line));
            }
            self.copies += size;
            self.anchors.insert(anchor, (node.value.clone(), size));
        }

        match self.stack.last_mut() {
            None => self.root = Some(node.value),
            Some(Frame::List { items, .. }) => items.push(node.value),
            Some(Frame::Map(map)) => match map.key.take() {
                None => map.key = Some(key_of(node)?),
                Some(Key::Name(name, line)) => match map.position(&name) {
                    Some(at) if map.merged.remove(&name) => map.members[at].1 = node.value,
                    Some(_) => return Err(format!("Duplicate key: {name} (line {line})")),
                    None => map.push(name, node.value),
                },
                Some(Key::Merge(line)) => {
                    let sources = match node.value {
                        Value::Object(members) => vec![members],
                        Value::Array(items) => items
                            .into_iter()
                            .map(|item| match item {
                                Value::Object(members) => Ok(members),
                                _ => Err(format!("The merge key `<<` takes a map or a list of maps (line {line})")),
                            })
                            .collect::<Result<_, _>>()?,
                        _ => return Err(format!("The merge key `<<` takes a map or a list of maps (line {line})")),
                    };
                    for (name, value) in sources.into_iter().flatten() {
                        if map.position(&name).is_none() {
                            map.merged.insert(name.clone());
                            map.push(name, value);
                        }
                    }
                }
            },
        }
        Ok(())
    }
}

fn key_of(node: Node) -> Result<Key, String> {
    if node.merge_key {
        return Ok(Key::Merge(node.line));
    }
    let name: Box<str> = match (node.value, node.key_text) {
        (_, Some(text)) => text,
        (Value::String(text) | Value::Number(text), _) => text,
        (Value::Bool(value), _) => value.to_string().into(),
        (Value::Null, _) => "null".into(),
        (Value::Array(_) | Value::Object(_), _) => {
            return Err(format!("A key is a map or a list, which JSON has no key for (line {})", node.line));
        }
    };
    Ok(Key::Name(name, node.line))
}

fn size_of(value: &Value) -> usize {
    match value {
        Value::Array(items) => 1 + items.iter().map(size_of).sum::<usize>(),
        Value::Object(members) => 1 + members.iter().map(|(_, value)| size_of(value)).sum::<usize>(),
        _ => 1,
    }
}

fn capitalized(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

/// The tag in full. The parser gives `!!str` as a handle and a suffix, and
/// `!<tag:yaml.org,2002:str>` as a suffix only.
fn full(tag: &Tag) -> String {
    format!("{}{}", tag.handle, tag.suffix)
}

/// The tag as a document writes it.
fn name_of(tag: &Tag) -> String {
    let full = full(tag);
    match full.strip_prefix(CORE) {
        Some(kind) => format!("!!{kind}"),
        None if full.starts_with('!') => full,
        None => format!("!<{full}>"),
    }
}

/// A map or a list takes its own tag of the Core Schema, and `!`.
fn collection_tag(tag: Option<&Tag>, kind: &str) -> Result<(), String> {
    match tag {
        None => Ok(()),
        Some(tag) if full(tag) == "!" || full(tag).strip_prefix(CORE) == Some(kind) => Ok(()),
        Some(tag) => Err(format!("The tag {} is not one that a {} has in JSON", name_of(tag), if kind == "map" { "map" } else { "list" })),
    }
}

/// The value of a scalar: by its tag, or else by its text when it is plain.
fn scalar(text: &str, style: ScalarStyle, tag: Option<&Tag>) -> Result<Value, String> {
    let Some(tag) = tag else {
        return Ok(if style == ScalarStyle::Plain { plain(text) } else { Value::String(text.into()) });
    };
    // `!`: a string, whatever the text is.
    let full = full(tag);
    if full == "!" {
        return Ok(Value::String(text.into()));
    }
    let wrong = || format!("{text:?} is not a value of the tag {}", name_of(tag));
    let Some(kind) = full.strip_prefix(CORE) else {
        return Err(format!("The tag {} has no value in JSON. A document has the tags of the YAML 1.2 Core Schema only", name_of(tag)));
    };
    match kind {
        "str" => Ok(Value::String(text.into())),
        "null" => is_null(text).then_some(Value::Null).ok_or_else(wrong),
        "bool" => boolean(text).map(Value::Bool).ok_or_else(wrong),
        "int" => integer(text).map(Value::Number).ok_or_else(wrong),
        "float" => integer(text).map(Value::Number).or_else(|| float(text)).ok_or_else(wrong),
        _ => Err(format!("The tag {} has no value in JSON", name_of(tag))),
    }
}

/// A plain scalar, by the regular expressions of the Core Schema.
fn plain(text: &str) -> Value {
    if is_null(text) {
        return Value::Null;
    }
    if let Some(value) = boolean(text) {
        return Value::Bool(value);
    }
    integer(text).map(Value::Number).or_else(|| float(text)).unwrap_or_else(|| Value::String(text.into()))
}

fn is_null(text: &str) -> bool {
    matches!(text, "" | "~" | "null" | "Null" | "NULL")
}

fn boolean(text: &str) -> Option<bool> {
    match text {
        "true" | "True" | "TRUE" => Some(true),
        "false" | "False" | "FALSE" => Some(false),
        _ => None,
    }
}

/// `[-+]? [0-9]+`, `0o [0-7]+` or `0x [0-9a-fA-F]+`, as a JSON number.
fn integer(text: &str) -> Option<Box<str>> {
    if let Some(digits) = text.strip_prefix("0o") {
        return (!digits.is_empty() && digits.bytes().all(|byte| matches!(byte, b'0'..=b'7'))).then(|| decimal(digits, 8));
    }
    if let Some(digits) = text.strip_prefix("0x") {
        return (!digits.is_empty() && digits.bytes().all(|byte| byte.is_ascii_hexdigit())).then(|| decimal(digits, 16));
    }
    let (negative, digits) = sign(text);
    if digits.is_empty() || !digits.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    Some(format!("{}{}", if negative { "-" } else { "" }, without_zeros(digits)).into())
}

fn sign(text: &str) -> (bool, &str) {
    match text.as_bytes().first() {
        Some(b'-') => (true, &text[1..]),
        Some(b'+') => (false, &text[1..]),
        _ => (false, text),
    }
}

/// The digits with no `0` before them: JSON takes `17` and not `017`.
fn without_zeros(digits: &str) -> &str {
    let trimmed = digits.trim_start_matches('0');
    if trimmed.is_empty() { "0" } else { trimmed }
}

/// The digits of a base as a decimal number, of any length.
fn decimal(digits: &str, base: u32) -> Box<str> {
    // The decimal digits, the last one first.
    let mut number: Vec<u8> = vec![0];
    for digit in digits.chars().filter_map(|char| char.to_digit(base)) {
        let mut carry = digit;
        for place in number.iter_mut() {
            let value = u32::from(*place) * base + carry;
            *place = (value % 10) as u8;
            carry = value / 10;
        }
        while carry > 0 {
            number.push((carry % 10) as u8);
            carry /= 10;
        }
    }
    let text: String = number.iter().rev().map(|place| char::from(b'0' + place)).collect();
    without_zeros(&text).into()
}

/// `[-+]? ( \. [0-9]+ | [0-9]+ ( \. [0-9]* )? ) ( [eE] [-+]? [0-9]+ )?`, as a
/// JSON number. `.inf`, `-.inf` and `.nan` are `null`: JSON has no text for
/// them.
fn float(text: &str) -> Option<Value> {
    let (negative, rest) = sign(text);
    if matches!(rest, ".inf" | ".Inf" | ".INF") || matches!(text, ".nan" | ".NaN" | ".NAN") {
        return Some(Value::Null);
    }

    let (mantissa, exponent) = match rest.find(['e', 'E']) {
        Some(at) => (&rest[..at], Some(&rest[at + 1..])),
        None => (rest, None),
    };
    let (whole, fraction) = match mantissa.find('.') {
        Some(at) => (&mantissa[..at], Some(&mantissa[at + 1..])),
        None => (mantissa, None),
    };
    let digits = |part: &str| part.bytes().all(|byte| byte.is_ascii_digit());
    if !digits(whole) || !fraction.is_none_or(digits) {
        return None;
    }
    // `.5` and `1.` are numbers. `.` is not.
    if whole.is_empty() && fraction.is_none_or(str::is_empty) {
        return None;
    }
    if let Some(exponent) = exponent {
        let (_, exponent_digits) = sign(exponent);
        if exponent_digits.is_empty() || !digits(exponent_digits) {
            return None;
        }
    }

    // The text of the document, when JSON takes it as it is.
    if !rest.starts_with('.') && !text.starts_with('+') && whole == without_zeros(whole) && fraction != Some("") {
        return Some(Value::Number(text.into()));
    }

    let mut number = String::with_capacity(text.len() + 1);
    if negative {
        number.push('-');
    }
    number.push_str(without_zeros(whole));
    if let Some(fraction) = fraction.filter(|fraction| !fraction.is_empty()) {
        number.push('.');
        number.push_str(fraction);
    }
    if let Some(exponent) = exponent {
        number.push('e');
        number.push_str(exponent);
    }
    Some(Value::Number(number.into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn json(source: &str) -> String {
        parse(source).unwrap_or_else(|error| panic!("{source}: {error}")).to_json(0)
    }

    fn error(source: &str) -> String {
        parse(source).unwrap_err()
    }

    #[test]
    fn a_plain_scalar_has_the_value_of_the_core_schema() {
        for (text, value) in [
            ("", "null"),
            ("~", "null"),
            ("null", "null"),
            ("NULL", "null"),
            ("true", "true"),
            ("False", "false"),
            ("12", "12"),
            ("-12", "-12"),
            ("+12", "12"),
            ("017", "17"),
            ("-017", "-17"),
            ("0123456789", "123456789"),
            ("0", "0"),
            ("-0", "-0"),
            ("000", "0"),
            ("0o17", "15"),
            ("0x1F", "31"),
            ("0xffffffffffffffffffff", "1208925819614629174706175"),
            ("1.5", "1.5"),
            (".5", "0.5"),
            ("-.5", "-0.5"),
            ("5.", "5"),
            ("1e3", "1e3"),
            ("1.5E-3", "1.5E-3"),
            ("1e+3", "1e+3"),
            ("+1.5e3", "1.5e3"),
            ("01.50", "1.50"),
            (".inf", "null"),
            ("-.INF", "null"),
            (".NaN", "null"),
        ] {
            assert_eq!(json(&format!("x: {text}\n")), format!(r#"{{"x":{value}}}"#), "{text}");
        }
    }

    #[test]
    fn a_plain_scalar_that_is_of_yaml_1_1_only_is_a_string() {
        for text in ["2024-01-15", "2024-01-15T10:00:00Z", "yes", "No", "on", "off", "y", "1:30", "1_000", "0b101", "-0x1F", "+0o17", "0o8", "0x", "1e", ".", "+", "TrUe", "nULL", "1.2.3", "<<"] {
            assert_eq!(json(&format!("x: {text}\n")), format!(r#"{{"x":"{text}"}}"#), "{text}");
        }
    }

    #[test]
    fn a_number_keeps_its_text() {
        assert_eq!(json("a: 9223372036854775807\nb: 1.0\nc: 0.1000000000000000055511151231257827\nd: 1E5\n"), r#"{"a":9223372036854775807,"b":1.0,"c":0.1000000000000000055511151231257827,"d":1E5}"#);
    }

    #[test]
    fn a_scalar_that_is_not_plain_is_a_string() {
        assert_eq!(json("a: '12'\nb: \"true\"\nc: |\n  1.5\nd: >-\n  null\n"), r#"{"a":"12","b":"true","c":"1.5\n","d":"null"}"#);
    }

    #[test]
    fn a_tag_of_the_core_schema_gives_the_type() {
        assert_eq!(json("a: !!str 3\nb: !!int 3\nc: !!float 3\nd: !!float 3.0\ne: !!int '017'\nf: !!bool True\ng: !!null ~\nh: ! 12\ni: !!str\nj: !<tag:yaml.org,2002:int> 3\n"), r#"{"a":"3","b":3,"c":3,"d":3.0,"e":17,"f":true,"g":null,"h":"12","i":"","j":3}"#);
        assert_eq!(json("!!map {a: !!seq [1]}\n"), r#"{"a":[1]}"#);
        assert_eq!(error("a: !!int x\n"), "\"x\" is not a value of the tag !!int (line 1)");
        assert_eq!(error("a: 1\nb: !!bool yes\n"), "\"yes\" is not a value of the tag !!bool (line 2)");
    }

    #[test]
    fn a_tag_that_json_has_no_value_for_is_an_error() {
        assert_eq!(error("a: !!binary aGk=\n"), "The tag !!binary has no value in JSON (line 1)");
        assert_eq!(error("a: !!timestamp 2024-01-15\n"), "The tag !!timestamp has no value in JSON (line 1)");
        assert_eq!(error("a: !local x\n"), "The tag !local has no value in JSON. A document has the tags of the YAML 1.2 Core Schema only (line 1)");
        assert_eq!(error("a: !!set {x, y}\n"), "The tag !!set is not one that a map has in JSON (line 1)");
        assert_eq!(error("a: !!map [1]\n"), "The tag !!map is not one that a list has in JSON (line 1)");
    }

    #[test]
    fn a_key_is_a_string() {
        assert_eq!(json("200: ok\ntrue: yes\nnull: no\n1.50: x\n0x1F: y\n'a b': z\n"), r#"{"200":"ok","true":"yes","null":"no","1.50":"x","31":"y","a b":"z"}"#);
        assert_eq!(error("a: 1\n? [x]\n: 2\n"), "A key is a map or a list, which JSON has no key for (line 2)");
    }

    #[test]
    fn a_key_that_is_there_twice_is_an_error() {
        assert_eq!(error("a: 1\nb:\n  c: 2\n  c: 3\n"), "Duplicate key: c (line 4)");
        assert_eq!(error("1: a\n'1': b\n"), "Duplicate key: 1 (line 2)");
    }

    #[test]
    fn a_merge_key_merges() {
        let source = "base: &base {a: 1, b: 2}\nuse:\n  <<: *base\n  b: 3\n  c: 4\n";
        assert_eq!(json(source), r#"{"base":{"a":1,"b":2},"use":{"a":1,"b":3,"c":4}}"#);
        // A key of the map wins, before the merge key or after it.
        assert_eq!(json("base: &base {a: 0}\nuse:\n  a: 1\n  <<: *base\n"), r#"{"base":{"a":0},"use":{"a":1}}"#);
        // Of two maps, the first one wins.
        assert_eq!(json("x: &x {a: 1}\ny: &y {a: 2, b: 2}\nuse: {<<: [*x, *y], c: 3}\n"), r#"{"x":{"a":1},"y":{"a":2,"b":2},"use":{"a":1,"b":2,"c":3}}"#);
        // A key of the map twice is an error with a merge key between the two.
        assert_eq!(error("base: &base {a: 0}\nuse:\n  a: 1\n  <<: *base\n  a: 2\n"), "Duplicate key: a (line 5)");
        assert_eq!(error("use:\n  <<: 1\n"), "The merge key `<<` takes a map or a list of maps (line 2)");
        // In quotes it is a key as any other.
        assert_eq!(json("'<<': 1\n"), r#"{"<<":1}"#);
    }

    #[test]
    fn an_alias_has_the_value_of_its_anchor() {
        assert_eq!(json("a: &a [1, {b: 2}]\nc: *a\nd: &d x\ne: *d\n"), r#"{"a":[1,{"b":2}],"c":[1,{"b":2}],"d":"x","e":"x"}"#);
        assert_eq!(error("a: &a\n  b: *a\n"), "An alias names a value that it is in (line 2)");
    }

    #[test]
    fn an_anchor_in_an_anchor_has_a_limit_with_an_alias_in_the_text_only() {
        // 60 anchors, one in the other, over a list of 100,000 numbers.
        let list = format!("[{}]", vec!["1"; 100_000].join(","));
        let nested = format!("{}{list}{}\n", (0..60).map(|level| format!("&a{level} [")).collect::<String>(), "]".repeat(60));
        assert!(parse(&nested).is_ok());
        // With a `*` the text can have an alias, so each anchor has a copy.
        let with_alias = format!("# *\n{nested}");
        assert!(error(&with_alias).starts_with("The anchors and the aliases of the document make more than 5000000 values"), "{}", error(&with_alias));
    }

    #[test]
    fn a_large_document_has_no_limit_on_its_values() {
        // More values than the limit on copies, and none of them a copy.
        let items = "- {a: 1, b: 2, c: 3}\n".repeat(1_500_000);
        let Ok(Value::Array(read)) = parse(&items) else { panic!("not a list") };
        assert_eq!(read.len(), 1_500_000);
    }

    #[test]
    fn a_map_with_many_keys_is_read_in_time_in_proportion_to_them() {
        let keys: String = (0..200_000).map(|key| format!("k{key}: {key}\n")).collect();
        let started = std::time::Instant::now();
        let Ok(Value::Object(members)) = parse(&keys) else { panic!("not a map") };
        assert_eq!(members.len(), 200_000);
        // With a search of all members for each key this takes minutes.
        assert!(started.elapsed().as_secs() < 20, "{:?}", started.elapsed());

        // The index finds a key twice, a merged key, and a key in its place.
        let many: String = (0..100).map(|key| format!("  k{key}: {key}\n")).collect();
        assert_eq!(error(&format!("m:\n{many}  k50: again\n")), "Duplicate key: k50 (line 102)");
        let merged = format!("base: &base\n{many}use:\n  <<: *base\n  k50: own\n  k100: new\n");
        let Ok(Value::Object(root)) = parse(&merged) else { panic!("not a map") };
        let Value::Object(used) = &root[1].1 else { panic!("not a map") };
        assert_eq!(used.len(), 101);
        assert_eq!(used[50], ("k50".into(), Value::String("own".into())));
        assert_eq!(used[100], ("k100".into(), Value::String("new".into())));
    }

    #[test]
    fn a_surrogate_pair_of_json_is_one_character() {
        assert_eq!(json(r#"a: "x \ud83d\ude00 y \uD83D\uDE01"
b: "\ud83d\ude00"
c: '\ud83d\ude00'
d: \ud83d\ude00
e: "\\ud83d\\ude00"
"#), r#"{"a":"x 😀 y 😁","b":"😀","c":"\\ud83d\\ude00","d":"\\ud83d\\ude00","e":"\\ud83d\\ude00"}"#);
        // Half of a pair is not a character.
        assert_eq!(error("a: 1\nb: \"\\ud83d\"\n"), "While parsing a quoted scalar, found invalid Unicode character escape code (line 2)");
        assert_eq!(error("b: \"\\ud83d\\ude00 \\udc00\"\n"), "While parsing a quoted scalar, found invalid Unicode character escape code (line 1)");
        // A pair outside a string in double quotes stays as it is, also
        // before and after one in such a string, and in a comment.
        assert_eq!(json("# \\ud83d\\ude00\na: \\ud83d\\ude00\nb: \"é \\ud83d\\ude00\"\nc: '\\ud83d\\ude00'\n\"\\ud83d\\ude01\": 1\n"),
            r#"{"a":"\\ud83d\\ude00","b":"é 😀","c":"\\ud83d\\ude00","😁":1}"#);
    }

    #[test]
    fn many_strings_with_a_surrogate_pair_are_read_in_time_in_proportion_to_them() {
        // Read again for each string, 8,000 strings took 25 s.
        let text: String = (0..20_000).map(|key| format!("k{key}: \"x \\ud83d\\ude00\"\nd{key}: \\ud83d\\ude00\n")).collect();
        let started = std::time::Instant::now();
        let Ok(Value::Object(members)) = parse(&text) else { panic!("not a map") };
        assert_eq!(members.len(), 40_000);
        assert_eq!(members[0].1, Value::String("x 😀".into()));
        assert_eq!(members[1].1, Value::String("\\ud83d\\ude00".into()));
        assert!(started.elapsed().as_secs() < 10, "{:?}", started.elapsed());
    }

    #[test]
    fn a_key_that_is_infinity_or_not_a_number_is_its_text() {
        assert_eq!(json(".inf: a\n-.inf: b\n.nan: c\n~: d\n"), r#"{".inf":"a","-.inf":"b",".nan":"c","null":"d"}"#);
        assert_eq!(error("~: a\nnull: b\n"), "Duplicate key: null (line 2)");
    }

    #[test]
    fn a_text_has_one_document() {
        assert_eq!(json(""), "null");
        assert_eq!(json("# only a comment\n"), "null");
        assert_eq!(json("---\na: 1\n...\n"), r#"{"a":1}"#);
        assert_eq!(json("%YAML 1.2\n---\na: 1\n"), r#"{"a":1}"#);
        assert_eq!(error("a: 1\n---\nb: 2\n"), "The text has more than one YAML document (line 2)");
    }

    #[test]
    fn a_block_scalar_is_as_the_specification_says() {
        // Cases that the reader of `skmtc-lint` gets wrong, as Spectral does.
        assert_eq!(json("keep: |+\n  text\n\nstrip: |-\n  text\nclip: |\n  text\n"), r#"{"keep":"text\n\n","strip":"text","clip":"text\n"}"#);
        assert_eq!(json("a: |1\n  explicit\n"), r#"{"a":" explicit\n"}"#);
    }

    #[test]
    fn a_syntax_error_has_its_line() {
        assert!(error("a: 1\nb: [1, 2\n").ends_with("(line 3)"), "{}", error("a: 1\nb: [1, 2\n"));
        assert!(error("a: 1\n b: 2\n").contains("(line 2)"), "{}", error("a: 1\n b: 2\n"));
    }

    #[test]
    fn a_document_has_a_limit_on_its_values_and_its_depth() {
        // Nine anchors, each with ten of the one before it.
        let mut laughs = String::from("a0: &a0 [x, x, x, x, x, x, x, x, x, x]\n");
        for level in 1..9 {
            let alias = format!("*a{}", level - 1);
            laughs.push_str(&format!("a{level}: &a{level} [{}]\n", vec![alias; 10].join(", ")));
        }
        assert!(error(&laughs).starts_with("The anchors and the aliases of the document make more than 5000000 values"), "{}", error(&laughs));

        let deep = format!("{}x\n", "- ".repeat(2000));
        assert!(error(&deep).starts_with("More than 1024 maps and lists are open"), "{}", error(&deep));
        // The parser has a limit of its own for `[` and `{`.
        let flow = format!("{}{}", "[".repeat(2000), "]".repeat(2000));
        assert_eq!(error(&flow), "Recursion limit exceeded (line 1)");
        let deeper = format!("{}x\n", "- ".repeat(200_000));
        assert!(parse(&deeper).is_err());
    }
}
