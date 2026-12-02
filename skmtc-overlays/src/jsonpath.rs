//! The JSONPath that Overlay targets are written in. A translation of
//! `deno/openapi-overlays/jsonpath.ts`, with the same syntax:
//!
//! - the root `$` (it can be left out: `info.version`)
//! - a child: `.name`, `['name']`, `["name"]`
//! - a wildcard: `.*`, `[*]`
//! - every descendant: `..name`, `..*`, `..[...]`
//! - an index `[0]`, `[-1]`, and a union `['a','b']`, `[0,1]`
//! - a filter `[?(@.field == 'value')]` with `== != < <= > >=`, `&& || !`,
//!   brackets, `@.field` alone (the field has a truthy value), paths
//!   (`@.a.b`), and string, number, boolean and null literals
//!
//! A path in a filter that leads nowhere gives no value. It is not an error.
//!
//! A match is the path of child positions from the root to the value, so the
//! caller can change the document after the query.

use crate::value::Value;

/// The child positions from the root to a value.
pub type Path = Vec<u32>;

#[derive(Debug)]
enum Key {
    Name(String),
    Index(i64),
}

#[derive(Debug)]
enum Selector {
    Name(String),
    Wildcard,
    Union(Vec<Key>),
    Filter(Expr),
}

#[derive(Debug)]
struct Step {
    descendant: bool,
    selector: Selector,
}

/// A parsed expression.
#[derive(Debug)]
pub struct Query {
    steps: Vec<Step>,
}

impl Query {
    /// Parses an expression. The error says what is wrong with it.
    pub fn parse(expression: &str) -> Result<Query, String> {
        parse_path(expression).map(|steps| Query { steps })
    }

    /// Every match in `root`, in the order of the document. A value that the
    /// expression reaches in two ways is there twice.
    pub fn paths(&self, root: &Value) -> Vec<Path> {
        let mut out = Vec::new();
        walk(root, &self.steps, &mut Vec::new(), &mut out);
        out
    }
}

// --- The query ---------------------------------------------------------------

fn walk(node: &Value, steps: &[Step], path: &mut Path, out: &mut Vec<Path>) {
    let Some((step, rest)) = steps.split_first() else {
        out.push(path.clone());
        return;
    };
    if step.descendant {
        descend(node, step, rest, path, out);
    } else {
        select(node, step, rest, path, out);
    }
}

/// `select` on `node` and then on each value below it, parents first.
fn descend(node: &Value, step: &Step, rest: &[Step], path: &mut Path, out: &mut Vec<Path>) {
    select(node, step, rest, path, out);
    for position in 0..node.len() {
        if let Some(child) = node.child(position) {
            path.push(position as u32);
            descend(child, step, rest, path, out);
            path.pop();
        }
    }
}

/// Goes on with `rest` from each child of `node` that the selector takes.
fn select(node: &Value, step: &Step, rest: &[Step], path: &mut Path, out: &mut Vec<Path>) {
    let mut take = |position: usize| {
        if let Some(child) = node.child(position) {
            path.push(position as u32);
            walk(child, rest, path, out);
            path.pop();
        }
    };
    match &step.selector {
        Selector::Name(name) => {
            if let Some(position) = node.position(name) {
                take(position);
            }
        }
        Selector::Wildcard => (0..node.len()).for_each(take),
        Selector::Union(keys) => {
            for key in keys {
                if let Some(position) = key_position(node, key) {
                    take(position);
                }
            }
        }
        Selector::Filter(expr) => {
            for position in 0..node.len() {
                if node.child(position).is_some_and(|child| expr.holds(child)) {
                    take(position);
                }
            }
        }
    }
}

/// Where a key of a union is in `node`. A number is an index of an array,
/// from the end when it is negative, or the key of an object.
fn key_position(node: &Value, key: &Key) -> Option<usize> {
    match (key, node) {
        (Key::Index(index), Value::Array(items)) => {
            let at = if *index < 0 { items.len() as i64 + index } else { *index };
            (at >= 0 && at < items.len() as i64).then_some(at as usize)
        }
        (Key::Index(index), _) => node.position(&index.to_string()),
        (Key::Name(name), _) => node.position(name),
    }
}

// --- The path ----------------------------------------------------------------

fn parse_path(expression: &str) -> Result<Vec<Step>, String> {
    let source: Vec<char> = expression.trim().chars().collect();
    let mut steps = Vec::new();
    let mut i = if source.first() == Some(&'$') { 1 } else { 0 };

    while i < source.len() {
        let mut descendant = false;
        if source[i] == '.' && source.get(i + 1) == Some(&'.') {
            descendant = true;
            i += 2;
        } else if source[i] == '.' {
            i += 1;
        }

        if i >= source.len() {
            return Err(format!("Unexpected end of JSONPath: {expression}"));
        }

        if source[i] == '[' {
            let end = find_bracket_end(&source, i)?;
            let inner: String = source[i + 1..end].iter().collect();
            steps.push(Step { descendant, selector: parse_bracket(&inner)? });
            i = end + 1;
        } else if source[i] == '*' {
            steps.push(Step { descendant, selector: Selector::Wildcard });
            i += 1;
        } else {
            let start = i;
            while i < source.len() && source[i] != '.' && source[i] != '[' {
                i += 1;
            }
            let name = source[start..i].iter().collect::<String>().trim().to_string();
            if name.is_empty() {
                return Err(format!("Empty JSONPath segment in: {expression}"));
            }
            let selector = if name == "*" { Selector::Wildcard } else { Selector::Name(name) };
            steps.push(Step { descendant, selector });
        }
    }

    Ok(steps)
}

/// The index of the `]` that closes the `[` at `start`. Brackets in quotes
/// do not count.
fn find_bracket_end(source: &[char], start: usize) -> Result<usize, String> {
    let mut depth = 0;
    let mut quote: Option<char> = None;
    let mut i = start;

    while i < source.len() {
        let char = source[i];
        if let Some(open) = quote {
            if char == '\\' {
                i += 1;
            } else if char == open {
                quote = None;
            }
        } else if char == '\'' || char == '"' {
            quote = Some(char);
        } else if char == '[' {
            depth += 1;
        } else if char == ']' {
            depth -= 1;
            if depth == 0 {
                return Ok(i);
            }
        }
        i += 1;
    }

    Err(format!("Unbalanced brackets in JSONPath: {}", source.iter().collect::<String>()))
}

fn parse_bracket(inner: &str) -> Result<Selector, String> {
    let trimmed = inner.trim();

    if trimmed == "*" {
        return Ok(Selector::Wildcard);
    }

    if trimmed.starts_with('?') {
        return match (trimmed.find('('), trimmed.rfind(')')) {
            (Some(open), Some(close)) if close > open => Ok(Selector::Filter(parse_filter(&trimmed[open + 1..close])?)),
            _ => Err(format!("Malformed filter: {inner}")),
        };
    }

    let keys: Vec<Key> = split_union(trimmed).iter().map(|token| parse_key(token)).collect();
    if keys.is_empty() {
        return Err(format!("Empty bracket selector: {inner}"));
    }
    Ok(Selector::Union(keys))
}

/// The parts of a union: split at the commas that are not in quotes.
fn split_union(body: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;

    let mut chars = body.chars();
    while let Some(char) = chars.next() {
        if let Some(open) = quote {
            current.push(char);
            if char == '\\' {
                // The character after a backslash never closes the quote.
                current.extend(chars.next());
            } else if char == open {
                quote = None;
            }
        } else if char == '\'' || char == '"' {
            quote = Some(char);
            current.push(char);
        } else if char == ',' {
            parts.push(std::mem::take(&mut current));
        } else {
            current.push(char);
        }
    }
    parts.push(current);

    parts.iter().map(|part| part.trim().to_string()).filter(|part| !part.is_empty()).collect()
}

fn parse_key(token: &str) -> Key {
    let quoted = token.len() >= 2 && ((token.starts_with('\'') && token.ends_with('\'')) || (token.starts_with('"') && token.ends_with('"')));
    if quoted {
        // `\'`, `\"` and `\\` stand for the character after the backslash.
        let mut name = String::new();
        let mut chars = token[1..token.len() - 1].chars().peekable();
        while let Some(char) = chars.next() {
            match (char, chars.peek()) {
                ('\\', Some(&next)) if matches!(next, '\'' | '"' | '\\') => {
                    name.push(next);
                    chars.next();
                }
                _ => name.push(char),
            }
        }
        return Key::Name(name);
    }
    let digits = token.strip_prefix('-').unwrap_or(token);
    if !digits.is_empty()
        && digits.bytes().all(|byte| byte.is_ascii_digit())
        && let Ok(index) = token.parse()
    {
        return Key::Index(index);
    }
    Key::Name(token.to_string())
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

#[derive(Debug)]
enum Operand {
    /// `@` and the keys after it.
    Path(Vec<Key>),
    Str(String),
    Num(f64),
    Bool(bool),
    Null,
}

#[derive(Debug)]
enum Expr {
    Or(Box<Expr>, Box<Expr>),
    And(Box<Expr>, Box<Expr>),
    Not(Box<Expr>),
    Compare(Operand, Op, Operand),
    Truthy(Operand),
}

/// What an operand is for one value. The filter compares as JavaScript's
/// `===` does, because the TypeScript package does.
#[derive(Clone, Copy)]
enum Seen<'a> {
    /// A path that leads nowhere.
    Nothing,
    Null,
    Bool(bool),
    Num(f64),
    Str(&'a str),
    /// An array or an object: equal only to itself.
    Container(*const Value),
}

impl Expr {
    fn holds(&self, node: &Value) -> bool {
        match self {
            Expr::Or(left, right) => left.holds(node) || right.holds(node),
            Expr::And(left, right) => left.holds(node) && right.holds(node),
            Expr::Not(operand) => !operand.holds(node),
            Expr::Truthy(operand) => match operand.see(node) {
                Seen::Nothing | Seen::Null => false,
                Seen::Bool(value) => value,
                Seen::Num(value) => value != 0.0 && !value.is_nan(),
                Seen::Str(value) => !value.is_empty(),
                Seen::Container(_) => true,
            },
            Expr::Compare(left, op, right) => {
                let (a, b) = (left.see(node), right.see(node));
                match op {
                    Op::Eq => same(a, b),
                    Op::Ne => !same(a, b),
                    _ => ordered(a, b, *op),
                }
            }
        }
    }
}

fn same(a: Seen, b: Seen) -> bool {
    match (a, b) {
        (Seen::Nothing, Seen::Nothing) | (Seen::Null, Seen::Null) => true,
        (Seen::Bool(a), Seen::Bool(b)) => a == b,
        (Seen::Num(a), Seen::Num(b)) => a == b,
        (Seen::Str(a), Seen::Str(b)) => a == b,
        (Seen::Container(a), Seen::Container(b)) => std::ptr::eq(a, b),
        _ => false,
    }
}

/// `<`, `<=`, `>` and `>=`: only between two numbers or two strings.
fn ordered(a: Seen, b: Seen, op: Op) -> bool {
    use std::cmp::Ordering::{Equal, Greater, Less};
    let order = match (a, b) {
        (Seen::Num(a), Seen::Num(b)) => a.partial_cmp(&b),
        // The order of JavaScript strings: by UTF-16 code unit.
        (Seen::Str(a), Seen::Str(b)) => Some(a.encode_utf16().cmp(b.encode_utf16())),
        _ => None,
    };
    matches!((order, op), (Some(Less), Op::Lt | Op::Le) | (Some(Greater), Op::Gt | Op::Ge) | (Some(Equal), Op::Le | Op::Ge))
}

impl Operand {
    fn see<'a>(&'a self, node: &'a Value) -> Seen<'a> {
        match self {
            Operand::Str(value) => Seen::Str(value),
            Operand::Num(value) => Seen::Num(*value),
            Operand::Bool(value) => Seen::Bool(*value),
            Operand::Null => Seen::Null,
            Operand::Path(keys) => {
                let mut current = node;
                for key in keys {
                    let next = match (key, current) {
                        (Key::Index(index), Value::Array(items)) => usize::try_from(*index).ok().and_then(|at| items.get(at)),
                        (Key::Index(index), _) => current.get(&index.to_string()),
                        (Key::Name(name), _) => current.get(name),
                    };
                    match next {
                        Some(value) => current = value,
                        None => return Seen::Nothing,
                    }
                }
                match current {
                    Value::Null => Seen::Null,
                    Value::Bool(value) => Seen::Bool(*value),
                    Value::Number(text) => Seen::Num(text.parse().unwrap_or(f64::NAN)),
                    Value::String(text) => Seen::Str(text),
                    Value::Array(_) | Value::Object(_) => Seen::Container(current),
                }
            }
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
enum Token {
    At,
    Dot,
    Open,
    Close,
    BracketOpen,
    BracketClose,
    Op(Op),
    And,
    Or,
    Not,
    Str(String),
    Num(String),
    Ident(String),
}

fn is_ident_char(char: char) -> bool {
    char.is_ascii_alphanumeric() || matches!(char, '_' | '-' | '$')
}

fn tokenize_filter(expression: &str) -> Result<Vec<Token>, String> {
    let source: Vec<char> = expression.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;
    let starts = |at: usize, text: &str| source[at..].iter().copied().take(text.len()).eq(text.chars());

    while i < source.len() {
        let char = source[i];

        if char.is_whitespace() {
            i += 1;
            continue;
        }

        if char == '\'' || char == '"' {
            let mut value = String::new();
            let mut j = i + 1;
            while j < source.len() && source[j] != char {
                if source[j] == '\\' {
                    value.extend(source.get(j + 1));
                    j += 2;
                } else {
                    value.push(source[j]);
                    j += 1;
                }
            }
            tokens.push(Token::Str(value));
            i = j + 1;
            continue;
        }

        // The longest first: `===` before `==`, `<=` before `<`.
        let symbols = [
            ("===", Token::Op(Op::Eq)),
            ("!==", Token::Op(Op::Ne)),
            ("==", Token::Op(Op::Eq)),
            ("!=", Token::Op(Op::Ne)),
            ("<=", Token::Op(Op::Le)),
            (">=", Token::Op(Op::Ge)),
            ("&&", Token::And),
            ("||", Token::Or),
            ("@", Token::At),
            (".", Token::Dot),
            ("[", Token::BracketOpen),
            ("]", Token::BracketClose),
            ("(", Token::Open),
            (")", Token::Close),
            ("<", Token::Op(Op::Lt)),
            (">", Token::Op(Op::Gt)),
            ("!", Token::Not),
        ];
        if let Some((text, token)) = symbols.iter().find(|(text, _)| starts(i, text)) {
            tokens.push(token.clone());
            i += text.len();
            continue;
        }

        let digit_next = source.get(i + 1).is_some_and(|next| next.is_ascii_digit());
        if char.is_ascii_digit() || (char == '-' && digit_next) {
            let mut j = i + 1;
            while j < source.len() && (source[j].is_ascii_digit() || source[j] == '.') {
                j += 1;
            }
            tokens.push(Token::Num(source[i..j].iter().collect()));
            i = j;
            continue;
        }

        if is_ident_char(char) {
            let mut j = i;
            while j < source.len() && is_ident_char(source[j]) {
                j += 1;
            }
            tokens.push(Token::Ident(source[i..j].iter().collect()));
            i = j;
            continue;
        }

        return Err(format!("Unexpected character '{char}' in filter: {expression}"));
    }

    Ok(tokens)
}

/// Reads the text between the brackets of `[?(…)]`.
fn parse_filter(expression: &str) -> Result<Expr, String> {
    let mut parser = FilterParser { tokens: tokenize_filter(expression)?, at: 0, expression };
    let expr = parser.or()?;
    if parser.at != parser.tokens.len() {
        return Err(format!("Unexpected trailing tokens in filter: {expression}"));
    }
    Ok(expr)
}

struct FilterParser<'a> {
    tokens: Vec<Token>,
    at: usize,
    expression: &'a str,
}

impl FilterParser<'_> {
    fn peek(&self) -> Option<&Token> {
        self.tokens.get(self.at)
    }

    fn advance(&mut self) -> Option<Token> {
        let token = self.tokens.get(self.at).cloned();
        self.at += 1;
        token
    }

    fn expect(&mut self, token: Token, text: &str) -> Result<(), String> {
        match self.advance() {
            Some(found) if found == token => Ok(()),
            _ => Err(format!("Expected '{text}' in filter: {}", self.expression)),
        }
    }

    fn or(&mut self) -> Result<Expr, String> {
        let mut left = self.and()?;
        while self.peek() == Some(&Token::Or) {
            self.at += 1;
            left = Expr::Or(Box::new(left), Box::new(self.and()?));
        }
        Ok(left)
    }

    fn and(&mut self) -> Result<Expr, String> {
        let mut left = self.unary()?;
        while self.peek() == Some(&Token::And) {
            self.at += 1;
            left = Expr::And(Box::new(left), Box::new(self.unary()?));
        }
        Ok(left)
    }

    fn unary(&mut self) -> Result<Expr, String> {
        if self.peek() == Some(&Token::Not) {
            self.at += 1;
            return Ok(Expr::Not(Box::new(self.unary()?)));
        }
        self.comparison()
    }

    fn comparison(&mut self) -> Result<Expr, String> {
        if self.peek() == Some(&Token::Open) {
            self.at += 1;
            let inner = self.or()?;
            self.expect(Token::Close, ")")?;
            return Ok(inner);
        }

        let left = self.operand()?;
        if let Some(&Token::Op(op)) = self.peek() {
            self.at += 1;
            return Ok(Expr::Compare(left, op, self.operand()?));
        }
        Ok(Expr::Truthy(left))
    }

    fn operand(&mut self) -> Result<Operand, String> {
        match self.advance() {
            None => Err(format!("Unexpected end of filter: {}", self.expression)),
            Some(Token::At) => {
                let mut keys = Vec::new();
                loop {
                    match self.peek() {
                        Some(Token::Dot) => {
                            self.at += 1;
                            match self.advance() {
                                Some(Token::Ident(name)) => keys.push(Key::Name(name)),
                                _ => return Err(format!("Expected identifier after '.' in filter: {}", self.expression)),
                            }
                        }
                        Some(Token::BracketOpen) => {
                            self.at += 1;
                            match self.advance() {
                                Some(Token::Str(name) | Token::Ident(name)) => keys.push(Key::Name(name)),
                                Some(Token::Num(text)) => keys.push(match text.parse() {
                                    Ok(index) => Key::Index(index),
                                    Err(_) => Key::Name(text),
                                }),
                                _ => return Err(format!("Expected key after '[' in filter: {}", self.expression)),
                            }
                            self.expect(Token::BracketClose, "]")?;
                        }
                        _ => return Ok(Operand::Path(keys)),
                    }
                }
            }
            Some(Token::Str(value)) => Ok(Operand::Str(value)),
            Some(Token::Num(text)) => Ok(Operand::Num(text.parse().unwrap_or(f64::NAN))),
            Some(Token::Ident(name)) => Ok(match name.as_str() {
                "true" => Operand::Bool(true),
                "false" => Operand::Bool(false),
                "null" => Operand::Null,
                _ => Operand::Str(name),
            }),
            Some(token) => Err(format!("Unexpected token '{token:?}' in filter: {}", self.expression)),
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
            "/pets": {"get": {"summary": "List", "deprecated": true, "responses": {"200": {"description": "ok"}, "404": {"description": "no"}}}},
            "/pets/{id}": {"get": {"summary": "One"}, "delete": {"x-weight": 5}}
        }
    }"#;

    /// The JSON of each match.
    fn find(expression: &str) -> Vec<String> {
        let mut root = Value::parse(DOC.to_string()).unwrap();
        let paths = Query::parse(expression).unwrap().paths(&root);
        paths.iter().map(|path| root.at_mut(path).unwrap().to_json(0)).collect()
    }

    #[test]
    fn children() {
        assert_eq!(find("$.info.title"), ["\"T\""]);
        assert_eq!(find("info.title"), ["\"T\""]);
        assert_eq!(find("$['info']['version']"), ["\"1.0.0\""]);
        assert_eq!(find("$.paths['/pets'].get.summary"), ["\"List\""]);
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
    fn indexes_and_unions() {
        assert_eq!(find("$.servers[0].url"), ["\"a\""]);
        assert_eq!(find("$.servers[-1].url"), ["\"b\""]);
        assert_eq!(find("$.servers[1,0].url"), ["\"b\"", "\"a\""]);
        assert_eq!(find("$.servers[2]"), [] as [&str; 0]);
        assert_eq!(find("$.info['title','version']"), ["\"T\"", "\"1.0.0\""]);
        assert_eq!(find("$.paths['/pets'].get.responses[404].description"), ["\"no\""]);
        // A quote after a backslash is a part of the key, and the comma after
        // the key still splits the union.
        let root = Value::parse(r#"{"info":{"it's":1,"title":"T","a,b":2}}"#.to_string()).unwrap();
        assert_eq!(Query::parse(r"$.info['it\'s','title']").unwrap().paths(&root).len(), 2);
        assert_eq!(Query::parse("$.info['a,b','title']").unwrap().paths(&root).len(), 2);
    }

    #[test]
    fn filters() {
        assert_eq!(find("$.servers[?(@.description == 'Dev')].url"), ["\"a\""]);
        assert_eq!(find("$.servers[?( @.description != \"Dev\" )].url"), ["\"b\""]);
        assert_eq!(find("$.paths.*[?(@.deprecated)].summary"), ["\"List\""]);
        assert_eq!(find("$.paths.*[?(!@.deprecated)].summary"), ["\"One\""]);
        assert_eq!(find("$.paths.*[?(@['x-weight'] >= 5)]"), ["{\"x-weight\":5}"]);
        assert_eq!(find("$.paths.*[?(@['x-weight'] > 5 || @.summary === 'One')].summary"), ["\"One\""]);
        assert_eq!(find("$.paths.*[?(@.deprecated == true && (@.summary == 'List'))].summary"), ["\"List\""]);
        assert_eq!(find("$..[?(@.url == 'b')].description"), ["\"Prod\""]);
        // A path that leads nowhere is not an error.
        assert_eq!(find("$..[?(@.a.b.c == 1)]"), [] as [&str; 0]);
    }

    #[test]
    fn errors() {
        for expression in ["$.", "$..", "$.a[", "$.a[]", "$.a[?(@.b ==)]", "$.a[?@.b]", "$.a[?(@.b ~ 1)]", "$.a[?(@.b == 1 2)]"] {
            assert!(Query::parse(expression).is_err(), "{expression}");
        }
    }
}
