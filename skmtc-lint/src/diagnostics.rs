//! Results Spectral reports outside its rulesets: parser diagnostics (its
//! YAML parser warns on tabs and rejects duplicate keys, even in JSON) and
//! resolver errors for `$ref`s whose target does not exist.
//!
//! Spectral reports a `$ref` in another file with the range its path has in
//! the document itself, and often as if it were in yet another file. Here it
//! is reported where it stands.
//!
//! In part translated from `@stoplight/spectral-core`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use std::collections::HashSet;

use crate::doc::Document;
use crate::files::{File, JsonParser, Places};
use crate::lint::LintResult;
use crate::walk;

/// "Using tabs can lead to unpredictable results" at every tab outside a
/// string of a JSON document, as a zero-width warning.
fn tabs(doc: &Document, out: &mut Vec<LintResult>) {
    let end = doc.files.get(1).map_or(doc.source.len(), |next| next.text);
    let bytes = &doc.source.as_bytes()[..end];
    let mut in_string = false;
    let mut i = 0;
    while i < bytes.len() {
        match (in_string, bytes[i]) {
            (true, b'\\') => i += 1,
            (_, b'"') => in_string = !in_string,
            (false, b'\t') => {
                let at = doc.position(i as u32);
                let message = "Using tabs can lead to unpredictable results".to_string();
                out.push(LintResult { code: "parser", file: 0, path: Vec::new(), message, severity: 1, start: at, end: at });
            }
            _ => {}
        }
        i += 1;
    }
}

/// `'<pointer>' does not exist` for `$ref`s in the document to itself with no
/// target, and why those in and to other files find nothing. Once per message
/// (the resolver's errors go through `uniqBy(message)`).
fn missing_refs(doc: &Document, out: &mut Vec<LintResult>) {
    let mut reported = HashSet::new();
    let mut report = |file: u32, path: &[String], message: String| {
        if !reported.insert(message.clone()) {
            return;
        }
        let path: Vec<String> = path.iter().cloned().chain(["$ref".to_string()]).collect();
        let (_, location) = doc.closest_in(file, &path);
        let (start, end) = doc.range(location);
        out.push(LintResult { code: "invalid-ref", file, path, message, severity: 0, start, end });
    };
    walk::objects(doc, &mut |path, object| {
        if let Some(pointer) = doc.resolved_ref(object).filter(|p| p.file == 0 && p.target.is_none()) {
            report(0, &path.to_vec(), format!("'{}' does not exist", pointer.text));
        }
    });
    for error in doc.ref_errors() {
        report(error.file, &error.path, error.message.clone());
    }
}

/// Spectral's rulesets make a key that is no string an error, which is a
/// warning to the parser. They apply to the document itself only.
fn own_severity(file: usize, diagnostic: &LintResult) -> u8 {
    match file > 0 && diagnostic.message.starts_with("Mapping key must be a string scalar rather than") {
        true => 1,
        false => diagnostic.severity,
    }
}

pub fn document_diagnostics(doc: &Document) -> Vec<LintResult> {
    let mut out = parser_diagnostics(doc);
    missing_refs(doc, &mut out);
    out
}

/// What the parsers have to say.
pub fn parser_diagnostics(doc: &Document) -> Vec<LintResult> {
    let mut out = Vec::new();
    for (i, File { places, .. }) in doc.files.iter().enumerate() {
        match places {
            Places::Yaml(layout) => out.extend(layout.diagnostics.iter().map(|d| LintResult { file: i as u32, severity: own_severity(i, d), ..d.clone() })),
            // A JSON document is only read as one without duplicate keys.
            Places::Json { parser: JsonParser::Yaml, .. } if i == 0 => tabs(doc, &mut out),
            Places::Json { .. } => {}
        }
    }
    out
}
