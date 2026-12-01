//! Rules found by deep scans (`$..`): enums, array items, `$ref` siblings,
//! OAS 2 keywords, markdown checks and OAS 2 discriminators.
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::oas::{children, is_truthy, js_number_to_string};
use super::{Finding, Format, formats_of};
use crate::doc::{Document, Kind};
use crate::walk;

fn finding(path: &[String], extra: &[&str], message: impl Into<String>) -> Finding {
    Finding { path: path.iter().cloned().chain(extra.iter().map(|s| s.to_string())).collect(), message: message.into() }
}

/// `$..[description,title]` with `pattern` `notMatch`: string values under
/// those keys that contain `needle`.
fn markdown(doc: &Document, needle: &str, message: &str) -> Vec<Finding> {
    let mut found = Vec::new();
    walk::everything(doc, true, &mut |path, key, value| {
        let matches = (key == "description" || key == "title") && doc.str_value(value).is_some_and(|v| v.contains(needle));
        if matches {
            found.push(finding(&path.to_vec(), &[], message));
        }
    });
    found
}

pub fn no_script_tags_in_markdown(doc: &Document) -> Vec<Finding> {
    markdown(doc, "<script", r#"Markdown descriptions must not have "<script>" tags."#)
}

pub fn no_eval_in_markdown(doc: &Document) -> Vec<Finding> {
    markdown(doc, "eval(", r#"Markdown descriptions must not have "eval("."#)
}

/// `$..<key>` with the `undefined` function: every member named `key`.
fn keyword_present(doc: &Document, keyword: &str, message: &str) -> Vec<Finding> {
    let mut found = Vec::new();
    walk::everything(doc, true, &mut |path, key, _| {
        if key == keyword {
            found.push(finding(&path.to_vec(), &[], message));
        }
    });
    found
}

pub fn oas2_any_of(doc: &Document) -> Vec<Finding> {
    keyword_present(doc, "anyOf", r#""anyOf" keyword must not be used in OpenAPI v2 document."#)
}

pub fn oas2_one_of(doc: &Document) -> Vec<Finding> {
    keyword_present(doc, "oneOf", r#""oneOf" keyword must not be used in OpenAPI v2 document."#)
}

/// What `typeof`-based `getDataType` returns for a JSON value.
fn data_type(doc: &Document, id: u32, check_for_integer: bool) -> &'static str {
    let n = doc.node(id);
    match n.kind {
        Kind::String => "string",
        Kind::Bool => "boolean",
        Kind::Null => "null",
        Kind::Array => "array",
        Kind::Object => "object",
        Kind::Number => {
            let v: f64 = doc.source[n.start as usize..n.end as usize].parse().unwrap_or(f64::NAN);
            match check_for_integer && v.is_finite() && v.trunc() == v {
                true => "integer",
                false => "number",
            }
        }
    }
}

/// Spectral's `printValue`.
fn print_value(doc: &Document, id: u32) -> String {
    let n = doc.node(id);
    let raw = &doc.source[n.start as usize..n.end as usize];
    match n.kind {
        Kind::Array => "Array[]".to_string(),
        Kind::Object => "Object{}".to_string(),
        Kind::Number => raw.parse::<f64>().map_or_else(|_| raw.to_string(), js_number_to_string),
        Kind::String => crate::lint::json_quote(&doc.str_value(id).unwrap_or_default()),
        Kind::Bool | Kind::Null => raw.to_string(),
    }
}

/// `typedEnum` on `$..[?(@ && @.enum && @.type)]`.
pub fn typed_enum(doc: &Document) -> Vec<Finding> {
    let formats = formats_of(doc);
    let field = |node: u32, key: &str| doc.get(node, key).map(|v| doc.deref(v));
    let mut found = Vec::new();
    walk::everything(doc, true, &mut |path, _, node| {
        if doc.node(node).kind != Kind::Object || !is_truthy(doc, field(node, "enum")) || !is_truthy(doc, field(node, "type")) {
            return;
        }
        // Input schema: `enum` an array; `type` a string or array of strings.
        let Some(values) = field(node, "enum").filter(|&e| doc.node(e).kind == Kind::Array) else { return };
        let Some(type_node) = field(node, "type") else { return };
        let mut types: Vec<String> = match doc.node(type_node).kind {
            Kind::String => vec![doc.str_value(type_node).unwrap_or_default().into_owned()],
            Kind::Array => {
                let items: Option<Vec<String>> =
                    doc.array_items(type_node).iter().map(|&t| doc.str_value(doc.deref(t)).map(|s| s.into_owned())).collect();
                let Some(items) = items else { return };
                items
            }
            _ => return,
        };
        let mut is_list = doc.node(type_node).kind == Kind::Array;
        let flag = |key: &str| field(node, key).is_some_and(|v| doc.node(v).kind == Kind::Bool && doc.source[doc.node(v).start as usize..].starts_with("true"));
        if (flag("nullable") && formats.contains(&Format::Oas3_0)) || (flag("x-nullable") && formats.contains(&Format::Oas2)) {
            types.push("null".to_string());
            is_list = true;
        }
        let check_for_integer = types.iter().any(|t| t == "integer");
        let printed_type = types.join(",");
        for (i, &value) in doc.array_items(values).iter().enumerate() {
            let value = doc.deref(value);
            let value_type = data_type(doc, value, check_for_integer);
            let ok = match is_list {
                true => types.iter().any(|t| t == value_type),
                false => types[0] == value_type,
            };
            if !ok {
                found.push(finding(
                    &path.to_vec(),
                    &["enum", &i.to_string()],
                    format!(r#"Enum value {} must be "{printed_type}"."#, print_value(doc, value)),
                ));
            }
        }
    });
    found
}

/// `$..[?(@ && @.xml)].xml` with the `schema` function and `not`: an object
/// with `attribute: true`. A value that is no object is always inside the
/// `not`, as its keywords are for objects.
pub fn oas3_2_no_deprecated_xml_attribute(doc: &Document) -> Vec<Finding> {
    let mut found = Vec::new();
    walk::everything(doc, true, &mut |path, _, node| {
        if doc.node(node).kind != Kind::Object {
            return;
        }
        let Some(xml) = doc.get(node, "xml").map(|x| doc.deref(x)).filter(|&x| is_truthy(doc, Some(x))) else { return };
        let attribute = doc.get(xml, "attribute").map(|a| doc.deref(a));
        let is_true = attribute.is_some_and(|a| doc.node(a).kind == Kind::Bool && is_truthy(doc, Some(a)));
        if doc.node(xml).kind != Kind::Object || is_true {
            found.push(finding(&path.to_vec(), &["xml"], r#""xml.attribute" is deprecated in OAS 3.2; use "xml.nodeType: attribute" instead."#));
        }
    });
    found
}

/// Deep equality as `fast-deep-equal` sees parsed JSON.
fn json_equal(doc: &Document, a: u32, b: u32) -> bool {
    let (a, b) = (doc.deref(a), doc.deref(b));
    let (na, nb) = (doc.node(a), doc.node(b));
    if na.kind != nb.kind {
        return false;
    }
    let raw = |n: &crate::doc::Node| &doc.source[n.start as usize..n.end as usize];
    match na.kind {
        Kind::Null => true,
        Kind::Bool => raw(na) == raw(nb),
        Kind::Number => raw(na).parse::<f64>().ok() == raw(nb).parse::<f64>().ok(),
        Kind::String => doc.same_string(a, doc, b),
        Kind::Array => {
            let (ia, ib) = (doc.array_items(a), doc.array_items(b));
            ia.len() == ib.len() && ia.iter().zip(ib).all(|(&x, &y)| json_equal(doc, x, y))
        }
        Kind::Object => {
            let (ea, eb) = (doc.object_entries(a), doc.object_entries(b));
            ea.len() == eb.len() && ea.iter().all(|e| doc.get(b, &doc.key_in(a, e)).is_some_and(|other| json_equal(doc, e.value, other)))
        }
    }
}

/// `duplicated-entry-in-enum`: AJV `uniqueItems` on each `enum` array not
/// directly under `properties`. AJV scans from the end and reports the
/// first pair it finds, as `j` and `i` with `j < i`.
pub fn duplicated_entry_in_enum(doc: &Document) -> Vec<Finding> {
    let mut found = Vec::new();
    walk::everything(doc, true, &mut |path, key, node| {
        if key == "properties" || doc.node(node).kind != Kind::Object {
            return;
        }
        let Some(values) = doc.get(node, "enum").map(|e| doc.deref(e)).filter(|&e| doc.node(e).kind == Kind::Array) else { return };
        let items = doc.array_items(values);
        let pair = (0..items.len()).rev().find_map(|i| (0..i).rev().find(|&j| json_equal(doc, items[i], items[j])).map(|j| (j, i)));
        if let Some((j, i)) = pair {
            found.push(finding(&path.to_vec(), &["enum"], format!(r#""enum" property must not have duplicate items (items ## {j} and {i} are identical)"#)));
        }
    });
    found
}

/// `type == "array"` with JavaScript loose equality: a string, or an array
/// whose `String()` is `"array"` (one element that is, recursively).
fn loosely_array(doc: &Document, id: u32) -> bool {
    match doc.node(id).kind {
        Kind::String => doc.str_value(id).is_some_and(|s| s == "array"),
        Kind::Array => matches!(doc.array_items(id), [only] if loosely_array(doc, *only)),
        _ => false,
    }
}

/// `array-items` on `#ArrayProperties`, unresolved: schemas whose `type`
/// is `"array"` (or, in OAS 3.1 and 3.2, includes it) need `items`.
pub fn array_items(doc: &Document) -> Vec<Finding> {
    let formats = formats_of(doc);
    let loose = formats.iter().any(|f| matches!(f, Format::Oas2 | Format::Oas3_0 | Format::Oas3_1 | Format::Oas3_2));
    let includes = formats.iter().any(|f| matches!(f, Format::Oas3_1 | Format::Oas3_2));
    if !loose {
        return Vec::new();
    }
    let mut found = Vec::new();
    walk::everything(doc, false, &mut |path, _, node| {
        if doc.node(node).kind != Kind::Object {
            return;
        }
        let Some(type_node) = doc.get(node, "type") else { return };
        let is_array = loosely_array(doc, type_node)
            || (includes
                && doc.node(type_node).kind == Kind::Array
                && doc.array_items(type_node).iter().any(|&t| doc.str_value(t).is_some_and(|s| s == "array")));
        if !is_array {
            return;
        }
        // The trap: the document is unresolved, so a sibling `$ref` does not
        // bring `items` in.
        if !is_truthy(doc, doc.get(node, "items")) {
            found.push(finding(&path.to_vec(), &["items"], r#"Schemas with "type: array", require a sibling "items" field"#));
        }
    });
    found
}

/// `no-$ref-siblings`, unresolved: every other key of an object with `$ref`.
pub fn no_ref_siblings(doc: &Document) -> Vec<Finding> {
    let mut found = Vec::new();
    walk::everything(doc, false, &mut |path, key, _| {
        if key != "$ref" {
            return;
        }
        let path = path.to_vec();
        let parent_path = &path[..path.len() - 1];
        let Some(parent) = doc.node_at(parent_path).filter(|&p| doc.node(p).kind == Kind::Object) else { return };
        let entries = doc.object_entries(parent);
        if entries.len() == 1 {
            return;
        }
        for e in entries.iter().filter(|e| doc.key(e) != "$ref") {
            found.push(finding(parent_path, &[&doc.key(e)], "$ref must not be placed next to any other properties"));
        }
    });
    found
}

/// `oasDiscriminator` on `$.definitions[?(@ && @.discriminator)]`.
pub fn oas2_discriminator(doc: &Document) -> Vec<Finding> {
    let Some(definitions) = doc.get(doc.root, "definitions").map(|d| doc.deref(d)) else { return Vec::new() };
    children(doc, definitions)
        .into_iter()
        .flat_map(|(name, schema)| {
            let schema = doc.deref(schema);
            let path = vec!["definitions".to_string(), name];
            let field = |key: &str| doc.get(schema, key).map(|v| doc.deref(v));
            let discriminator = field("discriminator");
            if doc.node(schema).kind != Kind::Object || !is_truthy(doc, discriminator) {
                return Vec::new();
            }
            let Some(name) = discriminator.and_then(|d| doc.str_value(d)) else { return Vec::new() };
            let mut found = Vec::new();
            let in_properties = field("properties")
                .filter(|&p| matches!(doc.node(p).kind, Kind::Object | Kind::Array))
                .is_some_and(|p| children(doc, p).iter().any(|(k, _)| *k == name));
            if !in_properties {
                found.push(finding(&path, &["properties"], "The discriminator property must be defined in this schema."));
            }
            let in_required = field("required")
                .filter(|&r| doc.node(r).kind == Kind::Array)
                .is_some_and(|r| doc.array_items(r).iter().any(|&n| doc.str_value(doc.deref(n)).is_some_and(|n| n == name)));
            if !in_required {
                found.push(finding(&path, &["required"], "The discriminator property must be in the required property list."));
            }
            found
        })
        .collect()
}
