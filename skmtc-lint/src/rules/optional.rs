//! Rules that only run when a ruleset turns them on.
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::Finding;
use super::document::non_empty_array;
use super::oas::{children, field_target, is_truthy, operation_objects, truthy_field};
use crate::doc::{Document, Kind};
use crate::schema::js;
use crate::walk;

/// The value at a path of keys, through `$ref`s.
fn at(doc: &Document, path: &[&str]) -> Option<(Vec<String>, u32)> {
    let end = path.iter().try_fold(doc.root, |id, key| doc.get(id, key).map(|v| doc.deref(v)))?;
    Some((path.iter().map(|p| p.to_string()).collect(), end))
}

/// `[*]` of the value at a path of keys, through `$ref`s.
fn members(doc: &Document, path: &[&str]) -> Vec<(Vec<String>, u32)> {
    at(doc, path).into_iter().flat_map(|(base, id)| members_of(doc, &base, id)).collect()
}

fn members_of(doc: &Document, base: &[String], id: u32) -> Vec<(Vec<String>, u32)> {
    children(doc, id).into_iter().map(|(key, value)| (base.iter().cloned().chain([key]).collect(), doc.deref(value))).collect()
}

pub fn contact_properties(doc: &Document) -> Vec<Finding> {
    let contact: Vec<_> = at(doc, &["info", "contact"]).into_iter().collect();
    ["name", "url", "email"]
        .into_iter()
        .flat_map(|field| truthy_field(doc, contact.clone(), field, r#"Contact object must have "name", "url" and "email"."#))
        .collect()
}

pub fn info_license(doc: &Document) -> Vec<Finding> {
    truthy_field(doc, vec![(Vec::new(), doc.root)], "info.license", r#"Info object must have "license" object."#)
}

pub fn license_url(doc: &Document) -> Vec<Finding> {
    truthy_field(doc, vec![(Vec::new(), doc.root)], "info.license.url", r#"License object must include "url"."#)
}

pub fn tag_description(doc: &Document) -> Vec<Finding> {
    truthy_field(doc, members(doc, &["tags"]), "description", r#"Tag object must have "description"."#)
}

pub fn openapi_tags(doc: &Document) -> Vec<Finding> {
    non_empty_array(doc, "tags", r#"OpenAPI object must have non-empty "tags" array."#)
}

/// `length` with `max: 1` on each operation's `tags`.
pub fn operation_singular_tag(doc: &Document) -> Vec<Finding> {
    operation_objects(doc)
        .into_iter()
        .filter_map(|(base, operation)| {
            let (path, value) = field_target(doc, &base, operation, "tags");
            let value = value?;
            let length = match doc.node(value).kind {
                Kind::Array => doc.array_items(value).len() as f64,
                Kind::Object => js::object_members(doc, value).len() as f64,
                Kind::String => doc.str_value(value)?.encode_utf16().count() as f64,
                Kind::Number => js::number(doc, value),
                Kind::Null | Kind::Bool => return None,
            };
            (length > 1.0).then(|| Finding { path, message: "Operation must not have more than a single tag.".to_string() })
        })
        .collect()
}

/// `pattern` with `notMatch: 'example\.com'`.
fn names_example(doc: &Document, value: Option<u32>) -> bool {
    value.and_then(|v| doc.str_value(v)).is_some_and(|text| text.contains("example.com"))
}

pub fn oas2_host_not_example(doc: &Document) -> Vec<Finding> {
    let (path, host) = field_target(doc, &[], doc.root, "host");
    match names_example(doc, host) {
        true => vec![Finding { path, message: "Host URL must not point at example.com.".to_string() }],
        false => Vec::new(),
    }
}

pub fn oas3_server_not_example(doc: &Document) -> Vec<Finding> {
    members(doc, &["servers"])
        .into_iter()
        .filter(|(_, server)| names_example(doc, doc.get(*server, "url").map(|u| doc.deref(u))))
        .map(|(path, _)| Finding { path: path.into_iter().chain(["url".to_string()]).collect(), message: "Server URL must not point at example.com.".to_string() })
        .collect()
}

const PARAMETER_DESCRIPTION: &str = r#"Parameter objects must have "description"."#;

/// `[?(@ && @.in)]` of a list of parameters.
fn parameters_of(doc: &Document, base: &[String], list: u32) -> Vec<(Vec<String>, u32)> {
    let mut found = members_of(doc, base, list);
    found.retain(|(_, parameter)| doc.node(*parameter).kind == Kind::Object && is_truthy(doc, doc.get(*parameter, "in").map(|i| doc.deref(i))));
    found
}

/// `$..parameters[?(@ && @.in)]`.
pub fn oas2_parameter_description(doc: &Document) -> Vec<Finding> {
    let mut parameters = Vec::new();
    walk::everything(doc, true, &mut |path, key, node| {
        if key == "parameters" {
            parameters.extend(parameters_of(doc, &path.to_vec(), node));
        }
    });
    truthy_field(doc, parameters, "description", PARAMETER_DESCRIPTION)
}

pub fn oas3_parameter_description(doc: &Document) -> Vec<Finding> {
    let mut holders = members(doc, &["paths"]);
    holders.extend(operation_objects(doc));
    holders.extend(at(doc, &["components"]));
    let parameters = holders
        .into_iter()
        .filter_map(|(path, holder)| {
            let list = doc.get(holder, "parameters").map(|p| doc.deref(p))?;
            Some(parameters_of(doc, &path.into_iter().chain(["parameters".to_string()]).collect::<Vec<_>>(), list))
        })
        .flatten()
        .collect();
    truthy_field(doc, parameters, "description", PARAMETER_DESCRIPTION)
}

/// `alphabetical` with `keyedBy: name` on `tags`.
pub fn openapi_tags_alphabetical(doc: &Document) -> Vec<Finding> {
    let Some((path, tags)) = at(doc, &["tags"]) else { return Vec::new() };
    let items: Vec<u32> = match doc.node(tags).kind {
        Kind::Array => doc.array_items(tags).iter().map(|&i| doc.deref(i)).collect(),
        // Its keys, which are no objects.
        Kind::Object if doc.object_entries(tags).len() > 1 => return vec![Finding { path, message: TAGS_ORDER.to_string() }],
        _ => return Vec::new(),
    };
    if items.len() < 2 {
        return Vec::new();
    }
    let names: Option<Vec<Name>> = items.iter().map(|&item| Name::read(doc, doc.get(item, "name").map(|n| doc.deref(n))?)).collect();
    let sorted = names.is_some_and(|names| names.windows(2).all(|pair| !pair[0].is_after(&pair[1])));
    match sorted {
        true => Vec::new(),
        false => vec![Finding { path, message: TAGS_ORDER.to_string() }],
    }
}

const TAGS_ORDER: &str = r#"OpenAPI object must have alphabetical "tags"."#;

/// A tag's name, which the rule compares as JavaScript would.
enum Name {
    Text(String),
    Number(f64),
}

impl Name {
    fn read(doc: &Document, id: u32) -> Option<Name> {
        match doc.node(id).kind {
            Kind::String => doc.str_value(id).map(|s| Name::Text(s.into_owned())),
            Kind::Number => Some(Name::Number(js::number(doc, id))),
            _ => None,
        }
    }

    fn is_after(&self, other: &Name) -> bool {
        match (self, other) {
            (Name::Number(a), Name::Number(b)) => a - b >= 1.0,
            (Name::Number(a), Name::Text(b)) => super::oas::js_number_of_str(b).is_some_and(|b| a - b >= 1.0),
            (Name::Text(a), Name::Text(b)) => locale_key(a) > locale_key(b),
            (Name::Text(_), Name::Number(_)) => false,
        }
    }
}

/// Order of ASCII characters in `localeCompare`, letters aside.
const ASCII_ORDER: &str = " _-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$0123456789";

/// Letters with the mark that `localeCompare` puts second.
const MARKED: &str = "àaáaâaãaäaåaçcèeéeêeëeìiíiîiïiñnòoóoôoõoöoùuúuûuüuýyÿy";

/// What `localeCompare` orders text by: the letters, then their marks, then
/// small before capital letters. For Latin letters; others keep the order of
/// their code points.
fn locale_key(text: &str) -> (Vec<u32>, Vec<u32>, Vec<bool>) {
    let mut key = (Vec::new(), Vec::new(), Vec::new());
    for c in text.chars() {
        let small = c.to_lowercase().next().unwrap_or(c);
        let pairs: Vec<char> = MARKED.chars().collect();
        let marked = pairs.chunks(2).position(|pair| pair[0] == small);
        let base = marked.map_or(small, |i| pairs[i * 2 + 1]);
        key.0.push(ASCII_ORDER.chars().position(|o| o == base).map_or(1000 + base as u32, |i| i as u32));
        key.1.push(marked.map_or(0, |i| i as u32 + 1));
        key.2.push(small != c);
    }
    key
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_ordered_as_locale_compare_does() {
        // Sorted with `localeCompare` in Node 24.
        let sorted = ["_x", "1", "10", "2", "a", "A", "Ä", "a b", "a-b", "ab", "b", "B", "e", "é", "f", "z"];
        for pair in sorted.windows(2) {
            assert!(locale_key(pair[0]) < locale_key(pair[1]), "{pair:?}");
        }
    }
}
