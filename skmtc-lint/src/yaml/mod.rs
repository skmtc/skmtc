//! YAML documents, as `@stoplight/yaml` 4.3.0 reads them for Spectral
//! (`parseWithPointers` with `mergeKeys`, `getLocationForJsonPath`).
//!
//! The values are written out as JSON text, which the nodes' spans refer to,
//! so the rules read a YAML document as they read a JSON one. Where each
//! value stands in the YAML is kept beside it, in a `Layout`.
//!
//! In part translated from `@stoplight/yaml`, and changed.
//! See THIRD_PARTY_NOTICES.md.

mod blocks;
mod loader;
pub mod text;

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use crate::doc::{Document, Entry, Node, ParseError};
use crate::lint::{LintResult, Position, push_json_string};
use crate::schema::js;
use blocks::{Blocks, TextBlocks};
use loader::{Id, Kind, Loaded, Texts, Tree};
use text::YamlText;

/// Where a document written in YAML has its values, and what its parser
/// reported.
#[derive(Debug)]
pub struct Layout {
    pub text: YamlText,
    /// By node: the byte range results there report, or `NOT_FOUND`.
    ranges: Vec<Range>,
    pub diagnostics: Vec<LintResult>,
}

impl Layout {
    /// The range results at a node report. Spectral's default is the start
    /// of the document, for places `findNodeAtPath` does not find: those
    /// inside an alias, and those below a key with a value other than its
    /// text, such as `1.0`.
    pub fn range(&self, node: u32) -> (Position, Position) {
        match self.ranges[node as usize] {
            NOT_FOUND => (Position { line: 0, character: 0 }, Position { line: 0, character: 0 }),
            (start, end) => (self.text.position(start), self.text.position(end)),
        }
    }
}

/// Byte offsets. The loader gives some empty scalars -1.
type Range = (i32, i32);

const NOT_FOUND: Range = (i32::MIN, i32::MIN);

/// Aliases can multiply a document's size and depth; beyond these it is
/// refused. An 11 MB spec has about 300,000 values.
const MAX_NODES: usize = 2_000_000;
const MAX_DEPTH: usize = 1024;

/// Documents are far smaller than 2 GB, so offsets fit.
fn offset(position: isize) -> i32 {
    i32::try_from(position).unwrap_or(i32::MAX)
}

pub fn parse(source: String) -> Result<Document, ParseError> {
    let text = YamlText::new(source);
    let input = text.input();
    let loaded = loader::load(input, text.length()).map_err(|loader::Fatal(message)| ParseError { offset: 0, message })?;
    let diagnostics = diagnostics(&loaded, input, &text);
    let Loaded { mut tree, texts: built, root, anchors, .. } = loaded;
    if let Some(root) = root {
        tree.let_go(root);
    }
    let mut writer = Writer {
        tree,
        texts: Texts { input, built: &built },
        anchors: &anchors,
        bom: text.has_bom(),
        depth: 0,
        merges: 0,
        built: 0,
        repeated: None,
        json: TextBlocks::default(),
        scalar: String::new(),
        nodes: Blocks::default(),
        items: Blocks::default(),
        entries: Blocks::default(),
        ranges: Blocks::default(),
    };
    let root = match root {
        Some(root) => writer.value(root, None, true)?,
        None => writer.null(NOT_FOUND)?,
    };
    // Each of these is let go of before the next needs its room.
    let Writer { tree, json, nodes, items, entries, ranges, .. } = writer;
    drop((tree, built));
    let text = text.without_input();
    let (json, nodes, items, entries) = (json.into_string(), nodes.into_vec(), items.into_vec(), entries.into_vec());
    Ok(Document::build(json, nodes, items, entries, root, Some(Layout { text, ranges: ranges.into_vec(), diagnostics })))
}

/// Makes the values of a document for a reader that needs no places, such
/// as `skmtc-overlays`. `read_values` calls it for each value, a value
/// after the values in it.
pub trait Values {
    type Value;

    fn null(&mut self) -> Self::Value;
    fn boolean(&mut self, value: bool) -> Self::Value;
    /// A number, as the text that JavaScript's `String(value)` gives. That is
    /// `NaN`, `Infinity` or `-Infinity` for the three values JSON has no
    /// text for.
    fn number(&mut self, text: &str) -> Self::Value;
    fn string(&mut self, text: &str) -> Self::Value;
    fn array(&mut self, items: Vec<Self::Value>) -> Self::Value;
    /// The members in the order of `parse`, after merge keys.
    fn object(&mut self, members: Vec<(String, Self::Value)>) -> Self::Value;
}

/// The values that `parse` gives, made by `values`, without the JSON text
/// and the places that a `Document` keeps. It takes about half the time.
///
/// `parse` reads on after a syntax error, because a linter reports every
/// problem. This refuses the document: the error is the first syntax error,
/// or else the first key that a map has twice, with its line. A key that is
/// not a string, such as the `200` of a response, is an error for Spectral
/// and is read here: other YAML parsers read it as its text.
///
/// It makes no `YamlText` and no diagnostics, which `parse` needs for the
/// places of its results.
pub fn read_values<V: Values>(mut source: String, values: &mut V) -> Result<V::Value, String> {
    // The input of the loader, as `YamlText` makes it.
    let bom_length = if source.starts_with('\u{FEFF}') { '\u{FEFF}'.len_utf8() } else { 0 };
    let length = source.len() - bom_length;
    if length > 0 && !source.ends_with(['\n', '\r']) {
        source.push('\n');
    }
    let input = &source[bom_length..];
    let loaded = loader::load(input, length).map_err(|loader::Fatal(message)| message.to_string())?;
    if let Some(error) = loaded.errors.iter().find(|error| !error.is_warning) {
        return Err(format!("{} (line {})", capitalised(&error.reason), error.line + 1));
    }
    let Loaded { mut tree, texts: built, root, anchors, .. } = loaded;
    let Some(root) = root else { return Ok(values.null()) };
    tree.let_go(root);
    let mut writer = Writer {
        tree,
        texts: Texts { input, built: &built },
        anchors: &anchors,
        bom: bom_length > 0,
        depth: 0,
        merges: 0,
        built: 0,
        repeated: None,
        json: TextBlocks::default(),
        scalar: String::new(),
        nodes: Blocks::default(),
        items: Blocks::default(),
        entries: Blocks::default(),
        ranges: Blocks::default(),
    };
    let value = writer.build(root, None, values).map_err(|error| error.message.to_string())?;
    match writer.repeated {
        Some((key, start)) => {
            let before = &input.as_bytes()[..usize::try_from(start).unwrap_or(0).min(input.len())];
            Err(format!("Duplicate key: {key} (line {})", 1 + before.iter().filter(|&&byte| byte == b'\n').count()))
        }
        None => Ok(value),
    }
}

/// `determineScalarType` and the value it stands for.
enum Scalar<'a> {
    Null,
    Bool(bool),
    Number(f64),
    /// Beyond `Number.MAX_SAFE_INTEGER`: the integer's digits. As a value it
    /// is a number again; as a key its digits count.
    BigInt(Cow<'a, str>),
    String(Cow<'a, str>),
}

fn is_digits(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit())
}

/// `/^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/`.
fn is_float(text: &str) -> bool {
    let text = text.strip_prefix(['-', '+']).unwrap_or(text);
    let (mantissa, exponent) = match text.find(['e', 'E']) {
        Some(i) => (&text[..i], Some(&text[i + 1..])),
        None => (text, None),
    };
    let mantissa_ok = match mantissa.split_once('.') {
        Some(("", fraction)) => is_digits(fraction),
        Some((whole, fraction)) => is_digits(whole) && (fraction.is_empty() || is_digits(fraction)),
        None => is_digits(mantissa),
    };
    mantissa_ok && exponent.is_none_or(|e| is_digits(e.strip_prefix(['-', '+']).unwrap_or(e)))
}

/// `Number.MAX_SAFE_INTEGER`.
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

fn plain_scalar(text: Cow<'_, str>) -> Scalar<'_> {
    match text.as_ref() {
        "null" | "Null" | "NULL" | "~" | "" => return Scalar::Null,
        "true" | "True" | "TRUE" => return Scalar::Bool(true),
        "false" | "False" | "FALSE" => return Scalar::Bool(false),
        ".nan" | ".NaN" | ".NAN" => return Scalar::Number(f64::NAN),
        ".inf" | ".Inf" | ".INF" | "+.inf" | "+.Inf" | "+.INF" => return Scalar::Number(f64::INFINITY),
        "-.inf" | "-.Inf" | "-.INF" => return Scalar::Number(f64::NEG_INFINITY),
        _ => {}
    }
    let radix = |digits: &str, radix: u32| digits.chars().try_fold(0.0, |acc, c| c.to_digit(radix).map(|d| acc * f64::from(radix) + f64::from(d)));
    if is_digits(text.strip_prefix(['-', '+']).unwrap_or(&text)) {
        let value: f64 = text.parse().unwrap_or(f64::NAN);
        if value > MAX_SAFE_INTEGER {
            let digits = text.trim_start_matches('+').trim_start_matches('0');
            return Scalar::BigInt(Cow::Owned(digits.to_string()));
        }
        return Scalar::Number(value);
    }
    if let Some(value) = text.strip_prefix("0o").filter(|d| !d.is_empty()).and_then(|d| radix(d, 8)) {
        return Scalar::Number(value);
    }
    if let Some(value) = text.strip_prefix("0x").filter(|d| !d.is_empty()).and_then(|d| radix(d, 16)) {
        return match u128::from_str_radix(&text[2..], 16) {
            Ok(exact) if value > MAX_SAFE_INTEGER => Scalar::BigInt(Cow::Owned(exact.to_string())),
            _ => Scalar::Number(value),
        };
    }
    if is_float(&text) {
        return Scalar::Number(text.parse().unwrap_or(f64::NAN));
    }
    Scalar::String(text)
}

/// A scalar's text and whether it is plain, or `None` for other nodes.
fn scalar_text<'a>(tree: &Tree, texts: Texts<'a>, id: Id) -> Option<(&'a str, bool)> {
    match tree.kind(texts, id) {
        Kind::Scalar { text, plain } => Some((text, plain)),
        _ => None,
    }
}

fn scalar<'a>(tree: &Tree, texts: Texts<'a>, id: Id) -> Option<Scalar<'a>> {
    let (text, plain) = scalar_text(tree, texts, id)?;
    Some(match plain {
        true => plain_scalar(Cow::Borrowed(text)),
        false => Scalar::String(Cow::Borrowed(text)),
    })
}

/// `String(getScalarValue(key))`.
fn key_text(value: Scalar<'_>) -> Cow<'_, str> {
    match value {
        Scalar::Null => Cow::Borrowed("null"),
        Scalar::Bool(true) => Cow::Borrowed("true"),
        Scalar::Bool(false) => Cow::Borrowed("false"),
        Scalar::Number(n) => Cow::Owned(js::number_to_string(n)),
        Scalar::BigInt(digits) | Scalar::String(digits) => digits,
    }
}

/// One member of a map, after merge keys.
struct Member<'a> {
    key: Cow<'a, str>,
    mapping: Id,
    /// The anchor whose alias leads to this member, for `dereferenceAnchor`.
    inside: Option<&'a str>,
    found: bool,
}

struct Writer<'a> {
    tree: Tree,
    texts: Texts<'a>,
    anchors: &'a HashMap<Id, String>,
    bom: bool,
    depth: usize,
    /// Members merged so far.
    merges: usize,
    /// Values that `build` made so far.
    built: usize,
    /// The first key that a map has twice, and where it starts in the input.
    /// `read_values` refuses a document with one. `parse` reports each of
    /// them in its diagnostics.
    repeated: Option<(String, i32)>,
    json: TextBlocks,
    /// Where a scalar or key is written before it is added to `json`.
    scalar: String,
    nodes: Blocks<Node>,
    items: Blocks<u32>,
    entries: Blocks<Entry>,
    ranges: Blocks<Range>,
}

const TOO_DEEP: ParseError = ParseError { offset: 0, message: "nesting too deep" };
const TOO_MANY: ParseError = ParseError { offset: 0, message: "too many values" };

impl<'a> Writer<'a> {
    fn node(&self, id: Id) -> &loader::Node {
        self.tree.node(id)
    }

    fn kind(&self, id: Id) -> Kind<'a> {
        self.tree.kind(self.texts, id)
    }

    fn push(&mut self, node: Node, range: Range) -> Result<u32, ParseError> {
        if self.nodes.len() >= MAX_NODES {
            return Err(TOO_MANY);
        }
        self.nodes.push(node);
        self.ranges.push(range);
        Ok(self.nodes.len() as u32 - 1)
    }

    /// Adds what is in `scalar` to the JSON text. Returns where it is there,
    /// and whether it has escapes.
    fn push_scalar(&mut self) -> (u32, u32, bool) {
        let start = self.json.len();
        self.json.push(&self.scalar);
        let escaped = self.scalar.contains('\\');
        self.scalar.clear();
        (start as u32, self.json.len() as u32, escaped)
    }

    fn scalar_node(&mut self, kind: crate::doc::Kind, range: Range) -> Result<u32, ParseError> {
        let (start, end, escaped) = self.push_scalar();
        self.push(Node::scalar(kind, start, end, escaped), range)
    }

    fn null(&mut self, range: Range) -> Result<u32, ParseError> {
        self.scalar.push_str("null");
        self.scalar_node(crate::doc::Kind::Null, range)
    }

    /// Where `getLocationForJsonPath` puts a node.
    fn range(&self, id: Id) -> Range {
        (self.start_position(id), self.end_position(id))
    }

    fn start_position(&self, id: Id) -> i32 {
        let node = self.node(id);
        let Some(parent) = node.parent() else {
            // A root on the second line is reported from the first.
            let second_line = self.texts.input.find('\n').unwrap_or(self.texts.input.len()) + 1 + usize::from(self.bom);
            return if second_line as i32 == node.start { 0 } else { node.start };
        };
        match self.kind(parent) {
            Kind::Mapping { value: None, .. } => self.node(parent).end,
            Kind::Mapping { key, .. } if !matches!(self.kind(id), Kind::Scalar { .. }) => self.node(key).end + 1,
            _ => node.start,
        }
    }

    fn end_position(&self, id: Id) -> i32 {
        let node = self.node(id);
        match self.kind(id) {
            Kind::Seq => match self.tree.items(id).last() {
                Some(Some(last)) => self.end_position(*last),
                _ => node.end,
            },
            Kind::Mapping { value: Some(value), .. } => self.end_position(value),
            Kind::Map => self.tree.mappings(id).last().map_or(node.end, |last| self.end_position(*last)),
            Kind::Scalar { .. } => match node.parent().map(|p| (self.node(p), self.kind(p))) {
                Some((parent, Kind::Mapping { value: None, .. })) => parent.end,
                _ => node.end,
            },
            _ => node.end,
        }
    }

    /// Whether an alias stands inside the node it refers to
    /// (`isSelfReferencingAnchorRef`).
    fn refers_to_ancestor(&self, alias: Id, name: &str) -> bool {
        let mut current = self.node(alias).parent();
        while let Some(id) = current {
            if self.anchors.get(&id).is_some_and(|a| a == name) {
                return true;
            }
            current = self.node(id).parent();
        }
        false
    }

    /// What an alias stands for, in the copy made for the alias `inside`
    /// (`dereferenceAnchor`): `None` is `null`.
    fn alias_target(&self, alias: Id, name: &str, target: Option<Id>, inside: Option<&str>) -> Option<Id> {
        let target = target?;
        if inside.is_some_and(|anchor| anchor == name || self.refers_to_ancestor(alias, name)) {
            return None;
        }
        Some(target)
    }

    /// Writes a value. `found` is whether `findNodeAtPath` finds it.
    fn value(&mut self, id: Id, inside: Option<&'a str>, found: bool) -> Result<u32, ParseError> {
        if self.depth >= MAX_DEPTH {
            return Err(TOO_DEEP);
        }
        self.depth += 1;
        let written = self.write(id, inside, found);
        self.depth -= 1;
        self.tree.done(id);
        written
    }

    fn write(&mut self, id: Id, inside: Option<&'a str>, found: bool) -> Result<u32, ParseError> {
        use crate::doc::Kind as Json;
        let range = if found { self.range(id) } else { NOT_FOUND };
        match self.kind(id) {
            Kind::Scalar { .. } => {
                let kind = match scalar(&self.tree, self.texts, id) {
                    None | Some(Scalar::Null) => {
                        self.scalar.push_str("null");
                        Json::Null
                    }
                    Some(Scalar::Bool(value)) => {
                        self.scalar.push_str(if value { "true" } else { "false" });
                        Json::Bool
                    }
                    Some(Scalar::Number(value)) => {
                        self.scalar.push_str(&js::number_to_string(value));
                        Json::Number
                    }
                    Some(Scalar::BigInt(digits)) => {
                        self.scalar.push_str(&js::number_to_string(digits.parse().unwrap_or(f64::NAN)));
                        Json::Number
                    }
                    Some(Scalar::String(text)) => {
                        push_json_string(&mut self.scalar, &text);
                        Json::String
                    }
                };
                self.scalar_node(kind, range)
            }
            Kind::Alias { name, target } => match self.alias_target(id, name, target, inside) {
                // The alias itself is found, what it stands for is not.
                Some(target) => {
                    let node = self.value(target, Some(name), false)?;
                    self.ranges[node as usize] = range;
                    Ok(node)
                }
                None => self.null(range),
            },
            Kind::Seq => {
                let items = self.tree.take_items(id);
                let start = self.json.len();
                self.json.push("[");
                let mut children = Vec::with_capacity(items.len());
                for (i, item) in items.iter().enumerate() {
                    if i > 0 {
                        self.json.push(",");
                    }
                    children.push(match item {
                        Some(item) => self.value(*item, inside, found)?,
                        None => self.null(NOT_FOUND)?,
                    });
                }
                self.json.push("]");
                let first = self.items.len();
                self.items.extend(children);
                let node = Node::container(Json::Array, start as u32, self.json.len() as u32, first as u32, items.len() as u32);
                self.push(node, range)
            }
            Kind::Map => self.map(id, inside, found, range),
            Kind::Mapping { .. } | Kind::Include => self.null(range),
        }
    }

    fn map(&mut self, id: Id, inside: Option<&'a str>, found: bool, range: Range) -> Result<u32, ParseError> {
        let members = self.members(id, inside, true)?;
        let start = self.json.len();
        self.json.push("{");
        let mut children = Vec::with_capacity(members.len());
        let (mut has_ref, mut escaped) = (false, false);
        for (i, member) in members.iter().enumerate() {
            if i > 0 {
                self.json.push(",");
            }
            push_json_string(&mut self.scalar, &member.key);
            let (key_start, key_end, key_escaped) = self.push_scalar();
            escaped |= key_escaped;
            has_ref |= member.key == "$ref";
            self.json.push(":");
            let Kind::Mapping { key, value } = self.kind(member.mapping) else { continue };
            let found = found && member.found;
            let value = match value {
                Some(value) => self.value(value, member.inside, found)?,
                None => {
                    let end = self.node(member.mapping).end;
                    self.null(if found { (end, end) } else { NOT_FOUND })?
                }
            };
            children.push(Entry { key_start, key_end, value });
            self.tree.done(key);
            self.tree.done(member.mapping);
        }
        self.json.push("}");
        let first = self.entries.len();
        let len = children.len();
        self.entries.extend(children);
        let mut node = Node::container(crate::doc::Kind::Object, start as u32, self.json.len() as u32, first as u32, len as u32);
        node.set_keys(escaped, has_ref);
        self.push(node, range)
    }

    /// `value` for `read_values`: the same values, made by `values`, with no
    /// JSON text and no places.
    fn build<V: Values>(&mut self, id: Id, inside: Option<&'a str>, values: &mut V) -> Result<V::Value, ParseError> {
        if self.depth >= MAX_DEPTH {
            return Err(TOO_DEEP);
        }
        if self.built >= MAX_NODES {
            return Err(TOO_MANY);
        }
        self.built += 1;
        self.depth += 1;
        let built = self.build_kind(id, inside, values);
        self.depth -= 1;
        self.tree.done(id);
        built
    }

    /// `write` for `read_values`.
    fn build_kind<V: Values>(&mut self, id: Id, inside: Option<&'a str>, values: &mut V) -> Result<V::Value, ParseError> {
        match self.kind(id) {
            Kind::Scalar { .. } => Ok(match scalar(&self.tree, self.texts, id) {
                None | Some(Scalar::Null) => values.null(),
                Some(Scalar::Bool(value)) => values.boolean(value),
                Some(Scalar::Number(value)) => values.number(&js::number_to_string(value)),
                Some(Scalar::BigInt(digits)) => values.number(&js::number_to_string(digits.parse().unwrap_or(f64::NAN))),
                Some(Scalar::String(text)) => values.string(&text),
            }),
            Kind::Alias { name, target } => match self.alias_target(id, name, target, inside) {
                Some(target) => self.build(target, Some(name), values),
                None => Ok(values.null()),
            },
            Kind::Seq => {
                let items = self.tree.take_items(id);
                let mut children = Vec::with_capacity(items.len());
                for item in &items {
                    children.push(match item {
                        Some(item) => self.build(*item, inside, values)?,
                        None => values.null(),
                    });
                }
                Ok(values.array(children))
            }
            Kind::Map => {
                let members = self.members(id, inside, true)?;
                let mut children = Vec::with_capacity(members.len());
                for member in members {
                    let Kind::Mapping { key, value } = self.kind(member.mapping) else { continue };
                    let value = match value {
                        Some(value) => self.build(value, member.inside, values)?,
                        None => values.null(),
                    };
                    children.push((member.key.into_owned(), value));
                    self.tree.done(key);
                    self.tree.done(member.mapping);
                }
                Ok(values.object(children))
            }
            Kind::Mapping { .. } | Kind::Include => Ok(values.null()),
        }
    }

    /// A map's members in the order and with the values `walkAST` gives its
    /// container. `findNodeAtPath` looks for a key as it is written, and
    /// expands merge keys one level only (`getMappings`).
    fn members(&mut self, id: Id, inside: Option<&'a str>, outermost: bool) -> Result<Vec<Member<'a>>, ParseError> {
        let mappings = self.tree.take_mappings(id);
        let mut members: Vec<Option<Member<'a>>> = Vec::with_capacity(mappings.len());
        // For each member, whether its key is written in this map. A member
        // that only a merge key brought in is not.
        let mut written: Vec<bool> = Vec::with_capacity(mappings.len());
        let mut position: HashMap<Cow<'a, str>, usize> = HashMap::with_capacity(mappings.len());
        for mapping in mappings {
            let Kind::Mapping { key, value } = self.kind(mapping) else { continue };
            let Some(text) = scalar(&self.tree, self.texts, key).map(key_text) else { continue };
            if text == "<<" {
                let merged = match value {
                    Some(value) => self.merged(value, inside)?,
                    None => Vec::new(),
                };
                for mut member in merged {
                    member.found &= outermost;
                    // `Object.assign`: a new key goes last, a known one
                    // keeps its place.
                    match position.get(&member.key) {
                        // `written[i]` stays: a key that is written, then
                        // merged, then written again is there twice.
                        Some(&i) => members[i] = Some(member),
                        None => {
                            position.insert(member.key.clone(), members.len());
                            members.push(Some(member));
                            written.push(false);
                        }
                    }
                }
                continue;
            }
            // `pushKey`: a repeated key moves to the end.
            if let Some(i) = position.insert(text.clone(), members.len()) {
                if written[i] && self.repeated.is_none() {
                    self.repeated = Some((text.to_string(), self.node(key).start));
                }
                members[i] = None;
            }
            written.push(true);
            let found = scalar_text(&self.tree, self.texts, key).is_some_and(|(written, _)| written == text);
            members.push(Some(Member { key: text, mapping, inside, found }));
        }
        Ok(members.into_iter().flatten().collect())
    }

    /// `reduceMergeKeys`: the members a merge key brings in.
    fn merged(&mut self, value: Id, inside: Option<&'a str>) -> Result<Vec<Member<'a>>, ParseError> {
        if self.depth >= MAX_DEPTH {
            return Err(TOO_DEEP);
        }
        self.depth += 1;
        let members = match self.kind(value) {
            Kind::Map => self.members(value, inside, false)?,
            Kind::Alias { name, target } => match self.alias_target(value, name, target, inside) {
                Some(target) => self.merged(target, Some(name))?,
                None => Vec::new(),
            },
            Kind::Seq => {
                let items = self.tree.take_items(value);
                // The first map to have a key wins; its keys come first.
                let mut members: Vec<Member<'a>> = Vec::new();
                let mut seen = HashSet::new();
                for item in items.iter().flatten() {
                    members.extend(self.merged(*item, inside)?.into_iter().filter(|member| seen.insert(member.key.clone())));
                }
                members
            }
            _ => Vec::new(),
        };
        self.depth -= 1;
        self.merges += members.len() + 1;
        if self.merges > MAX_NODES { Err(TOO_MANY) } else { Ok(members) }
    }
}

/// The parser's diagnostics as Spectral reports them.
fn diagnostics(loaded: &Loaded, input: &str, text: &YamlText) -> Vec<LintResult> {
    let mut found = Vec::new();
    if let Some(root) = loaded.root {
        let texts = Texts { input, built: &loaded.texts };
        KeyChecks { tree: &loaded.tree, texts, text, found: &mut found }.visit(root);
    }
    found.extend(syntax_errors(loaded, text));
    // Stable, as `Array.prototype.sort` is.
    found.sort_by_key(|d| d.start.line);
    found
}

/// `getDiagnosticErrorMessage`, without the key it adds to duplicates.
fn capitalised(message: &str) -> String {
    match message.chars().next() {
        Some(first @ 'a'..='z') => format!("{}{}", first.to_ascii_uppercase(), &message[1..]),
        _ => message.to_string(),
    }
}

/// How the message for a key that is not a string starts.
const KEY_NOT_A_STRING: &str = "Mapping key must be a string scalar";

/// What `walkAST` reports about keys.
struct KeyChecks<'a> {
    tree: &'a Tree,
    texts: Texts<'a>,
    text: &'a YamlText,
    found: &'a mut Vec<LintResult>,
}

impl<'a> KeyChecks<'a> {
    fn kind(&self, id: Id) -> Kind<'a> {
        self.tree.kind(self.texts, id)
    }

    fn visit(&mut self, id: Id) {
        match self.kind(id) {
            Kind::Seq => self.tree.items(id).iter().flatten().for_each(|&item| self.visit(item)),
            Kind::Map => {
                let mappings = self.tree.mappings(id);
                let mut seen = HashSet::with_capacity(mappings.len());
                for &mapping in mappings {
                    let Kind::Mapping { key, value } = self.kind(mapping) else { continue };
                    let Some(value_of_key) = scalar(self.tree, self.texts, key) else {
                        self.report(key, KEY_NOT_A_STRING.into(), 1);
                        continue;
                    };
                    let written = scalar_text(self.tree, self.texts, key).map_or("", |(text, _)| text);
                    let type_name = match &value_of_key {
                        Scalar::Null if written.is_empty() => Some("object"),
                        Scalar::Null => Some("null"),
                        Scalar::Bool(_) => Some("boolean"),
                        Scalar::Number(_) => Some("number"),
                        Scalar::BigInt(_) => Some("bigint"),
                        Scalar::String(_) => None,
                    };
                    if let Some(type_name) = type_name {
                        self.report(key, format!("{KEY_NOT_A_STRING} rather than {type_name}"), 0);
                    }
                    let text = key_text(value_of_key);
                    if text != "<<" && !seen.insert(text) {
                        let path = self.path(key);
                        self.report(key, format!("Duplicate key: {}", path.last().map_or("", String::as_str)), 0);
                    }
                    if let Some(value) = value {
                        self.visit(value);
                    }
                }
            }
            _ => {}
        }
    }

    fn report(&mut self, key: Id, message: String, severity: u8) {
        let node = self.tree.node(key);
        let (start, end) = (self.text.position(node.start), self.text.position(node.end));
        let path = self.path(key);
        self.found.push(LintResult { code: "parser", file: 0, path, message, severity, start, end });
    }

    /// `buildJsonPath` for a mapping's key.
    fn path(&self, key: Id) -> Vec<String> {
        let mut path = Vec::new();
        let mut previous = key;
        let mut current = Some(key);
        while let Some(id) = current {
            match self.kind(id) {
                Kind::Scalar { text, .. } => path.push(text.to_string()),
                Kind::Mapping { key, .. } if key != previous => {
                    path.push(scalar_text(self.tree, self.texts, key).map_or(String::new(), |(text, _)| text.to_string()));
                }
                Kind::Seq => {
                    if let Some(index) = self.tree.items(id).iter().position(|item| *item == Some(previous)) {
                        path.push(index.to_string());
                    }
                }
                _ => {}
            }
            previous = id;
            current = self.tree.node(id).parent();
        }
        path.reverse();
        path
    }
}

/// `transformErrors`.
fn syntax_errors(loaded: &Loaded, text: &YamlText) -> Vec<LintResult> {
    let mut found: Vec<LintResult> = Vec::new();
    let mut unexpected_flow: Option<usize> = None;
    for error in &loaded.errors {
        let column = text.column(offset(error.position), offset(error.line_start));
        let line = error.line as u32;
        let end = if error.to_line_end { text.line_length(error.line) } else { column };
        let result = LintResult {
            code: "parser",
            file: 0,
            path: Vec::new(),
            message: capitalised(&error.reason),
            severity: u8::from(error.is_warning),
            start: Position { line, character: column },
            end: Position { line, character: end },
        };
        if error.reason == "missed comma between flow collection entries" {
            unexpected_flow = unexpected_flow.or(Some(found.len()));
        } else if let Some(i) = unexpected_flow.take() {
            found[i].end = result.end;
            found[i].message = "Invalid mixed usage of block and flow styles".into();
            found.truncate(i + 1);
        }
        found.push(result);
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::Places;

    fn parse(source: &str) -> Document {
        super::parse(source.to_string()).expect("a document")
    }

    /// The values as JSON text.
    fn values(source: &str) -> String {
        parse(source).source
    }

    fn messages(source: &str) -> Vec<String> {
        let doc = parse(source);
        let Places::Yaml(layout) = &doc.files[0].places else { panic!("a YAML document") };
        layout.diagnostics.iter().map(|d| format!("{}:{} {}", d.start.line, d.start.character, d.message)).collect()
    }

    fn range_at(source: &str, path: &[&str]) -> ((u32, i32), (u32, i32)) {
        let doc = parse(source);
        let path: Vec<String> = path.iter().map(|s| s.to_string()).collect();
        let (start, end) = doc.range(doc.closest(&path).1);
        ((start.line, start.character), (end.line, end.character))
    }

    /// Writes the JSON text that `parse` writes.
    struct Json;

    impl Values for Json {
        type Value = String;

        fn null(&mut self) -> String {
            "null".to_string()
        }

        fn boolean(&mut self, value: bool) -> String {
            value.to_string()
        }

        fn number(&mut self, text: &str) -> String {
            text.to_string()
        }

        fn string(&mut self, text: &str) -> String {
            let mut json = String::new();
            push_json_string(&mut json, text);
            json
        }

        fn array(&mut self, items: Vec<String>) -> String {
            format!("[{}]", items.join(","))
        }

        fn object(&mut self, members: Vec<(String, String)>) -> String {
            let members: Vec<String> = members.iter().map(|(key, value)| format!("{}:{value}", self.string(key))).collect();
            format!("{{{}}}", members.join(","))
        }
    }

    #[test]
    fn read_values_gives_the_values_of_parse() {
        let sources = [
            "",
            "a: 1\nb: [true, ~, 1.50, 0x1F, .inf, 'x', \"y\\n\"]\nc:\n  d: {e: f}\n  g:\n    - h\n    -\n",
            "base: &base\n  a: 1\n  b: 2\nuse:\n  <<: *base\n  b: 3\n  c: *base\nlist:\n  - <<: [*base, {z: 9}]\n",
            "a: &a\n  b: *a\n",
            "1: one\ntrue: yes\nnull: no\n12345678901234567890: big\nn: 12345678901234567890\n",
            "text: |\n  line one\n  line two\nfolded: >-\n  a\n  b\nempty:\n",
            "{\"json\": [1, {\"k\": null}], \"s\": \"\\u00e9\"}",
        ];
        for source in sources {
            assert_eq!(read_values(source.to_string(), &mut Json).unwrap(), values(source), "{source}");
        }
    }

    /// Every YAML fixture of the harness, when the folder is there.
    #[test]
    fn read_values_gives_the_values_of_parse_for_the_fixtures() {
        let Ok(folder) = std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/harness/fixtures")) else { return };
        let mut compared = 0;
        for entry in folder.flatten() {
            let path = entry.path();
            if !matches!(path.extension().and_then(|extension| extension.to_str()), Some("yaml" | "yml")) {
                continue;
            }
            let source = std::fs::read_to_string(&path).unwrap();
            // A fixture with a syntax error is one that `read_values` refuses.
            if let Ok(json) = read_values(source.clone(), &mut Json) {
                assert_eq!(json, values(&source), "{}", path.display());
                compared += 1;
            }
        }
        assert!(compared > 0);
    }

    #[test]
    fn read_values_reads_a_key_that_is_not_a_string() {
        let source = "responses:\n  200:\n    description: ok\n  true: x\n";
        assert_eq!(read_values(source.to_string(), &mut Json).unwrap(), r#"{"responses":{"200":{"description":"ok"},"true":"x"}}"#);
    }

    #[test]
    fn read_values_names_the_line_of_what_it_refuses() {
        let error = |source: &str| read_values(source.to_string(), &mut Json).unwrap_err();
        assert_eq!(error("a: 1\nb:\n  c: 2\n  c: 3\n"), "Duplicate key: c (line 4)");
        // Also with a merge key that brings the key between the two.
        assert_eq!(error("base: &base {a: 0}\nuse:\n  a: 1\n  <<: *base\n  a: 2\n"), "Duplicate key: a (line 5)");
        assert!(error("a: 1\nb: [1, 2\n").ends_with("(line 3)"), "{}", error("a: 1\nb: [1, 2\n"));
    }

    #[test]
    fn read_values_reads_a_key_that_a_merge_key_also_brings() {
        let source = "base: &base {a: 1, b: 2}\nuse:\n  <<: *base\n  a: 3\n";
        assert_eq!(read_values(source.to_string(), &mut Json).unwrap(), values(source));
    }

    #[test]
    fn read_values_refuses_a_document_with_a_syntax_error() {
        for source in ["a:\n  - 1\n b: 2\n", "a: [1, 2\n", "a: 1\na: 2\n", "{\"a\": [1, 2"] {
            assert!(read_values(source.to_string(), &mut Json).is_err(), "{source}");
        }
    }

    // Expected values throughout come from @stoplight/yaml 4.3.0.

    #[test]
    fn plain_scalars_have_the_types_of_the_core_schema() {
        assert_eq!(values("[0x1F, 0o17, 012, +5, 1e3, 1., ~, True, yes, 1_0, '1']"), r#"[31,15,12,5,1000,1,null,true,"yes","1_0","1"]"#);
        assert_eq!(values("[2020-01-01, 9007199254740993]"), r#"["2020-01-01",9007199254740992]"#);
    }

    #[test]
    fn block_scalars_fold_and_chomp() {
        assert_eq!(values("a: |\n  one\n  two\n\nb: >-\n  fold\n  me\n\n  para\n"), r#"{"a":"one\ntwo\n","b":"fold me\npara"}"#);
    }

    #[test]
    fn a_surrogate_pair_in_two_escapes_is_one_character() {
        // The trap: each escape is half of it. `~` stands for a backslash.
        assert_eq!(values(&"a: \"~ud83d~ude00 ~ud83d\"\n".replace('~', "\\")), "{\"a\":\"😀 \u{FFFD}\"}");
    }

    #[test]
    fn merge_keys_keep_the_place_of_a_key_but_not_its_value() {
        // The trap: a merge after a key overrides it, as `Object.assign` does.
        assert_eq!(values("b: &b {x: 1, y: 2}\nc:\n  x: 0\n  <<: *b\n"), r#"{"b":{"x":1,"y":2},"c":{"x":1,"y":2}}"#);
        assert_eq!(values("b: &b {x: 1}\nc: {<<: [*b, {x: 9, z: 3}], w: 4}\n"), r#"{"b":{"x":1},"c":{"x":1,"z":3,"w":4}}"#);
    }

    #[test]
    fn an_alias_to_a_node_around_it_ends_in_null() {
        assert_eq!(values("a: &a {x: *a}\n"), r#"{"a":{"x":{"x":null}}}"#);
    }

    #[test]
    fn aliases_that_multiply_the_document_are_refused() {
        // Ten aliases to the level below on each level: 10^10 values.
        let levels: String = (1..10).map(|i| format!("l{i}: &l{i} [{}]\n", format!("*l{} ,", i - 1).repeat(10))).collect();
        let error = super::parse(format!("l0: &l0 [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]\n{levels}")).expect_err("too large");
        assert_eq!(error.message, "too many values");
    }

    #[test]
    fn deep_nesting_is_refused_instead_of_overflowing_the_stack() {
        assert!(super::parse("[".repeat(100_000)).is_err());
        assert!(super::parse("- ".repeat(100_000)).is_err());
    }

    #[test]
    fn merge_keys_that_multiply_the_work_are_refused() {
        // The trap: each level has only one key, so the document stays small.
        let levels: String = (1..10).map(|i| format!("l{i}: &l{i} {{<<: [{}]}}\n", format!("*l{} ,", i - 1).repeat(10))).collect();
        assert!(super::parse(format!("l0: &l0 {{a: 1}}\n{levels}")).is_err());
        let chain: String = (1..100_000).map(|i| format!("l{i}: &l{i} {{<<: *l{}}}\n", i - 1)).collect();
        assert!(super::parse(format!("l0: &l0 {{a: 1}}\n{chain}")).is_err());
    }

    const NOWHERE: ((u32, i32), (u32, i32)) = ((0, 0), (0, 0));

    #[test]
    fn results_inside_an_alias_have_no_place_of_their_own() {
        let source = "x: &b\n  k: 1\ny:\n  m: *b\n";
        assert_eq!(range_at(source, &["x", "k"]), ((1, 5), (1, 6)));
        assert_eq!(range_at(source, &["y", "m"]), ((3, 4), (3, 7)));
        assert_eq!(range_at(source, &["y", "m", "k"]), NOWHERE);
    }

    #[test]
    fn merged_keys_are_reported_where_they_are_written() {
        assert_eq!(range_at("x: &b\n  k: 1\ny:\n  <<: *b\n", &["y", "k"]), ((1, 5), (1, 6)));
    }

    #[test]
    fn a_key_is_found_as_written_not_by_its_value() {
        // The trap: `1.0` is the key `1`, which the range lookup misses.
        assert_eq!(range_at("y:\n  1.0: {f: 1}\n  200: g\n", &["y", "1", "f"]), NOWHERE);
        assert_eq!(range_at("y:\n  1.0: {f: 1}\n  200: g\n", &["y", "200"]), ((2, 7), (2, 8)));
    }

    #[test]
    fn a_missing_value_is_reported_after_its_key() {
        assert_eq!(range_at("a:\nb: 1\n", &["a"]), ((0, 2), (0, 2)));
    }

    #[test]
    fn columns_are_utf16() {
        assert_eq!(range_at("é😀: {a: 1}\n", &["é😀", "a"]), ((0, 9), (0, 10)));
    }

    #[test]
    fn with_a_byte_order_mark_columns_are_one_less_after_the_first_line() {
        // The trap: positions are counted without the mark, line starts with it.
        assert_eq!(range_at("\u{FEFF}a: 1\nb: 2\n", &["b"]), ((1, 2), (1, 3)));
    }

    #[test]
    fn keys_that_are_not_strings_and_repeated_keys_are_reported() {
        assert_eq!(
            messages("a:\n  200: x\n  ~: y\na: z\n"),
            [
                "1:2 Mapping key must be a string scalar rather than number",
                "2:2 Mapping key must be a string scalar rather than null",
                "3:0 Duplicate key: a",
            ]
        );
    }

    #[test]
    fn reading_goes_on_after_an_error() {
        assert_eq!(values("x: {a: 1 b: 2}\ny: 3\n"), r#"{"x":{"a":"1 b","null":null},"y":3}"#);
        assert_eq!(values("a: 1\n b: 2\nc: 3\n"), r#"{"a":"1 b"}"#);
        assert_eq!(messages("a: [1,\n"), ["1:0 Unexpected end of the stream within a flow collection"]);
    }
}
