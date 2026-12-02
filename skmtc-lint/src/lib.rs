//! A Rust port of Spectral, aimed at linting large OpenAPI documents fast
//! and within Cloudflare Workers' 128 MB memory limit.
//!
//! It is in part a translation of Spectral and of the projects it is built
//! with. THIRD_PARTY_NOTICES.md has their copyright notices and licenses.

pub mod diagnostics;
pub mod doc;
pub mod files;
pub mod lint;
pub mod rules;
pub mod report;
pub mod ruleset;
pub mod schema;
pub mod session;
pub mod walk;
pub mod yaml;

#[cfg(all(target_arch = "wasm32", feature = "wasm-exports"))]
mod wasm;
