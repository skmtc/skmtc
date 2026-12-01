//! A port of the loader in `@stoplight/yaml-ast-parser` 0.0.50 (from js-yaml),
//! which Spectral parses every file with.
//!
//! It keeps that loader's order of work and its error recovery: an error is
//! recorded, the position moves towards the end of the line, and reading
//! goes on. So a broken document still gives the same tree, positions and
//! errors. Function names follow the original's.
//!
//! Positions are byte offsets. The original's are UTF-16 offsets; `super`
//! converts them when it reports one. Where the original would loop forever
//! or throw a `TypeError`, this returns `Fatal`.
//!
//! The original is Stoplight's fork of MuleSoft's yaml-ast-parser,
//! Copyright 2015 (c) MuleSoft, Inc., under the Apache License 2.0
//! (<http://www.apache.org/licenses/LICENSE-2.0>), itself a fork of js-yaml,
//! under the MIT License. This is a translation to Rust, changed as above.
//! See THIRD_PARTY_NOTICES.md.

use std::collections::{HashMap, HashSet};

use super::blocks::Blocks;

pub type Id = u32;

/// A scalar's value: the source text as written, or text built from pieces
/// of it.
#[derive(Debug, Clone)]
enum Text {
    Span(usize, usize),
    Built(String),
}

/// A node of the syntax tree. `Tree::mappings` has a map's members, and
/// `Tree::items` a sequence's items.
pub enum Kind<'a> {
    /// `plain` is set for text without quotes or block indicators, the only
    /// scalars that can be anything but a string.
    Scalar { text: &'a str, plain: bool },
    Mapping { key: Id, value: Option<Id> },
    Map,
    Seq,
    Alias { name: &'a str, target: Option<Id> },
    Include,
}

/// The text a tree was read from, and the texts built from pieces of it.
#[derive(Clone, Copy)]
pub struct Texts<'a> {
    pub input: &'a str,
    pub built: &'a Blocks<String>,
}

/// How a `Kind` is kept: a large document has hundreds of thousands. Lists
/// and built texts are indices into `Tree`.
#[derive(Clone, Copy, Debug)]
enum Packed {
    Span { plain: bool, start: u32, end: u32 },
    Built { plain: bool, text: u32 },
    Mapping { key: Id, value: Link },
    Map { list: u32 },
    Seq { list: u32 },
    Alias { name: u32, target: Link },
    Include,
}

/// An optional `Id` in four bytes.
#[derive(Clone, Copy, Debug)]
struct Link(u32);

impl Link {
    fn new(id: Option<Id>) -> Link {
        Link(id.unwrap_or(u32::MAX))
    }

    fn get(self) -> Option<Id> {
        (self.0 != u32::MAX).then_some(self.0)
    }
}

#[derive(Debug)]
pub struct Node {
    kind: Packed,
    /// -1 until something is read.
    pub start: i32,
    pub end: i32,
    parent: Link,
}

impl Node {
    pub fn parent(&self) -> Option<Id> {
        self.parent.get()
    }
}

#[derive(Debug, Default)]
pub struct Tree {
    nodes: Blocks<Node>,
    maps: Blocks<Vec<Id>>,
    seqs: Blocks<Vec<Option<Id>>>,
    /// How many nodes of each block are still needed, once the tree is being
    /// let go of.
    needed: Option<Vec<usize>>,
}

impl Tree {
    pub fn node(&self, id: Id) -> &Node {
        &self.nodes[id as usize]
    }

    pub fn kind<'a>(&self, texts: Texts<'a>, id: Id) -> Kind<'a> {
        match self.node(id).kind {
            Packed::Span { plain, start, end } => Kind::Scalar { text: &texts.input[start as usize..end as usize], plain },
            Packed::Built { plain, text } => Kind::Scalar { text: &texts.built[text as usize], plain },
            Packed::Mapping { key, value } => Kind::Mapping { key, value: value.get() },
            Packed::Map { .. } => Kind::Map,
            Packed::Seq { .. } => Kind::Seq,
            Packed::Alias { name, target } => Kind::Alias { name: &texts.built[name as usize], target: target.get() },
            Packed::Include => Kind::Include,
        }
    }

    /// A map's members.
    pub fn mappings(&self, id: Id) -> &[Id] {
        match self.node(id).kind {
            Packed::Map { list } => &self.maps[list as usize],
            _ => &[],
        }
    }

    /// A sequence's items.
    pub fn items(&self, id: Id) -> &[Option<Id>] {
        match self.node(id).kind {
            Packed::Seq { list } => &self.seqs[list as usize],
            _ => &[],
        }
    }

    /// `mappings` for the last time, if the tree is being let go of.
    pub fn take_mappings(&mut self, id: Id) -> Vec<Id> {
        match self.node(id).kind {
            Packed::Map { list } if self.needed.is_some() => std::mem::take(&mut self.maps[list as usize]),
            _ => self.mappings(id).to_vec(),
        }
    }

    /// `items` for the last time, if the tree is being let go of.
    pub fn take_items(&mut self, id: Id) -> Vec<Option<Id>> {
        match self.node(id).kind {
            Packed::Seq { list } if self.needed.is_some() => std::mem::take(&mut self.seqs[list as usize]),
            _ => self.items(id).to_vec(),
        }
    }

    /// From here on, nodes are let go of when they are `done`. A large
    /// document's tree takes twice the room of its text, and all it is for
    /// is to be read once from start to end.
    ///
    /// That is not so when a node is read again, as one with an alias is.
    /// Then the tree stays. It also stays if error recovery has left a node
    /// in two places.
    pub fn let_go(&mut self, root: Id) {
        self.needed = self.count_needed(root);
    }

    /// How many nodes of each block are under another, or the root. `None`
    /// unless each is in one place.
    fn count_needed(&self, root: Id) -> Option<Vec<usize>> {
        let mut is_placed = vec![false; self.nodes.len()];
        let mut needed = vec![0; self.nodes.block_count()];
        let mut place = |id: Id, parent: Option<Id>| {
            let is_first = !std::mem::replace(&mut is_placed[id as usize], true);
            needed[Blocks::<Node>::block_of(id as usize)] += 1;
            is_first && self.node(id).parent() == parent
        };
        let mut is_tree = place(root, None);
        for (id, node) in (0..).zip(self.nodes.iter()) {
            is_tree &= match node.kind {
                Packed::Mapping { key, value } => place(key, Some(id)) && value.get().is_none_or(|value| place(value, Some(id))),
                Packed::Map { list } => self.maps[list as usize].iter().all(|&mapping| place(mapping, Some(id))),
                Packed::Seq { list } => self.seqs[list as usize].iter().flatten().all(|&item| place(item, Some(id))),
                Packed::Alias { target, .. } => target.get().is_none(),
                Packed::Span { .. } | Packed::Built { .. } | Packed::Include => true,
            };
        }
        is_tree.then_some(needed)
    }

    /// A node that will not be read again.
    pub fn done(&mut self, id: Id) {
        let Some(needed) = &mut self.needed else { return };
        let block = Blocks::<Node>::block_of(id as usize);
        needed[block] -= 1;
        if needed[block] == 0 {
            self.nodes.let_go(block);
        }
    }

    fn add(&mut self, kind: Packed, start: isize, end: isize) -> Id {
        self.nodes.push(Node { kind, start: start as i32, end: end as i32, parent: Link::new(None) });
        self.nodes.len() as Id - 1
    }

    fn add_map(&mut self, start: isize, end: isize) -> Id {
        self.maps.push(Vec::new());
        self.add(Packed::Map { list: self.maps.len() as u32 - 1 }, start, end)
    }

    fn add_seq(&mut self, start: isize, end: isize) -> Id {
        self.seqs.push(Vec::new());
        self.add(Packed::Seq { list: self.seqs.len() as u32 - 1 }, start, end)
    }
}

#[derive(Debug)]
pub struct Error {
    pub reason: String,
    pub position: isize,
    pub line: usize,
    pub line_start: isize,
    pub is_warning: bool,
    pub to_line_end: bool,
}

/// The original would have thrown or never returned.
#[derive(Debug)]
pub struct Fatal(pub &'static str);

type Read<T> = Result<T, Fatal>;

#[derive(Debug)]
pub struct Loaded {
    pub tree: Tree,
    /// Texts built from pieces of the input.
    pub texts: Blocks<String>,
    /// `None` for an empty input.
    pub root: Option<Id>,
    pub errors: Vec<Error>,
    /// The names of nodes with an anchor.
    pub anchors: HashMap<Id, String>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Context {
    FlowIn,
    FlowOut,
    BlockIn,
    BlockOut,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Chomping {
    Clip,
    Strip,
    Keep,
}

#[derive(Clone)]
enum Tag {
    Named(String),
    /// The tag of a plain scalar, by its text (`implicit_tag`). It is rarely
    /// looked at, so it is worked out then.
    Implicit(Id),
}

/// Nesting beyond this is refused, as deep recursion would overflow the
/// stack.
const MAX_DEPTH: usize = 400;

/// Code points as the original sees them: ASCII is what its checks are
/// about, the bytes of other characters pass through. `END` is the NUL it
/// appends to its input.
const END: u8 = 0;

fn is_eol(c: u8) -> bool {
    c == b'\n' || c == b'\r'
}

fn is_white_space(c: u8) -> bool {
    c == b'\t' || c == b' '
}

fn is_ws_or_eol(c: u8) -> bool {
    is_white_space(c) || is_eol(c)
}

fn is_flow_indicator(c: u8) -> bool {
    matches!(c, b',' | b'[' | b']' | b'{' | b'}')
}

fn simple_escape(c: u8) -> Option<char> {
    Some(match c {
        b'0' => '\0',
        b'a' => '\u{7}',
        b'b' => '\u{8}',
        b't' | b'\t' => '\t',
        b'n' => '\n',
        b'v' => '\u{b}',
        b'f' => '\u{c}',
        b'r' => '\r',
        b'e' => '\u{1b}',
        b' ' => ' ',
        b'"' => '"',
        b'/' => '/',
        b'\\' => '\\',
        b'N' => '\u{85}',
        b'_' => '\u{a0}',
        b'L' => '\u{2028}',
        b'P' => '\u{2029}',
        _ => return None,
    })
}

/// `PATTERN_NON_PRINTABLE`, for text without lone surrogates.
fn has_non_printable(text: &str) -> bool {
    text.chars().any(|c| matches!(c, '\0'..='\u{8}' | '\u{b}' | '\u{c}' | '\u{e}'..='\u{1f}' | '\u{7f}'..='\u{84}' | '\u{86}'..='\u{9f}' | '\u{fffe}' | '\u{ffff}'))
}

/// `PATTERN_TAG_HANDLE`.
fn is_tag_handle(handle: &str) -> bool {
    match handle {
        "!" | "!!" => true,
        _ => handle.strip_prefix('!').and_then(|h| h.strip_suffix('!')).is_some_and(|h| !h.is_empty() && h.bytes().all(|b| b.is_ascii_alphabetic() || b == b'-')),
    }
}

/// `PATTERN_TAG_URI`.
fn is_tag_uri(uri: &str) -> bool {
    let mut chars = uri.chars();
    // The first character is `!` or any character but a flow indicator.
    match chars.next() {
        None | Some(',' | '[' | ']' | '{' | '}') => return false,
        Some(_) => {}
    }
    while let Some(c) = chars.next() {
        let ok = match c {
            '%' => chars.next().is_some_and(|h| h.is_ascii_hexdigit()) && chars.next().is_some_and(|h| h.is_ascii_hexdigit()),
            _ => c.is_ascii_alphanumeric() || "-#;/?:@&=+$,_.!~*'()[]".contains(c),
        };
        if !ok {
            return false;
        }
    }
    true
}

/// The node kind each known tag is for, by its part after
/// `tag:yaml.org,2002:`.
fn tag_kind(tag: &str) -> Option<&'static str> {
    Some(match tag.strip_prefix("tag:yaml.org,2002:")? {
        "str" | "null" | "bool" | "int" | "float" | "timestamp" | "merge" | "binary" | "js/undefined" | "js/regexp" => "scalar",
        "seq" | "omap" | "pairs" => "sequence",
        "map" | "set" => "mapping",
        _ => return None,
    })
}

/// `resolveYamlInteger`.
fn is_yaml_integer(data: &str) -> bool {
    let bytes = data.as_bytes();
    let at = |i: usize| bytes.get(i).copied();
    let mut index = usize::from(matches!(at(0), Some(b'-' | b'+')));
    let all = |from: usize, is_digit: fn(&u8) -> bool| {
        let digits: Vec<u8> = bytes[from..].iter().copied().filter(|b| *b != b'_').collect();
        (!digits.is_empty(), digits.iter().all(is_digit))
    };
    if at(index) == Some(b'0') {
        index += 1;
        match at(index) {
            None => return true,
            Some(b'b') => return all(index + 1, |b| matches!(b, b'0' | b'1')) == (true, true),
            Some(b'x') => return all(index + 1, u8::is_ascii_hexdigit) == (true, true),
            Some(_) if all(index, |b| matches!(b, b'0'..=b'7')) == (true, true) => return true,
            Some(_) => {
                // The original goes on from the first digit that is not
                // octal.
                index = (index..bytes.len()).find(|&i| !matches!(bytes[i], b'_' | b'0'..=b'7')).unwrap_or(bytes.len());
            }
        }
    }
    let (number, sexagesimal) = data[index..].split_at(data[index..].find(':').unwrap_or(data.len() - index));
    let digits: Vec<u8> = number.bytes().filter(|b| *b != b'_').collect();
    if digits.is_empty() || !digits.iter().all(u8::is_ascii_digit) {
        return false;
    }
    sexagesimal.split(':').skip(1).all(|part| match part.as_bytes() {
        [one] => one.is_ascii_digit(),
        [tens, one] => matches!(tens, b'0'..=b'5') && one.is_ascii_digit(),
        _ => false,
    })
}

/// The tag js-yaml's default schema gives a plain scalar.
fn implicit_tag(text: &str) -> Option<&'static str> {
    const FLOAT: &str = r"^(?:[-+]?(?:[0-9][0-9_]*)(?:\.[0-9_]*)?(?:[eE][-+]?[0-9]+)?|\.[0-9_]+(?:[eE][-+]?[0-9]+)?|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$";
    const TIMESTAMP: &str = r"^([0-9][0-9][0-9][0-9])-([0-9][0-9]?)-([0-9][0-9]?)(?:(?:[Tt]|[ \t]+)([0-9][0-9]?):([0-9][0-9]):([0-9][0-9])(?:\.([0-9]*))?(?:[ \t]*(Z|([-+])([0-9][0-9]?)(?::([0-9][0-9]))?))?)?$";
    let matches = |pattern: &str| regress::Regex::new(pattern).is_ok_and(|r| r.find(text).is_some());
    Some(match text {
        "~" | "null" | "Null" | "NULL" => "tag:yaml.org,2002:null",
        "true" | "True" | "TRUE" | "false" | "False" | "FALSE" => "tag:yaml.org,2002:bool",
        _ if is_yaml_integer(text) => "tag:yaml.org,2002:int",
        _ if matches(FLOAT) => "tag:yaml.org,2002:float",
        _ if matches(TIMESTAMP) => "tag:yaml.org,2002:timestamp",
        "<<" => "tag:yaml.org,2002:merge",
        _ => return None,
    })
}

/// A scalar's value while it is read. Escapes write UTF-16 code units, so a
/// surrogate pair can come in two parts.
#[derive(Default)]
struct Builder {
    text: Option<Text>,
    high: Option<u16>,
}

impl Builder {
    fn push_span(&mut self, input: &str, start: usize, end: usize) {
        if start == end {
            return;
        }
        self.flush_into(input);
        match &mut self.text {
            None => self.text = Some(Text::Span(start, end)),
            Some(Text::Span(s, e)) if *e == start => self.text = Some(Text::Span(*s, end)),
            Some(_) => self.built(input).push_str(&input[start..end]),
        }
    }

    fn push(&mut self, input: &str, c: char) {
        self.flush_into(input);
        self.built(input).push(c);
    }

    fn push_unit(&mut self, input: &str, unit: u16) {
        match (self.high.take(), unit) {
            (Some(high), 0xDC00..=0xDFFF) => {
                let code = 0x10000 + ((u32::from(high) - 0xD800) << 10) + (u32::from(unit) - 0xDC00);
                self.built(input).push(char::from_u32(code).unwrap_or('\u{FFFD}'));
                return;
            }
            (Some(_), _) => self.built(input).push('\u{FFFD}'),
            (None, _) => {}
        }
        match unit {
            0xD800..=0xDBFF => self.high = Some(unit),
            _ => self.built(input).push(char::from_u32(u32::from(unit)).unwrap_or('\u{FFFD}')),
        }
    }

    fn repeat(&mut self, input: &str, c: char, count: usize) {
        for _ in 0..count {
            self.push(input, c);
        }
    }

    /// A high surrogate nothing followed.
    fn flush_into(&mut self, input: &str) {
        if self.high.take().is_some() {
            self.built(input).push('\u{FFFD}');
        }
    }

    fn built(&mut self, input: &str) -> &mut String {
        if !matches!(self.text, Some(Text::Built(_))) {
            let so_far = match &self.text {
                Some(Text::Span(s, e)) => input[*s..*e].to_string(),
                _ => String::new(),
            };
            self.text = Some(Text::Built(so_far));
        }
        match &mut self.text {
            Some(Text::Built(s)) => s,
            _ => unreachable!("set above"),
        }
    }

    fn finish(mut self, input: &str) -> Text {
        self.flush_into(input);
        self.text.unwrap_or(Text::Span(0, 0))
    }
}

struct State<'a> {
    input: &'a str,
    bytes: &'a [u8],
    length: isize,
    position: isize,
    line: usize,
    line_start: isize,
    line_indent: isize,
    tag_map: HashMap<String, String>,
    anchor_map: HashMap<String, Id>,
    /// Starts of the lines read so far, for `position_to_line`.
    lines: Blocks<(isize, usize)>,
    tag: Option<Tag>,
    anchor: Option<String>,
    kind: Option<&'static str>,
    result: Option<Id>,
    tree: Tree,
    texts: Blocks<String>,
    anchors: HashMap<Id, String>,
    errors: Vec<Error>,
    seen_errors: HashSet<(String, isize, usize, isize)>,
    documents: Vec<Id>,
    depth: usize,
    /// Work left before this is taken for an endless loop.
    steps: usize,
}

impl<'a> State<'a> {
    fn new(input: &'a str) -> State<'a> {
        State {
            input,
            bytes: input.as_bytes(),
            length: input.len() as isize,
            position: 0,
            line: 0,
            line_start: 0,
            line_indent: 0,
            tag_map: HashMap::new(),
            anchor_map: HashMap::new(),
            lines: Blocks::default(),
            tag: None,
            anchor: None,
            kind: None,
            result: None,
            tree: Tree::default(),
            texts: Blocks::default(),
            anchors: HashMap::new(),
            errors: Vec::new(),
            seen_errors: HashSet::new(),
            documents: Vec::new(),
            depth: 0,
            steps: 64 * input.len() + 100_000,
        }
    }

    /// `input.charCodeAt(position)`.
    fn at(&self, position: isize) -> u8 {
        match usize::try_from(position) {
            Ok(p) if p < self.bytes.len() => self.bytes[p],
            // Before the start nothing matches; any non-special byte will do.
            Err(_) => 0xFF,
            _ => END,
        }
    }

    fn current(&self) -> u8 {
        self.at(self.position)
    }

    fn advance(&mut self) -> u8 {
        self.position += 1;
        self.current()
    }

    fn step(&mut self) -> Read<()> {
        self.steps = self.steps.checked_sub(1).ok_or(Fatal("the document never ends"))?;
        Ok(())
    }

    /// The character boundary at or before `position`.
    fn boundary(&self, position: isize) -> usize {
        let mut p = usize::try_from(position).unwrap_or(0).min(self.bytes.len());
        while !self.input.is_char_boundary(p) {
            p -= 1;
        }
        p
    }

    /// The position after the character at `position`.
    fn after_char(&self, position: isize) -> isize {
        let mut p = position + 1;
        while usize::try_from(p).is_ok_and(|p| p < self.bytes.len() && !self.input.is_char_boundary(p)) {
            p += 1;
        }
        p
    }

    /// `input.slice(start, end)`, without the NUL.
    fn slice(&self, start: isize, end: isize) -> &'a str {
        let (s, e) = (self.boundary(start), self.boundary(end));
        if s <= e { &self.input[s..e] } else { "" }
    }

    fn node(&mut self, id: Id) -> &mut Node {
        &mut self.tree.nodes[id as usize]
    }

    fn kind_of(&self, id: Id) -> Kind<'_> {
        self.tree.kind(Texts { input: self.input, built: &self.texts }, id)
    }

    fn add_text(&mut self, text: String) -> u32 {
        self.texts.push(text);
        self.texts.len() as u32 - 1
    }

    fn set_end(&mut self, id: Id, position: isize) {
        self.node(id).end = position as i32;
    }

    fn set_start(&mut self, id: Id, position: isize) {
        self.node(id).start = position as i32;
    }

    fn set_parent(&mut self, id: Id, parent: Id) {
        self.node(id).parent = Link::new(Some(parent));
    }

    fn set_anchor(&mut self, name: &str, id: Id) {
        self.anchor_map.insert(name.to_string(), id);
        self.anchors.insert(id, name.to_string());
    }

    fn error_here(&self, reason: String, is_warning: bool) -> Error {
        Error { reason, position: self.position, line: self.line, line_start: self.line_start, is_warning, to_line_end: false }
    }

    /// Records an error once and moves to the end of the line.
    fn throw_error(&mut self, reason: impl Into<String>) {
        let reason = reason.into();
        if !self.seen_errors.insert((reason.clone(), self.position, self.line, self.line_start)) {
            return;
        }
        let error = self.error_here(reason, false);
        self.errors.push(error);
        let from = self.position;
        loop {
            // The original's input ends with a NUL, so its last index is
            // `length`.
            if self.position >= self.length {
                return;
            }
            if is_eol(self.current()) {
                let back = self.position - 1;
                let back = if back >= 0 { self.boundary(back) as isize } else { back };
                // One character back, unless the error was raised there.
                self.position = if back == from { self.position } else { back };
                return;
            }
            self.position += 1;
        }
    }

    /// `throwErrorFromPosition`, for an unknown tag.
    fn throw_error_from(&mut self, position: isize, reason: String) {
        let (start, line) = self.lines.iter().take_while(|(start, _)| *start <= position).last().copied().unwrap_or((0, 0));
        self.errors.push(Error { reason, position, line, line_start: start, is_warning: false, to_line_end: true });
    }

    fn read_line_break(&mut self) {
        match self.current() {
            b'\n' => self.position += 1,
            b'\r' => {
                if self.advance() == b'\n' {
                    self.position += 1;
                }
            }
            _ => self.throw_error("a line break is expected"),
        }
        self.line += 1;
        self.line_start = self.position;
        self.lines.push((self.line_start, self.line));
    }

    fn read_comment(&mut self) {
        loop {
            let c = self.advance();
            if c == END || is_eol(c) {
                return;
            }
        }
    }

    fn skip_separation_space(&mut self, allow_comments: bool) -> usize {
        let mut line_breaks = 0;
        let mut ch = self.current();
        while ch != END {
            while is_white_space(ch) {
                if ch == b'\t' {
                    let error = self.error_here("Using tabs can lead to unpredictable results".into(), true);
                    self.errors.push(error);
                }
                ch = self.advance();
            }
            if allow_comments && ch == b'#' {
                self.read_comment();
                ch = self.current();
            }
            if !is_eol(ch) {
                break;
            }
            self.read_line_break();
            ch = self.current();
            line_breaks += 1;
            self.line_indent = 0;
            while ch == b' ' {
                self.line_indent += 1;
                ch = self.advance();
            }
        }
        line_breaks
    }

    fn test_document_separator(&self) -> bool {
        let ch = self.current();
        if (ch == b'-' || ch == b'.') && self.at(self.position + 1) == ch && self.at(self.position + 2) == ch {
            let after = self.at(self.position + 3);
            return after == END || is_ws_or_eol(after);
        }
        false
    }

    /// `captureSegment`: appends input to the scalar being read.
    fn capture_segment(&mut self, scalar: Id, text: &mut Builder, start: isize, end: isize, check_json: bool) {
        if self.node(scalar).start == -1 {
            self.set_start(scalar, start);
        }
        if start > end {
            return;
        }
        let segment = self.slice(start, end);
        if check_json {
            // One error per bad character, as each is checked after the
            // position has moved.
            for _ in segment.bytes().filter(|&b| b != b'\t' && b < 0x20) {
                self.throw_error("expected valid JSON character");
            }
        } else if has_non_printable(segment) {
            self.throw_error("the stream contains non-printable characters");
        }
        text.push_span(self.input, self.boundary(start), self.boundary(end));
        self.set_end(scalar, end);
    }

    fn write_folded_lines(&self, text: &mut Builder, count: usize) {
        match count {
            0 => {}
            1 => text.push(self.input, ' '),
            _ => text.repeat(self.input, '\n', count - 1),
        }
    }

    fn new_scalar(&mut self, plain: bool) -> Id {
        self.tree.add(Packed::Span { plain, start: 0, end: 0 }, -1, -1)
    }

    fn finish_scalar(&mut self, scalar: Id, text: Builder) {
        let Packed::Span { plain, .. } = self.node(scalar).kind else { return };
        self.node(scalar).kind = match text.finish(self.input) {
            Text::Span(start, end) => Packed::Span { plain, start: start as u32, end: end as u32 },
            Text::Built(text) => Packed::Built { plain, text: self.add_text(text) },
        };
    }

    fn read_plain_scalar(&mut self, node_indent: isize, within_flow: bool) -> Read<bool> {
        let (saved_kind, saved_result) = (self.kind, self.result);
        let scalar = self.new_scalar(true);
        self.result = Some(scalar);
        let mut ch = self.current();
        if is_ws_or_eol(ch) || is_flow_indicator(ch) || matches!(ch, b'#' | b'&' | b'*' | b'!' | b'|' | b'>' | b'\'' | b'"' | b'%' | b'@' | b'`') {
            return Ok(false);
        }
        if ch == b'?' || ch == b'-' {
            let following = self.at(self.position + 1);
            if is_ws_or_eol(following) || (within_flow && is_flow_indicator(following)) {
                return Ok(false);
            }
        }
        self.kind = Some("scalar");
        let mut text = Builder::default();
        let mut capture_start = self.position;
        let mut capture_end = self.position;
        let mut pending = false;
        let mut pending_line = 0;
        while ch != END {
            self.step()?;
            if ch == b':' {
                let following = self.at(self.position + 1);
                if is_ws_or_eol(following) || (within_flow && is_flow_indicator(following)) {
                    break;
                }
            } else if ch == b'#' {
                if is_ws_or_eol(self.at(self.position - 1)) {
                    break;
                }
            } else if (self.position == self.line_start && self.test_document_separator()) || (within_flow && is_flow_indicator(ch)) {
                break;
            } else if is_eol(ch) {
                let saved = (self.line, self.line_start, self.line_indent);
                self.skip_separation_space(false);
                if self.line_indent >= node_indent {
                    pending = true;
                    pending_line = saved.0;
                    ch = self.current();
                    continue;
                }
                self.position = capture_end;
                (self.line, self.line_start, self.line_indent) = saved;
                break;
            }
            if pending {
                self.capture_segment(scalar, &mut text, capture_start, capture_end, false);
                self.write_folded_lines(&mut text, self.line.saturating_sub(pending_line));
                capture_start = self.position;
                capture_end = self.position;
                pending = false;
            }
            if !is_white_space(ch) {
                capture_end = self.position + 1;
            }
            ch = self.advance();
            // Past the NUL the original appends.
            if self.position > self.length {
                self.finish_scalar(scalar, text);
                return Ok(false);
            }
        }
        self.capture_segment(scalar, &mut text, capture_start, capture_end, false);
        self.finish_scalar(scalar, text);
        if self.node(scalar).start != -1 {
            return Ok(true);
        }
        self.kind = saved_kind;
        self.result = saved_result;
        Ok(false)
    }

    fn read_single_quoted_scalar(&mut self) -> Read<bool> {
        if self.current() != b'\'' {
            return Ok(false);
        }
        let scalar = self.new_scalar(false);
        self.kind = Some("scalar");
        self.result = Some(scalar);
        self.set_start(scalar, self.position);
        self.position += 1;
        let mut text = Builder::default();
        let mut capture_start = self.position;
        let mut capture_end = self.position;
        loop {
            self.step()?;
            let ch = self.current();
            if ch == END {
                break;
            }
            if ch == b'\'' {
                self.capture_segment(scalar, &mut text, capture_start, self.position, true);
                let next = self.advance();
                self.set_end(scalar, self.position);
                if next != b'\'' {
                    self.finish_scalar(scalar, text);
                    return Ok(true);
                }
                capture_start = self.position;
                capture_end = self.position;
                self.position += 1;
            } else if is_eol(ch) {
                self.capture_segment(scalar, &mut text, capture_start, capture_end, true);
                let breaks = self.skip_separation_space(false);
                self.write_folded_lines(&mut text, breaks);
                capture_start = self.position;
                capture_end = self.position;
            } else if self.position == self.line_start && self.test_document_separator() {
                self.throw_error("unexpected end of the document within a single quoted scalar");
            } else {
                self.position += 1;
                capture_end = self.position;
                self.set_end(scalar, self.position);
            }
        }
        self.finish_scalar(scalar, text);
        self.throw_error("unexpected end of the stream within a single quoted scalar");
        Ok(false)
    }

    fn read_double_quoted_scalar(&mut self) -> Read<bool> {
        if self.current() != b'"' {
            return Ok(false);
        }
        self.kind = Some("scalar");
        let scalar = self.new_scalar(false);
        self.result = Some(scalar);
        self.set_start(scalar, self.position);
        self.position += 1;
        let mut text = Builder::default();
        let mut capture_start = self.position;
        let mut capture_end = self.position;
        loop {
            self.step()?;
            let mut ch = self.current();
            if ch == END {
                break;
            }
            if ch == b'"' {
                self.capture_segment(scalar, &mut text, capture_start, self.position, true);
                self.position += 1;
                self.set_end(scalar, self.position);
                self.finish_scalar(scalar, text);
                return Ok(true);
            } else if ch == b'\\' {
                self.capture_segment(scalar, &mut text, capture_start, self.position, true);
                ch = self.advance();
                if is_eol(ch) {
                    self.skip_separation_space(false);
                } else if let Some(c) = simple_escape(ch) {
                    text.push(self.input, c);
                    self.position += 1;
                } else if let Some(length) = match ch {
                    b'x' => Some(2),
                    b'u' => Some(4),
                    b'U' => Some(8),
                    _ => None,
                } {
                    let mut code: u32 = 0;
                    for _ in 0..length {
                        match char::from(self.advance()).to_digit(16) {
                            Some(digit) => code = (code << 4).wrapping_add(digit),
                            None => self.throw_error("expected hexadecimal character"),
                        }
                    }
                    match u16::try_from(code) {
                        Ok(unit) => text.push_unit(self.input, unit),
                        Err(_) => text.push(self.input, char::from_u32(code).unwrap_or('\u{FFFD}')),
                    }
                    self.position += 1;
                } else {
                    self.throw_error("unknown escape sequence");
                }
                capture_start = self.position;
                capture_end = self.position;
            } else if is_eol(ch) {
                self.capture_segment(scalar, &mut text, capture_start, capture_end, true);
                let breaks = self.skip_separation_space(false);
                self.write_folded_lines(&mut text, breaks);
                capture_start = self.position;
                capture_end = self.position;
            } else if self.position == self.line_start && self.test_document_separator() {
                self.throw_error("unexpected end of the document within a double quoted scalar");
            } else {
                self.position += 1;
                capture_end = self.position;
            }
        }
        self.finish_scalar(scalar, text);
        self.throw_error("unexpected end of the stream within a double quoted scalar");
        Ok(false)
    }

    fn read_flow_collection(&mut self, node_indent: isize) -> Read<bool> {
        let saved_tag = self.tag.clone();
        let saved_anchor = self.anchor.clone();
        let (terminator, is_mapping) = match self.current() {
            b'[' => (b']', false),
            b'{' => (b'}', true),
            _ => return Ok(false),
        };
        let result = match is_mapping {
            true => self.tree.add_map(self.position, -1),
            false => self.tree.add_seq(self.position, -1),
        };
        if let Some(anchor) = &saved_anchor {
            self.set_anchor(anchor, result);
        }
        let mut read_next = true;
        let mut ch = self.advance();
        while ch != END {
            self.step()?;
            self.skip_separation_space(true);
            ch = self.current();
            if ch == terminator {
                self.position += 1;
                self.tag = saved_tag;
                self.anchor = saved_anchor;
                self.kind = Some(if is_mapping { "mapping" } else { "sequence" });
                self.result = Some(result);
                self.set_end(result, self.position);
                return Ok(true);
            } else if !read_next {
                let p = self.position;
                self.throw_error("missed comma between flow collection entries");
                self.position = self.after_char(p);
            }
            let mut is_pair = false;
            let mut is_explicit_pair = false;
            if ch == b'?' && is_ws_or_eol(self.at(self.position + 1)) {
                is_pair = true;
                is_explicit_pair = true;
                self.position += 1;
                self.skip_separation_space(true);
            }
            let line = self.line;
            self.compose_node(node_indent, Context::FlowIn, false, true)?;
            let key = self.result;
            let mut value = None;
            self.skip_separation_space(true);
            ch = self.current();
            if (is_explicit_pair || self.line == line) && ch == b':' {
                is_pair = true;
                self.position += 1;
                self.skip_separation_space(true);
                self.compose_node(node_indent, Context::FlowIn, false, true)?;
                value = self.result;
            }
            if is_mapping {
                self.store_mapping_pair(result, key, value);
            } else if is_pair {
                // A map of one pair; the original throws without its nodes.
                let (Some(k), Some(v)) = (key, value) else { return Err(Fatal("a flow pair without a key or value")) };
                let (start, end) = (self.node(k).start as isize, self.node(v).end as isize);
                let map = self.tree.add_map(start, end);
                self.store_mapping_pair(map, key, value);
                self.set_parent(map, result);
                self.push_item(result, Some(map));
            } else {
                if let Some(key) = key {
                    self.set_parent(key, result);
                }
                self.push_item(result, key);
            }
            self.set_end(result, self.position + 1);
            self.skip_separation_space(true);
            ch = self.current();
            if ch == b',' {
                read_next = true;
                ch = self.advance();
            } else {
                read_next = false;
            }
        }
        self.throw_error("unexpected end of the stream within a flow collection");
        Ok(false)
    }

    fn push_item(&mut self, seq: Id, item: Option<Id>) {
        if let Packed::Seq { list } = self.node(seq).kind {
            self.tree.seqs[list as usize].push(item);
        }
    }

    fn store_mapping_pair(&mut self, map: Id, key: Option<Id>, value: Option<Id>) {
        let Some(key) = key else { return };
        let (key_start, key_end) = (self.node(key).start, self.node(key).end);
        let end = value.map_or(key_end + 1, |v| self.node(v).end);
        let mapping = self.tree.add(Packed::Mapping { key, value: Link::new(value) }, key_start as isize, end as isize);
        self.set_parent(mapping, map);
        self.set_parent(key, mapping);
        if let Some(value) = value {
            self.set_parent(value, mapping);
        }
        if let Packed::Map { list } = self.node(map).kind {
            self.tree.maps[list as usize].push(mapping);
        }
        self.node(map).end = end;
    }

    fn read_block_scalar(&mut self, node_indent: isize) -> Read<bool> {
        let folding = match self.current() {
            b'|' => false,
            b'>' => true,
            _ => return Ok(false),
        };
        let scalar = self.new_scalar(false);
        self.kind = Some("scalar");
        self.result = Some(scalar);
        self.set_start(scalar, self.position);
        let mut text = Builder::default();
        let mut chomping = Chomping::Clip;
        let mut detected_indent = false;
        let mut text_indent = node_indent;
        let mut empty_lines = 0;
        let mut at_more_indented = false;
        let mut ch = self.current();
        while ch != END {
            self.step()?;
            ch = self.advance();
            match ch {
                b'+' | b'-' => match chomping {
                    Chomping::Clip => chomping = if ch == b'+' { Chomping::Keep } else { Chomping::Strip },
                    _ => self.throw_error("repeat of a chomping mode identifier"),
                },
                b'0' => self.throw_error("bad explicit indentation width of a block scalar; it cannot be less than one"),
                b'1'..=b'9' if !detected_indent => {
                    text_indent = node_indent + isize::from(ch - b'0') - 1;
                    detected_indent = true;
                }
                b'1'..=b'9' => self.throw_error("repeat of an indentation width identifier"),
                _ => break,
            }
        }
        if is_white_space(ch) {
            loop {
                ch = self.advance();
                if !is_white_space(ch) {
                    break;
                }
            }
            if ch == b'#' {
                self.read_comment();
                ch = self.current();
            }
        }
        while ch != END {
            self.step()?;
            self.read_line_break();
            self.line_indent = 0;
            ch = self.current();
            while (!detected_indent || self.line_indent < text_indent) && ch == b' ' {
                self.line_indent += 1;
                ch = self.advance();
            }
            if !detected_indent && self.line_indent > text_indent {
                text_indent = self.line_indent;
            }
            if is_eol(ch) {
                empty_lines += 1;
                continue;
            }
            if self.line_indent < text_indent {
                match chomping {
                    Chomping::Keep => text.repeat(self.input, '\n', empty_lines),
                    Chomping::Clip if detected_indent => text.push(self.input, '\n'),
                    _ => {}
                }
                break;
            }
            if folding {
                if is_white_space(ch) {
                    at_more_indented = true;
                    text.repeat(self.input, '\n', empty_lines + 1);
                } else if at_more_indented {
                    at_more_indented = false;
                    text.repeat(self.input, '\n', empty_lines + 1);
                } else if empty_lines == 0 {
                    if detected_indent {
                        text.push(self.input, ' ');
                    }
                } else {
                    text.repeat(self.input, '\n', empty_lines);
                }
            } else if detected_indent {
                text.repeat(self.input, '\n', empty_lines + 1);
            }
            detected_indent = true;
            empty_lines = 0;
            let capture_start = self.position;
            while !is_eol(ch) && ch != END {
                ch = self.advance();
            }
            self.capture_segment(scalar, &mut text, capture_start, self.position, false);
        }
        self.finish_scalar(scalar, text);
        // The last character that is not white space, or the line break
        // after it.
        let mut i = self.position - 1;
        while is_white_space(self.at(i)) {
            i -= 1;
        }
        self.set_end(scalar, i);
        Ok(true)
    }

    fn read_block_sequence(&mut self, node_indent: isize) -> Read<bool> {
        let saved_tag = self.tag.clone();
        let saved_anchor = self.anchor.clone();
        // Not added to the tree unless an entry is found.
        if self.current() != b'-' && saved_anchor.is_none() {
            return Ok(false);
        }
        let result = self.tree.add_seq(self.position, -1);
        if let Some(anchor) = &saved_anchor {
            self.set_anchor(anchor, result);
        }
        let mut detected = false;
        let mut ch = self.current();
        while ch != END {
            self.step()?;
            if ch != b'-' || !is_ws_or_eol(self.at(self.position + 1)) {
                break;
            }
            detected = true;
            self.position += 1;
            if self.skip_separation_space(true) > 0 && self.line_indent <= node_indent {
                self.push_item(result, None);
                ch = self.current();
                continue;
            }
            let line = self.line;
            self.compose_node(node_indent, Context::BlockIn, false, true)?;
            if let Some(item) = self.result {
                self.set_parent(item, result);
                self.push_item(result, Some(item));
            }
            self.skip_separation_space(true);
            ch = self.current();
            if (self.line == line || self.line_indent > node_indent) && ch != END {
                self.throw_error("bad indentation of a sequence entry");
            } else if self.line_indent < node_indent {
                break;
            }
        }
        self.set_end(result, self.position);
        if detected {
            self.tag = saved_tag;
            self.anchor = saved_anchor;
            self.kind = Some("sequence");
            self.result = Some(result);
        }
        Ok(detected)
    }

    fn read_block_mapping(&mut self, node_indent: isize, flow_indent: isize) -> Read<bool> {
        let saved_tag = self.tag.clone();
        let saved_anchor = self.anchor.clone();
        let result = self.tree.add_map(self.position, -1);
        if let Some(anchor) = &saved_anchor {
            self.set_anchor(anchor, result);
        }
        let mut key: Option<Id> = None;
        let mut value: Option<Id> = None;
        let mut at_explicit_key = false;
        let mut allow_compact = false;
        let mut detected = false;
        let mut ch = self.current();
        while ch != END {
            self.step()?;
            let following = self.at(self.position + 1);
            let line = self.line;
            if (ch == b'?' || ch == b':') && is_ws_or_eol(following) {
                if ch == b'?' {
                    if at_explicit_key {
                        self.store_mapping_pair(result, key, None);
                        key = None;
                        value = None;
                    }
                    detected = true;
                    at_explicit_key = true;
                    allow_compact = true;
                } else if at_explicit_key {
                    at_explicit_key = false;
                    allow_compact = true;
                } else {
                    self.throw_error("incomplete explicit mapping pair; a key node is missed");
                }
                self.position += 1;
                ch = following;
            } else if self.compose_node(flow_indent, Context::FlowOut, false, true)? {
                if self.line == line {
                    ch = self.current();
                    while is_white_space(ch) {
                        ch = self.advance();
                    }
                    if ch == b':' {
                        ch = self.advance();
                        if !is_ws_or_eol(ch) {
                            self.throw_error("a whitespace character is expected after the key-value separator within a block mapping");
                        }
                        if at_explicit_key {
                            self.store_mapping_pair(result, key, None);
                            value = None;
                        }
                        detected = true;
                        at_explicit_key = false;
                        allow_compact = false;
                        key = self.result;
                    } else if self.position == self.line_start && self.test_document_separator() {
                        break;
                    } else if detected {
                        self.throw_error("can not read an implicit mapping pair; a colon is missed");
                    } else {
                        self.tag = saved_tag;
                        self.anchor = saved_anchor;
                        return Ok(true);
                    }
                } else if detected {
                    self.throw_error("can not read a block mapping entry; a multiline key may not be an implicit key");
                    while self.position > 0 {
                        self.position -= 1;
                        ch = self.current();
                        if is_eol(ch) {
                            self.position += 1;
                            break;
                        }
                    }
                } else {
                    self.tag = saved_tag;
                    self.anchor = saved_anchor;
                    return Ok(true);
                }
            } else {
                break;
            }
            if self.line == line || self.line_indent > node_indent {
                if self.compose_node(node_indent, Context::BlockOut, true, allow_compact)? {
                    if at_explicit_key {
                        key = self.result;
                    } else {
                        value = self.result;
                    }
                }
                if !at_explicit_key {
                    self.store_mapping_pair(result, key, value);
                    key = None;
                    value = None;
                }
                self.skip_separation_space(true);
                ch = self.current();
            }
            if self.line_indent > node_indent && ch != END {
                self.throw_error("bad indentation of a mapping entry");
            } else if self.line_indent < node_indent {
                break;
            }
        }
        if at_explicit_key {
            self.store_mapping_pair(result, key, None);
        }
        if detected {
            self.tag = saved_tag;
            self.anchor = saved_anchor;
            self.kind = Some("mapping");
            self.result = Some(result);
        }
        Ok(detected)
    }

    fn read_tag_property(&mut self) -> bool {
        if self.current() != b'!' {
            return false;
        }
        if self.tag.is_some() {
            self.throw_error("duplication of a tag property");
        }
        let mut is_verbatim = false;
        let mut is_named = false;
        let mut handle = "!".to_string();
        let mut ch = self.advance();
        if ch == b'<' {
            is_verbatim = true;
            ch = self.advance();
        } else if ch == b'!' {
            is_named = true;
            handle = "!!".to_string();
            ch = self.advance();
        }
        let mut start = self.position;
        let mut name: Option<String> = None;
        if is_verbatim {
            loop {
                ch = self.advance();
                if ch == END || ch == b'>' {
                    break;
                }
            }
            if self.position < self.length {
                name = Some(self.slice(start, self.position).to_string());
                self.position += 1;
            } else {
                self.throw_error("unexpected end of the stream within a verbatim tag");
            }
        } else {
            while ch != END && !is_ws_or_eol(ch) {
                if ch == b'!' {
                    if is_named {
                        self.throw_error("tag suffix cannot contain exclamation marks");
                    } else {
                        handle = self.slice(start - 1, self.position + 1).to_string();
                        if !is_tag_handle(&handle) {
                            self.throw_error("named tag handle cannot contain such characters");
                        }
                        is_named = true;
                        start = self.position + 1;
                    }
                }
                ch = self.advance();
            }
            let suffix = self.slice(start, self.position).to_string();
            if suffix.contains([',', '[', ']', '{', '}']) {
                self.throw_error("tag suffix cannot contain flow indicator characters");
            }
            name = Some(suffix);
        }
        if let Some(name) = name.as_deref().filter(|n| !n.is_empty() && !is_tag_uri(n)) {
            self.throw_error(format!("tag name cannot contain such characters: {name}"));
        }
        if is_verbatim {
            // Without an end the original's tag is `undefined`, which it
            // then treats as a tag it does not know.
            self.tag = Some(Tag::Named(name.unwrap_or_else(|| "undefined".to_string())));
            return true;
        }
        let name = name.unwrap_or_default();
        if let Some(prefix) = self.tag_map.get(&handle) {
            self.tag = Some(Tag::Named(format!("{prefix}{name}")));
        } else if handle == "!" {
            self.tag = Some(Tag::Named(format!("!{name}")));
        } else if handle == "!!" {
            self.tag = Some(Tag::Named(format!("tag:yaml.org,2002:{name}")));
        } else {
            self.throw_error(format!(r#"undeclared tag handle "{handle}""#));
        }
        true
    }

    fn read_anchor_property(&mut self) -> bool {
        if self.current() != b'&' {
            return false;
        }
        if self.anchor.is_some() {
            self.throw_error("duplication of an anchor property");
        }
        let mut ch = self.advance();
        let start = self.position;
        while ch != END && !is_ws_or_eol(ch) && !is_flow_indicator(ch) {
            ch = self.advance();
        }
        if self.position == start {
            self.throw_error("name of an anchor node must contain at least one character");
        }
        self.anchor = Some(self.slice(start, self.position).to_string());
        true
    }

    fn read_alias(&mut self) -> bool {
        if self.current() != b'*' {
            return false;
        }
        let mut ch = self.advance();
        let start = self.position;
        while ch != END && !is_ws_or_eol(ch) && !is_flow_indicator(ch) {
            ch = self.advance();
        }
        if self.position <= start {
            self.throw_error("name of an alias node must contain at least one character");
            self.position = self.after_char(start);
        }
        let name = self.slice(start, self.position).to_string();
        let target = self.anchor_map.get(&name).copied();
        if target.is_none() {
            self.throw_error(format!(r#"unidentified alias "{name}""#));
            if self.position <= start {
                self.position = self.after_char(start);
            }
        }
        let name = self.add_text(name);
        let alias = self.tree.add(Packed::Alias { name, target: Link::new(target) }, start, self.position);
        self.result = Some(alias);
        self.skip_separation_space(true);
        true
    }

    fn compose_node(&mut self, parent_indent: isize, context: Context, allow_to_seek: bool, allow_compact: bool) -> Read<bool> {
        self.step()?;
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            return Err(Fatal("nesting too deep"));
        }
        let composed = self.compose(parent_indent, context, allow_to_seek, allow_compact);
        self.depth -= 1;
        composed
    }

    fn compose(&mut self, parent_indent: isize, context: Context, allow_to_seek: bool, allow_compact: bool) -> Read<bool> {
        self.tag = None;
        self.anchor = None;
        self.kind = None;
        self.result = None;
        let allow_block = matches!(context, Context::BlockOut | Context::BlockIn);
        let mut allow_block_collections = allow_block;
        let mut indent_status = 1;
        let mut at_new_line = false;
        let mut has_content = false;
        let status = |line_indent: isize| match line_indent.cmp(&parent_indent) {
            std::cmp::Ordering::Greater => 1,
            std::cmp::Ordering::Equal => 0,
            std::cmp::Ordering::Less => -1,
        };
        if allow_to_seek && self.skip_separation_space(true) > 0 {
            at_new_line = true;
            indent_status = status(self.line_indent);
        }
        let tag_start = self.position;
        if indent_status == 1 {
            while self.read_tag_property() || self.read_anchor_property() {
                self.step()?;
                if self.skip_separation_space(true) > 0 {
                    at_new_line = true;
                    allow_block_collections = allow_block;
                    indent_status = status(self.line_indent);
                } else {
                    allow_block_collections = false;
                }
            }
        }
        if allow_block_collections {
            allow_block_collections = at_new_line || allow_compact;
        }
        let mut own_implicit_tag = false;
        if indent_status == 1 || context == Context::BlockOut {
            let flow_indent = match context {
                Context::FlowIn | Context::FlowOut => parent_indent,
                _ => parent_indent + 1,
            };
            let block_indent = self.position - self.line_start;
            if indent_status == 1 {
                if (allow_block_collections && (self.read_block_sequence(block_indent)? || self.read_block_mapping(block_indent, flow_indent)?))
                    || self.read_flow_collection(flow_indent)?
                {
                    has_content = true;
                } else {
                    if (allow_block && self.read_block_scalar(flow_indent)?) || self.read_single_quoted_scalar()? || self.read_double_quoted_scalar()? {
                        has_content = true;
                    } else if self.read_alias() {
                        has_content = true;
                        if self.tag.is_some() || self.anchor.is_some() {
                            self.throw_error("alias node should not have any properties");
                        }
                    } else if self.read_plain_scalar(flow_indent, context == Context::FlowIn)? {
                        has_content = true;
                        if self.tag.is_none() {
                            self.tag = self.result.map(Tag::Implicit);
                            own_implicit_tag = true;
                        }
                    }
                    if let Some(anchor) = self.anchor.clone() {
                        let Some(result) = self.result else { return Err(Fatal("an anchor without a node")) };
                        self.set_anchor(&anchor, result);
                    }
                }
            } else if indent_status == 0 {
                has_content = allow_block_collections && self.read_block_sequence(block_indent)?;
            }
        }
        match self.tag.clone() {
            Some(Tag::Named(tag)) if tag != "!" => self.resolve_tag(&tag, tag_start)?,
            // Left behind by a node read inside this one and given up on.
            Some(Tag::Implicit(scalar)) if !own_implicit_tag => {
                let tag = match self.kind_of(scalar) {
                    Kind::Scalar { text, .. } => implicit_tag(text),
                    _ => None,
                };
                match (tag, self.result.map(|r| self.kind_of(r))) {
                    (Some(tag), _) => self.resolve_tag(tag, tag_start)?,
                    // The original looks at the node's `value` again.
                    (None, None | Some(Kind::Map | Kind::Seq)) =>return Err(Fatal("a scalar's tag on another node")),
                    (None, Some(_)) => {}
                }
            }
            _ => {}
        }
        Ok(self.tag.is_some() || self.anchor.is_some() || has_content)
    }

    /// Explicit tags. The original hands its types the node instead of the
    /// value, so most of them refuse every node.
    fn resolve_tag(&mut self, tag: &str, tag_start: isize) -> Read<()> {
        if tag == "!include" {
            let result = match self.result {
                Some(result) => result,
                None => {
                    let scalar = self.new_scalar(false);
                    self.set_start(scalar, self.position);
                    self.set_end(scalar, self.position);
                    self.throw_error("!include without value");
                    self.result = Some(scalar);
                    scalar
                }
            };
            self.node(result).kind = Packed::Include;
            return Ok(());
        }
        let Some(kind) = tag_kind(tag) else {
            self.throw_error_from(tag_start, format!("unknown tag <{tag}>"));
            return Ok(());
        };
        let Some(result) = self.result else {
            return match tag.rsplit(':').next() {
                Some("bool" | "int" | "float" | "timestamp" | "binary" | "js/regexp") => {
                    self.throw_error(format!("cannot resolve a node with !<{tag}> explicit tag"));
                    Ok(())
                }
                // `null`, an empty collection: no node either way.
                _ => Ok(()),
            };
        };
        if self.kind != Some(kind) {
            let found = self.kind.unwrap_or("null");
            self.throw_error(format!(r#"unacceptable node kind for !<{tag}> tag; it should be "{kind}", not "{found}""#));
        }
        let resolves = match tag.rsplit(':').next() {
            Some("str" | "seq" | "map" | "omap" | "js/undefined") => true,
            Some("set") => matches!(self.node(result).kind, Packed::Map { .. }),
            Some("binary") => return Err(Fatal("a !!binary node")),
            Some("pairs") => return Err(Fatal("a !!pairs node")),
            _ => false,
        };
        if !resolves {
            self.throw_error(format!("cannot resolve a node with !<{tag}> explicit tag"));
        } else if let Some(anchor) = self.anchor.clone() {
            self.set_anchor(&anchor, result);
        }
        Ok(())
    }

    fn read_document(&mut self) -> Read<()> {
        self.tag_map.clear();
        self.anchor_map.clear();
        let mut has_directives = false;
        let mut version_seen = false;
        loop {
            self.step()?;
            if self.current() == END {
                break;
            }
            self.skip_separation_space(true);
            if self.line_indent > 0 || self.current() != b'%' {
                break;
            }
            has_directives = true;
            let mut ch = self.advance();
            let start = self.position;
            while ch != END && !is_ws_or_eol(ch) {
                ch = self.advance();
            }
            let name = self.slice(start, self.position);
            if name.is_empty() {
                self.throw_error("directive name must not be less than one character in length");
            }
            let mut args: Vec<&str> = Vec::new();
            while ch != END {
                while is_white_space(ch) {
                    ch = self.advance();
                }
                if ch == b'#' {
                    self.read_comment();
                    ch = self.current();
                    break;
                }
                if is_eol(ch) {
                    break;
                }
                let start = self.position;
                while ch != END && !is_ws_or_eol(ch) {
                    ch = self.advance();
                }
                args.push(self.slice(start, self.position));
            }
            if ch != END {
                self.read_line_break();
            }
            match name {
                "YAML" => {
                    self.yaml_directive(&args, version_seen)?;
                    version_seen = true;
                }
                "TAG" => self.tag_directive(&args)?,
                _ => self.position = self.after_char(self.position),
            }
        }
        self.skip_separation_space(true);
        if self.line_indent == 0 && self.slice(self.position, self.position + 3) == "---" {
            self.position += 3;
            self.skip_separation_space(true);
        } else if has_directives {
            self.throw_error("directives end mark is expected");
        }
        self.compose_node(self.line_indent - 1, Context::BlockOut, false, true)?;
        self.skip_separation_space(true);
        let Some(result) = self.result else { return Err(Fatal("a document without a node")) };
        self.documents.push(result);
        if self.position == self.line_start && self.test_document_separator() {
            if self.current() == b'.' {
                self.position += 3;
                self.skip_separation_space(true);
            }
            return Ok(());
        }
        if self.position < self.length - 1 {
            self.throw_error("end of the stream or a document separator is expected");
        }
        Ok(())
    }

    fn yaml_directive(&mut self, args: &[&str], version_seen: bool) -> Read<()> {
        if version_seen {
            self.throw_error("duplication of %YAML directive");
        }
        if args.len() != 1 {
            self.throw_error("YAML directive accepts exactly one argument");
        }
        let version = args.first().and_then(|a| a.split_once('.')).filter(|(major, minor)| [major, minor].iter().all(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())));
        let Some((major, minor)) = version else {
            self.throw_error("ill-formed argument of the YAML directive");
            return Err(Fatal("an ill-formed %YAML directive"));
        };
        let number = |digits: &str| digits.trim_start_matches('0').to_string();
        for (n, expected) in [(major, "1"), (minor, "2")] {
            if number(n) != expected {
                self.throw_error("found incompatible YAML document (version 1.2 is required)");
            }
        }
        Ok(())
    }

    fn tag_directive(&mut self, args: &[&str]) -> Read<()> {
        if args.len() != 2 {
            self.throw_error("TAG directive accepts exactly two arguments");
        }
        let [handle, prefix, ..] = args else { return Err(Fatal("a %TAG directive without its arguments")) };
        if !is_tag_handle(handle) {
            self.throw_error("ill-formed tag handle (first argument) of the TAG directive");
        }
        if self.tag_map.contains_key(*handle) {
            self.throw_error(format!(r#"there is a previously declared suffix for "{handle}" tag handle"#));
        }
        if !is_tag_uri(prefix) {
            self.throw_error("ill-formed tag prefix (second argument) of the TAG directive");
        }
        self.tag_map.insert(handle.to_string(), prefix.to_string());
        Ok(())
    }
}

/// `load`: the first document in `input`, which has no byte order mark and
/// ends with a line break, which may have been added to a text of `length`.
pub fn load(input: &str, length: usize) -> Read<Loaded> {
    let mut state = State::new(input);
    while state.current() == b' ' {
        state.line_indent += 1;
        state.position += 1;
    }
    while state.position < state.length - 1 {
        state.step()?;
        let before = state.position;
        state.read_document()?;
        if state.position <= before {
            while state.position < state.length - 1 && state.current() != b'\n' {
                state.position += 1;
            }
        }
    }
    let documents = std::mem::take(&mut state.documents);
    if let Some(&last) = documents.last() {
        state.set_end(last, length as isize);
    }
    for &document in &documents {
        let node = state.node(document);
        node.start = node.start.min(node.end);
    }
    if documents.len() > 1 {
        state.errors.push(Error {
            reason: "expected a single document in the stream, but found more".into(),
            position: 0,
            line: 0,
            line_start: 0,
            is_warning: false,
            to_line_end: false,
        });
    }
    Ok(Loaded { root: documents.first().copied(), tree: state.tree, texts: state.texts, errors: state.errors, anchors: state.anchors })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn loaded(input: &str) -> Loaded {
        let mut loaded = load(input, input.len()).expect("a tree");
        loaded.tree.let_go(loaded.root.expect("a root"));
        loaded
    }

    #[test]
    fn a_tree_is_let_go_of_if_each_node_is_read_once() {
        for input in ["a: [1, {b: c}, d: e]\nf:\n  - g\n  -\n", "a: &x 1\nb: 2\n", "a: {<<: {x: 1}, x: 2, x: 3}\n", "a: [b\nc: d: e\n", "? [a]\n: b\n", "a: *unknown\n"] {
            assert!(loaded(input).tree.needed.is_some(), "{input}");
        }
        for input in ["a: &x 1\nb: *x\n", "a: &x {b: *x}\n", "a: &x {y: 1}\nb: {<<: *x}\n"] {
            assert!(loaded(input).tree.needed.is_none(), "{input}");
        }
    }

    #[test]
    fn a_block_is_let_go_of_with_its_last_node() {
        let mut tree = loaded(&"a: 1\n".repeat(5000)).tree;
        let all = tree.needed.clone().expect("counts");
        assert_eq!((all.len(), all.iter().sum::<usize>()), (tree.nodes.block_count(), tree.nodes.len()));
        for id in 4096..8192 {
            assert_eq!(tree.needed.as_ref().map(|needed| needed[1]), Some(8192 - id));
            tree.done(id as Id);
        }
        assert_eq!(tree.nodes.iter().count(), tree.nodes.len() - 4096);
    }
}
