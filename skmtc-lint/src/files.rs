//! Documents that are split into files.
//!
//! The values of all files are in one `Document`, so a `$ref` to another file
//! leads to a node like any other. A host without a file system hands the
//! files over: it asks for those that are `wanted` until there are none.
//!
//! Spectral resolves files while it loads them, so which `$ref`s it finds to
//! be circular can change from one run to the next where files refer to each
//! other. Here a `$ref` is circular when it leads back to a place it was
//! reached through, starting at the document itself.
//!
//! In part translated from `@stoplight/json-ref-resolver` and `@stoplight/path`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use crate::doc::{Document, Entry, IdHash, Node, ParseError, Pointer, Refs};
use crate::lint::Position;
use crate::yaml::Layout;

/// One of the files a document is made of.
#[derive(Debug)]
pub struct File {
    /// Its absolute path with `/`s, or nothing.
    pub path: String,
    pub root: u32,
    /// Its first node.
    pub first: u32,
    /// Where its values start in `Document::source`.
    pub text: usize,
    pub places: Places,
}

/// Where the values of a file stand in it.
#[derive(Debug)]
pub enum Places {
    /// A YAML file, whose values are kept as JSON text.
    Yaml(Layout),
    /// A JSON file. The lines' first bytes, and the UTF-16 offset of every
    /// `UTF16_STEP`-th byte (rounded to a char boundary), so a column costs
    /// at most one step of counting even on a minified document.
    Json { lines: Vec<u32>, marks: Vec<(u32, u32)>, parser: JsonParser },
}

/// Which of Spectral's parsers read a JSON file, which is where its ranges
/// are from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JsonParser {
    /// The CLI reads every file it is given with the YAML parser.
    Yaml,
    /// A `.json` file that a `$ref` leads to.
    Json,
}

/// Why a `$ref` finds nothing.
#[derive(Debug)]
pub struct RefError {
    pub file: u32,
    /// Where the `$ref` is.
    pub path: Vec<String>,
    pub message: String,
}

/// What a `$ref` says.
pub enum RefText<'d> {
    /// A pointer into its own file.
    Local(Cow<'d, str>),
    /// Another file, and a pointer (`#...`) into it or nothing.
    File(String, Cow<'d, str>),
    /// A URL, or a file where there is no path to start from.
    Elsewhere,
}

/// A file that could not be read, or is not there yet.
enum Loaded {
    File(u32),
    Failed(String),
}

/// The files of a document, as far as they are at hand.
pub struct Project {
    doc: Document,
    loaded: HashMap<String, Loaded>,
}

impl Project {
    /// Starts with the document itself. `path` is absolute, or nothing when
    /// no `$ref`s to files are to be followed.
    pub fn new(path: &str, text: String) -> Result<Project, ParseError> {
        let mut doc = Document::read(text)?;
        doc.files[0].path = path.to_string();
        Ok(Project { doc, loaded: HashMap::from([(path.to_string(), Loaded::File(0))]) })
    }

    /// The files to add, in the order their `$ref`s are come to.
    pub fn wanted(&self) -> Vec<String> {
        let mut wanted: Vec<String> = Vec::new();
        let mut asked: HashSet<String> = HashSet::new();
        // Where to look next: in another file, only what `$ref`s lead to.
        let mut regions = vec![self.doc.root];
        let mut seen: HashSet<u32> = HashSet::from([self.doc.root]);
        while let Some(region) = regions.pop() {
            let file = self.doc.file_of(region);
            self.doc.crawl(region, &mut Vec::new(), &mut |_, text, _| {
                let target = match self.doc.ref_text(file, text) {
                    RefText::Elsewhere => None,
                    // All of the document itself is looked at anyway.
                    RefText::Local(_) if file == 0 => None,
                    RefText::Local(pointer) => self.doc.node_in(file, &pointer),
                    RefText::File(path, pointer) => match self.loaded.get(&path) {
                        Some(Loaded::File(file)) => self.doc.node_in(*file, &pointer),
                        Some(Loaded::Failed(_)) => None,
                        None => {
                            if asked.insert(path.clone()) {
                                wanted.push(path);
                            }
                            None
                        }
                    },
                };
                if let Some(target) = target
                    && seen.insert(target)
                {
                    regions.push(target);
                }
            });
        }
        wanted
    }

    /// Adds a file, or why there is none.
    pub fn add(&mut self, path: &str, text: Result<String, String>) {
        let parsed = text.and_then(|text| Document::read_as(path, text).map_err(|e| e.message.to_string()));
        let loaded = match parsed {
            Ok(other) => Loaded::File(self.doc.absorb(path, other)),
            Err(message) => Loaded::Failed(message),
        };
        self.loaded.insert(path.to_string(), loaded);
    }

    /// The document, with the `$ref`s of all files followed.
    pub fn link(self) -> Document {
        let Project { mut doc, loaded } = self;
        doc.refs = doc.find_refs(&|path| match loaded.get(path) {
            Some(Loaded::File(file)) => FileState::Loaded(*file),
            Some(Loaded::Failed(message)) => FileState::Failed(message.clone()),
            None => FileState::Unknown,
        });
        doc
    }
}

/// What is known of a file that a `$ref` names.
pub enum FileState {
    Loaded(u32),
    Failed(String),
    /// It was not asked for. Its `$ref`s stay as they are.
    Unknown,
}

/// `join(dirname(base), ref)` as the resolver does it: a leading `/` in a
/// `$ref` does not make it absolute.
pub(crate) fn join(base: &str, target: &str) -> String {
    let folder = base.rfind('/').map_or("", |i| &base[..i]);
    let mut parts: Vec<&str> = Vec::new();
    for part in folder.split('/').chain(target.split('/')) {
        match part {
            "" | "." => {}
            ".." => _ = parts.pop(),
            part => parts.push(part),
        }
    }
    format!("/{}", parts.join("/"))
}

/// Whether a `$ref` starts with a scheme, as `https:` does.
fn has_scheme(text: &str) -> bool {
    let Some((scheme, _)) = text.split_once(':') else { return false };
    scheme.starts_with(|c: char| c.is_ascii_alphabetic()) && scheme.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
}

impl Document {
    /// The file a node is in.
    pub fn file_of(&self, node: u32) -> u32 {
        self.files.partition_point(|file| file.first <= node) as u32 - 1
    }

    /// What a `$ref` in a file says.
    pub fn ref_text<'d>(&self, file: u32, text: Cow<'d, str>) -> RefText<'d> {
        if text.starts_with('#') {
            return RefText::Local(text);
        }
        let base = &self.files[file as usize].path;
        if base.is_empty() || has_scheme(&text) || text.starts_with("//") {
            return RefText::Elsewhere;
        }
        let at = text.find('#').unwrap_or(text.len());
        let path = join(base, &text[..at]);
        let pointer = text[at..].to_string();
        match path == *base {
            true => RefText::Local(Cow::Owned(if pointer.is_empty() { "#".to_string() } else { pointer })),
            false => RefText::File(path, Cow::Owned(pointer)),
        }
    }

    /// What a pointer (`#...`, or nothing) finds in a file as written.
    fn node_in(&self, file: u32, pointer: &str) -> Option<u32> {
        let path = file_pointer_path(pointer)?;
        self.node_from(self.files[file as usize].root, &path)
    }

    /// Adds another document's values to this one's. Returns its file.
    fn absorb(&mut self, path: &str, other: Document) -> u32 {
        let (first, items, entries, text) = (self.nodes.len() as u32, self.items.len() as u32, self.entries.len() as u32, self.source.len() as u32);
        self.source.push_str(&other.source);
        self.nodes.extend(other.nodes.iter().map(|node| Node {
            start: node.start + text,
            end: node.end + text,
            first: node.first + if node.kind == crate::doc::Kind::Array { items } else { entries },
            ..*node
        }));
        self.items.extend(other.items.iter().map(|item| item + first));
        self.entries.extend(other.entries.iter().map(|e| Entry { key_start: e.key_start + text, key_end: e.key_end + text, value: e.value + first }));
        self.key_index.extend(other.key_index.into_iter().map(|(object, keys)| (object + first, keys)));
        for file in other.files {
            let places = match file.places {
                Places::Yaml(layout) => Places::Yaml(layout),
                Places::Json { lines, marks, parser } => Places::Json {
                    lines: lines.into_iter().map(|line| line + text).collect(),
                    marks: marks.into_iter().map(|(byte, utf16)| (byte + text, utf16)).collect(),
                    parser,
                },
            };
            self.files.push(File { path: path.to_string(), root: file.root + first, first, text: text as usize, places });
        }
        self.files.len() as u32 - 1
    }

    /// Where a byte of a JSON file is, matching Spectral's `range`.
    pub(crate) fn position_in(&self, lines: &[u32], marks: &[(u32, u32)], offset: u32) -> Position {
        let line = match lines.binary_search(&offset) {
            Ok(i) => i,
            Err(i) => i - 1,
        };
        let utf16 = |offset: u32| {
            let mark = match marks.binary_search_by_key(&offset, |(byte, _)| *byte) {
                Ok(i) => i,
                Err(i) => i - 1,
            };
            let (byte, utf16) = marks[mark];
            utf16 + self.source[byte as usize..offset as usize].encode_utf16().count() as u32
        };
        Position { line: line as u32, character: (utf16(offset) - utf16(lines[line])) as i32 }
    }

    /// Leaves the `$ref`s that close a circle through several files, and
    /// collects why `$ref`s in other files find nothing.
    pub(crate) fn close_circles(&self, refs: &mut Refs, failed: &HashMap<u32, String, IdHash>) {
        let mut walk = CircleWalk { doc: self, refs, failed, seen: HashSet::default(), entered: HashSet::default() };
        walk.run();
        let seen = walk.seen;
        // What nothing leads to is not looked at.
        let other_files = self.files.get(1).map_or(u32::MAX, |file| file.first);
        for (id, use_) in refs.uses.iter_mut().filter(|(id, _)| **id >= other_files) {
            use_.counted &= seen.contains(id);
        }
    }
}

/// The path a pointer into another file has. `None` when it is no pointer.
pub fn file_pointer_path(pointer: &str) -> Option<Vec<String>> {
    match pointer {
        "" | "#" | "#/" => Some(Vec::new()),
        pointer => crate::doc::pointer_to_path(pointer),
    }
}

/// A walk along `$ref`s, depth first from the document itself.
struct CircleWalk<'a> {
    doc: &'a Document,
    refs: &'a mut Refs,
    failed: &'a HashMap<u32, String, IdHash>,
    /// The `$ref`s come to.
    seen: HashSet<u32, IdHash>,
    /// The targets gone into.
    entered: HashSet<u32, IdHash>,
}

/// The `$ref`s in a target, and how many of them are done.
struct Frame {
    uses: Vec<u32>,
    next: usize,
    /// The `$ref` that led here.
    via: Option<u32>,
}

impl CircleWalk<'_> {
    fn run(&mut self) {
        let root = self.frame(self.doc.root, &[], None);
        let mut stack = vec![root];
        while let Some(frame) = stack.last_mut() {
            let Some(&user) = frame.uses.get(frame.next) else {
                stack.pop();
                continue;
            };
            frame.next += 1;
            let Some(use_) = self.refs.uses.get(&user).copied().filter(|u| u.resolved) else { continue };
            let Pointer { target: Some(target), path, .. } = &self.refs.pointers[use_.pointer as usize] else { continue };
            let (target, path) = (*target, path.clone());
            let is_around = |inner: u32| self.doc.file_of(inner) == self.doc.file_of(target) && self.doc.holds(target, inner);
            if is_around(user) || stack.iter().filter_map(|frame| frame.via).any(is_around) {
                if let Some(use_) = self.refs.uses.get_mut(&user) {
                    use_.resolved = false;
                }
                continue;
            }
            if self.entered.insert(target) {
                let frame = self.frame(target, &path, Some(user));
                stack.push(frame);
            }
        }
    }

    /// The `$ref`s in a target that were not come to before.
    fn frame(&mut self, target: u32, target_path: &[String], via: Option<u32>) -> Frame {
        let file = self.doc.file_of(target);
        let mut uses = Vec::new();
        let (seen, refs, failed) = (&mut self.seen, &mut *self.refs, self.failed);
        let mut errors = Vec::new();
        self.doc.crawl(target, &mut Vec::new(), &mut |id, _, path| {
            if !seen.insert(id) {
                return;
            }
            let message = match (failed.get(&id), refs.uses.get(&id)) {
                (Some(message), _) => Some(message.clone()),
                // The document's own are found in `diagnostics`.
                (None, Some(use_)) if use_.resolved => match &refs.pointers[use_.pointer as usize] {
                    Pointer { target: None, file: to, text, .. } if *to != file => Some(format!("'{text}' does not exist @ '{}'", self.doc.files[*to as usize].path)),
                    Pointer { target: None, text, .. } if file != 0 => Some(format!("'{text}' does not exist")),
                    _ => None,
                },
                _ => None,
            };
            if let Some(message) = message {
                let path = target_path.iter().cloned().chain(path.iter().map(|p| p.to_string())).collect();
                errors.push(RefError { file, path, message });
            }
            uses.push(id);
        });
        self.refs.errors.extend(errors);
        Frame { uses, next: 0, via }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Reads a document of files, of which the first is the document itself.
    fn read(files: &[(&str, &str)]) -> Document {
        let mut project = Project::new(files[0].0, files[0].1.to_string()).expect("a document");
        loop {
            let wanted = project.wanted();
            if wanted.is_empty() {
                return project.link();
            }
            for path in wanted {
                let text = files.iter().find(|(p, _)| *p == path).map(|(_, text)| text.to_string());
                project.add(&path, text.ok_or_else(|| format!("no {path}")));
            }
        }
    }

    /// The files asked for, in order.
    fn asked(files: &[(&str, &str)]) -> Vec<String> {
        read(files).files.iter().map(|f| f.path.clone()).collect()
    }

    /// What is at a path once `$ref`s are followed, as JSON text.
    fn value(doc: &Document, path: &[&str]) -> Option<String> {
        let end = path.iter().try_fold(doc.deref(doc.root), |id, key| doc.child(id, key).map(|c| doc.deref(c)))?;
        Some(doc.source[doc.node(end).start as usize..doc.node(end).end as usize].to_string())
    }

    /// The file and path a result at a path is reported at.
    fn place(doc: &Document, path: &[&str]) -> (String, Vec<String>) {
        let path: Vec<String> = path.iter().map(|p| p.to_string()).collect();
        let place = doc.source_location(&path);
        (doc.files[place.file as usize].path.clone(), place.path)
    }

    fn at(file: &str, path: &[&str]) -> (String, Vec<String>) {
        (file.to_string(), path.iter().map(|p| p.to_string()).collect())
    }

    #[test]
    fn a_ref_leads_into_another_file_and_back() {
        let doc = read(&[
            ("/s/root.yaml", "a: {$ref: './b/b.yaml'}\nc: {x: 1}\n"),
            ("/s/b/b.yaml", "up: {$ref: '../root.yaml#/c'}\nown: {$ref: '#/d'}\nd: {y: 2}\n"),
        ]);
        assert_eq!(value(&doc, &["a", "up", "x"]).as_deref(), Some("1"));
        assert_eq!(value(&doc, &["a", "own", "y"]).as_deref(), Some("2"));
        assert_eq!(place(&doc, &["a", "up", "x"]), at("/s/root.yaml", &["c", "x"]));
        assert_eq!(place(&doc, &["a", "own", "y"]), at("/s/b/b.yaml", &["d", "y"]));
        assert_eq!(place(&doc, &["a"]), at("/s/b/b.yaml", &[]));
    }

    #[test]
    fn paths_are_relative_to_the_file_they_are_in() {
        let files = [
            ("/s/root.yaml", "a: {$ref: 'one/x.yaml#/v'}"),
            // The trap: a leading slash does not make it absolute.
            ("/s/one/x.yaml", "v: {a: {$ref: '/y.yaml'}, b: {$ref: '../two/./z.json'}}"),
            ("/s/one/y.yaml", "1"),
            ("/s/two/z.json", "2"),
        ];
        assert_eq!(asked(&files), ["/s/root.yaml", "/s/one/x.yaml", "/s/one/y.yaml", "/s/two/z.json"]);
        assert_eq!(value(&read(&files), &["a", "b"]).as_deref(), Some("2"));
    }

    #[test]
    fn a_ref_by_its_own_files_name_is_a_local_one() {
        let doc = read(&[("/s/root.yaml", "a: {$ref: './root.yaml#/b'}\nb: 1\n")]);
        assert_eq!(doc.files.len(), 1);
        assert_eq!(value(&doc, &["a"]).as_deref(), Some("1"));
    }

    #[test]
    fn only_what_refs_lead_to_is_looked_at() {
        let files = [("/s/root.yaml", "a: {$ref: './x.yaml#/used'}"), ("/s/x.yaml", "used: {$ref: '#/more'}\nmore: {v: {$ref: './y.yaml'}}\nunused: {$ref: './z.yaml'}"), ("/s/y.yaml", "1")];
        assert_eq!(asked(&files), ["/s/root.yaml", "/s/x.yaml", "/s/y.yaml"]);
    }

    #[test]
    fn a_circle_through_files_is_left_where_it_closes() {
        let doc = read(&[("/s/root.yaml", "a: {$ref: './x.yaml'}"), ("/s/x.yaml", "x: 1\ny: {$ref: './y.yaml'}"), ("/s/y.yaml", "back: {$ref: './x.yaml'}\nother: 2\n")]);
        // The trap: `y.yaml` can only be come to through `x.yaml`, so both
        // must not be left.
        assert_eq!(value(&doc, &["a", "y", "other"]).as_deref(), Some("2"));
        assert_eq!(value(&doc, &["a", "y", "back", "x"]), None);
    }

    #[test]
    fn refs_that_find_nothing_say_where_they_are() {
        let doc = read(&[("/s/root.yaml", "a: {$ref: './x.yaml'}\nb: [{$ref: './gone.yaml'}]\nc: {$ref: './x.yaml#/nope'}"), ("/s/x.yaml", "v: {$ref: '#/missing'}")]);
        let errors: Vec<_> = doc.refs.errors.iter().map(|e| (doc.files[e.file as usize].path.as_str(), e.path.join("."), e.message.as_str())).collect();
        assert_eq!(
            errors,
            [
                ("/s/root.yaml", "b.0".to_string(), "no /s/gone.yaml"),
                ("/s/root.yaml", "c".to_string(), "'#/nope' does not exist @ '/s/x.yaml'"),
                ("/s/x.yaml", "v".to_string(), "'#/missing' does not exist"),
            ]
        );
    }

    #[test]
    fn urls_and_documents_without_a_path_are_left() {
        assert_eq!(asked(&[("/s/root.yaml", "a: {$ref: 'https://example.com/x.yaml'}\nb: {$ref: '//example.com/x.yaml'}")]), ["/s/root.yaml"]);
        assert_eq!(asked(&[("", "a: {$ref: './x.yaml'}")]), [""]);
    }

    #[test]
    fn a_pointer_leads_through_a_ref_to_another_file() {
        let doc = read(&[("/s/root.yaml", "a: {$ref: '#/b/x'}\nb: {$ref: './x.yaml'}"), ("/s/x.yaml", "x: {y: 1}")]);
        assert_eq!(value(&doc, &["a", "y"]).as_deref(), Some("1"));
    }

    #[test]
    fn a_pointer_into_another_file_leads_through_its_refs() {
        let doc = read(&[
            ("/s/root.yaml", "a: {$ref: './x.yaml'}\nb: {$ref: './y.yaml'}"),
            ("/s/x.yaml", "v: {$ref: './root.yaml#/b/z/w'}"),
            ("/s/y.yaml", "z: {$ref: '#/own'}\nown: {w: {n: 1}}"),
        ]);
        assert!(doc.ref_errors().is_empty());
        assert_eq!(value(&doc, &["a", "v", "n"]).as_deref(), Some("1"));
        // As in Spectral, it is reported where the pointer stops being one.
        assert_eq!(place(&doc, &["a", "v", "n"]), at("/s/root.yaml", &["b"]));
    }
}
