//! Spectral rulesets, as far as they turn the rules of `spectral:oas` and of
//! `skmtc:edge-cases` on and off and change their severities, for all
//! documents or with `overrides`.
//!
//! Rules with a definition of their own, and rulesets from packages and URLs,
//! are not read. `RulesetReader::finish` says so for each.
//!
//! In part translated from `@stoplight/spectral-core` and
//! `@stoplight/spectral-ruleset-migrator`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use std::collections::HashMap;

use crate::doc::{Document, Kind, ParseError};
use crate::files::join;
use crate::lint::{LintResult, Position};
use crate::rules::{Rule, SPECTRAL_OAS, all_rules, rule_at, rule_count};

/// Which rules run, and how severe their results are.
#[derive(Clone, Debug)]
pub struct Ruleset {
    /// By rule, in the order of `rules::all_rules`. `None` for a rule it does
    /// not have.
    settings: Vec<Option<Setting>>,
    /// Severities for some files and paths, by rule.
    places: HashMap<usize, Vec<PlaceSetting>>,
    /// Spectral's `parserOptions`; `None` leaves the results out.
    duplicate_keys: Option<u8>,
    incompatible_values: Option<u8>,
}

#[derive(Clone, Copy, Debug)]
struct Setting {
    enabled: bool,
    /// `None` when it is off.
    severity: Option<u8>,
}

/// A severity below a pointer in the files that match a pattern.
#[derive(Clone, Debug)]
struct PlaceSetting {
    /// The file's path is relative to the ruleset's folder.
    folder: String,
    pattern: String,
    pointer: String,
    severity: Option<u8>,
}

impl Default for Ruleset {
    fn default() -> Ruleset {
        Ruleset { settings: oas_settings(Level::Recommended), places: HashMap::new(), duplicate_keys: Some(0), incompatible_values: Some(0) }
    }
}

impl Ruleset {
    /// Whether a rule runs. One with settings for places always does.
    pub fn runs(&self, rule: usize) -> bool {
        self.settings[rule].is_some_and(|s| s.enabled || self.places.contains_key(&rule))
    }

    /// The severity of a rule's result in a file. `None` leaves it out.
    pub fn severity(&self, rule: usize, file: &str, path: &[String]) -> Option<u8> {
        let mut severity = self.settings[rule].and_then(|s| s.severity);
        let Some(places) = self.places.get(&rule) else { return severity };
        let pointer = path_to_pointer(path);
        let mut closest = 0;
        for place in places {
            let below = pointer.strip_prefix(place.pointer.as_str()).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'));
            if below && place.pointer.len() >= closest && matches(&place.pattern, &relative(&place.folder, file)) {
                (closest, severity) = (place.pointer.len(), place.severity);
            }
        }
        severity
    }

    /// What becomes of a result that is no rule's. `None` leaves it out.
    pub fn parser_severity(&self, result: &LintResult) -> Option<u8> {
        match result {
            LintResult { code: "parser", file: 0, message, .. } if message.starts_with("Duplicate key") => self.duplicate_keys,
            LintResult { code: "parser", file: 0, message, .. } if message.starts_with("Mapping key must be a string scalar rather than") => self.incompatible_values,
            result => Some(result.severity),
        }
    }
}

/// How much of a ruleset `extends` takes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Level {
    All,
    Recommended,
    Off,
}

impl Level {
    fn enables(self, rule: &Rule) -> bool {
        self == Level::All || (self == Level::Recommended && rule.recommended)
    }
}

/// The settings of the rules of one ruleset at a level, and none for the
/// rules of the others. `is_own` says which rules are its own, by number.
fn settings_of(is_own: impl Fn(usize) -> bool, level: Level) -> Vec<Option<Setting>> {
    all_rules().map(|(index, rule)| is_own(index).then(|| Setting { enabled: level.enables(rule), severity: Some(rule.severity) })).collect()
}

fn oas_settings(level: Level) -> Vec<Option<Setting>> {
    settings_of(|index| index < SPECTRAL_OAS.len(), level)
}

fn edge_case_settings(level: Level) -> Vec<Option<Setting>> {
    settings_of(|index| index >= SPECTRAL_OAS.len(), level)
}

/// Something in a ruleset that is wrong, or is not read.
#[derive(Debug)]
pub struct RulesetProblem {
    pub file: String,
    pub message: String,
    pub severity: u8,
    pub start: Position,
    pub end: Position,
}

/// What an entry of `extends` names.
enum Extended {
    Oas,
    /// What Skmtc does where a document is not plain.
    EdgeCases,
    /// Rules for other kinds of document.
    Other,
    File(String),
    /// A package or a URL.
    Elsewhere,
}

/// Reads a ruleset and those it extends. The host hands the files over, as
/// for `Project`.
pub struct RulesetReader {
    path: String,
    files: HashMap<String, Result<Document, String>>,
}

impl RulesetReader {
    pub fn new(path: &str, text: String) -> RulesetReader {
        let mut reader = RulesetReader { path: path.to_string(), files: HashMap::new() };
        reader.add(path, Ok(text));
        reader
    }

    /// The files to add.
    pub fn wanted(&self) -> Vec<String> {
        let mut wanted = Vec::new();
        for (path, file) in &self.files {
            let Ok(doc) = file else { continue };
            for Extension { name, .. } in extends(doc) {
                if let Extended::File(path) = extended(path, &name)
                    && !self.files.contains_key(&path)
                    && !wanted.contains(&path)
                {
                    wanted.push(path);
                }
            }
        }
        wanted.sort_unstable();
        wanted
    }

    /// Adds a file, or why there is none.
    pub fn add(&mut self, path: &str, text: Result<String, String>) {
        let is_script = [".js", ".mjs", ".cjs", ".ts"].iter().any(|e| path.ends_with(e));
        let read = match text {
            Ok(_) if is_script => Err("Rulesets in JavaScript are not read.".to_string()),
            Ok(text) => Document::read(text).map_err(|ParseError { message, .. }| message.to_string()),
            Err(message) => Err(message),
        };
        self.files.insert(path.to_string(), read);
    }

    /// The ruleset for a document, and what is wrong with it. One that cannot
    /// be read at all has no effect.
    pub fn finish(self, document: &str) -> (Ruleset, Vec<RulesetProblem>) {
        let mut resolver = Resolver { files: &self.files, problems: Vec::new(), not_run: Vec::new(), stack: Vec::new() };
        let Some(settings) = resolver.resolve(&self.path, Level::Recommended, false) else {
            return (Ruleset::default(), resolver.problems);
        };
        let mut ruleset = Ruleset { settings, ..Ruleset::default() };
        resolver.apply_top(&self.path, document, &mut ruleset);
        (ruleset, resolver.problems)
    }
}

/// An entry of `extends`.
struct Extension {
    /// Where it is.
    at: Vec<String>,
    name: String,
    /// How much of it is taken. `Err` for a level there is not.
    level: Result<Option<Level>, ()>,
}

/// The entries of `extends`.
fn extends(doc: &Document) -> Vec<Extension> {
    let Some(value) = doc.get(doc.root, "extends") else { return Vec::new() };
    let name = |id: u32| doc.str_value(id).map(|s| s.into_owned());
    if let Some(name) = name(value) {
        return vec![Extension { at: vec!["extends".into()], name, level: Ok(None) }];
    }
    doc.array_items(value)
        .iter()
        .enumerate()
        .filter_map(|(i, &item)| {
            let at = vec!["extends".to_string(), i.to_string()];
            match doc.array_items(item) {
                [first, second, ..] => {
                    let level = match name(*second).as_deref() {
                        Some("all") => Ok(Some(Level::All)),
                        Some("recommended") => Ok(Some(Level::Recommended)),
                        Some("off") => Ok(Some(Level::Off)),
                        _ => Err(()),
                    };
                    Some(Extension { at, name: name(*first)?, level })
                }
                [only] => Some(Extension { at, name: name(*only)?, level: Ok(None) }),
                [] => Some(Extension { at, name: name(item)?, level: Ok(None) }),
            }
        })
        .collect()
}

fn extended(from: &str, name: &str) -> Extended {
    let is_file = name.starts_with('.') || name.starts_with('/') || [".yaml", ".yml", ".json", ".js", ".mjs"].iter().any(|e| name.ends_with(e));
    match name {
        "spectral:oas" => Extended::Oas,
        "skmtc:edge-cases" => Extended::EdgeCases,
        "spectral:asyncapi" | "spectral:arazzo" => Extended::Other,
        name if name.contains("://") => Extended::Elsewhere,
        name if name.starts_with('/') => Extended::File(name.to_string()),
        name if is_file => Extended::File(join(from, name)),
        _ => Extended::Elsewhere,
    }
}

/// Names of rules that were replaced.
fn current_name(name: &str) -> &str {
    match name {
        "operation-2xx-response" => "operation-default-response",
        "oas3-unused-components-schema" => "oas3-unused-components",
        "oas2-valid-parameter-example" | "oas2-valid-response-schema-example" | "oas2-valid-definition-example" => "oas2-valid-schema-example",
        "oas2-valid-response-example" => "oas2-valid-media-example",
        "oas3-valid-oas-parameter-example" | "oas3-valid-oas-content-example" | "oas3-valid-oas-header-example" => "oas3-valid-media-example",
        "oas3-valid-header-schema-example" | "oas3-valid-parameter-schema-example" => "oas3-valid-schema-example",
        name => name,
    }
}

fn rule_index(name: &str) -> Option<usize> {
    all_rules().find(|(_, rule)| rule.code == name).map(|(index, _)| index)
}

/// What a ruleset says of one rule.
#[derive(Clone, Copy)]
enum Change {
    Enabled(bool),
    Severity(Option<u8>),
    /// It has a definition of its own.
    Defined,
}

fn read_change(doc: &Document, value: u32) -> Result<Change, ()> {
    match doc.node(value).kind {
        Kind::Object => Ok(Change::Defined),
        Kind::Bool => Ok(Change::Enabled(doc.source[doc.node(value).start as usize..].starts_with("true"))),
        Kind::String => read_severity(doc, value).map(Change::Severity),
        _ => Err(()),
    }
}

/// A severity by name or number. `None` is off.
fn read_severity(doc: &Document, value: u32) -> Result<Option<u8>, ()> {
    let node = doc.node(value);
    let text = match node.kind {
        Kind::String => doc.str_value(value).unwrap_or_default().into_owned(),
        Kind::Number => doc.source[node.start as usize..node.end as usize].to_string(),
        _ => return Err(()),
    };
    match text.as_str() {
        "error" | "0" => Ok(Some(0)),
        "warn" | "1" => Ok(Some(1)),
        "info" | "2" => Ok(Some(2)),
        "hint" | "3" => Ok(Some(3)),
        "off" | "-1" => Ok(None),
        _ => Err(()),
    }
}

/// Changes for the files, or the places in them, that match a pattern.
struct Override {
    patterns: Vec<String>,
    /// By rule name.
    changes: Vec<(String, Change)>,
}

const SEVERITIES: &str = "The value has to be one of: \"error\", \"warn\", \"info\", \"hint\", \"off\", or true or false.";

struct Resolver<'a> {
    files: &'a HashMap<String, Result<Document, String>>,
    problems: Vec<RulesetProblem>,
    /// Rules with a definition of their own, of the file being read.
    not_run: Vec<String>,
    /// The files being read, outermost first.
    stack: Vec<String>,
}

impl Resolver<'_> {
    /// A file's settings. `None` when it cannot be read.
    fn resolve(&mut self, path: &str, level: Level, explicit: bool) -> Option<Vec<Option<Setting>>> {
        let doc = match self.files.get(path) {
            Some(Ok(doc)) if doc.node(doc.root).kind == Kind::Object => doc,
            Some(Ok(doc)) => {
                let message = "A ruleset is an object.".to_string();
                self.report(path, doc, &[], message, 0);
                return None;
            }
            Some(Err(message)) => {
                self.problems.push(RulesetProblem { file: path.to_string(), message: message.clone(), severity: 1, start: Position::default(), end: Position::default() });
                return None;
            }
            None => return None,
        };
        self.report_syntax(path, doc);
        self.stack.push(path.to_string());

        let mut settings: Vec<Option<Setting>> = vec![None; rule_count()];
        // Rules that are not known may come from what is not read.
        let mut may_have_more = false;
        for Extension { at, name, level: entry_level } in extends(doc) {
            let Ok(entry_level) = entry_level else {
                self.report(path, doc, &at, "The value has to be one of: \"all\", \"recommended\", \"off\".".to_string(), 1);
                continue;
            };
            let is_explicit = entry_level.is_some();
            let entry_level = entry_level.unwrap_or(Level::Recommended);
            let found = match extended(path, &name) {
                Extended::Oas => Some(oas_settings(entry_level)),
                Extended::EdgeCases => Some(edge_case_settings(entry_level)),
                Extended::Other => {
                    may_have_more = true;
                    None
                }
                Extended::Elsewhere => {
                    may_have_more = true;
                    self.report(path, doc, &at, format!("\"{name}\" is not read. Rulesets from packages and URLs are not supported."), 1);
                    None
                }
                Extended::File(file) if self.stack.contains(&file) => None,
                Extended::File(file) => {
                    if let Some(Err(message)) = self.files.get(&file) {
                        may_have_more = true;
                        self.report(path, doc, &at, message.clone(), 1);
                        None
                    } else {
                        self.resolve(&file, entry_level, is_explicit)
                    }
                }
            };
            for (i, setting) in found.into_iter().flatten().enumerate().filter_map(|(i, s)| Some((i, s?))) {
                let enabled = if explicit { level.enables(rule_at(i)) } else { setting.enabled };
                settings[i] = Some(Setting { enabled, ..setting });
            }
        }

        let outer = std::mem::take(&mut self.not_run);
        for (name, at, change) in self.changes(path, doc, &[]) {
            let name = current_name(&name);
            let index = rule_index(name);
            if matches!(change, Change::Defined) {
                self.not_run.push(name.to_string());
                // It is another rule now.
                if let Some(i) = index {
                    settings[i] = None;
                }
                continue;
            }
            let Some((i, setting)) = index.and_then(|i| Some((i, settings[i].as_mut()?))) else {
                if !may_have_more && !self.not_run.iter().any(|n| n == name) && !outer.iter().any(|n| n == name) {
                    self.report(path, doc, &at, format!("There is no rule \"{name}\" to change."), 1);
                }
                continue;
            };
            apply(setting, change);
            if explicit {
                setting.enabled = level.enables(rule_at(i));
            }
        }
        self.report_not_run(path, doc);
        let not_run = std::mem::replace(&mut self.not_run, outer);
        self.not_run.extend(not_run);
        self.stack.pop();
        Some(settings)
    }

    /// The changes in the `rules` of an object at a path.
    fn changes(&mut self, path: &str, doc: &Document, at: &[String]) -> Vec<(String, Vec<String>, Change)> {
        let rules_at: Vec<String> = at.iter().cloned().chain(["rules".to_string()]).collect();
        let Some(rules) = doc.node_at(&rules_at) else { return Vec::new() };
        let mut changes = Vec::new();
        for entry in doc.object_entries(rules) {
            let name = doc.key(entry).into_owned();
            let at: Vec<String> = rules_at.iter().cloned().chain([name.clone()]).collect();
            match read_change(doc, entry.value) {
                Ok(change) => changes.push((name, at, change)),
                Err(()) => self.report(path, doc, &at, SEVERITIES.to_string(), 1),
            }
        }
        changes
    }

    /// What only the outermost ruleset has: `overrides` and `parserOptions`.
    fn apply_top(&mut self, path: &str, document: &str, ruleset: &mut Ruleset) {
        let Some(Ok(doc)) = self.files.get(path) else { return };
        if let Some(options) = doc.get(doc.root, "parserOptions") {
            let mut read = |key: &str, severity: &mut Option<u8>| {
                let Some(value) = doc.get(options, key) else { return };
                match read_severity(doc, value) {
                    Ok(read) => *severity = read,
                    Err(()) => self.report(path, doc, &["parserOptions".into(), key.into()], SEVERITIES.to_string(), 1),
                }
            };
            read("duplicateKeys", &mut ruleset.duplicate_keys);
            read("incompatibleValues", &mut ruleset.incompatible_values);
        }

        let folder = path.rfind('/').map_or("", |i| &path[..i]).to_string();
        let document = relative(&folder, document);
        for Override { patterns, changes } in self.overrides(path, doc) {
            for pattern in patterns {
                let (file, pointer) = match pattern.find('#') {
                    Some(i) => (&pattern[..i], Some(&pattern[i..])),
                    None => (pattern.as_str(), None),
                };
                if !matches(file, &document) {
                    continue;
                }
                for (name, change) in &changes {
                    let Some(i) = rule_index(current_name(name)) else { continue };
                    match (pointer, change) {
                        (None, change) => match (&mut ruleset.settings[i], change) {
                            (setting, Change::Defined) => *setting = None,
                            (Some(setting), change) => apply(setting, *change),
                            (None, _) => {}
                        },
                        (Some(pointer), Change::Severity(severity)) => {
                            let place = PlaceSetting { folder: folder.clone(), pattern: file.to_string(), pointer: pointer.to_string(), severity: *severity };
                            ruleset.places.entry(i).or_default().push(place);
                        }
                        (Some(_), _) => {}
                    }
                }
            }
        }
    }

    /// The `overrides`, and the older `except`.
    fn overrides(&mut self, path: &str, doc: &Document) -> Vec<Override> {
        let mut found = Vec::new();
        let overrides = doc.get(doc.root, "overrides");
        for (i, &item) in overrides.map_or(&[][..], |o| doc.array_items(o)).iter().enumerate() {
            let at = ["overrides".to_string(), i.to_string()];
            let files = doc.get(item, "files").map_or(&[][..], |f| doc.array_items(f));
            let patterns: Vec<String> = files.iter().filter_map(|&f| doc.str_value(f).map(|s| s.into_owned())).collect();
            if doc.get(item, "extends").is_some() {
                self.report(path, doc, &at, "\"extends\" in an override is not read.".to_string(), 1);
            }
            let changes = self.changes(path, doc, &at);
            self.not_run = changes.iter().filter(|(_, _, change)| matches!(change, Change::Defined)).map(|(name, ..)| name.clone()).collect();
            self.report_not_run_at(path, doc, &at);
            found.push(Override { patterns, changes: changes.into_iter().map(|(name, _, change)| (name, change)).collect() });
        }
        for entry in doc.get(doc.root, "except").map_or(&[][..], |e| doc.object_entries(e)) {
            let key = doc.key(entry);
            let pattern = if key.starts_with('#') { format!("**{key}") } else { key.into_owned() };
            let off = doc.array_items(entry.value).iter().filter_map(|&r| doc.str_value(r).map(|s| (s.into_owned(), Change::Severity(None))));
            found.push(Override { patterns: vec![pattern], changes: off.collect() });
        }
        found
    }

    fn report_not_run(&mut self, path: &str, doc: &Document) {
        self.report_not_run_at(path, doc, &[]);
    }

    fn report_not_run_at(&mut self, path: &str, doc: &Document, at: &[String]) {
        const SHOWN: usize = 3;
        if self.not_run.is_empty() {
            return;
        }
        let names: Vec<String> = self.not_run.iter().take(SHOWN).map(|n| format!("\"{n}\"")).collect();
        let more = match self.not_run.len().saturating_sub(SHOWN) {
            0 => String::new(),
            more => format!(" and {more} more"),
        };
        let at: Vec<String> = at.iter().cloned().chain(["rules".to_string()]).collect();
        self.report(path, doc, &at, format!("Rules with a definition of their own are not run: {}{more}.", names.join(", ")), 2);
    }

    /// The parser's errors.
    fn report_syntax(&mut self, path: &str, doc: &Document) {
        for result in crate::diagnostics::parser_diagnostics(doc).into_iter().filter(|r| r.severity == 0) {
            self.problems.push(RulesetProblem { file: path.to_string(), message: result.message, severity: 0, start: result.start, end: result.end });
        }
    }

    fn report(&mut self, path: &str, doc: &Document, at: &[String], message: String, severity: u8) {
        let (start, end) = doc.range(doc.closest(at).1);
        self.problems.push(RulesetProblem { file: path.to_string(), message, severity, start, end });
    }
}

/// Spectral's `mergeRule` for a rule that is there.
fn apply(setting: &mut Setting, change: Change) {
    match change {
        Change::Enabled(enabled) => setting.enabled = enabled,
        Change::Severity(severity) => *setting = Setting { enabled: severity.is_some(), severity },
        Change::Defined => {}
    }
}

/// `pathToPointer`: a pointer as a URI fragment.
fn path_to_pointer(path: &[String]) -> String {
    let mut pointer = String::from("#");
    for segment in path {
        pointer.push('/');
        for c in segment.chars() {
            match c {
                '~' => pointer.push_str("~0"),
                '/' => pointer.push_str("~1"),
                c if crate::doc::survives_uri_encoding(c) || c == '%' => pointer.push(c),
                c => {
                    let mut bytes = [0; 4];
                    for byte in c.encode_utf8(&mut bytes).bytes() {
                        pointer.push_str(&format!("%{byte:02X}"));
                    }
                }
            }
        }
    }
    pointer
}

/// A path from a folder, with `..`s where it is not inside.
fn relative(folder: &str, path: &str) -> String {
    let from: Vec<&str> = folder.split('/').filter(|p| !p.is_empty()).collect();
    let to: Vec<&str> = path.split('/').filter(|p| !p.is_empty()).collect();
    let shared = from.iter().zip(&to).take_while(|(a, b)| a == b).count();
    let parts: Vec<&str> = std::iter::repeat_n("..", from.len() - shared).chain(to[shared..].iter().copied()).collect();
    parts.join("/")
}

/// Whether a path matches a glob, as `minimatch` has it.
pub fn matches(pattern: &str, path: &str) -> bool {
    if let Some(pattern) = pattern.strip_prefix('!') {
        return !matches(pattern, path);
    }
    let path: Vec<&str> = path.split('/').collect();
    expand_braces(pattern).iter().any(|pattern| {
        let pattern: Vec<&str> = pattern.split('/').collect();
        matches_parts(&pattern, &path)
    })
}

/// `a{b,c}d` as `abd` and `acd`.
fn expand_braces(pattern: &str) -> Vec<String> {
    let Some(open) = pattern.find('{') else { return vec![pattern.to_string()] };
    let (mut depth, mut start) = (0, open + 1);
    let mut options = Vec::new();
    for (i, c) in pattern.char_indices().skip_while(|(i, _)| *i < open) {
        match c {
            '{' => depth += 1,
            ',' if depth == 1 => {
                options.push(&pattern[start..i]);
                start = i + 1;
            }
            '}' if depth == 1 => {
                options.push(&pattern[start..i]);
                if options.len() < 2 {
                    break;
                }
                let (before, after) = (&pattern[..open], &pattern[i + 1..]);
                return options.iter().flat_map(|option| expand_braces(&format!("{before}{option}{after}"))).collect();
            }
            '}' => depth -= 1,
            _ => {}
        }
    }
    vec![pattern.to_string()]
}

fn matches_parts(pattern: &[&str], path: &[&str]) -> bool {
    match (pattern, path) {
        ([], []) => true,
        // At the end it matches what is inside, with no leading dot.
        (["**"], path) => !path.is_empty() && path.iter().all(|part| !part.starts_with('.')),
        // Elsewhere it matches any number of such parts.
        (["**", rest @ ..], path) => {
            matches_parts(rest, path) || path.split_first().is_some_and(|(first, others)| !first.starts_with('.') && matches_parts(pattern, others))
        }
        ([part, rest @ ..], [first, others @ ..]) => matches_part(part, first) && matches_parts(rest, others),
        _ => false,
    }
}

fn matches_part(pattern: &str, part: &str) -> bool {
    if part.starts_with('.') && !pattern.starts_with('.') {
        return false;
    }
    let (pattern, part): (Vec<char>, Vec<char>) = (pattern.chars().collect(), part.chars().collect());
    matches_chars(&pattern, &part)
}

fn matches_chars(pattern: &[char], text: &[char]) -> bool {
    match (pattern, text) {
        ([], text) => text.is_empty(),
        (['*', rest @ ..], text) => (0..=text.len()).any(|i| matches_chars(rest, &text[i..])),
        (['?', rest @ ..], [_, text @ ..]) => matches_chars(rest, text),
        (['[', rest @ ..], [c, text @ ..]) => match rest.iter().position(|c| *c == ']') {
            Some(close) => {
                let (class, after) = (&rest[..close], &rest[close + 1..]);
                let (negated, class) = match class {
                    ['!' | '^', class @ ..] => (true, class),
                    class => (false, class),
                };
                in_class(class, *c) != negated && matches_chars(after, text)
            }
            None => *c == '[' && matches_chars(rest, text),
        },
        (['\\', p, rest @ ..], [c, text @ ..]) | ([p, rest @ ..], [c, text @ ..]) => p == c && matches_chars(rest, text),
        _ => false,
    }
}

fn in_class(class: &[char], c: char) -> bool {
    match class {
        [from, '-', to, rest @ ..] => (*from..=*to).contains(&c) || in_class(rest, c),
        [one, rest @ ..] => *one == c || in_class(rest, c),
        [] => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Reads a ruleset of files, of which the first is the ruleset itself.
    fn read(files: &[(&str, &str)]) -> (Ruleset, Vec<String>) {
        let mut reader = RulesetReader::new(files[0].0, files[0].1.to_string());
        loop {
            let wanted = reader.wanted();
            if wanted.is_empty() {
                break;
            }
            for path in wanted {
                let text = files.iter().find(|(p, _)| *p == path).map(|(_, text)| text.to_string());
                reader.add(&path, text.ok_or_else(|| format!("no {path}")));
            }
        }
        let (ruleset, problems) = reader.finish("/p/api/openapi.yaml");
        (ruleset, problems.into_iter().map(|p| format!("{}:{} {}", p.start.line, p.severity, p.message)).collect())
    }

    fn one(text: &str) -> (Ruleset, Vec<String>) {
        read(&[("/p/.spectral.yaml", text)])
    }

    /// Whether a rule runs, and how severe it is.
    fn rule(ruleset: &Ruleset, name: &str) -> Option<u8> {
        let index = rule_index(name).expect("a rule");
        if !ruleset.runs(index) {
            return None;
        }
        ruleset.severity(index, "/p/api/openapi.yaml", &[])
    }

    #[test]
    fn rules_are_turned_off_and_on_and_change_severity() {
        let (ruleset, problems) = one("extends: spectral:oas\nrules:\n  operation-tags: off\n  info-contact: false\n  operation-description: error\n  info-license: hint\n  tag-description: true\n");
        assert!(problems.is_empty(), "{problems:?}");
        assert_eq!(rule(&ruleset, "operation-tags"), None);
        assert_eq!(rule(&ruleset, "info-contact"), None);
        assert_eq!(rule(&ruleset, "operation-description"), Some(0));
        // Not recommended, so off unless it is turned on.
        assert_eq!(rule(&ruleset, "info-license"), Some(3));
        assert_eq!(rule(&ruleset, "tag-description"), Some(1));
        assert_eq!(rule(&ruleset, "license-url"), None);
        assert_eq!(rule(&ruleset, "oas3-schema"), Some(0));
    }

    #[test]
    fn extends_takes_all_some_or_none_of_the_rules() {
        assert_eq!(rule(&one("extends: [[spectral:oas, all]]").0, "license-url"), Some(1));
        let (off, _) = one("extends: [[spectral:oas, off]]\nrules: {oas3-schema: true, info-contact: warn}");
        assert_eq!((rule(&off, "oas3-schema"), rule(&off, "info-contact"), rule(&off, "path-params")), (Some(0), Some(1), None));
        // Without it, there are no rules at all.
        assert_eq!(rule(&one("rules: {}").0, "oas3-schema"), None);
    }

    #[test]
    fn a_ruleset_extends_files() {
        let (ruleset, problems) = read(&[
            ("/p/.spectral.yaml", "extends: [./shared/base.yaml]\nrules: {info-contact: hint}"),
            ("/p/shared/base.yaml", "extends: [spectral:oas, ../.spectral.yaml]\nrules: {info-contact: off, operation-tags: error}"),
        ]);
        // The trap: the two extend each other.
        assert!(problems.is_empty(), "{problems:?}");
        assert_eq!((rule(&ruleset, "info-contact"), rule(&ruleset, "operation-tags")), (Some(3), Some(0)));
    }

    #[test]
    fn what_is_not_read_is_reported_where_it_is() {
        let (ruleset, problems) = one("extends:\n  - spectral:oas\n  - '@acme/rules'\n  - ./gone.yaml\nrules:\n  my-rule: {given: $, then: {function: truthy}}\n  operation-tags: {given: $, then: {function: truthy}}\n  info-contact: loud\n");
        assert_eq!(
            problems,
            [
                "2:1 \"@acme/rules\" is not read. Rulesets from packages and URLs are not supported.",
                "3:1 no /p/gone.yaml",
                "7:1 The value has to be one of: \"error\", \"warn\", \"info\", \"hint\", \"off\", or true or false.",
                "4:2 Rules with a definition of their own are not run: \"my-rule\", \"operation-tags\".",
            ]
        );
        // The trap: with its own definition, it is not Spectral's rule.
        assert_eq!(rule(&ruleset, "operation-tags"), None);
        assert_eq!(rule(&ruleset, "info-contact"), Some(1));
    }

    #[test]
    fn a_rule_that_is_not_there_is_reported_unless_it_may_come_from_elsewhere() {
        assert_eq!(one("extends: spectral:oas\nrules: {operation-tag: off}").1, ["1:1 There is no rule \"operation-tag\" to change."]);
        assert_eq!(one("extends: [spectral:oas, spectral:asyncapi]\nrules: {asyncapi-tags: off}").1, Vec::<String>::new());
    }

    #[test]
    fn a_ruleset_that_cannot_be_read_has_no_effect() {
        let (ruleset, problems) = one("just text");
        assert_eq!((rule(&ruleset, "info-contact"), problems), (Some(1), vec!["0:0 A ruleset is an object.".to_string()]));
        let (ruleset, problems) = read(&[("/p/.spectral.js", "export default {}")]);
        assert_eq!((rule(&ruleset, "info-contact"), problems.len()), (Some(1), 1));
    }

    #[test]
    fn overrides_apply_to_the_files_they_name() {
        let text = "extends: spectral:oas\noverrides:\n  - files: ['api/**']\n    rules: {info-contact: off}\n  - files: ['other/**']\n    rules: {operation-tags: off}\n";
        let (ruleset, _) = one(text);
        assert_eq!((rule(&ruleset, "info-contact"), rule(&ruleset, "operation-tags")), (None, Some(1)));
    }

    #[test]
    fn overrides_apply_below_the_pointers_they_name() {
        let text = "extends: spectral:oas\noverrides:\n  - files: ['**/*.yaml#/paths/~1a', '**/*.yaml#/paths/~1a/get']\n    rules: {operation-tags: off}\n  - files: ['api/openapi.yaml#/paths/~1a/get']\n    rules: {operation-tags: error}\n";
        let (ruleset, _) = one(text);
        let index = rule_index("operation-tags").expect("a rule");
        let at = |file: &str, path: &[&str]| ruleset.severity(index, file, &path.iter().map(|p| p.to_string()).collect::<Vec<_>>());
        assert_eq!(at("/p/api/openapi.yaml", &["paths", "/a", "put"]), None);
        assert_eq!(at("/p/api/openapi.yaml", &["paths", "/a", "get", "tags"]), Some(0));
        // The trap: `/ab` only starts like `/a`.
        assert_eq!(at("/p/api/openapi.yaml", &["paths", "/ab"]), Some(1));
        assert_eq!(at("/p/api/openapi.json", &["paths", "/a"]), Some(1));
    }

    #[test]
    fn globs_match_as_in_minimatch() {
        // Checked with minimatch 3.
        let cases = [
            ("**/*.yaml", "a/b.yaml", true),
            ("**/*.yaml", "b.yaml", true),
            ("*.yaml", "a/b.yaml", false),
            ("**", "a/b", true),
            ("a/**", "a/b/c", true),
            ("a/**", "a", false),
            ("a/**/b", "a/b", true),
            ("**/*.{yaml,json}", "x/a.json", true),
            ("a{b,c}d", "acd", true),
            ("a?c", "abc", true),
            ("[ab]c", "bc", true),
            ("[!ab]c", "bc", false),
            ("[a-c]", "b", true),
            ("*", ".hidden", false),
            (".*", ".hidden", true),
            ("**/x", ".a/x", false),
            ("!*.yaml", "a.json", true),
            ("../x/*.yaml", "../x/a.yaml", true),
        ];
        for (pattern, path, expected) in cases {
            assert_eq!(matches(pattern, path), expected, "{pattern} {path}");
        }
    }
}
