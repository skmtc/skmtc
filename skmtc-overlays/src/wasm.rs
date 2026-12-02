//! The wasm exports, with no wasm-bindgen, in the way of `skmtc-lint`.
//!
//! A host calls `start` with the document, `apply` with each Overlay
//! document in order, and `finish` for the JSON of the result.

use std::cell::RefCell;

use crate::overlay::{OverlayReport, apply_overlay};
use crate::value::Value;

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

/// A buffer for the host: `[len: u32 little-endian][text]`. It frees it with
/// `free(ptr, len + 4)`.
fn give(text: &str) -> *mut u8 {
    let mut out = String::with_capacity(text.len() + 4);
    out.push_str("\0\0\0\0");
    out.push_str(text);
    give_prefixed(out)
}

/// `give` for text that starts with four bytes of room for its length, so a
/// long text is not copied again.
fn give_prefixed(text: String) -> *mut u8 {
    let mut out = text.into_bytes();
    let len = (out.len() - 4) as u32;
    out[..4].copy_from_slice(&len.to_le_bytes());
    let mut out = out.into_boxed_slice();
    let ptr = out.as_mut_ptr();
    std::mem::forget(out);
    ptr
}

/// Starts with a document: `len` bytes of JSON or YAML at `ptr` (taking
/// ownership). Returns null, or a buffer with the reason that the document
/// cannot be read: it is not UTF-8, or it has a syntax error.
#[unsafe(no_mangle)]
pub extern "C" fn start(ptr: *mut u8, len: usize) -> *mut u8 {
    let document = text(ptr, len).ok_or_else(|| "The document is not UTF-8.".to_string()).and_then(Value::parse);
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

/// Applies an Overlay document: `len` bytes of JSON or YAML at `ptr` (taking
/// ownership). Returns a buffer with `OverlayReport::to_json`, or null when
/// there is no document.
#[unsafe(no_mangle)]
pub extern "C" fn apply(ptr: *mut u8, len: usize) -> *mut u8 {
    let overlay = text(ptr, len).ok_or_else(|| "The overlay is not UTF-8.".to_string()).and_then(Value::parse);
    DOCUMENT.with_borrow_mut(|document| match (document, overlay) {
        (None, _) => std::ptr::null_mut(),
        (Some((document, _)), Ok(overlay)) => give(&apply_overlay(document, &overlay).to_json()),
        (Some(_), Err(error)) => give(&OverlayReport::failed(error).to_json()),
    })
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
    // SAFETY: `ptr` and `len` describe a boxed slice `give` leaked.
    drop(unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) });
}
