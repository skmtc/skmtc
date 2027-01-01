//! Cake Shop Full (`deno/cake-shop/full`) is Cake Shop Main with one
//! site for each edge case of the list (`deno/cake-shop/edge-cases.json`). A
//! site is the object with the key `x-skmtc-edge-case`, and the key has the id
//! of its case.
//!
//! The fixtures of `fixtures/edge-cases` check each rule with the forms that
//! are near a case and are none. This test checks the rules against the
//! document that core's tests and the generators read too: a change to a rule
//! fails here before a new wasm build goes to the CLI.

use std::collections::BTreeMap;

use skmtc_lint::doc::Document;
use skmtc_lint::session::Session;

const TAG: &str = "x-skmtc-edge-case";

/// The results for the part of Full that is Main. The schema `Cake` of Main
/// is the body of `post /cakes` and of its response, and it has `readOnly`
/// and `writeOnly` properties. Skmtc supports them (skmtc#807), and each
/// result says what Skmtc does there.
const MAIN_RESULTS: [&str; 4] = [
    "skmtc-read-only-required-in-request components/schemas/Cake/properties/id",
    "skmtc-read-only-required-in-request components/schemas/Cake/properties/createdAt",
    "skmtc-write-only-in-response components/schemas/Cake/properties/recipeNotes",
    "skmtc-request-and-response-forms components/schemas/Cake",
];

fn read(path: &str) -> String {
    std::fs::read_to_string(format!("{}/../deno/cake-shop/{path}", env!("CARGO_MANIFEST_DIR"))).expect("a file of cake-shop")
}

/// The rule of each case of the list, by the id of the case. A case with no
/// rule has `None`.
fn listed_rules() -> BTreeMap<String, Option<String>> {
    let doc = Document::parse_json(read("edge-cases.json")).expect("JSON");
    let text = |case: u32, key: &str| doc.get(case, key).and_then(|value| doc.str_value(value)).map(|value| value.into_owned());
    doc.array_items(doc.root).iter().map(|&case| (text(case, "id").expect("an id"), text(case, "rule"))).collect()
}

/// The path and the case id of each object with the tag.
fn sites(doc: &Document, id: u32, path: &mut Vec<String>, found: &mut Vec<(Vec<String>, String)>) {
    for entry in doc.object_entries(id) {
        let key = doc.key(entry).into_owned();
        if key == TAG {
            found.push((path.clone(), doc.str_value(entry.value).expect("a case id").into_owned()));
        }
        path.push(key);
        sites(doc, entry.value, path, found);
        path.pop();
    }
    for (index, &item) in doc.array_items(id).iter().enumerate() {
        path.push(index.to_string());
        sites(doc, item, path, found);
        path.pop();
    }
}

fn check(version: &str) {
    let source = read(&format!("full/full.{version}.json"));
    let doc = Document::parse_json(source.clone()).expect("JSON");
    let mut tagged = Vec::new();
    sites(&doc, doc.root, &mut Vec::new(), &mut tagged);
    assert!(!tagged.is_empty(), "Full has sites");

    let mut session = Session::new("", source).expect("a document");
    session.set_ruleset("/ruleset.yaml", "extends: [[spectral:oas, off], skmtc:edge-cases]\n".to_string());
    let ready = session.ready();
    assert!(ready.problems.is_empty(), "the ruleset is read");
    let results: Vec<(String, Vec<String>)> = ready.lint().iter().map(|result| (result.code.to_string(), result.path.clone())).collect();
    let in_site = |site: &[String], path: &[String]| path.len() >= site.len() && path[..site.len()] == *site;

    // The part of Full that is Main has only what Skmtc supports, and the cases of `MAIN_RESULTS`.
    let outside: Vec<String> = results.iter().filter(|(_, path)| !tagged.iter().any(|(site, _)| in_site(site, path))).map(|(code, path)| format!("{code} {}", path.join("/"))).collect();
    assert_eq!(outside, MAIN_RESULTS, "results outside the sites of {version}");

    let rules = listed_rules();
    for (site, id) in &tagged {
        let codes: Vec<&str> = results.iter().filter(|(_, path)| in_site(site, path)).map(|(code, _)| code.as_str()).collect();
        match rules.get(id).expect("a case of the list") {
            // A site can have the result of a second rule too: the schema of
            // one case can have another case in it, such as `nullable` in 3.1.
            Some(rule) => assert!(codes.contains(&rule.as_str()), "{version}: the site of {id} has no result of {rule}"),
            // The site of the case about a type beside a kept `$ref` has a
            // kept `$ref` to each of two schemas, so it has the result of
            // the rule for one twice, which is another case. No other site
            // with no rule has a result.
            None if id == "type-beside-kept-ref-to-nullable" => assert_eq!(codes, vec!["skmtc-allof-member-in-cycle"; 2], "{version}: the site of {id}"),
            None => assert!(!codes.iter().any(|code| code.starts_with("skmtc-")), "{version}: {id} has no rule, and its site has {codes:?}"),
        }
    }
}

#[test]
fn the_results_for_full_3_0_are_its_sites() {
    check("3.0");
}

#[test]
fn the_results_for_full_3_1_are_its_sites() {
    check("3.1");
}

#[test]
fn the_results_for_full_3_2_are_its_sites() {
    check("3.2");
}
