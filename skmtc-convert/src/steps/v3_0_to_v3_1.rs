//! STUB: the step is not written yet. It sets only the version field.

use skmtc_overlays::value::Value;

use crate::note::Note;
use crate::util;
use crate::version::Version;

pub fn convert(document: &mut Value, _notes: &mut Vec<Note>) {
    util::remove(document, "swagger");
    util::remove(document, "openapi");
    let key = if Version::V3_1 == Version::V2_0 { "swagger" } else { "openapi" };
    if let Value::Object(members) = document {
        members.insert(0, (key.into(), util::string(Version::V3_1.text())));
    }
}
