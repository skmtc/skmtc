//! Runs rules over a document and turns their findings into results shaped
//! like `spectral lint -f json`.
//!
//! In part translated from `@stoplight/spectral-core`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use crate::doc::{Document, SourcePlace};
use crate::rules::{self, Finding};
use crate::ruleset::Ruleset;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Position {
    pub line: u32,
    /// -1 for an empty item in a YAML flow collection, as in Spectral.
    pub character: i32,
}

#[derive(Clone, Debug)]
pub struct LintResult {
    pub code: &'static str,
    /// Index into `Document::files`.
    pub file: u32,
    pub path: Vec<String>,
    pub message: String,
    pub severity: u8,
    pub start: Position,
    pub end: Position,
}

/// Runs every recommended rule whose formats match the document. Results are
/// deduplicated as Spectral's `prepareResults` does: by rule, path (or
/// range when the path is empty) and message.
pub fn lint(doc: &Document) -> Vec<LintResult> {
    lint_with(doc, &Ruleset::default())
}

/// `lint` with a ruleset.
pub fn lint_with(doc: &Document, ruleset: &Ruleset) -> Vec<LintResult> {
    lint_each(doc, ruleset, &mut |_, run| run())
}

/// `lint_with`, handing each step to `each(name, run)`, which must call `run`
/// once. The CLI times the steps this way; the library has no clock,
/// since `wasm32-unknown-unknown` (Workers) has none.
pub fn lint_each(doc: &Document, ruleset: &Ruleset, each: &mut dyn FnMut(&'static str, &mut dyn FnMut())) -> Vec<LintResult> {
    let formats = rules::formats_of(doc);
    let mut seen = std::collections::HashSet::new();
    let mut results = Vec::new();
    each("(parser and resolver)", &mut || results.extend(crate::diagnostics::document_diagnostics(doc)));
    if formats.is_empty() {
        results.push(unrecognized_format(doc));
    }
    results.retain_mut(|r| ruleset.parser_severity(r).map(|severity| r.severity = severity).is_some());
    for (i, rule) in rules::all_rules().filter(|(i, rule)| ruleset.runs(*i) && rule.formats.iter().any(|f| formats.contains(f))) {
        each(rule.code, &mut || {
            results.extend((rule.run)(doc).into_iter().filter_map(|finding| {
                let result = to_result(doc, rule, finding);
                let severity = ruleset.severity(i, &doc.files[result.file as usize].path, &result.path)?;
                Some(LintResult { severity, ..result })
            }));
        });
    }
    results
        .into_iter()
        .filter(|r| {
            let place = match r.path.is_empty() {
                true => format!("{:?}{:?}", r.start, r.end),
                false => r.path.join("\u{0}"),
            };
            seen.insert((r.code, r.file, place, r.message.clone()))
        })
        .collect()
}

/// What Spectral reports for a document none of the rules are for.
fn unrecognized_format(doc: &Document) -> LintResult {
    let (_, root) = doc.closest(&[]);
    let (start, end) = doc.range(root);
    let formats = "OpenAPI 2.0 (Swagger), OpenAPI 3.x, OpenAPI 3.0.x, OpenAPI 3.1.x, OpenAPI 3.2.x";
    let message = format!("The provided document does not match any of the registered formats [{formats}]");
    LintResult { code: "unrecognized-format", file: 0, path: Vec::new(), message, severity: 1, start, end }
}

fn to_result(doc: &Document, rule: &rules::Rule, finding: Finding) -> LintResult {
    let SourcePlace { file, path, location } = match rule.resolved {
        true => doc.source_location(&finding.path),
        false => {
            let (path, location) = doc.closest(&finding.path);
            SourcePlace { file: 0, path, location: Some(location) }
        }
    };
    let (start, end) = location.map_or_else(Default::default, |location| doc.range(location));
    // A message of `skmtc:edge-cases` ends with the address of the entry for
    // its rule, which has the reason and how to change the result.
    let message = match rule.code.starts_with("skmtc-") {
        true => format!("{} See {}#{}", finding.message, rules::EDGE_CASES_PAGE, rule.code),
        false => finding.message,
    };
    LintResult { code: rule.code, file, path, message, severity: rule.severity, start, end }
}

/// Serialises results as Spectral's JSON formatter does. `sources` are the
/// files' names.
pub fn to_json(results: &[LintResult], sources: &[&str]) -> String {
    let mut out = String::from("[");
    for (i, r) in results.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str("\n\t{\"code\":");
        push_json_string(&mut out, r.code);
        out.push(',');
        push_result_json(&mut out, r);
        out.push_str(",\"source\":");
        push_json_string(&mut out, sources[r.file as usize]);
        out.push('}');
    }
    out.push_str(if results.is_empty() { "]" } else { "\n]" });
    out
}

/// A result's members from `path` to `range`.
pub(crate) fn push_result_json(out: &mut String, r: &LintResult) {
    out.push_str("\"path\":[");
    for (i, segment) in r.path.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        push_json_string(out, segment);
    }
    out.push_str("],\"message\":");
    push_json_string(out, &r.message);
    out.push_str(&format!(
        ",\"severity\":{},\"range\":{{\"start\":{{\"line\":{},\"character\":{}}},\"end\":{{\"line\":{},\"character\":{}}}}}",
        r.severity, r.start.line, r.start.character, r.end.line, r.end.character
    ));
}

/// `JSON.stringify` of a string.
pub fn json_quote(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    push_json_string(&mut out, s);
    out
}

pub fn push_json_string(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}
