//! Rules and the formats they apply to.
//!
//! In part translated from `@stoplight/spectral-rulesets` and
//! `@stoplight/spectral-functions`, and changed.
//! See THIRD_PARTY_NOTICES.md.

mod callbacks;
mod components;
mod document;
mod document_schema;
mod edge_cases;
mod examples;
mod oas;
mod operations;
mod optional;
mod positions;
mod schemas;
mod security;
mod servers;

use crate::doc::{Document, Kind};
pub use oas::OBJECT_PROTOTYPE_KEYS;

/// JavaScript truthiness of a JSON value.
pub fn js_truthy(doc: &Document, id: u32) -> bool {
    oas::is_truthy(doc, Some(id))
}

/// Spectral's document formats. `Oas3` holds for every 3.x document; the
/// minor-version formats only when `openapi` matches `^3\.N(\.[0-9]*)?$`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Format {
    Oas2,
    Oas3,
    Oas3_0,
    Oas3_1,
    Oas3_2,
}

/// What a rule function returns: a path in the document the rule reads and
/// a message. The linter maps the path back to the source and adds a range.
#[derive(Debug, PartialEq, Eq)]
pub struct Finding {
    pub path: Vec<String>,
    pub message: String,
}

pub struct Rule {
    pub code: &'static str,
    /// Spectral's numbering: 0 error, 1 warn, 2 info, 3 hint.
    pub severity: u8,
    /// The rule runs when the document has any of these formats.
    pub formats: &'static [Format],
    /// Spectral's `resolved`. When false the rule reads the document as
    /// written, so its paths are not mapped back through `$ref`s.
    pub resolved: bool,
    /// Off, it only runs when a ruleset says so.
    pub recommended: bool,
    pub run: fn(&Document) -> Vec<Finding>,
}

const OAS: &[Format] = &[Format::Oas2, Format::Oas3];
const OAS2: &[Format] = &[Format::Oas2];
const OAS3: &[Format] = &[Format::Oas3];
const OAS2_OAS3_0: &[Format] = &[Format::Oas2, Format::Oas3_0];
const OAS3_1_UP: &[Format] = &[Format::Oas3_1, Format::Oas3_2];

const fn rule(code: &'static str, severity: u8, formats: &'static [Format], run: fn(&Document) -> Vec<Finding>) -> Rule {
    Rule { code, severity, formats, resolved: true, recommended: true, run }
}

const fn unresolved(code: &'static str, severity: u8, formats: &'static [Format], run: fn(&Document) -> Vec<Finding>) -> Rule {
    Rule { code, severity, formats, resolved: false, recommended: true, run }
}

const fn optional(code: &'static str, formats: &'static [Format], run: fn(&Document) -> Vec<Finding>) -> Rule {
    Rule { code, severity: 1, formats, resolved: true, recommended: false, run }
}

/// The rules of `spectral:oas` (rulesets 1.23.1).
pub const SPECTRAL_OAS: &[Rule] = &[
    unresolved("array-items", 0, OAS, schemas::array_items),
    rule("duplicated-entry-in-enum", 1, OAS, schemas::duplicated_entry_in_enum),
    rule("info-contact", 1, OAS, oas::info_contact),
    rule("info-description", 1, OAS, document::info_description),
    unresolved("no-$ref-siblings", 0, OAS2_OAS3_0, schemas::no_ref_siblings),
    rule("no-eval-in-markdown", 1, OAS, schemas::no_eval_in_markdown),
    rule("no-script-tags-in-markdown", 1, OAS, schemas::no_script_tags_in_markdown),
    rule("oas2-anyOf", 1, OAS2, schemas::oas2_any_of),
    rule("oas2-api-host", 1, OAS2, document::oas2_api_host),
    rule("oas2-api-schemes", 1, OAS2, document::oas2_api_schemes),
    rule("oas2-discriminator", 0, OAS2, schemas::oas2_discriminator),
    rule("oas2-host-trailing-slash", 1, OAS2, document::oas2_host_trailing_slash),
    rule("oas2-oneOf", 1, OAS2, schemas::oas2_one_of),
    rule("oas2-operation-formData-consume-check", 1, OAS2, operations::oas2_operation_form_data_consume_check),
    rule("oas2-operation-security-defined", 1, OAS2, security::oas2_operation_security_defined),
    unresolved("oas2-schema", 0, OAS2, document_schema::oas2_schema),
    unresolved("oas2-unused-definition", 1, OAS2, components::oas2_unused_definition),
    rule("oas2-valid-media-example", 0, OAS2, examples::oas2_valid_media_example),
    rule("oas2-valid-schema-example", 0, OAS2, examples::oas2_valid_schema_example),
    rule("oas3_1-callbacks-in-webhook", 1, OAS3_1_UP, callbacks::oas3_1_callbacks_in_webhook),
    rule("oas3_1-servers-in-webhook", 1, OAS3_1_UP, callbacks::oas3_1_servers_in_webhook),
    rule("oas3_2-no-deprecated-xml-attribute", 1, &[Format::Oas3_2], schemas::oas3_2_no_deprecated_xml_attribute),
    rule("oas3-api-servers", 1, OAS3, document::oas3_api_servers),
    rule("oas3-callbacks-in-callbacks", 1, OAS3, callbacks::oas3_callbacks_in_callbacks),
    rule("oas3-examples-value-or-externalValue", 1, OAS3, callbacks::oas3_examples_value_or_external_value),
    rule("oas3-operation-security-defined", 1, OAS3, security::oas3_operation_security_defined),
    unresolved("oas3-schema", 0, OAS3, document_schema::oas3_schema),
    rule("oas3-server-trailing-slash", 1, OAS3, document::oas3_server_trailing_slash),
    rule("oas3-server-variables", 0, OAS, servers::oas3_server_variables),
    rule("oas3-valid-media-example", 0, OAS3, examples::oas3_valid_media_example),
    rule("oas3-valid-schema-example", 0, OAS3, examples::oas3_valid_schema_example),
    unresolved("oas3-unused-component", 1, OAS3, components::oas3_unused_component),
    rule("openapi-tags-uniqueness", 0, OAS, document::openapi_tags_uniqueness),
    rule("operation-description", 1, OAS, oas::operation_description),
    rule("operation-operationId", 1, OAS, oas::operation_operation_id),
    rule("operation-operationId-unique", 0, OAS, operations::operation_operation_id_unique),
    rule("operation-operationId-valid-in-url", 1, OAS, operations::operation_operation_id_valid_in_url),
    rule("operation-parameters", 1, OAS, operations::operation_parameters),
    rule("operation-success-response", 1, OAS, oas::operation_success_response),
    rule("operation-tag-defined", 1, OAS, oas::operation_tag_defined),
    rule("operation-tags", 1, OAS, operations::operation_tags),
    rule("path-declarations-must-exist", 1, OAS, operations::path_declarations_must_exist),
    rule("path-keys-no-trailing-slash", 1, OAS, operations::path_keys_no_trailing_slash),
    rule("path-not-include-query", 1, OAS, operations::path_not_include_query),
    rule("path-params", 0, OAS, oas::path_params),
    rule("typed-enum", 1, OAS, schemas::typed_enum),
    optional("contact-properties", OAS, optional::contact_properties),
    optional("info-license", OAS, optional::info_license),
    optional("license-url", OAS, optional::license_url),
    optional("oas2-host-not-example", OAS2, optional::oas2_host_not_example),
    optional("oas2-parameter-description", OAS2, optional::oas2_parameter_description),
    optional("oas3-parameter-description", OAS3, optional::oas3_parameter_description),
    optional("oas3-server-not-example.com", OAS3, optional::oas3_server_not_example),
    optional("openapi-tags", OAS, optional::openapi_tags),
    optional("openapi-tags-alphabetical", OAS, optional::openapi_tags_alphabetical),
    optional("operation-singular-tag", OAS, optional::operation_singular_tag),
    optional("tag-description", OAS, optional::tag_description),
];

/// The page with an entry for each rule of `skmtc:edge-cases`. The entry of a
/// rule has the anchor of its code.
pub const EDGE_CASES_PAGE: &str = "https://docs.skmtc.dev/docs/openapi-edge-cases";

const fn edge_case(code: &'static str, severity: u8, formats: &'static [Format], run: fn(&Document) -> Vec<Finding>) -> Rule {
    unresolved(code, severity, formats, run)
}

/// The rules of `skmtc:edge-cases`: what Skmtc does where a document is not
/// plain. 0 (error): Skmtc removes the schema or the operation. 1 (warn):
/// Skmtc leaves a keyword out, or its reading is not decided. 2 (info): Skmtc
/// reads what the author means, which is not what the rules say, or reads
/// the schema in another form.
pub const SKMTC_EDGE_CASES: &[Rule] = &[
    edge_case("skmtc-empty-union", 0, OAS3, edge_cases::empty_union),
    edge_case("skmtc-not", 0, OAS3, edge_cases::not),
    edge_case("skmtc-exclusive-bound-number", 0, &[Format::Oas3_0], edge_cases::exclusive_bound_number),
    edge_case("skmtc-allof-type-conflict", 0, OAS3, edge_cases::allof_type_conflict),
    edge_case("skmtc-allof-enum-conflict", 0, OAS3, edge_cases::allof_enum_conflict),
    edge_case("skmtc-type-beside-union-excludes-each-member", 0, OAS3, edge_cases::type_beside_union_excludes_each_member),
    edge_case("skmtc-keyword-not-read", 1, OAS3, edge_cases::keyword_not_read),
    edge_case("skmtc-keyword-without-type", 1, OAS3, edge_cases::keyword_without_type),
    edge_case("skmtc-required-boolean", 1, OAS3, edge_cases::required_boolean),
    edge_case("skmtc-default-type-mismatch", 1, OAS3, edge_cases::default_type_mismatch),
    edge_case("skmtc-enum-type-mismatch", 1, OAS3, edge_cases::enum_type_mismatch),
    edge_case("skmtc-enum-null-without-nullable", 1, OAS3, edge_cases::enum_null_without_nullable),
    edge_case("skmtc-nullable-beside-ref", 1, &[Format::Oas3_0], edge_cases::nullable_beside_ref),
    edge_case("skmtc-null-type-in-3-0", 1, &[Format::Oas3_0], edge_cases::null_type_in_3_0),
    edge_case("skmtc-type-list-in-3-0", 1, &[Format::Oas3_0], edge_cases::type_list_in_3_0),
    edge_case("skmtc-const-in-3-0", 1, &[Format::Oas3_0], edge_cases::const_in_3_0),
    edge_case("skmtc-type-beside-single-ref", 1, OAS3, edge_cases::type_beside_single_ref),
    edge_case("skmtc-type-beside-union-excludes-member", 1, OAS3, edge_cases::type_beside_union_excludes_member),
    edge_case("skmtc-member-of-itself", 1, OAS3, edge_cases::member_of_itself),
    edge_case("skmtc-variant-extends-union", 1, OAS3, edge_cases::variant_extends_union),
    edge_case("skmtc-required-cycle", 1, OAS3, edge_cases::required_cycle),
    edge_case("skmtc-callbacks", 1, OAS3, edge_cases::callbacks),
    edge_case("skmtc-additional-operations", 1, &[Format::Oas3_2], edge_cases::additional_operations),
    edge_case("skmtc-mutual-tls", 1, OAS3, edge_cases::mutual_tls),
    edge_case("skmtc-binary-in-text-position", 1, OAS3, positions::binary_in_text_position),
    edge_case("skmtc-read-only-required-in-request", 1, OAS3, positions::read_only_required_in_request),
    edge_case("skmtc-write-only-required-in-response", 1, OAS3, positions::write_only_required_in_response),
    edge_case("skmtc-required-of-one-sided-property-in-allof", 1, OAS3, positions::required_of_one_sided_property_in_allof),
    edge_case("skmtc-one-sided-discriminator", 1, OAS3, positions::one_sided_discriminator),
    edge_case("skmtc-keyword-of-another-type", 2, OAS3, edge_cases::keyword_of_another_type),
    edge_case("skmtc-properties-without-type", 2, OAS3, edge_cases::properties_without_type),
    edge_case("skmtc-items-without-type", 2, OAS3, edge_cases::items_without_type),
    edge_case("skmtc-nullable-enum-without-null", 2, OAS3, edge_cases::nullable_enum_without_null),
    edge_case("skmtc-nullable-in-3-1", 2, OAS3_1_UP, edge_cases::nullable_in_3_1),
    edge_case("skmtc-nullable-beside-single-allof", 2, OAS3, edge_cases::nullable_beside_single_allof),
    edge_case("skmtc-additional-properties-beside-allof", 2, OAS3, edge_cases::additional_properties_beside_allof),
    edge_case("skmtc-allof-member-in-cycle", 2, OAS3, edge_cases::allof_member_in_cycle),
    edge_case("skmtc-read-only-in-request", 2, OAS3, positions::read_only_in_request),
    edge_case("skmtc-write-only-in-response", 2, OAS3, positions::write_only_in_response),
    edge_case("skmtc-request-and-response-forms", 2, OAS3, positions::request_and_response_forms),
    edge_case("skmtc-ref-into-schema-with-forms", 2, OAS3, positions::ref_into_schema_with_forms),
    edge_case("skmtc-one-sided-component-used-without-side", 2, OAS3, positions::one_sided_component_used_without_side),
    edge_case("skmtc-one-sided-property-redeclared-in-allof", 2, OAS3, positions::one_sided_property_redeclared_in_allof),
];

/// How many rules there are, of every ruleset.
pub fn rule_count() -> usize {
    SPECTRAL_OAS.len() + SKMTC_EDGE_CASES.len()
}

/// A rule by its number: the rules of `spectral:oas`, then those of
/// `skmtc:edge-cases`.
pub fn rule_at(index: usize) -> &'static Rule {
    match index.checked_sub(SPECTRAL_OAS.len()) {
        Some(edge_case) => &SKMTC_EDGE_CASES[edge_case],
        None => &SPECTRAL_OAS[index],
    }
}

/// Every rule, with its number.
pub fn all_rules() -> impl Iterator<Item = (usize, &'static Rule)> {
    SPECTRAL_OAS.iter().chain(SKMTC_EDGE_CASES).enumerate()
}

/// `String(value)` for a top-level version field, or `None` when missing.
fn version_string(doc: &Document, key: &str) -> Option<String> {
    let id = doc.get(doc.root, key)?;
    let n = doc.node(id);
    let raw = &doc.source[n.start as usize..n.end as usize];
    match n.kind {
        Kind::String => Some(doc.str_value(id)?.into_owned()),
        Kind::Number => Some(raw.parse::<f64>().map_or_else(|_| raw.to_string(), oas::js_number_to_string)),
        Kind::Bool | Kind::Null => Some(raw.to_string()),
        Kind::Array | Kind::Object => None,
    }
}

/// `Number.parseInt` of a string: leading digits after optional whitespace
/// and sign.
fn parse_int(s: &str) -> Option<i64> {
    let t = s.trim_start();
    let (sign, digits) = match t.strip_prefix('-') {
        Some(rest) => (-1, rest),
        None => (1, t.strip_prefix('+').unwrap_or(t)),
    };
    let digits: String = digits.chars().take_while(char::is_ascii_digit).collect();
    digits.parse::<i64>().ok().map(|v| v * sign)
}

/// `^3\.<minor>(?:\.[0-9]*)?$`.
fn is_minor(version: &str, minor: &str) -> bool {
    version
        .strip_prefix("3.")
        .and_then(|rest| rest.strip_prefix(minor))
        .is_some_and(|rest| rest.is_empty() || rest.strip_prefix('.').is_some_and(|d| d.chars().all(|c| c.is_ascii_digit())))
}

/// The formats Spectral detects for the document.
pub fn formats_of(doc: &Document) -> Vec<Format> {
    if doc.node(doc.root).kind != Kind::Object {
        return Vec::new();
    }
    let mut formats = Vec::new();
    if version_string(doc, "swagger").and_then(|v| parse_int(&v)) == Some(2) {
        formats.push(Format::Oas2);
    }
    if let Some(version) = version_string(doc, "openapi").filter(|v| parse_int(v) == Some(3)) {
        formats.push(Format::Oas3);
        for (minor, format) in [("0", Format::Oas3_0), ("1", Format::Oas3_1), ("2", Format::Oas3_2)] {
            if is_minor(&version, minor) {
                formats.push(format);
            }
        }
    }
    formats
}
