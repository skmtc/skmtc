use std::str::FromStr;

use oxc_formatter::{
    ArrowParentheses, JsFormatOptions, ObjectWrap, QuoteProperties, QuoteStyle, Semicolons,
    TrailingCommas,
};
use oxc_formatter_core::{IndentStyle, IndentWidth, LineEnding, LineWidth};

/// The options with their names and values in `.oxfmtrc.json`. An option that
/// is not in `text` has the default of oxfmt.
pub fn parse(text: &str) -> Result<JsFormatOptions, String> {
    let mut options = JsFormatOptions::default();

    for line in text.lines() {
        let (name, value) = line
            .split_once('=')
            .ok_or_else(|| format!("not an option: {line}"))?;
        set(&mut options, name, value).ok_or_else(|| format!("not an option of oxfmt: {line}"))?;
    }

    Ok(options)
}

/// `None` for a name or a value that oxfmt does not have.
fn set(options: &mut JsFormatOptions, name: &str, value: &str) -> Option<()> {
    match name {
        "printWidth" => options.line_width = LineWidth::try_from(read::<u16>(value)?).ok()?,
        "tabWidth" => options.indent_width = IndentWidth::try_from(read::<u8>(value)?).ok()?,
        "useTabs" => options.indent_style = either(value, IndentStyle::Tab, IndentStyle::Space)?,
        "endOfLine" => {
            options.line_ending = match value {
                "lf" => LineEnding::Lf,
                "crlf" => LineEnding::Crlf,
                _ => return None,
            }
        }
        "semi" => options.semicolons = either(value, Semicolons::Always, Semicolons::AsNeeded)?,
        "singleQuote" => {
            options.quote_style = either(value, QuoteStyle::Single, QuoteStyle::Double)?;
        }
        "jsxSingleQuote" => {
            options.jsx_quote_style = either(value, QuoteStyle::Single, QuoteStyle::Double)?;
        }
        "quoteProps" => {
            options.quote_properties = match value {
                "as-needed" => QuoteProperties::AsNeeded,
                "consistent" => QuoteProperties::Consistent,
                "preserve" => QuoteProperties::Preserve,
                _ => return None,
            }
        }
        "trailingComma" => {
            options.trailing_commas = match value {
                "all" => TrailingCommas::All,
                "es5" => TrailingCommas::Es5,
                "none" => TrailingCommas::None,
                _ => return None,
            }
        }
        "arrowParens" => {
            options.arrow_parentheses = match value {
                "always" => ArrowParentheses::Always,
                "avoid" => ArrowParentheses::AsNeeded,
                _ => return None,
            }
        }
        "bracketSpacing" => options.bracket_spacing = read::<bool>(value)?.into(),
        "bracketSameLine" => options.bracket_same_line = read(value)?,
        "objectWrap" => {
            options.object_wrap = match value {
                "preserve" => ObjectWrap::Preserve,
                "collapse" => ObjectWrap::Collapse,
                _ => return None,
            }
        }
        "singleAttributePerLine" => options.single_attribute_per_line = read(value)?,
        _ => return None,
    }

    Some(())
}

fn read<T: FromStr>(value: &str) -> Option<T> {
    value.parse().ok()
}

fn either<T>(value: &str, yes: T, no: T) -> Option<T> {
    Some(if read(value)? { yes } else { no })
}
