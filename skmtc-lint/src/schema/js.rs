//! JavaScript semantics the validator and its messages depend on: number
//! formatting, `JSON.stringify`, string length, Levenshtein distance and
//! regular expressions.

use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::HashMap;

use super::linear::Linear;
use crate::doc::{Document, IdHash, Kind};

/// `Number.prototype.toString()` for finite JSON numbers (and infinities).
pub fn number_to_string(v: f64) -> String {
    if v.is_nan() {
        return "NaN".to_string();
    }
    if v.is_infinite() {
        return if v > 0.0 { "Infinity" } else { "-Infinity" }.to_string();
    }
    if v == 0.0 {
        return "0".to_string();
    }
    let (digits, point) = shortest_digits(v.abs());
    let count = digits.len() as i32;
    let zeros = |n: i32| "0".repeat(n as usize);
    let text = match point {
        _ if (count..=21).contains(&point) => format!("{digits}{}", zeros(point - count)),
        1..=21 => format!("{}.{}", &digits[..point as usize], &digits[point as usize..]),
        -5..=0 => format!("0.{}{digits}", zeros(-point)),
        _ => {
            let (first, rest) = digits.split_at(1);
            let dot = if rest.is_empty() { "" } else { "." };
            format!("{first}{dot}{rest}e{}{}", if point > 0 { '+' } else { '-' }, (point - 1).abs())
        }
    };
    if v < 0.0 { format!("-{text}") } else { text }
}

/// The shortest digits that read back as `v`, and where the decimal point
/// goes. Of two equally close, JavaScript takes the even one; Rust need not.
fn shortest_digits(v: f64) -> (String, i32) {
    let split = |text: String| {
        let (mantissa, exponent) = text.split_once('e').unwrap_or((&text, "0"));
        (mantissa.replace('.', ""), exponent.parse::<i32>().unwrap_or(0) + 1)
    };
    let (digits, point) = split(format!("{v:e}"));
    // Values halfway between two shortest forms have this many digits.
    if digits.len() < 15 {
        return (digits, point);
    }
    let (exact, _) = split(format!("{v:.60e}"));
    let (below, rest) = exact.split_at(digits.len());
    let halfway = rest.starts_with('5') && rest[1..].bytes().all(|b| b == b'0');
    let below_is_even = below.bytes().last().is_some_and(|b| b % 2 == 0);
    if halfway && below_is_even { (below.to_string(), point) } else { (digits, point) }
}

/// The JSON number at `id` as JavaScript parses it.
pub fn number(doc: &Document, id: u32) -> f64 {
    let n = doc.node(id);
    doc.source[n.start as usize..n.end as usize].parse().unwrap_or(f64::NAN)
}

/// JavaScript orders an object's own keys with array-index keys first,
/// ascending, then the rest in insertion order. `JSON.stringify` and
/// `Object.keys` both follow it.
pub fn is_array_index(key: &str) -> bool {
    !key.is_empty() && (key == "0" || !key.starts_with('0')) && key.len() <= 10 && key.bytes().all(|b| b.is_ascii_digit()) && key.parse::<u64>().is_ok_and(|v| v < u32::MAX as u64)
}

/// Members of an object in JavaScript key order.
pub fn object_members(doc: &Document, id: u32) -> Vec<(Cow<'_, str>, u32)> {
    let members: Vec<_> = doc.object_entries(id).iter().map(|e| (doc.key_in(id, e), e.value)).collect();
    if !members.iter().any(|(k, _)| is_array_index(k)) {
        return members;
    }
    let (mut indices, rest): (Vec<_>, Vec<_>) = members.into_iter().partition(|(k, _)| is_array_index(k));
    indices.sort_by_key(|(k, _)| k.parse::<u64>().unwrap_or(0));
    indices.extend(rest);
    indices
}

/// `JSON.stringify(value)`, following `$ref`s as the resolved document would.
pub fn json_stringify(doc: &Document, id: u32) -> String {
    let id = doc.deref(id);
    let n = doc.node(id);
    match n.kind {
        Kind::Null => "null".to_string(),
        Kind::Bool => doc.source[n.start as usize..n.end as usize].to_string(),
        Kind::Number => number_to_string(number(doc, id)),
        Kind::String => crate::lint::json_quote(&doc.str_value(id).unwrap_or_default()),
        Kind::Array => format!("[{}]", doc.array_items(id).iter().map(|&i| json_stringify(doc, i)).collect::<Vec<_>>().join(",")),
        Kind::Object => format!(
            "{{{}}}",
            object_members(doc, id)
                .into_iter()
                .map(|(k, v)| format!("{}:{}", crate::lint::json_quote(&k), json_stringify(doc, v)))
                .collect::<Vec<_>>()
                .join(",")
        ),
    }
}

/// `typeof` for a JSON value.
pub fn type_of(kind: Kind) -> &'static str {
    match kind {
        Kind::Null | Kind::Array | Kind::Object => "object",
        Kind::Bool => "boolean",
        Kind::Number => "number",
        Kind::String => "string",
    }
}

/// AJV's `ucs2length`: string length in code points.
pub fn ucs2_length(s: &str) -> usize {
    s.chars().count()
}

/// `leven`: Levenshtein distance over UTF-16 code units.
pub fn leven(a: &str, b: &str) -> usize {
    let a: Vec<u16> = a.encode_utf16().collect();
    let b: Vec<u16> = b.encode_utf16().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.iter().enumerate() {
        let mut previous = row[0];
        row[0] = i + 1;
        for (j, cb) in b.iter().enumerate() {
            let current = row[j + 1];
            row[j + 1] = if ca == cb { previous } else { 1 + previous.min(row[j]).min(row[j + 1]) };
            previous = current;
        }
    }
    row[b.len()]
}

/// A compiled pattern, or `None` when it does not compile.
type Compiled = Option<std::rc::Rc<regress::Regex>>;

/// A pattern's linear-time matcher, if it needs one.
type CompiledLinear = Option<std::rc::Rc<Linear>>;

/// A schema object's keywords, by (document address, node, 2020-12, OAS 2,
/// `$ref` as a keyword).
type KeywordsKey = (usize, u32, bool, bool, bool);

/// What validation works out once per run instead of per use, as AJV does
/// at compile time: compiled regular expressions, and which keywords each
/// schema object has.
#[derive(Default)]
pub struct Cache {
    /// Patterns by flags, then by source, so a lookup needs no allocation.
    regexes: RefCell<HashMap<&'static str, HashMap<String, Compiled>>>,
    linear: RefCell<HashMap<String, CompiledLinear>>,
    keywords: RefCell<HashMap<KeywordsKey, std::rc::Rc<super::validate::Keywords>, IdHash>>,
}

impl Cache {
    /// A schema object's keywords, read on first use.
    pub fn keywords(&self, doc: &Document, schema: u32, opts: super::validate::Options) -> std::rc::Rc<super::validate::Keywords> {
        let key = (std::ptr::from_ref(doc) as usize, schema, opts.draft2020, opts.oas2, opts.ref_as_keyword);
        if let Some(found) = self.keywords.borrow().get(&key) {
            return found.clone();
        }
        let read = std::rc::Rc::new(super::validate::Keywords::read(doc, schema, opts));
        self.keywords.borrow_mut().insert(key, read.clone());
        read
    }

    /// `None` when the pattern does not compile, like `new RegExp` throwing.
    pub fn get(&self, pattern: &str, flags: &'static str) -> Option<std::rc::Rc<regress::Regex>> {
        if let Some(found) = self.regexes.borrow().get(flags).and_then(|by_source| by_source.get(pattern)) {
            return found.clone();
        }
        let compiled = regress::Regex::with_flags(pattern, flags).ok().map(std::rc::Rc::new);
        self.regexes.borrow_mut().entry(flags).or_default().insert(pattern.to_string(), compiled.clone());
        compiled
    }

    fn linear(&self, pattern: &str) -> CompiledLinear {
        if let Some(found) = self.linear.borrow().get(pattern) {
            return found.clone();
        }
        let compiled = Linear::compile(pattern).map(std::rc::Rc::new);
        self.linear.borrow_mut().insert(pattern.to_string(), compiled.clone());
        compiled
    }

    /// `regex.test(text)`; false when the pattern does not compile.
    pub fn test(&self, pattern: &str, flags: &'static str, text: &str) -> bool {
        let Some(regex) = self.get(pattern, flags) else { return false };
        if matches!(flags, "" | "u")
            && let Some(linear) = self.linear(pattern)
        {
            let units: Vec<u32> = match flags {
                "u" => text.chars().map(u32::from).collect(),
                _ => text.encode_utf16().map(u32::from).collect(),
            };
            return linear.test(&units);
        }
        match flags.contains('u') {
            true => regex.find(text).is_some(),
            false => {
                let units: Vec<u16> = text.encode_utf16().collect();
                regex.find_from_ucs2(&units, 0).next().is_some()
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_print_like_javascript() {
        assert_eq!(number_to_string(25.0), "25");
        assert_eq!(number_to_string(0.1), "0.1");
        assert_eq!(number_to_string(1e21), "1e+21");
        assert_eq!(number_to_string(1.5e-7), "1.5e-7");
        assert_eq!(number_to_string(-2.5), "-2.5");
        assert_eq!(number_to_string(1e-6), "0.000001");
        assert_eq!(number_to_string(123_456_789_012_345_680_000.0), "123456789012345680000");
        assert_eq!(number_to_string(5e-324), "5e-324");
        assert_eq!(number_to_string(f64::MAX), "1.7976931348623157e+308");
    }

    #[test]
    fn of_two_shortest_numbers_the_even_one_is_printed() {
        // Both …062 and …063 read back as this value, which is halfway.
        assert_eq!(number_to_string(99.997_222_900_390_63), "99.99722290039062");
    }

    #[test]
    fn stringify_puts_index_keys_first() {
        let doc = Document::parse_json(r#"{"b":1,"2":true,"a":[null,"x"],"1":{}}"#.to_string()).expect("json");
        assert_eq!(json_stringify(&doc, doc.root), r#"{"1":{},"2":true,"b":1,"a":[null,"x"]}"#);
    }

    #[test]
    fn leven_counts_edits() {
        assert_eq!(leven("kitten", "sitting"), 3);
        assert_eq!(leven("", "abc"), 3);
    }

    #[test]
    fn regexes_use_non_unicode_javascript_syntax() {
        let r = Cache::default();
        // `\-` outside a class and a lone `{` are only valid without `u`.
        assert!(r.test(r"^[a-z\-]+\-x$", "", "ab-c-x"));
        assert!(r.test(r"^a{$", "", "a{"));
        assert!(r.test("^.$", "", "é"));
        // Without `u`, `.` matches one UTF-16 unit, so an emoji is two.
        assert!(!r.test("^.$", "", "😀"));
        assert!(r.test("^..$", "", "😀"));
        assert!(r.get("(", "").is_none());
    }
}
