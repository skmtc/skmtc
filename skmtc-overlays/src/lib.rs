//! OpenAPI Overlays (1.0, 1.1 and 1.2): applies the actions of an Overlay
//! document to an OpenAPI document.
//!
//! A document is read with the parser of `skmtc-lint` (JSON and YAML) into a
//! tree that can change (`value`). `document` checks that a document is an
//! Overlay of its version and gives its actions. `jsonpath` finds the
//! targets of an action with the JSONPath of RFC 9535, whose `match` and
//! `search` have the regular expressions of RFC 9485 (`iregexp`). `overlay`
//! applies the actions, and the result is written as JSON.

pub mod document;
pub mod iregexp;
pub mod json;
pub mod jsonpath;
pub mod overlay;
pub mod value;

#[cfg(all(target_arch = "wasm32", feature = "wasm-exports"))]
mod wasm;
