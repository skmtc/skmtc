//! Minimal wasm exports, with no wasm-bindgen, so the host can measure linear
//! memory directly. Linear memory never shrinks, so its size after a call is
//! the peak the call needed, which is what Workers' 128 MB limit counts.
//!
//! `lint` and `report` take one document. A host with files uses `start`, then `wanted`
//! with `add` or `add_failed` for each file until there are none, and
//! `finish`.

use std::cell::RefCell;

use crate::doc::Document;
use crate::session::Session;

thread_local! {
    static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) };
}

/// Allocates `len` bytes for the host to copy the source into.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// The text the host wrote to `len` bytes at `ptr`, which it has from
/// `alloc(len)`. `None` when it is not UTF-8.
fn text(ptr: *mut u8, len: usize) -> Option<String> {
    // SAFETY: `ptr` came from `alloc(len)` and the host wrote `len` bytes.
    let bytes = unsafe { Vec::from_raw_parts(ptr, len, len) };
    String::from_utf8(bytes).ok()
}

/// A buffer for the host: `[len: u32 little-endian][json]`. It frees it with
/// `free(ptr, len + 4)`.
fn give(json: &str) -> *mut u8 {
    let mut out = Vec::with_capacity(json.len() + 4);
    out.extend_from_slice(&(json.len() as u32).to_le_bytes());
    out.extend_from_slice(json.as_bytes());
    let mut out = out.into_boxed_slice();
    let ptr = out.as_mut_ptr();
    std::mem::forget(out);
    ptr
}

/// Lints `len` bytes of JSON or YAML at `ptr` (taking ownership) and returns
/// a buffer with the results as JSON, or null for input that is not UTF-8 or
/// that the parser gives up on.
#[unsafe(no_mangle)]
pub extern "C" fn lint(ptr: *mut u8, len: usize) -> *mut u8 {
    let Some(source) = text(ptr, len) else { return std::ptr::null_mut() };
    let Ok(doc) = Document::parse(source) else { return std::ptr::null_mut() };
    give(&crate::lint::to_json(&crate::lint::lint(&doc), &[""]))
}

/// `lint`, with the results grouped by rule: up to `limit` of each from
/// `offset` on, or of the one rule whose name is at `rule`.
#[unsafe(no_mangle)]
pub extern "C" fn report(ptr: *mut u8, len: usize, rule: *mut u8, rule_len: usize, offset: usize, limit: usize) -> *mut u8 {
    let source = text(ptr, len);
    let rule = if rule_len == 0 { None } else { text(rule, rule_len) }.unwrap_or_default();
    let Some(Ok(doc)) = source.map(Document::parse) else { return std::ptr::null_mut() };
    let results = crate::lint::lint(&doc);
    drop(doc);
    give(&crate::report::to_json(&results, &crate::report::Page { rule: &rule, offset, limit }))
}

/// Starts with a document and its absolute path. Returns 0, or -1 for input
/// that is not UTF-8 or that the parser gives up on.
#[unsafe(no_mangle)]
pub extern "C" fn start(path: *mut u8, path_len: usize, source: *mut u8, source_len: usize) -> i32 {
    let (path, source) = (text(path, path_len), text(source, source_len));
    let session = path.zip(source).and_then(|(path, source)| Session::new(&path, source).ok());
    let code = if session.is_some() { 0 } else { -1 };
    SESSION.set(session);
    code
}

/// Adds the ruleset to lint with.
#[unsafe(no_mangle)]
pub extern "C" fn set_ruleset(path: *mut u8, path_len: usize, source: *mut u8, source_len: usize) {
    let (path, source) = (text(path, path_len), text(source, source_len));
    with_session(|session| session.set_ruleset(&path.unwrap_or_default(), source.unwrap_or_default()));
}

/// Returns a buffer with the paths of the files to add, as a JSON array.
#[unsafe(no_mangle)]
pub extern "C" fn wanted() -> *mut u8 {
    let mut json = String::from("[");
    with_session(|session| {
        for (i, path) in session.wanted().iter().enumerate() {
            if i > 0 {
                json.push(',');
            }
            crate::lint::push_json_string(&mut json, path);
        }
    });
    json.push(']');
    give(&json)
}

/// Adds a file.
#[unsafe(no_mangle)]
pub extern "C" fn add(path: *mut u8, path_len: usize, source: *mut u8, source_len: usize) {
    let (path, source) = (text(path, path_len), text(source, source_len));
    with_session(|session| session.add(&path.unwrap_or_default(), source.ok_or_else(|| "The file is not UTF-8.".to_string())));
}

/// Says why a file cannot be added.
#[unsafe(no_mangle)]
pub extern "C" fn add_failed(path: *mut u8, path_len: usize, message: *mut u8, message_len: usize) {
    let (path, message) = (text(path, path_len), text(message, message_len));
    with_session(|session| session.add(&path.unwrap_or_default(), Err(message.unwrap_or_default())));
}

/// Lints what was added and returns a buffer with `Ready::outcome_json`, or
/// null when there is no session.
#[unsafe(no_mangle)]
pub extern "C" fn finish() -> *mut u8 {
    match SESSION.take() {
        Some(session) => give(&session.ready().outcome_json()),
        None => std::ptr::null_mut(),
    }
}

fn with_session(work: impl FnOnce(&mut Session)) {
    SESSION.with_borrow_mut(|session| {
        if let Some(session) = session {
            work(session);
        }
    });
}

/// Frees a buffer from here.
#[unsafe(no_mangle)]
pub extern "C" fn free(ptr: *mut u8, len: usize) {
    // SAFETY: `ptr` and `len` describe a boxed slice `give` leaked.
    drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) });
}

/// Parses `len` bytes at `ptr` (taking ownership). Returns the node count,
/// or -1 for invalid UTF-8 and -2 for what the parser gives up on.
#[unsafe(no_mangle)]
pub extern "C" fn parse(ptr: *mut u8, len: usize) -> i64 {
    let Some(source) = text(ptr, len) else { return -1 };
    match Document::parse(source) {
        Ok(doc) => doc.nodes.len() as i64,
        Err(_) => -2,
    }
}
