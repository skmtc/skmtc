//! `oasSecurityDefined` on `#SecurityRequirementObject`
//! (`$.security[*]` and `#OperationObject.security[*]`).
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::Finding;
use super::oas::{OBJECT_PROTOTYPE_KEYS, children, operation_objects};
use crate::doc::{Document, Kind};

/// `key in object` for a plain JS object, prototype keys included.
fn js_in(doc: &Document, object: u32, key: &str) -> bool {
    OBJECT_PROTOTYPE_KEYS.contains(&key) || doc.get(object, key).is_some()
}

fn is_object(doc: &Document, id: Option<u32>) -> Option<u32> {
    id.filter(|&i| doc.node(i).kind == Kind::Object)
}

/// Requirement objects with their paths, from the resolved document.
fn requirements(doc: &Document) -> Vec<(Vec<String>, u32)> {
    let in_list = |base: Vec<String>, list: Option<u32>| {
        list.map(|l| doc.deref(l))
            .map(|l| {
                children(doc, l)
                    .into_iter()
                    .map(|(i, r)| (base.iter().cloned().chain(["security".to_string(), i]).collect(), doc.deref(r)))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default()
    };
    let mut found = in_list(Vec::new(), doc.get(doc.root, "security"));
    for (base, op) in operation_objects(doc).into_iter().filter(|(_, op)| doc.node(*op).kind == Kind::Object) {
        found.extend(in_list(base, doc.get(op, "security")));
    }
    found
}

/// The function's input schema: an object whose values are arrays of strings.
fn scopes_by_scheme(doc: &Document, requirement: u32) -> Option<Vec<(String, Vec<String>)>> {
    if doc.node(requirement).kind != Kind::Object {
        return None;
    }
    doc.object_entries(requirement)
        .iter()
        .map(|e| {
            let list = doc.deref(e.value);
            if doc.node(list).kind != Kind::Array {
                return None;
            }
            let scopes = doc.array_items(list).iter().map(|&s| doc.str_value(doc.deref(s)).map(|s| s.into_owned())).collect::<Option<Vec<_>>>()?;
            Some((doc.key(e).into_owned(), scopes))
        })
        .collect()
}

fn scope_defined(doc: &Document, version: u8, scheme: Option<u32>, scope: &str) -> bool {
    let Some(scheme) = is_object(doc, scheme) else { return false };
    match version {
        2 => is_object(doc, doc.get(scheme, "scopes")).is_some_and(|s| js_in(doc, s, scope)),
        _ => is_object(doc, doc.get(scheme, "flows")).is_some_and(|flows| {
            doc.object_entries(flows).iter().any(|flow| {
                is_object(doc, Some(flow.value)).and_then(|f| is_object(doc, doc.get(f, "scopes"))).is_some_and(|s| js_in(doc, s, scope))
            })
        }),
    }
}

/// Scheme definitions come from the unresolved document, as the function
/// reads `document.data`.
fn security_defined(doc: &Document, version: u8) -> Vec<Finding> {
    let definitions = match version {
        2 => is_object(doc, doc.get(doc.root, "securityDefinitions")),
        _ => is_object(doc, doc.get(doc.root, "components")).and_then(|c| is_object(doc, doc.get(c, "securitySchemes"))),
    };
    let location = if version == 2 { "securityDefinitions" } else { "components.securitySchemes" };
    let mut found = Vec::new();
    for (path, requirement) in requirements(doc) {
        let Some(schemes) = scopes_by_scheme(doc, requirement) else { continue };
        let object = if path.len() == 2 { "API" } else { "Operation" };
        for (scheme, scopes) in schemes {
            let at = |extra: &[String]| path.iter().cloned().chain(extra.iter().cloned()).collect::<Vec<_>>();
            if !definitions.is_some_and(|d| js_in(doc, d, &scheme)) {
                found.push(Finding {
                    path: at(std::slice::from_ref(&scheme)),
                    message: format!(r#"{object} "security" values must match a scheme defined in the "{location}" object."#),
                });
                continue;
            }
            let definition = definitions.and_then(|d| doc.get(d, &scheme));
            for (i, scope) in scopes.iter().enumerate() {
                if !scope_defined(doc, version, definition, scope) {
                    found.push(Finding {
                        path: at(&[scheme.clone(), i.to_string()]),
                        message: format!(r#""{scope}" must be listed among scopes."#),
                    });
                }
            }
        }
    }
    found
}

pub fn oas2_operation_security_defined(doc: &Document) -> Vec<Finding> {
    security_defined(doc, 2)
}

pub fn oas3_operation_security_defined(doc: &Document) -> Vec<Finding> {
    security_defined(doc, 3)
}
