//! `oas3-server-variables`: Spectral's `serverVariables` with
//! `checkSubstitutions` and `requireDefault`, on every Server Object
//! (`$.servers[*]`, path-item and operation `servers[*]`, and link `server`).
//! URLs are checked with the `url` crate, which implements the WHATWG URL
//! standard that `new URL()` follows.
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use super::Finding;
use super::oas::{children, operation_objects};
use crate::doc::{Document, Kind};
use crate::schema::js;

fn finding(path: &[String], extra: &[&str], message: String) -> Finding {
    Finding { path: path.iter().cloned().chain(extra.iter().map(|s| s.to_string())).collect(), message }
}

/// Server Objects the rule's `given` paths reach, with their paths.
fn servers(doc: &Document) -> Vec<(Vec<String>, u32)> {
    let mut found = Vec::new();
    let list = |base: Vec<String>, list: Option<u32>, found: &mut Vec<(Vec<String>, u32)>| {
        if let Some(list) = list.map(|l| doc.deref(l)) {
            for (i, server) in children(doc, list) {
                found.push((base.iter().cloned().chain(["servers".to_string(), i]).collect(), doc.deref(server)));
            }
        }
    };
    list(Vec::new(), doc.get(doc.root, "servers"), &mut found);
    if let Some(paths) = doc.get(doc.root, "paths").map(|p| doc.deref(p)) {
        for (key, item) in children(doc, paths) {
            let item = doc.deref(item);
            list(vec!["paths".into(), key], doc.get(item, "servers"), &mut found);
        }
    }
    let operations = operation_objects(doc);
    for (base, op) in &operations {
        list(base.clone(), doc.get(*op, "servers"), &mut found);
    }
    // `#LinkObject.server`: links of components, of component responses and
    // of operation responses.
    let mut links: Vec<(Vec<String>, u32)> = Vec::new();
    let mut links_in = |base: Vec<String>, container: Option<u32>| {
        if let Some(container) = container.map(|c| doc.deref(c)) {
            for (name, link) in children(doc, container) {
                links.push((base.iter().cloned().chain([name]).collect(), doc.deref(link)));
            }
        }
    };
    let components = doc.get(doc.root, "components").map(|c| doc.deref(c));
    links_in(vec!["components".into(), "links".into()], components.and_then(|c| doc.get(c, "links")));
    let mut responses: Vec<(Vec<String>, u32)> = Vec::new();
    if let Some(r) = components.and_then(|c| doc.get(c, "responses")).map(|r| doc.deref(r)) {
        responses.extend(children(doc, r).into_iter().map(|(k, v)| (vec!["components".into(), "responses".into(), k], doc.deref(v))));
    }
    for (base, op) in &operations {
        if let Some(r) = doc.get(*op, "responses").map(|r| doc.deref(r)) {
            responses.extend(children(doc, r).into_iter().map(|(k, v)| (base.iter().cloned().chain(["responses".to_string(), k]).collect(), doc.deref(v))));
        }
    }
    for (path, response) in responses {
        links_in(path.into_iter().chain(["links".to_string()]).collect(), doc.get(response, "links"));
    }
    for (path, link) in links {
        if let Some(server) = doc.get(link, "server") {
            found.push((path.into_iter().chain(["server".to_string()]).collect(), doc.deref(server)));
        }
    }
    found
}

/// The function's input schema (with `errorMessage: 'Invalid Server
/// Object'`): an object with a string `url`, and `variables` mapping names
/// to objects with only `enum` (strings), string `default`, `description`
/// and `examples`, and `x-` keys.
fn valid_input(doc: &Document, server: u32) -> bool {
    let string = |id: Option<u32>| id.map(|i| doc.deref(i)).is_none_or(|i| doc.node(i).kind == Kind::String);
    if doc.node(server).kind != Kind::Object || !doc.get(server, "url").is_some_and(|u| doc.node(doc.deref(u)).kind == Kind::String) {
        return false;
    }
    let Some(variables) = doc.get(server, "variables").map(|v| doc.deref(v)) else { return true };
    if doc.node(variables).kind != Kind::Object {
        return false;
    }
    js::object_members(doc, variables).into_iter().all(|(_, variable)| {
        let variable = doc.deref(variable);
        doc.node(variable).kind == Kind::Object
            && js::object_members(doc, variable).iter().all(|(key, value)| match key.as_ref() {
                "enum" => {
                    let list = doc.deref(*value);
                    doc.node(list).kind == Kind::Array && doc.array_items(list).iter().all(|&i| doc.node(doc.deref(i)).kind == Kind::String)
                }
                "default" | "description" | "examples" => string(Some(*value)),
                other => other.starts_with("x-"),
            })
    })
}

/// `parseUrlVariables`: every `{...}` in the URL, shortest match.
fn url_variables(url: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut rest = url;
    while let Some(open) = rest.find('{') {
        let after = &rest[open + 1..];
        // `.+?` needs at least one character before the closing brace.
        let Some(close) = after.char_indices().skip(1).find(|(_, c)| *c == '}').map(|(i, _)| i) else { break };
        found.push(after[..close].to_string());
        rest = &after[close + 1..];
    }
    found
}

/// JavaScript `encodeURI`.
fn encode_uri(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for c in value.chars() {
        if c.is_ascii_alphanumeric() || ";,/?:@&=+$-_.!~*'()#".contains(c) {
            out.push(c);
        } else {
            let mut buf = [0u8; 4];
            for byte in c.encode_utf8(&mut buf).bytes() {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
    }
    out
}

/// `applyUrlVariables`: every combination of values, in order, each
/// `{name}` replaced everywhere it appears. Lazy like the generator it
/// ports: `visit` returns false to stop.
fn substitutions(url: &str, variables: &[(String, Vec<String>)], visit: &mut dyn FnMut(String) -> bool) {
    fn go(url: &str, i: usize, variables: &[(String, Vec<String>)], visit: &mut dyn FnMut(String) -> bool) -> bool {
        let (name, values) = &variables[i];
        for value in values {
            let substituted = url.replace(&format!("{{{name}}}"), &encode_uri(value));
            let keep_going = match i + 1 == variables.len() {
                true => visit(substituted),
                false => go(&substituted, i + 1, variables, visit),
            };
            if !keep_going {
                return false;
            }
        }
        true
    }
    if !variables.is_empty() {
        go(url, 0, variables, visit);
    }
}

fn check_server(doc: &Document, path: &[String], server: u32) -> Vec<Finding> {
    if !valid_input(doc, server) {
        return vec![finding(path, &[], "Invalid Server Object".into())];
    }
    let mut found = Vec::new();
    let url = doc.get(server, "url").and_then(|u| doc.str_value(doc.deref(u))).unwrap_or_default().into_owned();
    let in_url = url_variables(&url);
    let variables = doc.get(server, "variables").map(|v| doc.deref(v));
    let defined: Vec<(String, u32)> = variables.map(|v| js::object_members(doc, v).into_iter().map(|(name, node)| (name.into_owned(), node)).collect()).unwrap_or_default();

    if !defined.is_empty() {
        for (name, _) in defined.iter().filter(|(name, _)| !in_url.contains(name)) {
            found.push(finding(path, &["variables", name], format!(r#"Server's "variables" object has unused defined "{name}" url variable."#)));
        }
    }
    if in_url.is_empty() {
        return found;
    }
    let missing: Vec<&String> = in_url.iter().filter(|v| defined.is_empty() || !defined.iter().any(|(d, _)| d == *v)).collect();
    if !missing.is_empty() {
        let names: Vec<&str> = missing.iter().map(|s| s.as_str()).collect();
        found.push(finding(path, &["variables"], format!("Not all server's variables are described with \"variables\" object. Missed: {}.", names.join(", "))));
    }
    if variables.is_none() {
        return found;
    }

    let mut pairs: Vec<(String, Vec<String>)> = Vec::new();
    for (name, variable) in &defined {
        if !in_url.contains(name) {
            continue;
        }
        let variable = doc.deref(*variable);
        let default = doc.get(variable, "default").and_then(|d| doc.str_value(doc.deref(d))).map(|d| d.into_owned());
        match doc.get(variable, "enum").map(|e| doc.deref(e)) {
            Some(list) => {
                let values: Vec<String> = doc.array_items(list).iter().filter_map(|&v| doc.str_value(doc.deref(v)).map(|s| s.into_owned())).collect();
                if let Some(default) = &default
                    && !values.contains(default)
                {
                    found.push(finding(path, &["variables", name, "default"], format!(r#"Server Variable "{name}" has a default not listed in the enum."#)));
                }
                pairs.push((name.clone(), values));
            }
            None => pairs.push((name.clone(), default.clone().into_iter().collect())),
        }
        if default.is_none() {
            found.push(finding(path, &["variables", name], format!(r#"Server Variable "{name}" has a missing default."#)));
        }
    }

    // Up to 5 invalid URLs are collected; the generator stops at the 5th.
    let mut invalid: Vec<String> = Vec::new();
    substitutions(&url, &pairs, &mut |candidate| {
        if url::Url::parse(&candidate).is_err() {
            invalid.push(candidate);
        }
        invalid.len() < 5
    });
    match invalid.len() {
        5 => found.push(finding(path, &["variables"], format!("At least 5 substitutions of server variables resulted in invalid URLs: {} and more", invalid.join(", ")))),
        0 => {}
        _ => found.push(finding(path, &["variables"], format!("A few substitutions of server variables resulted in invalid URLs: {}", invalid.join(", ")))),
    }
    found
}

pub fn oas3_server_variables(doc: &Document) -> Vec<Finding> {
    servers(doc).into_iter().flat_map(|(path, server)| check_server(doc, &path, server)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_variables_take_the_shortest_brace_pair() {
        assert_eq!(url_variables("https://{a}.x/{b}/{}"), ["a", "b"]);
    }

    #[test]
    fn encode_uri_keeps_reserved_characters() {
        assert_eq!(encode_uri("a b/é?"), "a%20b/%C3%A9?");
    }
}
