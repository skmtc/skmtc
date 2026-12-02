//! The wasm exports, with no wasm-bindgen, in the way of `skmtc-overlays`.
//!
//! A host calls `start` with the document, `convert` with the version to
//! convert to, and `finish` for the JSON of the result.

use std::cell::RefCell;

use skmtc_overlays::value::{Value, push_json_string};

use crate::convert::convert as convert_document;
use crate::version::Version;

thread_local! {
    /// The document, and the length of its source: about the length of the
    /// JSON that `finish` writes.
    static DOCUMENT: RefCell<Option<(Value, usize)>> = const { RefCell::new(None) };
}

/// Allocates `len` bytes for the host to copy text into.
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

/// A buffer for the host: `[len: u32 little-endian][text]`, from text that
/// starts with four bytes of room for the length. The host frees it with
/// `free(ptr, len + 4)`.
fn give_prefixed(text: String) -> *mut u8 {
    let mut out = text.into_bytes();
    let len = (out.len() - 4) as u32;
    out[..4].copy_from_slice(&len.to_le_bytes());
    let mut out = out.into_boxed_slice();
    let ptr = out.as_mut_ptr();
    std::mem::forget(out);
    ptr
}

fn give(text: &str) -> *mut u8 {
    let mut out = String::with_capacity(text.len() + 4);
    out.push_str("\0\0\0\0");
    out.push_str(text);
    give_prefixed(out)
}

/// Starts with a document: `len` bytes of JSON or YAML at `ptr` (taking
/// ownership). Returns null, or a buffer with the reason that the document
/// cannot be read.
#[unsafe(no_mangle)]
pub extern "C" fn start(ptr: *mut u8, len: usize) -> *mut u8 {
    let document = text(ptr, len).ok_or_else(|| "The document is not UTF-8.".to_string()).and_then(Value::parse_document);
    match document {
        Ok(document) => {
            DOCUMENT.set(Some((document, len)));
            std::ptr::null_mut()
        }
        Err(error) => {
            DOCUMENT.set(None);
            give(&error)
        }
    }
}

/// Converts the document to a version: 20, 30, 31 or 32 for 2.0, 3.0, 3.1
/// and 3.2. Returns a buffer with
/// `{"error": string | null, "from": string | null, "to": string | null, "notes": [Note]}`,
/// or null when there is no document.
#[unsafe(no_mangle)]
pub extern "C" fn convert(to: u32) -> *mut u8 {
    let Some((mut document, source_len)) = DOCUMENT.take() else { return std::ptr::null_mut() };
    let target = match to {
        20 => Some(Version::V2_0),
        30 => Some(Version::V3_0),
        31 => Some(Version::V3_1),
        32 => Some(Version::V3_2),
        _ => None,
    };
    let result = match target {
        Some(target) => convert_document(&mut document, target),
        None => Err(format!("{to} is not a version: give 20, 30, 31 or 32.")),
    };
    DOCUMENT.set(Some((document, source_len)));

    let mut out = String::new();
    match result {
        Ok(converted) => {
            out.push_str(&format!("{{\"error\":null,\"from\":\"{}\",\"to\":\"{}\",\"notes\":[", converted.from.minor(), converted.to.minor()));
            for (i, note) in converted.notes.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                note.push_json(&mut out);
            }
            out.push_str("]}");
        }
        Err(error) => {
            out.push_str("{\"error\":");
            push_json_string(&mut out, &error);
            out.push_str(",\"from\":null,\"to\":null,\"notes\":[]}");
        }
    }
    give(&out)
}

/// Returns a buffer with the document as JSON, with lines and `indent`
/// spaces for each level when `indent` is above 0. Null when there is no
/// document. The document is gone after this.
#[unsafe(no_mangle)]
pub extern "C" fn finish(indent: usize) -> *mut u8 {
    match DOCUMENT.take() {
        Some((document, source_len)) => {
            let mut out = String::with_capacity(source_len + 4);
            out.push_str("\0\0\0\0");
            document.push_json(indent, &mut out);
            give_prefixed(out)
        }
        None => std::ptr::null_mut(),
    }
}

/// Frees a buffer from here.
#[unsafe(no_mangle)]
pub extern "C" fn free(ptr: *mut u8, len: usize) {
    // SAFETY: `ptr` and `len` describe a boxed slice that was leaked here.
    drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) });
}
