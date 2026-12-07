//! JSONPath, as RFC 9535 defines it: the query language of the targets of
//! an Overlay.
//!
//! All of the RFC is here: the name, wildcard, index, slice and filter
//! selectors, child and descendant segments, the comparisons and logical
//! operators of a filter, and the functions `length`, `count`, `match`,
//! `search` and `value`. A query that the grammar of the RFC does not take,
//! or whose function calls are not well-typed, is an error. There are no
//! extensions.
//!
//! `tests/jsonpath_cts.rs` runs the JSONPath Compliance Test Suite.
//!
//! A match is the path of child positions from the root to the value, so the
//! caller can change the document after the query.

use crate::iregexp::IRegexp;
use crate::value::{Value, json_equal};

/// The child positions from the root to a value.
pub type Path = Vec<u32>;

/// An index, a start, an end or a step is in the range of I-JSON:
/// -(2^53)+1 to (2^53)-1.
const MAX_INT: i64 = 9_007_199_254_740_991;

#[derive(Debug)]
enum Selector {
    Name(Box<str>),
    Wildcard,
    Index(i64),
    Slice { start: Option<i64>, end: Option<i64>, step: i64 },
    Filter(Box<Logical>),
}

#[derive(Debug)]
struct Segment {
    /// `..`: the selectors apply to the value and to every value in it.
    descendant: bool,
    selectors: Vec<Selector>,
}

/// A parsed query.
#[derive(Debug)]
pub struct Query {
    segments: Vec<Segment>,
}

impl Query {
    /// Parses a query. The error says what is wrong with it.
    pub fn parse(query: &str) -> Result<Query, String> {
        let mut parser = Parser { source: query, at: 0, depth: 0 };
        if parser.eat('$').is_none() {
            return Err(parser.error("A JSONPath starts with `$`"));
        }
        let segments = parser.segments()?;
        if parser.at != query.len() {
            return Err(parser.error("Expected `.` or `[`"));
        }
        Ok(Query { segments })
    }

    /// The nodelist of the query in `root`, in the order of the RFC. A value
    /// that the query reaches in two ways is there twice.
    pub fn paths(&self, root: &Value) -> Vec<Path> {
        let mut out = Vec::new();
        walk(root, root, &self.segments, &mut Vec::new(), &mut |_, path| out.push(path.clone()));
        out
    }
}

/// The normalized path (section 2.7 of the RFC) of the value at `path`.
pub fn normalized_path(root: &Value, path: &[u32]) -> String {
    let mut out = String::from("$");
    let mut node = root;
    for &position in path {
        match node {
            Value::Object(members) => {
                let Some((name, _)) = members.get(position as usize) else { break };
                out.push_str("['");
                for char in name.chars() {
                    match char {
                        '\'' => out.push_str("\\'"),
                        '\\' => out.push_str("\\\\"),
                        '\u{8}' => out.push_str("\\b"),
                        '\u{c}' => out.push_str("\\f"),
                        '\n' => out.push_str("\\n"),
                        '\r' => out.push_str("\\r"),
                        '\t' => out.push_str("\\t"),
                        char if (char as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", char as u32)),
                        char => out.push(char),
                    }
                }
                out.push_str("']");
            }
            _ => out.push_str(&format!("[{position}]")),
        }
        match node.child(position as usize) {
            Some(child) => node = child,
            None => break,
        }
    }
    out
}

// --- The query ---------------------------------------------------------------

/// Gives `out` each value that `segments` select from `node`, with its path.
fn walk<'a>(root: &'a Value, node: &'a Value, segments: &[Segment], path: &mut Path, out: &mut dyn FnMut(&'a Value, &Path)) {
    let Some((segment, rest)) = segments.split_first() else {
        out(node, path);
        return;
    };
    if segment.descendant {
        descend(root, node, segment, rest, path, out);
    } else {
        select(root, node, segment, rest, path, out);
    }
}

/// `select` on `node` and then on each value in it: a value before the
/// values in it, and the items of an array in their order.
fn descend<'a>(root: &'a Value, node: &'a Value, segment: &Segment, rest: &[Segment], path: &mut Path, out: &mut dyn FnMut(&'a Value, &Path)) {
    select(root, node, segment, rest, path, out);
    for position in 0..node.len() {
        if let Some(child) = node.child(position) {
            path.push(position as u32);
            descend(root, child, segment, rest, path, out);
            path.pop();
        }
    }
}

/// Goes on with `rest` from each child of `node` that a selector of the
/// segment takes, selector by selector.
fn select<'a>(root: &'a Value, node: &'a Value, segment: &Segment, rest: &[Segment], path: &mut Path, out: &mut dyn FnMut(&'a Value, &Path)) {
    let mut take = |position: usize| {
        if let Some(child) = node.child(position) {
            path.push(position as u32);
            walk(root, child, rest, path, out);
            path.pop();
        }
    };
    for selector in &segment.selectors {
        match (selector, node) {
            (Selector::Name(name), Value::Object(_)) => {
                if let Some(position) = node.position(name) {
                    take(position);
                }
            }
            (Selector::Wildcard, _) => (0..node.len()).for_each(&mut take),
            (Selector::Index(index), Value::Array(items)) => {
                let len = items.len() as i64;
                let at = if *index < 0 { len + index } else { *index };
                if (0..len).contains(&at) {
                    take(at as usize);
                }
            }
            (Selector::Slice { start, end, step }, Value::Array(items)) => slice(items.len() as i64, *start, *end, *step, &mut take),
            (Selector::Filter(filter), _) => {
                for position in 0..node.len() {
                    if node.child(position).is_some_and(|child| filter.holds(root, child)) {
                        take(position);
                    }
                }
            }
            _ => {}
        }
    }
}

/// The positions of a slice of an array with `len` items (section 2.3.4.2.2).
fn slice(len: i64, start: Option<i64>, end: Option<i64>, step: i64, take: &mut dyn FnMut(usize)) {
    let normalize = |index: i64| if index >= 0 { index } else { len + index };
    if step > 0 {
        let lower = normalize(start.unwrap_or(0)).clamp(0, len);
        let upper = normalize(end.unwrap_or(len)).clamp(0, len);
        let mut at = lower;
        while at < upper {
            take(at as usize);
            at += step;
        }
    } else if step < 0 {
        let upper = normalize(start.unwrap_or(len - 1)).clamp(-1, len - 1);
        let lower = normalize(end.unwrap_or(-len - 1)).clamp(-1, len - 1);
        let mut at = upper;
        while lower < at {
            take(at as usize);
            at += step;
        }
    }
}

// --- The filter --------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq)]
enum Op {
    Eq,
    Ne,
    Lt,
    Le,
    Gt,
    Ge,
}

/// A query in a filter: from the current value (`@`) or from the root (`$`).
#[derive(Debug)]
struct SubQuery {
    absolute: bool,
    segments: Vec<Segment>,
}

/// An expression that is true or false.
#[derive(Debug)]
enum Logical {
    Or(Box<Logical>, Box<Logical>),
    And(Box<Logical>, Box<Logical>),
    Not(Box<Logical>),
    Compare(Comparable, Op, Comparable),
    /// The query selects one value or more.
    Exists(SubQuery),
    /// `match` (all of the text) or `search` (a part of it).
    Matches { text: Comparable, pattern: Pattern, full: bool },
}

#[derive(Debug)]
enum Pattern {
    /// A literal, read once. `None`: not a string, or not an I-Regexp, so
    /// the function is false for every text.
    Fixed(Option<IRegexp>),
    /// A value of the document, read for each call.
    From(Comparable),
}

/// An expression that gives a value, or nothing.
#[derive(Debug)]
enum Comparable {
    Literal(Value),
    /// A singular query: one value at most.
    Query(SubQuery),
    Length(Box<Comparable>),
    Count(SubQuery),
    ValueOf(SubQuery),
}

/// What a `Comparable` gives for one value.
#[derive(Clone, Copy)]
enum Operand<'a> {
    Nothing,
    Node(&'a Value),
    /// The result of `length` or `count`.
    Number(f64),
}

impl<'a> Operand<'a> {
    fn number(self) -> Option<f64> {
        match self {
            Operand::Number(number) => Some(number),
            Operand::Node(Value::Number(text)) => text.parse().ok(),
            _ => None,
        }
    }

    fn string(self) -> Option<&'a str> {
        match self {
            Operand::Node(Value::String(text)) => Some(text),
            _ => None,
        }
    }
}

/// `==` (section 2.3.5.2.2).
fn equal(a: Operand, b: Operand) -> bool {
    match (a, b) {
        (Operand::Nothing, Operand::Nothing) => true,
        (Operand::Nothing, _) | (_, Operand::Nothing) => false,
        (Operand::Node(a), Operand::Node(b)) => json_equal(a, b),
        _ => matches!((a.number(), b.number()), (Some(a), Some(b)) if a == b),
    }
}

/// `<`: only between two numbers or two strings. Strings compare by Unicode
/// scalar value, which is the order of the bytes of UTF-8.
fn less(a: Operand, b: Operand) -> bool {
    match (a.number(), b.number(), a.string(), b.string()) {
        (Some(a), Some(b), ..) => a < b,
        (.., Some(a), Some(b)) => a < b,
        _ => false,
    }
}

impl SubQuery {
    /// Gives `out` each value of the query.
    fn nodes<'a>(&self, root: &'a Value, current: &'a Value, out: &mut dyn FnMut(&'a Value)) {
        let start = if self.absolute { root } else { current };
        walk(root, start, &self.segments, &mut Vec::new(), &mut |node, _| out(node));
    }

    fn count(&self, root: &Value, current: &Value) -> usize {
        let mut count = 0;
        self.nodes(root, current, &mut |_| count += 1);
        count
    }

    /// The value of the query, when it selects exactly one.
    fn single<'a>(&self, root: &'a Value, current: &'a Value) -> Operand<'a> {
        let mut found = Operand::Nothing;
        let mut count = 0;
        self.nodes(root, current, &mut |node| {
            found = Operand::Node(node);
            count += 1;
        });
        if count == 1 { found } else { Operand::Nothing }
    }

    /// A singular query has only name and index selectors, one for each
    /// segment, and no descendant segment.
    fn is_singular(&self) -> bool {
        self.segments.iter().all(|segment| !segment.descendant && matches!(segment.selectors[..], [Selector::Name(_) | Selector::Index(_)]))
    }
}

impl Comparable {
    fn see<'a>(&'a self, root: &'a Value, current: &'a Value) -> Operand<'a> {
        match self {
            Comparable::Literal(value) => Operand::Node(value),
            Comparable::Query(query) | Comparable::ValueOf(query) => query.single(root, current),
            Comparable::Count(query) => Operand::Number(query.count(root, current) as f64),
            Comparable::Length(of) => match of.see(root, current) {
                Operand::Node(Value::String(text)) => Operand::Number(text.chars().count() as f64),
                Operand::Node(value @ (Value::Array(_) | Value::Object(_))) => Operand::Number(value.len() as f64),
                _ => Operand::Nothing,
            },
        }
    }
}

impl Logical {
    fn holds(&self, root: &Value, current: &Value) -> bool {
        match self {
            Logical::Or(left, right) => left.holds(root, current) || right.holds(root, current),
            Logical::And(left, right) => left.holds(root, current) && right.holds(root, current),
            Logical::Not(operand) => !operand.holds(root, current),
            Logical::Exists(query) => query.count(root, current) > 0,
            Logical::Compare(left, op, right) => {
                let (a, b) = (left.see(root, current), right.see(root, current));
                match op {
                    Op::Eq => equal(a, b),
                    Op::Ne => !equal(a, b),
                    Op::Lt => less(a, b),
                    Op::Gt => less(b, a),
                    Op::Le => less(a, b) || equal(a, b),
                    Op::Ge => less(b, a) || equal(a, b),
                }
            }
            Logical::Matches { text, pattern, full } => {
                let Some(text) = text.see(root, current).string() else { return false };
                let run = |pattern: &IRegexp| if *full { pattern.matches(text) } else { pattern.searches(text) };
                match pattern {
                    Pattern::Fixed(pattern) => pattern.as_ref().is_some_and(run),
                    Pattern::From(from) => from.see(root, current).string().and_then(IRegexp::new).is_some_and(|pattern| run(&pattern)),
                }
            }
        }
    }
}

// --- The parser --------------------------------------------------------------

/// What stands where a comparison or a test can have an operand.
enum Parsed {
    Literal(Value),
    Query(SubQuery),
    /// A function with a result of ValueType.
    Value(Comparable),
    /// A function with a result of LogicalType.
    Logical(Box<Logical>),
}

struct Parser<'a> {
    source: &'a str,
    /// A byte offset, at the start of a character.
    at: usize,
    /// How many `[` and `(` are open at `at`.
    depth: usize,
}

/// The most `[` and `(` that one query has open at a time. The parser calls
/// itself for each, so a query with no limit can use all of the stack, and
/// an Overlay can come from a URL.
const MAX_DEPTH: usize = 128;

/// The first character of a name after a `.`: a letter, `_`, or a character
/// that is not ASCII.
fn is_name_first(char: char) -> bool {
    char.is_ascii_alphabetic() || char == '_' || (char as u32) >= 0x80
}

impl Parser<'_> {
    fn error(&self, what: &str) -> String {
        format!("{what} at position {} of the JSONPath {}", self.source[..self.at].chars().count() + 1, self.source)
    }

    fn peek(&self) -> Option<char> {
        self.source[self.at..].chars().next()
    }

    fn next(&mut self) -> Option<char> {
        let char = self.peek()?;
        self.at += char.len_utf8();
        Some(char)
    }

    fn eat(&mut self, char: char) -> Option<()> {
        (self.peek() == Some(char)).then(|| self.at += char.len_utf8())
    }

    fn eat_text(&mut self, text: &str) -> bool {
        let found = self.source[self.at..].starts_with(text);
        if found {
            self.at += text.len();
        }
        found
    }

    fn expect(&mut self, char: char) -> Result<(), String> {
        self.eat(char).ok_or_else(|| self.error(&format!("Expected `{char}`")))
    }

    /// Blank space: a space, a tab, a line feed or a carriage return.
    fn skip_space(&mut self) {
        while let Some(' ' | '\t' | '\n' | '\r') = self.peek() {
            self.at += 1;
        }
    }

    /// `segments = *(S segment)`
    fn segments(&mut self) -> Result<Vec<Segment>, String> {
        let mut segments = Vec::new();
        loop {
            let before = self.at;
            self.skip_space();
            if !matches!(self.peek(), Some('.' | '[')) {
                self.at = before;
                return Ok(segments);
            }
            segments.push(self.segment()?);
        }
    }

    fn segment(&mut self) -> Result<Segment, String> {
        if self.eat_text("..") {
            let selectors = match self.peek() {
                Some('[') => self.bracketed()?,
                _ => vec![self.shorthand()?],
            };
            return Ok(Segment { descendant: true, selectors });
        }
        let selectors = match self.eat('.') {
            Some(()) => vec![self.shorthand()?],
            None => self.bracketed()?,
        };
        Ok(Segment { descendant: false, selectors })
    }

    /// What follows a `.`: `*` or a name.
    fn shorthand(&mut self) -> Result<Selector, String> {
        if self.eat('*').is_some() {
            return Ok(Selector::Wildcard);
        }
        let start = self.at;
        if !self.peek().is_some_and(is_name_first) {
            return Err(self.error("Expected a name or `*`"));
        }
        while self.peek().is_some_and(|char| is_name_first(char) || char.is_ascii_digit()) {
            self.next();
        }
        Ok(Selector::Name(self.source[start..self.at].into()))
    }

    /// `"[" S selector *(S "," S selector) S "]"`
    fn bracketed(&mut self) -> Result<Vec<Selector>, String> {
        self.expect('[')?;
        self.open()?;
        let mut selectors = Vec::new();
        loop {
            self.skip_space();
            selectors.push(self.selector()?);
            self.skip_space();
            match self.next() {
                Some(',') => {}
                Some(']') => {
                    self.depth -= 1;
                    return Ok(selectors);
                }
                _ => {
                    return Err(self.error("Expected `,` or `]`"));
                }
            }
        }
    }

    /// Counts a `[` or a `(` that the parser has just read.
    fn open(&mut self) -> Result<(), String> {
        self.depth += 1;
        if self.depth > MAX_DEPTH {
            return Err(self.error(&format!("More than {MAX_DEPTH} `[` and `(` are open")));
        }
        Ok(())
    }

    fn selector(&mut self) -> Result<Selector, String> {
        match self.peek() {
            Some('\'' | '"') => Ok(Selector::Name(self.string()?.into())),
            Some('*') => {
                self.at += 1;
                Ok(Selector::Wildcard)
            }
            Some('?') => {
                self.at += 1;
                self.skip_space();
                Ok(Selector::Filter(Box::new(self.or()?)))
            }
            _ => self.index_or_slice(),
        }
    }

    /// `int`, or `[start S] ":" S [end S] [":" [S step]]`.
    fn index_or_slice(&mut self) -> Result<Selector, String> {
        let start = self.optional_int()?;
        let after_start = self.at;
        self.skip_space();
        if self.eat(':').is_none() {
            self.at = after_start;
            return start.map(Selector::Index).ok_or_else(|| self.error("Expected a selector"));
        }
        self.skip_space();
        let end = self.optional_int()?;
        let after_end = self.at;
        self.skip_space();
        let step = if self.eat(':').is_some() {
            self.skip_space();
            self.optional_int()?
        } else {
            self.at = after_end;
            None
        };
        Ok(Selector::Slice { start, end, step: step.unwrap_or(1) })
    }

    /// `int = "0" / (["-"] DIGIT1 *DIGIT)`, when one starts here.
    fn optional_int(&mut self) -> Result<Option<i64>, String> {
        let start = self.at;
        let negative = self.eat('-').is_some();
        let digits = self.at;
        while self.peek().is_some_and(|char| char.is_ascii_digit()) {
            self.at += 1;
        }
        let text = &self.source[digits..self.at];
        if text.is_empty() {
            if negative {
                return Err(self.error("Expected a digit"));
            }
            return Ok(None);
        }
        if (text.starts_with('0') && text.len() > 1) || (negative && text == "0") {
            self.at = start;
            return Err(self.error("A whole number has no `0` at its start, and is not `-0`"));
        }
        match self.source[start..self.at].parse::<i64>() {
            Ok(int) if (-MAX_INT..=MAX_INT).contains(&int) => Ok(Some(int)),
            _ => {
                self.at = start;
                Err(self.error("The number is too large"))
            }
        }
    }

    /// A string in single or double quotes.
    fn string(&mut self) -> Result<String, String> {
        let Some(quote) = self.next() else { return Err(self.error("Expected a string")) };
        let mut text = String::new();
        loop {
            match self.next() {
                None => return Err(self.error("The string has no end")),
                Some(char) if char == quote => return Ok(text),
                Some('\\') => text.push(self.escape(quote)?),
                Some(char) if (char as u32) < 0x20 => return Err(self.error("A string cannot have a control character")),
                Some(char) => text.push(char),
            }
        }
    }

    /// The character of an escape, after its backslash.
    fn escape(&mut self, quote: char) -> Result<char, String> {
        match self.next() {
            Some('b') => Ok('\u{8}'),
            Some('f') => Ok('\u{c}'),
            Some('n') => Ok('\n'),
            Some('r') => Ok('\r'),
            Some('t') => Ok('\t'),
            Some(char @ ('/' | '\\')) => Ok(char),
            Some(char @ ('\'' | '"')) if char == quote => Ok(char),
            Some('u') => {
                let high = self.hex4()?;
                let code = match high {
                    0xd800..0xdc00 => {
                        if !self.eat_text("\\u") {
                            return Err(self.error("Half of a surrogate pair"));
                        }
                        let low = self.hex4()?;
                        if !(0xdc00..0xe000).contains(&low) {
                            return Err(self.error("Half of a surrogate pair"));
                        }
                        0x10000 + ((high - 0xd800) << 10) + (low - 0xdc00)
                    }
                    _ => high,
                };
                char::from_u32(code).ok_or_else(|| self.error("Half of a surrogate pair"))
            }
            _ => Err(self.error("An escape that JSONPath does not have")),
        }
    }

    fn hex4(&mut self) -> Result<u32, String> {
        let digits = self.source.get(self.at..self.at + 4).filter(|digits| digits.bytes().all(|byte| byte.is_ascii_hexdigit()));
        let Some(digits) = digits else { return Err(self.error("Expected four hexadecimal digits")) };
        self.at += 4;
        u32::from_str_radix(digits, 16).map_err(|_| self.error("Expected four hexadecimal digits"))
    }

    // --- The filter ---

    /// `logical-or-expr = logical-and-expr *(S "||" S logical-and-expr)`
    fn or(&mut self) -> Result<Logical, String> {
        let mut left = self.and()?;
        loop {
            let before = self.at;
            self.skip_space();
            if !self.eat_text("||") {
                self.at = before;
                return Ok(left);
            }
            self.skip_space();
            left = Logical::Or(Box::new(left), Box::new(self.and()?));
        }
    }

    /// `logical-and-expr = basic-expr *(S "&&" S basic-expr)`
    fn and(&mut self) -> Result<Logical, String> {
        let mut left = self.basic()?;
        loop {
            let before = self.at;
            self.skip_space();
            if !self.eat_text("&&") {
                self.at = before;
                return Ok(left);
            }
            self.skip_space();
            left = Logical::And(Box::new(left), Box::new(self.basic()?));
        }
    }

    /// `basic-expr = paren-expr / comparison-expr / test-expr`
    fn basic(&mut self) -> Result<Logical, String> {
        if self.eat('!').is_some() {
            self.skip_space();
            let operand = if self.peek() == Some('(') {
                self.paren()?
            } else {
                let operand = self.operand()?;
                self.test(operand)?
            };
            return Ok(Logical::Not(Box::new(operand)));
        }
        if self.peek() == Some('(') {
            return self.paren();
        }

        let left = self.operand()?;
        let before = self.at;
        self.skip_space();
        let Some(op) = self.op() else {
            self.at = before;
            return self.test(left);
        };
        let left = self.comparable(left)?;
        self.skip_space();
        let right = self.operand()?;
        Ok(Logical::Compare(left, op, self.comparable(right)?))
    }

    /// `"(" S logical-expr S ")"`
    fn paren(&mut self) -> Result<Logical, String> {
        self.expect('(')?;
        self.open()?;
        self.skip_space();
        let inner = self.or()?;
        self.skip_space();
        self.expect(')')?;
        self.depth -= 1;
        Ok(inner)
    }

    fn op(&mut self) -> Option<Op> {
        // The longer first: `<=` before `<`.
        [("==", Op::Eq), ("!=", Op::Ne), ("<=", Op::Le), (">=", Op::Ge), ("<", Op::Lt), (">", Op::Gt)]
            .into_iter()
            .find_map(|(text, op)| self.eat_text(text).then_some(op))
    }

    /// A test: a query, which is true when it selects a value, or a function
    /// with a result of LogicalType.
    fn test(&self, operand: Parsed) -> Result<Logical, String> {
        match operand {
            Parsed::Query(query) => Ok(Logical::Exists(query)),
            Parsed::Logical(logical) => Ok(*logical),
            Parsed::Literal(_) => Err(self.error("A literal alone is not a test. Compare it with a value")),
            Parsed::Value(_) => Err(self.error("The result of this function is a value, not true or false. Compare it with a value")),
        }
    }

    /// One side of a comparison, or an argument of ValueType: a literal, a
    /// singular query, or a function with a result of ValueType.
    fn comparable(&self, operand: Parsed) -> Result<Comparable, String> {
        match operand {
            Parsed::Literal(value) => Ok(Comparable::Literal(value)),
            Parsed::Value(comparable) => Ok(comparable),
            Parsed::Query(query) if query.is_singular() => Ok(Comparable::Query(query)),
            Parsed::Query(_) => Err(self.error("A query that can select more than one value cannot be compared. Use only names and indexes")),
            Parsed::Logical(_) => Err(self.error("The result of this function is true or false, and cannot be compared")),
        }
    }

    /// A literal, a query from `@` or `$`, or a function call.
    fn operand(&mut self) -> Result<Parsed, String> {
        match self.peek() {
            Some(start @ ('@' | '$')) => {
                self.at += 1;
                Ok(Parsed::Query(SubQuery { absolute: start == '$', segments: self.segments()? }))
            }
            Some('\'' | '"') => Ok(Parsed::Literal(Value::String(self.string()?.into()))),
            Some('-' | '0'..='9') => self.number(),
            Some('a'..='z') => {
                let start = self.at;
                while let Some('a'..='z' | '0'..='9' | '_') = self.peek() {
                    self.at += 1;
                }
                let name = &self.source[start..self.at];
                if self.eat('(').is_some() {
                    return self.function(name);
                }
                match name {
                    "true" => Ok(Parsed::Literal(Value::Bool(true))),
                    "false" => Ok(Parsed::Literal(Value::Bool(false))),
                    "null" => Ok(Parsed::Literal(Value::Null)),
                    _ => {
                        self.at = start;
                        Err(self.error("Expected a value, a query or a function"))
                    }
                }
            }
            _ => Err(self.error("Expected a value, a query or a function")),
        }
    }

    /// `number = (int / "-0") [ frac ] [ exp ]`
    fn number(&mut self) -> Result<Parsed, String> {
        let start = self.at;
        let _ = self.eat('-');
        match self.peek() {
            Some('0') => self.at += 1,
            Some('1'..='9') => self.digits()?,
            _ => return Err(self.error("Expected a digit")),
        }
        if self.eat('.').is_some() {
            self.digits()?;
        }
        if let Some('e' | 'E') = self.peek() {
            self.at += 1;
            if let Some('-' | '+') = self.peek() {
                self.at += 1;
            }
            self.digits()?;
        }
        Ok(Parsed::Literal(Value::Number(self.source[start..self.at].into())))
    }

    /// One digit or more.
    fn digits(&mut self) -> Result<(), String> {
        let start = self.at;
        while let Some('0'..='9') = self.peek() {
            self.at += 1;
        }
        if self.at == start { Err(self.error("Expected a digit")) } else { Ok(()) }
    }

    /// The call of the function `name`, after its `(`. The arguments have
    /// the types that the function declares (section 2.4).
    fn function(&mut self, name: &str) -> Result<Parsed, String> {
        // The `(` of a call is open too: `length` takes the value of a
        // `length`, so calls can be in calls.
        self.open()?;
        self.skip_space();
        let parsed = match name {
            "length" => Parsed::Value(Comparable::Length(Box::new(self.value_argument()?))),
            "count" => Parsed::Value(Comparable::Count(self.nodes_argument()?)),
            "value" => Parsed::Value(Comparable::ValueOf(self.nodes_argument()?)),
            "match" | "search" => {
                let text = self.value_argument()?;
                self.skip_space();
                self.expect(',')?;
                self.skip_space();
                let pattern = match self.value_argument()? {
                    Comparable::Literal(Value::String(pattern)) => Pattern::Fixed(IRegexp::new(&pattern)),
                    Comparable::Literal(_) => Pattern::Fixed(None),
                    from => Pattern::From(from),
                };
                Parsed::Logical(Box::new(Logical::Matches { text, pattern, full: name == "match" }))
            }
            _ => return Err(self.error(&format!("JSONPath has no function `{name}`. It has `length`, `count`, `match`, `search` and `value`"))),
        };
        self.skip_space();
        self.expect(')')?;
        self.depth -= 1;
        Ok(parsed)
    }

    /// An argument of ValueType.
    fn value_argument(&mut self) -> Result<Comparable, String> {
        let operand = self.operand()?;
        self.comparable(operand)
    }

    /// An argument of NodesType: a query.
    fn nodes_argument(&mut self) -> Result<SubQuery, String> {
        match self.operand()? {
            Parsed::Query(query) => Ok(query),
            _ => Err(self.error("The argument of this function is a query")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOC: &str = r#"{
        "info": {"title": "T", "version": "1.0.0"},
        "servers": [{"url": "a", "description": "Dev"}, {"url": "b", "description": "Prod"}],
        "paths": {
            "/pets": {"get": {"summary": "List", "deprecated": true, "tags": ["pets", "x"], "responses": {"200": {"description": "ok"}, "404": {"description": "no"}}}},
            "/pets/{id}": {"get": {"summary": "One", "deprecated": false}, "delete": {"x-weight": 5}}
        }
    }"#;

    /// The JSON of each match.
    fn find(query: &str) -> Vec<String> {
        let root = Value::parse(DOC.to_string()).unwrap();
        let paths = Query::parse(query).unwrap_or_else(|error| panic!("{error}")).paths(&root);
        paths.iter().map(|path| root.at(path).unwrap().to_json(0)).collect()
    }

    #[test]
    fn children() {
        assert_eq!(find("$.info.title"), ["\"T\""]);
        assert_eq!(find("$['info'][\"version\"]"), ["\"1.0.0\""]);
        assert_eq!(find("$.paths['/pets'].get.summary"), ["\"List\""]);
        assert_eq!(find("$.paths['/pets'].get.responses['404'].description"), ["\"no\""]);
        assert_eq!(find("$.info.missing"), [] as [&str; 0]);
        assert_eq!(find("$"), [Value::parse(DOC.to_string()).unwrap().to_json(0)]);
    }

    #[test]
    fn wildcards_and_descendants() {
        assert_eq!(find("$.paths.*.get.summary"), ["\"List\"", "\"One\""]);
        assert_eq!(find("$.servers[*].url"), ["\"a\"", "\"b\""]);
        assert_eq!(find("$..summary"), ["\"List\"", "\"One\""]);
        assert_eq!(find("$..description"), ["\"Dev\"", "\"Prod\"", "\"ok\"", "\"no\""]);
        assert_eq!(find("$.paths..responses.*.description"), ["\"ok\"", "\"no\""]);
    }

    #[test]
    fn indexes_slices_and_more_than_one_selector() {
        assert_eq!(find("$.servers[0].url"), ["\"a\""]);
        assert_eq!(find("$.servers[-1].url"), ["\"b\""]);
        assert_eq!(find("$.servers[1,0].url"), ["\"b\"", "\"a\""]);
        assert_eq!(find("$.servers[2]"), [] as [&str; 0]);
        assert_eq!(find("$.servers[::-1].url"), ["\"b\"", "\"a\""]);
        assert_eq!(find("$.servers[1:].url"), ["\"b\""]);
        assert_eq!(find("$.info['title','version']"), ["\"T\"", "\"1.0.0\""]);
        // An index is not the name of a member.
        assert_eq!(find("$.paths['/pets'].get.responses[404]"), [] as [&str; 0]);
    }

    #[test]
    fn filters() {
        assert_eq!(find("$.servers[?(@.description == 'Dev')].url"), ["\"a\""]);
        assert_eq!(find("$.servers[?@.description != \"Dev\"].url"), ["\"b\""]);
        // A query alone is true when the value is there, whatever it is.
        assert_eq!(find("$.paths.*[?@.deprecated].summary"), ["\"List\"", "\"One\""]);
        assert_eq!(find("$.paths.*[?@.deprecated == true].summary"), ["\"List\""]);
        assert_eq!(find("$.paths.*[?!@.deprecated]"), ["{\"x-weight\":5}"]);
        assert_eq!(find("$.paths.*[?(@['x-weight'] >= 5)]"), ["{\"x-weight\":5}"]);
        assert_eq!(find("$.paths.*[?@['x-weight'] > 5 || @.summary == 'One'].summary"), ["\"One\""]);
        assert_eq!(find("$..[?@.url == 'b'].description"), ["\"Prod\""]);
        assert_eq!(find("$.paths[?@.get.tags[?@ == 'pets']].get.summary"), ["\"List\""]);
        assert_eq!(find("$.paths.*.get.tags[?@ == 'x']"), ["\"x\""]);
        assert_eq!(find("$.servers[?@.url == $.servers[1].url].description"), ["\"Prod\""]);
        // A path that leads nowhere is not an error.
        assert_eq!(find("$..[?@.a.b.c == 1]"), [] as [&str; 0]);
    }

    #[test]
    fn functions() {
        assert_eq!(find("$.paths[?match(@.get.summary, 'L.*')].get.summary"), ["\"List\""]);
        assert_eq!(find("$.paths[?search(@.get.summary, 'n')].get.summary"), ["\"One\""]);
        assert_eq!(find("$.paths[?length(@.get.tags) == 2].get.summary"), ["\"List\""]);
        assert_eq!(find("$.paths[?count(@.*) > 1].get.summary"), ["\"One\""]);
        assert_eq!(find("$.paths[?value(@..['x-weight']) == 5].get.summary"), ["\"One\""]);
    }

    #[test]
    fn a_query_has_a_limit_on_what_is_open() {
        let parens = |count: usize| format!("$[?{}@.a{}]", "(".repeat(count), ")".repeat(count));
        assert!(Query::parse(&parens(100)).is_ok());
        assert!(Query::parse(&parens(100_000)).unwrap_err().starts_with("More than 128 `[` and `(` are open at position "));

        let filters = |count: usize| format!("${}{}", "[?@".repeat(count), "]".repeat(count));
        assert!(Query::parse(&filters(100)).is_ok());
        assert!(Query::parse(&filters(100_000)).unwrap_err().starts_with("More than 128 `[` and `(` are open at position "));

        let calls = |count: usize| format!("$[?{}@.a{} == 1]", "length(".repeat(count), ")".repeat(count));
        assert!(Query::parse(&calls(100)).is_ok());
        assert!(Query::parse(&calls(100_000)).unwrap_err().starts_with("More than 128 `[` and `(` are open at position "));

        // What is closed does not count: many segments, one after the other.
        assert!(Query::parse(&format!("${}", "[?(@.a)]".repeat(1000))).is_ok());
    }

    #[test]
    fn errors() {
        for query in [
            "info.title",
            "$.",
            "$..",
            "$.a[",
            "$.a[]",
            "$ ",
            " $",
            "$.a[?(@.b ==)]",
            "$.a[?(@.b === 1)]",
            "$.a[?(@.b ~ 1)]",
            "$.a[?(@.b == 1 2)]",
            "$.a[?@.b == x]",
            "$.a[?@.* == 1]",
            "$.a[?length(@.b)]",
            "$.a[?match(@.b, 'x') == true]",
            "$.a[?count(1) == 1]",
            "$.a[?unknown(@.b)]",
            "$.a[01]",
            "$.a[-0]",
            "$['a\\x']",
            "$.a[9007199254740992]",
        ] {
            assert!(Query::parse(query).is_err(), "{query}");
        }
    }

    #[test]
    fn an_error_says_where() {
        assert_eq!(Query::parse("$.a[?@.b === 1]").unwrap_err(), "Expected a value, a query or a function at position 12 of the JSONPath $.a[?@.b === 1]");
    }

    #[test]
    fn normalized_paths() {
        let root = Value::parse(r#"{"a":[1,{"it's":2,"b\\c\n":3}]}"#.to_string()).unwrap();
        let paths: Vec<String> = Query::parse("$..*").unwrap().paths(&root).iter().map(|path| normalized_path(&root, path)).collect();
        assert_eq!(paths, ["$['a']", "$['a'][0]", "$['a'][1]", "$['a'][1]['it\\'s']", "$['a'][1]['b\\\\c\\n']"]);
    }
}
