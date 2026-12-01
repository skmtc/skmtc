//! A matcher that takes time linear in the text, for patterns that can make
//! a backtracking engine take exponential time, such as `^(?:[a-z]+,?)+$`.
//! Patterns come from the spec being linted, so anyone can write one.
//!
//! It answers only whether a pattern matches somewhere, and only for a
//! subset of JavaScript's syntax, which matches the same texts whichever way
//! alternatives are tried: no lookaround, no backreferences. `compile`
//! refuses the rest.

/// Characters as inclusive ranges: UTF-16 units without the `u` flag, code
/// points with it.
type Ranges = Vec<(u32, u32)>;

const MAX: u32 = 0x10FFFF;

#[derive(Clone, Copy)]
enum Assertion {
    Start,
    End,
    WordBoundary(bool),
}

enum Ast {
    Set(Ranges),
    Assert(Assertion),
    Cat(Vec<Ast>),
    Alt(Vec<Ast>),
    Repeat { body: Box<Ast>, min: u32, max: Option<u32> },
}

enum State {
    Set(Ranges, usize),
    Assert(Assertion, usize),
    Split(usize, usize),
    Match,
}

/// A pattern as a nondeterministic automaton.
pub struct Linear {
    states: Vec<State>,
    start: usize,
}

/// Counted repeats are written out, so they can make a pattern large.
const MAX_STATES: usize = 20_000;

fn complement(mut ranges: Ranges) -> Ranges {
    ranges.sort_unstable();
    let mut result = Vec::new();
    let mut next = 0;
    for (start, end) in ranges {
        if start > next {
            result.push((next, start - 1));
        }
        next = next.max(end + 1);
    }
    if next <= MAX {
        result.push((next, MAX));
    }
    result
}

fn digits() -> Ranges {
    vec![(0x30, 0x39)]
}

fn word() -> Ranges {
    vec![(0x30, 0x39), (0x41, 0x5A), (0x5F, 0x5F), (0x61, 0x7A)]
}

fn space() -> Ranges {
    vec![(0x9, 0xD), (0x20, 0x20), (0xA0, 0xA0), (0x1680, 0x1680), (0x2000, 0x200A), (0x2028, 0x2029), (0x202F, 0x202F), (0x205F, 0x205F), (0x3000, 0x3000), (0xFEFF, 0xFEFF)]
}

/// What `.` does not match.
fn line_terminators() -> Ranges {
    vec![(0xA, 0xA), (0xD, 0xD), (0x2028, 0x2029)]
}

/// `\d` and the like, by letter.
fn class_escape(c: char) -> Option<Ranges> {
    Some(match c {
        'd' => digits(),
        'D' => complement(digits()),
        'w' => word(),
        'W' => complement(word()),
        's' => space(),
        'S' => complement(space()),
        _ => return None,
    })
}

struct Parser<'a> {
    chars: std::iter::Peekable<std::str::Chars<'a>>,
    depth: u32,
}

/// One item of a character class.
enum Item {
    Char(u32),
    Class(Ranges),
}

impl Parser<'_> {
    fn eat(&mut self, c: char) -> bool {
        self.chars.next_if_eq(&c).is_some()
    }

    fn alternatives(&mut self) -> Option<Ast> {
        self.depth += 1;
        if self.depth > 100 {
            return None;
        }
        let mut alternatives = vec![self.sequence()?];
        while self.eat('|') {
            alternatives.push(self.sequence()?);
        }
        self.depth -= 1;
        Some(match alternatives.len() {
            1 => alternatives.remove(0),
            _ => Ast::Alt(alternatives),
        })
    }

    fn sequence(&mut self) -> Option<Ast> {
        let mut parts = Vec::new();
        while let Some(&c) = self.chars.peek() {
            if c == '|' || c == ')' {
                break;
            }
            let part = self.atom()?;
            parts.push(self.quantified(part)?);
        }
        Some(Ast::Cat(parts))
    }

    fn atom(&mut self) -> Option<Ast> {
        Some(match self.chars.next()? {
            '^' => Ast::Assert(Assertion::Start),
            '$' => Ast::Assert(Assertion::End),
            '.' => Ast::Set(complement(line_terminators())),
            '(' => {
                // `(?:` and plain groups; not lookaround or named groups.
                if self.eat('?') && !self.eat(':') {
                    return None;
                }
                let group = self.alternatives()?;
                if !self.eat(')') {
                    return None;
                }
                group
            }
            '[' => Ast::Set(self.class()?),
            '\\' => match *self.chars.peek()? {
                'b' | 'B' => Ast::Assert(Assertion::WordBoundary(self.chars.next()? == 'b')),
                _ => match self.escape()? {
                    Item::Char(c) => Ast::Set(vec![(c, c)]),
                    Item::Class(ranges) => Ast::Set(ranges),
                },
            },
            '*' | '+' | '?' | '{' | '}' | ']' => return None,
            c => Ast::Set(vec![(c as u32, c as u32)]),
        })
    }

    /// After a backslash.
    fn escape(&mut self) -> Option<Item> {
        let c = self.chars.next()?;
        if let Some(ranges) = class_escape(c) {
            return Some(Item::Class(ranges));
        }
        Some(Item::Char(match c {
            't' => 0x9,
            'n' => 0xA,
            'v' => 0xB,
            'f' => 0xC,
            'r' => 0xD,
            'x' => self.hex(2)?,
            'u' => self.hex(4)?,
            c if c.is_ascii_punctuation() || c == ' ' => c as u32,
            _ => return None,
        }))
    }

    fn hex(&mut self, count: usize) -> Option<u32> {
        (0..count).try_fold(0, |value, _| Some(value * 16 + self.chars.next()?.to_digit(16)?))
    }

    fn class(&mut self) -> Option<Ranges> {
        let negated = self.eat('^');
        let mut ranges = Vec::new();
        loop {
            let item = match self.chars.next()? {
                ']' => break,
                item => self.class_item(item)?,
            };
            match item {
                Item::Class(class) => {
                    // `[\w-x]`: what the hyphen means depends on the flags.
                    if self.chars.peek() == Some(&'-') && !self.ends_after_hyphen() {
                        return None;
                    }
                    ranges.extend(class);
                }
                Item::Char(start) if self.chars.peek() == Some(&'-') && !self.ends_after_hyphen() => {
                    self.chars.next();
                    let next = self.chars.next()?;
                    match self.class_item(next)? {
                        Item::Char(end) if end >= start => ranges.push((start, end)),
                        _ => return None,
                    }
                }
                Item::Char(c) => ranges.push((c, c)),
            }
        }
        Some(if negated { complement(ranges) } else { ranges })
    }

    fn class_item(&mut self, c: char) -> Option<Item> {
        match c {
            '\\' if self.chars.peek() == Some(&'b') => {
                self.chars.next();
                Some(Item::Char(0x8))
            }
            '\\' => self.escape(),
            c => Some(Item::Char(c as u32)),
        }
    }

    /// Whether the hyphen ahead is the last character of its class.
    fn ends_after_hyphen(&self) -> bool {
        let mut ahead = self.chars.clone();
        ahead.next();
        ahead.next() == Some(']')
    }

    fn quantified(&mut self, body: Ast) -> Option<Ast> {
        let (min, max) = match self.chars.peek() {
            Some('*') => (0, None),
            Some('+') => (1, None),
            Some('?') => (0, Some(1)),
            Some('{') => {
                self.chars.next();
                let bounds = self.bounds()?;
                return self.repeat(body, bounds);
            }
            _ => return Some(body),
        };
        self.chars.next();
        self.repeat(body, (min, max))
    }

    fn repeat(&mut self, body: Ast, (min, max): (u32, Option<u32>)) -> Option<Ast> {
        // A quantified assertion, which JavaScript mostly refuses.
        if matches!(body, Ast::Assert(_)) || max.is_some_and(|max| max < min) {
            return None;
        }
        // Lazy or not, the same texts match.
        self.eat('?');
        if matches!(self.chars.peek(), Some('*' | '+' | '?' | '{')) {
            return None;
        }
        Some(Ast::Repeat { body: Box::new(body), min, max })
    }

    /// `n}`, `n,}` or `n,m}`. Anything else is literal text in some cases.
    fn bounds(&mut self) -> Option<(u32, Option<u32>)> {
        let min = self.integer()?;
        let max = match self.eat(',') {
            false => Some(min),
            true if self.chars.peek() == Some(&'}') => None,
            true => Some(self.integer()?),
        };
        self.eat('}').then_some((min, max))
    }

    fn integer(&mut self) -> Option<u32> {
        let mut text = String::new();
        while let Some(c) = self.chars.next_if(char::is_ascii_digit) {
            text.push(c);
        }
        text.parse().ok()
    }
}

/// Whether a repeat has another repeat or a choice inside it, which is what
/// lets a backtracking engine try the same text in many ways.
fn can_blow_up(ast: &Ast, repeated: bool) -> bool {
    match ast {
        Ast::Set(_) | Ast::Assert(_) => false,
        Ast::Cat(parts) => parts.iter().any(|part| can_blow_up(part, repeated)),
        Ast::Alt(parts) => repeated || parts.iter().any(|part| can_blow_up(part, repeated)),
        Ast::Repeat { body, min, max } => {
            let varies = *max != Some(*min);
            (repeated && varies) || can_blow_up(body, repeated || max.is_none_or(|max| max > 4))
        }
    }
}

impl Linear {
    /// `None` unless the pattern can make a backtracking engine slow and is
    /// within the syntax understood here. It must be a valid pattern.
    pub fn compile(pattern: &str) -> Option<Linear> {
        // Without the `u` flag such a character is two units.
        if pattern.chars().any(|c| c.len_utf16() == 2) {
            return None;
        }
        let mut parser = Parser { chars: pattern.chars().peekable(), depth: 0 };
        let ast = parser.alternatives()?;
        if parser.chars.next().is_some() || !can_blow_up(&ast, false) {
            return None;
        }
        let mut linear = Linear { states: vec![State::Match], start: 0 };
        linear.start = linear.add(&ast, 0)?;
        Some(linear)
    }

    fn push(&mut self, state: State) -> Option<usize> {
        if self.states.len() >= MAX_STATES {
            return None;
        }
        self.states.push(state);
        Some(self.states.len() - 1)
    }

    /// Adds states for `ast` that lead on to `next`; returns the first.
    fn add(&mut self, ast: &Ast, next: usize) -> Option<usize> {
        match ast {
            Ast::Set(ranges) => self.push(State::Set(ranges.clone(), next)),
            Ast::Assert(assertion) => self.push(State::Assert(*assertion, next)),
            Ast::Cat(parts) => parts.iter().rev().try_fold(next, |next, part| self.add(part, next)),
            Ast::Alt(parts) => {
                let (last, rest) = parts.split_last()?;
                let last = self.add(last, next)?;
                rest.iter().rev().try_fold(last, |other, part| {
                    let part = self.add(part, next)?;
                    self.push(State::Split(part, other))
                })
            }
            Ast::Repeat { body, min, max } => {
                let mut first = match max {
                    None => {
                        let loop_state = self.push(State::Split(0, next))?;
                        let body = self.add(body, loop_state)?;
                        self.states[loop_state] = State::Split(body, next);
                        loop_state
                    }
                    Some(max) => (*min..*max).try_fold(next, |rest, _| {
                        let body = self.add(body, rest)?;
                        self.push(State::Split(body, next))
                    })?,
                };
                for _ in 0..*min {
                    first = self.add(body, first)?;
                }
                Some(first)
            }
        }
    }

    /// Whether the pattern matches somewhere in `text`.
    pub fn test(&self, text: &[u32]) -> bool {
        let mut current: Vec<usize> = Vec::new();
        let mut next: Vec<usize> = Vec::new();
        // The position each state was last reached at, plus one.
        let mut reached = vec![0usize; self.states.len()];
        let mut stack = Vec::new();
        for position in 0..=text.len() {
            stack.push(self.start);
            stack.append(&mut current);
            while let Some(state) = stack.pop() {
                if std::mem::replace(&mut reached[state], position + 1) == position + 1 {
                    continue;
                }
                match &self.states[state] {
                    State::Match => return true,
                    State::Set(ranges, then) => {
                        if text.get(position).is_some_and(|c| ranges.iter().any(|(start, end)| (start..=end).contains(&c))) {
                            next.push(*then);
                        }
                    }
                    State::Assert(assertion, then) => {
                        if holds(*assertion, text, position) {
                            stack.push(*then);
                        }
                    }
                    State::Split(a, b) => stack.extend([*a, *b]),
                }
            }
            std::mem::swap(&mut current, &mut next);
        }
        false
    }
}

fn holds(assertion: Assertion, text: &[u32], position: usize) -> bool {
    let is_word = |i: Option<usize>| i.and_then(|i| text.get(i)).is_some_and(|c| word().iter().any(|(start, end)| (start..=end).contains(&c)));
    match assertion {
        Assertion::Start => position == 0,
        Assertion::End => position == text.len(),
        Assertion::WordBoundary(expected) => (is_word(position.checked_sub(1)) != is_word(Some(position))) == expected,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test(pattern: &str, text: &str) -> Option<bool> {
        let units: Vec<u32> = text.encode_utf16().map(u32::from).collect();
        Linear::compile(pattern).map(|l| l.test(&units))
    }

    #[test]
    fn patterns_that_backtrack_exponentially_are_answered() {
        let text = format!("{}!", "a".repeat(5000));
        assert_eq!(test("^(?:[A-z0-9]+,?)+$", &text), Some(false));
        assert_eq!(test("^(a|a)*$", &text), Some(false));
        assert_eq!(test("^(a+){1,50}$", &"a".repeat(5000)), Some(true));
    }

    #[test]
    fn other_patterns_are_left_to_the_backtracking_engine() {
        for pattern in ["^[a-z]+$", "a|b", "^(ab){2}$", r"^(?=a)(b+)+$", r"^(a+)+\1$", r"(?<n>a+)+", r"^(\p{L}+)+$", "^(a+)+{$", r"^([\w-.]+)+$"] {
            assert!(Linear::compile(pattern).is_none(), "{pattern}");
        }
    }

    #[test]
    fn agrees_with_the_backtracking_engine() {
        let patterns = [
            r"^([a-c]+-?)+$",
            r"^(?:\d{1,3}\.){3}\d{1,3}$|^(x+)*$",
            r"(\w+\s*)+!",
            r"^([^,;]+[,;]?)*$",
            r"\b(a+b?)+\b",
            r"^(a{2,4}|b)+?c?$",
            r"^((?:[a-z][a-z-]*[a-z]|[a-z])\.)*com$",
            r"^(.|\n)*$",
            r"^(\.\.\/|[-_]+)+$",
        ];
        let alphabet = ["a", "b", "c", "x", "-", ".", ",", ";", "1", "23", " ", "!", "\n", "com", "é", "../", "_"];
        let mut seed = 7u32;
        for _ in 0..4000 {
            let mut next = |n: usize| {
                seed = seed.wrapping_mul(1_103_515_245).wrapping_add(12345);
                (seed >> 16) as usize % n
            };
            let text: String = (0..next(9)).map(|_| alphabet[next(alphabet.len())]).collect();
            for pattern in patterns {
                let units: Vec<u16> = text.encode_utf16().collect();
                let expected = regress::Regex::new(pattern).expect("a pattern").find_from_ucs2(&units, 0).next().is_some();
                assert_eq!(test(pattern, &text), Some(expected), "{pattern} on {text:?}");
            }
        }
    }
}
