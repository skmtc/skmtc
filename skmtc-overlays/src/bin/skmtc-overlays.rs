//! Applies Overlay documents to an OpenAPI document and prints the result as
//! JSON. For tests and measurements: `skmtc overlay` is the command for
//! users.

use std::process::ExitCode;
use std::time::Instant;

use skmtc_overlays::overlay::apply_overlay;
use skmtc_overlays::value::Value;

const USAGE: &str = "usage: skmtc-overlays --openapi <file> --overlay <file> [--overlay <file> ...] [--indent <spaces>]";

fn main() -> ExitCode {
    let mut openapi = None;
    let mut overlays = Vec::new();
    let mut indent = 0;
    let mut args = std::env::args().skip(1);

    while let Some(flag) = args.next() {
        match (flag.as_str(), args.next()) {
            ("--openapi", Some(path)) => openapi = Some(path),
            ("--overlay", Some(path)) => overlays.push(path),
            ("--indent", Some(spaces)) => indent = spaces.parse().unwrap_or(0),
            _ => {
                eprintln!("{USAGE}");
                return ExitCode::from(2);
            }
        }
    }

    let Some(openapi) = openapi else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };

    // SKMTC_OVERLAYS_TIMINGS=1 prints the time of each step on stderr.
    let timings = std::env::var_os("SKMTC_OVERLAYS_TIMINGS").is_some();
    let mut last = Instant::now();
    let mut step = |name: &str| {
        if timings {
            eprintln!("{:9.3} ms  {name}", last.elapsed().as_secs_f64() * 1000.0);
        }
        last = Instant::now();
    };

    let text = |path: &str| std::fs::read_to_string(path).map_err(|error| error.to_string());
    let read = |path: &str| text(path).and_then(Value::parse);

    let mut document = match text(&openapi).and_then(Value::parse_document) {
        Ok(document) => document,
        Err(error) => {
            eprintln!("{openapi}: {error}");
            return ExitCode::from(2);
        }
    };
    step("read the document");

    let mut failed = false;
    for path in &overlays {
        let report = match read(path) {
            Ok(overlay) => apply_overlay(&mut document, &overlay),
            Err(error) => {
                eprintln!("{path}: {error}");
                return ExitCode::from(2);
            }
        };
        if let Some(error) = &report.error {
            eprintln!("{path}: {error}");
            failed = true;
        }
        for action in &report.actions {
            match (&action.error, &action.warning) {
                (Some(error), _) => {
                    eprintln!("{path}: {}: {error}", action.target);
                    failed = true;
                }
                (None, Some(warning)) => eprintln!("{path}: {}: {warning}", action.target),
                (None, None) if action.matches == 0 => eprintln!("{path}: {}: no match", action.target),
                (None, None) => {}
            }
        }
        step("apply an overlay");
    }

    let json = document.to_json(indent);
    step("write the document");
    println!("{json}");

    if failed { ExitCode::from(1) } else { ExitCode::SUCCESS }
}
