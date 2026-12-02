//! Converts an OpenAPI document to another version and prints the result as
//! JSON. For tests and measurements: `skmtc convert` is the command for users.

use std::process::ExitCode;

use skmtc_convert::{Level, Value, Version, convert};

const USAGE: &str = "usage: skmtc-convert <file> --to <2.0|3.0|3.1|3.2> [--indent <spaces>]";

fn main() -> ExitCode {
    let mut file = None;
    let mut to = None;
    let mut indent = 0;
    let mut args = std::env::args().skip(1);

    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--to" => to = args.next().as_deref().and_then(Version::parse),
            "--indent" => indent = args.next().and_then(|spaces| spaces.parse().ok()).unwrap_or(0),
            _ => file = Some(arg),
        }
    }

    let (Some(file), Some(to)) = (file, to) else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };

    let read = std::fs::read_to_string(&file).map_err(|error| error.to_string()).and_then(Value::parse_document);
    let mut document = match read {
        Ok(document) => document,
        Err(error) => {
            eprintln!("{file}: {error}");
            return ExitCode::from(2);
        }
    };

    match convert(&mut document, to) {
        Ok(converted) => {
            for note in &converted.notes {
                let level = if note.level == Level::Warning { "warning" } else { "info" };
                eprintln!("{level}: {}: {}", note.pointer, note.message);
            }
            println!("{}", document.to_json(indent));
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("{file}: {error}");
            ExitCode::from(2)
        }
    }
}
