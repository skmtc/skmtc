//! Compact JSON document.
//!
//! The source text is kept once. Nodes hold byte spans into it, and
//! container children live in two flat vectors, so a document costs about
//! the source size plus 20 bytes per value. Strings are not copied: keys and
//! values are decoded on demand from their spans.
//!
//! A YAML document is kept as the JSON text of its values, with a `Layout`
//! that says where they stand in the YAML.
//!
//! In part translated from `@stoplight/json-ref-resolver`, `@stoplight/json`,
//! `@stoplight/spectral-core` and `dependency-graph`, and changed.
//! See THIRD_PARTY_NOTICES.md.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};

use crate::files::{File, FileState, JsonParser, Places, RefError, RefText, file_pointer_path};
use crate::lint::Position;
use crate::yaml::{self, Layout};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Kind {
    Null,
    Bool,
    Number,
    String,
    Array,
    Object,
}

/// One JSON value. For arrays, `first..first+len` indexes `Document::items`;
/// for objects, it indexes `Document::entries`. Unused for scalars.
#[derive(Clone, Copy, Debug)]
pub struct Node {
    pub kind: Kind,
    /// A string written with escapes, so its span is not its value, or an
    /// object with such a key.
    pub(crate) escaped: bool,
    /// An object with a key that is, or may decode to, `$ref`.
    pub(crate) has_ref: bool,
    pub start: u32,
    pub end: u32,
    pub first: u32,
    pub len: u32,
}

impl Node {
    pub fn scalar(kind: Kind, start: u32, end: u32, escaped: bool) -> Node {
        Node { kind, escaped, has_ref: false, start, end, first: 0, len: 0 }
    }

    pub fn container(kind: Kind, start: u32, end: u32, first: u32, len: u32) -> Node {
        Node { kind, escaped: false, has_ref: false, start, end, first, len }
    }

    /// What an object's keys are like: whether any is written with escapes,
    /// and whether one may be `$ref`.
    pub fn set_keys(&mut self, escaped: bool, has_ref: bool) {
        self.escaped = escaped;
        self.has_ref = has_ref;
    }
}

/// An object member. The key span includes its quotes.
#[derive(Clone, Copy, Debug)]
pub struct Entry {
    pub key_start: u32,
    pub key_end: u32,
    pub value: u32,
}

/// A value found by path. `key_end` is set when it is an object member,
/// because Spectral's ranges depend on where the key ends.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Location {
    pub node: u32,
    pub key_end: Option<u32>,
}

/// Where a result is: its file, its path in it, and where that ends, which
/// gives the range (0:0 when it ends nowhere).
#[derive(Debug)]
pub struct SourcePlace {
    pub file: u32,
    pub path: Vec<String>,
    pub location: Option<Location>,
}

#[derive(Debug)]
pub struct Document {
    pub source: String,
    pub nodes: Vec<Node>,
    pub items: Vec<u32>,
    pub entries: Vec<Entry>,
    pub root: u32,
    /// The document itself, then the files its `$ref`s lead to.
    pub files: Vec<File>,
    /// Key lookup for large objects (`components.schemas`, `paths`), which
    /// would otherwise be scanned once per `$ref`. Maps an object's node to
    /// each key's entry index within that object.
    pub(crate) key_index: HashMap<u32, HashMap<Box<str>, u32>, IdHash>,
    pub(crate) refs: Refs,
}

/// Where a `$ref` points.
#[derive(Debug)]
pub struct Pointer {
    pub file: u32,
    /// As it is written.
    pub text: String,
    pub path: Vec<String>,
    /// `None` when nothing is there.
    pub target: Option<u32>,
    /// The path leads through a `$ref` that was replaced by its target, so
    /// it is not where `target` stands in the source.
    pub indirect: bool,
}

/// Whether where a result is reported depends on how its place was reached.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Reach {
    /// It does not: a place reached through a `$ref` is reported as if it
    /// had been reached directly.
    Same,
    /// It does, but all ways through `$ref`s are the same: there is a key
    /// on the way that URI encoding changes (see `through_refs`).
    ThroughRefs,
    /// Every way is reported by itself: it is in another file, there is a
    /// `$ref` to one that is not at hand, whose results keep the path they
    /// were reached by, or one whose pointer leads through another `$ref`.
    EachWay,
}

/// The `$ref`s Spectral's resolver (`@stoplight/json-ref-resolver`) finds. It
/// does not look inside an object with a `$ref`, so one among its siblings
/// is not found.
#[derive(Debug, Default)]
pub(crate) struct Refs {
    /// The distinct pointers, by the file the `$ref`s to them are in.
    pub(crate) pointers: Vec<Pointer>,
    /// By pointer: the greatest `Reach` of the places at and below its
    /// target. Worked out when first asked for.
    reaches: std::cell::OnceCell<Vec<Reach>>,
    /// By the object that holds the `$ref`.
    pub(crate) uses: HashMap<u32, RefUse, IdHash>,
    /// Objects with a `$ref` to something that is not at hand.
    external: HashSet<u32, IdHash>,
    /// Why `$ref`s find nothing, but for those to the document itself in it.
    pub(crate) errors: Vec<RefError>,
}

/// The local `$ref`s in one file, and what its others are replaced by.
struct FileRefs<'d> {
    file: u32,
    refs: Refs,
    by_text: HashMap<Cow<'d, str>, u32>,
    /// By pointer: the pointers whose uses it is a stem of.
    leads_to: Vec<Vec<u32>>,
    others: HashMap<u32, u32, IdHash>,
}

/// What pointers that lead through other `$ref`s find.
///
/// The resolver looks its pointers up one after the other, in a document
/// where the `$ref`s of the earlier ones are replaced already. So a pointer
/// into a `$ref`'s target finds it only when that `$ref` comes first, and one
/// into what stands beside a `$ref` only when it comes later.
struct Lookups<'a> {
    doc: &'a Document,
    file: &'a FileRefs<'a>,
    /// By pointer, then for the uses that are no pointer's text: the pointer
    /// that its `$ref` has, if it has one, and when it is processed.
    graph: Vec<Dependency>,
    /// A use's place in `graph`.
    place_of: HashMap<u32, usize, IdHash>,
    /// By pointer.
    found: Vec<std::cell::OnceCell<(Option<u32>, bool)>>,
}

#[derive(Clone, Copy)]
struct Dependency {
    on: Option<u32>,
    turn: u32,
}

impl<'a> Lookups<'a> {
    fn new(doc: &'a Document, file: &'a FileRefs<'a>) -> Self {
        const UNSEEN: u32 = u32::MAX;
        let FileRefs { refs, by_text, .. } = file;
        let mut graph = vec![Dependency { on: None, turn: UNSEEN }; refs.pointers.len()];
        let mut place_of: HashMap<u32, usize, IdHash> = HashMap::default();
        // In the order the resolver's `pointerGraph` gets its nodes.
        let mut nodes: Vec<usize> = Vec::new();
        doc.crawl_file(file.file, &mut |id, text, path| {
            let RefText::Local(text) = text else { return };
            let Some(&pointer) = by_text.get(&text) else { return };
            // One that stands inside its own target is not in the graph.
            if !refs.uses.get(&id).is_some_and(|u| u.counted) {
                return;
            }
            let own_text = path.iter().fold(String::from("#"), |text, part| text + "/" + &part.replace('~', "~0").replace('/', "~1"));
            let place = by_text.get(own_text.as_str()).map_or(graph.len(), |&p| p as usize);
            if place == graph.len() {
                graph.push(Dependency { on: None, turn: UNSEEN });
            }
            graph[place].on = Some(pointer);
            place_of.insert(id, place);
            nodes.extend([place, pointer as usize]);
        });

        // `overallOrder`: what something depends on comes before it. First
        // from the nodes nothing depends on, then whatever is left, which
        // are cycles.
        let mut depended_on = vec![false; graph.len()];
        for on in graph.iter().filter_map(|d| d.on) {
            depended_on[on as usize] = true;
        }
        let mut seen = vec![false; graph.len()];
        let mut turn = 0;
        for cycles in [false, true] {
            for &start in nodes.iter().filter(|&&n| cycles || !depended_on[n]) {
                let mut chain = Vec::new();
                let mut next = Some(start);
                while let Some(place) = next.filter(|&p| !std::mem::replace(&mut seen[p], true)) {
                    chain.push(place);
                    next = graph[place].on.map(|on| on as usize);
                }
                for place in chain.into_iter().rev() {
                    graph[place].turn = turn;
                    turn += 1;
                }
            }
        }
        Lookups { doc, file, graph, place_of, found: vec![std::cell::OnceCell::new(); refs.pointers.len()] }
    }

    /// By pointer: its target, and whether it is `indirect`.
    fn targets(&self) -> Vec<(Option<u32>, bool)> {
        (0..self.file.refs.pointers.len() as u32).map(|pointer| self.find(pointer)).collect()
    }

    fn find(&self, pointer: u32) -> (Option<u32>, bool) {
        *self.found[pointer as usize].get_or_init(|| {
            let turn = self.graph[pointer as usize].turn;
            let mut indirect = false;
            let mut id = self.doc.files[self.file.file as usize].root;
            for segment in &self.file.refs.pointers[pointer as usize].path {
                let inside = self.content(id, turn);
                indirect |= inside != id;
                let Some(next) = self.doc.child(inside, segment) else { return (None, indirect) };
                id = next;
            }
            // A `$ref` at the end is followed as any other chain of them is.
            (Some(id), indirect)
        })
    }

    /// What stands in a value's place when a pointer's turn comes: the value
    /// itself, or what its `$ref` has been replaced by.
    fn content(&self, id: u32, turn: u32) -> u32 {
        // `$ref`s to other files are replaced before all pointers.
        if let Some(&target) = self.file.others.get(&id) {
            return target;
        }
        let Some(&place) = self.place_of.get(&id) else { return id };
        // A `$ref` is replaced for each pointer it leads to in the end, not
        // only its own; the latest counts.
        let mut latest: Option<(u32, u32)> = None;
        let mut next = self.graph[place].on;
        let mut steps = 0;
        while let Some(pointer) = next.filter(|_| steps < self.graph.len()) {
            let at = self.graph[pointer as usize].turn;
            if at < turn
                && latest.is_none_or(|(when, _)| when < at)
                && !self.is_circular(pointer, id)
                && let Some(target) = self.find(pointer).0
            {
                latest = Some((at, self.content(target, at)));
            }
            next = self.graph[pointer as usize].on;
            steps += 1;
        }
        latest.map_or(id, |(_, content)| content)
    }

    fn is_circular(&self, pointer: u32, user: u32) -> bool {
        let mut seen = HashSet::from([pointer]);
        let mut stack = vec![pointer];
        while let Some(from) = stack.pop() {
            for &to in &self.file.leads_to[from as usize] {
                if seen.insert(to) {
                    if self.file.refs.pointers[to as usize].target.is_some_and(|stem| self.doc.holds(stem, user)) {
                        return true;
                    }
                    stack.push(to);
                }
            }
        }
        false
    }
}

/// Takes an object, its `$ref` and its path.
pub(crate) type RefVisitor<'v, 'd> = dyn FnMut(u32, Cow<'d, str>, &[Cow<'d, str>]) + 'v;

/// Takes an object, what its `$ref` says and its path.
type RefTextVisitor<'v, 'd> = dyn FnMut(u32, RefText<'d>, &[Cow<'d, str>]) + 'v;

#[derive(Clone, Copy, Debug)]
pub(crate) struct RefUse {
    pub(crate) pointer: u32,
    /// The resolved document has the target in its place.
    pub(crate) resolved: bool,
    /// It counts as a use of its target: it does not stand inside it.
    pub(crate) counted: bool,
}

/// A fast hash for node ids and other small integers, which a spec's author
/// does not choose. Keys from the spec keep the default, collision-resistant
/// hash.
pub type IdHash = std::hash::BuildHasherDefault<IdHasher>;

#[derive(Default)]
pub struct IdHasher(u64);

impl std::hash::Hasher for IdHasher {
    fn finish(&self) -> u64 {
        self.0
    }

    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.write_u64(u64::from(b));
        }
    }

    fn write_u8(&mut self, v: u8) {
        self.write_u64(u64::from(v));
    }

    fn write_u32(&mut self, v: u32) {
        self.write_u64(u64::from(v));
    }

    fn write_usize(&mut self, v: usize) {
        self.write_u64(v as u64);
    }

    fn write_u64(&mut self, v: u64) {
        self.0 = (self.0.rotate_left(5) ^ v).wrapping_mul(0x517c_c1b7_2722_0a95);
    }
}

/// Objects with at least this many keys get a hash index.
const INDEXED_OBJECT_LEN: u32 = 16;

#[derive(Debug, PartialEq, Eq)]
pub struct ParseError {
    pub offset: usize,
    pub message: &'static str,
}

impl std::fmt::Display for ParseError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{} at byte {}", self.message, self.offset)
    }
}

impl std::error::Error for ParseError {}

const MAX_DEPTH: usize = 1024;
const MAX_REF_HOPS: usize = 64;

/// Characters that come back unchanged from Spectral's pointer encoding:
/// those `encodeURIComponent` leaves alone, plus `/` and `~`, which are
/// escaped as `~1`/`~0` first and decoded again.
pub(crate) fn survives_uri_encoding(c: char) -> bool {
    c.is_ascii_alphanumeric() || "-_.!~*'()/".contains(c)
}

/// Whether a key is found again after Spectral's pointer encoding.
fn is_readable(segment: &str) -> bool {
    segment.chars().all(survives_uri_encoding)
}

/// Splits a URI-fragment JSON pointer (`#/a/b~1c`) into decoded segments.
/// `None` when it is not a fragment pointer.
pub fn pointer_to_path(pointer: &str) -> Option<Vec<String>> {
    let rest = pointer.strip_prefix('#')?;
    if rest.is_empty() {
        return Some(Vec::new());
    }
    let rest = rest.strip_prefix('/')?;
    Some(rest.split('/').map(|s| percent_decode(s).replace("~1", "/").replace("~0", "~")).collect())
}

/// `decodeURIComponent`, keeping the input as-is when the bytes are not UTF-8.
fn percent_decode(segment: &str) -> Cow<'_, str> {
    if !segment.contains('%') {
        return Cow::Borrowed(segment);
    }
    let bytes = segment.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = bytes.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok());
        match (bytes[i], hex) {
            (b'%', Some(byte)) => {
                out.push(byte);
                i += 3;
            }
            (b, _) => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8(out).map_or(Cow::Borrowed(segment), Cow::Owned)
}

impl Document {
    /// Reads a document as Spectral's CLI does, which reads every file with
    /// its YAML parser. That parser reads strict JSON as JSON, so those
    /// documents skip it, unless they have a repeated or a merge key.
    pub fn parse(source: String) -> Result<Document, ParseError> {
        let mut doc = Document::read(source)?;
        doc.refs = doc.find_refs(&|_| FileState::Unknown);
        Ok(doc)
    }

    /// `parse` without its `$ref`s.
    pub(crate) fn read(source: String) -> Result<Document, ParseError> {
        match Parser::read(&source) {
            Ok(Parsed { nodes, items, entries, root, plain_keys: true }) => Ok(Document::build(source, nodes, items, entries, root, None)),
            _ => yaml::parse(source),
        }
    }

    /// Reads a file that a `$ref` leads to. Spectral's JSON parser reads a
    /// `.json` one, which gives other ranges.
    pub(crate) fn read_as(path: &str, source: String) -> Result<Document, ParseError> {
        let mut doc = Document::read(source)?;
        if path.ends_with(".json")
            && let Places::Json { parser, .. } = &mut doc.files[0].places
        {
            *parser = JsonParser::Json;
        }
        Ok(doc)
    }

    /// Reads strict JSON that is not linted, such as a meta-schema. Every
    /// local `$ref` in it resolves.
    pub fn parse_json(source: String) -> Result<Document, ParseError> {
        let Parsed { nodes, items, entries, root, .. } = Parser::read(&source)?;
        let mut doc = Document::build(source, nodes, items, entries, root, None);
        let mut refs = Refs::default();
        let mut by_text = HashMap::new();
        for id in (0..doc.nodes.len() as u32).filter(|&id| doc.node(id).has_ref) {
            if let Some(pointer) = doc.local_ref(id).and_then(|text| doc.intern(0, text, &mut by_text, &mut refs.pointers)) {
                refs.uses.insert(id, RefUse { pointer, resolved: true, counted: true });
            }
        }
        doc.refs = refs;
        Ok(doc)
    }

    /// A document of the values in `source`, which is JSON text, without its
    /// `$ref`s.
    pub fn build(source: String, mut nodes: Vec<Node>, mut items: Vec<u32>, mut entries: Vec<Entry>, root: u32, layout: Option<Layout>) -> Document {
        nodes.shrink_to_fit();
        items.shrink_to_fit();
        entries.shrink_to_fit();
        let places = match layout {
            Some(layout) => Places::Yaml(layout),
            None => Places::Json { lines: line_starts(&source), marks: utf16_marks(&source), parser: JsonParser::Yaml },
        };
        let files = vec![File { path: String::new(), root, first: 0, text: 0, places }];
        let mut doc = Document { source, nodes, items, entries, root, files, key_index: HashMap::default(), refs: Refs::default() };
        doc.key_index = doc.build_key_index();
        doc
    }

    /// The index of a pointer into a file in `pointers`, adding it if it is
    /// new. `None` when the text is not a JSON pointer. Needs `key_index`,
    /// which keeps finding each target fast.
    fn intern<'d>(&'d self, file: u32, text: Cow<'d, str>, by_text: &mut HashMap<Cow<'d, str>, u32>, pointers: &mut Vec<Pointer>) -> Option<u32> {
        if let Some(&index) = by_text.get(&text) {
            return Some(index);
        }
        let path = pointer_to_path(&text)?;
        pointers.push(Pointer { file, text: text.to_string(), target: self.node_from(self.files[file as usize].root, &path), path, indirect: false });
        let index = pointers.len() as u32 - 1;
        by_text.insert(text, index);
        Some(index)
    }

    /// Calls `visit(node, $ref, path)` for every `$ref` the resolver's
    /// crawler (`computeGraph`) comes to.
    pub(crate) fn crawl<'d>(&'d self, id: u32, path: &mut Vec<Cow<'d, str>>, visit: &mut RefVisitor<'_, 'd>) {
        if let Some(text) = self.any_ref(id) {
            visit(id, text, path);
            return;
        }
        let is_container = |id: u32| matches!(self.node(id).kind, Kind::Object | Kind::Array);
        for entry in self.object_entries(id).iter().filter(|e| is_container(e.value)) {
            path.push(self.key_in(id, entry));
            self.crawl(entry.value, path, visit);
            path.pop();
        }
        for (i, &item) in self.array_items(id).iter().enumerate().filter(|(_, item)| is_container(**item)) {
            path.push(Cow::Owned(i.to_string()));
            self.crawl(item, path, visit);
            path.pop();
        }
    }

    /// `crawl` over all of a file.
    fn crawl_file<'d>(&'d self, file: u32, visit: &mut RefTextVisitor<'_, 'd>) {
        self.crawl(self.files[file as usize].root, &mut Vec::new(), &mut |id, text, path| visit(id, self.ref_text(file, text), path));
    }

    /// What the resolver makes of the `$ref`s in all files.
    pub(crate) fn find_refs(&self, state: &dyn Fn(&str) -> FileState) -> Refs {
        let mut refs = Refs::default();
        let mut failed = HashMap::default();
        for file in 0..self.files.len() as u32 {
            self.find_refs_in(file, state, &mut refs, &mut failed);
        }
        if self.files.len() > 1 || !failed.is_empty() {
            self.find_through_refs(&mut refs);
            self.close_circles(&mut refs, &failed);
        }
        refs
    }

    /// Finds the targets of pointers into other files that lead through
    /// `$ref`s there.
    fn find_through_refs(&self, refs: &mut Refs) {
        let mut missing: Vec<u32> = refs.uses.iter().map(|(id, use_)| (self.file_of(*id), use_.pointer)).filter(|(file, pointer)| self.is_missing(refs, *pointer, *file)).map(|(_, pointer)| pointer).collect();
        missing.sort_unstable();
        missing.dedup();
        // One can lead through another.
        loop {
            let found: Vec<(u32, u32)> = missing.iter().filter_map(|&pointer| Some((pointer, self.find_through(refs, &refs.pointers[pointer as usize])?))).collect();
            if found.is_empty() {
                return;
            }
            for (pointer, target) in found {
                let pointer = &mut refs.pointers[pointer as usize];
                (pointer.target, pointer.indirect) = (Some(target), true);
            }
            missing.retain(|&pointer| refs.pointers[pointer as usize].target.is_none());
        }
    }

    /// Whether a pointer is into another file than `file` and finds nothing.
    fn is_missing(&self, refs: &Refs, pointer: u32, file: u32) -> bool {
        let pointer = &refs.pointers[pointer as usize];
        pointer.file != file && pointer.target.is_none()
    }

    /// What a pointer leads to when the `$ref`s on its way are followed.
    fn find_through(&self, refs: &Refs, pointer: &Pointer) -> Option<u32> {
        let start = self.files[pointer.file as usize].root;
        pointer.path.iter().try_fold(start, |id, segment| {
            self.child(id, segment).or_else(|| {
                let mut id = id;
                for _ in 0..MAX_REF_HOPS {
                    let Some(target) = refs.uses.get(&id).and_then(|use_| refs.pointers[use_.pointer as usize].target) else { break };
                    id = target;
                }
                self.child(id, segment)
            })
        })
    }

    /// Adds the `$ref`s in one file. Those to files that could not be read
    /// go to `failed`.
    fn find_refs_in(&self, file: u32, state: &dyn Fn(&str) -> FileState, all: &mut Refs, failed: &mut HashMap<u32, String, IdHash>) {
        // The `$ref`s to other files, by what they say.
        let mut others: Vec<(u32, u32, Cow<'_, str>)> = Vec::new();
        let mut found = FileRefs { file, refs: Refs::default(), by_text: HashMap::new(), leads_to: Vec::new(), others: HashMap::default() };
        self.crawl_file(file, &mut |id, text, _| match text {
            RefText::Local(text) => _ = self.intern(file, text, &mut found.by_text, &mut found.refs.pointers),
            RefText::File(path, pointer) => match state(&path) {
                FileState::Loaded(to) => others.push((id, to, pointer)),
                FileState::Failed(message) => {
                    failed.insert(id, message);
                    all.external.insert(id);
                }
                FileState::Unknown => _ = all.external.insert(id),
            },
            RefText::Elsewhere => _ = all.external.insert(id),
        });
        let others: Vec<(u32, Pointer)> = others
            .into_iter()
            .map(|(id, to, pointer)| {
                let path = file_pointer_path(&pointer);
                let target = path.as_ref().and_then(|path| self.node_from(self.files[to as usize].root, path));
                (id, Pointer { file: to, text: pointer.into_owned(), path: path.unwrap_or_default(), target, indirect: false })
            })
            .collect();
        found.others = others.iter().filter_map(|(id, pointer)| Some((*id, pointer.target?))).collect();
        self.find_local_refs(&mut found);

        let first = all.pointers.len() as u32;
        all.pointers.append(&mut found.refs.pointers);
        all.uses.extend(found.refs.uses.into_iter().map(|(id, use_)| (id, RefUse { pointer: use_.pointer + first, ..use_ })));
        let mut by_target: HashMap<(u32, String), u32> = HashMap::new();
        for (id, pointer) in others {
            let index = *by_target.entry((pointer.file, pointer.text.clone())).or_insert_with(|| {
                all.pointers.push(pointer);
                all.pointers.len() as u32 - 1
            });
            all.uses.insert(id, RefUse { pointer: index, resolved: true, counted: true });
        }
    }

    /// What the resolver makes of a file's local `$ref`s.
    ///
    /// A `$ref` that stands inside its own target is left as it is. Others
    /// are left when the resolver's graph says they are circular: it has an
    /// edge to a target from each place (a "stem") around a `$ref` to it.
    /// A `$ref` is circular when its target leads to a stem around it.
    fn find_local_refs(&self, file: &mut FileRefs<'_>) {
        let FileRefs { refs, by_text, leads_to, .. } = file;
        let mut uses_of: Vec<Vec<u32>> = vec![Vec::new(); refs.pointers.len()];
        *leads_to = vec![Vec::new(); refs.pointers.len()];
        let mut stem = String::new();
        self.crawl_file(file.file, &mut |id, text, path| {
            let RefText::Local(text) = text else { return };
            let Some(&pointer) = by_text.get(text.as_ref()) else { return };
            let target = &refs.pointers[pointer as usize].path;
            if !target.is_empty() && path.len() >= target.len() && target.iter().zip(path).all(|(a, b)| a == b) {
                refs.uses.insert(id, RefUse { pointer, resolved: false, counted: false });
                return;
            }
            uses_of[pointer as usize].push(id);
            // The resolver puts what the two paths share first, position by
            // position, and the rest after it.
            let (mut shared, mut rest) = (String::from("#"), String::new());
            for (i, part) in path.iter().enumerate() {
                let is_shared = target.get(i).is_some_and(|t| t == part);
                let side = if is_shared { &mut shared } else { &mut rest };
                side.push('/');
                side.push_str(part);
                // The last is the `$ref` itself, which is no stem.
                if is_shared || (i + 1 == path.len() && !path.iter().any(|p| p.contains(['/', '~']))) {
                    continue;
                }
                stem.clear();
                stem.push_str(&shared);
                stem.push_str(&rest);
                if let Some(&from) = by_text.get(stem.as_str()).filter(|&&from| from != pointer) {
                    leads_to[from as usize].push(pointer);
                }
            }
        });

        let mut reached = vec![u32::MAX; refs.pointers.len()];
        let mut stack = Vec::new();
        for (pointer, users) in uses_of.iter().enumerate() {
            let pointer = pointer as u32;
            let mut around: Vec<u32> = Vec::new();
            reached[pointer as usize] = pointer;
            stack.push(pointer);
            while let Some(from) = stack.pop() {
                for &to in &leads_to[from as usize] {
                    if std::mem::replace(&mut reached[to as usize], pointer) != pointer {
                        stack.push(to);
                        around.extend(refs.pointers[to as usize].target);
                    }
                }
            }
            for &id in users {
                let circular = around.iter().any(|&stem| self.holds(stem, id));
                refs.uses.insert(id, RefUse { pointer, resolved: !circular, counted: true });
            }
        }
        if refs.pointers.iter().any(|p| self.leads_through_a_ref(p)) {
            let targets = Lookups::new(self, file).targets();
            for (pointer, (target, indirect)) in file.refs.pointers.iter_mut().zip(targets) {
                (pointer.target, pointer.indirect) = (target, indirect);
            }
        }
    }

    /// Whether `inner` is `outer` or stands inside it.
    pub(crate) fn holds(&self, outer: u32, inner: u32) -> bool {
        let (outer, inner) = (self.node(outer), self.node(inner));
        outer.start <= inner.start && inner.end <= outer.end
    }

    /// Whether a pointer goes on inside an object with a `$ref`.
    fn leads_through_a_ref(&self, pointer: &Pointer) -> bool {
        let mut id = self.files[pointer.file as usize].root;
        for segment in &pointer.path {
            if self.any_ref(id).is_some() {
                return true;
            }
            let Some(next) = self.child(id, segment) else { return false };
            id = next;
        }
        false
    }

    fn build_key_index(&self) -> HashMap<u32, HashMap<Box<str>, u32>, IdHash> {
        let mut index = HashMap::default();
        for (id, n) in self.nodes.iter().enumerate() {
            if n.kind != Kind::Object || n.len < INDEXED_OBJECT_LEN {
                continue;
            }
            let entries = self.object_entries(id as u32).iter().enumerate();
            let keys: HashMap<Box<str>, u32> = entries.map(|(i, e)| (self.key(e).into(), i as u32)).collect();
            index.insert(id as u32, keys);
        }
        index
    }

    /// The index of the entry for `key` in an object's entries. Of a
    /// repeated key the last one counts, as in `JSON.parse`.
    fn entry_index(&self, id: u32, key: &str) -> Option<usize> {
        let entries = self.object_entries(id);
        if entries.len() >= INDEXED_OBJECT_LEN as usize {
            return self.key_index.get(&id)?.get(key).map(|&i| i as usize);
        }
        let source = self.source.as_bytes();
        let escaped = self.node(id).escaped;
        entries.iter().rposition(|e| match escaped {
            true => self.key(e) == key,
            false => source[e.key_start as usize + 1..e.key_end as usize - 1] == *key.as_bytes(),
        })
    }

    pub fn node(&self, id: u32) -> &Node {
        &self.nodes[id as usize]
    }

    pub fn array_items(&self, id: u32) -> &[u32] {
        let n = self.node(id);
        match n.kind {
            Kind::Array => &self.items[n.first as usize..(n.first + n.len) as usize],
            _ => &[],
        }
    }

    pub fn object_entries(&self, id: u32) -> &[Entry] {
        let n = self.node(id);
        match n.kind {
            Kind::Object => &self.entries[n.first as usize..(n.first + n.len) as usize],
            _ => &[],
        }
    }

    pub fn key(&self, entry: &Entry) -> Cow<'_, str> {
        decode_string(&self.source[entry.key_start as usize + 1..entry.key_end as usize - 1])
    }

    /// `key` for an entry of `object`, without looking for escapes when the
    /// object's keys have none.
    pub fn key_in(&self, object: u32, entry: &Entry) -> Cow<'_, str> {
        match self.node(object).escaped {
            true => self.key(entry),
            false => Cow::Borrowed(&self.source[entry.key_start as usize + 1..entry.key_end as usize - 1]),
        }
    }

    /// Decoded string value, or `None` when the node is not a string.
    pub fn str_value(&self, id: u32) -> Option<Cow<'_, str>> {
        let n = self.node(id);
        match n.kind {
            Kind::String => {
                let raw = &self.source[n.start as usize + 1..n.end as usize - 1];
                Some(if n.escaped { decode_string(raw) } else { Cow::Borrowed(raw) })
            }
            _ => None,
        }
    }

    /// Whether two string nodes have the same value.
    pub fn same_string(&self, id: u32, other: &Document, other_id: u32) -> bool {
        let (a, b) = (self.node(id), other.node(other_id));
        if a.escaped || b.escaped {
            return self.str_value(id) == other.str_value(other_id);
        }
        self.source.as_bytes()[a.start as usize..a.end as usize] == other.source.as_bytes()[b.start as usize..b.end as usize]
    }

    /// Value for `key`.
    pub fn get(&self, id: u32, key: &str) -> Option<u32> {
        self.entry_index(id, key).map(|i| self.object_entries(id)[i].value)
    }

    /// Child by path segment: an object key, or an array index written in
    /// decimal.
    pub fn child(&self, id: u32, segment: &str) -> Option<u32> {
        match self.node(id).kind {
            Kind::Object => self.get(id, segment),
            Kind::Array => {
                let index: usize = segment.parse().ok()?;
                self.array_items(id).get(index).copied()
            }
            _ => None,
        }
    }

    pub fn node_at(&self, path: &[String]) -> Option<u32> {
        self.node_from(self.root, path)
    }

    pub(crate) fn node_from(&self, start: u32, path: &[String]) -> Option<u32> {
        path.iter().try_fold(start, |id, segment| self.child(id, segment))
    }

    /// Longest prefix of `path` that exists, like Spectral's
    /// `getClosestJsonPath`, plus where it ends.
    pub fn closest(&self, path: &[String]) -> (Vec<String>, Location) {
        self.closest_in(0, path)
    }

    /// `closest` in one of the files.
    pub fn closest_in(&self, file: u32, path: &[String]) -> (Vec<String>, Location) {
        let mut at = Location { node: self.files[file as usize].root, key_end: None };
        let mut found = Vec::new();
        for segment in path {
            let next = match self.node(at.node).kind {
                Kind::Object => self.entry_index(at.node, segment).map(|i| {
                    let entry = self.object_entries(at.node)[i];
                    Location { node: entry.value, key_end: Some(entry.key_end) }
                }),
                _ => self.child(at.node, segment).map(|node| Location { node, key_end: None }),
            };
            let Some(next) = next else { break };
            at = next;
            found.push(segment.clone());
        }
        (found, at)
    }

    /// The range Spectral's CLI reports for a value.
    pub fn range(&self, at: Location) -> (Position, Position) {
        let file = &self.files[self.file_of(at.node) as usize];
        match &file.places {
            Places::Yaml(layout) => layout.range(at.node - file.first),
            Places::Json { lines, marks, parser } => {
                let (start, end) = match parser {
                    JsonParser::Yaml => self.yaml_range(at),
                    JsonParser::Json => (self.node(at.node).start, self.node(at.node).end),
                };
                (self.position_in(lines, marks, start), self.position_in(lines, marks, end))
            }
        }
    }

    /// Byte range Spectral's CLI reports for a value in a JSON document. The CLI parses every
    /// file, JSON included, with its YAML parser, whose ranges differ from
    /// the JSON tokens for containers: an object member's container starts
    /// one character after its key, and every non-empty container ends
    /// where its last child's range ends. Scalars and empty containers use
    /// their token, except for that start.
    fn yaml_range(&self, at: Location) -> (u32, u32) {
        let n = self.node(at.node);
        let start = match (n.kind, at.key_end) {
            (Kind::Object | Kind::Array, Some(key_end)) => key_end + 1,
            _ => n.start,
        };
        let mut last = at.node;
        loop {
            let next = match self.node(last).kind {
                Kind::Object => self.object_entries(last).last().map(|e| e.value),
                Kind::Array => self.array_items(last).last().copied(),
                _ => None,
            };
            match next {
                Some(child) => last = child,
                None => break,
            }
        }
        (start, self.node(last).end)
    }

    /// Target pointer of a local `$ref` (`#...`), when `id` is an object
    /// whose `$ref` is a string.
    pub fn local_ref(&self, id: u32) -> Option<Cow<'_, str>> {
        // The resolver follows any `#...` pointer, spaces included
        // (`#/components/schemas/Notify Response`).
        self.any_ref(id).filter(|target| target.starts_with('#'))
    }

    /// The string `$ref` of an object.
    fn any_ref(&self, id: u32) -> Option<Cow<'_, str>> {
        if !self.node(id).has_ref {
            return None;
        }
        self.str_value(self.get(id, "$ref")?)
    }

    fn ref_use(&self, id: u32) -> Option<RefUse> {
        if !self.node(id).has_ref {
            return None;
        }
        self.refs.uses.get(&id).copied()
    }

    /// Where an object's `$ref` points, when the resolved document has what
    /// is there in its place, if anything is.
    pub fn resolved_ref(&self, id: u32) -> Option<&Pointer> {
        self.ref_use(id).filter(|r| r.resolved).map(|r| &self.refs.pointers[r.pointer as usize])
    }

    /// What the `$ref`s that count as uses point at.
    pub fn used_pointers(&self) -> impl Iterator<Item = &Pointer> {
        let used: HashSet<u32, IdHash> = self.refs.uses.values().filter(|r| r.counted).map(|r| r.pointer).collect();
        used.into_iter().map(|pointer| &self.refs.pointers[pointer as usize])
    }

    /// Why `$ref`s find nothing, but for those to the document itself in it.
    pub fn ref_errors(&self) -> &[RefError] {
        &self.refs.errors
    }

    /// Final target of a chain of local `$ref`s from `id` and its source
    /// path. `None` when the resolved document keeps `id` as it is. Stops on
    /// a cycle or a missing target, with the last `$ref` object.
    pub fn ref_target(&self, id: u32) -> Option<(u32, &[String])> {
        let mut found = None;
        let mut current = id;
        for _ in 0..MAX_REF_HOPS {
            let Some(Pointer { path, target: Some(target), .. }) = self.resolved_ref(current) else { break };
            found = Some((*target, path.as_slice()));
            current = *target;
        }
        found
    }

    /// The schema at the end of a chain of `$ref`s from `id`, also for a
    /// `$ref` in a cycle, which the resolved document keeps as it is. `id`
    /// when it has no `$ref` or its target is not there. Stops after
    /// `MAX_REF_HOPS`, so a chain that is a loop ends.
    pub fn follow(&self, id: u32) -> u32 {
        let mut current = id;
        for _ in 0..MAX_REF_HOPS {
            let Some(target) = self.ref_use(current).and_then(|use_| self.refs.pointers[use_.pointer as usize].target) else { break };
            current = target;
        }
        current
    }

    /// What the `$ref` of `id` points at in this file, and its path there,
    /// also for a `$ref` in a cycle. `None` when nothing is there.
    pub fn ref_step(&self, id: u32) -> Option<(u32, &[String])> {
        let pointer = &self.refs.pointers[self.ref_use(id)?.pointer as usize];
        pointer.target.filter(|_| pointer.file == 0).map(|target| (target, pointer.path.as_slice()))
    }

    /// Whether an object with a `$ref` has an object or array beside it that
    /// `target` has under the same key.
    pub fn shares_members(&self, id: u32, target: u32) -> bool {
        let is_container = |id: u32| matches!(self.node(id).kind, Kind::Object | Kind::Array);
        self.object_entries(id)
            .iter()
            .filter(|e| is_container(e.value))
            .any(|e| self.get(target, &self.key_in(id, e)).is_some_and(is_container))
    }

    /// The `Reach` of what a resolved `$ref` leads to.
    pub fn reach(&self, id: u32) -> Reach {
        let Some(RefUse { pointer, resolved: true, .. }) = self.ref_use(id) else { return Reach::Same };
        self.refs.reaches.get_or_init(|| self.find_reaches())[pointer as usize]
    }

    fn find_reaches(&self) -> Vec<Reach> {
        let pointers = &self.refs.pointers;
        let mut reaches = Vec::with_capacity(pointers.len());
        let mut leads_to: Vec<Vec<u32>> = vec![Vec::new(); pointers.len()];
        // What each target has itself, then what the targets it leads to have.
        for (i, pointer) in pointers.iter().enumerate() {
            let mut reach = match pointer {
                Pointer { indirect: true, .. } => Reach::EachWay,
                Pointer { file: 1.., .. } => Reach::EachWay,
                _ if pointer.path.iter().all(|s| is_readable(s)) => Reach::Same,
                _ => Reach::ThroughRefs,
            };
            let mut stack: Vec<u32> = pointer.target.into_iter().collect();
            while let Some(id) = stack.pop() {
                if self.refs.external.contains(&id) {
                    reach = Reach::EachWay;
                } else if let Some(RefUse { pointer, resolved: true, .. }) = self.ref_use(id) {
                    leads_to[i].push(pointer);
                    continue;
                }
                let entries = self.object_entries(id);
                if reach == Reach::Same && !entries.iter().all(|e| is_readable(&self.key_in(id, e))) {
                    reach = Reach::ThroughRefs;
                }
                stack.extend(entries.iter().map(|e| e.value).chain(self.array_items(id).iter().copied()).filter(|&v| matches!(self.node(v).kind, Kind::Object | Kind::Array)));
            }
            reaches.push(reach);
        }
        loop {
            let mut changed = false;
            for (i, targets) in leads_to.iter().enumerate() {
                let reach = targets.iter().map(|&t| reaches[t as usize]).fold(reaches[i], Reach::max);
                changed |= reach != reaches[i];
                reaches[i] = reach;
            }
            if !changed {
                return reaches;
            }
        }
    }

    /// Follows local `$ref`s from `id` to the value they point at.
    pub fn deref(&self, id: u32) -> u32 {
        self.ref_target(id).map_or(id, |(target, _)| target)
    }

    /// Maps a path in the resolved document back to where it lives in the
    /// source, as Spectral's `findAssociatedItemForPath` does.
    ///
    /// Spectral first takes the longest prefix that exists in the resolved
    /// document and walks it through the source (`traverseObjUntilRef`).
    /// Only when that walk runs out of keys at a `$ref`, or ends on an
    /// object holding nothing but a `$ref`, is the path mapped through refs.
    /// A `$ref` with siblings that the path continues into (say a sibling
    /// `example`) keeps the result in the source document as written.
    pub fn source_location(&self, resolved_path: &[String]) -> SourcePlace {
        let prefix = self.resolved_prefix(resolved_path);
        let (file, (path, location)) = match self.walk_until_ref(prefix) {
            Some(true) => match self.through_refs(resolved_path) {
                Ok((file, path)) => (file, self.closest_in(file, &path)),
                Err(file) => (file, self.closest_in(file, resolved_path)),
            },
            Some(false) => (0, self.closest(prefix)),
            // The walk threw: Spectral keeps the resolved prefix as the
            // path, which has no range as it is not in the source.
            None => return SourcePlace { file: 0, path: prefix.to_vec(), location: None },
        };
        SourcePlace { file, path, location: Some(location) }
    }

    /// The longest prefix of `path` that exists once `$ref`s are resolved.
    fn resolved_prefix<'p>(&self, path: &'p [String]) -> &'p [String] {
        let mut id = self.deref(self.root);
        for (i, segment) in path.iter().enumerate() {
            match self.child(id, segment) {
                Some(next) => id = self.deref(next),
                None => return &path[..i],
            }
        }
        path
    }

    /// `traverseObjUntilRef`: `Some(true)` when the path leads into a
    /// `$ref`, `Some(false)` when it stays in the source, `None` when a
    /// segment is missing with no `$ref` to blame.
    fn walk_until_ref(&self, path: &[String]) -> Option<bool> {
        let has_ref = |id: u32| self.node(id).has_ref && self.get(id, "$ref").is_some_and(|r| self.node(r).kind == Kind::String);
        let mut piece = self.root;
        for segment in path {
            if !matches!(self.node(piece).kind, Kind::Object | Kind::Array) {
                return None;
            }
            match self.child(piece, segment) {
                Some(next) => piece = next,
                None if has_ref(piece) => return Some(true),
                None => return None,
            }
        }
        Some(has_ref(piece) && self.object_entries(piece).len() == 1)
    }

    /// The jump through every `$ref` on the way, as Spectral's `refMap` walk:
    /// the file and the path it ends with. `Err` with the file in which one
    /// leads to something that is not at hand.
    fn through_refs(&self, resolved_path: &[String]) -> Result<(u32, Vec<String>), u32> {
        let mut at = RefWalk { file: 0, path: Vec::with_capacity(resolved_path.len()), node: Some(self.root) };
        self.jump_refs(&mut at)?;
        for segment in resolved_path {
            at.path.push(segment.clone());
            at.node = at.node.and_then(|n| self.child(n, segment));
            self.jump_refs(&mut at)?;
        }
        // Spectral builds this path as a URI fragment (`encodePointerUriFragment`)
        // and decodes only `~0`/`~1` on the way back, so a key that URI
        // encoding changes (`:`, `{`, a space, non-ASCII) is not found and
        // the path stops before it.
        let readable = at.path.iter().position(|segment| !is_readable(segment)).unwrap_or(at.path.len());
        at.path.truncate(readable);
        Ok((at.file, at.path))
    }

    fn jump_refs(&self, at: &mut RefWalk) -> Result<(), u32> {
        for _ in 0..MAX_REF_HOPS {
            let Some(id) = at.node else { break };
            if self.refs.external.contains(&id) {
                return Err(at.file);
            }
            let Some(use_) = self.ref_use(id) else { break };
            let pointer = &self.refs.pointers[use_.pointer as usize];
            // A circular `$ref` to another file is in `refMap` all the same.
            if !use_.resolved && pointer.file == at.file {
                break;
            }
            // The path is the pointer as written. Below one that leads
            // through a `$ref`, Spectral finds no further `$ref`s to follow.
            at.node = match pointer.indirect {
                true => None,
                false => pointer.target,
            };
            at.file = pointer.file;
            at.path.clone_from(&pointer.path);
        }
        Ok(())
    }

    /// Zero-based line and UTF-16 column in the document itself, when it is
    /// JSON, matching Spectral's `range`.
    pub fn position(&self, offset: u32) -> Position {
        match &self.files[0].places {
            Places::Json { lines, marks, .. } => self.position_in(lines, marks, offset),
            Places::Yaml(_) => Position::default(),
        }
    }

    /// Bytes held by the parsed structure, excluding the source text.
    pub fn structure_bytes(&self) -> usize {
        self.nodes.capacity() * size_of::<Node>() + self.items.capacity() * size_of::<u32>() + self.entries.capacity() * size_of::<Entry>()
    }
}

/// Where a path through `$ref`s has got to.
struct RefWalk {
    file: u32,
    path: Vec<String>,
    /// `None` when nothing is there.
    node: Option<u32>,
}

const UTF16_STEP: usize = 4096;

fn utf16_marks(source: &str) -> Vec<(u32, u32)> {
    let mut marks = vec![(0u32, 0u32)];
    let mut utf16 = 0u32;
    let mut next = UTF16_STEP;
    for (byte, c) in source.char_indices() {
        if byte >= next {
            marks.push((byte as u32, utf16));
            next = byte + UTF16_STEP;
        }
        utf16 += c.len_utf16() as u32;
    }
    marks
}

fn line_starts(source: &str) -> Vec<u32> {
    let mut starts = vec![0u32];
    starts.extend(source.bytes().enumerate().filter(|(_, b)| *b == b'\n').map(|(i, _)| i as u32 + 1));
    starts.shrink_to_fit();
    starts
}

/// Decodes JSON string escapes. Borrows when there are none.
pub fn decode_string(raw: &str) -> Cow<'_, str> {
    if !raw.contains('\\') {
        return Cow::Borrowed(raw);
    }
    let mut out = String::with_capacity(raw.len());
    let mut chars = raw.chars();
    while let Some(c) = chars.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        match chars.next() {
            Some('n') => out.push('\n'),
            Some('t') => out.push('\t'),
            Some('r') => out.push('\r'),
            Some('b') => out.push('\u{8}'),
            Some('f') => out.push('\u{c}'),
            Some('u') => {
                let high = read_hex4(&mut chars);
                let code = match high {
                    Some(h) if (0xD800..0xDC00).contains(&h) => {
                        let mut look = chars.clone();
                        match (look.next(), look.next(), read_hex4(&mut look)) {
                            (Some('\\'), Some('u'), Some(low)) if (0xDC00..0xE000).contains(&low) => {
                                chars = look;
                                Some(0x10000 + ((h - 0xD800) << 10) + (low - 0xDC00))
                            }
                            _ => None,
                        }
                    }
                    other => other,
                };
                out.push(code.and_then(char::from_u32).unwrap_or('\u{FFFD}'));
            }
            Some(other) => out.push(other),
            None => {}
        }
    }
    Cow::Owned(out)
}

fn read_hex4(chars: &mut std::str::Chars<'_>) -> Option<u32> {
    let mut value = 0u32;
    for _ in 0..4 {
        value = value * 16 + chars.next()?.to_digit(16)?;
    }
    Some(value)
}

struct Parser<'a> {
    bytes: &'a [u8],
    pos: usize,
    nodes: Vec<Node>,
    items: Vec<u32>,
    entries: Vec<Entry>,
    // Children of containers still open. On close, a container moves its
    // tail of the stack into `items`/`entries` so its children are contiguous.
    item_stack: Vec<u32>,
    entry_stack: Vec<Entry>,
    plain_keys: bool,
}

struct Parsed {
    nodes: Vec<Node>,
    items: Vec<u32>,
    entries: Vec<Entry>,
    root: u32,
    /// No object has a repeated key or YAML's merge key, `<<`.
    plain_keys: bool,
}

/// Objects up to this size are checked for repeated keys without a set.
const SMALL_OBJECT: usize = 16;

impl<'a> Parser<'a> {
    fn read(source: &'a str) -> Result<Parsed, ParseError> {
        let mut parser = Parser {
            bytes: source.as_bytes(),
            pos: 0,
            nodes: Vec::new(),
            items: Vec::new(),
            entries: Vec::new(),
            item_stack: Vec::new(),
            entry_stack: Vec::new(),
            plain_keys: true,
        };
        parser.skip_ws();
        let root = parser.value(0)?;
        parser.skip_ws();
        if parser.pos != parser.bytes.len() {
            return Err(parser.error("trailing characters"));
        }
        let Parser { nodes, items, entries, plain_keys, .. } = parser;
        Ok(Parsed { nodes, items, entries, root, plain_keys })
    }

    /// Whether the entries from `first` on have a repeated key or `<<`.
    fn check_keys(&self, first: usize, escaped: bool) -> bool {
        let entries = &self.entries[first..];
        let raw = |e: &Entry| &self.bytes[e.key_start as usize + 1..e.key_end as usize - 1];
        if escaped {
            let mut seen = HashSet::with_capacity(entries.len());
            return entries.iter().all(|e| {
                let key = std::str::from_utf8(raw(e)).map(decode_string).unwrap_or_default();
                key != "<<" && seen.insert(key)
            });
        }
        if entries.len() > SMALL_OBJECT {
            let mut seen = HashSet::with_capacity(entries.len());
            return entries.iter().all(|e| raw(e) != b"<<" && seen.insert(raw(e)));
        }
        entries.iter().enumerate().all(|(i, e)| raw(e) != b"<<" && entries[..i].iter().all(|before| raw(before) != raw(e)))
    }

    fn error(&self, message: &'static str) -> ParseError {
        ParseError { offset: self.pos, message }
    }

    fn skip_ws(&mut self) {
        while let Some(b' ' | b'\n' | b'\r' | b'\t') = self.bytes.get(self.pos) {
            self.pos += 1;
        }
    }

    fn push(&mut self, kind: Kind, start: usize, first: usize, len: usize) -> u32 {
        let id = self.nodes.len() as u32;
        self.nodes.push(Node::container(kind, start as u32, self.pos as u32, first as u32, len as u32));
        id
    }

    fn value(&mut self, depth: usize) -> Result<u32, ParseError> {
        if depth > MAX_DEPTH {
            return Err(self.error("nesting too deep"));
        }
        let start = self.pos;
        match self.bytes.get(self.pos) {
            Some(b'{') => self.object(depth),
            Some(b'[') => self.array(depth),
            Some(b'"') => {
                let escaped = self.string()?;
                let id = self.push(Kind::String, start, 0, 0);
                self.nodes[id as usize].escaped = escaped;
                Ok(id)
            }
            Some(b't') => self.literal(b"true", Kind::Bool),
            Some(b'f') => self.literal(b"false", Kind::Bool),
            Some(b'n') => self.literal(b"null", Kind::Null),
            Some(b'-' | b'0'..=b'9') => {
                self.number()?;
                Ok(self.push(Kind::Number, start, 0, 0))
            }
            Some(_) => Err(self.error("unexpected character")),
            None => Err(self.error("unexpected end of input")),
        }
    }

    /// Skips digits, of which there must be at least one.
    fn digits(&mut self) -> Result<(), ParseError> {
        let start = self.pos;
        while let Some(b'0'..=b'9') = self.bytes.get(self.pos) {
            self.pos += 1;
        }
        if self.pos == start { Err(self.error("expected a digit")) } else { Ok(()) }
    }

    fn number(&mut self) -> Result<(), ParseError> {
        if self.bytes.get(self.pos) == Some(&b'-') {
            self.pos += 1;
        }
        match self.bytes.get(self.pos) {
            Some(b'0') => self.pos += 1,
            _ => self.digits()?,
        }
        if self.bytes.get(self.pos) == Some(&b'.') {
            self.pos += 1;
            self.digits()?;
        }
        if let Some(b'e' | b'E') = self.bytes.get(self.pos) {
            self.pos += 1;
            if let Some(b'+' | b'-') = self.bytes.get(self.pos) {
                self.pos += 1;
            }
            self.digits()?;
        }
        Ok(())
    }

    fn literal(&mut self, word: &[u8], kind: Kind) -> Result<u32, ParseError> {
        let start = self.pos;
        if !self.bytes[self.pos..].starts_with(word) {
            return Err(self.error("invalid literal"));
        }
        self.pos += word.len();
        Ok(self.push(kind, start, 0, 0))
    }

    /// Scans a string token, leaving `pos` after the closing quote. Returns
    /// whether it has escapes.
    fn string(&mut self) -> Result<bool, ParseError> {
        self.pos += 1;
        let mut escaped = false;
        loop {
            match self.bytes.get(self.pos) {
                Some(b'"') => {
                    self.pos += 1;
                    return Ok(escaped);
                }
                Some(b'\\') => {
                    escaped = true;
                    let length = match self.bytes.get(self.pos + 1) {
                        Some(b'"' | b'\\' | b'/' | b'b' | b'f' | b'n' | b'r' | b't') => 2,
                        Some(b'u') if self.bytes.get(self.pos + 2..self.pos + 6).is_some_and(|hex| hex.iter().all(u8::is_ascii_hexdigit)) => 6,
                        _ => return Err(self.error("invalid escape")),
                    };
                    self.pos += length;
                }
                Some(0..0x20) => return Err(self.error("control character in a string")),
                Some(_) => self.pos += 1,
                None => return Err(self.error("unterminated string")),
            }
        }
    }

    fn array(&mut self, depth: usize) -> Result<u32, ParseError> {
        let start = self.pos;
        self.pos += 1;
        let mark = self.item_stack.len();
        self.skip_ws();
        if self.bytes.get(self.pos) == Some(&b']') {
            self.pos += 1;
            return Ok(self.push(Kind::Array, start, self.items.len(), 0));
        }
        loop {
            self.skip_ws();
            let child = self.value(depth + 1)?;
            self.item_stack.push(child);
            self.skip_ws();
            match self.bytes.get(self.pos) {
                Some(b',') => self.pos += 1,
                Some(b']') => {
                    self.pos += 1;
                    break;
                }
                _ => return Err(self.error("expected ',' or ']'")),
            }
        }
        let first = self.items.len();
        let len = self.item_stack.len() - mark;
        self.items.extend(self.item_stack.drain(mark..));
        Ok(self.push(Kind::Array, start, first, len))
    }

    fn object(&mut self, depth: usize) -> Result<u32, ParseError> {
        let start = self.pos;
        self.pos += 1;
        let mark = self.entry_stack.len();
        let mut has_ref = false;
        let mut any_escaped = false;
        self.skip_ws();
        if self.bytes.get(self.pos) == Some(&b'}') {
            self.pos += 1;
            return Ok(self.push(Kind::Object, start, self.entries.len(), 0));
        }
        loop {
            self.skip_ws();
            if self.bytes.get(self.pos) != Some(&b'"') {
                return Err(self.error("expected string key"));
            }
            let key_start = self.pos;
            let escaped = self.string()?;
            let key_end = self.pos;
            any_escaped |= escaped;
            has_ref |= escaped || self.bytes[key_start..key_end] == *b"\"$ref\"";
            self.skip_ws();
            if self.bytes.get(self.pos) != Some(&b':') {
                return Err(self.error("expected ':'"));
            }
            self.pos += 1;
            self.skip_ws();
            let value = self.value(depth + 1)?;
            self.entry_stack.push(Entry { key_start: key_start as u32, key_end: key_end as u32, value });
            self.skip_ws();
            match self.bytes.get(self.pos) {
                Some(b',') => self.pos += 1,
                Some(b'}') => {
                    self.pos += 1;
                    break;
                }
                _ => return Err(self.error("expected ',' or '}'")),
            }
        }
        let first = self.entries.len();
        let len = self.entry_stack.len() - mark;
        self.entries.extend(self.entry_stack.drain(mark..));
        self.plain_keys = self.plain_keys && self.check_keys(first, any_escaped);
        let id = self.push(Kind::Object, start, first, len);
        self.nodes[id as usize].set_keys(any_escaped, has_ref);
        Ok(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(s: &str) -> Document {
        Document::parse_json(s.to_string()).expect("valid JSON")
    }

    #[test]
    fn nested_children_stay_with_their_parent() {
        // The trap: inner containers close first, so a naive flat push
        // would interleave grandchildren with the outer array's children.
        let d = parse(r#"[[1,2],{"a":[3]},4]"#);
        let outer = d.array_items(d.root);
        assert_eq!(outer.len(), 3);
        assert_eq!(d.array_items(outer[0]).len(), 2);
        let a = d.get(outer[1], "a").expect("key a");
        assert_eq!(d.array_items(a).len(), 1);
        assert_eq!(d.node(outer[2]).kind, Kind::Number);
    }

    #[test]
    fn escaped_keys_and_surrogate_pairs_decode() {
        let d = parse(&escapes(r#"{"a~"b":"~ud83d~ude00~n"}"#));
        let e = d.object_entries(d.root)[0];
        assert_eq!(d.key(&e), "a\"b");
        assert_eq!(d.str_value(e.value).as_deref(), Some("😀\n"));
    }

    #[test]
    fn positions_are_zero_based_utf16() {
        let d = parse("{\n  \"é😀\": 1\n}");
        let e = d.object_entries(d.root)[0];
        // "é" is 1 UTF-16 unit, "😀" is 2, so the value starts at column 9.
        assert_eq!(d.position(d.node(e.value).start), Position { line: 1, character: 9 });
    }

    /// Writes backslashes as `~`, so no editor turns an escape into its
    /// character.
    fn escapes(text: &str) -> String {
        text.replace('~', "\\")
    }

    fn path(segments: &[&str]) -> Vec<String> {
        segments.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn source_location_follows_refs_into_their_targets() {
        // A result at paths./a.get.tags.0 in the resolved document lives
        // under components, because /a is a $ref to a shared path item.
        let d = parse(
            r##"{"paths":{"/a":{"$ref":"#/components/pathItems/shared"}},
                "components":{"pathItems":{"shared":{"get":{"tags":["x"]}}}}}"##,
        );
        let found = d.source_location(&path(&["paths", "/a", "get", "tags", "0"]));
        assert_eq!(found.path, path(&["components", "pathItems", "shared", "get", "tags", "0"]));
    }

    #[test]
    fn source_location_follows_a_ref_to_a_ref() {
        let d = parse(r##"{"a":{"$ref":"#/b"},"b":{"$ref":"#/c"},"c":{"x":1}}"##);
        assert_eq!(d.source_location(&path(&["a", "x"])).path, path(&["c", "x"]));
    }

    #[test]
    fn source_location_stops_at_the_closest_existing_path() {
        let d = parse(r#"{"a":{"b":1}}"#);
        assert_eq!(d.source_location(&path(&["a", "missing", "deeper"])).path, path(&["a"]));
    }

    fn yaml_range_at(d: &Document, segments: &[&str]) -> ((u32, i32), (u32, i32)) {
        let (_, at) = d.closest(&path(segments));
        let (start, end) = d.range(at);
        ((start.line, start.character), (end.line, end.character))
    }

    #[test]
    fn yaml_ranges_match_spectral_cli() {
        // Expected values come from @stoplight/yaml's getLocationForJsonPath
        // on the same text, which is what `spectral lint` reports.
        let d = parse("{\n  \"info\": { \"a\": 1 },\n  \"o\": {\n    \"k\": [1,\n 2],\n    \"n\": 12.5\n  },\n  \"e\": {}\n}");
        assert_eq!(yaml_range_at(&d, &[]), ((0, 0), (7, 9)));
        assert_eq!(yaml_range_at(&d, &["info"]), ((1, 9), (1, 18)));
        assert_eq!(yaml_range_at(&d, &["info", "a"]), ((1, 17), (1, 18)));
        assert_eq!(yaml_range_at(&d, &["o"]), ((2, 6), (5, 13)));
        assert_eq!(yaml_range_at(&d, &["o", "k"]), ((3, 8), (4, 2)));
        assert_eq!(yaml_range_at(&d, &["o", "missing"]), ((2, 6), (5, 13)));
        assert_eq!(yaml_range_at(&d, &["e"]), ((7, 6), (7, 9)));

        // Array items start at their own bracket, not after a key.
        let d = parse(r#"[{"a":1}, {"b":[]} , [ 3 ]]"#);
        assert_eq!(yaml_range_at(&d, &["1"]), ((0, 10), (0, 17)));
        assert_eq!(yaml_range_at(&d, &["2"]), ((0, 21), (0, 24)));
    }

    #[test]
    fn pointers_decode_escapes_and_percent_encoding() {
        assert_eq!(pointer_to_path("#/paths/~1a~0b/%7Bid%7D"), Some(path(&["paths", "/a~b", "{id}"])));
        assert_eq!(pointer_to_path("#"), Some(vec![]));
        assert_eq!(pointer_to_path("other.json#/a"), None);
    }

    #[test]
    fn deref_survives_cycles() {
        let d = parse(r##"{"a":{"$ref":"#/b"},"b":{"$ref":"#/a"}}"##);
        let a = d.get(d.root, "a").expect("a");
        assert_eq!(d.node(d.deref(a)).kind, Kind::Object);
    }

    #[test]
    fn a_ref_key_or_value_written_with_escapes_still_resolves() {
        // The trap: the parser marks `$ref` objects by their raw key, and
        // an escaped key spells `$ref` differently.
        let d = parse(&escapes(r##"{"a":{"~u0024ref":"#~/b"},"b":{"x":1}}"##));
        let a = d.get(d.root, "a").expect("a");
        assert_eq!(Some(d.deref(a)), d.get(d.root, "b"));
        assert!(d.source.contains("u0024"));
    }

    #[test]
    fn strings_compare_by_value_not_spelling() {
        let d = parse(&escapes(r#"["~u0061","a","b"]"#));
        let items = d.array_items(d.root);
        assert!(d.same_string(items[0], &d, items[1]));
        assert!(!d.same_string(items[1], &d, items[2]));
    }

    /// What `$ref`s at `path` resolve to, as the path of the target.
    fn resolved(source: &str, at: &[&str]) -> Option<Vec<String>> {
        let d = Document::parse(source.to_string()).expect("a document");
        let id = d.node_at(&path(at)).expect("a node");
        d.ref_target(id).map(|(_, target)| target.to_vec())
    }

    #[test]
    fn a_ref_inside_its_own_target_stays() {
        let source = r##"{"s":{"A":{"p":{"next":{"$ref":"#/s/A"}}},"use":{"$ref":"#/s/A"}}}"##;
        assert_eq!(resolved(source, &["s", "A", "p", "next"]), None);
        assert_eq!(resolved(source, &["s", "use"]), Some(path(&["s", "A"])));
    }

    #[test]
    fn refs_of_a_longer_circle_stay() {
        let source = r##"{"s":{"A":{"b":{"$ref":"#/s/B"}},"B":{"a":{"$ref":"#/s/A"}},"use":{"$ref":"#/s/A"}}}"##;
        assert_eq!(resolved(source, &["s", "A", "b"]), None);
        assert_eq!(resolved(source, &["s", "B", "a"]), None);
        assert_eq!(resolved(source, &["s", "use"]), Some(path(&["s", "A"])));
    }

    #[test]
    fn refs_among_the_siblings_of_a_ref_are_not_found() {
        let source = r##"{"x":{"$ref":"#/y","oneOf":[{"$ref":"#/z"}]},"y":1,"z":2}"##;
        let d = Document::parse(source.to_string()).expect("a document");
        let uses = |at: &[&str]| d.ref_use(d.node_at(&path(at)).expect("a node")).is_some();
        assert!(uses(&["x"]));
        assert!(!uses(&["x", "oneOf", "0"]));
    }

    #[test]
    fn a_result_past_a_ref_to_another_document_keeps_its_own_path() {
        let source = r##"{"a":{"$ref":"#/b"},"b":{"c":{"$ref":"other.json"}}}"##;
        let d = Document::parse(source.to_string()).expect("a document");
        // The trap: without the other document this would be at `b.c`.
        assert_eq!(d.source_location(&path(&["a", "c"])).path, path(&["a"]));
    }

    #[test]
    fn reach_is_that_of_everything_a_ref_leads_to() {
        let source = r##"{"a":{"$ref":"#/b"},"b":{"c":{"$ref":"#/d"}},"d":{"x y":1},
                          "e":{"$ref":"#/f"},"f":{"g":{"$ref":"other.json"}},"h":{"$ref":"#/i"},"i":{"j":1}}"##;
        let d = Document::parse(source.to_string()).expect("a document");
        let reach = |at: &str| d.reach(d.node_at(&path(&[at])).expect("a node"));
        assert_eq!((reach("a"), reach("e"), reach("h")), (Reach::ThroughRefs, Reach::EachWay, Reach::Same));
    }

    #[test]
    fn only_strict_json_with_plain_keys_skips_the_yaml_parser() {
        let is_json = |source: &str| matches!(Document::parse(source.to_string()).expect("a document").files[0].places, Places::Json { .. });
        assert!(is_json(r#"{"a":[1.5e3,-0],"b":null}"#));
        assert!(!is_json(r#"{"a":1,"a":2}"#));
        assert!(!is_json(r#"{"<<":{"a":1}}"#));
        assert!(!is_json(r#"{"a":1,}"#));
        assert!(!is_json(r#"{"a":01}"#));
        assert!(!is_json("{\"a\":\"line\nbreak\"}"));
        assert!(!is_json(&escapes(r#"{"a":"~q"}"#)));
        assert!(!is_json("a: 1"));
    }

    #[test]
    fn rejects_trailing_garbage() {
        assert!(Document::parse_json("{} x".to_string()).is_err());
    }
}
