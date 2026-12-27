//! The exports, with no wasm-bindgen, so that a host can make a new instance
//! after a file that runs one out of stack. `deno/format/src/oxfmt.ts` calls
//! them.

/// Allocates `len` bytes for the host to write a text to.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    give(vec![0; len])
}

/// Frees `len` bytes at `ptr`, of an answer. The name is not `free`, which the
/// standard library uses.
///
/// # Safety
/// `ptr` is from `format`, and `len` is the length of the whole answer.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn release(ptr: *mut u8, len: usize) {
    // SAFETY: the caller has `ptr` and `len` from `give`.
    drop(unsafe { take(ptr, len) });
}

/// Formats a file. Takes ownership of the three texts, each from `alloc`. The
/// answer is `[len: u32 little-endian][ok: u8][text]`, where `ok` is 1 for a
/// formatted text and 0 for an error message. The host releases `len + 5` bytes.
///
/// # Safety
/// Each pointer is from `alloc` with the length after it.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn format(
    path: *mut u8,
    path_len: usize,
    code: *mut u8,
    code_len: usize,
    options: *mut u8,
    options_len: usize,
) -> *mut u8 {
    // SAFETY: the caller has each pointer and length from `alloc`.
    let texts = unsafe {
        [
            take(path, path_len),
            take(code, code_len),
            take(options, options_len),
        ]
        .map(String::from_utf8)
    };

    let result = match texts {
        [Ok(path), Ok(code), Ok(options)] => crate::format_text(&path, &code, &options),
        _ => Err("the text is not UTF-8".to_owned()),
    };
    let (ok, text) = match result {
        Ok(text) => (1, text),
        Err(message) => (0, message),
    };

    let len = u32::try_from(text.len()).expect("wasm memory has 32-bit lengths");
    let mut answer = Vec::with_capacity(text.len() + 5);
    answer.extend_from_slice(&len.to_le_bytes());
    answer.push(ok);
    answer.extend_from_slice(text.as_bytes());
    give(answer)
}

fn give(bytes: Vec<u8>) -> *mut u8 {
    Box::into_raw(bytes.into_boxed_slice()).cast()
}

/// # Safety
/// `ptr` is from `give`, with `len` bytes.
unsafe fn take(ptr: *mut u8, len: usize) -> Vec<u8> {
    // SAFETY: as above.
    unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) }.into_vec()
}
