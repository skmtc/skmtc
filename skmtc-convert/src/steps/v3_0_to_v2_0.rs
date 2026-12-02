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

/// Where each section of `components` is in Swagger 2.0, when the step
/// records nothing more exact. A `$ref` to a place in the first column
/// gets the second column.
const MOVED: [(&str, &str); 9] = [
    ("#/components/schemas", "#/definitions"),
    ("#/components/parameters", "#/parameters"),
    ("#/components/responses", "#/responses"),
    ("#/components/securitySchemes", "#/securityDefinitions"),
    ("#/components/requestBodies", "#/x-components/requestBodies"),
    ("#/components/examples", "#/x-components/examples"),
    ("#/components/headers", "#/x-components/headers"),
    ("#/components/links", "#/x-components/links"),
    ("#/components/callbacks", "#/x-components/callbacks"),
];

/// OpenAPI 3.0 ignores a header parameter with one of these names, because
/// other fields say the same thing (`content`, `responses` and `security`).
const IGNORED_HEADERS: [&str; 3] = ["accept", "content-type", "authorization"];

pub fn convert(document: &mut Value, notes: &mut Vec<Note>) {
    if !matches!(document, Value::Object(_)) {
        return;
    }

    // The step needs the 3.0 form of the document after it changed the
    // document: a request body, a header and an example are copied to each
    // place that refers to them, and a `$ref` can point anywhere in it.
    let source = clone_deep(document);
    let mut ctx = Context {
        notes,
        cookie_parameters: Vec::new(),
        source,
        dropped_schemes: Vec::new(),
        split_schemes: Vec::new(),
        used_request_bodies: Vec::new(),
        keep_request_bodies: false,
        tally: Vec::new(),
        cleaned: Vec::new(),
        moves: std::collections::HashMap::new(),
        base_url: None,
        quiet: false,
        ref_places: std::collections::HashSet::new(),
    };
    ctx.ref_places = ref_holders(&ctx.source).into_iter().map(|(place, _)| place).collect();
    // A callback stays in its 3.0 form and can refer to any request body.
    ctx.keep_request_bodies = ctx.components().get("callbacks").is_some_and(|callbacks| !callbacks.is_empty());
    ctx.cookie_parameters = cookie_parameters(&ctx);
    for (from, to) in MOVED {
        ctx.moved(from, to);
    }

    convert_servers(document, &mut ctx);
    absolute_urls(document, &mut ctx);
    convert_components(document, &mut ctx);
    if let Some(Value::Object(paths)) = util::get_mut(document, "paths") {
        for (path, item) in paths.iter_mut().filter(|(path, _)| !path.starts_with("x-")) {
            convert_path_item(item, &child_pointer("#/paths", path), &mut ctx);
        }
    }
    fix_security(document, "#", &mut ctx);
    keep_request_bodies(document, &mut ctx);
    rewrite_refs(document, Kind::Plain, &mut ctx, 0, true);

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
    if !ctx.cleaned.is_empty() {
        let list: Vec<String> = ctx.cleaned.iter().map(|(what, count)| format!("{what} ({count})")).collect();
        let message = format!("Swagger 2.0 does not allow these, and they change nothing. They are left out: {}.", list.join(", "));
        ctx.notes.push(Note::info("#", message));
    }
    drop_deep(std::mem::replace(&mut ctx.source, Value::Null));
}

/// A copy of `value`, made level by level with a list, not with recursion:
/// the derived `clone` would overflow the stack on a deep document.
fn clone_deep(value: &Value) -> Value {
    /// A container that is being copied: what is left of it, what is
    /// copied, and its key in its parent.
    enum Frame<'a> {
        Object(std::slice::Iter<'a, (Box<str>, Value)>, Members, Option<Box<str>>),
        Array(std::slice::Iter<'a, Value>, Vec<Value>, Option<Box<str>>),
    }
    /// A frame for a container, or the copy of a scalar with its key.
    fn open(value: &Value, key: Option<Box<str>>) -> Result<Frame<'_>, (Option<Box<str>>, Value)> {
        match value {
            Value::Object(members) => Ok(Frame::Object(members.iter(), Vec::with_capacity(members.len()), key)),
            Value::Array(items) => Ok(Frame::Array(items.iter(), Vec::with_capacity(items.len()), key)),
            scalar => Err((key, scalar.clone())),
        }
    }
    fn attach(frame: Option<&mut Frame>, key: Option<Box<str>>, value: Value) -> Option<Value> {
        match frame {
            Some(Frame::Object(_, done, _)) => done.push((key.unwrap_or_default(), value)),
            Some(Frame::Array(_, done, _)) => done.push(value),
            None => return Some(value),
        }
        None
    }

    let mut stack = match open(value, None) {
        Ok(frame) => vec![frame],
        Err((_, scalar)) => return scalar,
    };
    while let Some(top) = stack.last_mut() {
        let next = match top {
            Frame::Object(members, _, _) => members.next().map(|(key, child)| (Some(key.clone()), child)),
            Frame::Array(items, _, _) => items.next().map(|child| (None, child)),
        };
        match next {
            Some((key, child)) => match open(child, key) {
                Ok(frame) => stack.push(frame),
                Err((key, scalar)) => {
                    attach(stack.last_mut(), key, scalar);
                }
            },
            None => {
                let (value, key) = match stack.pop() {
                    Some(Frame::Object(_, done, key)) => (Value::Object(done), key),
                    Some(Frame::Array(_, done, key)) => (Value::Array(done), key),
                    None => break,
                };
                if let Some(done) = attach(stack.last_mut(), key, value) {
                    return done;
                }
            }
        }
    }
    Value::Null
}

/// Drops `value` level by level with a list, not with recursion, which
/// would overflow the stack on a deep document.
fn drop_deep(value: Value) {
    let mut rest = vec![value];
    while let Some(value) = rest.pop() {
        match value {
            Value::Object(members) => rest.extend(members.into_iter().map(|(_, value)| value)),
            Value::Array(items) => rest.extend(items),
            _ => {}
        }
    }
}

/// The URLs of `info`, of the `externalDocs` of the document and of each
/// tag. A schema and an operation make theirs absolute when the step
/// converts them.
fn absolute_urls(root: &mut Value, ctx: &mut Context) {
    if let Some(info) = util::get_mut(root, "info") {
        for key in ["contact", "license"] {
            if let Some(holder) = util::get_mut(info, key) {
                ctx.absolute_at(holder, "url", &child_pointer("#/info", key));
            }
        }
    }
    if let Some(docs) = util::get_mut(root, "externalDocs") {
        ctx.absolute_at(docs, "url", "#/externalDocs");
    }
    if let Some(Value::Array(tags)) = util::get_mut(root, "tags") {
        for (index, tag) in tags.iter_mut().enumerate() {
            if let Some(docs) = util::get_mut(tag, "externalDocs") {
                ctx.absolute_at(docs, "url", &format!("#/tags/{index}/externalDocs"));
            }
        }
    }
}

/// What the step knows while it walks the document.
struct Context<'a> {
    notes: &'a mut Vec<Note>,
    /// The document as it was in the source.
    source: Value,
    /// The names of the parameters in `components` that are cookies.
    cookie_parameters: Vec<Box<str>>,
    /// The names of the security schemes that Swagger 2.0 cannot say.
    dropped_schemes: Vec<Box<str>>,
    /// The OAuth2 schemes that became more than one definition, with the
    /// names of the further definitions.
    split_schemes: Vec<(Box<str>, Vec<Box<str>>)>,
    /// The names of the request bodies in `components` that an operation uses.
    used_request_bodies: Vec<String>,
    /// The keys of each object in the source that has a `$ref`. A walk
    /// goes to another place only at one of these.
    ref_places: std::collections::HashSet<Vec<String>>,
    /// Whether a part that stays in its 3.0 form can refer to a request body.
    keep_request_bodies: bool,
    /// The small renames to an extension, and how many times each was done.
    /// They go in one note at the end, so they do not hide the warnings.
    tally: Vec<(&'static str, usize)>,
    /// What the step left out because Swagger 2.0 does not allow it and it
    /// says nothing, such as a repeated value of `enum`, and how many times.
    cleaned: Vec<(&'static str, usize)>,
    /// Each place of the source that the step moved, as a JSON pointer with
    /// no `#`, to where it is now. The pointer of the new place has the
    /// source names of its parents, because a parent can move too: a
    /// `$ref` goes through the deepest move first. `None` is a place that
    /// is no longer a schema (the schema of a parameter or a header), so a
    /// `$ref` to it gets a copy of it.
    moves: std::collections::HashMap<String, Option<String>>,
    /// The URL of the first server, when it is absolute. A relative URL of
    /// an OAuth2 flow is relative to it.
    base_url: Option<String>,
    /// While true, the step adds no notes and records no moves: it converts
    /// a copy for a `$ref` that cannot stay a reference.
    quiet: bool,
}

/// The source `components` when it has none.
static NULL: Value = Value::Null;

impl Context<'_> {
    fn warn(&mut self, pointer: &str, message: impl Into<String>) {
        if !self.quiet {
            self.notes.push(Note::warning(pointer, message));
        }
    }

    fn info(&mut self, pointer: &str, message: impl Into<String>) {
        if !self.quiet {
            self.notes.push(Note::info(pointer, message));
        }
    }

    fn count(&mut self, what: &'static str) {
        if self.quiet {
            return;
        }
        match self.tally.iter_mut().find(|(name, _)| *name == what) {
            Some((_, count)) => *count += 1,
            None => self.tally.push((what, 1)),
        }
    }

    fn components(&self) -> &Value {
        self.source.get("components").unwrap_or(&NULL)
    }

    /// Records that the place `from` of the source is now at `to`. Both are
    /// pointers that start with `#`.
    fn moved(&mut self, from: &str, to: &str) {
        if !self.quiet && from != to {
            self.moves.insert(from.trim_start_matches('#').to_string(), Some(to.trim_start_matches('#').to_string()));
        }
    }

    /// Records that the schema at `from` is no longer a schema in 2.0.
    fn flattened(&mut self, from: &str) {
        if !self.quiet {
            self.moves.insert(from.trim_start_matches('#').to_string(), None);
        }
    }

    /// Gives the member `from` of `holder` the name of an extension, and
    /// records the move. When `holder` has that extension already with
    /// another value, the 3.0 value wins, because it is what the source
    /// means, and a warning keeps the old value.
    fn move_to_extension(&mut self, holder: &mut Value, from: &str, to: &str, pointer: &str) -> bool {
        let Some(old) = holder.get(to).cloned() else {
            let renamed = util::rename(holder, from, to);
            if renamed {
                self.moved(&child_pointer(pointer, from), &child_pointer(pointer, to));
            }
            return renamed;
        };
        let Some((_, value)) = take(holder, from) else {
            return false;
        };
        if value != old {
            self.warn(
                &child_pointer(pointer, from),
                format!("This has both `{from}` and `{to}`. `{to}` now has the value of `{from}`. Its old value was {}.", old.to_json(0)),
            );
            util::set(holder, to, value);
        }
        self.moved(&child_pointer(pointer, from), &child_pointer(pointer, to));
        true
    }

    /// The value in the source that a local `$ref` points to. A pointer can
    /// lead through a `$ref` on its way, such as `#/components/schemas/A/properties/id`
    /// where `A` is a reference: a resolver follows it.
    fn lookup(&self, reference: &str) -> Option<&Value> {
        self.walk(reference).map(|(_, value)| value)
    }

    /// `lookup`, with the pointer of the place it found, as its keys: the
    /// pointer with no reference on its way.
    fn walk(&self, reference: &str) -> Option<(Vec<String>, &Value)> {
        let mut todo: std::collections::VecDeque<String> = pointer_parts(reference)?.into();
        let mut path: Vec<String> = Vec::new();
        let mut current = &self.source;
        let mut hops = 0;
        while let Some(part) = todo.pop_front() {
            let next = match current {
                Value::Object(_) => current.get(&part),
                Value::Array(items) => part.parse::<usize>().ok().and_then(|at| items.get(at)),
                _ => None,
            };
            if let Some(next) = next {
                current = next;
                path.push(part);
                continue;
            }
            // The key is not here: go on from where the `$ref` of this
            // place leads.
            let target = pointer_parts(util::str_at(current, "$ref")?)?;
            hops += 1;
            if hops > REF_HOPS {
                return None;
            }
            todo.push_front(part);
            for target_part in target.into_iter().rev() {
                todo.push_front(target_part);
            }
            path.clear();
            current = &self.source;
        }
        Some((path, current))
    }

    /// The value that a `$ref` leads to. `None` for a value that is not a
    /// reference, and for a reference that leads nowhere.
    fn resolve(&self, value: &Value) -> Option<Value> {
        let mut current = value;
        let mut moved = false;
        for _ in 0..REF_HOPS {
            match util::str_at(current, "$ref") {
                Some(reference) => {
                    current = self.lookup(reference)?;
                    moved = true;
                }
                None => return moved.then(|| current.clone()),
            }
        }
        None
    }

    /// Whether a parameter, or what its `$ref` leads to, is in a cookie.
    fn is_cookie_parameter(&self, parameter: &Value) -> bool {
        match self.resolve(parameter) {
            Some(target) => is_cookie(&target),
            None => is_cookie(parameter),
        }
    }

    /// Whether a parameter, or what its `$ref` leads to, is a header that
    /// OpenAPI 3.0 ignores.
    fn is_ignored_header(&self, parameter: &Value) -> bool {
        let target = self.resolve(parameter);
        let parameter = target.as_ref().unwrap_or(parameter);
        util::str_at(parameter, "in") == Some("header")
            && util::str_at(parameter, "name").is_some_and(|name| IGNORED_HEADERS.contains(&name.to_ascii_lowercase().as_str()))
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
            let next = self.components().get("requestBodies").and_then(|bodies| bodies.get(&name));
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
            return self.simple(self.lookup(reference)?, hops - 1);
        }
        if ["oneOf", "anyOf", "not"].iter().any(|key| schema.get(key).is_some()) {
            return None;
        }
        // `allOf` with one member is how 3.0 puts a description or a
        // default next to a `$ref`. The keys next to `allOf` win.
        if let Some(all_of) = schema.get("allOf") {
            let Value::Array(members) = all_of else {
                return None;
            };
            let [member] = members.as_slice() else {
                return None;
            };
            let mut merged = self.simple(member, hops - 1)?;
            for (key, value) in util::members(schema).into_iter().flatten().filter(|(key, _)| &**key != "allOf") {
                util::set(&mut merged, key, value.clone());
            }
            return self.simple(&merged, hops - 1);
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

    /// Where a `$ref` to a place that moved points now. Each move whose
    /// place is a parent of the target (or the target) applies once, the
    /// deepest first. A move applies only while the new pointer still
    /// starts with its place: a deeper move can have put the target under
    /// another parent already.
    ///
    /// A pointer that leads through a `$ref` on its way is first made the
    /// pointer of the place it finds, because the `$ref` on its way can be
    /// a place that moved, or one that is not there in 2.0 (a Path Item
    /// that is a reference to another).
    ///
    /// It is not inline, so that each level of the recursion of
    /// `rewrite_refs` keeps a small frame on the stack.
    #[inline(never)]
    fn rewrite_ref(&self, reference: &str) -> Rewrite {
        let Some(fragment) = reference.strip_prefix('#') else {
            return Rewrite::Same;
        };
        let source = percent_decode(fragment);
        let direct = pointer_parts(reference);
        // A walk that passes no object with a `$ref` finds the direct place
        // or nothing. Most references, such as `#/components/schemas/A`, are
        // like this, and a walk of each one would cost time for each schema.
        let through = direct.as_ref().is_some_and(|parts| (0..parts.len()).any(|end| self.ref_places.contains(&parts[..end])));
        let found = through
            .then(|| self.walk(reference).map(|(path, _)| path).filter(|path| Some(path) != direct.as_ref()))
            .flatten();
        let (source, through_ref) = match found {
            Some(path) => (path.iter().map(|part| format!("/{}", util::pointer_part(part))).collect(), true),
            None => (source, false),
        };
        let current = match self.apply_moves(&source) {
            Rewrite::Same if through_ref => source,
            Rewrite::Same => return Rewrite::Same,
            Rewrite::Copy => return Rewrite::Copy,
            Rewrite::To(to) => to,
        };
        // A pointer that came with `%` escapes keeps that form.
        if fragment.contains('%') {
            return Rewrite::To(format!("#{}", percent_encode(&current)));
        }
        Rewrite::To(format!("#{current}"))
    }

    /// `source`, a pointer with no `#` and no `%` escapes, after the moves
    /// that apply to it. `Rewrite::To` holds a pointer with no `#`.
    fn apply_moves(&self, source: &str) -> Rewrite {
        let mut current = source.to_string();
        let mut changed = false;
        let ends: Vec<usize> =
            source.char_indices().filter(|(_, c)| *c == '/').map(|(at, _)| at).chain([source.len()]).collect();
        for end in ends.into_iter().rev() {
            let place = &source[..end];
            let Some(to) = self.moves.get(place) else {
                continue;
            };
            let under = current.strip_prefix(place).filter(|rest| rest.is_empty() || rest.starts_with('/'));
            let Some(rest) = under else {
                continue;
            };
            match to {
                None => return Rewrite::Copy,
                Some(to) => {
                    current = format!("{to}{rest}");
                    changed = true;
                }
            }
        }
        if !changed {
            return Rewrite::Same;
        }
        Rewrite::To(current)
    }

    /// `url` made absolute against the first server, or `None` when it is
    /// absolute already or cannot be. OpenAPI 3.0 resolves a relative URL
    /// against the server, and Swagger 2.0 asks for an absolute one.
    fn absolute(&mut self, url: &str, pointer: &str) -> Option<String> {
        if has_scheme(url) {
            return None;
        }
        match self.base_url.as_deref().and_then(|base| absolute_url(url, base)) {
            Some(absolute) => {
                self.info(pointer, format!("The relative URL `{url}` is now `{absolute}`, resolved against the first server."));
                Some(absolute)
            }
            None => {
                self.warn(
                    pointer,
                    format!("Swagger 2.0 asks for an absolute URL, and `{url}` is relative with no absolute server to resolve it against. It stays as it is."),
                );
                None
            }
        }
    }

    /// `absolute` for the string at `key` of `holder`, in place.
    fn absolute_at(&mut self, holder: &mut Value, key: &str, pointer: &str) {
        let Some(url) = util::str_at(holder, key).map(str::to_string) else {
            return;
        };
        if let Some(absolute) = self.absolute(&url, &child_pointer(pointer, key)) {
            util::set(holder, key, util::string(&absolute));
        }
    }

    /// Counts a part of the source that Swagger 2.0 does not allow and that
    /// says nothing, so the step leaves it out.
    fn clean(&mut self, what: &'static str) {
        if self.quiet {
            return;
        }
        match self.cleaned.iter_mut().find(|(name, _)| *name == what) {
            Some((_, count)) => *count += 1,
            None => self.cleaned.push((what, 1)),
        }
    }

    /// A Swagger 2.0 copy of the schema that a `$ref` points to, for a
    /// place that is no longer a schema. It adds no notes: the place
    /// itself has them.
    fn converted_copy(&mut self, reference: &str) -> Option<Value> {
        let mut copy = self.lookup(reference)?.clone();
        let quiet = self.quiet;
        self.quiet = true;
        convert_schema(&mut copy, "#", self, 0);
        self.quiet = quiet;
        Some(copy)
    }
}

/// What `Context::rewrite_ref` gives.
#[derive(Debug, PartialEq)]
enum Rewrite {
    Same,
    To(String),
    /// The target is a schema that is now part of a parameter or a header.
    Copy,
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

/// The keys of a local `$ref` such as `#/paths/~1a/get`. `None` for a
/// reference to another file.
fn pointer_parts(reference: &str) -> Option<Vec<String>> {
    let fragment = percent_decode(reference.strip_prefix('#')?);
    if fragment.is_empty() {
        return Some(Vec::new());
    }
    Some(fragment.strip_prefix('/')?.split('/').map(pointer_name).collect())
}

/// A URI fragment with its `%` escapes read. A fragment that does not
/// give UTF-8 stays as it is.
fn percent_decode(text: &str) -> String {
    if !text.contains('%') {
        return text.to_string();
    }
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let hex = bytes.get(at + 1..at + 3).and_then(|pair| std::str::from_utf8(pair).ok());
        match (bytes[at], hex.and_then(|hex| u8::from_str_radix(hex, 16).ok())) {
            (b'%', Some(byte)) => {
                out.push(byte);
                at += 3;
            }
            (byte, _) => {
                out.push(byte);
                at += 1;
            }
        }
    }
    String::from_utf8(out).unwrap_or_else(|_| text.to_string())
}

/// The characters that a URI fragment cannot have as they are.
fn percent_encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '%' | '{' | '}' | ' ' | '"' | '<' | '>' | '^' | '`' | '|' | '\\' => out.push_str(&format!("%{:02X}", c as u32)),
            c => out.push(c),
        }
    }
    out
}

/// The names of the shared parameters that are cookies, also the ones that
/// are a `$ref` to a cookie: such a reference would lead to a cookie from
/// `parameters` of Swagger 2.0.
fn cookie_parameters(ctx: &Context) -> Vec<Box<str>> {
    let Some(parameters) = ctx.components().get("parameters").and_then(util::members) else {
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

/// The members of an object.
type Members = Vec<(Box<str>, Value)>;

/// Leaves out the repeated items of an array, and keeps the first of each.
/// Returns whether there were any.
fn dedupe(value: &mut Value) -> bool {
    let Value::Array(items) = value else {
        return false;
    };
    let before = items.len();
    let mut kept: Vec<Value> = Vec::with_capacity(before);
    for item in std::mem::take(items) {
        if !kept.contains(&item) {
            kept.push(item);
        }
    }
    *items = kept;
    items.len() != before
}

/// What OpenAPI 3.0 ignores next to the `$ref` of a parameter or a response.
const REF_SIBLINGS: &str = "a key next to the `$ref` of a parameter or a response, which OpenAPI 3.0 ignores";

/// Leaves out the keys next to a `$ref`. A reference of Swagger 2.0 to a
/// parameter or a response can have no other key, not even an extension,
/// and OpenAPI 3.0 ignores them.
fn only_ref(value: &mut Value, ctx: &mut Context) {
    if let Some(members) = util::members_mut(value)
        && members.len() > 1
        && members.iter().any(|(key, _)| &**key == "$ref")
    {
        members.retain(|(key, _)| &**key == "$ref");
        ctx.clean(REF_SIBLINGS);
    }
}

/// A shared parameter or response of Swagger 2.0 cannot be a reference,
/// so one that is gets a copy of what the reference leads to.
fn copy_reference(value: &mut Value, pointer: &str, ctx: &mut Context) {
    if value.get("$ref").is_none() {
        return;
    }
    match ctx.resolve(value).filter(is_object) {
        Some(target) => {
            *value = target;
            ctx.info(
                pointer,
                "A shared parameter or response of Swagger 2.0 cannot be a reference. It is now a copy of what the reference leads to.",
            );
        }
        None => ctx.warn(
            pointer,
            "A shared parameter or response of Swagger 2.0 cannot be a reference, and this one leads to nothing in the document. It stays as it is.",
        ),
    }
}

fn is_object(value: &Value) -> bool {
    matches!(value, Value::Object(_))
}

/// Adds `new` to the object extension `key` of `root`, which the source
/// document can have already: a member it has stays, and the new one with
/// that name is kept under a name with `_` at the end. A `key` that is not
/// an object is kept as `<key>_`.
///
/// Returns the position after the extension, and a pointer to where each
/// new member is now, in order.
fn merge_extension(root: &mut Value, at: usize, key: &str, new: Members) -> (usize, Vec<String>) {
    let to_pointers = |key: &str, names: Vec<String>| -> Vec<String> {
        let key = child_pointer("#", key);
        names.iter().map(|name| child_pointer(&key, name)).collect()
    };
    let names: Vec<String> = new.iter().map(|(name, _)| name.to_string()).collect();
    match root.get(key) {
        None => return (insert(root, at, key, Value::Object(new)), to_pointers(key, names)),
        Some(Value::Object(_)) => {}
        Some(_) => {
            let mut other = format!("{key}_");
            while root.get(&other).is_some() {
                other.push('_');
            }
            return (insert(root, at, &other, Value::Object(new)), to_pointers(&other, names));
        }
    }
    let after = root.position(key).map_or(at, |at| at + 1);
    let mut placed = Vec::new();
    if let Some(Value::Object(members)) = util::get_mut(root, key) {
        for (name, value) in new {
            let mut name = name.to_string();
            while members.iter().any(|(taken, _)| **taken == *name) {
                name.push('_');
            }
            placed.push(name.clone());
            members.push((name.into(), value));
        }
    }
    (after, to_pointers(key, placed))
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
    let full_url = with_defaults(url, first.get("variables"));
    let mut target = parse_url(&full_url);
    let mut schemes: Vec<&str> = Vec::new();
    // What the three fields of Swagger 2.0 do not say.
    let mut lost = has_variables;
    let mut quiet = first.len() > 1 + usize::from(has_variables);

    // A user name and a password in the URL have no place in `host`.
    if let Some(host) = &target.host
        && let Some((_, rest)) = host.rsplit_once('@')
    {
        target.host = Some(rest.to_string());
        lost = true;
        ctx.warn("#/servers/0/url", "Swagger 2.0 `host` cannot have a user name or a password. They are left out of `host`.");
    }
    // A `{name}` with no default, or a character that a host cannot have.
    if let Some(host) = target.host.take_if(|host| !is_host(host)) {
        lost = true;
        ctx.warn(
            "#/servers/0/url",
            format!("`{host}` is not a host that Swagger 2.0 allows. The document has no `host`, and the servers are kept as `x-servers`."),
        );
    }
    if let Some(base_path) = target.base_path.take_if(|path| path.contains(['{', '}'])) {
        lost = true;
        ctx.warn(
            "#/servers/0/url",
            format!("The base path `{base_path}` has a server variable with no default. The document has no `basePath`, and the servers are kept as `x-servers`."),
        );
    }
    if target.relative {
        lost = true;
        ctx.warn(
            "#/servers/0/url",
            "The URL of the server is relative to where the document is. The base path of Swagger 2.0 is relative to the host, \
             so the path of the document is not in it. The servers are kept as `x-servers`.",
        );
    }
    // The base path of 2.0 has no `/` at the end, but a relative URL
    // resolves against the path of the server as it is written.
    if let (Some(scheme), Some(host)) = (&target.scheme, &target.host)
        && !full_url.contains(['{', '}'])
    {
        ctx.base_url = Some(format!("{scheme}://{host}{}", url_path(&full_url)));
    }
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
        ctx.moved("#/servers", "#/x-servers");
    }
}

/// Whether `host` matches the pattern of `host` in the schema of Swagger
/// 2.0: `^[^{}/ :\\]+(?::\d+)?$`.
fn is_host(host: &str) -> bool {
    let (name, port) = match host.rsplit_once(':') {
        Some((name, port)) => (name, Some(port)),
        None => (host, None),
    };
    !name.is_empty()
        && !name.contains(['{', '}', '/', ' ', ':', '\\'])
        && port.is_none_or(|port| !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()))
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
    /// Whether the URL is relative to the path of the document, such as
    /// `v1` or `./v1`, not to its host.
    relative: bool,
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
    let relative = authority.is_none() && !url.is_empty() && !url.starts_with('/');
    // `/v1/` and a path `/pets` would give `/v1//pets`.
    let path = remove_dot_segments(&path);
    ServerUrl {
        scheme: scheme.filter(|scheme| !scheme.is_empty()),
        host: (!host.is_empty()).then(|| host.to_string()),
        base_path: (!path.is_empty()).then_some(path),
        relative,
    }
}

/// A path with no `.` and `..` segments, no empty segments, and no `/` at
/// the end: `/./v1/` is `/v1`.
fn remove_dot_segments(path: &str) -> String {
    let mut segments: Vec<&str> = Vec::new();
    for segment in path.split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop();
            }
            segment => segments.push(segment),
        }
    }
    segments.iter().map(|segment| format!("/{segment}")).collect()
}

/// Whether `url` starts with a scheme such as `https:` or `mailto:`, as
/// RFC 3986 defines one.
fn has_scheme(url: &str) -> bool {
    let Some((scheme, _)) = url.split_once(':') else {
        return false;
    };
    let mut chars = scheme.chars();
    chars.next().is_some_and(|first| first.is_ascii_alphabetic())
        && chars.all(|c| c.is_ascii_alphanumeric() || ['+', '-', '.'].contains(&c))
}

/// The path of a URL with its query and fragment left out: `/v1/` for
/// `https://a.com/v1/?x`. The `/` at the end stays, because a relative URL
/// resolves against the base path up to its last `/`.
fn url_path(url: &str) -> &str {
    let url = url.split(['?', '#']).next().unwrap_or("");
    let rest = url.split_once("://").map_or(url, |(_, rest)| rest);
    rest.find('/').map_or("", |at| &rest[at..])
}

/// `url` made absolute against `base`, as RFC 3986 does. A URL that has a
/// scheme stays as it is.
fn absolute_url(url: &str, base: &str) -> Option<String> {
    if has_scheme(url) {
        return None;
    }
    let (scheme, rest) = base.split_once("://")?;
    if let Some(rest) = url.strip_prefix("//") {
        return Some(format!("{scheme}://{rest}"));
    }
    let (host, path) = match rest.split_once('/') {
        Some((host, path)) => (host, format!("/{path}")),
        None => (rest, String::new()),
    };
    // A query or a fragment alone keeps the whole base path.
    if url.is_empty() || url.starts_with(['?', '#']) {
        return Some(format!("{scheme}://{host}{path}{url}"));
    }
    if url.starts_with('/') {
        return Some(format!("{scheme}://{host}{}", resolve_dot_segments(url)));
    }
    // The last segment of the base path is replaced.
    let directory = path.rsplit_once('/').map_or("", |(directory, _)| directory);
    Some(format!("{scheme}://{host}{}", resolve_dot_segments(&format!("{directory}/{url}"))))
}

/// A path that starts with `/`, with its `.` and `..` segments resolved
/// as RFC 3986 does: `/v1/../token` is `/token`. Unlike
/// `remove_dot_segments`, it keeps empty segments and the `/` at the end,
/// which are part of a URL. The query and the fragment stay as they are.
fn resolve_dot_segments(path: &str) -> String {
    let split = path.find(['?', '#']).unwrap_or(path.len());
    let (path, tail) = path.split_at(split);
    let segments: Vec<&str> = path.split('/').skip(1).collect();
    let last = segments.len().saturating_sub(1);
    let mut out: Vec<&str> = Vec::new();
    for (index, segment) in segments.into_iter().enumerate() {
        match segment {
            "." => {}
            ".." => {
                out.pop();
            }
            segment => out.push(segment),
        }
        // `/a/.` and `/a/b/..` name a directory, so they end with `/`.
        if index == last && [".", ".."].contains(&segment) {
            out.push("");
        }
    }
    format!("/{}{tail}", out.join("/"))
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
                        copy_reference(&mut parameter, &pointer, ctx);
                        convert_parameter(&mut parameter, &pointer, ctx);
                        members.push((key, parameter));
                    }
                }
                // All of them can be cookies, or a step before this one can
                // have moved them out: an empty section says nothing.
                if !members.is_empty() {
                    next = insert(root, next, "parameters", section);
                }
            }
            "responses" => {
                for (key, response) in members.iter_mut() {
                    let pointer = child_pointer(&pointer, key);
                    copy_reference(response, &pointer, ctx);
                    convert_response(response, &pointer, ctx);
                }
                next = insert(root, next, "responses", section);
            }
            "securitySchemes" => {
                let dropped = convert_security_schemes(members, &pointer, ctx);
                for (scheme, _) in members.iter() {
                    ctx.moved(&child_pointer(&pointer, scheme), &child_pointer("#/securityDefinitions", scheme));
                }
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
        let from: Vec<String> = cookies.iter().map(|(name, _)| child_pointer("#/components/parameters", name)).collect();
        let (after, to) = merge_extension(root, next, "x-cookie-parameters", cookies);
        next = after;
        for (from, to) in from.iter().zip(&to) {
            ctx.moved(from, to);
        }
    }
    if !kept.is_empty() {
        let from: Vec<String> = kept.iter().map(|(name, _)| child_pointer("#/components", name)).collect();
        let (_, to) = merge_extension(root, next, "x-components", kept);
        for (from, to) in from.iter().zip(&to) {
            // The schemes that stay in 2.0 have their own moves, which are deeper.
            ctx.moved(from, to);
        }
    }
}

/// Each `$ref` in `value` that is a string, no deeper than `DEPTH_LIMIT`,
/// with the keys of the object that holds it. It walks with a list, not
/// with recursion.
fn ref_holders(value: &Value) -> Vec<(Vec<String>, &str)> {
    let mut found = Vec::new();
    let mut stack: Vec<(&Value, Vec<String>)> = vec![(value, Vec::new())];
    while let Some((current, place)) = stack.pop() {
        if place.len() > DEPTH_LIMIT {
            continue;
        }
        match current {
            Value::Object(members) => {
                for (key, child) in members {
                    match (&**key, child) {
                        ("$ref", Value::String(reference)) => found.push((place.clone(), &**reference)),
                        _ => {
                            let mut child_place = place.clone();
                            child_place.push(key.to_string());
                            stack.push((child, child_place));
                        }
                    }
                }
            }
            Value::Array(items) => {
                for (index, item) in items.iter().enumerate() {
                    let mut child_place = place.clone();
                    child_place.push(index.to_string());
                    stack.push((item, child_place));
                }
            }
            _ => {}
        }
    }
    found
}

/// The `$ref`s in `value` that `Context::walk` can take into a request
/// body through the `$ref` of another place, such as
/// `#/paths/~1a/post/requestBody/content/application~1json/schema`.
///
/// A walk goes to another place only at an object with a `$ref`. So the
/// places that matter are the request bodies, and each object whose `$ref`
/// leads to one of these places. A `$ref` needs a walk only when it goes
/// below such an object. Most references, such as `#/components/schemas/A`,
/// do not, and a walk of each one would cost time for each schema.
///
/// It finds the holders with hash maps, so that a document with many
/// operations that use a request body and many schemas does not compare
/// each `$ref` with each of those operations.
fn refs_to_walk(holders: &[(Vec<String>, &str)]) -> Vec<usize> {
    use std::collections::{HashMap, HashSet};
    let targets: Vec<Option<Vec<String>>> = holders.iter().map(|(_, reference)| pointer_parts(reference)).collect();
    // The holders by each start of their target (the whole target too),
    // and by their whole target.
    let mut by_start: HashMap<&[String], Vec<usize>> = HashMap::new();
    let mut by_target: HashMap<&[String], Vec<usize>> = HashMap::new();
    for (index, target) in targets.iter().enumerate() {
        let Some(target) = target else {
            continue;
        };
        for end in 0..=target.len() {
            by_start.entry(&target[..end]).or_default().push(index);
        }
        by_target.entry(target.as_slice()).or_default().push(index);
    }
    let request_bodies = ["components".to_string(), "requestBodies".to_string()];
    let mut ways: HashSet<&[String]> = HashSet::new();
    let mut todo: Vec<&[String]> = vec![&request_bodies];
    let mut added = vec![false; holders.len()];
    // A holder leads to a way when its target is below the way, or when
    // the way is below its target. Each way is looked at once.
    while let Some(way) = todo.pop() {
        if !ways.insert(way) {
            continue;
        }
        let below = by_start.get(way).into_iter().flatten();
        let above = (0..way.len()).filter_map(|end| by_target.get(&way[..end])).flatten();
        for &index in below.chain(above) {
            if !added[index] {
                added[index] = true;
                todo.push(&holders[index].0);
            }
        }
    }
    targets
        .iter()
        .enumerate()
        .filter(|(_, target)| target.as_ref().is_some_and(|target| (0..target.len()).any(|end| ways.contains(&target[..end]))))
        .map(|(index, _)| index)
        .collect()
}

/// Puts in `x-components` the request bodies that the document can need
/// still: the ones that no operation uses, and all of them when a callback
/// (which stays in its 3.0 form) can refer to them.
fn keep_request_bodies(root: &mut Value, ctx: &mut Context) {
    let Some(Value::Object(bodies)) = ctx.components().get("requestBodies").cloned() else {
        return;
    };
    // A `$ref` into a request body, such as to the schema of one of its
    // media types, needs the request body to stay. A copy in an operation
    // has another shape. A pointer can also get there through the `$ref`
    // of a request body in an operation, so each pointer counts as the
    // place that it finds too.
    let holders = ref_holders(&ctx.source);
    let walks = refs_to_walk(&holders);
    let mut inside: Vec<String> = Vec::new();
    for (index, (_, reference)) in holders.iter().enumerate() {
        let found = walks.binary_search(&index).is_ok().then(|| ctx.walk(reference).map(|(path, _)| path)).flatten();
        for parts in [pointer_parts(reference), found].into_iter().flatten() {
            if let [components, section, name, _, ..] = parts.as_slice()
                && components == "components"
                && section == "requestBodies"
                && !inside.contains(name)
            {
                inside.push(name.clone());
            }
        }
    }
    let mut kept: Members = Vec::new();
    for (name, body) in bodies {
        let used = ctx.used_request_bodies.iter().any(|used| **used == *name);
        if !used {
            ctx.warn(
                &child_pointer("#/components/requestBodies", &name),
                "No operation uses this request body, and Swagger 2.0 has no shared request bodies. It is kept in `x-components`.",
            );
        }
        if !used || ctx.keep_request_bodies || inside.iter().any(|inside| **inside == *name) {
            kept.push((name, body));
        }
    }
    if kept.is_empty() {
        return;
    }
    let names: Vec<Box<str>> = kept.iter().map(|(name, _)| name.clone()).collect();
    let (_, to) = merge_extension(root, usize::MAX, "x-components", vec![("requestBodies".into(), Value::Object(kept))]);
    if let Some(section) = to.first() {
        for name in names {
            ctx.moved(&child_pointer("#/components/requestBodies", &name), &child_pointer(section, &name));
        }
    }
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
        // A security definition of Swagger 2.0 cannot be a reference, so it
        // gets a copy of what the reference leads to.
        if scheme.get("$ref").is_some() {
            match ctx.resolve(&scheme).filter(is_object) {
                Some(target) => scheme = target,
                None => {
                    ctx.warn(
                        &pointer,
                        "A security definition of Swagger 2.0 cannot be a reference, and this one leads to nothing in the document. \
                         It is kept in `x-components`, and the security requirements that name it are kept in `x-security`.",
                    );
                    ctx.dropped_schemes.push(name.clone());
                    dropped.push((name, scheme));
                    continue;
                }
            }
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
                        ctx.move_to_extension(&mut scheme, "bearerFormat", "x-bearerFormat", &pointer);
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
            let mut field = field.clone();
            // OpenAPI 3.0 resolves a relative URL against the server. The
            // schema of Swagger 2.0 asks for an absolute URL.
            if ["authorizationUrl", "tokenUrl", "refreshUrl"].contains(&&**key)
                && let Some(url) = util::as_str(&field)
            {
                let flow_pointer = child_pointer(&child_pointer(&child_pointer(pointer, "flows"), &flow), key);
                if let Some(absolute) = ctx.absolute(url, &flow_pointer) {
                    field = util::string(&absolute);
                }
            }
            let key = match &**key {
                "refreshUrl" => {
                    ctx.count("`refreshUrl` as `x-refreshUrl`");
                    "x-refreshUrl"
                }
                key => key,
            };
            next = insert_new(&mut definition, next, key, field);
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
                 Each security requirement that names `{name}` gets a copy that names `{new_name}` in its place."
            ),
        );
        match ctx.split_schemes.iter_mut().find(|(split, _)| **split == *name) {
            Some((_, more)) => more.push(new_name.as_str().into()),
            None => ctx.split_schemes.push((name.into(), vec![new_name.as_str().into()])),
        }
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
/// requirements as they were are kept as `x-security`. A requirement that
/// names an OAuth2 scheme that became more than one definition gets a copy
/// for each of them, since any of the flows meets it.
fn fix_security(holder: &mut Value, pointer: &str, ctx: &mut Context) {
    let is_dropped = |name: &str| ctx.dropped_schemes.iter().any(|dropped| **dropped == *name);
    let is_split = |name: &str| ctx.split_schemes.iter().any(|(split, _)| **split == *name);
    let names_any = |test: &dyn Fn(&str) -> bool| match holder.get("security") {
        Some(Value::Array(requirements)) => requirements
            .iter()
            .any(|requirement| util::members(requirement).is_some_and(|names| names.iter().any(|(name, _)| test(name)))),
        _ => false,
    };
    let uses_dropped = names_any(&is_dropped);
    let uses_split = names_any(&is_split);
    if !uses_dropped && !uses_split {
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
            kept.extend(split_requirement(requirement, &ctx.split_schemes));
        }
    }
    let mut next = at;
    let is_root = pointer == "#";
    if !kept.is_empty() {
        next = insert(holder, next, "security", Value::Array(kept));
    } else if !is_root {
        // With no `security`, the requirements of the document would apply
        // to the operation, and those are schemes the source did not ask
        // for here.
        next = insert(holder, next, "security", Value::Array(Vec::new()));
        ctx.warn(
            &child_pointer(pointer, "security"),
            "Swagger 2.0 cannot say any of the security requirements of this operation. It now has `security: []`, \
             which means no security, so that the requirements of the document do not apply to it in their place.",
        );
    } else {
        ctx.warn(
            &child_pointer(pointer, "security"),
            "Swagger 2.0 cannot say any of the security requirements of the document. The document now has no \
             security requirement, so the operations with no `security` of their own need no security in 2.0.",
        );
    }
    if uses_dropped {
        insert(holder, next, "x-security", original);
        ctx.warn(
            &child_pointer(pointer, "security"),
            "Some requirements name a security scheme that Swagger 2.0 cannot say. Those schemes are taken out. The requirements as they were are kept as `x-security`.",
        );
    }
}

/// A requirement, and a copy of it for each further definition of each
/// OAuth2 scheme that it names. The number of copies is the product of the
/// flows of those schemes, which is at most four for each.
fn split_requirement(requirement: Value, split_schemes: &[(Box<str>, Vec<Box<str>>)]) -> Vec<Value> {
    let mut out = vec![requirement];
    for (scheme, more) in split_schemes {
        let mut next = Vec::new();
        for requirement in out {
            let copies: Vec<Value> = match requirement.get(scheme) {
                Some(scopes) => more
                    .iter()
                    .filter(|name| requirement.get(name).is_none())
                    .map(|name| {
                        let mut copy = requirement.clone();
                        if let Some(members) = util::members_mut(&mut copy)
                            && let Some(member) = members.iter_mut().find(|(key, _)| **key == **scheme)
                        {
                            *member = (name.clone(), scopes.clone());
                        }
                        copy
                    })
                    .collect(),
                None => Vec::new(),
            };
            next.push(requirement);
            next.extend(copies);
        }
        out = next;
    }
    out
}

// --- paths and operations ---------------------------------------------------------

fn convert_path_item(item: &mut Value, pointer: &str, ctx: &mut Context) {
    if !is_object(item) || item.get("$ref").is_some() {
        return;
    }
    servers_to_extension(item, pointer, ctx);
    if ctx.move_to_extension(item, "summary", "x-summary", pointer) {
        ctx.count("`summary` of a path as `x-summary`");
    }
    if ctx.move_to_extension(item, "description", "x-description", pointer) {
        ctx.count("`description` of a path as `x-description`");
    }
    convert_parameter_list(item, pointer, ctx);
    for method in util::METHODS {
        if let Some(operation) = util::get_mut(item, method) {
            convert_operation(operation, &child_pointer(pointer, method), ctx);
        }
    }
    if ctx.move_to_extension(item, "trace", "x-trace", pointer) {
        ctx.warn(&child_pointer(pointer, "trace"), "Swagger 2.0 has no `trace` method. The operation is kept as `x-trace`.");
    }
}

fn servers_to_extension(holder: &mut Value, pointer: &str, ctx: &mut Context) {
    if ctx.move_to_extension(holder, "servers", "x-servers", pointer) {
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
    // Swagger 2.0 asks that the tags of an operation differ, and OpenAPI
    // 3.0 does not. A tag named twice says nothing more.
    if let Some(tags) = util::get_mut(operation, "tags")
        && dedupe(tags)
    {
        ctx.clean("a repeated tag of an operation");
    }
    if let Some(docs) = util::get_mut(operation, "externalDocs") {
        ctx.absolute_at(docs, "url", &child_pointer(pointer, "externalDocs"));
    }
    servers_to_extension(operation, pointer, ctx);
    if ctx.move_to_extension(operation, "callbacks", "x-callbacks", pointer) {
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
        range_codes_to_extensions(responses, &responses_pointer, ctx);
    }
    if !produces.is_empty() {
        let at = operation.position("responses").unwrap_or(usize::MAX);
        let produces = produces.iter().map(|media_type| util::string(media_type)).collect();
        insert_new(operation, at, "produces", Value::Array(produces));
    }
    fix_security(operation, pointer, ctx);
}

/// Swagger 2.0 has only three-digit codes, `default` and extensions as
/// keys of `responses`. A range such as `4XX` of OpenAPI 3.0 is kept as the
/// extension `x-4XX`. It does not go to `default`, which would also cover
/// the codes of other ranges, unless no response would be left: Swagger
/// 2.0 asks for at least one, so the first range becomes `default`.
fn range_codes_to_extensions(responses: &mut Members, pointer: &str, ctx: &mut Context) {
    let is_code = |key: &str| key == "default" || key.starts_with("x-") || (key.len() == 3 && key.bytes().all(|b| b.is_ascii_digit()));
    let mut ranges: Vec<Box<str>> = responses.iter().map(|(key, _)| key.clone()).filter(|key| !is_code(key)).collect();
    let only_ranges = !ranges.is_empty() && responses.iter().all(|(key, _)| key.starts_with("x-") || ranges.contains(key));
    if only_ranges && !ranges.is_empty() {
        let range = ranges.remove(0);
        if let Some(entry) = responses.iter_mut().find(|(key, _)| *key == range) {
            entry.0 = "default".into();
        }
        ctx.moved(&child_pointer(pointer, &range), &child_pointer(pointer, "default"));
        ctx.warn(
            &child_pointer(pointer, &range),
            format!(
                "Swagger 2.0 has no ranges of status codes, and asks for at least one response. The response `{range}` is now \
                 `default`, which covers every status code that has no response of its own."
            ),
        );
    }
    for range in ranges {
        let mut name = format!("x-{range}");
        while responses.iter().any(|(key, _)| **key == *name) {
            name.push('_');
        }
        if let Some(entry) = responses.iter_mut().find(|(key, _)| *key == range) {
            entry.0 = name.as_str().into();
        }
        ctx.moved(&child_pointer(pointer, &range), &child_pointer(pointer, &name));
        ctx.warn(
            &child_pointer(pointer, &range),
            format!("Swagger 2.0 has no ranges of status codes. The response `{range}` is kept as `{name}`."),
        );
    }
}

// --- parameters -------------------------------------------------------------------

/// Converts the `parameters` of an operation or of a path. The cookie
/// parameters go to `x-cookie-parameters`.
fn convert_parameter_list(holder: &mut Value, pointer: &str, ctx: &mut Context) {
    let holder_pointer = pointer;
    let pointer = child_pointer(pointer, "parameters");
    let Some(Value::Array(parameters)) = util::get_mut(holder, "parameters") else {
        return;
    };
    let mut cookies = Vec::new();
    let mut ignored = Vec::new();
    let mut kept = Vec::new();
    for (index, mut parameter) in std::mem::take(parameters).into_iter().enumerate() {
        let item_pointer = child_pointer(&pointer, &index.to_string());
        if ctx.is_cookie_parameter(&parameter) {
            ctx.warn(&item_pointer, "Swagger 2.0 has no cookie parameters. It is kept in `x-cookie-parameters`.");
            let to = child_pointer(&child_pointer(holder_pointer, "x-cookie-parameters"), &cookies.len().to_string());
            ctx.moved(&item_pointer, &to);
            cookies.push(parameter);
        } else if ctx.is_ignored_header(&parameter) {
            ctx.warn(
                &item_pointer,
                "OpenAPI 3.0 ignores a header parameter named `Accept`, `Content-Type` or `Authorization`. Swagger 2.0 would make it \
                 an input that a client sends, so it is kept in `x-ignored-parameters`.",
            );
            let to = child_pointer(&child_pointer(holder_pointer, "x-ignored-parameters"), &ignored.len().to_string());
            ctx.moved(&item_pointer, &to);
            ignored.push(parameter);
        } else {
            only_ref(&mut parameter, ctx);
            convert_parameter(&mut parameter, &item_pointer, ctx);
            ctx.moved(&item_pointer, &child_pointer(&pointer, &kept.len().to_string()));
            kept.push(parameter);
        }
    }
    let emptied = kept.is_empty() && !(cookies.is_empty() && ignored.is_empty());
    *parameters = kept;
    let mut at = holder.position("parameters").map_or(usize::MAX, |at| at + 1);
    // A list that this step emptied says nothing. The request body can
    // add a parameter again.
    if emptied && let Some((removed_at, _)) = take(holder, "parameters") {
        at = removed_at;
    }
    if !cookies.is_empty() {
        at = insert(holder, at, "x-cookie-parameters", Value::Array(cookies));
    }
    if !ignored.is_empty() {
        insert(holder, at, "x-ignored-parameters", Value::Array(ignored));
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
    if ctx.move_to_extension(parameter, "allowReserved", "x-allowReserved", pointer) {
        ctx.warn(pointer, "Swagger 2.0 has no `allowReserved`. It is kept as `x-allowReserved`.");
    }
    let location = util::str_at(parameter, "in").unwrap_or("").to_string();
    // Swagger 2.0 allows `allowEmptyValue` only in a query and a form, and
    // OpenAPI 3.0 gives it a meaning only in a query.
    if !["query", "formData"].contains(&location.as_str())
        && ctx.move_to_extension(parameter, "allowEmptyValue", "x-allowEmptyValue", pointer)
    {
        ctx.count("`allowEmptyValue` of a parameter not in a query as `x-allowEmptyValue`");
    }
    flatten_schema_of(parameter, pointer, ctx);

    let style = style.as_ref().and_then(util::as_str);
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
        // With `explode: true`, these styles repeat the name for each item,
        // as `multi` does.
        (true, true, Some("spaceDelimited" | "pipeDelimited")) if explodes => Some("multi"),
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
    if let Some(target) = ctx.resolve(header) {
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
    if ctx.move_to_extension(header, "required", "x-required", pointer) {
        ctx.count("`required` of a header as `x-required`");
    }
    flatten_schema_of(header, pointer, ctx);
}

/// The part that a parameter and a header share: the keys of `schema` (or
/// of the schema of `content`) go on the object itself.
fn flatten_schema_of(target: &mut Value, pointer: &str, ctx: &mut Context) {
    if ctx.move_to_extension(target, "deprecated", "x-deprecated", pointer) {
        ctx.count("`deprecated` as `x-deprecated`");
    }
    if ctx.move_to_extension(target, "example", "x-example", pointer) {
        ctx.count("`example` as `x-example`");
    }
    if ctx.move_to_extension(target, "examples", "x-examples", pointer) {
        ctx.count("`examples` as `x-examples`");
    }

    // The schema is no longer a schema in 2.0: a `$ref` to it gets a copy.
    ctx.flattened(&child_pointer(pointer, "schema"));
    let schema = match take(target, "schema") {
        Some(found) => Some(found),
        None => take(target, "content").map(|(at, content)| {
            let schema = content.child(0).and_then(|media| media.get("schema")).cloned();
            // `x-content` keeps each schema in its 3.0 form, so a `$ref`
            // into it still leads to a schema.
            ctx.moved(&child_pointer(pointer, "content"), &child_pointer(pointer, "x-content"));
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
            "enum" => {
                let mut values = value;
                if dedupe(&mut values) {
                    ctx.clean("a repeated value of `enum`");
                }
                out.push((key, values));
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

/// Where the parts of a `content` go, for the moves of `$ref`.
struct Places {
    /// The pointer of `content` in the source.
    content: String,
    /// The pointer of the schema of 2.0. `None` when the schema becomes
    /// form parameters, so it is not a schema any more.
    schema: Option<String>,
    /// The pointer of the extension that keeps what does not fit.
    rest: String,
}

/// The media type that gives the schema: the first JSON one with a schema,
/// or else the first other one with a schema, or else the first one. A
/// form comes last when `form_last` is set, because it gives form
/// parameters, not a schema.
fn choose_media_type(content: &Members, form_last: bool) -> Option<usize> {
    let find = |test: &dyn Fn(&str, &Value) -> bool| {
        content.iter().position(|(media_type, media)| is_object(media) && test(media_type, media))
    };
    let other = |media_type: &str| !form_last || !is_form(media_type);
    let has_schema = |media: &Value| media.get("schema").is_some();
    find(&|media_type, media| is_json_like(media_type) && other(media_type) && has_schema(media))
        .or_else(|| find(&|media_type, media| other(media_type) && has_schema(media)))
        .or_else(|| find(&|_, media| has_schema(media)))
        .or_else(|| find(&|media_type, _| is_json_like(media_type) && other(media_type)))
        .or_else(|| find(&|media_type, _| other(media_type)))
        .or_else(|| find(&|_, _| true))
}

fn split_content(content: Vec<(Box<str>, Value)>, chosen: Option<usize>, places: &Places, ctx: &mut Context) -> Content {
    let chosen_schema = chosen.and_then(|at| content.get(at)).and_then(|(_, media)| media.get("schema")).cloned();
    let schema_moved = |media_type: &str, ctx: &mut Context| {
        let from = child_pointer(&child_pointer(&places.content, media_type), "schema");
        match &places.schema {
            Some(to) => ctx.moved(&from, to),
            None => ctx.flattened(&from),
        }
    };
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
            Some(schema) if Some(index) == chosen => {
                schema_moved(&media_type, ctx);
                out.schema = Some(schema);
            }
            // The same schema for a second media type is the common case,
            // and nothing of it is lost.
            Some(schema) if Some(&schema) == chosen_schema.as_ref() => schema_moved(&media_type, ctx),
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
            ctx.moved(&child_pointer(&places.content, &media_type), &child_pointer(&places.rest, &media_type));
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
    let resolved = ctx.resolve(example);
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
    if let Some(target) = ctx.resolve(&body).filter(is_object) {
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

    let mut content = content;
    let chosen = choose_media_type(&content, true);
    let chosen_type = chosen.and_then(|at| content.get(at)).map(|(media_type, _)| media_type.to_string());
    let content_pointer = child_pointer(&pointer, "content");
    let schema_pointer = match &chosen_type {
        Some(chosen) => child_pointer(&child_pointer(&content_pointer, chosen), "schema"),
        None => content_pointer.clone(),
    };

    // A form gives form parameters. Its `encoding` says how each field is
    // sent: what `collectionFormat` can say is taken out of it.
    let form = chosen.zip(chosen_type.as_deref()).filter(|(_, media_type)| is_form(media_type));
    let fields = match form.and_then(|(at, media_type)| content.get_mut(at).map(|(_, media)| (media_type, media))) {
        Some((media_type, media)) if media.get("schema").is_some() => {
            let schema = media.get("schema").cloned().unwrap_or(Value::Null);
            let mut encoding = take(media, "encoding");
            let form = Form {
                urlencoded: media_type.trim().to_ascii_lowercase().starts_with("application/x-www-form-urlencoded"),
                encoding: encoding.as_mut().map(|(_, encoding)| encoding),
            };
            let fields = form_parameters(&schema, &schema_pointer, form, ctx);
            if let Some((encoding_at, encoding)) = encoding
                && !encoding.is_empty()
            {
                insert(media, encoding_at, "encoding", encoding);
            }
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

    let operation_pointer = pointer.strip_suffix("/requestBody").unwrap_or(&pointer).to_string();
    let index = match operation.get("parameters") {
        Some(Value::Array(parameters)) => parameters.len(),
        _ => 0,
    };
    let body_pointer = child_pointer(&child_pointer(&operation_pointer, "parameters"), &index.to_string());
    let places = match fields {
        Some(_) => Places {
            content: content_pointer.clone(),
            schema: None,
            rest: child_pointer(&child_pointer(&operation_pointer, "x-requestBody"), "content"),
        },
        None => Places {
            content: content_pointer.clone(),
            schema: Some(child_pointer(&body_pointer, "schema")),
            rest: child_pointer(&body_pointer, "x-content"),
        },
    };
    let split = split_content(content, chosen, &places, ctx);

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
            // In 3.0 a field that the schema requires is required only when
            // the body is sent. Swagger 2.0 has no optional form.
            let body_required = matches!(required, Some(Value::Bool(true)));
            if !body_required && fields.iter().any(|field| field.get("required") == Some(&Value::Bool(true))) {
                ctx.warn(
                    &pointer,
                    "The request body is optional, but Swagger 2.0 has no optional form: the fields that the schema requires are now always required.",
                );
            }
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

/// What a form says of how its fields are sent.
struct Form<'a> {
    /// `application/x-www-form-urlencoded`, the only form whose `encoding`
    /// can have a `style` and an `explode`.
    urlencoded: bool,
    encoding: Option<&'a mut Value>,
}

/// The keys of a schema that `form_parameters` makes parameters of.
const FORM_KEYS: [&str; 4] = ["type", "properties", "required", "allOf"];

/// One `in: formData` parameter for each property of the schema of a
/// form, and the keys of an inline schema that the parameters do not say
/// (such as `additionalProperties`). `None` for a schema that is not an
/// object with properties.
fn form_parameters(schema: &Value, pointer: &str, mut form: Form, ctx: &mut Context) -> Option<(Vec<Value>, Members)> {
    let mut properties: Members = Vec::new();
    let mut required: Vec<String> = Vec::new();
    let mut rest: Members = Vec::new();
    if !form_fields(schema, ctx, REF_HOPS, &mut properties, &mut required, &mut rest) || properties.is_empty() {
        return None;
    }
    let pointer = child_pointer(pointer, "properties");

    let mut parameters = Vec::new();
    for (name, property) in properties {
        let property_pointer = child_pointer(&pointer, &name);
        // A client does not send a property that is only read.
        let target = ctx.resolve(&property);
        if target.as_ref().unwrap_or(&property).get("readOnly") == Some(&Value::Bool(true)) {
            ctx.info(&property_pointer, "The property is `readOnly`, so a client does not send it. It is not a form parameter.");
            continue;
        }
        let mut parameter = util::object(vec![("name", util::string(&name)), ("in", util::string("formData"))]);
        if required.contains(&name.to_string()) {
            push(&mut parameter, "required", Value::Bool(true));
        }
        flatten_schema(&mut parameter, usize::MAX, property, &property_pointer, ctx);
        binary_to_file(&mut parameter);
        let is_array = util::str_at(&parameter, "type") == Some("array");
        let encoding = form.encoding.as_deref_mut().and_then(|encoding| util::get_mut(encoding, &name));
        if let Some(format) = form_collection_format(is_array, form.urlencoded, encoding) {
            push(&mut parameter, "collectionFormat", util::string(format));
        }
        parameters.push(parameter);
    }
    // An `encoding` that says nothing more is gone.
    if let Some(Value::Object(encoding)) = form.encoding {
        encoding.retain(|(_, entry)| !matches!(entry, Value::Object(members) if members.is_empty()));
    }
    Some((parameters, rest))
}

/// Collects the properties and the required names of a form schema, also
/// through `$ref` and the members of `allOf`. The keys of an inline schema
/// that give no parameter go to `rest`: a schema in `definitions` stays
/// there. `false` for a schema that has `oneOf`, `anyOf` or `not`, which no
/// set of form parameters can say. `hops` bounds the depth.
fn form_fields(
    schema: &Value,
    ctx: &Context,
    hops: usize,
    properties: &mut Members,
    required: &mut Vec<String>,
    rest: &mut Members,
) -> bool {
    if hops == 0 {
        return false;
    }
    if let Some(target) = ctx.resolve(schema) {
        let mut ignored = Vec::new();
        return form_fields(&target, ctx, hops - 1, properties, required, &mut ignored);
    }
    if schema.get("$ref").is_some() || ["oneOf", "anyOf", "not"].iter().any(|key| schema.get(key).is_some()) {
        return false;
    }
    let Some(members) = util::members(schema) else {
        return false;
    };
    for (key, value) in members {
        match (&**key, value) {
            ("properties", Value::Object(more)) => {
                for (name, property) in more {
                    if !properties.iter().any(|(taken, _)| taken == name) {
                        properties.push((name.clone(), property.clone()));
                    }
                }
            }
            ("required", Value::Array(names)) => {
                required.extend(names.iter().filter_map(util::as_str).map(str::to_string));
            }
            ("allOf", Value::Array(all_of)) => {
                for member in all_of {
                    if !form_fields(member, ctx, hops - 1, properties, required, rest) {
                        return false;
                    }
                }
            }
            (key, _) if FORM_KEYS.contains(&key) => {}
            _ => {
                if !rest.iter().any(|(taken, _)| taken == key) {
                    rest.push((key.clone(), value.clone()));
                }
            }
        }
    }
    true
}

/// The `collectionFormat` of a form field from its `encoding`, which loses
/// the `style` and `explode` that it says. A field that is not an array
/// keeps `style: form`, the only style it can have, out of the encoding.
fn form_collection_format(is_array: bool, urlencoded: bool, encoding: Option<&mut Value>) -> Option<&'static str> {
    let style = encoding.as_ref().and_then(|entry| util::str_at(entry, "style")).map(str::to_string);
    let explode = match encoding.as_ref().and_then(|entry| entry.get("explode")) {
        Some(Value::Bool(explode)) => Some(*explode),
        _ => None,
    };
    // OpenAPI 3.0 ignores `style` and `explode` in a multipart form: each
    // item of an array is its own part.
    if !urlencoded {
        return is_array.then_some("multi");
    }
    let style_name = style.as_deref().unwrap_or("form");
    let explodes = explode.unwrap_or(style_name == "form");
    let format = match (is_array, style_name, explodes) {
        (false, "form", _) => None,
        (true, "form" | "spaceDelimited" | "pipeDelimited", true) => Some("multi"),
        (true, "form", false) => Some("csv"),
        (true, "spaceDelimited", false) => Some("ssv"),
        (true, "pipeDelimited", false) => Some("pipes"),
        // A style that `collectionFormat` cannot say stays in the encoding.
        _ => return is_array.then_some("multi"),
    };
    if let Some(entry) = encoding {
        util::remove(entry, "style");
        util::remove(entry, "explode");
    }
    format
}

// --- responses --------------------------------------------------------------------

/// Converts a response in place. Returns its media types, which the
/// operation collects in `produces`.
fn convert_response(response: &mut Value, pointer: &str, ctx: &mut Context) -> Vec<Box<str>> {
    if !is_object(response) {
        return Vec::new();
    }
    if response.get("$ref").is_some() {
        only_ref(response, ctx);
        // A shared response is converted in `components`. The operation
        // needs its media types still.
        let target = ctx.resolve(response);
        let content = target.as_ref().and_then(|target| target.get("content")).and_then(util::members);
        return content.map(|content| content.iter().map(|(media_type, _)| media_type.clone()).collect()).unwrap_or_default();
    }

    if ctx.move_to_extension(response, "links", "x-links", pointer) {
        ctx.warn(&child_pointer(pointer, "links"), "Swagger 2.0 has no links. They are kept as `x-links`.");
    }
    let headers_pointer = child_pointer(pointer, "headers");
    if let Some(Value::Object(headers)) = util::get_mut(response, "headers") {
        let mut ignored = Vec::new();
        for (name, mut header) in std::mem::take(headers) {
            let header_pointer = child_pointer(&headers_pointer, &name);
            // OpenAPI 3.0 ignores a response header named `Content-Type`.
            if name.eq_ignore_ascii_case("content-type") {
                ctx.warn(
                    &header_pointer,
                    "OpenAPI 3.0 ignores a response header named `Content-Type`, which `produces` says. It is kept in `x-ignored-headers`.",
                );
                ctx.moved(&header_pointer, &child_pointer(&child_pointer(pointer, "x-ignored-headers"), &name));
                ignored.push((name, header));
                continue;
            }
            convert_header(&mut header, &header_pointer, ctx);
            headers.push((name, header));
        }
        if !ignored.is_empty() {
            let mut at = response.position("headers").map_or(usize::MAX, |at| at + 1);
            // Headers that this step emptied say nothing.
            if response.get("headers").is_some_and(Value::is_empty)
                && let Some((removed_at, _)) = take(response, "headers")
            {
                at = removed_at;
            }
            insert(response, at, "x-ignored-headers", Value::Object(ignored));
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
    let chosen = choose_media_type(&content, false);
    let places = Places {
        content: content_pointer.clone(),
        schema: Some(child_pointer(pointer, "schema")),
        rest: child_pointer(pointer, "x-content"),
    };
    let split = split_content(content, chosen, &places, ctx);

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
    if ctx.move_to_extension(schema, "nullable", "x-nullable", pointer) {
        ctx.count("`nullable` as `x-nullable`");
    }
    if ctx.move_to_extension(schema, "deprecated", "x-deprecated", pointer) {
        ctx.count("`deprecated` as `x-deprecated`");
    }
    if ctx.move_to_extension(schema, "writeOnly", "x-writeOnly", pointer) {
        ctx.count("`writeOnly` as `x-writeOnly`");
    }
    for (key, extension) in [("oneOf", "x-oneOf"), ("anyOf", "x-anyOf"), ("not", "x-not")] {
        if ctx.move_to_extension(schema, key, extension, pointer) {
            ctx.warn(
                &child_pointer(pointer, key),
                format!("Swagger 2.0 has `allOf` only, and no `{key}`. It is kept as `{extension}`."),
            );
        }
    }
    convert_discriminator(schema, pointer, ctx);
    tidy_schema(schema, pointer, ctx);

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

/// The parts of one schema that Swagger 2.0 asks for in another form. It is
/// a function of its own, not inline, so that each level of the recursion
/// of `convert_schema` keeps a small frame on the stack.
#[inline(never)]
fn tidy_schema(schema: &mut Value, pointer: &str, ctx: &mut Context) {
    // JSON Schema draft 4, which Swagger 2.0 uses, asks that the values of
    // `enum` differ. A repeated value allows nothing more.
    if let Some(values) = util::get_mut(schema, "enum")
        && dedupe(values)
    {
        ctx.clean("a repeated value of `enum`");
    }
    if let Some(docs) = util::get_mut(schema, "externalDocs") {
        ctx.absolute_at(docs, "url", &child_pointer(pointer, "externalDocs"));
    }
}

/// `discriminator` is the name of a property in Swagger 2.0, and an object
/// with that name in 3.0. Swagger 2.0 asks that the schema defines the
/// property and requires it. OpenAPI 3.0 says the property must be in the
/// payload, so a property that the schema defines becomes required. A
/// discriminator next to `oneOf` names a property of the alternatives, not
/// of the schema: it is kept as `x-discriminator`.
fn convert_discriminator(schema: &mut Value, pointer: &str, ctx: &mut Context) {
    let Some(name) = schema.get("discriminator").and_then(|discriminator| discriminator.get("propertyName")).cloned() else {
        return;
    };
    let Value::String(property) = &name else {
        return;
    };
    let property = property.to_string();
    let defined = schema.get("properties").is_some_and(|properties| properties.get(&property).is_some());
    let discriminator_pointer = child_pointer(pointer, "discriminator");
    if !defined {
        if ctx.move_to_extension(schema, "discriminator", "x-discriminator", pointer) {
            ctx.warn(
                &discriminator_pointer,
                format!(
                    "Swagger 2.0 asks that the schema defines the discriminator property `{property}`, and this one does not. \
                     The discriminator is kept as `x-discriminator`."
                ),
            );
        }
        return;
    }
    let required_names = match schema.get("required") {
        Some(Value::Array(names)) => Some(names.iter().any(|required| util::as_str(required) == Some(&property))),
        None => Some(false),
        // A `required` of the wrong type stays as it is.
        Some(_) => None,
    };
    if required_names == Some(false) {
        match util::get_mut(schema, "required") {
            Some(Value::Array(names)) => names.push(util::string(&property)),
            _ => push(schema, "required", Value::Array(vec![util::string(&property)])),
        }
        ctx.info(
            &discriminator_pointer,
            format!("Swagger 2.0 asks that the discriminator property is required. `{property}` is now in `required`."),
        );
    }
    // Members other than `propertyName` and `mapping`, such as extensions,
    // have no place in 2.0. The whole Discriminator Object then stays as
    // `x-discriminator`, next to the name.
    let has_other_members = schema
        .get("discriminator")
        .and_then(util::members)
        .is_some_and(|members| members.iter().any(|(key, _)| !["propertyName", "mapping"].contains(&&**key)));
    if has_other_members {
        if ctx.move_to_extension(schema, "discriminator", "x-discriminator", pointer) {
            let at = util::members(schema)
                .and_then(|members| members.iter().position(|(key, _)| &**key == "x-discriminator"))
                .unwrap_or(usize::MAX);
            insert(schema, at, "discriminator", name);
            ctx.warn(
                &discriminator_pointer,
                "The discriminator of Swagger 2.0 is only the name of a property, and this Discriminator Object has other members. \
                 All of it is kept as `x-discriminator`.",
            );
        }
        return;
    }
    let Some((at, mut discriminator)) = take(schema, "discriminator") else {
        return;
    };
    let at = insert(schema, at, "discriminator", name);
    let Some(mapping) = util::remove(&mut discriminator, "mapping") else {
        return;
    };
    // `rewrite_refs` gives the values, which are references, their new text.
    insert(schema, at, "x-discriminator-mapping", mapping);
    ctx.warn(
        &child_pointer(pointer, "discriminator"),
        "The discriminator of Swagger 2.0 is only the name of a property. The mapping is kept as `x-discriminator-mapping`.",
    );
}

// --- references -------------------------------------------------------------------

/// The keys whose members have names that the author chose. A member with
/// a name such as `example` or `default` is not a keyword there.
const NAME_MAPS: [&str; 19] = [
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
    "x-ignored-headers",
];

/// The keys that hold data of the API, not parts of the description. A
/// `$ref` in there is data too.
const DATA_KEYS: [&str; 7] = ["example", "examples", "x-examples", "default", "enum", "x-example", "value"];

/// What the walk of `rewrite_refs` is in.
#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Plain,
    /// An object whose members have names that the author chose.
    Names,
    /// The `responses` of an operation or of the document.
    Responses,
    /// A response, whose `examples` (of Swagger 2.0) are values by media type.
    Response,
}

/// Gives each `$ref` to a place that moved its new text. A `$ref` to a
/// schema that is no longer a schema gets a copy of it, once: the copy can
/// have such a `$ref` again, which then stays (`copies` is false).
fn rewrite_refs(value: &mut Value, kind: Kind, ctx: &mut Context, depth: usize, copies: bool) {
    if depth > DEPTH_LIMIT {
        return;
    }
    if kind != Kind::Names
        && let Some(reference) = util::str_at(value, "$ref")
    {
        match ctx.rewrite_ref(reference) {
            Rewrite::Same => {}
            Rewrite::To(new) => util::set(value, "$ref", util::string(&new)),
            Rewrite::Copy => {
                if copies && let Some(copy) = ctx.converted_copy(reference) {
                    *value = copy;
                    rewrite_refs(value, kind, ctx, depth + 1, false);
                    return;
                }
            }
        }
    }
    // The `x-examples` of a body parameter are values by media type that
    // this step made. Elsewhere they are the named Example Objects of 3.0.
    let is_body = util::str_at(value, "in") == Some("body");
    let Value::Object(members) = value else {
        if let Value::Array(items) = value {
            for item in items {
                rewrite_refs(item, Kind::Plain, ctx, depth + 1, copies);
            }
        }
        return;
    };
    for (key, child) in members.iter_mut() {
        let child_kind = match kind {
            Kind::Names => Kind::Plain,
            Kind::Responses => Kind::Response,
            Kind::Plain | Kind::Response => match &**key {
                "$ref" => continue,
                "examples" if kind == Kind::Response => continue,
                "x-examples" if is_body => continue,
                // Each example is a value, or a reference to an example.
                "examples" | "x-examples" => {
                    for (_, example) in util::members_mut(child).into_iter().flatten() {
                        rewrite_ref_of(example, ctx);
                    }
                    continue;
                }
                // The values of a mapping are references, but not under a
                // `$ref` key.
                "x-discriminator-mapping" => {
                    rewrite_mapping(child, ctx);
                    continue;
                }
                "x-discriminator" => {
                    if let Some(mapping) = util::get_mut(child, "mapping") {
                        rewrite_mapping(mapping, ctx);
                    }
                    continue;
                }
                key if DATA_KEYS.contains(&key) => continue,
                "responses" => Kind::Responses,
                key if NAME_MAPS.contains(&key) => Kind::Names,
                _ => Kind::Plain,
            },
        };
        rewrite_refs(child, child_kind, ctx, depth + 1, copies);
    }
}

/// Gives the `$ref` of `value` its new text, with no copy.
fn rewrite_ref_of(value: &mut Value, ctx: &Context) {
    if let Some(Value::String(reference)) = util::get_mut(value, "$ref")
        && let Rewrite::To(new) = ctx.rewrite_ref(reference)
    {
        *reference = new.into();
    }
}

fn rewrite_mapping(mapping: &mut Value, ctx: &Context) {
    for (_, target) in util::members_mut(mapping).into_iter().flatten() {
        if let Some(Rewrite::To(new)) = util::as_str(target).map(|reference| ctx.rewrite_ref(reference)) {
            *target = util::string(&new);
        }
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
            relative: false,
        };
        let relative = |base_path: Option<&str>| ServerUrl { relative: true, ..url(None, None, base_path) };
        assert_eq!(parse_url("HTTPS://a.com"), url(Some("https"), Some("a.com"), None));
        assert_eq!(parse_url("//a.com/b/c?d=1#e"), url(None, Some("a.com"), Some("/b/c")));
        assert_eq!(parse_url("/a/./b/../c/"), url(None, None, Some("/a/c")));
        assert_eq!(parse_url("v2"), relative(Some("/v2")));
        assert_eq!(parse_url("./v1"), relative(Some("/v1")));
        assert_eq!(parse_url("."), relative(None));
        assert_eq!(parse_url(""), url(None, None, None));
    }

    #[test]
    fn makes_a_relative_url_absolute() {
        assert_eq!(absolute_url("/token", "https://a.com/v1").as_deref(), Some("https://a.com/token"));
        assert_eq!(absolute_url("token", "https://a.com/v1/").as_deref(), Some("https://a.com/v1/token"));
        assert_eq!(absolute_url("token", "https://a.com/v1").as_deref(), Some("https://a.com/token"));
        assert_eq!(absolute_url("//b.com/t", "https://a.com").as_deref(), Some("https://b.com/t"));
        assert_eq!(absolute_url("https://b.com/t", "https://a.com"), None);
        assert_eq!(absolute_url("../token", "https://a.com/v1/").as_deref(), Some("https://a.com/token"));
        assert_eq!(absolute_url("./a/../b/.", "https://a.com/v1/").as_deref(), Some("https://a.com/v1/b/"));
        assert_eq!(absolute_url("/x/../y?z=1", "https://a.com").as_deref(), Some("https://a.com/y?z=1"));
        assert_eq!(absolute_url("?z=1", "https://a.com/v1").as_deref(), Some("https://a.com/v1?z=1"));
        assert_eq!(absolute_url("mailto:a@a.com", "https://a.com"), None);
        assert_eq!(url_path("https://u:p@a.com/v1/?x#y"), "/v1/");
    }

    #[test]
    fn checks_a_host() {
        assert!(is_host("a.com"));
        assert!(is_host("a.com:8080"));
        assert!(!is_host("{tenant}.a.com"));
        assert!(!is_host("a.com:x"));
        assert!(!is_host("a b"));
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
            r##""paths":{},"components":{"schemas":{"A":{"type":"object","discriminator":{"propertyName":"kind"},"properties":{"kind":{"type":"string"}},"required":["kind"]},"B":{"discriminator":{"propertyName":"kind","mapping":{"dog":"#/components/schemas/Dog","cat":"Cat"}},"type":"object","properties":{"kind":{"type":"string"}},"required":["kind"]}}}"##,
            r##""paths":{},"definitions":{"A":{"type":"object","discriminator":"kind","properties":{"kind":{"type":"string"}},"required":["kind"]},"B":{"discriminator":"kind","x-discriminator-mapping":{"dog":"#/definitions/Dog","cat":"Cat"},"type":"object","properties":{"kind":{"type":"string"}},"required":["kind"]}}"##,
        );
        assert_eq!(warnings(&notes), ["#/components/schemas/B/discriminator"]);
    }

    #[test]
    fn a_discriminator_with_other_members_is_kept_whole_as_x_discriminator() {
        let notes = check(
            r##""paths":{},"components":{"schemas":{"A":{"type":"object","properties":{"kind":{"type":"string"}},"required":["kind"],"discriminator":{"propertyName":"kind","mapping":{"dog":"#/components/schemas/Dog"},"x-foo":1}}}}"##,
            r##""paths":{},"definitions":{"A":{"type":"object","properties":{"kind":{"type":"string"}},"required":["kind"],"discriminator":"kind","x-discriminator":{"propertyName":"kind","mapping":{"dog":"#/definitions/Dog"},"x-foo":1}}}"##,
        );
        assert_eq!(warnings(&notes), ["#/components/schemas/A/discriminator"]);
    }

    #[test]
    fn a_discriminator_property_that_the_schema_defines_becomes_required() {
        let notes = check(
            r#""paths":{},"components":{"schemas":{"Pet":{"type":"object","discriminator":{"propertyName":"kind"},"properties":{"kind":{"type":"string"}}}}}"#,
            r#""paths":{},"definitions":{"Pet":{"type":"object","discriminator":"kind","properties":{"kind":{"type":"string"}},"required":["kind"]}}"#,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
        assert_eq!(notes.len(), 1);
    }

    #[test]
    fn a_discriminator_next_to_one_of_is_kept_as_x_discriminator() {
        let notes = check(
            r##""paths":{},"components":{"schemas":{"Pet":{"oneOf":[{"$ref":"#/components/schemas/Cat"}],"discriminator":{"propertyName":"kind","mapping":{"cat":"#/components/schemas/Cat"}}},"Cat":{"type":"object","required":["kind"],"properties":{"kind":{"type":"string"}}}}}"##,
            r##""paths":{},"definitions":{"Pet":{"x-oneOf":[{"$ref":"#/definitions/Cat"}],"x-discriminator":{"propertyName":"kind","mapping":{"cat":"#/definitions/Cat"}}},"Cat":{"type":"object","required":["kind"],"properties":{"kind":{"type":"string"}}}}"##,
        );
        assert_eq!(warnings(&notes), ["#/components/schemas/Pet/oneOf", "#/components/schemas/Pet/discriminator"]);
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
        // Both styles with `explode: true` repeat the name, as `multi` does.
        assert_eq!(parameter("query", r#","style":"spaceDelimited","explode":true"#).as_deref(), Some("multi"));
        assert_eq!(parameter("query", r#","style":"pipeDelimited","explode":true"#).as_deref(), Some("multi"));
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
            r#""security":[{"key":[]},{"key":[]}],"x-security":[{"oidc":["a"]},{"oidc":[],"key":[]},{"key":[]}],"paths":{"/a":{"get":{"security":[],"x-security":[{"digest":[]}],"responses":{}},"put":{"security":[{"key":[]}],"responses":{}}}},"securityDefinitions":{"key":{"type":"apiKey","name":"k","in":"query"}},"x-components":{"securitySchemes":{"oidc":{"type":"openIdConnect","openIdConnectUrl":"https://a/.well-known"},"digest":{"type":"http","scheme":"digest"},"cookie":{"type":"apiKey","name":"sid","in":"cookie"}}}"#,
        );
        assert_eq!(
            warnings(&notes),
            [
                "#/components/securitySchemes/oidc",
                "#/components/securitySchemes/digest",
                "#/components/securitySchemes/cookie",
                "#/paths/~1a/get/security",
                "#/paths/~1a/get/security",
                "#/security"
            ]
        );
    }

    #[test]
    fn an_operation_whose_requirements_are_all_dropped_does_not_take_those_of_the_document() {
        let notes = check(
            r#""security":[{"key":[]}],"paths":{"/a":{"get":{"security":[{"oidc":[]}],"responses":{"200":{"description":"ok"}}}}},"components":{"securitySchemes":{"key":{"type":"apiKey","name":"k","in":"header"},"oidc":{"type":"openIdConnect","openIdConnectUrl":"https://a/x"}}}"#,
            r#""security":[{"key":[]}],"paths":{"/a":{"get":{"security":[],"x-security":[{"oidc":[]}],"responses":{"200":{"description":"ok"}}}}},"securityDefinitions":{"key":{"type":"apiKey","name":"k","in":"header"}},"x-components":{"securitySchemes":{"oidc":{"type":"openIdConnect","openIdConnectUrl":"https://a/x"}}}"#,
        );
        assert_eq!(
            warnings(&notes),
            ["#/components/securitySchemes/oidc", "#/paths/~1a/get/security", "#/paths/~1a/get/security"]
        );
        assert!(notes[1].message.contains("`security: []`"), "{}", notes[1].message);
    }

    #[test]
    fn a_requirement_names_each_definition_of_a_split_oauth2_scheme() {
        check(
            r#""security":[{"o":["r"],"k":[]}],"paths":{},"components":{"securitySchemes":{"k":{"type":"apiKey","name":"k","in":"header"},"o":{"type":"oauth2","flows":{"implicit":{"authorizationUrl":"https://a/auth","scopes":{"r":"R"}},"password":{"tokenUrl":"https://a/token","scopes":{"r":"R"}}}}}}"#,
            r#""security":[{"o":["r"],"k":[]},{"o_password":["r"],"k":[]}],"paths":{},"securityDefinitions":{"k":{"type":"apiKey","name":"k","in":"header"},"o":{"type":"oauth2","flow":"implicit","authorizationUrl":"https://a/auth","scopes":{"r":"R"}},"o_password":{"type":"oauth2","flow":"password","tokenUrl":"https://a/token","scopes":{"r":"R"}}}"#,
        );
    }

    #[test]
    fn a_security_scheme_that_is_a_reference_gets_a_copy() {
        let notes = check(
            r##""paths":{},"components":{"securitySchemes":{"a":{"$ref":"#/components/securitySchemes/b"},"b":{"type":"apiKey","name":"k","in":"header"}}}"##,
            r#""paths":{},"securityDefinitions":{"a":{"type":"apiKey","name":"k","in":"header"},"b":{"type":"apiKey","name":"k","in":"header"}}"#,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn a_relative_oauth2_url_is_resolved_against_the_first_server() {
        let notes = check(
            r#""servers":[{"url":"https://api.example.com/v1"}],"paths":{},"components":{"securitySchemes":{"o":{"type":"oauth2","flows":{"clientCredentials":{"tokenUrl":"/token","scopes":{}}}}}}"#,
            r#""host":"api.example.com","basePath":"/v1","schemes":["https"],"paths":{},"securityDefinitions":{"o":{"type":"oauth2","flow":"application","tokenUrl":"https://api.example.com/token","scopes":{}}}"#,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
        let notes = check(
            r#""paths":{},"components":{"securitySchemes":{"o":{"type":"oauth2","flows":{"clientCredentials":{"tokenUrl":"/token","scopes":{}}}}}}"#,
            r#""paths":{},"securityDefinitions":{"o":{"type":"oauth2","flow":"application","tokenUrl":"/token","scopes":{}}}"#,
        );
        assert_eq!(warnings(&notes), ["#/components/securitySchemes/o/flows/clientCredentials/tokenUrl"]);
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
            r##""paths":{"/a":{"get":{"x-cookie-parameters":[{"$ref":"#/x-cookie-parameters/Alias"}],"responses":{}}}},"x-cookie-parameters":{"Alias":{"$ref":"#/x-cookie-parameters/Cookie"},"Cookie":{"name":"c","in":"cookie","schema":{"type":"string"}}}"##,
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
        assert_eq!(warnings(&notes), ["#/components/securitySchemes/o", "#/security", "#/security"]);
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

    #[test]
    fn a_range_of_status_codes_is_kept_as_an_extension() {
        let notes = check(
            r#""paths":{"/a":{"get":{"responses":{"200":{"description":"ok"},"4XX":{"description":"err"}}}}}"#,
            r#""paths":{"/a":{"get":{"responses":{"200":{"description":"ok"},"x-4XX":{"description":"err"}}}}}"#,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/get/responses/4XX"]);
        // With no other response, the first range is `default`.
        let notes = check(
            r#""paths":{"/a":{"get":{"responses":{"2XX":{"description":"ok"},"4XX":{"description":"err"}}}}}"#,
            r#""paths":{"/a":{"get":{"responses":{"default":{"description":"ok"},"x-4XX":{"description":"err"}}}}}"#,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/get/responses/2XX", "#/paths/~1a/get/responses/4XX"]);
    }

    #[test]
    fn the_media_type_with_a_schema_gives_the_schema() {
        let notes = check(
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"ok","content":{"text/plain":{},"application/json":{"schema":{"type":"object"}}}}}},"post":{"requestBody":{"content":{"application/json":{},"application/xml":{"schema":{"$ref":"#/components/schemas/P"}}}},"responses":{"200":{"description":"ok"}}}}},"components":{"schemas":{"P":{"type":"object"}}}"##,
            r##""paths":{"/a":{"get":{"produces":["text/plain","application/json"],"responses":{"200":{"description":"ok","schema":{"type":"object"}}}},"post":{"consumes":["application/json","application/xml"],"parameters":[{"name":"body","in":"body","schema":{"$ref":"#/definitions/P"}}],"responses":{"200":{"description":"ok"}}}}},"definitions":{"P":{"type":"object"}}"##,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn a_ref_in_the_example_of_a_media_type_is_data_and_stays() {
        check(
            r##""paths":{"/a":{"post":{"requestBody":{"content":{"application/json":{"schema":{"type":"object"},"example":{"$ref":"#/components/schemas/A"}}}},"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"type":"object"},"example":{"$ref":"#/components/schemas/A"}}}}}}}}"##,
            r##""paths":{"/a":{"post":{"consumes":["application/json"],"parameters":[{"name":"body","in":"body","schema":{"type":"object"},"x-examples":{"application/json":{"$ref":"#/components/schemas/A"}}}],"produces":["application/json"],"responses":{"200":{"description":"ok","schema":{"type":"object"},"examples":{"application/json":{"$ref":"#/components/schemas/A"}}}}}}}"##,
        );
    }

    #[test]
    fn the_encoding_of_a_form_gives_the_collection_format() {
        let field = |media_type: &str, encoding: &str| {
            let source = format!(
                r#"{{"openapi":"3.0.3","paths":{{"/a":{{"post":{{"requestBody":{{"content":{{"{media_type}":{{"schema":{{"type":"object","properties":{{"ids":{{"type":"array","items":{{"type":"integer"}}}}}}}}{encoding}}}}}}},"responses":{{}}}}}}}}}}"#
            );
            let (out, notes) = run(&source);
            let out = parse(&out);
            let operation = out.get("paths").and_then(|paths| paths.get("/a")).and_then(|item| item.get("post")).cloned();
            let operation = operation.unwrap_or(Value::Null);
            assert_eq!(operation.get("x-requestBody"), None, "{}", operation.to_json(0));
            assert_eq!(warnings(&notes), Vec::<&str>::new());
            let field = operation.get("parameters").and_then(|parameters| parameters.child(0)).cloned();
            field.and_then(|field| util::str_at(&field, "collectionFormat").map(str::to_string))
        };
        let form = "application/x-www-form-urlencoded";
        assert_eq!(field(form, "").as_deref(), Some("multi"));
        assert_eq!(field(form, r#","encoding":{"ids":{"style":"form","explode":false}}"#).as_deref(), Some("csv"));
        assert_eq!(field(form, r#","encoding":{"ids":{"explode":false}}"#).as_deref(), Some("csv"));
        assert_eq!(field(form, r#","encoding":{"ids":{"style":"spaceDelimited"}}"#).as_deref(), Some("ssv"));
        assert_eq!(field(form, r#","encoding":{"ids":{"style":"pipeDelimited","explode":false}}"#).as_deref(), Some("pipes"));
        assert_eq!(field(form, r#","encoding":{"ids":{"style":"pipeDelimited","explode":true}}"#).as_deref(), Some("multi"));
        // A multipart form ignores `style`.
        let (out, notes) = run(
            r#"{"openapi":"3.0.3","paths":{"/a":{"post":{"requestBody":{"content":{"multipart/form-data":{"schema":{"type":"object","properties":{"ids":{"type":"array","items":{"type":"integer"}}}},"encoding":{"ids":{"style":"form","explode":false}}}}},"responses":{}}}}}"#,
        );
        assert!(out.contains(r#""collectionFormat":"multi""#), "{out}");
        assert_eq!(warnings(&notes), ["#/paths/~1a/post/requestBody/content"]);
    }

    #[test]
    fn a_required_field_of_an_optional_form_gets_a_warning() {
        let notes = check(
            r#""paths":{"/a":{"post":{"requestBody":{"content":{"application/x-www-form-urlencoded":{"schema":{"type":"object","required":["a"],"properties":{"a":{"type":"string"}}}}}},"responses":{}}}}"#,
            r#""paths":{"/a":{"post":{"consumes":["application/x-www-form-urlencoded"],"parameters":[{"name":"a","in":"formData","required":true,"type":"string"}],"responses":{}}}}"#,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/post/requestBody"]);
        // A required body keeps `required` in `x-requestBody`, with no warning.
        let notes = check(
            r#""paths":{"/a":{"post":{"requestBody":{"required":true,"content":{"application/x-www-form-urlencoded":{"schema":{"type":"object","required":["a"],"properties":{"a":{"type":"string"}}}}}},"responses":{}}}}"#,
            r#""paths":{"/a":{"post":{"consumes":["application/x-www-form-urlencoded"],"x-requestBody":{"required":true},"parameters":[{"name":"a","in":"formData","required":true,"type":"string"}],"responses":{}}}}"#,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
    }

    #[test]
    fn a_read_only_property_is_not_a_form_parameter() {
        let notes = check(
            r#""paths":{"/a":{"post":{"requestBody":{"content":{"multipart/form-data":{"schema":{"type":"object","properties":{"id":{"type":"string","readOnly":true},"n":{"type":"string"}}}}}},"responses":{}}}}"#,
            r#""paths":{"/a":{"post":{"consumes":["multipart/form-data"],"parameters":[{"name":"n","in":"formData","type":"string"}],"responses":{}}}}"#,
        );
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].pointer, "#/paths/~1a/post/requestBody/content/multipart~1form-data/schema/properties/id");
    }

    #[test]
    fn a_form_made_of_all_of_gives_form_parameters() {
        let notes = check(
            r##""paths":{"/a":{"post":{"requestBody":{"content":{"application/x-www-form-urlencoded":{"schema":{"allOf":[{"$ref":"#/components/schemas/A"},{"type":"object","required":["b"],"properties":{"b":{"type":"integer"}}}]}}}},"responses":{}}}},"components":{"schemas":{"A":{"type":"object","properties":{"a":{"type":"string"}}}}}"##,
            r##""paths":{"/a":{"post":{"consumes":["application/x-www-form-urlencoded"],"parameters":[{"name":"a","in":"formData","type":"string"},{"name":"b","in":"formData","required":true,"type":"integer"}],"responses":{}}}},"definitions":{"A":{"type":"object","properties":{"a":{"type":"string"}}}}"##,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1a/post/requestBody"]);
        // `oneOf` has no set of form parameters.
        let notes = check(
            r#""paths":{"/a":{"post":{"requestBody":{"content":{"application/x-www-form-urlencoded":{"schema":{"oneOf":[{"type":"object","properties":{"a":{"type":"string"}}}]}}}},"responses":{}}}}"#,
            r#""paths":{"/a":{"post":{"consumes":["application/x-www-form-urlencoded"],"parameters":[{"name":"body","in":"body","schema":{"x-oneOf":[{"type":"object","properties":{"a":{"type":"string"}}}]}}],"responses":{}}}}"#,
        );
        assert_eq!(warnings(&notes).len(), 2);
    }

    #[test]
    fn a_host_that_swagger_does_not_allow_is_left_out() {
        let notes = check(
            r#""servers":[{"url":"https://{tenant}.example.com/v1"}],"paths":{}"#,
            r#""basePath":"/v1","schemes":["https"],"x-servers":[{"url":"https://{tenant}.example.com/v1"}],"paths":{}"#,
        );
        assert_eq!(warnings(&notes), ["#/servers/0/url", "#/servers"]);
        let notes = check(
            r#""servers":[{"url":"https://user:pw@a.com/v1"}],"paths":{}"#,
            r#""host":"a.com","basePath":"/v1","schemes":["https"],"x-servers":[{"url":"https://user:pw@a.com/v1"}],"paths":{}"#,
        );
        assert_eq!(warnings(&notes), ["#/servers/0/url", "#/servers"]);
    }

    #[test]
    fn a_url_relative_to_the_document_has_no_dot_segments() {
        let notes = check(r#""servers":[{"url":"."}],"paths":{}"#, r#""x-servers":[{"url":"."}],"paths":{}"#);
        assert_eq!(warnings(&notes), ["#/servers/0/url", "#/servers"]);
        check(r#""servers":[{"url":"./v1"}],"paths":{}"#, r#""basePath":"/v1","x-servers":[{"url":"./v1"}],"paths":{}"#);
    }

    #[test]
    fn a_header_that_openapi_ignores_is_kept_as_an_extension() {
        let notes = check(
            r##""paths":{"/a":{"get":{"parameters":[{"name":"Accept","in":"header","schema":{"type":"string"}},{"$ref":"#/components/parameters/Auth"},{"name":"q","in":"query","schema":{"type":"string"}}],"responses":{"200":{"description":"ok","headers":{"Content-Type":{"schema":{"type":"string"}}}}}}}},"components":{"parameters":{"Auth":{"name":"Authorization","in":"header","schema":{"type":"string"}}}}"##,
            r##""paths":{"/a":{"get":{"parameters":[{"name":"q","in":"query","type":"string"}],"x-ignored-parameters":[{"name":"Accept","in":"header","schema":{"type":"string"}},{"$ref":"#/parameters/Auth"}],"responses":{"200":{"description":"ok","x-ignored-headers":{"Content-Type":{"schema":{"type":"string"}}}}}}}},"parameters":{"Auth":{"name":"Authorization","in":"header","type":"string"}}"##,
        );
        assert_eq!(
            warnings(&notes),
            [
                "#/paths/~1a/get/parameters/0",
                "#/paths/~1a/get/parameters/1",
                "#/paths/~1a/get/responses/200/headers/Content-Type"
            ]
        );
    }

    #[test]
    fn all_of_with_one_simple_member_is_a_simple_schema() {
        let notes = check(
            r##""paths":{"/a":{"get":{"parameters":[{"name":"s","in":"query","schema":{"allOf":[{"$ref":"#/components/schemas/S"}],"description":"d","default":"a"}}],"responses":{}}}},"components":{"schemas":{"S":{"type":"string","enum":["a","b"]}}}"##,
            r##""paths":{"/a":{"get":{"parameters":[{"name":"s","in":"query","description":"d","type":"string","enum":["a","b"],"default":"a"}],"responses":{}}}},"definitions":{"S":{"type":"string","enum":["a","b"]}}"##,
        );
        assert_eq!(notes, Vec::new());
    }

    #[test]
    fn allow_empty_value_outside_a_query_is_an_extension() {
        let notes = check(
            r#""paths":{"/a/{id}":{"get":{"parameters":[{"name":"id","in":"path","required":true,"allowEmptyValue":false,"schema":{"type":"string"}},{"name":"q","in":"query","allowEmptyValue":true,"schema":{"type":"string"}}],"responses":{}}}}"#,
            r#""paths":{"/a/{id}":{"get":{"parameters":[{"name":"id","in":"path","required":true,"x-allowEmptyValue":false,"type":"string"},{"name":"q","in":"query","allowEmptyValue":true,"type":"string"}],"responses":{}}}}"#,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
    }

    #[test]
    fn a_ref_into_a_place_that_moved_follows_it() {
        let notes = check(
            r##""paths":{"/a":{"get":{"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"type":"object"}}}}}}},"/b":{"get":{"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/paths/~1a/get/responses/200/content/application~1json/schema"}}}},"4XX":{"description":"e","content":{"application/json":{"schema":{"$ref":"#/components/responses/Ok/content/application~1json/schema"}}}}}},"post":{"requestBody":{"content":{"application/json":{"schema":{"$ref":"#/paths/~1b/get/responses/4XX/content/application~1json/schema"}}}},"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/paths/~1b/post/requestBody/content/application~1json/schema"}}}}}}}},"components":{"responses":{"Ok":{"description":"ok","content":{"application/json":{"schema":{"type":"string"}}}}}}"##,
            r##""paths":{"/a":{"get":{"produces":["application/json"],"responses":{"200":{"description":"ok","schema":{"type":"object"}}}}},"/b":{"get":{"produces":["application/json"],"responses":{"200":{"description":"ok","schema":{"$ref":"#/paths/~1a/get/responses/200/schema"}},"x-4XX":{"description":"e","schema":{"$ref":"#/responses/Ok/schema"}}}},"post":{"consumes":["application/json"],"parameters":[{"name":"body","in":"body","schema":{"$ref":"#/paths/~1b/get/responses/x-4XX/schema"}}],"produces":["application/json"],"responses":{"200":{"description":"ok","schema":{"$ref":"#/paths/~1b/post/parameters/0/schema"}}}}}},"responses":{"Ok":{"description":"ok","schema":{"type":"string"}}}"##,
        );
        assert_eq!(warnings(&notes), ["#/paths/~1b/get/responses/4XX"]);
    }

    #[test]
    fn a_ref_to_the_schema_of_a_parameter_or_a_header_gets_a_copy() {
        check(
            r##""paths":{"/a/{id}":{"parameters":[{"name":"id","in":"path","required":true,"schema":{"type":"string","format":"uuid","nullable":true}}],"get":{"parameters":[{"name":"q","in":"query","schema":{"$ref":"#/paths/~1a~1%7Bid%7D/parameters/0/schema"}}],"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/paths/~1a~1%7Bid%7D/parameters/0/schema"}}}}}}}},"components":{"responses":{"Ok":{"description":"ok","headers":{"X-T":{"schema":{"type":"string","format":"uuid"}}}},"NotFound":{"description":"nf","headers":{"X-T":{"schema":{"$ref":"#/components/responses/Ok/headers/X-T/schema"}}}}}}"##,
            r##""paths":{"/a/{id}":{"parameters":[{"name":"id","in":"path","required":true,"type":"string","format":"uuid","x-nullable":true}],"get":{"parameters":[{"name":"q","in":"query","type":"string","format":"uuid","x-nullable":true}],"produces":["application/json"],"responses":{"200":{"description":"ok","schema":{"type":"string","format":"uuid","x-nullable":true}}}}}},"responses":{"Ok":{"description":"ok","headers":{"X-T":{"type":"string","format":"uuid"}}},"NotFound":{"description":"nf","headers":{"X-T":{"type":"string","format":"uuid"}}}}"##,
        );
    }

    #[test]
    fn a_ref_into_a_request_body_that_an_operation_uses_keeps_it() {
        check(
            r##""paths":{"/a":{"post":{"requestBody":{"$ref":"#/components/requestBodies/B"},"responses":{}}}},"components":{"requestBodies":{"B":{"content":{"application/json":{"schema":{"type":"object","properties":{"z":{"type":"string"}}}}}}},"schemas":{"S":{"$ref":"#/components/requestBodies/B/content/application~1json/schema/properties/z"}}}"##,
            r##""paths":{"/a":{"post":{"consumes":["application/json"],"parameters":[{"name":"body","in":"body","schema":{"type":"object","properties":{"z":{"type":"string"}}}}],"responses":{}}}},"definitions":{"S":{"$ref":"#/x-components/requestBodies/B/content/application~1json/schema/properties/z"}},"x-components":{"requestBodies":{"B":{"content":{"application/json":{"schema":{"type":"object","properties":{"z":{"type":"string"}}}}}}}}"##,
        );
    }

    #[test]
    fn a_ref_into_a_request_body_through_the_ref_of_an_operation_keeps_it() {
        let notes = check(
            r##""paths":{"/a":{"post":{"requestBody":{"$ref":"#/components/requestBodies/RB"},"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/paths/~1a/post/requestBody/content/application~1json/schema"}}}}}}}},"components":{"requestBodies":{"RB":{"content":{"application/json":{"schema":{"type":"string"}}}}}}"##,
            r##""paths":{"/a":{"post":{"consumes":["application/json"],"parameters":[{"name":"body","in":"body","schema":{"type":"string"}}],"produces":["application/json"],"responses":{"200":{"description":"ok","schema":{"$ref":"#/x-components/requestBodies/RB/content/application~1json/schema"}}}}}},"x-components":{"requestBodies":{"RB":{"content":{"application/json":{"schema":{"type":"string"}}}}}}"##,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
    }

    #[test]
    fn a_ref_into_a_request_body_through_two_refs_keeps_it() {
        check(
            r##""paths":{"/a":{"post":{"requestBody":{"$ref":"#/components/requestBodies/RB"},"responses":{}}},"/alias":{"$ref":"#/paths/~1a"}},"components":{"requestBodies":{"RB":{"content":{"application/json":{"schema":{"type":"string"}}}}},"schemas":{"S":{"$ref":"#/paths/~1alias/post/requestBody/content/application~1json/schema"}}}"##,
            r##""paths":{"/a":{"post":{"consumes":["application/json"],"parameters":[{"name":"body","in":"body","schema":{"type":"string"}}],"responses":{}}},"/alias":{"$ref":"#/paths/~1a"}},"definitions":{"S":{"$ref":"#/x-components/requestBodies/RB/content/application~1json/schema"}},"x-components":{"requestBodies":{"RB":{"content":{"application/json":{"schema":{"type":"string"}}}}}}"##,
        );
    }

    #[test]
    fn only_refs_that_can_lead_into_a_request_body_get_a_walk() {
        let source = parse(
            r##"{"paths":{"/a":{"post":{"requestBody":{"$ref":"#/components/requestBodies/RB"},"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"$ref":"#/paths/~1a/post/requestBody/content/application~1json/schema"}}}}}}},"/alias":{"$ref":"#/paths/~1a"}},"components":{"requestBodies":{"RB":{"content":{"application/json":{"schema":{"$ref":"#/components/schemas/A"}}}}},"schemas":{"A":{"properties":{"b":{"$ref":"#/components/schemas/B"},"c":{"$ref":"#/paths/~1alias/post/requestBody"}}},"B":{"type":"string"}}}}"##,
        );
        let holders = ref_holders(&source);
        let mut walked: Vec<&str> = refs_to_walk(&holders).into_iter().map(|index| holders[index].1).collect();
        walked.sort_unstable();
        assert_eq!(walked, vec!["#/components/requestBodies/RB", "#/paths/~1a/post/requestBody/content/application~1json/schema", "#/paths/~1alias/post/requestBody"]);
    }

    #[test]
    fn many_operations_that_use_a_request_body_convert_fast() {
        // Each operation that uses the request body leads to it. In release,
        // 40,000 of them with 20,000 schemas took about 7 seconds of CPU time
        // when each `$ref` was compared with each of those operations. The
        // limit is loose, so that a busy machine does not fail the test.
        let count = if cfg!(debug_assertions) { 1_000 } else { 20_000 };
        let operations = 2 * count;
        let schemas: Vec<String> = (0..count)
            .map(|at| {
                let properties: Vec<String> =
                    (0..5).map(|k| format!(r##""p{k}":{{"$ref":"#/components/schemas/S{}"}}"##, (at * 7 + k) % count)).collect();
                format!(r#""S{at}":{{"type":"object","properties":{{{}}}}}"#, properties.join(","))
            })
            .collect();
        let paths: Vec<String> = (0..operations)
            .map(|at| format!(r##""/o{at}":{{"post":{{"requestBody":{{"$ref":"#/components/requestBodies/RB"}},"responses":{{}}}}}}"##))
            .collect();
        let source = format!(
            r##"{{"openapi":"3.0.3","paths":{{{}}},"components":{{"requestBodies":{{"RB":{{"content":{{"application/json":{{"schema":{{"$ref":"#/components/schemas/S0"}}}}}}}}}},"schemas":{{{},"T":{{"$ref":"#/paths/~1o1/post/requestBody/content/application~1json/schema"}}}}}}}}"##,
            paths.join(","),
            schemas.join(",")
        );
        let started = std::time::Instant::now();
        let (out, _) = run(&source);
        let elapsed = started.elapsed();
        assert!(out.contains(r##""p0":{"$ref":"#/definitions/S0"}"##));
        assert!(out.contains(r##""T":{"$ref":"#/x-components/requestBodies/RB/content/application~1json/schema"}"##));
        if !cfg!(debug_assertions) {
            assert!(elapsed < std::time::Duration::from_secs(5), "the step took {elapsed:?}");
        }
    }

    #[test]
    fn many_schemas_that_refer_to_each_other_convert_fast() {
        // A walk of each `$ref` costs time for each schema. In release, the
        // step with 20,000 schemas took 13 seconds before it walked only the
        // references that need it. The limit is loose, so that a busy
        // machine does not fail the test.
        let count = if cfg!(debug_assertions) { 2_000 } else { 20_000 };
        let schemas: Vec<String> = (0..count)
            .map(|at| {
                let properties: Vec<String> =
                    (0..5).map(|k| format!(r##""p{k}":{{"$ref":"#/components/schemas/S{}"}}"##, (at * 7 + k) % count)).collect();
                format!(r#""S{at}":{{"type":"object","properties":{{{}}}}}"#, properties.join(","))
            })
            .collect();
        let source = format!(
            r##"{{"openapi":"3.0.3","paths":{{"/a":{{"post":{{"requestBody":{{"$ref":"#/components/requestBodies/RB"}},"responses":{{}}}}}}}},"components":{{"requestBodies":{{"RB":{{"content":{{"application/json":{{"schema":{{"$ref":"#/components/schemas/S0"}}}}}}}}}},"schemas":{{{}}}}}}}"##,
            schemas.join(",")
        );
        let started = std::time::Instant::now();
        let (out, _) = run(&source);
        let elapsed = started.elapsed();
        assert!(out.contains(r##""p0":{"$ref":"#/definitions/S0"}"##));
        if !cfg!(debug_assertions) {
            assert!(elapsed < std::time::Duration::from_secs(5), "the step took {elapsed:?}");
        }
    }

    #[test]
    fn a_ref_that_leads_through_another_ref_follows_both() {
        check(
            r##""paths":{"/early":{"get":{"parameters":[{"name":"a","in":"query","schema":{"type":"string","format":"date"}}],"responses":{}}},"/alias":{"$ref":"#/paths/~1early"}},"components":{"schemas":{"Real":{"type":"object","properties":{"id":{"type":"string"}}},"Alias":{"$ref":"#/components/schemas/Real"},"U":{"type":"object","properties":{"v":{"$ref":"#/paths/~1alias/get/parameters/0/schema"},"x":{"$ref":"#/components/schemas/Alias/properties/id"}}}}}"##,
            r##""paths":{"/early":{"get":{"parameters":[{"name":"a","in":"query","type":"string","format":"date"}],"responses":{}}},"/alias":{"$ref":"#/paths/~1early"}},"definitions":{"Real":{"type":"object","properties":{"id":{"type":"string"}}},"Alias":{"$ref":"#/definitions/Real"},"U":{"type":"object","properties":{"v":{"type":"string","format":"date"},"x":{"$ref":"#/definitions/Real/properties/id"}}}}"##,
        );
    }

    #[test]
    fn repeated_values_of_enum_and_repeated_tags_are_left_out() {
        let notes = check(
            r#""paths":{"/a":{"get":{"tags":["a","b","a"],"parameters":[{"name":"q","in":"query","schema":{"type":"array","items":{"type":"string","enum":["x","x","y"]}}}],"responses":{}}}},"components":{"schemas":{"E":{"type":"string","enum":["a","a"]}}}"#,
            r#""paths":{"/a":{"get":{"tags":["a","b"],"parameters":[{"name":"q","in":"query","type":"array","items":{"type":"string","enum":["x","y"]},"collectionFormat":"multi"}],"responses":{}}}},"definitions":{"E":{"type":"string","enum":["a"]}}"#,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
        assert_eq!(
            infos(&notes),
            ["Swagger 2.0 does not allow these, and they change nothing. They are left out: a repeated value of `enum` (2), a repeated tag of an operation (1)."]
        );
    }

    #[test]
    fn keys_next_to_the_ref_of_a_parameter_or_a_response_are_left_out() {
        let notes = check(
            r##""paths":{"/a":{"get":{"parameters":[{"$ref":"#/components/parameters/P","required":true}],"responses":{"409":{"$ref":"#/components/responses/R","description":"other","x-a":1}}}}},"components":{"parameters":{"P":{"name":"p","in":"query","schema":{"type":"string"}}},"responses":{"R":{"description":"r"}}}"##,
            r##""paths":{"/a":{"get":{"parameters":[{"$ref":"#/parameters/P"}],"responses":{"409":{"$ref":"#/responses/R"}}}}},"parameters":{"P":{"name":"p","in":"query","type":"string"}},"responses":{"R":{"description":"r"}}"##,
        );
        assert_eq!(infos(&notes).len(), 1);
    }

    #[test]
    fn a_shared_parameter_or_response_that_is_a_reference_gets_a_copy() {
        let notes = check(
            r##""paths":{},"components":{"parameters":{"P":{"$ref":"#/components/parameters/Q"},"Q":{"name":"q","in":"query","schema":{"type":"string"}}},"responses":{"R":{"$ref":"#/components/responses/S"},"S":{"description":"s"},"T":{"$ref":"#/nowhere"}}}"##,
            r##""paths":{},"parameters":{"P":{"name":"q","in":"query","type":"string"},"Q":{"name":"q","in":"query","type":"string"}},"responses":{"R":{"description":"s"},"S":{"description":"s"},"T":{"$ref":"#/nowhere"}}"##,
        );
        assert_eq!(warnings(&notes), ["#/components/responses/T"]);
    }

    #[test]
    fn relative_urls_of_the_document_are_resolved_against_the_first_server() {
        let notes = check(
            r#""servers":[{"url":"https://a.com/v1/"}],"externalDocs":{"url":"../docs"},"info":{"title":"T","version":"1","contact":{"url":"/c"},"license":{"name":"l","url":"lic"}},"tags":[{"name":"t","externalDocs":{"url":"t"}}],"paths":{"/a":{"get":{"externalDocs":{"url":"mailto:a@a.com"},"responses":{}}}},"components":{"securitySchemes":{"o":{"type":"oauth2","flows":{"authorizationCode":{"authorizationUrl":"auth","tokenUrl":"../token","scopes":{}}}}},"schemas":{"S":{"externalDocs":{"url":"s"}}}}"#,
            r#""host":"a.com","basePath":"/v1","schemes":["https"],"externalDocs":{"url":"https://a.com/docs"},"info":{"title":"T","version":"1","contact":{"url":"https://a.com/c"},"license":{"name":"l","url":"https://a.com/v1/lic"}},"tags":[{"name":"t","externalDocs":{"url":"https://a.com/v1/t"}}],"paths":{"/a":{"get":{"externalDocs":{"url":"mailto:a@a.com"},"responses":{}}}},"securityDefinitions":{"o":{"type":"oauth2","flow":"accessCode","authorizationUrl":"https://a.com/v1/auth","tokenUrl":"https://a.com/token","scopes":{}}},"definitions":{"S":{"externalDocs":{"url":"https://a.com/v1/s"}}}"#,
        );
        assert_eq!(warnings(&notes), Vec::<&str>::new());
        assert_eq!(infos(&notes).len(), 7);
    }

    #[test]
    fn a_ref_into_an_extension_of_components_follows_it() {
        let notes = check(
            r##""paths":{"/a":{"$ref":"#/components/x-pathItems/a"},"/b":{"get":{"x-querystring-parameters":[{"$ref":"#/components/x-querystring-parameters/Q"}],"security":[{"oidc":[]}],"responses":{}}}},"x-ref":{"$ref":"#/components/securitySchemes/oidc"},"components":{"parameters":{},"x-pathItems":{"a":{"get":{"responses":{"200":{"description":"ok"}}}}},"x-querystring-parameters":{"Q":{"name":"q","in":"querystring"}},"securitySchemes":{"oidc":{"type":"openIdConnect","openIdConnectUrl":"https://a/x"}}}"##,
            r##""paths":{"/a":{"$ref":"#/x-components/x-pathItems/a"},"/b":{"get":{"x-querystring-parameters":[{"$ref":"#/x-components/x-querystring-parameters/Q"}],"security":[],"x-security":[{"oidc":[]}],"responses":{}}}},"x-ref":{"$ref":"#/x-components/securitySchemes/oidc"},"securityDefinitions":{},"x-components":{"x-pathItems":{"a":{"get":{"responses":{"200":{"description":"ok"}}}}},"x-querystring-parameters":{"Q":{"name":"q","in":"querystring"}},"securitySchemes":{"oidc":{"type":"openIdConnect","openIdConnectUrl":"https://a/x"}}}"##,
        );
        assert_eq!(notes.len(), 3);
    }

    #[test]
    fn a_three_point_zero_key_and_its_extension_with_other_values_get_a_warning() {
        let notes = check(
            r#""paths":{},"components":{"schemas":{"A":{"type":"string","nullable":true,"x-nullable":false},"B":{"type":"string","nullable":true,"x-nullable":true}}}"#,
            r#""paths":{},"definitions":{"A":{"type":"string","x-nullable":true},"B":{"type":"string","x-nullable":true}}"#,
        );
        assert_eq!(warnings(&notes), ["#/components/schemas/A/nullable"]);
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
