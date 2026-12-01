//! The errors AJV throws while it compiles a schema to code.
//!
//! A schema that breaks its meta-schema gets these from a node's second
//! example on (see `Compile`). Keywords are compiled rule by rule, in the
//! order below, whatever `type` the schema has; the first error ends it.
//!
//! In part translated from `ajv` and `ajv-draft-04`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use std::collections::HashSet;

use super::{js, validate};
use crate::doc::{Document, Kind};

/// What compiling meets first.
pub enum Issue {
    /// A `$ref` the resolved document still holds (circular or missing).
    MissingRef,
    /// Any other error's message.
    Invalid(String),
}

/// AJV's `schemaType`s.
#[derive(Clone, Copy)]
enum Type {
    Array,
    Boolean,
    Number,
    Object,
    String,
}

impl Type {
    fn name(self) -> &'static str {
        match self {
            Type::Array => "array",
            Type::Boolean => "boolean",
            Type::Number => "number",
            Type::Object => "object",
            Type::String => "string",
        }
    }

    fn kind(self) -> Kind {
        match self {
            Type::Array => Kind::Array,
            Type::Boolean => Kind::Bool,
            Type::Number => Kind::Number,
            Type::Object => Kind::Object,
            Type::String => Kind::String,
        }
    }
}

/// Keywords and what types their values may have; none means any.
type Rules = &'static [(&'static str, &'static [Type])];

const ARRAY: &[Type] = &[Type::Array];
const BOOLEAN: &[Type] = &[Type::Boolean];
const NUMBER: &[Type] = &[Type::Number];
const OBJECT: &[Type] = &[Type::Object];
const STRING: &[Type] = &[Type::String];
const SCHEMA: &[Type] = &[Type::Object, Type::Boolean];
const BOOLEAN_OR_SCHEMA: &[Type] = &[Type::Boolean, Type::Object];

/// `ajv.RULES` of ajv-draft-04 with ajv-formats, group by group.
const DRAFT_04: Rules = &[
    ("$comment", &[]),
    ("$ref", STRING),
    ("type", &[Type::String, Type::Array]),
    ("nullable", BOOLEAN),
    ("const", &[]),
    ("enum", ARRAY),
    ("not", SCHEMA),
    ("anyOf", ARRAY),
    ("oneOf", ARRAY),
    ("allOf", ARRAY),
    ("if", SCHEMA),
    ("then", SCHEMA),
    ("else", SCHEMA),
    ("maximum", NUMBER),
    ("minimum", NUMBER),
    ("exclusiveMaximum", BOOLEAN),
    ("exclusiveMinimum", BOOLEAN),
    ("multipleOf", NUMBER),
    ("format", STRING),
    ("maxLength", NUMBER),
    ("minLength", NUMBER),
    ("pattern", STRING),
    ("formatMaximum", STRING),
    ("formatMinimum", STRING),
    ("formatExclusiveMaximum", STRING),
    ("formatExclusiveMinimum", STRING),
    ("maxItems", NUMBER),
    ("minItems", NUMBER),
    ("additionalItems", BOOLEAN_OR_SCHEMA),
    ("items", &[Type::Object, Type::Array, Type::Boolean]),
    ("contains", SCHEMA),
    ("uniqueItems", BOOLEAN),
    ("maxProperties", NUMBER),
    ("minProperties", NUMBER),
    ("required", ARRAY),
    ("propertyNames", SCHEMA),
    ("additionalProperties", BOOLEAN_OR_SCHEMA),
    ("dependencies", OBJECT),
    ("properties", OBJECT),
    ("patternProperties", OBJECT),
];

/// `ajv.RULES` of Ajv2020 with ajv-formats.
const DRAFT_2020: Rules = &[
    ("$dynamicAnchor", STRING),
    ("$dynamicRef", STRING),
    ("$recursiveAnchor", BOOLEAN),
    ("$recursiveRef", STRING),
    ("$comment", &[]),
    ("id", &[]),
    ("$ref", STRING),
    ("type", &[Type::String, Type::Array]),
    ("nullable", BOOLEAN),
    ("const", &[]),
    ("enum", ARRAY),
    ("not", SCHEMA),
    ("anyOf", ARRAY),
    ("oneOf", ARRAY),
    ("allOf", ARRAY),
    ("if", SCHEMA),
    ("then", SCHEMA),
    ("else", SCHEMA),
    ("maximum", NUMBER),
    ("minimum", NUMBER),
    ("exclusiveMaximum", NUMBER),
    ("exclusiveMinimum", NUMBER),
    ("multipleOf", NUMBER),
    ("format", STRING),
    ("maxLength", NUMBER),
    ("minLength", NUMBER),
    ("pattern", STRING),
    ("formatMaximum", STRING),
    ("formatMinimum", STRING),
    ("formatExclusiveMaximum", STRING),
    ("formatExclusiveMinimum", STRING),
    ("maxItems", NUMBER),
    ("minItems", NUMBER),
    ("prefixItems", ARRAY),
    ("items", SCHEMA),
    ("contains", SCHEMA),
    ("uniqueItems", BOOLEAN),
    ("maxContains", NUMBER),
    ("minContains", NUMBER),
    ("unevaluatedItems", BOOLEAN_OR_SCHEMA),
    ("maxProperties", NUMBER),
    ("minProperties", NUMBER),
    ("required", ARRAY),
    ("propertyNames", SCHEMA),
    ("additionalProperties", BOOLEAN_OR_SCHEMA),
    ("dependencies", OBJECT),
    ("properties", OBJECT),
    ("patternProperties", OBJECT),
    ("dependentRequired", OBJECT),
    ("dependentSchemas", OBJECT),
    ("unevaluatedProperties", BOOLEAN_OR_SCHEMA),
];

const JSON_TYPES: [&str; 7] = ["string", "number", "integer", "boolean", "null", "object", "array"];

/// The first error of compiling `schema`. Resolvable `$ref`s are inlined, as
/// in the resolved document; a circular one is kept and fails.
pub fn first_issue(doc: &Document, schema: u32, oas2: bool, draft2020: bool) -> Option<Issue> {
    let rules = if draft2020 { DRAFT_2020 } else { DRAFT_04 };
    Compiler { doc, rules, draft2020, oas2, root: doc.deref(schema), stack: Vec::new(), done: HashSet::new() }.schema(schema)
}

/// The error of a root `$id` (`id` in draft-04) that is not a string.
pub fn id_error(doc: &Document, schema: u32, draft2020: bool) -> Option<String> {
    let id = doc.get(schema, if draft2020 { "$id" } else { "id" }).map(|id| doc.deref(id))?;
    (doc.node(id).kind != Kind::String && is_truthy(doc, id)).then(|| "id.replace is not a function".to_string())
}

/// The error of a root `$schema`, which names the meta-schema to check with.
pub fn dialect_error(doc: &Document, schema: u32, draft2020: bool) -> Option<String> {
    let named = doc.get(schema, "$schema").map(|s| doc.deref(s))?;
    let Some(text) = doc.str_value(named).filter(|_| doc.node(named).kind == Kind::String) else {
        return Some("$schema must be a string".to_string());
    };
    let own = if draft2020 { super::DRAFT_2020_12 } else { super::DRAFT_04 };
    let id = text.strip_suffix('/').unwrap_or(&text).trim_end_matches('#');
    let known = text.is_empty() || id == own || id == "http://json-schema.org/schema";
    (!known).then(|| format!(r#"no schema with key or ref "{text}""#))
}

/// JavaScript truthiness of a value.
fn is_truthy(doc: &Document, id: u32) -> bool {
    match doc.node(id).kind {
        Kind::Null => false,
        Kind::Bool => is_bool(doc, id, true),
        Kind::Number => js::number(doc, id) != 0.0,
        Kind::String => doc.str_value(id).is_some_and(|s| !s.is_empty()),
        Kind::Array | Kind::Object => true,
    }
}

fn is_bool(doc: &Document, id: u32, value: bool) -> bool {
    doc.node(id).kind == Kind::Bool && doc.source[doc.node(id).start as usize..].starts_with(if value { "true" } else { "false" })
}

/// `String(value)` as `Array.prototype.join` has it for an item.
fn joined_text(doc: &Document, id: u32) -> String {
    let id = doc.deref(id);
    match doc.node(id).kind {
        Kind::Null => String::new(),
        Kind::Object => "[object Object]".to_string(),
        Kind::Array => doc.array_items(id).iter().map(|&i| joined_text(doc, i)).collect::<Vec<_>>().join(","),
        Kind::String => doc.str_value(id).unwrap_or_default().into_owned(),
        Kind::Bool | Kind::Number => js::json_stringify(doc, id),
    }
}

/// AJV's `getSchemaTypes` check for one schema object.
/// With `oas2`, `x-nullable: true` has become `nullable: true` first.
fn types_error(doc: &Document, schema: u32, oas2: bool) -> Option<String> {
    let x_nullable = oas2 && validate::is_nullable(doc, schema, false) != validate::is_nullable(doc, schema, true);
    let nullable = doc.get(schema, if x_nullable { "x-nullable" } else { "nullable" }).map(|n| doc.deref(n));
    // `getJSONTypes(schema.type)`, before `nullable` adds "null".
    let types: Vec<u32> = match doc.get(schema, "type").map(|t| doc.deref(t)) {
        Some(t) if doc.node(t).kind == Kind::Array => doc.array_items(t).iter().map(|&i| doc.deref(i)).collect(),
        Some(t) if is_truthy(doc, t) => vec![t],
        _ => Vec::new(),
    };
    let is_type = |&t: &u32| doc.node(t).kind == Kind::String && doc.str_value(t).is_some_and(|t| JSON_TYPES.contains(&t.as_ref()));
    if !types.iter().all(is_type) {
        let text: Vec<String> = types.iter().map(|&t| joined_text(doc, t)).collect();
        return Some(format!("type must be JSONType or JSONType[]: {}", text.join(",")));
    }
    let has_null = types.iter().any(|&t| doc.str_value(t).is_some_and(|t| t == "null"));
    match nullable {
        Some(n) if has_null && is_bool(doc, n, false) => Some("type: null contradicts nullable: false".to_string()),
        Some(_) if !has_null && types.is_empty() => Some(r#""nullable" cannot be used without "type""#.to_string()),
        _ => None,
    }
}

/// What `new RegExp(pattern)` throws in V8.
pub fn pattern_error(pattern: &str) -> Option<String> {
    let error = regress::Regex::with_flags(pattern, "").err()?;
    let reason = match error.text.as_str() {
        "Invalid group modifier" => "Invalid group",
        "Unbalanced bracket" => "Unterminated character class",
        "Unbalanced parenthesis" if closes_too_much(pattern) => "Unmatched ')'",
        "Unbalanced parenthesis" => "Unterminated group",
        "Invalid atom character" | "Invalid braced quantifier" => "Nothing to repeat",
        "Invalid quantifier" => "numbers out of order in {} quantifier",
        "Quantifier not allowed here" => "Invalid quantifier",
        "Incomplete escape" => r"\ at end of pattern",
        "Invalid token at named capture group identifier" => "Invalid capture group name",
        text if text.starts_with("Range values reversed") => "Range out of order in character class",
        text => text,
    };
    Some(format!("Invalid regular expression: /{pattern}/: {reason}"))
}

/// Whether a pattern has a `)` without its `(`.
fn closes_too_much(pattern: &str) -> bool {
    let (mut depth, mut in_class) = (0, false);
    let mut chars = pattern.chars();
    while let Some(c) = chars.next() {
        match c {
            '\\' => _ = chars.next(),
            '[' => in_class = true,
            ']' => in_class = false,
            '(' if !in_class => depth += 1,
            ')' if !in_class => depth -= 1,
            _ => {}
        }
        if depth < 0 {
            return true;
        }
    }
    false
}

struct Compiler<'a> {
    doc: &'a Document,
    rules: Rules,
    draft2020: bool,
    oas2: bool,
    root: u32,
    /// The schemas being compiled, outermost first.
    stack: Vec<u32>,
    done: HashSet<u32>,
}

impl Compiler<'_> {
    /// `subschemaCode` for an object.
    fn schema(&mut self, id: u32) -> Option<Issue> {
        let doc = self.doc;
        let schema = doc.deref(id);
        if self.stack.contains(&schema) {
            return Some(Issue::MissingRef);
        }
        if self.done.contains(&schema) || doc.node(schema).kind != Kind::Object {
            return None;
        }
        if schema != self.root
            && let Some(message) = id_error(doc, schema, self.draft2020)
        {
            return Some(Issue::Invalid(message));
        }
        if let Some(message) = types_error(doc, schema, self.oas2) {
            return Some(Issue::Invalid(message));
        }
        self.stack.push(schema);
        let found = self.rules.iter().find_map(|&(keyword, types)| {
            let value = doc.get(schema, keyword)?;
            self.check_type(schema, keyword, types, value).or_else(|| self.keyword(schema, keyword, value))
        });
        self.stack.pop();
        self.done.insert(schema);
        found
    }

    /// `validSchemaType`, and the keywords another one needs beside it.
    fn check_type(&self, schema: u32, keyword: &str, types: &[Type], value: u32) -> Option<Issue> {
        let doc = self.doc;
        let kind = doc.node(doc.deref(value)).kind;
        // Spectral has deleted a boolean one from the schema itself.
        if self.oas2 && schema == self.root && keyword == "required" && kind == Kind::Bool {
            return None;
        }
        if keyword.starts_with("format") && keyword != "format" && doc.get(schema, "format").is_none() {
            return Some(Issue::Invalid(format!("parent schema must have dependencies of {keyword}: format")));
        }
        if types.is_empty() || types.iter().any(|t| t.kind() == kind) {
            return None;
        }
        let names: Vec<String> = types.iter().map(|t| format!(r#""{}""#, t.name())).collect();
        Some(Issue::Invalid(format!("{keyword} value must be [{}]", names.join(","))))
    }

    /// What a keyword's own code throws, or compiling the schemas in it.
    fn keyword(&mut self, schema: u32, keyword: &str, value: u32) -> Option<Issue> {
        let doc = self.doc;
        let resolved = doc.deref(value);
        let has = |key: &str| doc.get(schema, key).is_some();
        let invalid = |message: &str| Some(Issue::Invalid(message.to_string()));
        match keyword {
            "$ref" => Some(Issue::MissingRef),
            "id" => invalid(r#"NOT SUPPORTED: keyword "id", use "$id" for schema ID"#),
            "$dynamicRef" | "$recursiveRef" if doc.str_value(resolved).is_some_and(|r| !r.starts_with('#')) => {
                Some(Issue::Invalid(format!(r#""{keyword}" only supports hash fragment reference"#)))
            }
            "enum" if doc.array_items(resolved).is_empty() => invalid("enum must have non-empty array"),
            "pattern" => doc.str_value(resolved).and_then(|p| pattern_error(&p)).map(Issue::Invalid),
            "exclusiveMaximum" if !self.draft2020 && !has("maximum") => invalid("exclusiveMaximum can only be used with maximum"),
            "exclusiveMinimum" if !self.draft2020 && !has("minimum") => invalid("exclusiveMinimum can only be used with minimum"),
            "not" | "propertyNames" | "items" if doc.node(resolved).kind != Kind::Array => self.child(value),
            "items" | "prefixItems" | "oneOf" | "allOf" => doc.array_items(resolved).iter().find_map(|&item| self.child(item)),
            "anyOf" => self.any_of(resolved),
            "if" => self.if_then_else(schema, value),
            "contains" if self.counts_contains(schema) => self.child(value),
            "additionalItems" => match doc.get(schema, "items").is_some_and(|i| doc.node(doc.deref(i)).kind == Kind::Array) {
                true => self.child(value),
                false => None,
            },
            "unevaluatedItems" if !has("items") && !self.counts_contains(schema) => self.child(value),
            "unevaluatedProperties" if !has("additionalProperties") => self.child(value),
            "additionalProperties" if !self.always_valid(resolved) => {
                let patterns = doc.get(schema, "patternProperties").map(|p| doc.deref(p)).filter(|&p| doc.node(p).kind == Kind::Object);
                let bad = patterns.and_then(|p| js::object_members(doc, p).iter().find_map(|(pattern, _)| pattern_error(pattern)));
                bad.map(Issue::Invalid).or_else(|| self.child(value))
            }
            "dependencies" => {
                let schemas: Vec<u32> = self.members(resolved).into_iter().filter(|&v| doc.node(doc.deref(v)).kind != Kind::Array).collect();
                schemas.into_iter().find_map(|v| self.child(v))
            }
            "dependentSchemas" => self.members(resolved).into_iter().find_map(|v| self.child(v)),
            "dependentRequired" => self.members(resolved).into_iter().find_map(|v| match doc.node(doc.deref(v)).kind {
                Kind::Array => None,
                Kind::Null => invalid("Cannot read properties of null (reading 'length')"),
                Kind::String if doc.str_value(doc.deref(v)).is_some_and(|s| s.is_empty()) => None,
                _ => invalid("deps.join is not a function"),
            }),
            "properties" => {
                let members = self.members(resolved);
                members.iter().find_map(|&v| self.null_error(v)).or_else(|| members.into_iter().find_map(|v| self.child(v)))
            }
            "patternProperties" => {
                let members = js::object_members(doc, resolved);
                if let Some(issue) = members.iter().find_map(|(_, v)| self.null_error(*v)) {
                    return Some(issue);
                }
                let skips = !self.draft2020 || has("additionalProperties");
                if skips && members.iter().all(|(_, v)| self.always_valid(doc.deref(*v))) {
                    return None;
                }
                members.iter().find_map(|(pattern, v)| pattern_error(pattern).map(Issue::Invalid).or_else(|| self.child(*v)))
            }
            _ => None,
        }
    }

    /// An object's values in JavaScript's key order.
    fn members(&self, object: u32) -> Vec<u32> {
        js::object_members(self.doc, object).into_iter().map(|(_, v)| v).collect()
    }

    /// `alwaysValidSchema` throws for `null`.
    fn null_error(&self, id: u32) -> Option<Issue> {
        (self.doc.node(self.doc.deref(id)).kind == Kind::Null).then(|| Issue::Invalid("Cannot convert undefined or null to object".to_string()))
    }

    fn child(&mut self, id: u32) -> Option<Issue> {
        self.null_error(id).or_else(|| self.schema(id))
    }

    /// `alwaysValidSchema`: `true`, or nothing with a keyword in it.
    fn always_valid(&self, id: u32) -> bool {
        match self.doc.node(id).kind {
            Kind::Bool => is_bool(self.doc, id, true),
            Kind::Object => !self.rules.iter().any(|(keyword, _)| self.doc.get(id, keyword).is_some()),
            _ => true,
        }
    }

    /// `validateUnion`, which has nothing to do when a branch is always
    /// valid, unless it must know what the others evaluate (2020-12).
    fn any_of(&mut self, list: u32) -> Option<Issue> {
        let doc = self.doc;
        for &item in doc.array_items(list) {
            if let Some(issue) = self.null_error(item) {
                return Some(issue);
            }
            if self.always_valid(doc.deref(item)) {
                match self.draft2020 {
                    true => break,
                    false => return None,
                }
            }
        }
        doc.array_items(list).iter().find_map(|&item| self.child(item))
    }

    /// `if` compiles the schemas of all three keywords, unless neither of
    /// the other two can fail.
    fn if_then_else(&mut self, schema: u32, condition: u32) -> Option<Issue> {
        let doc = self.doc;
        let mut clauses = Vec::new();
        for clause in ["then", "else"].into_iter().filter_map(|key| doc.get(schema, key)) {
            if let Some(issue) = self.null_error(clause) {
                return Some(issue);
            }
            if !self.always_valid(doc.deref(clause)) {
                clauses.push(clause);
            }
        }
        if clauses.is_empty() {
            return None;
        }
        self.child(condition).or_else(|| clauses.into_iter().find_map(|clause| self.child(clause)))
    }

    /// Whether there is a `contains` that looks at the items, given its
    /// limits (2020-12).
    fn counts_contains(&self, schema: u32) -> bool {
        let doc = self.doc;
        if doc.get(schema, "contains").is_none_or(|c| self.always_valid(doc.deref(c))) {
            return false;
        }
        let limit = |key: &str| doc.get(schema, key).map(|v| doc.deref(v)).filter(|&v| self.draft2020 && doc.node(v).kind == Kind::Number).map(|v| js::number(doc, v));
        let min = limit("minContains").unwrap_or(1.0);
        match limit("maxContains") {
            None => min != 0.0,
            Some(max) => min <= max,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patterns_that_do_not_compile_get_v8s_message() {
        // Reasons from `new RegExp(pattern)` in Node 24.
        let reasons = [
            ("(?i)a", "Invalid group"),
            ("(?P<x>a)", "Invalid group"),
            ("[", "Unterminated character class"),
            ("(", "Unterminated group"),
            ("a)", "Unmatched ')'"),
            ("([)])", ""),
            ("a++", "Nothing to repeat"),
            ("a{1}{2}", "Nothing to repeat"),
            ("[z-a]", "Range out of order in character class"),
            ("a{2,1}", "numbers out of order in {} quantifier"),
            (r"\", r"\ at end of pattern"),
            ("(?<1>a)", "Invalid capture group name"),
            ("(?<a>x)(?<a>y)", "Duplicate capture group name"),
            ("(?i:a)", ""),
            (r"^[\w-.]+$", ""),
        ];
        for (pattern, reason) in reasons {
            let expected = (!reason.is_empty()).then(|| format!("Invalid regular expression: /{pattern}/: {reason}"));
            assert_eq!(pattern_error(pattern), expected, "{pattern}");
        }
    }

    fn message(schema: &str, draft2020: bool) -> String {
        let doc = Document::parse(schema.to_string()).expect("a document");
        match first_issue(&doc, doc.root, false, draft2020) {
            Some(Issue::Invalid(message)) => message,
            Some(Issue::MissingRef) => "missing".to_string(),
            None => String::new(),
        }
    }

    #[test]
    fn broken_keywords_get_the_errors_of_ajvs_code() {
        // Messages from ajv-draft-04 and Ajv2020, compiling a second time.
        assert_eq!(message(r#"{"type":["a",null,3,{}]}"#, false), "type must be JSONType or JSONType[]: a,,3,[object Object]");
        assert_eq!(message(r#"{"type":null}"#, false), r#"type value must be ["string","array"]"#);
        assert_eq!(message(r#"{"items":null}"#, false), r#"items value must be ["object","array","boolean"]"#);
        assert_eq!(message(r#"{"items":null}"#, true), r#"items value must be ["object","boolean"]"#);
        assert_eq!(message(r#"{"exclusiveMinimum":true}"#, false), "exclusiveMinimum can only be used with minimum");
        assert_eq!(message(r#"{"exclusiveMinimum":true}"#, true), r#"exclusiveMinimum value must be ["number"]"#);
        assert_eq!(message(r#"{"dependentRequired":{"a":"x"}}"#, true), "deps.join is not a function");
    }

    #[test]
    fn keywords_compile_in_ajvs_order() {
        assert_eq!(message(r#"{"required":true,"enum":"x"}"#, false), r#"enum value must be ["array"]"#);
        assert_eq!(message(r#"{"properties":{"a":{"enum":"x"}},"required":true}"#, false), r#"required value must be ["array"]"#);
        assert_eq!(message(r#"{"allOf":[{"required":true}],"minimum":"x"}"#, false), r#"required value must be ["array"]"#);
        // The trap: a `null` among the properties comes before an error in
        // one ahead of it.
        assert_eq!(message(r#"{"properties":{"a":{"enum":"x"},"b":null}}"#, false), "Cannot convert undefined or null to object");
    }

    #[test]
    fn schemas_that_ajv_does_not_compile_have_no_errors() {
        let broken = r#"{"type":"bool"}"#;
        assert_eq!(message(&format!(r#"{{"if":{broken}}}"#), false), "");
        assert_eq!(message(&format!(r#"{{"if":{broken},"then":{{"minimum":1}}}}"#), false), "type must be JSONType or JSONType[]: bool");
        assert_eq!(message(&format!(r#"{{"anyOf":[{{}},{broken}]}}"#), false), "");
        assert_eq!(message(&format!(r#"{{"anyOf":[{{}},{broken}]}}"#), true), "type must be JSONType or JSONType[]: bool");
        assert_eq!(message(&format!(r#"{{"additionalItems":{broken}}}"#), false), "");
        assert_eq!(message(r#"{"patternProperties":{"(":{}}}"#, false), "");
        assert_eq!(message(&format!(r#"{{"unevaluatedItems":{broken},"contains":{{"minimum":1}}}}"#), true), "");
        assert_eq!(message(&format!(r#"{{"unevaluatedItems":{broken},"contains":{{}}}}"#), true), "type must be JSONType or JSONType[]: bool");
    }
}
