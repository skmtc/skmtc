//! Unused reusable objects. These rules read the unresolved document, as
//! Spectral runs them with `resolved: false`.
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use std::collections::HashSet;

use super::Finding;
use crate::doc::{Document, Kind, pointer_to_path};

/// Every target in the document of a `$ref` in any file, as a decoded
/// pointer, in which a `/` in a key is like one between keys. Spectral's
/// resolver walks the whole document, unused parts included, so a component
/// referenced only from another unused component still counts as used. A
/// `$ref` inside its own target (a schema referring to itself) is circular:
/// the resolver adds no graph edge for it, so it does not count.
fn referenced(doc: &Document) -> HashSet<String> {
    doc.used_pointers().filter(|pointer| pointer.file == 0).map(|pointer| pointer.path.join("/")).collect()
}

/// `unreferencedReusableObject`: members of the object at `location` that
/// no `$ref` points at exactly.
fn unreferenced(doc: &Document, refs: &HashSet<String>, location: &[&str], message: &str) -> Vec<Finding> {
    let location: Vec<String> = location.iter().map(|s| s.to_string()).collect();
    let Some(container) = doc.node_at(&location).filter(|&c| doc.node(c).kind == Kind::Object) else {
        return Vec::new();
    };
    doc.object_entries(container)
        .iter()
        .map(|e| location.iter().cloned().chain([doc.key(e).into_owned()]).collect::<Vec<_>>())
        .map(|path| path.join("/"))
        .filter(|pointer| !refs.contains(pointer))
        // Spectral makes the path from the pointer, so a `/` in a key is
        // like one between keys here too.
        .map(|pointer| Finding { path: pointer_to_path(&format!("#/{pointer}")).unwrap_or_default(), message: message.to_string() })
        .collect()
}

const COMPONENT_TYPES: [&str; 8] = ["schemas", "responses", "parameters", "examples", "requestBodies", "headers", "links", "callbacks"];

pub fn oas3_unused_component(doc: &Document) -> Vec<Finding> {
    let has_components = doc.get(doc.root, "components").is_some_and(|c| doc.node(c).kind == Kind::Object);
    if !has_components {
        return Vec::new();
    }
    let refs = referenced(doc);
    COMPONENT_TYPES
        .iter()
        .flat_map(|t| unreferenced(doc, &refs, &["components", t], "Potentially unused component has been detected."))
        .collect()
}

pub fn oas2_unused_definition(doc: &Document) -> Vec<Finding> {
    unreferenced(doc, &referenced(doc), &["definitions"], "Potentially unused definition has been detected.")
}
