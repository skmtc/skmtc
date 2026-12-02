//! The versions of OpenAPI that a document can have.

use skmtc_overlays::value::Value;

/// A minor version of OpenAPI. They are in order: `V2_0 < V3_0 < V3_1 < V3_2`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Version {
    V2_0,
    V3_0,
    V3_1,
    V3_2,
}

impl Version {
    pub const ALL: [Version; 4] = [Version::V2_0, Version::V3_0, Version::V3_1, Version::V3_2];

    /// Reads `2.0`, `3.0`, `3.1`, `3.2`, and a full version such as `3.0.3`.
    pub fn parse(text: &str) -> Option<Version> {
        let mut parts = text.trim().split('.');
        match (parts.next()?, parts.next()?) {
            ("2", "0") => Some(Version::V2_0),
            ("3", "0") => Some(Version::V3_0),
            ("3", "1") => Some(Version::V3_1),
            ("3", "2") => Some(Version::V3_2),
            _ => None,
        }
    }

    /// The version that a document says it has: `swagger: "2.0"`, or
    /// `openapi: 3.x.y`. `None` for any other document.
    pub fn of(document: &Value) -> Option<Version> {
        let text = |key: &str| match document.get(key) {
            Some(Value::String(text)) => Some(text.to_string()),
            // YAML reads `swagger: 2.0` and `openapi: 3.0` as the numbers 2 and
            // 3, and `openapi: 3.1` as 3.1.
            Some(Value::Number(text)) if text.contains('.') => Some(text.to_string()),
            Some(Value::Number(text)) => Some(format!("{text}.0")),
            _ => None,
        };
        match (text("swagger"), text("openapi")) {
            (Some(swagger), _) => Version::parse(&swagger).filter(|version| *version == Version::V2_0),
            (None, Some(openapi)) => Version::parse(&openapi).filter(|version| *version != Version::V2_0),
            (None, None) => None,
        }
    }

    /// The value of `swagger` or `openapi` that a converted document gets.
    pub fn text(self) -> &'static str {
        match self {
            Version::V2_0 => "2.0",
            Version::V3_0 => "3.0.4",
            Version::V3_1 => "3.1.2",
            Version::V3_2 => "3.2.0",
        }
    }

    /// `2.0`, `3.0`, `3.1` or `3.2`.
    pub fn minor(self) -> &'static str {
        match self {
            Version::V2_0 => "2.0",
            Version::V3_0 => "3.0",
            Version::V3_1 => "3.1",
            Version::V3_2 => "3.2",
        }
    }

    /// The neighbor version in the direction of `target`.
    pub(crate) fn toward(self, target: Version) -> Version {
        let at = Version::ALL.iter().position(|version| *version == self).unwrap_or(0);
        if target > self { Version::ALL[at + 1] } else { Version::ALL[at - 1] }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_versions() {
        assert_eq!(Version::parse("2.0"), Some(Version::V2_0));
        assert_eq!(Version::parse("3.0.3"), Some(Version::V3_0));
        assert_eq!(Version::parse(" 3.1 "), Some(Version::V3_1));
        assert_eq!(Version::parse("3.2.0"), Some(Version::V3_2));
        assert_eq!(Version::parse("3"), None);
        assert_eq!(Version::parse("4.0"), None);
    }

    #[test]
    fn finds_the_version_of_a_document() {
        let of = |json: &str| Version::of(&Value::parse(json.to_string()).unwrap());
        assert_eq!(of(r#"{"swagger":"2.0"}"#), Some(Version::V2_0));
        assert_eq!(of(r#"{"openapi":"3.0.3"}"#), Some(Version::V3_0));
        assert_eq!(of(r#"{"openapi":"3.1.0"}"#), Some(Version::V3_1));
        assert_eq!(of(r#"{"openapi":"3.2.0"}"#), Some(Version::V3_2));
        assert_eq!(of("swagger: 2.0\n"), Some(Version::V2_0));
        assert_eq!(of(r#"{"openapi":"2.0"}"#), None);
        assert_eq!(of(r#"{"info":{}}"#), None);
    }
}
