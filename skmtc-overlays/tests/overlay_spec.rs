//! Runs the tests of the Overlay Specification repository against the crate.
//!
//! `fixtures/overlay-spec/` has copies of files of OAI/Overlay-Specification
//! (Apache-2.0), at the commit that `fixtures/README.md` names:
//!
//! - `schema-tests/`: Overlay documents that the schema of a version takes
//!   (`pass`) and refuses (`fail`).
//! - `compliant-sets/`: an OpenAPI document, an Overlay, and the document
//!   that results.
//! - `examples/`: the examples of version 1.2.0 that have a source document
//!   and a result. They are from the text of the specification.

use std::fs;
use std::path::{Path, PathBuf};

use skmtc_overlays::document::Overlay;
use skmtc_overlays::overlay::apply_overlay;
use skmtc_overlays::value::{Value, json_equal};

fn fixtures() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/overlay-spec")
}

fn read(path: &Path) -> Value {
    let source = fs::read_to_string(path).unwrap_or_else(|error| panic!("{}: {error}", path.display()));
    Value::parse(source).unwrap_or_else(|error| panic!("{}: {error}", path.display()))
}

/// The files or folders of a folder, in the order of their names.
fn entries(folder: &Path) -> Vec<PathBuf> {
    let mut entries: Vec<PathBuf> = fs::read_dir(folder)
        .unwrap_or_else(|error| panic!("{}: {error}", folder.display()))
        .map(|entry| entry.expect("an entry").path())
        .collect();
    entries.sort();
    entries
}

/// A test of the schemas that the crate does not follow. The schemas refuse
/// two actions that are the same (`uniqueItems`), and the text of the
/// specification does not: `actions` is "an ordered list of actions", and
/// "the array MUST contain at least one value". The README of the repository
/// says which of the two wins: "If the JSON Schema differs from the
/// specification, then the specification MUST be considered authoritative."
const NOT_FOLLOWED: &str = "actions-not-unique.yaml";

fn schema_tests(version: &str, pass: usize, fail: usize) {
    let folder = fixtures().join("schema-tests").join(version);
    let mut wrong = Vec::new();

    let passes = entries(&folder.join("pass"));
    assert_eq!(passes.len(), pass);
    for path in passes {
        if let Err(error) = Overlay::read(&read(&path)) {
            wrong.push(format!("{} is an Overlay, and it was refused: {error}", path.display()));
        }
    }

    let fails = entries(&folder.join("fail"));
    assert_eq!(fails.len(), fail);
    for path in fails {
        if path.file_name().is_some_and(|name| name == NOT_FOLLOWED) {
            assert!(Overlay::read(&read(&path)).is_ok(), "{} has two actions that are the same, and it was refused", path.display());
            continue;
        }
        if Overlay::read(&read(&path)).is_ok() {
            wrong.push(format!("{} is not an Overlay, and it was read", path.display()));
        }
    }

    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn schema_tests_of_1_0() {
    schema_tests("v1.0", 12, 20);
}

#[test]
fn schema_tests_of_1_1() {
    schema_tests("v1.1", 13, 22);
}

#[test]
fn schema_tests_of_1_2() {
    schema_tests("v1.2", 22, 43);
}

/// Applies `overlay.yaml` to `openapi.yaml` in each folder, and compares the
/// result with `output.yaml`.
fn sets(folder: &str, count: usize) {
    let sets: Vec<PathBuf> = entries(&fixtures().join(folder)).into_iter().filter(|path| path.is_dir()).collect();
    assert_eq!(sets.len(), count);
    let mut wrong = Vec::new();

    for set in sets {
        let mut document = read(&set.join("openapi.yaml"));
        let report = apply_overlay(&mut document, &read(&set.join("overlay.yaml")));

        if report.error.is_some() || report.actions.iter().any(|action| action.error.is_some() || action.warning.is_some()) {
            wrong.push(format!("{}: {}", set.display(), report.to_json()));
        } else if report.actions.iter().any(|action| action.matches == 0) {
            wrong.push(format!("{}: a target matched nothing: {}", set.display(), report.to_json()));
        } else if !json_equal(&document, &read(&set.join("output.yaml"))) {
            wrong.push(format!("{}: the result is\n{}", set.display(), document.to_json(2)));
        }
    }

    assert!(wrong.is_empty(), "{}", wrong.join("\n\n"));
}

#[test]
fn compliant_sets() {
    sets("compliant-sets", 8);
}

#[test]
fn examples_of_the_specification() {
    sets("examples", 6);
}
