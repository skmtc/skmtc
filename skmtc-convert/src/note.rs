//! What a conversion says about a place where the target version cannot say
//! what the source said.

use skmtc_overlays::value::push_json_string;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Level {
    /// The document changed with no loss of meaning that matters to a reader.
    Info,
    /// Something of the source is lost, or is kept only as an `x-` extension.
    Warning,
}

/// One thing a step did that the caller must know.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Note {
    pub level: Level,
    /// Where in the document, as a JSON pointer such as `#/paths/~1pets/get`.
    pub pointer: String,
    pub message: String,
}

impl Note {
    pub fn info(pointer: impl Into<String>, message: impl Into<String>) -> Note {
        Note { level: Level::Info, pointer: pointer.into(), message: message.into() }
    }

    pub fn warning(pointer: impl Into<String>, message: impl Into<String>) -> Note {
        Note { level: Level::Warning, pointer: pointer.into(), message: message.into() }
    }

    /// `{"level": "info" | "warning", "pointer": string, "message": string}`
    pub fn push_json(&self, out: &mut String) {
        out.push_str("{\"level\":");
        out.push_str(match self.level {
            Level::Info => "\"info\"",
            Level::Warning => "\"warning\"",
        });
        out.push_str(",\"pointer\":");
        push_json_string(out, &self.pointer);
        out.push_str(",\"message\":");
        push_json_string(out, &self.message);
        out.push('}');
    }
}
