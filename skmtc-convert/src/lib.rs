//! Converts an OpenAPI document between versions 2.0, 3.0, 3.1 and 3.2, up
//! and down.
//!
//! A conversion is a chain of steps between neighbor versions
//! (`steps`): 2.0 to 3.2 runs 2.0 to 3.0, 3.0 to 3.1 and 3.1 to 3.2. Each
//! step changes the document in place and adds a `Note` for each thing that
//! the target version cannot say, so the caller knows what was lost.
//!
//! `convert` is the entry point for Rust. `wasm` has the exports for a host
//! such as the CLI or a server.

pub mod convert;
pub mod note;
pub mod steps;
pub mod util;
pub mod version;

pub use convert::{Converted, convert};
pub use note::{Level, Note};
pub use skmtc_overlays::value::Value;
pub use version::Version;

#[cfg(target_arch = "wasm32")]
mod wasm;
