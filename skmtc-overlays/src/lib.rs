//! OpenAPI Overlays (1.0.0): applies the actions of an Overlay document to
//! an OpenAPI document.
//!
//! A document is read with the parser of `skmtc-lint` (JSON and YAML) into a
//! tree that can change (`value`). `jsonpath` finds the targets of an action,
//! `overlay` applies the actions, and the result is written as JSON.
//!
//! `jsonpath` and `overlay` are a translation of `@skmtc/openapi-overlays`
//! (`deno/openapi-overlays`), which is a port of openapi-overlays-js.
//! `overlay` says where the two differ.

pub mod json;
pub mod jsonpath;
pub mod overlay;
pub mod value;

#[cfg(all(target_arch = "wasm32", feature = "wasm-exports"))]
mod wasm;
