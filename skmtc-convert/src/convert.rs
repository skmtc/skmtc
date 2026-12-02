//! The chain of steps from the version a document has to the version asked for.

use skmtc_overlays::value::Value;

use crate::note::Note;
use crate::steps;
use crate::version::Version;

/// What `convert` did.
#[derive(Debug, PartialEq)]
pub struct Converted {
    /// The version the document had.
    pub from: Version,
    pub to: Version,
    /// What each step says, in the order of the steps.
    pub notes: Vec<Note>,
}

/// Converts `document` in place to the version `to`. A document that has
/// that version already is not changed.
///
/// The error is for a document that does not say which version it has.
pub fn convert(document: &mut Value, to: Version) -> Result<Converted, String> {
    let Some(from) = Version::of(document) else {
        return Err("The document has no `swagger: \"2.0\"` and no `openapi` of version 3.0, 3.1 or 3.2.".to_string());
    };

    let mut notes = Vec::new();
    let mut at = from;

    while at != to {
        let next = at.toward(to);
        match (at, next) {
            (Version::V2_0, Version::V3_0) => steps::v2_0_to_v3_0::convert(document, &mut notes),
            (Version::V3_0, Version::V3_1) => steps::v3_0_to_v3_1::convert(document, &mut notes),
            (Version::V3_1, Version::V3_2) => steps::v3_1_to_v3_2::convert(document, &mut notes),
            (Version::V3_2, Version::V3_1) => steps::v3_2_to_v3_1::convert(document, &mut notes),
            (Version::V3_1, Version::V3_0) => steps::v3_1_to_v3_0::convert(document, &mut notes),
            (Version::V3_0, Version::V2_0) => steps::v3_0_to_v2_0::convert(document, &mut notes),
            // `toward` gives only neighbors.
            _ => return Err(format!("There is no step from {} to {}.", at.minor(), next.minor())),
        }
        at = next;
    }

    Ok(Converted { from, to, notes })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(json: &str) -> Value {
        Value::parse(json.to_string()).unwrap()
    }

    #[test]
    fn a_document_of_the_version_asked_for_does_not_change() {
        let source = r#"{"openapi":"3.0.3","info":{"title":"T","version":"1"},"paths":{}}"#;
        let mut document = parse(source);
        let converted = convert(&mut document, Version::V3_0).unwrap();
        assert_eq!(document.to_json(0), source);
        assert_eq!(converted, Converted { from: Version::V3_0, to: Version::V3_0, notes: Vec::new() });
    }

    #[test]
    fn a_document_with_no_version_is_an_error() {
        assert!(convert(&mut parse(r#"{"info":{}}"#), Version::V3_1).is_err());
    }

    #[test]
    fn every_pair_of_versions_gives_a_document_of_the_version_asked_for() {
        let sources = [
            r#"{"swagger":"2.0","info":{"title":"T","version":"1"},"paths":{}}"#,
            r#"{"openapi":"3.0.3","info":{"title":"T","version":"1"},"paths":{}}"#,
            r#"{"openapi":"3.1.0","info":{"title":"T","version":"1"},"paths":{}}"#,
            r#"{"openapi":"3.2.0","info":{"title":"T","version":"1"},"paths":{}}"#,
        ];
        for source in sources {
            for to in Version::ALL {
                let mut document = parse(source);
                let converted = convert(&mut document, to).unwrap();
                assert_eq!(Version::of(&document), Some(to), "{source} to {}", to.minor());
                assert_eq!(converted.to, to);
            }
        }
    }
}
