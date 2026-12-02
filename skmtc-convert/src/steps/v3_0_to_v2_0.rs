//! The step from OpenAPI 3.0 to Swagger 2.0.
//!
//! It is the inverse of the step from 2.0 to 3.0. Swagger 2.0 says less than
//! OpenAPI 3.0, so this step keeps what has no place in 2.0 under an `x-`
//! extension and adds a warning. The names of the extensions are the ones
//! that the step from 2.0 to 3.0 reads back where it has one (`x-servers`,
//! `x-trace`, `x-nullable`, `x-oneOf`, `x-anyOf`, `x-not`, `x-deprecated`,
//! `x-example`, `x-summary`, `x-description`, `x-collectionFormat`).
//!
//! The pointer of a note is the place in the source document, because that
//! is the document its reader knows.

use skmtc_overlays::value::Value;

use crate::note::Note;
use crate::util::{self, child_pointer};
use crate::version::Version;

/// No walk of the document goes deeper than this. A deeper part stays as it is.
const DEPTH_LIMIT: usize = 1024;

/// How many `$ref` a lookup follows. It stops a circle of references.
const REF_HOPS: usize = 16;

/// The keys of a schema that Swagger 2.0 allows on a parameter that is not
/// a body, on a header and on their `items`.
const SIMPLE_KEYS: [&str; 16] = [
    "type",
    "format",
    "items",
    "enum",
    "default",
    "maximum",
    "exclusiveMaximum",
    "minimum",
    "exclusiveMinimum",
    "maxLength",
    "minLength",
    "pattern",
    "maxItems",
    "minItems",
    "uniqueItems",
    "multipleOf",
];

/// Where each section of `components` is in Swagger 2.0. A `$ref` to a
/// place in the first column gets the second column.
const MOVED: [(&str, &str); 9] = [
    ("#/components/schemas/", "#/definitions/"),
    ("#/components/parameters/", "#/parameters/"),
    ("#/components/responses/", "#/responses/"),
    ("#/components/securitySchemes/", "#/securityDefinitions/"),
    ("#/components/requestBodies/", "#/x-components/requestBodies/"),
    ("#/components/examples/", "#/x-components/examples/"),
    ("#/components/headers/", "#/x-components/headers/"),
    ("#/components/links/", "#/x-components/links/"),
    ("#/components/callbacks/", "#/x-components/callbacks/"),
];

pub fn convert(document: &mut Value, notes: &mut Vec<Note>) {
    if !matches!(document, Value::Object(_)) {
        return;
    }

    // The step needs the 3.0 form of `components` after it changed the
    // document: a request body, a header and an example are copied to each
    // place that refers to them.
    let components = document.get("components").cloned().unwrap_or(Value::Null);
    let mut ctx = Context {
        notes,
        cookie_parameters: Vec::new(),
        components,
        dropped_schemes: Vec::new(),
        used_request_bodies: Vec::new(),
        keep_request_bodies: false,
        tally: Vec::new(),
    };
    // A callback stays in its 3.0 form and can refer to any request body.
    ctx.keep_request_bodies = ctx.components.get("callbacks").is_some_and(|callbacks| !callbacks.is_empty());
    ctx.cookie_parameters = cookie_parameters(&ctx);

    convert_servers(document, &mut ctx);
    convert_components(document, &mut ctx);
    if let Some(Value::Object(paths)) = util::get_mut(document, "paths") {
        for (path, item) in paths.iter_mut().filter(|(path, _)| !path.starts_with("x-")) {
            convert_path_item(item, &child_pointer("#/paths", path), &mut ctx);
        }
    }
    fix_security(document, "#", &mut ctx);
    keep_request_bodies(document, &mut ctx);
    rewrite_refs(document, false, &ctx, 0);

    util::remove(document, "swagger");
    util::remove(document, "openapi");
    if let Value::Object(members) = document {
        members.insert(0, ("swagger".into(), util::string(Version::V2_0.text())));
    }

    if !ctx.tally.is_empty() {
        let list: Vec<String> = ctx.tally.iter().map(|(what, count)| format!("{what} ({count})")).collect();
        let message = format!("Swagger 2.0 has no field for these. They are kept as extensions: {}.", list.join(", "));
        ctx.notes.push(Note::info("#", message));
    }
}

/// What the step knows while it walks the document.
struct Context<'a> {
    notes: &'a mut Vec<Note>,
    /// `components` as it was in the source.
    components: Value,
    /// The names of the parameters in `components` that are cookies.
    cookie_parameters: Vec<Box<str>>,
    /// The names of the security schemes that Swagger 2.0 cannot say.
    dropped_schemes: Vec<Box<str>>,
    /// The names of the request bodies in `components` that an operation uses.
    used_request_bodies: Vec<String>,
    /// Whether a part that stays in its 3.0 form can refer to a request body.
    keep_request_bodies: bool,
    /// The small renames to an extension, and how many times each was done.
    /// They go in one note at the end, so they do not hide the warnings.
    tally: Vec<(&'static str, usize)>,
}

impl Context<'_> {
    fn warn(&mut self, pointer: &str, message: impl Into<String>) {
        self.notes.push(Note::warning(pointer, message));
    }

    fn count(&mut self, what: &'static str) {
        match self.tally.iter_mut().find(|(name, _)| *name == what) {
            Some((_, count)) => *count += 1,
            None => self.tally.push((what, 1)),
        }
    }

    /// The member of a section of the source `components` that `reference`
    /// points to.
    fn lookup(&self, reference: &str, section: &str) -> Option<&Value> {
        let name = component_name(reference, section)?;
        self.components.get(section)?.get(&name)
    }

    /// The value that a `$ref` to `section` leads to. `None` for a value
    /// that is not a reference, and for a reference that leads nowhere.
    fn resolve(&self, value: &Value, section: &str) -> Option<Value> {
        let mut current = value;
        let mut moved = false;
        for _ in 0..REF_HOPS {
            match util::str_at(current, "$ref") {
                Some(reference) => {
                    current = self.lookup(reference, section)?;
                    moved = true;
                }
                None => return moved.then(|| current.clone()),
            }
        }
        None
    }

    /// Whether a parameter, or what its `$ref` leads to, is in a cookie.
    fn is_cookie_parameter(&self, parameter: &Value) -> bool {
        match self.resolve(parameter, "parameters") {
            Some(target) => is_cookie(&target),
            None => is_cookie(parameter),
        }
    }

    /// The names of the request bodies that a `$ref` leads through, in
    /// order. A request body that refers to another one uses both.
    fn request_body_names(&self, body: &Value) -> Vec<String> {
        let mut names = Vec::new();
        let mut current = body;
        for _ in 0..REF_HOPS {
            let Some(name) = util::str_at(current, "$ref").and_then(|reference| component_name(reference, "requestBodies"))
            else {
                break;
            };
            let next = self.components.get("requestBodies").and_then(|bodies| bodies.get(&name));
            names.push(name);
            match next {
                Some(next) => current = next,
                None => break,
            }
        }
        names
    }

    /// A copy of `schema` with its references replaced, when it is a simple
    /// type or an array of simple types: the only schemas that a parameter,
    /// a header or a form field of Swagger 2.0 can have.
    fn simple(&self, schema: &Value, hops: usize) -> Option<Value> {
        if hops == 0 {
            return None;
        }
        if let Some(reference) = util::str_at(schema, "$ref") {
            return self.simple(self.lookup(reference, "schemas")?, hops - 1);
        }
        if ["allOf", "oneOf", "anyOf", "not"].iter().any(|key| schema.get(key).is_some()) {
            return None;
        }
        match util::str_at(schema, "type")? {
            "string" | "number" | "integer" | "boolean" => Some(schema.clone()),
            "array" => {
                let items = self.simple(schema.get("items")?, hops - 1)?;
                let mut copy = schema.clone();
                util::set(&mut copy, "items", items);
                Some(copy)
            }
            _ => None,
        }
    }

    /// The new text of a `$ref` to a place that moved.
    fn rewrite_ref(&self, reference: &str) -> Option<String> {
        if let Some(name) = reference.strip_prefix("#/components/parameters/")
            && self.cookie_parameters.iter().any(|cookie| pointer_name(name) == **cookie)
        {
            return Some(format!("#/x-cookie-parameters/{name}"));
        }
        MOVED.iter().find_map(|(from, to)| reference.strip_prefix(from).map(|rest| format!("{to}{rest}")))
    }
}

/// The name in `#/components/<section>/<name>`.
fn component_name(reference: &str, section: &str) -> Option<String> {
    let name = reference.strip_prefix("#/components/")?.strip_prefix(section)?.strip_prefix('/')?;
    (!name.contains('/')).then(|| pointer_name(name))
}

/// The key that one part of a JSON pointer stands for.
fn pointer_name(part: &str) -> String {
    part.replace("~1", "/").replace("~0", "~")
}

/// The names of the shared parameters that are cookies, also the ones that
/// are a `$ref` to a cookie: such a reference would lead to a cookie from
/// `parameters` of Swagger 2.0.
fn cookie_parameters(ctx: &Context) -> Vec<Box<str>> {
    let Some(parameters) = ctx.components.get("parameters").and_then(util::members) else {
        return Vec::new();
    };
    parameters.iter().filter(|(_, parameter)| ctx.is_cookie_parameter(parameter)).map(|(name, _)| name.clone()).collect()
}

fn is_cookie(parameter: &Value) -> bool {
    util::str_at(parameter, "in") == Some("cookie")
}

// --- small helpers on objects ---------------------------------------------------

/// Takes `key` out of an object. Gives its position too, so that what
/// replaces it can go in the same place.
fn take(value: &mut Value, key: &str) -> Option<(usize, Value)> {
    let members = util::members_mut(value)?;
    let at = members.iter().position(|(name, _)| &**name == key)?;
    Some((at, members.remove(at).1))
}

/// Puts `key` in an object at the position `at`, or in the place of a
/// member with that key. Returns the position after it.
fn insert(value: &mut Value, at: usize, key: &str, new: Value) -> usize {
    let Some(members) = util::members_mut(value) else {
        return at;
    };
    if let Some((_, old)) = members.iter_mut().find(|(name, _)| &**name == key) {
        *old = new;
        return at;
    }
    let at = at.min(members.len());
    members.insert(at, (key.into(), new));
    at + 1
}

/// `insert`, but a member that the object has already stays as it is.
fn insert_new(value: &mut Value, at: usize, key: &str, new: Value) -> usize {
    if value.get(key).is_some() { at } else { insert(value, at, key, new) }
}

fn push(value: &mut Value, key: &str, new: Value) {
    insert(value, usize::MAX, key, new);
}

/// Gives the member `from` the name of an extension. One that the object
/// has already wins.
fn to_extension(value: &mut Value, from: &str, to: &str) -> bool {
    if value.get(to).is_some() {
        return util::remove(value, from).is_some();
    }
    util::rename(value, from, to)
}

/// The members of an object.
type Members = Vec<(Box<str>, Value)>;

fn is_object(value: &Value) -> bool {
    matches!(value, Value::Object(_))
}

/// Adds `new` to the object extension `key` of `root`, which the source
/// document can have already: a member it has stays, and the new one with
/// that name is kept under a name with `_` at the end. A `key` that is not
/// an object is kept as `<key>_`. Returns the position after the extension.
fn merge_extension(root: &mut Value, at: usize, key: &str, new: Members) -> usize {
    match root.get(key) {
        None => return insert(root, at, key, Value::Object(new)),
        Some(Value::Object(_)) => {}
        Some(_) => {
            let mut other = format!("{key}_");
            while root.get(&other).is_some() {
                other.push('_');
            }
            return insert(root, at, &other, Value::Object(new));
        }
    }
    let after = root.position(key).map_or(at, |at| at + 1);
    if let Some(Value::Object(members)) = util::get_mut(root, key) {
        for (name, value) in new {
            let mut name = name.to_string();
            while members.iter().any(|(taken, _)| **taken == *name) {
                name.push('_');
            }
            members.push((name.into(), value));
        }
    }
    after
}

// --- servers ----------------------------------------------------------------------

/// `servers` gives `host`, `basePath` and `schemes`. Swagger 2.0 has one
/// host and one base path, so only the first server gives them. A further
/// server that differs only in the scheme adds a scheme.
fn convert_servers(root: &mut Value, ctx: &mut Context) {
    let Some((at, servers)) = take(root, "servers") else {
        return;
    };
    let Value::Array(list) = &servers else {
        insert(root, at, "servers", servers);
        return;
    };
    let Some(first) = list.first() else {
        return;
    };
    let Some(url) = util::str_at(first, "url") else {
        insert(root, at, "x-servers", servers);
        ctx.warn("#/servers", "The first server has no `url`. The servers are kept as `x-servers`.");
        return;
    };

    let has_variables = first.get("variables").is_some();
    let target = parse_url(&with_defaults(url, first.get("variables")));
    let mut schemes: Vec<&str> = Vec::new();
    // What the three fields of Swagger 2.0 do not say.
    let mut lost = has_variables;
    let mut quiet = first.len() > 1 + usize::from(has_variables);
    if let Some(scheme) = target.scheme.as_deref() {
        match known_scheme(scheme) {
            Some(scheme) => schemes.push(scheme),
            None => lost = true,
        }
    }
    for server in &list[1..] {
        let other = util::str_at(server, "url").filter(|_| server.len() == 1).map(parse_url);
        match other {
            Some(other) if other.host == target.host && other.base_path == target.base_path => {
                match other.scheme.as_deref().and_then(known_scheme) {
                    Some(scheme) if !schemes.contains(&scheme) => schemes.push(scheme),
                    Some(_) => {}
                    None => lost = true,
                }
            }
            _ => lost = true,
        }
    }
    quiet = quiet && !lost;

    let mut next = at;
    if let Some(host) = &target.host {
        next = insert(root, next, "host", util::string(host));
    }
    if let Some(base_path) = &target.base_path {
        next = insert(root, next, "basePath", util::string(base_path));
    }
    if !schemes.is_empty() {
        let schemes = schemes.iter().map(|scheme| util::string(scheme)).collect();
        next = insert(root, next, "schemes", Value::Array(schemes));
    }
    if lost {
        ctx.warn(
            "#/servers",
            "Swagger 2.0 has one host and one base path, and no server variables. \
             The first server gives them, with the default of each variable. The full list is kept as `x-servers`.",
        );
    }
    if quiet {
        ctx.count("the description of a server in `x-servers`");
    }
    if lost || quiet {
        insert(root, next, "x-servers", servers);
    }
}

/// `url` with the default of each server variable in the place of `{name}`.
fn with_defaults(url: &str, variables: Option<&Value>) -> String {
    let mut url = url.to_string();
    for (name, variable) in variables.and_then(util::members).into_iter().flatten() {
        let default = match variable.get("default") {
            Some(Value::String(text)) => text.to_string(),
            // YAML reads a default such as `8080` as a number.
            Some(Value::Number(text)) => text.to_string(),
            _ => continue,
        };
        url = url.replace(&format!("{{{name}}}"), &default);
    }
    url
}

#[derive(Debug, PartialEq)]
struct ServerUrl {
    scheme: Option<String>,
    host: Option<String>,
    base_path: Option<String>,
}

/// The parts of the URL of a server. A URL with no host, such as `/v1`,
/// gives only a base path.
fn parse_url(url: &str) -> ServerUrl {
    let url = url.split(['?', '#']).next().unwrap_or("").trim();
    let (scheme, authority) = match url.split_once("://") {
        Some((scheme, rest)) => (Some(scheme.to_ascii_lowercase()), Some(rest)),
        None => (None, url.strip_prefix("//")),
    };
    let (host, path) = match authority {
        Some(rest) => match rest.split_once('/') {
            Some((host, path)) => (host, format!("/{path}")),
            None => (rest, String::new()),
        },
        None if url.starts_with('/') => ("", url.to_string()),
        None => ("", format!("/{url}")),
    };
    // `/v1/` and a path `/pets` would give `/v1//pets`.
    let path = path.trim_end_matches('/');
    ServerUrl {
        scheme: scheme.filter(|scheme| !scheme.is_empty()),
        host: (!host.is_empty()).then(|| host.to_string()),
        base_path: (!path.is_empty()).then(|| path.to_string()),
    }
}

/// The schemes that Swagger 2.0 allows.
fn known_scheme(scheme: &str) -> Option<&'static str> {
    ["http", "https", "ws", "wss"].into_iter().find(|known| *known == scheme)
}

// --- components -------------------------------------------------------------------

/// Each section of `components` goes to its place at the root. A section
/// that Swagger 2.0 does not have goes to `x-components`.
fn convert_components(root: &mut Value, ctx: &mut Context) {
    let Some((at, components)) = take(root, "components") else {
        return;
    };
    let Value::Object(sections) = components else {
        insert(root, at, "components", components);
        return;
    };

    let mut next = at;
    let mut kept: Vec<(Box<str>, Value)> = Vec::new();
    let mut cookies: Vec<(Box<str>, Value)> = Vec::new();

    for (name, mut section) in sections {
        let pointer = child_pointer("#/components", &name);
        let Value::Object(members) = &mut section else {
            kept.push((name, section));
            continue;
        };
        match &*name {
            "schemas" => {
                for (key, schema) in members.iter_mut() {
                    convert_schema(schema, &child_pointer(&pointer, key), ctx, 0);
                }
                next = insert(root, next, "definitions", section);
            }
            "parameters" => {
                for (key, mut parameter) in std::mem::take(members) {
                    let pointer = child_pointer(&pointer, &key);
                    if ctx.cookie_parameters.contains(&key) {
                        ctx.warn(&pointer, "Swagger 2.0 has no cookie parameters. It is kept in `x-cookie-parameters`.");
                        cookies.push((key, parameter));
                    } else {
                        convert_parameter(&mut parameter, &pointer, ctx);
                        members.push((key, parameter));
                    }
                }
                next = insert(root, next, "parameters", section);
            }
            "responses" => {
                for (key, response) in members.iter_mut() {
                    convert_response(response, &child_pointer(&pointer, key), ctx);
                }
                next = insert(root, next, "responses", section);
            }
            "securitySchemes" => {
                let dropped = convert_security_schemes(members, &pointer, ctx);
                next = insert(root, next, "securityDefinitions", section);
                if !dropped.is_empty() {
                    kept.push((name, Value::Object(dropped)));
                }
            }
            // Each use gets a copy. `keep_request_bodies` keeps the ones
            // that no operation uses.
            "requestBodies" => {}
            "examples" | "headers" | "links" | "callbacks" => {
                if !members.is_empty() {
                    ctx.warn(&pointer, format!("Swagger 2.0 has no shared {name}. They are kept in `x-components`."));
                }
                kept.push((name, section));
            }
            _ => kept.push((name, section)),
        }
    }

    if !cookies.is_empty() {
        next = merge_extension(root, next, "x-cookie-parameters", cookies);
    }
    if !kept.is_empty() {
        merge_extension(root, next, "x-components", kept);
    }
}

/// Puts in `x-components` the request bodies that the document can need
/// still: the ones that no operation uses, and all of them when a callback
/// (which stays in its 3.0 form) can refer to them.
fn keep_request_bodies(root: &mut Value, ctx: &mut Context) {
    let Some(Value::Object(bodies)) = ctx.components.get("requestBodies").cloned() else {
        return;
    };
    let mut kept = Vec::new();
    for (name, body) in bodies {
        let used = ctx.used_request_bodies.iter().any(|used| **used == *name);
        if !used {
            ctx.warn(
                &child_pointer("#/components/requestBodies", &name),
                "No operation uses this request body, and Swagger 2.0 has no shared request bodies. It is kept in `x-components`.",
            );
        }
        if !used || ctx.keep_request_bodies {
            kept.push((name, body));
        }
    }
    if kept.is_empty() {
        return;
    }
    merge_extension(root, usize::MAX, "x-components", vec![("requestBodies".into(), Value::Object(kept))]);
}

// --- security ---------------------------------------------------------------------

/// Changes the security schemes in place to security definitions. Returns
/// the schemes that Swagger 2.0 cannot say.
fn convert_security_schemes(
    members: &mut Vec<(Box<str>, Value)>,
    pointer: &str,
    ctx: &mut Context,
) -> Vec<(Box<str>, Value)> {
    let mut names: Vec<Box<str>> = members.iter().map(|(name, _)| name.clone()).collect();
    let mut definitions: Vec<(Box<str>, Value)> = Vec::new();
    let mut dropped: Vec<(Box<str>, Value)> = Vec::new();

    for (name, mut scheme) in std::mem::take(members) {
        let pointer = child_pointer(pointer, &name);
        if scheme.get("$ref").is_some() {
            definitions.push((name, scheme));
            continue;
        }
        let kind = util::str_at(&scheme, "type").map(str::to_string);
        let reason = match kind.as_deref() {
            Some("http") => {
                let how = util::str_at(&scheme, "scheme").map(str::to_ascii_lowercase);
                match how.as_deref() {
                    Some("basic") => {
                        util::set(&mut scheme, "type", util::string("basic"));
                        util::remove(&mut scheme, "scheme");
                        None
                    }
                    Some("bearer") => {
                        util::set(&mut scheme, "type", util::string("apiKey"));
                        let at = take(&mut scheme, "scheme").map_or(usize::MAX, |(at, _)| at);
                        let at = insert(&mut scheme, at, "name", util::string("Authorization"));
                        insert(&mut scheme, at, "in", util::string("header"));
                        to_extension(&mut scheme, "bearerFormat", "x-bearerFormat");
                        ctx.warn(
                            &pointer,
                            "Swagger 2.0 has no bearer scheme. It is now an API key in the header `Authorization`, \
                             so a client must add `Bearer ` to the token itself.",
                        );
                        None
                    }
                    _ => Some("only the HTTP scheme `basic`"),
                }
            }
            Some("apiKey") if is_cookie(&scheme) => Some("no API key in a cookie"),
            Some("openIdConnect") => Some("no OpenID Connect"),
            Some("oauth2") => match convert_oauth2(&name, scheme, &pointer, &mut names, &mut definitions, ctx) {
                Some(back) => {
                    scheme = back;
                    Some("none of these OAuth2 flows")
                }
                None => continue,
            },
            _ => None,
        };
        match reason {
            Some(reason) => {
                let message = format!(
                    "Swagger 2.0 has {reason}. The scheme is kept in `x-components`, and the security requirements that name it are kept in `x-security`."
                );
                ctx.warn(&pointer, message);
                ctx.dropped_schemes.push(name.clone());
                dropped.push((name, scheme));
            }
            None => definitions.push((name, scheme)),
        }
    }

    *members = definitions;
    dropped
}

/// The name that Swagger 2.0 has for a flow of OpenAPI 3.0.
fn flow_name(flow: &str) -> Option<&'static str> {
    match flow {
        "implicit" => Some("implicit"),
        "password" => Some("password"),
        "clientCredentials" => Some("application"),
        "authorizationCode" => Some("accessCode"),
        _ => None,
    }
}

/// An OAuth2 definition of Swagger 2.0 has one flow, so a scheme gives one
/// definition for each flow. The first has the name of the scheme: the
/// security requirements that name it stay right.
///
/// Gives the scheme back when its `flows` has no flow that Swagger 2.0
/// knows: such a definition would have no `flow`.
fn convert_oauth2(
    name: &str,
    mut scheme: Value,
    pointer: &str,
    names: &mut Vec<Box<str>>,
    definitions: &mut Vec<(Box<str>, Value)>,
    ctx: &mut Context,
) -> Option<Value> {
    let (at, flows) = match take(&mut scheme, "flows") {
        Some((at, Value::Object(flows))) if flows.iter().any(|(flow, value)| flow_name(flow).is_some() && is_object(value)) => {
            (at, flows)
        }
        Some((at, Value::Object(flows))) => {
            insert(&mut scheme, at, "flows", Value::Object(flows));
            return Some(scheme);
        }
        // A `flows` of the wrong type stays as it is.
        Some((at, other)) => {
            insert(&mut scheme, at, "flows", other);
            definitions.push((name.into(), scheme));
            return None;
        }
        None => {
            definitions.push((name.into(), scheme));
            return None;
        }
    };

    let first = definitions.len();
    let mut unknown: Vec<(Box<str>, Value)> = Vec::new();
    for (flow, value) in flows {
        let (Some(old), Value::Object(fields)) = (flow_name(&flow), &value) else {
            unknown.push((flow, value));
            continue;
        };
        let mut definition = scheme.clone();
        let mut next = insert(&mut definition, at, "flow", util::string(old));
        for (key, field) in fields {
            let key = match &**key {
                "refreshUrl" => {
                    ctx.count("`refreshUrl` as `x-refreshUrl`");
                    "x-refreshUrl"
                }
                key => key,
            };
            next = insert_new(&mut definition, next, key, field.clone());
        }
        // Swagger 2.0 requires `scopes`.
        insert_new(&mut definition, next, "scopes", Value::Object(Vec::new()));

        if definitions.len() == first {
            definitions.push((name.into(), definition));
            continue;
        }
        let mut new_name = format!("{name}_{old}");
        while names.iter().any(|taken| **taken == *new_name) {
            new_name.push('_');
        }
        names.push(new_name.as_str().into());
        ctx.warn(
            pointer,
            format!(
                "Swagger 2.0 has one flow for each OAuth2 definition. The flow `{flow}` is now the definition `{new_name}`. \
                 The security requirements name only `{name}`."
            ),
        );
        definitions.push((new_name.into(), definition));
    }

    let unknown: Vec<(Box<str>, Value)> = unknown
        .into_iter()
        .filter_map(|(flow, value)| match definitions.get_mut(first) {
            // An extension of `flows` goes to the first definition.
            Some((_, definition)) if flow.starts_with("x-") => {
                push(definition, &flow, value);
                None
            }
            _ => Some((flow, value)),
        })
        .collect();
    if !unknown.is_empty()
        && let Some((_, definition)) = definitions.get_mut(first)
    {
        push(definition, "x-flows", Value::Object(unknown));
        ctx.warn(pointer, "Swagger 2.0 does not know some of the flows. They are kept as `x-flows`.");
    }
    None
}

/// Takes the schemes that Swagger 2.0 cannot say out of `security`. The
/// requirements as they were are kept as `x-security`.
fn fix_security(holder: &mut Value, pointer: &str, ctx: &mut Context) {
    if ctx.dropped_schemes.is_empty() {
        return;
    }
    let is_dropped = |name: &str| ctx.dropped_schemes.iter().any(|dropped| **dropped == *name);
    let uses = match holder.get("security") {
        Some(Value::Array(requirements)) => requirements
            .iter()
            .any(|requirement| util::members(requirement).is_some_and(|names| names.iter().any(|(name, _)| is_dropped(name)))),
        _ => false,
    };
    if !uses {
        return;
    }
    let Some((at, original)) = take(holder, "security") else {
        return;
    };
    let mut kept = Vec::new();
    if let Value::Array(requirements) = original.clone() {
        for mut requirement in requirements {
            if let Value::Object(names) = &mut requirement {
                let had = names.len();
                names.retain(|(name, _)| !is_dropped(name));
                // An empty requirement means "no security". A requirement
                // that lost all its schemes must not turn into that.
                if names.is_empty() && had > 0 {
                    continue;
                }
            }
            kept.push(requirement);
        }
    }
    let mut next = at;
    if !kept.is_empty() {
        next = insert(holder, next, "security", Value::Array(kept));
    }
    insert(holder, next, "x-security", original);
    ctx.warn(
        &child_pointer(pointer, "security"),
        "Some requirements name a security scheme that Swagger 2.0 cannot say. Those schemes are taken out. The requirements as they were are kept as `x-security`.",
    );
}

// --- paths and operations ---------------------------------------------------------

fn convert_path_item(item: &mut Value, pointer: &str, ctx: &mut Context) {
    if !is_object(item) || item.get("$ref").is_some() {
        return;
    }
    servers_to_extension(item, pointer, ctx);
    if to_extension(item, "summary", "x-summary") {
        ctx.count("`summary` of a path as `x-summary`");
    }
    if to_extension(item, "description", "x-description") {
        ctx.count("`description` of a path as `x-description`");
    }
    convert_parameter_list(item, pointer, ctx);
    for method in util::METHODS {
        if let Some(operation) = util::get_mut(item, method) {
            convert_operation(operation, &child_pointer(pointer, method), ctx);
        }
    }
    if to_extension(item, "trace", "x-trace") {
        ctx.warn(&child_pointer(pointer, "trace"), "Swagger 2.0 has no `trace` method. The operation is kept as `x-trace`.");
    }
}

fn servers_to_extension(holder: &mut Value, pointer: &str, ctx: &mut Context) {
    if to_extension(holder, "servers", "x-servers") {
        ctx.warn(
            &child_pointer(pointer, "servers"),
            "Swagger 2.0 has servers only for the full document. These are kept as `x-servers`.",
        );
    }
}

fn convert_operation(operation: &mut Value, pointer: &str, ctx: &mut Context) {
    if !is_object(operation) {
        return;
    }
    servers_to_extension(operation, pointer, ctx);
    if to_extension(operation, "callbacks", "x-callbacks") {
        ctx.keep_request_bodies = true;
        ctx.warn(&child_pointer(pointer, "callbacks"), "Swagger 2.0 has no callbacks. They are kept as `x-callbacks`.");
    }
    // The parameters first: the request body adds parameters that are in
    // their 2.0 form already.
    convert_parameter_list(operation, pointer, ctx);
    convert_request_body(operation, pointer, ctx);

    let mut produces: Vec<Box<str>> = Vec::new();
    let responses_pointer = child_pointer(pointer, "responses");
    if let Some(Value::Object(responses)) = util::get_mut(operation, "responses") {
        for (code, response) in responses.iter_mut().filter(|(code, _)| !code.starts_with("x-")) {
            for media_type in convert_response(response, &child_pointer(&responses_pointer, code), ctx) {
                if !produces.contains(&media_type) {
                    produces.push(media_type);
                }
            }
        }
    }
    if !produces.is_empty() {
        let at = operation.position("responses").unwrap_or(usize::MAX);
        let produces = produces.iter().map(|media_type| util::string(media_type)).collect();
        insert_new(operation, at, "produces", Value::Array(produces));
    }
    fix_security(operation, pointer, ctx);
}

// --- parameters -------------------------------------------------------------------

/// Converts the `parameters` of an operation or of a path. The cookie
/// parameters go to `x-cookie-parameters`.
fn convert_parameter_list(holder: &mut Value, pointer: &str, ctx: &mut Context) {
    let pointer = child_pointer(pointer, "parameters");
    let Some(Value::Array(parameters)) = util::get_mut(holder, "parameters") else {
        return;
    };
    let mut cookies = Vec::new();
    let mut kept = Vec::new();
    for (index, mut parameter) in std::mem::take(parameters).into_iter().enumerate() {
        let pointer = child_pointer(&pointer, &index.to_string());
        if ctx.is_cookie_parameter(&parameter) {
            ctx.warn(&pointer, "Swagger 2.0 has no cookie parameters. It is kept in `x-cookie-parameters`.");
            cookies.push(parameter);
        } else {
            convert_parameter(&mut parameter, &pointer, ctx);
            kept.push(parameter);
        }
    }
    *parameters = kept;
    if !cookies.is_empty() {
        let at = holder.position("parameters").map_or(usize::MAX, |at| at + 1);
        insert(holder, at, "x-cookie-parameters", Value::Array(cookies));
    }
}

/// A parameter of Swagger 2.0 has the keys of its schema on itself.
fn convert_parameter(parameter: &mut Value, pointer: &str, ctx: &mut Context) {
    // OpenAPI 3.0 has no `in: body`. A body parameter is in its 2.0 form
    // already, and its `schema` must stay.
    if !is_object(parameter) || parameter.get("$ref").is_some() || util::str_at(parameter, "in") == Some("body") {
        return;
    }
    // A `style` that is not a string, or an `explode` that is not a bool,
    // stays as it is: the step cannot read it.
    let style = match parameter.get("style") {
        Some(Value::String(_)) => util::remove(parameter, "style"),
        _ => None,
    };
    let explode = match parameter.get("explode") {
        Some(Value::Bool(_)) => util::remove(parameter, "explode"),
        _ => None,
    };
    if to_extension(parameter, "allowReserved", "x-allowReserved") {
        ctx.warn(pointer, "Swagger 2.0 has no `allowReserved`. It is kept as `x-allowReserved`.");
    }
    flatten_schema_of(parameter, pointer, ctx);

    let style = style.as_ref().and_then(util::as_str);
    let location = util::str_at(parameter, "in").unwrap_or("").to_string();
    let in_query = location == "query";
    // The default of `explode` is true for the style `form` only.
    let explodes = match &explode {
        Some(Value::Bool(explode)) => *explode,
        _ => style.map_or(in_query, |style| style == "form"),
    };
    let is_array = util::str_at(parameter, "type") == Some("array");

    // The step from 2.0 to 3.0 has no style for `tsv` and leaves this.
    if is_array && util::str_at(parameter, "x-collectionFormat") == Some("tsv") {
        util::remove(parameter, "x-collectionFormat");
        push(parameter, "collectionFormat", util::string("tsv"));
        return;
    }
    let format = match (is_array, in_query, style) {
        (true, true, None | Some("form")) => Some(if explodes { "multi" } else { "csv" }),
        (true, true, Some("spaceDelimited")) => Some("ssv"),
        (true, true, Some("pipeDelimited")) => Some("pipes"),
        // `csv` is the default of Swagger 2.0, and all that a path or a
        // header of 3.0 can have.
        (true, false, None | Some("simple")) => None,
        (false, true, None | Some("form")) | (false, false, None | Some("simple")) => None,
        _ => {
            if let Some(style) = style {
                push(parameter, "x-style", util::string(style));
            }
            if let Some(explode) = explode {
                push(parameter, "x-explode", explode);
            }
            ctx.warn(pointer, "Swagger 2.0 cannot say this `style`. It is kept as `x-style`.");
            None
        }
    };
    if let Some(format) = format {
        push(parameter, "collectionFormat", util::string(format));
    }
}

/// A header of a response. Swagger 2.0 has no shared headers, so a
/// reference gets a copy of its target.
fn convert_header(header: &mut Value, pointer: &str, ctx: &mut Context) {
    if let Some(target) = ctx.resolve(header, "headers") {
        *header = target;
    }
    if !is_object(header) {
        return;
    }
    if header.get("$ref").is_some() {
        ctx.warn(
            pointer,
            "Swagger 2.0 has no shared headers, and this reference leads to nothing in the document. It stays as it is.",
        );
        return;
    }
    // A header of 3.0 has only the style `simple`, which is `csv`.
    util::remove(header, "style");
    util::remove(header, "explode");
    if to_extension(header, "required", "x-required") {
        ctx.count("`required` of a header as `x-required`");
    }
    flatten_schema_of(header, pointer, ctx);
}

/// The part that a parameter and a header share: the keys of `schema` (or
/// of the schema of `content`) go on the object itself.
fn flatten_schema_of(target: &mut Value, pointer: &str, ctx: &mut Context) {
    if to_extension(target, "deprecated", "x-deprecated") {
        ctx.count("`deprecated` as `x-deprecated`");
    }
    if to_extension(target, "example", "x-example") {
        ctx.count("`example` as `x-example`");
    }
    if to_extension(target, "examples", "x-examples") {
        ctx.count("`examples` as `x-examples`");
    }

    let schema = match take(target, "schema") {
        Some(found) => Some(found),
        None => take(target, "content").map(|(at, content)| {
            let schema = content.child(0).and_then(|media| media.get("schema")).cloned();
            let at = insert(target, at, "x-content", content);
            ctx.warn(
                &child_pointer(pointer, "content"),
                "Swagger 2.0 has no media type here. The schema of the first media type is used, and `content` is kept as `x-content`.",
            );
            (at, schema.unwrap_or(Value::Null))
        }),
    };
    match schema {
        Some((at, schema)) if is_object(&schema) => {
            flatten_schema(target, at, schema, &child_pointer(pointer, "schema"), ctx);
        }
        Some((at, Value::Null)) => {
            insert_new(target, at, "type", util::string("string"));
        }
        // A schema that is not an object stays as it is.
        Some((at, other)) => {
            insert(target, at, "schema", other);
        }
        // Swagger 2.0 requires a type.
        None => {
            insert_new(target, usize::MAX, "type", util::string("string"));
        }
    }
}

/// Puts the keys of `schema` on `target` from the position `at`. A schema
/// that is not simple gives `type: string`, and is kept as `x-schema`.
fn flatten_schema(target: &mut Value, at: usize, schema: Value, pointer: &str, ctx: &mut Context) {
    let Some(mut simple) = ctx.simple(&schema, REF_HOPS) else {
        let at = insert_new(target, at, "type", util::string("string"));
        insert(target, at, "x-schema", schema);
        ctx.warn(
            pointer,
            "Swagger 2.0 allows only a simple type or an array of simple types here. The type is now `string`, and the schema is kept as `x-schema`.",
        );
        return;
    };
    let mut next = at;
    if target.get("description").is_none()
        && let Some(description) = util::remove(&mut simple, "description")
    {
        next = insert(target, next, "description", description);
    }
    for (key, value) in simple_members(simple, pointer, ctx) {
        next = insert_new(target, next, &key, value);
    }
}

/// The members that a simple schema gives to a parameter, a header or an
/// `items` of Swagger 2.0. `Context::simple` made the schema, so it has no
/// more than `REF_HOPS` levels of `items`.
fn simple_members(schema: Value, pointer: &str, ctx: &mut Context) -> Vec<(Box<str>, Value)> {
    let Value::Object(members) = schema else {
        return Vec::new();
    };
    let mut out: Vec<(Box<str>, Value)> = Vec::new();
    let mut rest: Vec<(Box<str>, Value)> = Vec::new();
    for (key, value) in members {
        match &*key {
            "items" => {
                let items = simple_members(value, &child_pointer(pointer, "items"), ctx);
                out.push((key, Value::Object(items)));
            }
            "nullable" => {
                ctx.count("`nullable` as `x-nullable`");
                out.push(("x-nullable".into(), value));
            }
            "example" => {
                ctx.count("`example` as `x-example`");
                out.push(("x-example".into(), value));
            }
            "deprecated" => {
                ctx.count("`deprecated` as `x-deprecated`");
                out.push(("x-deprecated".into(), value));
            }
            name if SIMPLE_KEYS.contains(&name) || name.starts_with("x-") => out.push((key, value)),
            _ => rest.push((key, value)),
        }
    }
    if !rest.is_empty() {
        // Keys that only describe the value change nothing that a client
        // sends or gets, so they are counted, not warned about one by one.
        let names: Vec<String> =
            rest.iter().filter(|(key, _)| !DOC_KEYS.contains(&&**key)).map(|(key, _)| format!("`{key}`")).collect();
        if names.is_empty() {
            ctx.count("`title`, `description`, `readOnly` and the like of a simple schema in `x-schema`");
        } else {
            ctx.warn(pointer, format!("Swagger 2.0 cannot say {} here. It is kept in `x-schema`.", names.join(", ")));
        }
        out.push(("x-schema".into(), Value::Object(rest)));
    }
    out
}

/// The keys of a schema that only describe it.
const DOC_KEYS: [&str; 6] = ["title", "description", "readOnly", "writeOnly", "xml", "externalDocs"];

// --- content ----------------------------------------------------------------------

fn is_json_like(media_type: &str) -> bool {
    media_type.to_ascii_lowercase().contains("json")
}

fn is_form(media_type: &str) -> bool {
    let media_type = media_type.trim().to_ascii_lowercase();
    media_type.starts_with("application/x-www-form-urlencoded") || media_type.starts_with("multipart/form-data")
}

/// What a `content` of 3.0 gives to Swagger 2.0, which has one schema for
/// all media types.
struct Content {
    media_types: Vec<Box<str>>,
    /// The media type that gives the schema.
    chosen: Option<Box<str>>,
    schema: Option<Value>,
    /// One example for each media type that has one.
    examples: Vec<(Box<str>, Value)>,
    /// What has no place in 2.0, by media type.
    rest: Vec<(Box<str>, Value)>,
    /// Whether `rest` has more than extensions.
    lossy: bool,
}

fn split_content(content: Vec<(Box<str>, Value)>, chosen: Option<usize>, ctx: &Context) -> Content {
    let chosen_schema = chosen.and_then(|at| content.get(at)).and_then(|(_, media)| media.get("schema")).cloned();
    let mut out = Content {
        media_types: Vec::new(),
        chosen: chosen.and_then(|at| content.get(at)).map(|(media_type, _)| media_type.clone()),
        schema: None,
        examples: Vec::new(),
        rest: Vec::new(),
        lossy: false,
    };
    for (index, (media_type, mut media)) in content.into_iter().enumerate() {
        out.media_types.push(media_type.clone());
        if !is_object(&media) {
            out.lossy = true;
            out.rest.push((media_type, media));
            continue;
        }
        match util::remove(&mut media, "schema") {
            Some(schema) if Some(index) == chosen => out.schema = Some(schema),
            // The same schema for a second media type is the common case,
            // and nothing of it is lost.
            Some(schema) if Some(&schema) == chosen_schema.as_ref() => {}
            Some(schema) => {
                insert(&mut media, 0, "schema", schema);
            }
            None => {}
        }
        if let Some(example) = util::remove(&mut media, "example") {
            out.examples.push((media_type.clone(), example));
        } else if let Some(named) = util::remove(&mut media, "examples") {
            match single_example(&named, ctx) {
                Some(example) => out.examples.push((media_type.clone(), example)),
                None => push(&mut media, "examples", named),
            }
        }
        if let Value::Object(members) = &media
            && !members.is_empty()
        {
            out.lossy = out.lossy || members.iter().any(|(key, _)| !key.starts_with("x-"));
            out.rest.push((media_type, media));
        }
    }
    out
}

/// The value of `examples` when it has one example with a value in the
/// document. More examples, or one in another file, have no place in 2.0.
fn single_example(named: &Value, ctx: &Context) -> Option<Value> {
    let members = util::members(named)?;
    let [(_, example)] = members.as_slice() else {
        return None;
    };
    let resolved = ctx.resolve(example, "examples");
    resolved.as_ref().unwrap_or(example).get("value").cloned()
}

const CONTENT_LOST: &str = "Swagger 2.0 has one schema for all media types, and one example for each. What does not fit is kept in `x-content`.";

/// `{type: string, format: binary}` is `{type: file}` in Swagger 2.0.
fn binary_to_file(schema: &mut Value) {
    if util::str_at(schema, "type") == Some("string") && util::str_at(schema, "format") == Some("binary") {
        util::set(schema, "type", util::string("file"));
        util::remove(schema, "format");
    }
}

// --- request bodies ---------------------------------------------------------------

/// `requestBody` gives one `in: body` parameter, or one `in: formData`
/// parameter for each property of a form. Its media types give `consumes`.
fn convert_request_body(operation: &mut Value, pointer: &str, ctx: &mut Context) {
    // With a `parameters` that is not a list there is no place for the body.
    if operation.get("parameters").is_some_and(|parameters| !matches!(parameters, Value::Array(_))) {
        return;
    }
    let Some((at, mut body)) = take(operation, "requestBody") else {
        return;
    };
    let pointer = child_pointer(pointer, "requestBody");
    // A reference to a request body of the wrong type stays a reference,
    // and what it points to must stay in `x-components`.
    if let Some(target) = ctx.resolve(&body, "requestBodies").filter(is_object) {
        let names = ctx.request_body_names(&body);
        ctx.used_request_bodies.extend(names);
        body = target;
    }
    if body.get("$ref").is_some() {
        insert(operation, at, "x-requestBody", body);
        ctx.warn(
            &pointer,
            "Swagger 2.0 has no shared request bodies, and this reference leads to nothing in the document. It is kept as `x-requestBody`.",
        );
        return;
    }
    let content = match take(&mut body, "content") {
        Some((_, Value::Object(content))) => content,
        None if is_object(&body) => Vec::new(),
        // A body or a `content` of the wrong type stays as it is.
        Some((content_at, other)) => {
            insert(&mut body, content_at, "content", other);
            insert(operation, at, "requestBody", body);
            return;
        }
        None => {
            insert(operation, at, "requestBody", body);
            return;
        }
    };

    let position = |test: &dyn Fn(&str) -> bool| content.iter().position(|(media_type, media)| is_object(media) && test(media_type));
    let form = position(&is_form);
    let other = position(&is_json_like).or_else(|| position(&|media_type| !is_form(media_type)));
    let split = split_content(content, other.or(form), ctx);
    let content_pointer = child_pointer(&pointer, "content");
    let schema_pointer = match &split.chosen {
        Some(chosen) => child_pointer(&child_pointer(&content_pointer, chosen), "schema"),
        None => content_pointer.clone(),
    };

    let fields = match (&split.schema, other) {
        (Some(schema), None) => {
            let fields = form_parameters(schema, &schema_pointer, ctx);
            if fields.is_none() {
                ctx.warn(
                    &schema_pointer,
                    "The schema of the form has no `properties` to make form parameters from. It is now the schema of a body parameter.",
                );
            }
            fields
        }
        _ => None,
    };

    let description = util::remove(&mut body, "description");
    let required = util::remove(&mut body, "required");
    let name = match util::remove(&mut body, "x-codegen-request-body-name") {
        Some(Value::String(name)) => name,
        _ => "body".into(),
    };
    let examples = (!split.examples.is_empty()).then_some(Value::Object(split.examples));
    let rest = (!split.rest.is_empty()).then_some(Value::Object(split.rest));
    if split.lossy {
        ctx.warn(&content_pointer, CONTENT_LOST);
    }
    // The extensions of the body.
    let extensions = util::members(&body).cloned().unwrap_or_default();

    let mut next = at;
    if !split.media_types.is_empty() {
        let consumes = split.media_types.iter().map(|media_type| util::string(media_type)).collect();
        next = insert_new(operation, next, "consumes", Value::Array(consumes));
    }

    let parameters = match fields {
        Some((fields, schema_rest)) => {
            // Form parameters have no place for what is said of the body
            // as a whole.
            let mut whole: Vec<(Box<str>, Value)> = Vec::new();
            whole.extend(description.map(|description| ("description".into(), description)));
            whole.extend(required.map(|required| ("required".into(), required)));
            if !schema_rest.is_empty() {
                let mut schema = Value::Object(schema_rest);
                convert_schema(&mut schema, &schema_pointer, ctx, 0);
                whole.push(("schema".into(), schema));
            }
            whole.extend(examples.map(|examples| ("examples".into(), examples)));
            whole.extend(rest.map(|rest| ("content".into(), rest)));
            whole.extend(extensions);
            if !whole.is_empty() {
                ctx.count("what a form body says of the whole body in `x-requestBody`");
                next = insert(operation, next, "x-requestBody", Value::Object(whole));
            }
            fields
        }
        None => {
            let mut schema = split.schema.unwrap_or(Value::Object(Vec::new()));
            convert_schema(&mut schema, &schema_pointer, ctx, 0);
            let mut parameter = util::object(vec![("name", Value::String(name)), ("in", util::string("body"))]);
            if let Some(members) = util::members_mut(&mut parameter) {
                members.extend(description.map(|description| ("description".into(), description)));
                members.extend(required.map(|required| ("required".into(), required)));
                members.push(("schema".into(), schema));
                members.extend(examples.map(|examples| ("x-examples".into(), examples)));
                members.extend(rest.map(|rest| ("x-content".into(), rest)));
                members.extend(extensions);
            }
            vec![parameter]
        }
    };

    match util::get_mut(operation, "parameters") {
        Some(Value::Array(existing)) => existing.extend(parameters),
        _ => {
            insert(operation, next, "parameters", Value::Array(parameters));
        }
    }
}

/// One `in: formData` parameter for each property of the schema of a
/// form, and the keys of an inline schema that the parameters do not say
/// (such as `additionalProperties`). `None` for a schema that is not an
/// object with properties.
fn form_parameters(schema: &Value, pointer: &str, ctx: &mut Context) -> Option<(Vec<Value>, Members)> {
    let resolved = ctx.resolve(schema, "schemas");
    // A schema in `definitions` stays there, so only an inline one can lose keys.
    let rest: Members = match (&resolved, util::members(schema)) {
        (None, Some(members)) => members
            .iter()
            .filter(|(key, _)| !["type", "properties", "required"].contains(&&**key))
            .cloned()
            .collect(),
        _ => Vec::new(),
    };
    let schema = resolved.as_ref().unwrap_or(schema);
    if schema.get("$ref").is_some() {
        return None;
    }
    let properties = schema.get("properties").and_then(util::members)?.clone();
    let required: Vec<&str> = match schema.get("required") {
        Some(Value::Array(names)) => names.iter().filter_map(util::as_str).collect(),
        _ => Vec::new(),
    };
    let pointer = child_pointer(pointer, "properties");

    let mut parameters = Vec::new();
    for (name, property) in properties {
        let mut parameter = util::object(vec![("name", util::string(&name)), ("in", util::string("formData"))]);
        if required.contains(&&*name) {
            push(&mut parameter, "required", Value::Bool(true));
        }
        flatten_schema(&mut parameter, usize::MAX, property, &child_pointer(&pointer, &name), ctx);
        binary_to_file(&mut parameter);
        // A form of 3.0 sends each item of an array as its own field.
        if util::str_at(&parameter, "type") == Some("array") {
            push(&mut parameter, "collectionFormat", util::string("multi"));
        }
        parameters.push(parameter);
    }
    Some((parameters, rest))
}

// --- responses --------------------------------------------------------------------

/// Converts a response in place. Returns its media types, which the
/// operation collects in `produces`.
fn convert_response(response: &mut Value, pointer: &str, ctx: &mut Context) -> Vec<Box<str>> {
    if !is_object(response) {
        return Vec::new();
    }
    if response.get("$ref").is_some() {
        // A shared response is converted in `components`. The operation
        // needs its media types still.
        let target = ctx.resolve(response, "responses");
        let content = target.as_ref().and_then(|target| target.get("content")).and_then(util::members);
        return content.map(|content| content.iter().map(|(media_type, _)| media_type.clone()).collect()).unwrap_or_default();
    }

    if to_extension(response, "links", "x-links") {
        ctx.warn(&child_pointer(pointer, "links"), "Swagger 2.0 has no links. They are kept as `x-links`.");
    }
    let headers_pointer = child_pointer(pointer, "headers");
    if let Some(Value::Object(headers)) = util::get_mut(response, "headers") {
        for (name, header) in headers.iter_mut() {
            convert_header(header, &child_pointer(&headers_pointer, name), ctx);
        }
    }

    let (at, content) = match take(response, "content") {
        Some((at, Value::Object(content))) => (at, content),
        Some((at, other)) => {
            insert(response, at, "content", other);
            return Vec::new();
        }
        None => return Vec::new(),
    };
    let content_pointer = child_pointer(pointer, "content");
    let first = content.iter().position(|(_, media)| is_object(media));
    let split = split_content(content, first, ctx);

    let mut next = at;
    if let Some(mut schema) = split.schema {
        let chosen = split.chosen.as_deref().unwrap_or("");
        binary_to_file(&mut schema);
        convert_schema(&mut schema, &child_pointer(&child_pointer(&content_pointer, chosen), "schema"), ctx, 0);
        next = insert(response, next, "schema", schema);
    }
    if !split.examples.is_empty() {
        next = insert(response, next, "examples", Value::Object(split.examples));
    }
    if !split.rest.is_empty() {
        insert(response, next, "x-content", Value::Object(split.rest));
    }
    if split.lossy {
        ctx.warn(&content_pointer, CONTENT_LOST);
    }
    split.media_types
}

// --- schemas ----------------------------------------------------------------------

/// Changes a Schema Object of 3.0 to one of Swagger 2.0, with the schemas
/// in it.
fn convert_schema(schema: &mut Value, pointer: &str, ctx: &mut Context, depth: usize) {
    if depth > DEPTH_LIMIT || !is_object(schema) {
        return;
    }
    if to_extension(schema, "nullable", "x-nullable") {
        ctx.count("`nullable` as `x-nullable`");
    }
    if to_extension(schema, "deprecated", "x-deprecated") {
        ctx.count("`deprecated` as `x-deprecated`");
    }
    if to_extension(schema, "writeOnly", "x-writeOnly") {
        ctx.count("`writeOnly` as `x-writeOnly`");
    }
    for (key, extension) in [("oneOf", "x-oneOf"), ("anyOf", "x-anyOf"), ("not", "x-not")] {
        if to_extension(schema, key, extension) {
            ctx.warn(
                &child_pointer(pointer, key),
                format!("Swagger 2.0 has `allOf` only, and no `{key}`. It is kept as `{extension}`."),
            );
        }
    }
    convert_discriminator(schema, pointer, ctx);

    let Value::Object(members) = schema else {
        return;
    };
    for (key, value) in members.iter_mut() {
        // The pointer has the name that the key had in the source.
        let source_key = key.strip_prefix("x-").filter(|name| ["oneOf", "anyOf", "not"].contains(name)).unwrap_or(key);
        let pointer = child_pointer(pointer, source_key);
        match (source_key, value) {
            ("properties", Value::Object(properties)) => {
                for (name, property) in properties.iter_mut() {
                    convert_schema(property, &child_pointer(&pointer, name), ctx, depth + 1);
                }
            }
            ("allOf" | "oneOf" | "anyOf", Value::Array(schemas)) => {
                for (index, item) in schemas.iter_mut().enumerate() {
                    convert_schema(item, &child_pointer(&pointer, &index.to_string()), ctx, depth + 1);
                }
            }
            ("items" | "additionalProperties" | "not", value) => convert_schema(value, &pointer, ctx, depth + 1),
            _ => {}
        }
    }
}

/// `discriminator` is the name of a property in Swagger 2.0, and an object
/// with that name in 3.0.
fn convert_discriminator(schema: &mut Value, pointer: &str, ctx: &mut Context) {
    let Some(name) = schema.get("discriminator").and_then(|discriminator| discriminator.get("propertyName")).cloned() else {
        return;
    };
    if !matches!(name, Value::String(_)) {
        return;
    }
    let Some((at, mut discriminator)) = take(schema, "discriminator") else {
        return;
    };
    let at = insert(schema, at, "discriminator", name);
    let Some(mut mapping) = util::remove(&mut discriminator, "mapping") else {
        return;
    };
    // The values are references, but not under a `$ref` key.
    for (_, target) in util::members_mut(&mut mapping).into_iter().flatten() {
        if let Some(new) = util::as_str(target).and_then(|reference| ctx.rewrite_ref(reference)) {
            *target = util::string(&new);
        }
    }
    insert(schema, at, "x-discriminator-mapping", mapping);
    ctx.warn(
        &child_pointer(pointer, "discriminator"),
        "The discriminator of Swagger 2.0 is only the name of a property. The mapping is kept as `x-discriminator-mapping`.",
    );
}

// --- references -------------------------------------------------------------------

/// The keys whose members have names that the author chose. A member with
/// a name such as `example` or `default` is not a keyword there.
const NAME_MAPS: [&str; 18] = [
    "properties",
    "definitions",
    "parameters",
    "responses",
    "securityDefinitions",
    "paths",
    "headers",
    "schemas",
    "requestBodies",
    "securitySchemes",
    "links",
    "callbacks",
    "content",
    "x-components",
    "x-content",
    "x-callbacks",
    "x-links",
    "x-cookie-parameters",
];

/// The keys that hold data of the API, not parts of the description. A
/// `$ref` in there is data too.
const DATA_KEYS: [&str; 7] = ["example", "examples", "x-examples", "default", "enum", "x-example", "value"];

/// Gives each `$ref` to a place that moved its new text.
fn rewrite_refs(value: &mut Value, names: bool, ctx: &Context, depth: usize) {
    if depth > DEPTH_LIMIT {
        return;
    }
    match value {
        Value::Array(items) => {
            for item in items {
                rewrite_refs(item, false, ctx, depth + 1);
            }
        }
        Value::Object(members) => {
            for (key, child) in members.iter_mut() {
                if names {
                    rewrite_refs(child, false, ctx, depth + 1);
                    continue;
                }
                match (&**key, child) {
                    ("$ref", Value::String(reference)) => {
                        if let Some(new) = ctx.rewrite_ref(reference) {
                            *reference = new.into();
                        }
                    }
                    // Each example is a value, or a reference to an example.
                    ("examples" | "x-examples", Value::Object(examples)) => {
                        for (_, example) in examples.iter_mut() {
                            if let Some(Value::String(reference)) = util::get_mut(example, "$ref")
                                && let Some(new) = ctx.rewrite_ref(reference)
                            {
                                *reference = new.into();
                            }
                        }
                    }
                    (key, _) if DATA_KEYS.contains(&key) => {}
                    (key, child) => rewrite_refs(child, NAME_MAPS.contains(&key), ctx, depth + 1),
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::note::Level;

    fn parse(json: &str) -> Value {
        Value::parse(json.to_string()).unwrap()
    }

    fn run(source: &str) -> (String, Vec<Note>) {
        let mut document = parse(source);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);
        (document.to_json(0), notes)
    }

    /// The source is the members of the root after `openapi`, and the
    /// expected text the members after `swagger`.
    fn check(source: &str, expected: &str) -> Vec<Note> {
        let (out, notes) = run(&format!(r#"{{"openapi":"3.0.3",{source}}}"#));
        assert_eq!(out, parse(&format!(r#"{{"swagger":"2.0",{expected}}}"#)).to_json(0));
        notes
    }

    fn warnings(notes: &[Note]) -> Vec<&str> {
        notes.iter().filter(|note| note.level == Level::Warning).map(|note| note.pointer.as_str()).collect()
    }

    fn infos(notes: &[Note]) -> Vec<&str> {
        notes.iter().filter(|note| note.level == Level::Info).map(|note| note.message.as_str()).collect()
    }

    #[test]
    fn a_document_with_nothing_to_convert_changes_only_the_version() {
        let notes = check(
            r#""info":{"title":"T","version":"1"},"x-a":{"b":1},"tags":[{"name":"t"}],"paths":{}"#,
            r#""info":{"title":"T","version":"1"},"x-a":{"b":1},"tags":[{"name":"t"}],"paths":{}"#,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn the_version_is_the_first_member() {
        let (out, _) = run(r#"{"info":{},"openapi":"3.0.0","paths":{}}"#);
        assert_eq!(out, r#"{"swagger":"2.0","info":{},"paths":{}}"#);
    }

    #[test]
    fn a_document_that_is_not_an_object_stays_as_it_is() {
        let (out, notes) = run("[1,2]");
        assert_eq!(out, "[1,2]");
        assert_eq!(notes, Vec::new());
    }

    // --- servers ---

    #[test]
    fn the_first_server_gives_host_base_path_and_schemes() {
        let notes = check(
            r#""servers":[{"url":"https://api.example.com:8443/v1/"}],"paths":{}"#,
            r#""host":"api.example.com:8443","basePath":"/v1","schemes":["https"],"paths":{}"#,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn a_server_with_no_host_gives_only_a_base_path() {
        check(r#""servers":[{"url":"/api"}],"paths":{}"#, r#""basePath":"/api","paths":{}"#);
        check(r#""servers":[{"url":"/"}],"paths":{}"#, r#""paths":{}"#);
        check(r#""servers":[],"paths":{}"#, r#""paths":{}"#);
    }

    #[test]
    fn reads_the_parts_of_a_url() {
        let url = |scheme: Option<&str>, host: Option<&str>, base_path: Option<&str>| ServerUrl {
            scheme: scheme.map(str::to_string),
            host: host.map(str::to_string),
            base_path: base_path.map(str::to_string),
        };
        assert_eq!(parse_url("HTTPS://a.com"), url(Some("https"), Some("a.com"), None));
        assert_eq!(parse_url("//a.com/b/c?d=1#e"), url(None, Some("a.com"), Some("/b/c")));
        assert_eq!(parse_url("v2"), url(None, None, Some("/v2")));
        assert_eq!(parse_url(""), url(None, None, None));
    }

    #[test]
    fn server_variables_get_their_defaults() {
        let servers = r#"[{"url":"{scheme}://{host}:{port}/{base}","variables":{"scheme":{"default":"https","enum":["https","http"]},"host":{"default":"a.com"},"port":{"default":8080},"base":{"default":"v2"}}}]"#;
        let notes = check(
            &format!(r#""servers":{servers},"paths":{{}}"#),
            &format!(r#""host":"a.com:8080","basePath":"/v2","schemes":["https"],"x-servers":{servers},"paths":{{}}"#),
        );
        assert_eq!(warnings(&notes), ["#/servers"]);
    }

    #[test]
    fn servers_that_differ_only_in_the_scheme_give_more_schemes() {
        let notes = check(
            r#""servers":[{"url":"https://a.com/v1"},{"url":"http://a.com/v1"},{"url":"https://a.com/v1"}],"paths":{}"#,
            r#""host":"a.com","basePath":"/v1","schemes":["https","http"],"paths":{}"#,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn further_servers_are_kept_as_x_servers() {
        let servers = r#"[{"url":"https://a.com"},{"url":"https://b.com"}]"#;
        let notes = check(
            &format!(r#""servers":{servers},"paths":{{}}"#),
            &format!(r#""host":"a.com","schemes":["https"],"x-servers":{servers},"paths":{{}}"#),
        );
        assert_eq!(warnings(&notes), ["#/servers"]);
    }

    #[test]
    fn the_description_of_a_server_is_kept_with_no_warning() {
        let servers = r#"[{"url":"https://a.com","description":"Production"}]"#;
        let notes = check(
            &format!(r#""servers":{servers},"paths":{{}}"#),
            &format!(r#""host":"a.com","schemes":["https"],"x-servers":{servers},"paths":{{}}"#),
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
        assert_eq!(infos(&notes).len(), 1);
    }

    #[test]
    fn a_scheme_that_swagger_does_not_have_is_left_out() {
        let servers = r#"[{"url":"mqtt://a.com"}]"#;
        let notes = check(
            &format!(r#""servers":{servers},"paths":{{}}"#),
            &format!(r#""host":"a.com","x-servers":{servers},"paths":{{}}"#),
        );
        assert_eq!(warnings(&notes), ["#/servers"]);
    }

    #[test]
    fn servers_of_a_path_and_of_an_operation_are_kept_as_x_servers() {
        let notes = check(
            r#""paths":{"/a":{"servers":[{"url":"/x"}],"get":{"servers":[{"url":"/y"}],"responses":{}}}}"#,
            r#""paths":{"/a":{"x-servers":[{"url":"/x"}],"get":{"x-servers":[{"url":"/y"}],"responses":{}}}}"#,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/servers", "#/paths/~1a/get/servers"]);
    }

    // --- components ---

    #[test]
    fn the_sections_of_components_move_to_the_root() {
        let notes = check(
            r##""paths":{},"components":{"schemas":{"Pet":{"type":"object","properties":{"owner":{"$ref":"#/components/schemas/Owner"}}},"Owner":{"type":"string"}},"parameters":{"Limit":{"name":"limit","in":"query","schema":{"type":"integer","format":"int32"}}},"responses":{"NotFound":{"description":"No"}},"x-ext":1},"tags":[]"##,
            r##""paths":{},"definitions":{"Pet":{"type":"object","properties":{"owner":{"$ref":"#/definitions/Owner"}}},"Owner":{"type":"string"}},"parameters":{"Limit":{"name":"limit","in":"query","type":"integer","format":"int32"}},"responses":{"NotFound":{"description":"No"}},"x-components":{"x-ext":1},"tags":[]"##,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn the_sections_that_swagger_does_not_have_are_kept_in_x_components() {
        let notes = check(
            r##""paths":{},"components":{"examples":{"E":{"value":{"$ref":"#/components/schemas/A"}}},"headers":{"H":{"schema":{"$ref":"#/components/schemas/A"}}},"links":{"L":{"operationId":"a"}},"callbacks":{"C":{}}}"##,
            r##""paths":{},"x-components":{"examples":{"E":{"value":{"$ref":"#/components/schemas/A"}}},"headers":{"H":{"schema":{"$ref":"#/definitions/A"}}},"links":{"L":{"operationId":"a"}},"callbacks":{"C":{}}}"##,
        );
        assert_eq!(warnings(&notes), ["#/components/examples", "#/components/headers", "#/components/links", "#/components/callbacks"]);
    }

    #[test]
    fn every_moved_section_gets_new_references() {
        check(
            r##""paths":{},"x-refs":[{"$ref":"#/components/schemas/A/properties/b"},{"$ref":"#/components/parameters/P"},{"$ref":"#/components/responses/R"},{"$ref":"#/components/securitySchemes/S"},{"$ref":"#/components/requestBodies/B"},{"$ref":"#/components/examples/E"},{"$ref":"#/components/headers/H"},{"$ref":"#/components/links/L"},{"$ref":"#/components/callbacks/C"},{"$ref":"other.yaml#/components/schemas/A"},{"$ref":"#/paths/~1a"}]"##,
            r##""paths":{},"x-refs":[{"$ref":"#/definitions/A/properties/b"},{"$ref":"#/parameters/P"},{"$ref":"#/responses/R"},{"$ref":"#/securityDefinitions/S"},{"$ref":"#/x-components/requestBodies/B"},{"$ref":"#/x-components/examples/E"},{"$ref":"#/x-components/headers/H"},{"$ref":"#/x-components/links/L"},{"$ref":"#/x-components/callbacks/C"},{"$ref":"other.yaml#/components/schemas/A"},{"$ref":"#/paths/~1a"}]"##,
        );
    }

    #[test]
    fn a_ref_in_an_example_or_a_default_is_data_and_stays() {
        let schemas = r##"{"A":{"type":"object","example":{"$ref":"#/components/schemas/A"},"default":{"$ref":"#/components/schemas/A"},"properties":{"example":{"$ref":"#/components/schemas/A"}}}}"##;
        check(
            &format!(r#""paths":{{}},"components":{{"schemas":{schemas}}}"#),
            r##""paths":{},"definitions":{"A":{"type":"object","example":{"$ref":"#/components/schemas/A"},"default":{"$ref":"#/components/schemas/A"},"properties":{"example":{"$ref":"#/definitions/A"}}}}"##,
        );
    }

    // --- schemas ---

    #[test]
    fn nullable_deprecated_and_write_only_are_extensions_of_a_schema() {
        let notes = check(
            r#""paths":{},"components":{"schemas":{"A":{"type":"object","nullable":true,"deprecated":true,"properties":{"b":{"type":"string","nullable":true,"writeOnly":true,"readOnly":false}},"additionalProperties":{"type":"string","nullable":true},"allOf":[{"type":"array","items":{"type":"string","nullable":false}}]}}}"#,
            r#""paths":{},"definitions":{"A":{"type":"object","x-nullable":true,"x-deprecated":true,"properties":{"b":{"type":"string","x-nullable":true,"x-writeOnly":true,"readOnly":false}},"additionalProperties":{"type":"string","x-nullable":true},"allOf":[{"type":"array","items":{"type":"string","x-nullable":false}}]}}"#,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
        assert_eq!(
            infos(&notes),
            [
                "Swagger 2.0 has no field for these. They are kept as extensions: `nullable` as `x-nullable` (4), `deprecated` as `x-deprecated` (1), `writeOnly` as `x-writeOnly` (1)."
            ]
        );
    }

    #[test]
    fn one_of_any_of_and_not_are_kept_as_extensions() {
        let notes = check(
            r##""paths":{},"components":{"schemas":{"A":{"oneOf":[{"$ref":"#/components/schemas/B"},{"type":"string","nullable":true}],"anyOf":[{"type":"integer"}],"not":{"type":"object","anyOf":[{}]}},"B":{"type":"string"}}}"##,
            r##""paths":{},"definitions":{"A":{"x-oneOf":[{"$ref":"#/definitions/B"},{"type":"string","x-nullable":true}],"x-anyOf":[{"type":"integer"}],"x-not":{"type":"object","x-anyOf":[{}]}},"B":{"type":"string"}}"##,
        );
        assert_eq!(
            warnings(&notes),
            [
                "#/components/schemas/A/oneOf",
                "#/components/schemas/A/anyOf",
                "#/components/schemas/A/not",
                "#/components/schemas/A/not/anyOf"
            ]
        );
    }

    #[test]
    fn a_discriminator_is_the_name_of_the_property() {
        let notes = check(
            r##""paths":{},"components":{"schemas":{"A":{"type":"object","discriminator":{"propertyName":"kind"},"required":["kind"]},"B":{"discriminator":{"propertyName":"kind","mapping":{"dog":"#/components/schemas/Dog","cat":"Cat"}},"type":"object"}}}"##,
            r##""paths":{},"definitions":{"A":{"type":"object","discriminator":"kind","required":["kind"]},"B":{"discriminator":"kind","x-discriminator-mapping":{"dog":"#/definitions/Dog","cat":"Cat"},"type":"object"}}"##,
        );
        assert_eq!(warnings(&notes), ["#/components/schemas/B/discriminator"]);
    }

    // --- parameters ---

    #[test]
    fn the_schema_of_a_parameter_goes_on_the_parameter() {
        let notes = check(
            r#""paths":{"/a/{id}":{"parameters":[{"name":"id","in":"path","required":true,"schema":{"type":"string","pattern":"^a","minLength":1,"x-s":1}}],"get":{"parameters":[{"name":"n","in":"query","description":"N","schema":{"type":"integer","format":"int64","minimum":0,"maximum":9,"default":1,"enum":[1,2],"nullable":true,"example":2,"description":"lost"},"deprecated":true,"example":1},{"name":"h","in":"header"}],"responses":{}}}}"#,
            r#""paths":{"/a/{id}":{"parameters":[{"name":"id","in":"path","required":true,"type":"string","pattern":"^a","minLength":1,"x-s":1}],"get":{"parameters":[{"name":"n","in":"query","description":"N","type":"integer","format":"int64","minimum":0,"maximum":9,"default":1,"enum":[1,2],"x-nullable":true,"x-schema":{"description":"lost"},"x-deprecated":true,"x-example":1},{"name":"h","in":"header","type":"string"}],"responses":{}}}}"#,
        );
        // A `description` alone in `x-schema` is counted, not warned about.
        assert_eq!(warnings(&notes), Vec::<&str>::new());
        assert!(infos(&notes)[0].contains("`readOnly` and the like of a simple schema in `x-schema` (1)"), "{notes:?}");
    }

    #[test]
    fn a_key_that_changes_the_value_in_x_schema_gets_a_warning() {
        let notes = check(
            r#""paths":{},"components":{"parameters":{"P":{"name":"p","in":"query","schema":{"type":"string","title":"T","nullable":false,"maxProperties":2}}}}"#,
            r#""paths":{},"parameters":{"P":{"name":"p","in":"query","type":"string","x-nullable":false,"x-schema":{"title":"T","maxProperties":2}}}"#,
        );
        assert_eq!(warnings(&notes), ["#/components/parameters/P/schema"]);
        assert!(notes[0].message.contains("`maxProperties`") && !notes[0].message.contains("`title`"), "{}", notes[0].message);
    }

    #[test]
    fn the_description_of_the_schema_serves_a_parameter_with_none() {
        check(
            r#""paths":{},"components":{"parameters":{"P":{"name":"p","in":"query","schema":{"description":"D","type":"boolean","example":true}}}}"#,
            r#""paths":{},"parameters":{"P":{"name":"p","in":"query","description":"D","type":"boolean","x-example":true}}"#,
        );
    }

    #[test]
    fn a_parameter_with_a_reference_to_a_simple_schema_gets_a_copy() {
        let notes = check(
            r##""paths":{"/a":{"get":{"parameters":[{"name":"s","in":"query","schema":{"$ref":"#/components/schemas/Status"}},{"name":"l","in":"query","schema":{"type":"array","items":{"$ref":"#/components/schemas/Status"}}}],"responses":{}}}},"components":{"schemas":{"Status":{"type":"string","enum":["a","b"]}}}"##,
            r##""paths":{"/a":{"get":{"parameters":[{"name":"s","in":"query","type":"string","enum":["a","b"]},{"name":"l","in":"query","type":"array","items":{"type":"string","enum":["a","b"]},"collectionFormat":"multi"}],"responses":{}}}},"definitions":{"Status":{"type":"string","enum":["a","b"]}}"##,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn a_parameter_with_a_schema_that_is_not_simple_is_a_string() {
        let notes = check(
            r##""paths":{"/a":{"get":{"parameters":[{"name":"f","in":"query","style":"deepObject","explode":true,"schema":{"$ref":"#/components/schemas/Filter"}},{"name":"c","in":"query","schema":{"$ref":"#/components/schemas/Loop"}}],"responses":{}}}},"components":{"schemas":{"Filter":{"type":"object"},"Loop":{"$ref":"#/components/schemas/Loop"}}}"##,
            r##""paths":{"/a":{"get":{"parameters":[{"name":"f","in":"query","type":"string","x-schema":{"$ref":"#/definitions/Filter"},"x-style":"deepObject","x-explode":true},{"name":"c","in":"query","type":"string","x-schema":{"$ref":"#/definitions/Loop"}}],"responses":{}}}},"definitions":{"Filter":{"type":"object"},"Loop":{"$ref":"#/definitions/Loop"}}"##,
        );
        assert_eq!(
            warnings(&notes),
            [
                "#/paths/~1a/get/parameters/0/schema",
                "#/paths/~1a/get/parameters/0",
                "#/paths/~1a/get/parameters/1/schema"
            ]
        );
    }

    #[test]
    fn style_and_explode_give_the_collection_format() {
        let parameter = |location: &str, more: &str| {
            let source = format!(
                r#""paths":{{}},"components":{{"parameters":{{"P":{{"name":"p","in":"{location}"{more},"schema":{{"type":"array","items":{{"type":"string"}}}}}}}}}}"#
            );
            let (out, _) = run(&format!(r#"{{"openapi":"3.0.3",{source}}}"#));
            let out = parse(&out);
            let parameter = out.get("parameters").and_then(|parameters| parameters.get("P")).cloned();
            let parameter = parameter.unwrap_or(Value::Null);
            assert_eq!(parameter.get("style"), None);
            assert_eq!(parameter.get("explode"), None);
            util::str_at(&parameter, "collectionFormat").map(str::to_string)
        };
        assert_eq!(parameter("query", "").as_deref(), Some("multi"));
        assert_eq!(parameter("query", r#","style":"form""#).as_deref(), Some("multi"));
        assert_eq!(parameter("query", r#","explode":false"#).as_deref(), Some("csv"));
        assert_eq!(parameter("query", r#","style":"form","explode":false"#).as_deref(), Some("csv"));
        assert_eq!(parameter("query", r#","style":"spaceDelimited""#).as_deref(), Some("ssv"));
        assert_eq!(parameter("query", r#","style":"pipeDelimited","explode":false"#).as_deref(), Some("pipes"));
        assert_eq!(parameter("query", r#","x-collectionFormat":"tsv""#).as_deref(), Some("tsv"));
        assert_eq!(parameter("path", r#","style":"simple""#), None);
        assert_eq!(parameter("header", ""), None);
    }

    #[test]
    fn a_style_that_swagger_does_not_have_is_kept_as_x_style() {
        let notes = check(
            r#""paths":{},"components":{"parameters":{"P":{"name":"p","in":"path","required":true,"style":"matrix","schema":{"type":"array","items":{"type":"string"}}},"Q":{"name":"q","in":"query","style":"form","explode":true,"allowReserved":true,"schema":{"type":"string"}}}}"#,
            r#""paths":{},"parameters":{"P":{"name":"p","in":"path","required":true,"type":"array","items":{"type":"string"},"x-style":"matrix"},"Q":{"name":"q","in":"query","x-allowReserved":true,"type":"string"}}"#,
        );
        assert_eq!(warnings(&notes), ["#/components/parameters/P", "#/components/parameters/Q"]);
    }

    #[test]
    fn a_parameter_with_content_gets_the_schema_of_the_first_media_type() {
        let notes = check(
            r#""paths":{},"components":{"parameters":{"P":{"name":"p","in":"query","content":{"application/json":{"schema":{"type":"integer"}}}}}}"#,
            r#""paths":{},"parameters":{"P":{"name":"p","in":"query","x-content":{"application/json":{"schema":{"type":"integer"}}},"type":"integer"}}"#,
        );
        assert_eq!(warnings(&notes), ["#/components/parameters/P/content"]);
    }

    #[test]
    fn cookie_parameters_are_kept_in_x_cookie_parameters() {
        let notes = check(
            r##""paths":{"/a":{"get":{"parameters":[{"name":"q","in":"query","examples":{"e":{"$ref":"#/components/examples/E"}},"schema":{"type":"string"}},{"name":"c","in":"cookie","schema":{"type":"string"}},{"$ref":"#/components/parameters/Session"},{"$ref":"#/components/parameters/Limit"}],"responses":{}}}},"components":{"parameters":{"Session":{"name":"s","in":"cookie","schema":{"type":"string"}},"Limit":{"name":"l","in":"query","schema":{"type":"integer"}}}}"##,
            r##""paths":{"/a":{"get":{"parameters":[{"name":"q","in":"query","x-examples":{"e":{"$ref":"#/x-components/examples/E"}},"type":"string"},{"$ref":"#/parameters/Limit"}],"x-cookie-parameters":[{"name":"c","in":"cookie","schema":{"type":"string"}},{"$ref":"#/x-cookie-parameters/Session"}],"responses":{}}}},"parameters":{"Limit":{"name":"l","in":"query","type":"integer"}},"x-cookie-parameters":{"Session":{"name":"s","in":"cookie","schema":{"type":"string"}}}"##,
        );
        assert_eq!(
            warnings(&notes),
            ["#/components/parameters/Session", "#/paths/~1a/get/parameters/1", "#/paths/~1a/get/parameters/2"]
        );
    }

    // --- request bodies ---

    #[test]
    fn a_request_body_is_a_body_parameter() {
        let notes = check(
            r##""paths":{"/a":{"post":{"operationId":"add","requestBody":{"description":"A pet","required":true,"x-b":1,"content":{"application/xml":{"schema":{"$ref":"#/components/schemas/Pet"}},"application/json":{"schema":{"$ref":"#/components/schemas/Pet"},"example":{"name":"Rex"}}}},"responses":{}}}},"components":{"schemas":{"Pet":{"type":"object","nullable":true}}}"##,
            r##""paths":{"/a":{"post":{"operationId":"add","consumes":["application/xml","application/json"],"parameters":[{"name":"body","in":"body","description":"A pet","required":true,"schema":{"$ref":"#/definitions/Pet"},"x-examples":{"application/json":{"name":"Rex"}},"x-b":1}],"responses":{}}}},"definitions":{"Pet":{"type":"object","x-nullable":true}}"##,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
    }

    #[test]
    fn the_body_parameter_goes_after_the_other_parameters() {
        check(
            r#""paths":{"/a":{"put":{"parameters":[{"name":"q","in":"query","schema":{"type":"string"}}],"requestBody":{"x-codegen-request-body-name":"pet","content":{"text/plain":{"schema":{"type":"string","nullable":true}}}},"consumes":["text/csv"],"responses":{}}}}"#,
            r#""paths":{"/a":{"put":{"parameters":[{"name":"q","in":"query","type":"string"},{"name":"pet","in":"body","schema":{"type":"string","x-nullable":true}}],"consumes":["text/csv"],"responses":{}}}}"#,
        );
    }

    #[test]
    fn a_request_body_with_no_schema_gets_an_empty_one() {
        check(
            r#""paths":{"/a":{"post":{"requestBody":{"content":{"application/json":{}}}},"put":{"requestBody":{}}}}"#,
            r#""paths":{"/a":{"post":{"consumes":["application/json"],"parameters":[{"name":"body","in":"body","schema":{}}]},"put":{"parameters":[{"name":"body","in":"body","schema":{}}]}}}"#,
        );
    }

    #[test]
    fn the_schemas_of_other_media_types_are_kept_in_x_content() {
        let notes = check(
            r#""paths":{"/a":{"post":{"requestBody":{"content":{"text/plain":{"schema":{"type":"string"}},"application/json":{"schema":{"type":"object","oneOf":[{"type":"string"}]},"x-m":1},"application/x-www-form-urlencoded":{"schema":{"type":"object","properties":{"a":{"type":"string"}}},"encoding":{"a":{"style":"form"}}}}},"responses":{}}}}"#,
            r#""paths":{"/a":{"post":{"consumes":["text/plain","application/json","application/x-www-form-urlencoded"],"parameters":[{"name":"body","in":"body","schema":{"type":"object","x-oneOf":[{"type":"string"}]},"x-content":{"text/plain":{"schema":{"type":"string"}},"application/json":{"x-m":1},"application/x-www-form-urlencoded":{"schema":{"type":"object","properties":{"a":{"type":"string"}}},"encoding":{"a":{"style":"form"}}}}}],"responses":{}}}}"#,
        );
        assert_eq!(
            warnings(&notes),
            ["#/paths/~1a/post/requestBody/content", "#/paths/~1a/post/requestBody/content/application~1json/schema/oneOf"]
        );
    }

    #[test]
    fn a_form_body_is_form_data_parameters() {
        let notes = check(
            r##""paths":{"/a":{"post":{"requestBody":{"required":true,"content":{"multipart/form-data":{"schema":{"type":"object","required":["file"],"properties":{"file":{"type":"string","format":"binary","description":"The file"},"tags":{"type":"array","items":{"type":"string"}},"kind":{"$ref":"#/components/schemas/Kind"},"meta":{"type":"object"}}}}}},"responses":{}}}},"components":{"schemas":{"Kind":{"type":"string","enum":["a"]}}}"##,
            r##""paths":{"/a":{"post":{"consumes":["multipart/form-data"],"x-requestBody":{"required":true},"parameters":[{"name":"file","in":"formData","required":true,"description":"The file","type":"file"},{"name":"tags","in":"formData","type":"array","items":{"type":"string"},"collectionFormat":"multi"},{"name":"kind","in":"formData","type":"string","enum":["a"]},{"name":"meta","in":"formData","type":"string","x-schema":{"type":"object"}}],"responses":{}}}},"definitions":{"Kind":{"type":"string","enum":["a"]}}"##,
        );
        assert_eq!(
            warnings(&notes),
            ["#/paths/~1a/post/requestBody/content/multipart~1form-data/schema/properties/meta"]
        );
    }

    #[test]
    fn a_form_body_with_a_reference_to_its_schema_is_form_data_parameters() {
        let notes = check(
            r##""paths":{"/a":{"post":{"parameters":[{"name":"q","in":"query","schema":{"type":"string"}}],"requestBody":{"description":"Login","content":{"application/x-www-form-urlencoded":{"schema":{"$ref":"#/components/schemas/Login"}},"multipart/form-data":{"schema":{"$ref":"#/components/schemas/Login"}}}},"responses":{}}}},"components":{"schemas":{"Login":{"type":"object","properties":{"user":{"type":"string"}}}}}"##,
            r##""paths":{"/a":{"post":{"parameters":[{"name":"q","in":"query","type":"string"},{"name":"user","in":"formData","type":"string"}],"consumes":["application/x-www-form-urlencoded","multipart/form-data"],"x-requestBody":{"description":"Login"},"responses":{}}}},"definitions":{"Login":{"type":"object","properties":{"user":{"type":"string"}}}}"##,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
        assert_eq!(infos(&notes).len(), 1);
    }

    #[test]
    fn a_form_body_with_no_properties_is_a_body_parameter() {
        let notes = check(
            r#""paths":{"/a":{"post":{"requestBody":{"content":{"multipart/form-data":{"schema":{"type":"string"}}}},"responses":{}}}}"#,
            r#""paths":{"/a":{"post":{"consumes":["multipart/form-data"],"parameters":[{"name":"body","in":"body","schema":{"type":"string"}}],"responses":{}}}}"#,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/post/requestBody/content/multipart~1form-data/schema"]);
    }

    #[test]
    fn a_shared_request_body_is_copied_to_each_use() {
        let notes = check(
            r##""paths":{"/a":{"post":{"requestBody":{"$ref":"#/components/requestBodies/Pet"},"responses":{}},"put":{"requestBody":{"$ref":"#/components/requestBodies/Pet"},"responses":{}}}},"components":{"requestBodies":{"Pet":{"required":true,"content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"}}}}},"schemas":{"Pet":{"type":"object"}}}"##,
            r##""paths":{"/a":{"post":{"consumes":["application/json"],"parameters":[{"name":"body","in":"body","required":true,"schema":{"$ref":"#/definitions/Pet"}}],"responses":{}},"put":{"consumes":["application/json"],"parameters":[{"name":"body","in":"body","required":true,"schema":{"$ref":"#/definitions/Pet"}}],"responses":{}}}},"definitions":{"Pet":{"type":"object"}}"##,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn a_request_body_that_no_operation_uses_is_kept_in_x_components() {
        let notes = check(
            r##""paths":{"/a":{"post":{"requestBody":{"$ref":"#/components/requestBodies/Gone"},"responses":{}}}},"components":{"requestBodies":{"Spare":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/Pet"}}}}}}"##,
            r##""paths":{"/a":{"post":{"x-requestBody":{"$ref":"#/x-components/requestBodies/Gone"},"responses":{}}}},"x-components":{"requestBodies":{"Spare":{"content":{"application/json":{"schema":{"$ref":"#/definitions/Pet"}}}}}}"##,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/post/requestBody", "#/components/requestBodies/Spare"]);
    }

    // --- responses ---

    #[test]
    fn the_content_of_a_response_gives_schema_examples_and_produces() {
        let notes = check(
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"OK","content":{"application/json":{"schema":{"type":"array","items":{"$ref":"#/components/schemas/Pet"}},"example":[{"id":1}]},"application/xml":{"schema":{"type":"array","items":{"$ref":"#/components/schemas/Pet"}},"examples":{"one":{"$ref":"#/components/examples/Pets"}}}}},"404":{"$ref":"#/components/responses/NotFound"},"204":{"description":"None"},"x-r":1}}}},"components":{"responses":{"NotFound":{"description":"No","content":{"application/problem+json":{"schema":{"type":"object","nullable":true}}}}},"examples":{"Pets":{"value":"<pets/>"}}}"##,
            r##""paths":{"/a":{"get":{"produces":["application/json","application/xml","application/problem+json"],"responses":{"200":{"description":"OK","schema":{"type":"array","items":{"$ref":"#/definitions/Pet"}},"examples":{"application/json":[{"id":1}],"application/xml":"<pets/>"}},"404":{"$ref":"#/responses/NotFound"},"204":{"description":"None"},"x-r":1}}}},"responses":{"NotFound":{"description":"No","schema":{"type":"object","x-nullable":true}}},"x-components":{"examples":{"Pets":{"value":"<pets/>"}}}"##,
        );
        assert_eq!(warnings(&notes), ["#/components/examples"]);
    }

    #[test]
    fn a_binary_response_is_a_file() {
        check(
            r#""paths":{"/a":{"get":{"produces":["image/png"],"responses":{"200":{"description":"OK","content":{"application/octet-stream":{"schema":{"type":"string","format":"binary"}}}}}}}}"#,
            r#""paths":{"/a":{"get":{"produces":["image/png"],"responses":{"200":{"description":"OK","schema":{"type":"file"}}}}}}"#,
        );
    }

    #[test]
    fn what_does_not_fit_in_a_response_is_kept_in_x_content() {
        let notes = check(
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"OK","content":{"application/json":{"schema":{"type":"object"},"examples":{"a":{"value":1},"b":{"value":2}}},"text/csv":{"schema":{"type":"string"}},"text/plain":{"schema":{"type":"object"},"x-m":1}}}}}}}"##,
            r##""paths":{"/a":{"get":{"produces":["application/json","text/csv","text/plain"],"responses":{"200":{"description":"OK","schema":{"type":"object"},"x-content":{"application/json":{"examples":{"a":{"value":1},"b":{"value":2}}},"text/csv":{"schema":{"type":"string"}},"text/plain":{"x-m":1}}}}}}}"##,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/get/responses/200/content"]);
    }

    #[test]
    fn the_headers_of_a_response_get_the_keys_of_their_schema() {
        let notes = check(
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"OK","headers":{"X-Rate":{"description":"Rate","required":true,"schema":{"type":"integer","format":"int32"}},"X-List":{"style":"simple","explode":false,"schema":{"type":"array","items":{"type":"string"}}},"X-Shared":{"$ref":"#/components/headers/Shared"},"X-Object":{"schema":{"type":"object"}}}}}}}},"components":{"headers":{"Shared":{"deprecated":true,"schema":{"type":"string"}}}}"##,
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"OK","headers":{"X-Rate":{"description":"Rate","x-required":true,"type":"integer","format":"int32"},"X-List":{"type":"array","items":{"type":"string"}},"X-Shared":{"x-deprecated":true,"type":"string"},"X-Object":{"type":"string","x-schema":{"type":"object"}}}}}}}},"x-components":{"headers":{"Shared":{"deprecated":true,"schema":{"type":"string"}}}}"##,
        );
        assert_eq!(
            warnings(&notes),
            ["#/components/headers", "#/paths/~1a/get/responses/200/headers/X-Object/schema"]
        );
    }

    #[test]
    fn links_and_callbacks_are_kept_as_extensions() {
        let notes = check(
            r##""paths":{"/a":{"post":{"callbacks":{"done":{"{$request.body#/url}":{"post":{"requestBody":{"$ref":"#/components/requestBodies/Event"},"responses":{"200":{"description":"OK"}}}}}},"requestBody":{"$ref":"#/components/requestBodies/Event"},"responses":{"201":{"description":"Made","links":{"self":{"operationId":"get"}}}}}}},"components":{"requestBodies":{"Event":{"content":{"application/json":{"schema":{"type":"object"}}}}}}"##,
            r##""paths":{"/a":{"post":{"x-callbacks":{"done":{"{$request.body#/url}":{"post":{"requestBody":{"$ref":"#/x-components/requestBodies/Event"},"responses":{"200":{"description":"OK"}}}}}},"consumes":["application/json"],"parameters":[{"name":"body","in":"body","schema":{"type":"object"}}],"responses":{"201":{"description":"Made","x-links":{"self":{"operationId":"get"}}}}}}},"x-components":{"requestBodies":{"Event":{"content":{"application/json":{"schema":{"type":"object"}}}}}}"##,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/post/callbacks", "#/paths/~1a/post/responses/201/links"]);
    }

    // --- paths ---

    #[test]
    fn a_trace_operation_is_kept_as_x_trace() {
        let notes = check(
            r#""paths":{"/a":{"summary":"S","description":"D","trace":{"parameters":[{"name":"q","in":"query","schema":{"type":"string"}}],"responses":{}}},"/b":{"$ref":"other.yaml#/paths/b"},"x-p":{"get":{"requestBody":{}}}}"#,
            r#""paths":{"/a":{"x-summary":"S","x-description":"D","x-trace":{"parameters":[{"name":"q","in":"query","type":"string"}],"responses":{}}},"/b":{"$ref":"other.yaml#/paths/b"},"x-p":{"get":{"requestBody":{}}}}"#,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/trace"]);
        assert_eq!(infos(&notes).len(), 1);
    }

    // --- security ---

    #[test]
    fn http_and_api_key_schemes_are_security_definitions() {
        let notes = check(
            r#""paths":{},"components":{"securitySchemes":{"basic":{"type":"http","scheme":"Basic","description":"B"},"bearer":{"type":"http","scheme":"bearer","bearerFormat":"JWT","x-s":1},"key":{"type":"apiKey","name":"X-Key","in":"header"}}},"security":[{"basic":[]},{"bearer":[],"key":[]}]"#,
            r#""paths":{},"securityDefinitions":{"basic":{"type":"basic","description":"B"},"bearer":{"type":"apiKey","name":"Authorization","in":"header","x-bearerFormat":"JWT","x-s":1},"key":{"type":"apiKey","name":"X-Key","in":"header"}},"security":[{"basic":[]},{"bearer":[],"key":[]}]"#,
        );
        assert_eq!(warnings(&notes), ["#/components/securitySchemes/bearer"]);
    }

    #[test]
    fn each_oauth2_flow_is_a_security_definition() {
        let notes = check(
            r#""paths":{},"components":{"securitySchemes":{"oauth":{"type":"oauth2","description":"O","flows":{"implicit":{"authorizationUrl":"https://a/auth","scopes":{"read":"Read"}},"authorizationCode":{"authorizationUrl":"https://a/auth","tokenUrl":"https://a/token","refreshUrl":"https://a/refresh","scopes":{"read":"Read"}},"clientCredentials":{"tokenUrl":"https://a/token"},"x-f":1},"x-o":2},"oauth_application":{"type":"oauth2","flows":{"password":{"tokenUrl":"https://a/token","scopes":{}}}}}}"#,
            r#""paths":{},"securityDefinitions":{"oauth":{"type":"oauth2","description":"O","flow":"implicit","authorizationUrl":"https://a/auth","scopes":{"read":"Read"},"x-o":2,"x-f":1},"oauth_accessCode":{"type":"oauth2","description":"O","flow":"accessCode","authorizationUrl":"https://a/auth","tokenUrl":"https://a/token","x-refreshUrl":"https://a/refresh","scopes":{"read":"Read"},"x-o":2},"oauth_application_":{"type":"oauth2","description":"O","flow":"application","tokenUrl":"https://a/token","scopes":{},"x-o":2},"oauth_application":{"type":"oauth2","flow":"password","tokenUrl":"https://a/token","scopes":{}}}"#,
        );
        assert_eq!(warnings(&notes), ["#/components/securitySchemes/oauth", "#/components/securitySchemes/oauth"]);
        assert!(notes[0].message.contains("`oauth_accessCode`"), "{}", notes[0].message);
    }

    #[test]
    fn the_schemes_that_swagger_cannot_say_are_kept_in_x_components() {
        let notes = check(
            r#""security":[{"oidc":["a"]},{"oidc":[],"key":[]},{"key":[]}],"paths":{"/a":{"get":{"security":[{"digest":[]}],"responses":{}},"put":{"security":[{"key":[]}],"responses":{}}}},"components":{"securitySchemes":{"oidc":{"type":"openIdConnect","openIdConnectUrl":"https://a/.well-known"},"digest":{"type":"http","scheme":"digest"},"cookie":{"type":"apiKey","name":"sid","in":"cookie"},"key":{"type":"apiKey","name":"k","in":"query"}}}"#,
            r#""security":[{"key":[]},{"key":[]}],"x-security":[{"oidc":["a"]},{"oidc":[],"key":[]},{"key":[]}],"paths":{"/a":{"get":{"x-security":[{"digest":[]}],"responses":{}},"put":{"security":[{"key":[]}],"responses":{}}}},"securityDefinitions":{"key":{"type":"apiKey","name":"k","in":"query"}},"x-components":{"securitySchemes":{"oidc":{"type":"openIdConnect","openIdConnectUrl":"https://a/.well-known"},"digest":{"type":"http","scheme":"digest"},"cookie":{"type":"apiKey","name":"sid","in":"cookie"}}}"#,
        );
        assert_eq!(
            warnings(&notes),
            [
                "#/components/securitySchemes/oidc",
                "#/components/securitySchemes/digest",
                "#/components/securitySchemes/cookie",
                "#/paths/~1a/get/security",
                "#/security"
            ]
        );
    }

    // --- regressions found in review ---

    #[test]
    fn an_x_components_of_the_source_is_kept_and_added_to() {
        let notes = check(
            r##""x-components":{"mine":1,"links":2},"paths":{},"components":{"links":{"L":{"operationId":"a"}},"requestBodies":{"B":{"content":{}}}},"x-cookie-parameters":5"##,
            r##""x-components":{"mine":1,"links":2,"links_":{"L":{"operationId":"a"}},"requestBodies":{"B":{"content":{}}}},"paths":{},"x-cookie-parameters":5"##,
        );
        assert_eq!(warnings(&notes), ["#/components/links", "#/components/requestBodies/B"]);
    }

    #[test]
    fn a_shared_parameter_that_refers_to_a_cookie_is_a_cookie_too() {
        let notes = check(
            r##""paths":{"/a":{"get":{"parameters":[{"$ref":"#/components/parameters/Alias"}],"responses":{}}}},"components":{"parameters":{"Alias":{"$ref":"#/components/parameters/Cookie"},"Cookie":{"name":"c","in":"cookie","schema":{"type":"string"}}}}"##,
            r##""paths":{"/a":{"get":{"parameters":[],"x-cookie-parameters":[{"$ref":"#/x-cookie-parameters/Alias"}],"responses":{}}}},"parameters":{},"x-cookie-parameters":{"Alias":{"$ref":"#/x-cookie-parameters/Cookie"},"Cookie":{"name":"c","in":"cookie","schema":{"type":"string"}}}"##,
        );
        assert_eq!(
            warnings(&notes),
            ["#/components/parameters/Alias", "#/components/parameters/Cookie", "#/paths/~1a/get/parameters/0"]
        );
    }

    #[test]
    fn a_request_body_reached_through_another_one_is_used() {
        let notes = check(
            r##""paths":{"/a":{"post":{"requestBody":{"$ref":"#/components/requestBodies/B1"},"responses":{}}}},"components":{"requestBodies":{"B1":{"$ref":"#/components/requestBodies/B2"},"B2":{"content":{"application/json":{"schema":{"type":"string"}}}}}}"##,
            r##""paths":{"/a":{"post":{"consumes":["application/json"],"parameters":[{"name":"body","in":"body","schema":{"type":"string"}}],"responses":{}}}}"##,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn a_header_reference_that_leads_nowhere_gets_a_warning() {
        let notes = check(
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"OK","headers":{"X":{"$ref":"#/components/headers/Gone"}}}}}}}"##,
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"OK","headers":{"X":{"$ref":"#/x-components/headers/Gone"}}}}}}}"##,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/get/responses/200/headers/X"]);
    }

    #[test]
    fn an_oauth2_scheme_with_no_flow_that_swagger_knows_is_kept_in_x_components() {
        let notes = check(
            r#""security":[{"o":[]}],"paths":{},"components":{"securitySchemes":{"o":{"type":"oauth2","flows":{"deviceCode":{"tokenUrl":"t"}}}}}"#,
            r#""x-security":[{"o":[]}],"paths":{},"securityDefinitions":{},"x-components":{"securitySchemes":{"o":{"type":"oauth2","flows":{"deviceCode":{"tokenUrl":"t"}}}}}"#,
        );
        assert_eq!(warnings(&notes), ["#/components/securitySchemes/o", "#/security"]);
    }

    #[test]
    fn what_a_form_says_of_the_whole_body_is_kept_in_x_request_body() {
        let notes = check(
            r#""paths":{"/f":{"post":{"requestBody":{"required":true,"content":{"application/x-www-form-urlencoded":{"schema":{"type":"object","description":"Form","additionalProperties":{"type":"string","nullable":true},"properties":{"a":{"type":"string"}}}}}},"responses":{}}}}"#,
            r#""paths":{"/f":{"post":{"consumes":["application/x-www-form-urlencoded"],"x-requestBody":{"required":true,"schema":{"description":"Form","additionalProperties":{"type":"string","x-nullable":true}}},"parameters":[{"name":"a","in":"formData","type":"string"}],"responses":{}}}}"#,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
    }

    #[test]
    fn a_body_parameter_of_a_document_converted_already_stays() {
        let source = r##"{"swagger":"2.0","paths":{"/a":{"post":{"parameters":[{"name":"body","in":"body","schema":{"$ref":"#/definitions/A"}},{"name":"f","in":"formData","type":"string"}],"responses":{"200":{"description":"ok","schema":{"$ref":"#/definitions/A"}}}}}},"definitions":{"A":{"type":"object","x-nullable":true,"discriminator":"k"}}}"##;
        let (out, notes) = run(source);
        assert_eq!(out, parse(source).to_json(0));
        assert_eq!(notes, Vec::new());
    }

    // --- malformed input ---

    #[test]
    fn a_style_or_an_explode_of_the_wrong_type_stays() {
        let notes = check(
            r##""paths":{"/a":{"get":{"parameters":[{"name":"q","in":"query","style":5,"explode":"yes","schema":{"type":"string"}}],"requestBody":{"$ref":"#/components/requestBodies/R"},"responses":{}}}},"components":{"requestBodies":{"R":null}}"##,
            r##""paths":{"/a":{"get":{"parameters":[{"name":"q","in":"query","style":5,"explode":"yes","type":"string"}],"x-requestBody":{"$ref":"#/x-components/requestBodies/R"},"responses":{}}}},"x-components":{"requestBodies":{"R":null}}"##,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/get/requestBody", "#/components/requestBodies/R"]);
    }

    #[test]
    fn parts_of_the_wrong_type_stay_as_they_are() {
        let source = r#""servers":"s","paths":{"/a":5,"/b":{"parameters":{"a":1},"get":[1],"post":{"parameters":[1,"a",{"name":"n","in":"query","schema":7}],"requestBody":5,"responses":[1],"security":{"a":1}},"put":{"requestBody":{"content":[1]},"responses":{"200":7,"201":{"content":5,"headers":[1]},"202":{"headers":{"H":3},"content":{"a/b":4}}}},"patch":{"parameters":{"x":1},"requestBody":{"content":{}}}}},"security":7"#;
        let expected = r#""servers":"s","paths":{"/a":5,"/b":{"parameters":{"a":1},"get":[1],"post":{"parameters":[1,"a",{"name":"n","in":"query","schema":7}],"requestBody":5,"responses":[1],"security":{"a":1}},"put":{"requestBody":{"content":[1]},"produces":["a/b"],"responses":{"200":7,"201":{"content":5,"headers":[1]},"202":{"headers":{"H":3},"x-content":{"a/b":4}}}},"patch":{"parameters":{"x":1},"requestBody":{"content":{}}}}},"security":7"#;
        check(source, expected);
    }

    #[test]
    fn components_of_the_wrong_type_stay_as_they_are() {
        check(r#""paths":7,"components":[1]"#, r#""paths":7,"components":[1]"#);
        check(
            r#""components":{"schemas":[1],"parameters":{"P":4},"responses":{"R":"r"},"securitySchemes":{"a":1,"b":{"type":"oauth2","flows":3},"c":{"type":"oauth2"},"d":{"type":"http"}},"requestBodies":7,"headers":{}}"#,
            r#""parameters":{"P":4},"responses":{"R":"r"},"securityDefinitions":{"a":1,"b":{"type":"oauth2","flows":3},"c":{"type":"oauth2"}},"x-components":{"schemas":[1],"securitySchemes":{"d":{"type":"http"}},"requestBodies":7,"headers":{}}"#,
        );
    }

    #[test]
    fn schemas_of_the_wrong_type_stay_as_they_are() {
        check(
            r#""components":{"schemas":{"A":true,"B":{"properties":[1],"items":3,"allOf":{"a":1},"discriminator":"kind","nullable":"yes"},"C":{"discriminator":{"propertyName":4}}}}"#,
            r#""definitions":{"A":true,"B":{"properties":[1],"items":3,"allOf":{"a":1},"discriminator":"kind","x-nullable":"yes"},"C":{"discriminator":{"propertyName":4}}}"#,
        );
    }

    #[test]
    fn a_very_deep_schema_does_not_overflow() {
        let depth = 3000;
        let mut schema = Value::Object(vec![("nullable".into(), Value::Bool(true))]);
        for _ in 0..depth {
            schema = Value::Object(vec![("items".into(), schema)]);
        }
        let schemas = util::object(vec![("A", schema)]);
        let mut document =
            util::object(vec![("openapi", util::string("3.0.3")), ("components", util::object(vec![("schemas", schemas)]))]);
        let mut notes = Vec::new();
        convert(&mut document, &mut notes);
        assert_eq!(Version::of(&document), Some(Version::V2_0));
        // The value drops level by level, not by recursion.
        let mut rest = vec![document];
        while let Some(value) = rest.pop() {
            match value {
                Value::Object(members) => rest.extend(members.into_iter().map(|(_, value)| value)),
                Value::Array(items) => rest.extend(items),
                _ => {}
            }
        }
    }
}
