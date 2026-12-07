//! I-Regexp (RFC 9485): the regular expressions of the `match` and `search`
//! functions of JSONPath.
//!
//! A pattern is checked against the grammar of RFC 9485, and written as an
//! ECMAScript pattern for the `u` flag, as section 5.3 of the RFC says. The
//! `regress` crate, which `skmtc-lint` has for its YAML reader, runs it.

/// A pattern that is ready to run.
#[derive(Debug)]
pub struct IRegexp {
    /// Matches the full text.
    full: regress::Regex,
    /// Matches a part of the text.
    part: regress::Regex,
}

impl IRegexp {
    /// `None` when `pattern` is not an I-Regexp.
    pub fn new(pattern: &str) -> Option<IRegexp> {
        let script = translate(pattern)?;
        Some(IRegexp {
            full: regress::Regex::with_flags(&format!("^(?:{script})$"), "u").ok()?,
            part: regress::Regex::with_flags(&script, "u").ok()?,
        })
    }

    /// The pattern matches all of `text`.
    pub fn matches(&self, text: &str) -> bool {
        self.full.find(text).is_some()
    }

    /// The pattern matches a part of `text`.
    pub fn searches(&self, text: &str) -> bool {
        self.part.find(text).is_some()
    }
}

/// The ECMAScript pattern for an I-Regexp. `None` when `pattern` is not one.
fn translate(pattern: &str) -> Option<String> {
    let mut reader = Reader { chars: pattern.chars().collect(), at: 0, out: String::with_capacity(pattern.len() + 8) };
    reader.regexp()?;
    (reader.at == reader.chars.len()).then_some(reader.out)
}

struct Reader {
    chars: Vec<char>,
    at: usize,
    out: String,
}

impl Reader {
    fn peek(&self) -> Option<char> {
        self.chars.get(self.at).copied()
    }

    fn next(&mut self) -> Option<char> {
        let char = self.peek()?;
        self.at += 1;
        Some(char)
    }

    fn eat(&mut self, char: char) -> Option<()> {
        (self.peek() == Some(char)).then(|| self.at += 1)
    }

    /// `i-regexp = branch *( "|" branch )`
    fn regexp(&mut self) -> Option<()> {
        self.branch()?;
        while self.eat('|').is_some() {
            self.out.push('|');
            self.branch()?;
        }
        Some(())
    }

    /// `branch = *piece`
    fn branch(&mut self) -> Option<()> {
        while !matches!(self.peek(), None | Some('|' | ')')) {
            self.atom()?;
            self.quantifier()?;
        }
        Some(())
    }

    /// `atom = NormalChar / charClass / ( "(" i-regexp ")" )`
    fn atom(&mut self) -> Option<()> {
        match self.next()? {
            '(' => {
                self.out.push_str("(?:");
                self.regexp()?;
                self.eat(')')?;
                self.out.push(')');
            }
            // Section 5.3: a dot outside a class is any character but a
            // line feed and a carriage return.
            '.' => self.out.push_str("[^\\n\\r]"),
            '\\' => self.escape(false)?,
            '[' => self.class()?,
            // These are not a NormalChar.
            '*' | '+' | '?' | ']' | '{' | '|' | '}' | ')' => return None,
            // Every other character goes on as it is. That includes `^` and
            // `$`: section 5.3 changes only the dot, so each of the two is
            // the start or the end of the text, as in ECMAScript. The
            // JSONPath Compliance Test Suite has them so.
            char => self.out.push(char),
        }
        Some(())
    }

    /// `quantifier = ( "*" / "+" / "?" ) / "{" digits [ "," [ digits ] ] "}"`,
    /// or nothing.
    fn quantifier(&mut self) -> Option<()> {
        match self.peek() {
            Some(char @ ('*' | '+' | '?')) => {
                self.at += 1;
                self.out.push(char);
            }
            Some('{') => {
                self.at += 1;
                self.out.push('{');
                self.digits()?;
                if self.eat(',').is_some() {
                    self.out.push(',');
                    if self.peek().is_some_and(|char| char.is_ascii_digit()) {
                        self.digits()?;
                    }
                }
                self.eat('}')?;
                self.out.push('}');
            }
            _ => {}
        }
        Some(())
    }

    /// One digit or more.
    fn digits(&mut self) -> Option<()> {
        let start = self.at;
        while let Some(char) = self.peek().filter(char::is_ascii_digit) {
            self.at += 1;
            self.out.push(char);
        }
        (self.at > start).then_some(())
    }

    /// What follows a backslash: a SingleCharEsc, `\p{…}` or `\P{…}`.
    fn escape(&mut self, in_class: bool) -> Option<()> {
        match self.next()? {
            // ECMAScript with the `u` flag has `\-` only in a class.
            '-' => self.out.push_str(if in_class { "\\-" } else { "-" }),
            char @ ('(' | ')' | '*' | '+' | '.' | '?' | '[' | '\\' | ']' | '^' | 'n' | 'r' | 't' | '{' | '|' | '}') => {
                self.out.push('\\');
                self.out.push(char);
            }
            kind @ ('p' | 'P') => {
                self.eat('{')?;
                let major = self.next()?;
                let minor = self.next()?;
                let minors = match major {
                    'L' => "lmotu",
                    'M' => "cen",
                    'N' => "dlo",
                    'P' => "cdefios",
                    'Z' => "lps",
                    'S' => "ckmo",
                    'C' => "cfno",
                    _ => return None,
                };
                self.out.push('\\');
                self.out.push(kind);
                self.out.push('{');
                self.out.push(major);
                if minor != '}' {
                    if !minors.contains(minor) {
                        return None;
                    }
                    self.out.push(minor);
                    self.eat('}')?;
                }
                self.out.push('}');
            }
            _ => return None,
        }
        Some(())
    }

    /// `charClassExpr = "[" [ "^" ] ( "-" / CCE1 ) *CCE1 [ "-" ] "]"`, after
    /// its `[`.
    fn class(&mut self) -> Option<()> {
        self.out.push('[');
        if self.eat('^').is_some() {
            self.out.push('^');
        }
        if self.eat('-').is_some() {
            self.out.push_str("\\-");
        } else {
            self.class_item()?;
        }
        loop {
            match self.peek()? {
                ']' => break,
                // A `-` that starts no range is the last of the class.
                '-' => {
                    self.at += 1;
                    self.out.push_str("\\-");
                    if self.peek() != Some(']') {
                        return None;
                    }
                }
                _ => self.class_item()?,
            }
        }
        self.at += 1;
        self.out.push(']');
        Some(())
    }

    /// `CCE1 = ( CCchar [ "-" CCchar ] ) / charClassEsc`
    fn class_item(&mut self) -> Option<()> {
        if self.class_char()? {
            return Some(());
        }
        let range = self.peek() == Some('-') && self.chars.get(self.at + 1).is_some_and(|&char| char != ']');
        if range {
            self.at += 1;
            self.out.push('-');
            if self.class_char()? {
                return None;
            }
        }
        Some(())
    }

    /// A CCchar or a charClassEsc. `true` for a charClassEsc, which is not
    /// an end of a range.
    fn class_char(&mut self) -> Option<bool> {
        match self.next()? {
            '\\' => {
                let property = matches!(self.peek(), Some('p' | 'P'));
                self.escape(true)?;
                Some(property)
            }
            '-' | '[' | ']' => None,
            char => {
                self.out.push(char);
                Some(false)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_full_text_and_searches_a_part() {
        let pattern = IRegexp::new("a.c").unwrap();
        assert!(pattern.matches("abc"));
        assert!(!pattern.matches("xabcx"));
        assert!(pattern.searches("xabcx"));
        assert!(!pattern.matches("a\nc"));
    }

    #[test]
    fn a_caret_and_a_dollar_are_the_start_and_the_end() {
        assert!(IRegexp::new("^ab$").unwrap().matches("ab"));
        assert!(IRegexp::new("^b").unwrap().searches("bc"));
        assert!(!IRegexp::new("^b").unwrap().searches("abc"));
        assert!(IRegexp::new("[^^]").unwrap().matches("a"));
        assert!(!IRegexp::new("[^^]").unwrap().matches("^"));
    }

    #[test]
    fn classes_ranges_and_quantifiers() {
        assert!(IRegexp::new("[a-c-]{2,3}").unwrap().matches("a-c"));
        assert!(IRegexp::new("[-a]+").unwrap().matches("-a"));
        assert!(IRegexp::new("\\p{Lu}\\P{L}?").unwrap().matches("É1"));
        assert!(IRegexp::new("(ab|c)*\\.\\-").unwrap().matches("abc.-"));
        assert!(IRegexp::new("").unwrap().matches(""));
    }

    #[test]
    fn refuses_what_is_not_an_i_regexp() {
        for pattern in ["\\d", "a**", "(a", "a)", "[]", "[a-\\p{L}]", "\\p{Xx}", "\\p{L", "a{,2}", "(?=a)", "\\1", "a]", "[a", "\\b", "[z-a]"] {
            assert!(IRegexp::new(pattern).is_none(), "{pattern}");
        }
    }
}
