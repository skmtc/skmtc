//! The rules of `skmtc:edge-cases` are those that the list of edge cases
//! names (`deno/cake-shop/edge-cases.json`). Core's record test and the
//! reference page read the same list.

use std::collections::BTreeSet;

use skmtc_lint::doc::Document;
use skmtc_lint::rules::SKMTC_EDGE_CASES;

#[test]
fn the_rules_are_those_of_the_list() {
    let path = format!("{}/../deno/cake-shop/edge-cases.json", env!("CARGO_MANIFEST_DIR"));
    let doc = Document::parse_json(std::fs::read_to_string(path).expect("the list")).expect("JSON");
    let listed: BTreeSet<String> =
        doc.array_items(doc.root).iter().filter_map(|&case| doc.get(case, "rule")).filter_map(|rule| doc.str_value(rule)).map(|rule| rule.into_owned()).collect();
    let rules: BTreeSet<String> = SKMTC_EDGE_CASES.iter().map(|rule| rule.code.to_string()).collect();

    // A rule with no case has no decision behind it. A case that names a rule
    // which is not there says that a document can be checked for it.
    assert_eq!(rules, listed);
}
