use std::alloc::{GlobalAlloc, Layout, System};
use std::process::ExitCode;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Instant;

use skmtc_lint::doc::Document;
use skmtc_lint::ruleset::RulesetProblem;
use skmtc_lint::session::Session;

/// Tracks live and peak heap bytes so `parse` can report memory without an
/// outside tool.
struct Counting;

static LIVE: AtomicUsize = AtomicUsize::new(0);
static PEAK: AtomicUsize = AtomicUsize::new(0);

unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let ptr = unsafe { System.alloc(layout) };
        if !ptr.is_null() {
            let live = LIVE.fetch_add(layout.size(), Ordering::Relaxed) + layout.size();
            PEAK.fetch_max(live, Ordering::Relaxed);
        }
        ptr
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) };
        LIVE.fetch_sub(layout.size(), Ordering::Relaxed);
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        let new = unsafe { System.realloc(ptr, layout, new_size) };
        if !new.is_null() {
            LIVE.fetch_sub(layout.size(), Ordering::Relaxed);
            let live = LIVE.fetch_add(new_size, Ordering::Relaxed) + new_size;
            PEAK.fetch_max(live, Ordering::Relaxed);
        }
        new
    }
}

#[global_allocator]
static GLOBAL: Counting = Counting;

const USAGE: &str = "usage: skmtc-lint <parse|tree|lint> <file.json|file.yaml> [--ruleset <file>]";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (command, file, ruleset) = match args.as_slice() {
        [command, file] => (command, file, None),
        [command, file, flag, ruleset] if flag == "--ruleset" => (command, file, Some(ruleset)),
        _ => {
            eprintln!("{USAGE}");
            return ExitCode::from(2);
        }
    };
    let source = match std::fs::read_to_string(file) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("cannot read {file}: {e}");
            return ExitCode::from(2);
        }
    };
    match command.as_str() {
        "parse" => parse(source),
        "tree" => tree(source),
        "lint" => lint(file, source, ruleset.map(String::as_str)),
        _ => {
            eprintln!("{USAGE}");
            ExitCode::from(2)
        }
    }
}

/// A file that a `$ref` leads to, or the message Node has for its error.
fn read_file(path: &str) -> Result<String, String> {
    use std::io::ErrorKind;
    std::fs::read(path).map(|bytes| String::from_utf8_lossy(&bytes).into_owned()).map_err(|error| match error.kind() {
        ErrorKind::NotFound => format!("ENOENT: no such file or directory, open '{path}'"),
        ErrorKind::IsADirectory => "EISDIR: illegal operation on a directory, read".to_string(),
        _ => format!("{error}, open '{path}'"),
    })
}

/// Prints results in the shape of `spectral lint -f json`. Exits 1 when any
/// result is an error, as Spectral does by default.
fn lint(file: &str, source: String, ruleset: Option<&str>) -> ExitCode {
    let absolute = |file: &str| std::fs::canonicalize(file).map_or_else(|_| file.to_string(), |p| p.display().to_string());
    let mut session = match Session::new(&absolute(file), source) {
        Ok(session) => session,
        Err(e) => {
            eprintln!("parse error: {e}");
            return ExitCode::from(2);
        }
    };
    if let Some(ruleset) = ruleset {
        match std::fs::read_to_string(ruleset) {
            Ok(text) => session.set_ruleset(&absolute(ruleset), text),
            Err(e) => {
                eprintln!("cannot read {ruleset}: {e}");
                return ExitCode::from(2);
            }
        }
    }
    loop {
        let wanted = session.wanted();
        if wanted.is_empty() {
            break;
        }
        for path in wanted {
            session.add(&path, read_file(&path));
        }
    }
    let ready = session.ready();
    for RulesetProblem { file, message, start, .. } in &ready.problems {
        eprintln!("{file}:{}: {message}", start.line + 1);
    }
    // SKMTC_LINT_TIMINGS=1 prints each rule's time to stderr.
    let show_timings = std::env::var_os("SKMTC_LINT_TIMINGS").is_some();
    let results = skmtc_lint::lint::lint_each(&ready.doc, &ready.ruleset, &mut |code, run| {
        let started = Instant::now();
        run();
        if show_timings {
            eprintln!("{:>8.1} ms  {code}", started.elapsed().as_secs_f64() * 1000.0);
        }
    });
    println!("{}", ready.results_json(&results));
    match results.iter().any(|r| r.severity == 0) {
        true => ExitCode::FAILURE,
        false => ExitCode::SUCCESS,
    }
}

/// A value as compact JSON, its keys in document order.
fn written(doc: &Document, id: u32) -> String {
    use skmtc_lint::doc::Kind;
    use skmtc_lint::lint::json_quote;
    use skmtc_lint::schema::js;
    let node = doc.node(id);
    match node.kind {
        Kind::Null | Kind::Bool => doc.source[node.start as usize..node.end as usize].to_string(),
        Kind::Number => js::number_to_string(js::number(doc, id)),
        Kind::String => json_quote(&doc.str_value(id).unwrap_or_default()),
        Kind::Array => format!("[{}]", doc.array_items(id).iter().map(|&i| written(doc, i)).collect::<Vec<_>>().join(",")),
        Kind::Object => {
            let members = doc.object_entries(id).iter().map(|e| format!("{}:{}", json_quote(&doc.key(e)), written(doc, e.value)));
            format!("{{{}}}", members.collect::<Vec<_>>().join(","))
        }
    }
}

/// Prints what the parser made of a file, one JSON line each: the values,
/// the diagnostics, and every path with the range it is reported at.
/// `harness/yaml-compare.mjs` compares this with `@stoplight/yaml`.
fn tree(source: String) -> ExitCode {
    let doc = match Document::parse(source) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("parse error: {e}");
            return ExitCode::from(2);
        }
    };
    println!("{}", written(&doc, doc.root));
    let mut diagnostics = skmtc_lint::diagnostics::document_diagnostics(&doc);
    diagnostics.retain(|d| d.code == "parser");
    println!("{}", skmtc_lint::lint::to_json(&diagnostics, &[""]).replace('\n', ""));
    let mut ranges = String::from("[");
    let mut add = |path: &[String]| {
        let (_, at) = doc.closest(path);
        let (start, end) = doc.range(at);
        if ranges.len() > 1 {
            ranges.push(',');
        }
        let path: Vec<String> = path.iter().map(|s| skmtc_lint::lint::json_quote(s)).collect();
        ranges.push_str(&format!("[[{}],{},{},{},{}]", path.join(","), start.line, start.character, end.line, end.character));
    };
    add(&[]);
    skmtc_lint::walk::everything(&doc, false, &mut |path, _, _| add(&path.to_vec()));
    println!("{ranges}]");
    ExitCode::SUCCESS
}

fn parse(source: String) -> ExitCode {
    let source_bytes = source.len();
    let started = Instant::now();
    let doc = match Document::parse(source) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("parse error: {e}");
            return ExitCode::FAILURE;
        }
    };
    let elapsed = started.elapsed();
    println!(
        "{{\"sourceBytes\":{},\"nodes\":{},\"entries\":{},\"items\":{},\"structureBytes\":{},\"peakHeapBytes\":{},\"parseMs\":{:.1}}}",
        source_bytes,
        doc.nodes.len(),
        doc.entries.len(),
        doc.items.len(),
        doc.structure_bytes(),
        PEAK.load(Ordering::Relaxed),
        elapsed.as_secs_f64() * 1000.0,
    );
    ExitCode::SUCCESS
}
