//! A JSON Schema validator that reports what AJV 8 (draft-04 vocabulary,
//! `allErrors: false`) reports, in the same order.
//!
//! AJV generates code per schema. The parts that decide which errors come
//! out are reproduced here:
//! - Keywords run in groups: any type, then number, string, array, object.
//!   Within a group the first failing keyword ends the group, and a group
//!   with errors stops the groups after it.
//! - The `type` check runs before the groups, except when the schema has a
//!   single type that has its own keywords; then it runs as the `else` of
//!   that type's group.
//! - Outside `anyOf`/`oneOf`/`not`/`if` (composite rules) the first error
//!   ends validation. Inside them errors collect and the combinator decides.
//!
//! Not reproduced: AJV treating `Object.prototype` names as present in
//! `properties`.
//!
//! In part translated from `ajv`, `ajv-draft-04` and `ajv-errors`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use std::borrow::Cow;
use std::cell::OnceCell;
use std::collections::HashSet;
use std::rc::Rc;

use super::formats::{self, FormatType};
use super::js::{self, Cache};
use crate::doc::{Document, IdHash, Kind};

/// One `enum` value, rendered while its schema document is at hand (a
/// `$ref` may have led into another document).
#[derive(Debug, Clone)]
pub struct Allowed {
    /// `JSON.stringify(value)`.
    pub json: String,
    /// The value when it is a string.
    pub string: Option<String>,
    /// Objects and arrays compare by identity in a JS `Set`; this is the
    /// node. `None` for primitives, which compare by value (`json`).
    pub identity: Option<u32>,
}

#[derive(Debug, Clone, Default)]
pub struct Params {
    /// `enum`: the allowed values.
    pub allowed_values: Vec<Allowed>,
    /// `additionalProperties`: the first extra key.
    pub additional_property: Option<String>,
    /// `oneOf`: whether `passingSchemas` is an array (two schemas passed).
    pub passing_schemas_is_array: bool,
    /// `required`: the missing property.
    pub missing_property: Option<String>,
}

#[derive(Debug, Clone)]
pub struct AjvError {
    pub keyword: &'static str,
    /// Decoded segments of the data location.
    pub instance_path: Vec<String>,
    /// Segments of the schema location below the validated schema.
    pub schema_path: Vec<String>,
    pub message: String,
    pub params: Params,
}

/// One step of a path, cheap to clone: most errors are raised inside
/// `anyOf` and dropped again, so paths become text only at the end.
#[derive(Clone, Debug)]
enum Segment<'a> {
    Keyword(&'static str),
    Index(usize),
    /// A key of one of the documents.
    Key(Cow<'a, str>),
    /// A name in a schema's `properties` or `patternProperties`.
    Name(Rc<str>),
}

impl Segment<'_> {
    fn text(&self) -> Cow<'_, str> {
        match self {
            Segment::Keyword(text) => Cow::Borrowed(text),
            Segment::Index(i) => Cow::Owned(i.to_string()),
            Segment::Key(text) => Cow::Borrowed(text),
            Segment::Name(text) => Cow::Borrowed(text),
        }
    }
}

impl PartialEq for Segment<'_> {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Segment::Index(a), Segment::Index(b)) => a == b,
            _ => self.text() == other.text(),
        }
    }
}

/// A schema location: the target of the `$ref` that led here, and the steps
/// below it.
#[derive(Clone, Debug)]
struct SchemaPath<'a> {
    base: Rc<[String]>,
    steps: Vec<Segment<'a>>,
}

impl SchemaPath<'_> {
    fn len(&self) -> usize {
        self.base.len() + self.steps.len()
    }

    fn segments(&self) -> impl Iterator<Item = Cow<'_, str>> {
        self.base.iter().map(|s| Cow::Borrowed(s.as_str())).chain(self.steps.iter().map(Segment::text))
    }

    fn starts_with(&self, prefix: &SchemaPath<'_>) -> bool {
        match Rc::ptr_eq(&self.base, &prefix.base) {
            true => self.steps.starts_with(&prefix.steps),
            false => self.len() >= prefix.len() && self.segments().zip(prefix.segments()).all(|(a, b)| a == b),
        }
    }
}

/// An `AjvError` while validation runs.
struct Raised<'a> {
    keyword: &'static str,
    instance_path: Vec<Segment<'a>>,
    schema_path: SchemaPath<'a>,
    message: String,
    params: Params,
}

impl Raised<'_> {
    fn report(self) -> AjvError {
        AjvError {
            keyword: self.keyword,
            instance_path: self.instance_path.iter().map(|s| s.text().into_owned()).collect(),
            schema_path: self.schema_path.segments().map(Cow::into_owned).collect(),
            message: self.message,
            params: self.params,
        }
    }
}

/// Which `required` entries `relaxRequired` removes: read-only properties in
/// request examples, write-only ones in response examples.
#[derive(Clone, Copy, Default)]
pub struct Relax {
    pub read_only: bool,
    pub write_only: bool,
}

/// How to validate. Spectral uses two AJV setups.
#[derive(Clone, Copy)]
pub struct Options {
    /// AJV `allErrors`: every keyword runs and errors collect.
    pub all_errors: bool,
    /// Follow `$ref`s in the data (the example), as the resolved document
    /// has them inlined.
    pub follow_data_refs: bool,
    /// `$ref` is a keyword evaluated with its siblings, and errors inside
    /// its target carry the target's own schema path (`inlineRefs: false`).
    /// Off, a `$ref` schema is replaced by its target, as when inlined.
    pub ref_as_keyword: bool,
    /// 2020-12 limits: `exclusiveMaximum`/`exclusiveMinimum` are numbers.
    pub draft2020: bool,
    /// Compile `pattern` with the `u` flag (`unicodeRegExp`).
    pub unicode_patterns: bool,
    /// OpenAPI 2.0: `x-nullable: true` acts as `nullable: true` (Spectral's
    /// `visitOAS2`), and a boolean `required` (a parameter's) is ignored.
    pub oas2: bool,
    /// Skip `format`.
    pub ignore_formats: bool,
}

impl Options {
    /// The `schema` function on examples: draft-04, first error only.
    pub const EXAMPLES: Options =
        Options { all_errors: false, follow_data_refs: true, ref_as_keyword: false, draft2020: false, unicode_patterns: false, oas2: false, ignore_formats: false };
    /// The `schema` function on OpenAPI 2.0 examples.
    pub const EXAMPLES_OAS2: Options = Options { oas2: true, ..Options::EXAMPLES };
    /// The `schema` function on OpenAPI 3.1/3.2 examples: Ajv2020, first error only.
    pub const EXAMPLES_2020: Options = Options { draft2020: true, ..Options::EXAMPLES };
    /// A schema against the draft-04 meta-schema, as AJV checks it. It does
    /// not check the meta-schema's formats, such as `regex` for `pattern`.
    pub const META_04: Options = Options { ignore_formats: true, ..Options::EXAMPLES };
    /// A schema against the 2020-12 meta-schema, as Ajv2020 checks it.
    pub const META_2020: Options = Options { ref_as_keyword: true, ignore_formats: true, ..Options::EXAMPLES_2020 };
    /// The precompiled document validators: Ajv2020, `allErrors`, `ajv-errors`.
    pub const DOCUMENT: Options =
        Options { all_errors: true, follow_data_refs: false, ref_as_keyword: true, draft2020: true, unicode_patterns: true, oas2: false, ignore_formats: false };
}

/// The first error ended validation (outside composite rules).
struct Abort;
type Flow = Result<bool, Abort>;

#[derive(Clone, Copy)]
struct Ctx {
    composite: bool,
    in_not: bool,
    depth: u32,
}

const MAX_DEPTH: u32 = 512;

const ANY: &[&str] = &["$dynamicRef", "$comment", "$ref", "type", "nullable", "const", "enum", "not", "anyOf", "oneOf", "allOf", "if", "then", "else"];
const NUMBER: &[&str] = &["maximum", "minimum", "exclusiveMaximum", "exclusiveMinimum", "multipleOf", "format"];
const STRING: &[&str] = &["maxLength", "minLength", "pattern", "format"];
/// `additionalItems` is draft-04 only; `prefixItems` and the `dependent*`
/// keywords are 2020-12 only (see `Keywords::read`).
const ARRAY: &[&str] = &["maxItems", "minItems", "additionalItems", "prefixItems", "items", "contains", "uniqueItems"];
const OBJECT: &[&str] =
    &["maxProperties", "minProperties", "required", "propertyNames", "additionalProperties", "dependencies", "properties", "patternProperties", "dependentRequired", "dependentSchemas", "unevaluatedProperties"];

/// A schema object's keywords, read once: which are present and their
/// values, as AJV reads them when it compiles a schema.
pub struct Keywords {
    bits: u64,
    /// Values by `keyword_index`, with `$ref`s followed unless `$ref` is a
    /// keyword of its own.
    values: [u32; KEYWORD_COUNT],
    /// `type` as a list, plus `null` for `nullable: true`.
    types: Vec<String>,
    /// The group of the schema's only type, if it has one.
    single_type: Option<Group>,
    /// `required` after `relaxRequired`, by `Relax`; first use fills it in.
    required: [OnceCell<Option<Vec<String>>>; 4],
    properties: OnceCell<Vec<Property>>,
    pattern_properties: OnceCell<Vec<Property>>,
    allowed: OnceCell<Vec<u32>>,
    dynamic_anchor: Option<Rc<str>>,
    error_message: Option<u32>,
    reference: OnceCell<Option<Reference>>,
}

/// What a `$ref` keyword leads to.
struct Reference {
    /// Index into `Docs::externals`; `None` for the schema's own document.
    external: Option<usize>,
    target: u32,
    path: Rc<[String]>,
}

/// A member of `properties` or `patternProperties`.
struct Property {
    name: Rc<str>,
    schema: u32,
    always_valid: bool,
}

const KEYWORD_COUNT: usize = 43;
const ABSENT: u32 = u32::MAX;
const REQUIRED_INDEX: usize = 30;
const REQUIRED: u64 = 1 << REQUIRED_INDEX;

impl Keywords {
    /// Reads the keywords the dialect has: `draft2020` drops
    /// `additionalItems` and adds `prefixItems` and `dependent*`.
    pub fn read(doc: &Document, schema: u32, opts: Options) -> Keywords {
        let Options { draft2020, oas2, ref_as_keyword, .. } = opts;
        let types = schema_types_with(doc, schema, oas2);
        let single_type = match types.as_slice() {
            [only] => GROUPS.into_iter().find(|g| g.type_name() == Some(only.as_str())),
            _ => None,
        };
        let mut keywords = Keywords {
            bits: 0,
            values: [ABSENT; KEYWORD_COUNT],
            types,
            single_type,
            required: Default::default(),
            properties: OnceCell::new(),
            pattern_properties: OnceCell::new(),
            allowed: OnceCell::new(),
            dynamic_anchor: doc.get(schema, "$dynamicAnchor").and_then(|a| doc.str_value(a)).map(|a| a.into()),
            error_message: doc.get(schema, "errorMessage"),
            reference: OnceCell::new(),
        };
        let in_dialect = |key: &str| match key {
            "additionalItems" => !draft2020,
            "prefixItems" | "dependentRequired" | "dependentSchemas" | "$dynamicRef" | "unevaluatedProperties" | "minContains" | "maxContains" => draft2020,
            _ => true,
        };
        // Later duplicates win, as with `JSON.parse`.
        for e in doc.object_entries(schema) {
            let key = doc.key(e);
            if !in_dialect(&key) || (oas2 && key == "required" && doc.node(doc.deref(e.value)).kind == Kind::Bool) {
                continue;
            }
            if let Some(index) = keyword_index(&key) {
                keywords.bits |= 1 << index;
                keywords.values[index] = if ref_as_keyword { e.value } else { doc.deref(e.value) };
            }
        }
        keywords
    }

    fn get(&self, keyword: &str) -> Option<u32> {
        keyword_index(keyword).map(|i| self.values[i]).filter(|&v| v != ABSENT)
    }

    /// The schemas under `properties`, in JavaScript key order.
    fn properties(&self, doc: &Document) -> &[Property] {
        self.properties.get_or_init(|| members(doc, self.get("properties")))
    }

    /// The schemas under `patternProperties`, in JavaScript key order.
    fn pattern_properties(&self, doc: &Document) -> &[Property] {
        self.pattern_properties.get_or_init(|| members(doc, self.get("patternProperties")))
    }

    /// The `enum` values; empty when `enum` is not an array.
    fn allowed(&self, doc: &Document) -> &[u32] {
        self.allowed.get_or_init(|| self.get("enum").map(|list| doc.array_items(list).iter().map(|&i| doc.deref(i)).collect()).unwrap_or_default())
    }

    /// `required` after `relaxRequired`, or `None` when absent (or removed).
    fn required(&self, doc: &Document, relax: Relax) -> Option<&[String]> {
        let slot = &self.required[usize::from(relax.read_only) | usize::from(relax.write_only) << 1];
        slot.get_or_init(|| self.read_required(doc, relax)).as_deref()
    }

    fn read_required(&self, doc: &Document, relax: Relax) -> Option<Vec<String>> {
        let required = self.get("required")?;
        if doc.node(required).kind != Kind::Array {
            return Some(Vec::new());
        }
        let mut names: Vec<String> = doc.array_items(required).iter().filter_map(|&n| doc.str_value(doc.deref(n)).map(|s| s.into_owned())).collect();
        if !relax.read_only && !relax.write_only {
            return Some(names);
        }
        let relaxed: Vec<&str> = self
            .properties(doc)
            .iter()
            .filter(|property| {
                let schema = doc.deref(property.schema);
                let flag = |key: &str| doc.get(schema, key).is_some_and(|v| is_true(doc, doc.deref(v)));
                (relax.read_only && flag("readOnly")) || (relax.write_only && flag("writeOnly"))
            })
            .map(|property| &*property.name)
            .collect();
        if relaxed.is_empty() {
            return Some(names);
        }
        names.retain(|n| !relaxed.contains(&n.as_str()));
        (!names.is_empty()).then_some(names)
    }
}

fn members(doc: &Document, object: Option<u32>) -> Vec<Property> {
    let Some(object) = object else { return Vec::new() };
    js::object_members(doc, object).into_iter().map(|(name, schema)| Property { name: name.into(), schema, always_valid: always_valid(doc, doc.deref(schema)) }).collect()
}

fn keyword_bit(keyword: &str) -> u64 {
    keyword_index(keyword).map_or(0, |i| 1 << i)
}

/// Each keyword the validator knows, numbered.
fn keyword_index(keyword: &str) -> Option<usize> {
    let index = match keyword {
        "$comment" => 0,
        "$ref" => 1,
        "type" => 2,
        "nullable" => 3,
        "const" => 4,
        "enum" => 5,
        "not" => 6,
        "anyOf" => 7,
        "oneOf" => 8,
        "allOf" => 9,
        "if" => 10,
        "then" => 11,
        "else" => 12,
        "maximum" => 13,
        "minimum" => 14,
        "exclusiveMaximum" => 15,
        "exclusiveMinimum" => 16,
        "multipleOf" => 17,
        "format" => 18,
        "maxLength" => 19,
        "minLength" => 20,
        "pattern" => 21,
        "maxItems" => 22,
        "minItems" => 23,
        "additionalItems" => 24,
        "items" => 25,
        "contains" => 26,
        "uniqueItems" => 27,
        "maxProperties" => 28,
        "minProperties" => 29,
        "required" => REQUIRED_INDEX,
        "propertyNames" => 31,
        "additionalProperties" => 32,
        "dependencies" => 33,
        "properties" => 34,
        "patternProperties" => 35,
        "prefixItems" => 36,
        "dependentRequired" => 37,
        "dependentSchemas" => 38,
        "$dynamicRef" => 39,
        "unevaluatedProperties" => 40,
        "minContains" => 41,
        "maxContains" => 42,
        _ => return None,
    };
    Some(index)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Group {
    Any,
    Number,
    String,
    Array,
    Object,
}

const GROUPS: [Group; 5] = [Group::Any, Group::Number, Group::String, Group::Array, Group::Object];

impl Group {
    /// The group's keywords, each with its bit.
    fn bits(self) -> &'static [(&'static str, u64)] {
        static BITS: std::sync::OnceLock<[Vec<(&'static str, u64)>; 5]> = std::sync::OnceLock::new();
        &BITS.get_or_init(|| GROUPS.map(|g| g.keywords().iter().map(|k| (*k, keyword_bit(k))).collect()))[self as usize]
    }

    fn mask(self) -> u64 {
        static MASKS: std::sync::OnceLock<[u64; 5]> = std::sync::OnceLock::new();
        MASKS.get_or_init(|| GROUPS.map(|g| g.bits().iter().fold(0, |acc, (_, bit)| acc | bit)))[self as usize]
    }

    fn keywords(self) -> &'static [&'static str] {
        match self {
            Group::Any => ANY,
            Group::Number => NUMBER,
            Group::String => STRING,
            Group::Array => ARRAY,
            Group::Object => OBJECT,
        }
    }

    fn type_name(self) -> Option<&'static str> {
        match self {
            Group::Any => None,
            Group::Number => Some("number"),
            Group::String => Some("string"),
            Group::Array => Some("array"),
            Group::Object => Some("object"),
        }
    }
}

pub struct Validator<'a> {
    pub schema_doc: &'a Document,
    /// Documents a `$ref` may name by URL (`$id`), such as the draft-04
    /// meta-schema the OpenAPI 2.0 schema points into.
    pub externals: &'a [(&'a str, &'a Document)],
    pub data_doc: &'a Document,
    hidden: Option<(u32, &'a str)>,
    pub cache: &'a Cache,
    pub relax: Relax,
    pub opts: Options,
    errors: Vec<Raised<'a>>,
    instance_path: Vec<Segment<'a>>,
    schema_path: SchemaPath<'a>,
    /// `$ref` targets entered on the way to the current data value. A ref
    /// back to one of them stays a plain `{"$ref": ...}` object, as the
    /// resolver leaves circular refs.
    data_refs: Vec<u32>,
    /// 2020-12 evaluated properties of the data object at each schema level
    /// being validated, for `unevaluatedProperties`.
    evaluated: Vec<Evaluated<'a>>,
    /// What the schema validated last evaluated, for its caller to merge.
    last_evaluated: Evaluated<'a>,
    /// `$dynamicAnchor`s met so far, outermost first: `$dynamicRef` uses the
    /// first one with its name, as AJV's `dynamicAnchors` does.
    anchors: Vec<(Rc<str>, &'a Document, u32)>,
}

/// Properties a schema evaluated (2020-12 annotations, as AJV tracks them).
#[derive(Default)]
struct Evaluated<'a> {
    all: bool,
    /// `properties` objects: every name in them is evaluated.
    listed: Vec<(&'a Document, u32)>,
    /// Members of the data object, by value node.
    members: HashSet<u32, IdHash>,
}

impl<'a> Evaluated<'a> {
    fn merge(&mut self, other: Evaluated<'a>) {
        self.all |= other.all;
        if self.all {
            return;
        }
        for (doc, properties) in other.listed {
            self.add_listed(doc, properties);
        }
        self.members.extend(other.members);
    }

    fn add_listed(&mut self, doc: &'a Document, properties: u32) {
        if !self.listed.iter().any(|(d, p)| std::ptr::eq(*d, doc) && *p == properties) {
            self.listed.push((doc, properties));
        }
    }

    fn contains(&self, name: &str, member: u32) -> bool {
        self.all || self.members.contains(&member) || self.listed.iter().any(|(doc, properties)| doc.get(*properties, name).is_some())
    }
}

/// Validates `data` against `schema` and returns AJV's errors (empty when
/// valid).
/// The documents a validation reads.
#[derive(Clone, Copy)]
pub struct Docs<'a> {
    /// Holds the schema.
    pub schema: &'a Document,
    /// Documents a `$ref` may name by URL.
    pub externals: &'a [(&'a str, &'a Document)],
    /// Holds the value being validated.
    pub data: &'a Document,
    /// A member of one data object to treat as absent, as when Spectral
    /// deletes an OAS 2 parameter's boolean `required` before validating.
    pub hidden: Option<(u32, &'a str)>,
}

pub fn validate<'a>(docs: Docs<'a>, cache: &'a Cache, relax: Relax, opts: Options, schema: u32, data: u32) -> Vec<AjvError> {
    let Docs { schema: schema_doc, externals, data: data_doc, hidden } = docs;
    let mut v = Validator {
        schema_doc,
        externals,
        data_doc,
        hidden,
        cache,
        relax,
        opts,
        errors: Vec::new(),
        instance_path: Vec::new(),
        schema_path: SchemaPath { base: Rc::new([]), steps: Vec::new() },
        data_refs: Vec::new(),
        evaluated: Vec::new(),
        last_evaluated: Evaluated::default(),
        anchors: Vec::new(),
    };
    let data = if opts.follow_data_refs { data_doc.deref(data) } else { data };
    v.data_refs.push(data);
    let _ = v.validate(schema, data, Ctx { composite: false, in_not: false, depth: 0 });
    v.errors.into_iter().map(Raised::report).collect()
}

/// `getJSONTypes(schema.type)` plus `null` for `nullable: true`.
pub fn schema_types(doc: &Document, schema: u32) -> Vec<String> {
    own_schema_types(doc, doc.deref(schema))
}

/// `schema_types` of the schema object itself, without following its `$ref`.
fn own_schema_types(doc: &Document, schema: u32) -> Vec<String> {
    schema_types_with(doc, schema, false)
}

/// `nullable: true`, or with `oas2` also `x-nullable: true`.
pub fn is_nullable(doc: &Document, schema: u32, oas2: bool) -> bool {
    let flag = |key: &str| doc.get(schema, key).map(|n| doc.deref(n)).is_some_and(|n| is_true(doc, n));
    flag("nullable") || (oas2 && flag("x-nullable"))
}

fn schema_types_with(doc: &Document, schema: u32, oas2: bool) -> Vec<String> {
    let mut types: Vec<String> = match doc.get(schema, "type").map(|t| doc.deref(t)) {
        // An empty one is none.
        Some(t) if doc.node(t).kind == Kind::String => doc.str_value(t).filter(|t| !t.is_empty()).map(|t| t.into_owned()).into_iter().collect(),
        Some(t) if doc.node(t).kind == Kind::Array => {
            doc.array_items(t).iter().filter_map(|&i| doc.str_value(doc.deref(i)).map(|s| s.into_owned())).collect()
        }
        _ => Vec::new(),
    };
    if is_nullable(doc, schema, oas2) && !types.iter().any(|t| t == "null") {
        types.push("null".to_string());
    }
    types
}

fn is_true(doc: &Document, id: u32) -> bool {
    doc.node(id).kind == Kind::Bool && doc.source[doc.node(id).start as usize..].starts_with("true")
}

fn is_false(doc: &Document, id: u32) -> bool {
    doc.node(id).kind == Kind::Bool && doc.source[doc.node(id).start as usize..].starts_with("false")
}

/// `{}` or `true`: AJV skips such subschemas entirely.
fn always_valid(doc: &Document, id: u32) -> bool {
    is_true(doc, id) || (doc.node(id).kind == Kind::Object && doc.object_entries(id).is_empty())
}

impl<'a> Validator<'a> {
    fn d(&self, data: u32) -> u32 {
        if !self.opts.follow_data_refs {
            return data;
        }
        match self.data_doc.ref_target(data) {
            Some((target, _)) if !self.data_refs.contains(&target) => target,
            _ => data,
        }
    }

    fn data_kind(&self, data: u32) -> Kind {
        self.data_doc.node(data).kind
    }

    fn matches_type(&self, data: u32, t: &str) -> bool {
        let kind = self.data_kind(data);
        match t {
            "number" => kind == Kind::Number,
            "integer" => kind == Kind::Number && {
                let v = js::number(self.data_doc, data);
                v.is_finite() && v.trunc() == v
            },
            "string" => kind == Kind::String,
            "boolean" => kind == Kind::Bool,
            "null" => kind == Kind::Null,
            "array" => kind == Kind::Array,
            "object" => kind == Kind::Object,
            _ => false,
        }
    }

    fn group_matches(&self, group: Group, data: u32) -> bool {
        group.type_name().is_none_or(|t| self.matches_type(data, t))
    }

    /// What `relaxRequired` removes here: nothing inside `not`.
    fn relax_in(&self, ctx: Ctx) -> Relax {
        if ctx.in_not { Relax::default() } else { self.relax }
    }

    /// Whether `keywords` has any of `mask`'s keywords, counting `required`
    /// only when `relaxRequired` leaves some of it.
    fn uses(&self, keywords: &Keywords, mask: u64, ctx: Ctx) -> bool {
        let used = keywords.bits & mask;
        used & !REQUIRED != 0 || (used != 0 && keywords.required(self.schema_doc, self.relax_in(ctx)).is_some())
    }

    fn push(&mut self, keyword: &'static str, schema_key: &[&'static str], message: String, params: Params) {
        let mut schema_path = self.schema_path.clone();
        schema_path.steps.extend(schema_key.iter().map(|k| Segment::Keyword(k)));
        self.errors.push(Raised { keyword, instance_path: self.instance_path.clone(), schema_path, message, params });
    }

    /// Records an error; outside composite rules it ends validation.
    fn fail(&mut self, ctx: Ctx, keyword: &'static str, message: String, params: Params) -> Flow {
        self.push(keyword, &[keyword], message, params);
        match ctx.composite || self.opts.all_errors {
            true => Ok(false),
            false => Err(Abort),
        }
    }

    fn type_error(&mut self, keywords: &Keywords, ctx: Ctx) -> Flow {
        let shown = match keywords.get("type") {
            Some(t) if self.schema_doc.node(t).kind == Kind::Array => {
                self.schema_doc.array_items(t).iter().filter_map(|&i| self.schema_doc.str_value(self.schema_doc.deref(i)).map(|s| s.into_owned())).collect::<Vec<_>>().join(",")
            }
            Some(t) => self.schema_doc.str_value(t).map(|s| s.into_owned()).unwrap_or_default(),
            None => String::new(),
        };
        self.fail(ctx, "type", format!("must be {shown}"), Params::default())
    }

    /// Validates in a child schema position: below `keyword` and, in it,
    /// `schema_key`. `data_key` is set when the data is a child too.
    fn sub(&mut self, schema: u32, data: u32, keyword: &'static str, schema_key: Option<Segment<'a>>, data_key: Option<Segment<'a>>, ctx: Ctx) -> Flow {
        let (schema_depth, data_depth) = (self.schema_path.steps.len(), self.instance_path.len());
        self.schema_path.steps.push(Segment::Keyword(keyword));
        self.schema_path.steps.extend(schema_key);
        self.instance_path.extend(data_key);
        let result = self.validate(schema, data, Ctx { depth: ctx.depth + 1, ..ctx });
        self.instance_path.truncate(data_depth);
        self.schema_path.steps.truncate(schema_depth);
        result
    }

    /// Whether the schema is one of AJV's own meta-schemas, which it compiles
    /// with `validateFormats` off.
    fn in_meta_schema(&self) -> bool {
        self.externals.iter().any(|(id, doc)| std::ptr::eq(*doc, self.schema_doc) && id.starts_with("https://json-schema.org/draft/2020-12/"))
    }

    /// Validates against `target` in another place, where `base` leads.
    fn jump(&mut self, doc: &'a Document, target: u32, base: Rc<[String]>, data: u32, ctx: Ctx) -> Flow {
        let saved_path = std::mem::replace(&mut self.schema_path, SchemaPath { base, steps: Vec::new() });
        let saved_doc = std::mem::replace(&mut self.schema_doc, doc);
        // It is a function of its own, which its first error ends, also when
        // a composite rule calls it.
        let result = match self.validate(target, data, Ctx { depth: ctx.depth + 1, composite: ctx.composite && self.opts.all_errors, ..ctx }) {
            Err(Abort) if ctx.composite => Ok(false),
            result => result,
        };
        self.schema_doc = saved_doc;
        self.schema_path = saved_path;
        self.merge_last();
        result
    }

    fn validate(&mut self, schema: u32, data: u32, ctx: Ctx) -> Flow {
        if ctx.depth > MAX_DEPTH {
            return Ok(true);
        }
        let schema = match self.opts.ref_as_keyword {
            true => schema,
            false => self.schema_doc.deref(schema),
        };
        let resolved = self.d(data);
        if resolved != data {
            self.data_refs.push(resolved);
            let result = self.validate_resolved(schema, resolved, ctx);
            self.data_refs.pop();
            return result;
        }
        self.validate_resolved(schema, data, ctx)
    }

    fn validate_resolved(&mut self, schema: u32, data: u32, ctx: Ctx) -> Flow {
        let is_object = self.schema_doc.node(schema).kind == Kind::Object;
        let keywords = is_object.then(|| self.cache.keywords(self.schema_doc, schema, self.opts));
        if !self.opts.draft2020 {
            return self.validate_schema_object(keywords.as_deref(), schema, data, ctx);
        }
        if let Some(anchor) = keywords.as_ref().and_then(|k| k.dynamic_anchor.clone())
            && !self.anchors.iter().any(|(name, _, _)| *name == anchor)
        {
            self.anchors.push((anchor, self.schema_doc, schema));
        }
        self.evaluated.push(Evaluated::default());
        let result = self.validate_schema_object(keywords.as_deref(), schema, data, ctx);
        self.last_evaluated = self.evaluated.pop().unwrap_or_default();
        result
    }

    /// Takes what the last subschema evaluated into this level.
    fn merge_last(&mut self) {
        let last = std::mem::take(&mut self.last_evaluated);
        if let Some(top) = self.evaluated.last_mut() {
            top.merge(last);
        }
    }

    /// Marks every name in a schema's `properties` as evaluated.
    fn mark_listed(&mut self, properties: u32) {
        let doc = self.schema_doc;
        if let Some(top) = self.evaluated.last_mut() {
            top.add_listed(doc, properties);
        }
    }

    fn mark_member(&mut self, member: u32) {
        if let Some(top) = self.evaluated.last_mut() {
            top.members.insert(member);
        }
    }

    fn mark_all(&mut self) {
        if let Some(top) = self.evaluated.last_mut() {
            top.all = true;
        }
    }

    /// `keywords` is set when the schema is an object.
    fn validate_schema_object(&mut self, keywords: Option<&Keywords>, schema: u32, data: u32, ctx: Ctx) -> Flow {
        // A boolean schema: `true` accepts everything, `false` nothing.
        if is_false(self.schema_doc, schema) {
            self.push("false schema", &[], "boolean schema is false".into(), Params::default());
            return match ctx.composite || self.opts.all_errors {
                true => Ok(false),
                false => Err(Abort),
            };
        }
        let Some(keywords) = keywords else { return Ok(true) };
        let start = self.errors.len();
        let types = &keywords.types;
        let single_type_has_rules = keywords.single_type.is_some_and(|g| self.uses(keywords, g.mask(), ctx));
        let check_types = !types.is_empty() && !single_type_has_rules;
        if check_types && !types.iter().any(|t| self.matches_type(data, t)) {
            self.type_error(keywords, ctx)?;
        }
        for group in GROUPS {
            if !self.uses(keywords, group.mask(), ctx) {
                continue;
            }
            if self.group_matches(group, data) {
                for (keyword, bit) in group.bits() {
                    if self.uses(keywords, *bit, ctx) && !self.keyword(group, keyword, keywords, schema, data, ctx)? && !self.opts.all_errors {
                        break;
                    }
                }
            } else if keywords.single_type == Some(group) && !check_types {
                self.type_error(keywords, ctx)?;
            }
            if self.errors.len() != start && !self.opts.all_errors {
                return Ok(false);
            }
        }
        if self.opts.all_errors {
            self.error_message(keywords, data);
        }
        Ok(self.errors.len() == start)
    }

    /// Runs one keyword; `Ok(false)` when it failed (errors recorded).
    fn keyword(&mut self, group: Group, keyword: &str, keywords: &Keywords, schema: u32, data: u32, ctx: Ctx) -> Flow {
        let sd = self.schema_doc;
        let value = keywords.get(keyword);
        let number = |id: u32| js::number(sd, id);
        match (group, keyword) {
            (Group::Any, "$ref") if self.opts.ref_as_keyword => {
                let Some(reference) = keywords.reference.get_or_init(|| self.resolve_ref(schema)) else { return Ok(true) };
                let target_doc = reference.external.map_or(sd, |i| self.externals[i].1);
                self.jump(target_doc, reference.target, reference.path.clone(), data, ctx)
            }
            // `#name`: the outermost `$dynamicAnchor` of that name met so far,
            // or the root of the current document.
            (Group::Any, "$dynamicRef") => {
                let Some(reference) = value.and_then(|v| sd.str_value(v)) else { return Ok(true) };
                let Some(name) = reference.strip_prefix('#') else { return Ok(true) };
                let (target_doc, target) = self.anchors.iter().find(|(n, _, _)| **n == *name).map_or((sd, sd.root), |(_, d, node)| (*d, *node));
                self.jump(target_doc, target, Rc::new([]), data, ctx)
            }
            (Group::Any, "const") => {
                let expected = value.unwrap_or(schema);
                match self.equal(expected, data) {
                    true => Ok(true),
                    false => self.fail(ctx, "const", "must be equal to constant".into(), Params::default()),
                }
            }
            (Group::Any, "enum") => {
                if value.is_none_or(|v| sd.node(v).kind != Kind::Array) {
                    return Ok(true);
                }
                let allowed = keywords.allowed(sd);
                if allowed.iter().any(|&a| self.equal(a, data)) {
                    return Ok(true);
                }
                let allowed_values = allowed
                    .iter()
                    .map(|&a| Allowed {
                        json: js::json_stringify(sd, a),
                        string: sd.str_value(a).map(|s| s.into_owned()),
                        identity: matches!(sd.node(a).kind, Kind::Object | Kind::Array).then_some(a),
                    })
                    .collect();
                self.fail(ctx, "enum", "must be equal to one of the allowed values".into(), Params { allowed_values, ..Params::default() })
            }
            (Group::Any, "not") => {
                let Some(not) = value else { return Ok(true) };
                if always_valid(sd, not) {
                    return self.fail(ctx, "not", "must NOT be valid".into(), Params::default());
                }
                let start = self.errors.len();
                let valid = self.sub(not, data, "not", None, None, Ctx { composite: true, in_not: true, ..ctx })?;
                self.errors.truncate(start);
                match valid {
                    true => self.fail(ctx, "not", "must NOT be valid".into(), Params::default()),
                    false => Ok(true),
                }
            }
            (Group::Any, "anyOf") => {
                let Some(list) = value else { return Ok(true) };
                let start = self.errors.len();
                let mut any_valid = false;
                for (i, &branch) in sd.array_items(list).iter().enumerate() {
                    if self.sub(branch, data, "anyOf", Some(Segment::Index(i)), None, Ctx { composite: true, ..ctx })? {
                        any_valid = true;
                        self.merge_last();
                        // With evaluated-property tracking (2020-12) AJV keeps
                        // going to collect every passing branch's properties.
                        if !self.opts.draft2020 {
                            break;
                        }
                    }
                }
                if any_valid {
                    self.errors.truncate(start);
                    return Ok(true);
                }
                self.fail(ctx, "anyOf", "must match a schema in anyOf".into(), Params::default())
            }
            (Group::Any, "oneOf") => {
                let Some(list) = value else { return Ok(true) };
                let start = self.errors.len();
                let mut passing: Option<usize> = None;
                let mut two = false;
                for (i, &branch) in sd.array_items(list).iter().enumerate() {
                    if self.sub(branch, data, "oneOf", Some(Segment::Index(i)), None, Ctx { composite: true, ..ctx })? {
                        self.merge_last();
                        match passing {
                            Some(_) => {
                                two = true;
                                break;
                            }
                            None => passing = Some(i),
                        }
                    }
                }
                if passing.is_some() && !two {
                    self.errors.truncate(start);
                    return Ok(true);
                }
                self.fail(ctx, "oneOf", "must match exactly one schema in oneOf".into(), Params { passing_schemas_is_array: two, ..Params::default() })
            }
            (Group::Any, "allOf") => {
                let Some(list) = value else { return Ok(true) };
                let mut ok = true;
                for (i, &branch) in sd.array_items(list).iter().enumerate() {
                    let valid = self.sub(branch, data, "allOf", Some(Segment::Index(i)), None, ctx)?;
                    self.merge_last();
                    if !valid {
                        ok = false;
                        if !self.opts.all_errors {
                            break;
                        }
                    }
                }
                Ok(ok)
            }
            (Group::Any, "if") => {
                let (Some(if_schema), then, otherwise) = (value, keywords.get("then"), keywords.get("else")) else { return Ok(true) };
                if then.is_none() && otherwise.is_none() {
                    return Ok(true);
                }
                let start = self.errors.len();
                let if_valid = self.sub(if_schema, data, "if", None, None, Ctx { composite: true, ..ctx })?;
                self.merge_last();
                self.errors.truncate(start);
                let (clause, clause_schema) = if if_valid { ("then", then) } else { ("else", otherwise) };
                let Some(clause_schema) = clause_schema else { return Ok(true) };
                match self.sub(clause_schema, data, clause, None, None, ctx)? {
                    true => {
                        self.merge_last();
                        Ok(true)
                    }
                    false => self.fail(ctx, "if", format!(r#"must match "{clause}" schema"#), Params::default()),
                }
            }
            (Group::Number, "maximum" | "minimum") => {
                let Some(limit) = value.filter(|&v| sd.node(v).kind == Kind::Number).map(number) else { return Ok(true) };
                let exclusive_key = if keyword == "maximum" { "exclusiveMaximum" } else { "exclusiveMinimum" };
                let exclusive = !self.opts.draft2020 && keywords.get(exclusive_key).is_some_and(|e| crate::rules::js_truthy(sd, e));
                let v = js::number(self.data_doc, data);
                let (ok, op) = match (keyword, exclusive) {
                    ("maximum", false) => (v <= limit, "<="),
                    ("maximum", true) => (v < limit, "<"),
                    (_, false) => (v >= limit, ">="),
                    (_, true) => (v > limit, ">"),
                };
                match ok {
                    true => Ok(true),
                    false => self.fail_as(ctx, if keyword == "maximum" { "maximum" } else { "minimum" }, format!("must be {op} {}", js::number_to_string(limit))),
                }
            }
            (Group::Number, "exclusiveMaximum" | "exclusiveMinimum") if self.opts.draft2020 => {
                let Some(limit) = value.filter(|&v| sd.node(v).kind == Kind::Number).map(number) else { return Ok(true) };
                let v = js::number(self.data_doc, data);
                let (ok, op, kw) = if keyword == "exclusiveMaximum" { (v < limit, "<", "exclusiveMaximum") } else { (v > limit, ">", "exclusiveMinimum") };
                match ok {
                    true => Ok(true),
                    false => self.fail_as(ctx, kw, format!("must be {op} {}", js::number_to_string(limit))),
                }
            }
            (Group::Number, "multipleOf") => {
                let Some(m) = value.filter(|&v| sd.node(v).kind == Kind::Number).map(number) else { return Ok(true) };
                let q = js::number(self.data_doc, data) / m;
                let ok = m != 0.0 && js_parse_int_of_number(q) == Some(q);
                match ok {
                    true => Ok(true),
                    false => self.fail(ctx, "multipleOf", format!("must be multiple of {}", js::number_to_string(m)), Params::default()),
                }
            }
            (Group::Number | Group::String, "format") => {
                let Some(name) = value.and_then(|v| sd.str_value(v)) else { return Ok(true) };
                let wanted = if group == Group::Number { FormatType::Number } else { FormatType::String };
                if self.opts.ignore_formats || self.in_meta_schema() || formats::format_type(&name) != Some(wanted) {
                    return Ok(true);
                }
                let ok = match wanted {
                    FormatType::Number => formats::check_number(&name, js::number(self.data_doc, data)),
                    FormatType::String => formats::check_string(self.cache, &name, &self.data_doc.str_value(data).unwrap_or_default()),
                };
                match ok {
                    true => Ok(true),
                    false => self.fail(ctx, "format", format!(r#"must match format "{name}""#), Params::default()),
                }
            }
            (Group::String, "maxLength" | "minLength") => {
                let Some(limit) = value.filter(|&v| sd.node(v).kind == Kind::Number).map(number) else { return Ok(true) };
                let len = js::ucs2_length(&self.data_doc.str_value(data).unwrap_or_default()) as f64;
                let (ok, comparison) = if keyword == "maxLength" { (len <= limit, "more") } else { (len >= limit, "fewer") };
                match ok {
                    true => Ok(true),
                    false => self.fail_as(ctx, if keyword == "maxLength" { "maxLength" } else { "minLength" }, format!("must NOT have {comparison} than {} characters", js::number_to_string(limit))),
                }
            }
            (Group::String, "pattern") => {
                let Some(pattern) = value.and_then(|v| sd.str_value(v)) else { return Ok(true) };
                let flags = if self.opts.unicode_patterns { "u" } else { "" };
                match self.cache.test(&pattern, flags, &self.data_doc.str_value(data).unwrap_or_default()) {
                    true => Ok(true),
                    false => self.fail(ctx, "pattern", format!(r#"must match pattern "{pattern}""#), Params::default()),
                }
            }
            (Group::Array, "maxItems" | "minItems") => {
                let Some(limit) = value.filter(|&v| sd.node(v).kind == Kind::Number).map(number) else { return Ok(true) };
                let len = self.data_doc.array_items(data).len() as f64;
                let (ok, comparison) = if keyword == "maxItems" { (len <= limit, "more") } else { (len >= limit, "fewer") };
                match ok {
                    true => Ok(true),
                    false => self.fail_as(ctx, if keyword == "maxItems" { "maxItems" } else { "minItems" }, format!("must NOT have {comparison} than {} items", js::number_to_string(limit))),
                }
            }
            (Group::Array, "additionalItems") => {
                let Some(items) = keywords.get("items").filter(|&i| sd.node(i).kind == Kind::Array) else { return Ok(true) };
                let Some(additional) = value else { return Ok(true) };
                let n = sd.array_items(items).len();
                let data_items: Vec<u32> = self.data_doc.array_items(data).to_vec();
                if is_false(sd, additional) {
                    return match data_items.len() > n {
                        true => self.fail(ctx, "additionalItems", format!("must NOT have more than {n} items"), Params::default()),
                        false => Ok(true),
                    };
                }
                if always_valid(sd, additional) {
                    return Ok(true);
                }
                let mut ok = true;
                for (i, &item) in data_items.iter().enumerate().skip(n) {
                    if !self.sub(additional, item, "additionalItems", None, Some(Segment::Index(i)), ctx)? {
                        ok = false;
                        if !self.opts.all_errors {
                            break;
                        }
                    }
                }
                Ok(ok)
            }
            (Group::Array, "prefixItems") => {
                let Some(tuple) = value.filter(|&v| sd.node(v).kind == Kind::Array) else { return Ok(true) };
                let tuple: Vec<u32> = sd.array_items(tuple).to_vec();
                let data_items: Vec<u32> = self.data_doc.array_items(data).to_vec();
                let mut ok = true;
                for (i, (&item_schema, &item)) in tuple.iter().zip(&data_items).enumerate() {
                    if !self.sub(item_schema, item, "prefixItems", Some(Segment::Index(i)), Some(Segment::Index(i)), ctx)? {
                        ok = false;
                        if !self.opts.all_errors {
                            break;
                        }
                    }
                }
                Ok(ok)
            }
            // 2020-12 `items` after `prefixItems`: the rest of the array.
            (Group::Array, "items") if self.opts.draft2020 && keywords.get("prefixItems").is_some() => {
                let Some(items) = value else { return Ok(true) };
                let n = keywords.get("prefixItems").map_or(0, |p| sd.array_items(p).len());
                let data_items: Vec<u32> = self.data_doc.array_items(data).to_vec();
                if is_false(sd, items) {
                    return match data_items.len() > n {
                        true => self.fail(ctx, "items", format!("must NOT have more than {n} items"), Params::default()),
                        false => Ok(true),
                    };
                }
                if always_valid(sd, sd.deref(items)) {
                    return Ok(true);
                }
                let mut ok = true;
                for (i, &item) in data_items.iter().enumerate().skip(n) {
                    if !self.sub(items, item, "items", None, Some(Segment::Index(i)), ctx)? {
                        ok = false;
                        if !self.opts.all_errors {
                            break;
                        }
                    }
                }
                Ok(ok)
            }
            (Group::Array, "items") => {
                let Some(items) = value else { return Ok(true) };
                let data_items: Vec<u32> = self.data_doc.array_items(data).to_vec();
                let mut ok = true;
                match sd.node(items).kind {
                    Kind::Array => {
                        let tuple: Vec<u32> = sd.array_items(items).to_vec();
                        for (i, (&item_schema, &item)) in tuple.iter().zip(&data_items).enumerate() {
                            if !self.sub(item_schema, item, "items", Some(Segment::Index(i)), Some(Segment::Index(i)), ctx)? {
                                ok = false;
                                if !self.opts.all_errors {
                                    break;
                                }
                            }
                        }
                    }
                    _ if always_valid(sd, sd.deref(items)) => {}
                    _ => {
                        for (i, &item) in data_items.iter().enumerate() {
                            if !self.sub(items, item, "items", None, Some(Segment::Index(i)), ctx)? {
                                ok = false;
                                if !self.opts.all_errors {
                                    break;
                                }
                            }
                        }
                    }
                }
                Ok(ok)
            }
            (Group::Array, "contains") => {
                let Some(contains) = value else { return Ok(true) };
                let limit = |keyword: &str| keywords.get(keyword).filter(|&v| sd.node(v).kind == Kind::Number).map(number);
                let (min, max) = (limit("minContains").unwrap_or(1.0), limit("maxContains"));
                // AJV ignores the keyword then.
                if min == 0.0 && max.is_none() {
                    return Ok(true);
                }
                let start = self.errors.len();
                let data_items: Vec<u32> = self.data_doc.array_items(data).to_vec();
                let mut valid = min == 0.0;
                if max.is_some_and(|max| min > max) {
                    valid = false;
                } else if always_valid(sd, sd.deref(contains)) {
                    let count = data_items.len() as f64;
                    valid = count >= min && max.is_none_or(|max| count <= max);
                } else {
                    let mut count = 0.0;
                    for (i, &item) in data_items.iter().enumerate() {
                        if !self.sub(contains, item, "contains", None, Some(Segment::Index(i)), Ctx { composite: true, ..ctx })? {
                            continue;
                        }
                        count += 1.0;
                        let too_many = max.is_some_and(|max| count > max);
                        valid = count >= min && !too_many;
                        if too_many || (valid && max.is_none()) {
                            break;
                        }
                    }
                }
                if valid {
                    self.errors.truncate(start);
                    return Ok(true);
                }
                // The items' own errors stay where errors collect.
                if !ctx.composite && !self.opts.all_errors {
                    self.errors.truncate(start);
                }
                let min = js::number_to_string(min);
                let message = match max.map(js::number_to_string) {
                    None => format!("must contain at least {min} valid item(s)"),
                    Some(max) => format!("must contain at least {min} and no more than {max} valid item(s)"),
                };
                self.fail(ctx, "contains", message, Params::default())
            }
            (Group::Array, "uniqueItems") => {
                if !value.is_some_and(|v| is_true(sd, v)) {
                    return Ok(true);
                }
                let items: Vec<u32> = self.data_doc.array_items(data).iter().map(|&i| self.d(i)).collect();
                if items.len() < 2 {
                    return Ok(true);
                }
                let item_types = keywords.get("items").filter(|&i| sd.node(i).kind == Kind::Object).map(|i| schema_types(sd, i)).unwrap_or_default();
                let optimise = !item_types.is_empty() && !item_types.iter().any(|t| t == "object" || t == "array");
                let pair = match optimise {
                    true => self.duplicate_by_key(&items, &item_types),
                    false => (0..items.len()).rev().find_map(|i| (0..i).rev().find(|&j| self.data_equal(items[i], items[j])).map(|j| (i, j))),
                };
                match pair {
                    None => Ok(true),
                    Some((i, j)) => self.fail(ctx, "uniqueItems", format!("must NOT have duplicate items (items ## {j} and {i} are identical)"), Params::default()),
                }
            }
            (Group::Object, "maxProperties" | "minProperties") => {
                let Some(limit) = value.filter(|&v| sd.node(v).kind == Kind::Number).map(number) else { return Ok(true) };
                let count = self.data_members(data).len() as f64;
                let (ok, comparison) = if keyword == "maxProperties" { (count <= limit, "more") } else { (count >= limit, "fewer") };
                match ok {
                    true => Ok(true),
                    false => self.fail_as(ctx, if keyword == "maxProperties" { "maxProperties" } else { "minProperties" }, format!("must NOT have {comparison} than {} properties", js::number_to_string(limit))),
                }
            }
            (Group::Object, "required") => {
                let names = keywords.required(sd, self.relax_in(ctx)).unwrap_or_default();
                let mut ok = true;
                for name in names {
                    if self.has_property(data, name) {
                        continue;
                    }
                    self.fail(ctx, "required", format!("must have required property '{name}'"), Params { missing_property: Some(name.clone()), ..Params::default() })?;
                    ok = false;
                    if !self.opts.all_errors {
                        break;
                    }
                }
                Ok(ok)
            }
            (Group::Object, "additionalProperties") => {
                let Some(additional) = value else { return Ok(true) };
                self.mark_all();
                if always_valid(sd, sd.deref(additional)) {
                    return Ok(true);
                }
                let mut ok = true;
                let known = keywords.get("properties");
                let patterns = keywords.pattern_properties(sd);
                for (key, child) in self.data_members(data) {
                    let flags = if self.opts.unicode_patterns { "u" } else { "" };
                    if known.is_some_and(|p| sd.get(p, &key).is_some()) || patterns.iter().any(|p| self.cache.test(&p.name, flags, &key)) {
                        continue;
                    }
                    let valid = match is_false(sd, additional) {
                        true => self.fail(ctx, "additionalProperties", "must NOT have additional properties".into(), Params { additional_property: Some(key.into_owned()), ..Params::default() })?,
                        false => self.sub(additional, child, "additionalProperties", None, Some(Segment::Key(key)), ctx)?,
                    };
                    if !valid {
                        ok = false;
                        if !self.opts.all_errors {
                            break;
                        }
                    }
                }
                Ok(ok)
            }
            (Group::Object, "dependentRequired") => {
                let Some(deps) = value else { return Ok(true) };
                let mut ok = true;
                for (property, dep) in js::object_members(sd, deps) {
                    let dep = sd.deref(dep);
                    if !self.has_property(data, &property) {
                        continue;
                    }
                    let names: Vec<String> = sd.array_items(dep).iter().filter_map(|&n| sd.str_value(sd.deref(n)).map(|s| s.into_owned())).collect();
                    if names.is_empty() || names.iter().all(|n| self.has_property(data, n)) {
                        continue;
                    }
                    let noun = if names.len() == 1 { "property" } else { "properties" };
                    self.fail(ctx, "dependentRequired", format!("must have {noun} {} when property {property} is present", names.join(", ")), Params::default())?;
                    ok = false;
                    if !self.opts.all_errors {
                        return Ok(false);
                    }
                }
                Ok(ok)
            }
            (Group::Object, "dependentSchemas") => {
                let Some(deps) = value else { return Ok(true) };
                let mut ok = true;
                for (property, dep) in js::object_members(sd, deps) {
                    if always_valid(sd, sd.deref(dep)) || !self.has_property(data, &property) {
                        continue;
                    }
                    if self.sub(dep, data, "dependentSchemas", Some(Segment::Key(property)), None, ctx)? {
                        self.merge_last();
                    } else {
                        ok = false;
                        if !self.opts.all_errors {
                            break;
                        }
                    }
                }
                Ok(ok)
            }
            (Group::Object, "dependencies") => {
                let Some(deps) = value else { return Ok(true) };
                let members = js::object_members(sd, deps);
                let mut ok = true;
                for (property, dep) in &members {
                    let dep = sd.deref(*dep);
                    if sd.node(dep).kind != Kind::Array || !self.has_property(data, property) {
                        continue;
                    }
                    let names: Vec<String> = sd.array_items(dep).iter().filter_map(|&n| sd.str_value(sd.deref(n)).map(|s| s.into_owned())).collect();
                    if names.is_empty() {
                        continue;
                    }
                    if names.iter().any(|n| !self.has_property(data, n)) {
                        let noun = if names.len() == 1 { "property" } else { "properties" };
                        self.fail(ctx, "dependencies", format!("must have {noun} {} when property {property} is present", names.join(", ")), Params::default())?;
                        ok = false;
                        if !self.opts.all_errors {
                            return Ok(false);
                        }
                    }
                }
                for (property, dep) in &members {
                    let dep = sd.deref(*dep);
                    if sd.node(dep).kind == Kind::Array || always_valid(sd, dep) || !self.has_property(data, property) {
                        continue;
                    }
                    if !self.sub(dep, data, "dependencies", Some(Segment::Key(property.clone())), None, ctx)? {
                        ok = false;
                        if !self.opts.all_errors {
                            break;
                        }
                    }
                }
                Ok(ok)
            }
            (Group::Object, "properties") => {
                let Some(properties) = value else { return Ok(true) };
                let mut ok = true;
                self.mark_listed(properties);
                for Property { name, schema, always_valid } in keywords.properties(sd) {
                    if *always_valid || self.hidden == Some((data, name)) {
                        continue;
                    }
                    let Some(child) = self.data_doc.get(data, name) else { continue };
                    let segment = || Some(Segment::Name(name.clone()));
                    if !self.sub(*schema, child, "properties", segment(), segment(), ctx)? {
                        ok = false;
                        if !self.opts.all_errors {
                            break;
                        }
                    }
                }
                Ok(ok)
            }
            (Group::Object, "patternProperties") => {
                let data_members = self.data_members(data);
                let flags = if self.opts.unicode_patterns { "u" } else { "" };
                let mut ok = true;
                for Property { name: pattern, schema: pattern_schema, always_valid } in keywords.pattern_properties(sd) {
                    for (key, child) in &data_members {
                        if !self.cache.test(pattern, flags, key) {
                            continue;
                        }
                        // Matching keys count as evaluated even when the
                        // pattern's schema is always valid.
                        self.mark_member(*child);
                        if !always_valid && !self.sub(*pattern_schema, *child, "patternProperties", Some(Segment::Name(pattern.clone())), Some(Segment::Key(key.clone())), ctx)? {
                            ok = false;
                            if !self.opts.all_errors {
                                return Ok(false);
                            }
                        }
                    }
                }
                Ok(ok)
            }
            (Group::Object, "unevaluatedProperties") => {
                let Some(rest) = value else { return Ok(true) };
                // This level ends up with all properties evaluated.
                let evaluated = self.evaluated.last_mut().map(std::mem::take).unwrap_or_default();
                let mut ok = true;
                if !always_valid(sd, sd.deref(rest)) {
                    for (key, child) in self.data_members(data) {
                        if evaluated.contains(&key, child) {
                            continue;
                        }
                        let valid = match is_false(sd, rest) {
                            true => self.fail(ctx, "unevaluatedProperties", "must NOT have unevaluated properties".into(), Params::default())?,
                            false => self.sub(rest, child, "unevaluatedProperties", None, Some(Segment::Key(key)), ctx)?,
                        };
                        if !valid {
                            ok = false;
                            if !self.opts.all_errors {
                                break;
                            }
                        }
                    }
                }
                self.mark_all();
                Ok(ok)
            }
            (Group::Object, "propertyNames") => {
                let Some(names_schema) = value else { return Ok(true) };
                if always_valid(sd, names_schema) {
                    return Ok(true);
                }
                let mut ok = true;
                for (key, _) in self.data_members(data) {
                    let Some(problems) = self.name_errors(names_schema, &key, ctx) else { continue };
                    for AjvError { keyword, schema_path, message, params, .. } in problems {
                        let schema_path = SchemaPath { base: schema_path.into(), steps: Vec::new() };
                        self.errors.push(Raised { keyword, instance_path: self.instance_path.clone(), schema_path, message, params });
                    }
                    self.fail(ctx, "propertyNames", "property name must be valid".into(), Params::default())?;
                    ok = false;
                    if !self.opts.all_errors {
                        break;
                    }
                }
                Ok(ok)
            }
            _ => Ok(true),
        }
    }

    /// `ajv-errors`' post keyword `errorMessage`, in its processing order:
    /// - keyword messages (`{"required": "..."}`) replace errors this schema
    ///   raised directly with that keyword;
    /// - child messages (`{"properties": {"name": "..."}}`, `{"items": [...]}`)
    ///   replace every error under that child of the data;
    /// - a string, or `_` in the object form, replaces the remaining errors
    ///   from this schema and below.
    ///
    /// Replaced errors are removed and the new ones appended.
    fn error_message(&mut self, keywords: &Keywords, data: u32) {
        let sd = self.schema_doc;
        let Some(config) = keywords.error_message else { return };
        if self.errors.is_empty() {
            return;
        }
        let here_schema = self.schema_path.clone();
        let here_instance = self.instance_path.clone();
        let mut used = vec![false; self.errors.len()];
        let mut added: Vec<Raised<'a>> = Vec::new();
        let new_error = |message: String, instance_path: Vec<Segment<'a>>| {
            let mut schema_path = here_schema.clone();
            schema_path.steps.push(Segment::Keyword("errorMessage"));
            Raised { keyword: "errorMessage", instance_path, schema_path, message, params: Params::default() }
        };
        let mut all_message: Option<String> = None;
        match sd.node(config).kind {
            Kind::String => all_message = sd.str_value(config).map(|m| m.into_owned()),
            Kind::Object => {
                let members = js::object_members(sd, config);
                // Keyword messages.
                for (keyword, message) in &members {
                    if keyword == "properties" || keyword == "items" {
                        continue;
                    }
                    let Some(message) = sd.str_value(*message).map(|m| m.into_owned()) else { continue };
                    let mut matched = false;
                    for (i, e) in self.errors.iter().enumerate() {
                        let direct = e.schema_path.len() == here_schema.len() + 1 && e.schema_path.starts_with(&here_schema);
                        if !used[i] && e.keyword != "errorMessage" && e.keyword == keyword && e.instance_path == here_instance && direct {
                            used[i] = true;
                            matched = true;
                        }
                    }
                    if matched {
                        added.push(new_error(message, here_instance.clone()));
                    }
                }
                // Child messages, for the data's own kind of children.
                let data_kind = self.data_doc.node(data).kind;
                let children: Vec<(Segment<'a>, String)> = members
                    .iter()
                    .filter(|(k, _)| (k == "properties" && data_kind == Kind::Object) || (k == "items" && data_kind == Kind::Array))
                    .flat_map(|(k, v)| match k.as_ref() {
                        "properties" => js::object_members(sd, *v).into_iter().filter_map(|(name, m)| sd.str_value(m).map(|m| (Segment::Key(name), m.into_owned()))).collect::<Vec<_>>(),
                        _ => sd.array_items(*v).iter().enumerate().filter_map(|(i, &m)| sd.str_value(m).map(|m| (Segment::Index(i), m.into_owned()))).collect(),
                    })
                    .collect();
                for (child, message) in &children {
                    let mut matched = false;
                    for (i, e) in self.errors.iter().enumerate() {
                        let under_child = e.instance_path.len() > here_instance.len()
                            && e.instance_path.starts_with(&here_instance)
                            && e.instance_path[here_instance.len()] == *child;
                        if !used[i] && e.keyword != "errorMessage" && under_child {
                            used[i] = true;
                            matched = true;
                        }
                    }
                    if matched {
                        added.push(new_error(message.clone(), here_instance.iter().cloned().chain([child.clone()]).collect()));
                    }
                }
                all_message = members.iter().find(|(k, _)| k == "_").and_then(|(_, m)| sd.str_value(*m)).map(|m| m.into_owned());
            }
            _ => {}
        }
        if let Some(message) = all_message {
            let mut matched = false;
            for (i, e) in self.errors.iter().enumerate() {
                let below_instance = e.instance_path.starts_with(&here_instance);
                let below_schema = e.schema_path.len() > here_schema.len() && e.schema_path.starts_with(&here_schema);
                if !used[i] && e.keyword != "errorMessage" && below_instance && below_schema {
                    used[i] = true;
                    matched = true;
                }
            }
            if matched {
                added.push(new_error(message, here_instance.clone()));
            }
        }
        let mut index = 0;
        self.errors.retain(|_| {
            index += 1;
            !used[index - 1]
        });
        self.errors.extend(added);
    }

    /// A schema's `$ref`: a local pointer, or `<url>#<pointer>` into a
    /// registered document.
    fn resolve_ref(&self, schema: u32) -> Option<Reference> {
        let sd = self.schema_doc;
        let reference = sd.str_value(sd.get(schema, "$ref")?)?.into_owned();
        let (base, fragment) = reference.split_once('#').unwrap_or((reference.as_str(), ""));
        // A relative reference, such as `meta/core`, is next to its document.
        let directory = || {
            let id = sd.str_value(sd.get(sd.root, "$id")?)?;
            id.rfind('/').map(|i| id[..i].to_string())
        };
        let url = match base.contains("://") {
            true => base.to_string(),
            false => directory().map_or(base.to_string(), |directory| format!("{directory}/{base}")),
        };
        let external = match base {
            "" => None,
            _ => Some(self.externals.iter().position(|(id, _)| id.trim_end_matches('#') == url)?),
        };
        let doc = external.map_or(sd, |i| self.externals[i].1);
        let path = crate::doc::pointer_to_path(&format!("#{fragment}"))?;
        Some(Reference { external, target: doc.node_at(&path)?, path: path.into() })
    }

    /// `propertyNames` for one key, as a string value of its own: `None` when
    /// it is valid, else its errors. Their schema paths are complete.
    fn name_errors(&self, schema: u32, key: &str, ctx: Ctx) -> Option<Vec<AjvError>> {
        let name = Document::parse_json(crate::lint::json_quote(key)).ok()?;
        let base: Vec<String> = self.schema_path.segments().map(Cow::into_owned).chain(["propertyNames".to_string()]).collect();
        let mut v = Validator {
            schema_doc: self.schema_doc,
            externals: self.externals,
            data_doc: &name,
            hidden: None,
            cache: self.cache,
            relax: self.relax,
            opts: self.opts,
            errors: Vec::new(),
            instance_path: Vec::new(),
            schema_path: SchemaPath { base: base.into(), steps: Vec::new() },
            data_refs: Vec::new(),
            evaluated: Vec::new(),
            last_evaluated: Evaluated::default(),
            anchors: self.anchors.clone(),
        };
        match v.validate(schema, name.root, Ctx { composite: true, depth: ctx.depth + 1, ..ctx }) {
            Ok(true) => None,
            _ => Some(v.errors.into_iter().map(Raised::report).collect()),
        }
    }

    /// `fail` for keywords whose name is only known at runtime.
    fn fail_as(&mut self, ctx: Ctx, keyword: &'static str, message: String) -> Flow {
        self.fail(ctx, keyword, message, Params::default())
    }

    /// `data[name] !== undefined`: own keys, plus `Object.prototype` names,
    /// which every object has.
    fn has_property(&self, data: u32, name: &str) -> bool {
        if self.hidden == Some((data, name)) {
            return false;
        }
        self.data_doc.get(data, name).is_some() || crate::rules::OBJECT_PROTOTYPE_KEYS.contains(&name)
    }

    /// A data object's members, without the hidden one.
    fn data_members(&self, data: u32) -> Vec<(Cow<'a, str>, u32)> {
        let mut members = js::object_members(self.data_doc, data);
        if let Some((node, key)) = self.hidden
            && node == data
        {
            members.retain(|(k, _)| k != key);
        }
        members
    }

    /// AJV's optimised `uniqueItems` (primitive item types): scanning from
    /// the end, items keyed by their property-key string.
    fn duplicate_by_key(&self, items: &[u32], item_types: &[String]) -> Option<(usize, usize)> {
        let mut seen: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
        for i in (0..items.len()).rev() {
            let item = items[i];
            if !item_types.iter().any(|t| self.matches_type(item, t)) {
                continue;
            }
            let n = self.data_doc.node(item);
            let mut key = match n.kind {
                Kind::String => self.data_doc.str_value(item).unwrap_or_default().into_owned(),
                Kind::Number => js::number_to_string(js::number(self.data_doc, item)),
                _ => self.data_doc.source[n.start as usize..n.end as usize].to_string(),
            };
            if item_types.len() > 1 && n.kind == Kind::String {
                key.push('_');
            }
            if let Some(&j) = seen.get(&key) {
                return Some((i, j));
            }
            seen.insert(key, i);
        }
        None
    }

    /// Deep equality of a schema-document value and a data value.
    fn equal(&self, schema_value: u32, data: u32) -> bool {
        values_equal(self.schema_doc, schema_value, self.data_doc, data, self.opts.follow_data_refs, 0)
    }

    fn data_equal(&self, a: u32, b: u32) -> bool {
        values_equal(self.data_doc, a, self.data_doc, b, self.opts.follow_data_refs, 0)
    }
}

/// `fast-deep-equal` across two documents. Off `follow_refs`, a `$ref` is an
/// object like any other.
fn values_equal(da: &Document, a: u32, db: &Document, b: u32, follow_refs: bool, depth: u32) -> bool {
    if depth > MAX_DEPTH {
        return false;
    }
    let (a, b) = match follow_refs {
        true => (da.deref(a), db.deref(b)),
        false => (a, b),
    };
    let (na, nb) = (da.node(a), db.node(b));
    if na.kind != nb.kind {
        return false;
    }
    match na.kind {
        Kind::Null => true,
        Kind::Bool => is_true(da, a) == is_true(db, b),
        Kind::Number => js::number(da, a) == js::number(db, b),
        Kind::String => da.same_string(a, db, b),
        Kind::Array => {
            let (ia, ib) = (da.array_items(a), db.array_items(b));
            ia.len() == ib.len() && ia.iter().zip(ib).all(|(&x, &y)| values_equal(da, x, db, y, follow_refs, depth + 1))
        }
        Kind::Object => {
            let (ma, mb) = (js::object_members(da, a), js::object_members(db, b));
            ma.len() == mb.len()
                && ma.iter().all(|(k, va)| mb.iter().find(|(kb, _)| kb == k).is_some_and(|(_, vb)| values_equal(da, *va, db, *vb, follow_refs, depth + 1)))
        }
    }
}

/// `x === parseInt(x)` for a number `x`: `parseInt` reads the leading
/// integer of `String(x)`.
fn js_parse_int_of_number(x: f64) -> Option<f64> {
    let s = js::number_to_string(x);
    let (sign, rest) = match s.strip_prefix('-') {
        Some(r) => (-1.0, r),
        None => (1.0, s.as_str()),
    };
    let digits: String = rest.chars().take_while(char::is_ascii_digit).collect();
    digits.parse::<f64>().ok().map(|v| v * sign)
}
