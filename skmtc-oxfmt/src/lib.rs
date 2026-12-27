//! oxfmt as a WebAssembly module, for `@skmtc/format`.

mod options;
mod wasm;

use oxc_allocator::Allocator;
use oxc_formatter::{Source, SourceType};

/// Formats the text of the TypeScript or JavaScript file at `path`. `options`
/// has one option on each line, such as `printWidth=100`.
///
/// # Errors
/// The message of oxfmt, when it cannot read the text or an option.
pub fn format_text(path: &str, code: &str, options: &str) -> Result<String, String> {
    let options = options::parse(options)?;
    let source_type = SourceType::from_path(path).map_err(|error| error.to_string())?;
    let allocator = Allocator::new();
    let source = Source::from_str(code, source_type, &allocator);
    let formatted = oxc_formatter::format(source, options)
        .result
        .map_err(|error| error.to_string())?;

    formatted
        .print()
        .map(|printed| printed.into_code())
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::format_text;

    #[test]
    fn formats_with_the_options() {
        let options = "singleQuote=true\nsemi=false";
        assert_eq!(
            format_text("a.ts", "a( \"b\" );", options).as_deref(),
            Ok("a('b')\n")
        );
    }

    #[test]
    fn refuses_what_it_cannot_read() {
        assert!(format_text("a.ts", "const = = (", "").is_err());
        assert!(format_text("a.ts", "a()", "semis=true").is_err());
        assert!(format_text("a.ts", "a()", "semi=yes").is_err());
        assert!(format_text("a.txt", "a()", "").is_err());
    }

    // The oxfmt of April 2026 takes four times as long for each level.
    #[test]
    fn nested_calls_take_no_extra_time() {
        let code = format!("const a = {}1{}", "f(".repeat(40), ")".repeat(40));
        assert_eq!(
            format_text("a.ts", &code, "printWidth=320"),
            Ok(format!("{code};\n"))
        );
    }
}
