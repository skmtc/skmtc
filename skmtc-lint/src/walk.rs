//! Deep walks for JSONPath `..`.
//!
//! Spectral runs `$..` over its resolved document, where every `$ref` is
//! replaced by its target, so a shared schema is walked once per use. Its
//! results are then mapped back to source locations and deduplicated, so
//! only distinct source locations matter. This walk gets the same set from
//! the source document: it descends into each node once, follows a `$ref`
//! by continuing at the target's own location, and still reports every
//! parent-to-child edge, so key-dependent matches (`[description]`,
//! `@property`) see the key a value sits under.
//!
//! Where a result is reported can depend on how its place was reached
//! (`Reach`). Such targets are descended into again when reached through a
//! `$ref`, keeping the path they were reached by.

use std::fmt::Write;

use crate::doc::{Document, Entry, Kind, Reach};

#[derive(Clone, Copy)]
enum Step {
    Key(Entry),
    Index(u32),
}

/// Where a walk is. Most visits only look at the key and the value, so the
/// segments are written out when asked for.
pub struct Path<'d> {
    doc: &'d Document,
    /// Where the walk started, or the target of the last `$ref` followed.
    base: &'d [String],
    steps: Vec<Step>,
    /// The first of `steps` that is below `base`.
    from: usize,
    /// How the value being visited is descended into.
    reach: Reach,
    /// Below a `$ref` with siblings that the target has too: Spectral looks
    /// for the place among those, so it is reported by this path.
    beside_ref: bool,
}

impl Path<'_> {
    pub fn to_vec(&self) -> Vec<String> {
        let below = self.steps[self.from..].iter().map(|step| match step {
            Step::Key(entry) => self.doc.key(entry).into_owned(),
            Step::Index(i) => i.to_string(),
        });
        self.base.iter().cloned().chain(below).collect()
    }

    /// For `Walk::descendants` from the value being visited.
    pub fn reach(&self) -> Reach {
        self.reach
    }
}

pub struct Walk<'d> {
    doc: &'d Document,
    /// Follow `$ref`s, as for rules with `resolved: true`. Off, a `$ref`
    /// object is walked like any other object.
    follow_refs: bool,
    descended: Vec<bool>,
    /// The nodes descended into for `Reach::ThroughRefs`; filled when needed.
    through_refs: Vec<bool>,
    /// How many more nodes are descended into for `Reach::EachWay`. Spectral
    /// takes every way through a document, of which there can be very many.
    each_way: usize,
    /// The array index being visited, as text.
    index: String,
}

const MAX_EACH_WAY: usize = 200_000;
const MAX_DEPTH: usize = 2048;

impl<'d> Walk<'d> {
    pub fn new(doc: &'d Document, follow_refs: bool) -> Walk<'d> {
        Walk { doc, follow_refs, descended: vec![false; doc.nodes.len()], through_refs: Vec::new(), each_way: MAX_EACH_WAY, index: String::new() }
    }

    /// Calls `visit(path, key, value)` for every descendant of `start`
    /// (not `start` itself). With `follow_refs`, `value` is the resolved
    /// target and `path` is where the walk met it, which the linter maps
    /// back to the target's location.
    pub fn descendants(&mut self, start: u32, start_path: &[String], reach: Reach, visit: &mut dyn FnMut(&Path<'_>, &str, u32)) {
        let mut path = Path { doc: self.doc, base: start_path, steps: Vec::new(), from: 0, reach, beside_ref: false };
        self.walk(start, &mut path, visit);
    }

    /// Whether to descend into a node, which is then taken as done.
    fn enter(&mut self, node: u32, reach: Reach) -> bool {
        if reach == Reach::EachWay && self.each_way > 0 {
            self.each_way -= 1;
            return true;
        }
        let descended = match reach {
            Reach::Same => &mut self.descended,
            _ => {
                self.through_refs.resize(self.doc.nodes.len(), false);
                &mut self.through_refs
            }
        };
        !std::mem::replace(&mut descended[node as usize], true)
    }

    fn walk<'p>(&mut self, node: u32, path: &mut Path<'p>, visit: &mut dyn FnMut(&Path<'_>, &str, u32))
    where
        'd: 'p,
    {
        let reach = path.reach;
        // A circular document would be walked for ever.
        if path.steps.len() > MAX_DEPTH || !self.enter(node, reach) {
            return;
        }
        let doc = self.doc;
        for entry in doc.object_entries(node) {
            path.steps.push(Step::Key(*entry));
            self.child(entry.value, &doc.key_in(node, entry), path, visit);
            path.steps.pop();
        }
        for (i, &item) in doc.array_items(node).iter().enumerate() {
            path.steps.push(Step::Index(i as u32));
            let mut index = std::mem::take(&mut self.index);
            index.clear();
            let _ = write!(index, "{i}");
            self.child(item, &index, path, visit);
            self.index = index;
            path.steps.pop();
        }
    }

    fn child<'p>(&mut self, child: u32, key: &str, path: &mut Path<'p>, visit: &mut dyn FnMut(&Path<'_>, &str, u32))
    where
        'd: 'p,
    {
        let resolved = if self.follow_refs { self.doc.ref_target(child) } else { None };
        let saved = (path.base, path.from, path.reach, path.beside_ref);
        match resolved {
            Some((target, target_path)) => {
                path.beside_ref |= path.reach == Reach::Same && self.doc.shares_members(child, target);
                path.reach = match path.beside_ref {
                    true => Reach::EachWay,
                    false => self.doc.reach(child),
                };
                visit(path, key, target);
                if path.reach == Reach::Same {
                    (path.base, path.from) = (target_path, path.steps.len());
                }
                self.walk(target, path, visit);
            }
            None => {
                visit(path, key, child);
                self.walk(child, path, visit);
            }
        }
        (path.base, path.from, path.reach, path.beside_ref) = saved;
    }
}

/// Every descendant of the root, as `$..` sees it.
pub fn everything(doc: &Document, follow_refs: bool, visit: &mut dyn FnMut(&Path<'_>, &str, u32)) {
    Walk::new(doc, follow_refs).descendants(doc.root, &[], Reach::Same, visit);
}

/// Every object, the root included, in document order.
pub fn objects(doc: &Document, visit: &mut dyn FnMut(&Path<'_>, u32)) {
    if doc.node(doc.root).kind == Kind::Object {
        visit(&Path { doc, base: &[], steps: Vec::new(), from: 0, reach: Reach::Same, beside_ref: false }, doc.root);
    }
    everything(doc, false, &mut |path, _, node| {
        if doc.node(node).kind == Kind::Object {
            visit(path, node);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn visits(json: &str, follow: bool) -> Vec<String> {
        let doc = Document::parse_json(json.to_string()).expect("valid JSON");
        let mut seen = Vec::new();
        everything(&doc, follow, &mut |path, key, value| {
            seen.push(format!("{}|{}|{:?}", path.to_vec().join("."), key, doc.node(value).kind));
        });
        seen
    }

    #[test]
    fn follows_refs_to_the_target_location_once() {
        let got = visits(r##"{"a":{"$ref":"#/s"},"b":{"$ref":"#/s"},"s":{"x":1}}"##, true);
        // Both edges into the target are reported; the target's insides once.
        assert_eq!(got, ["a|a|Object", "s.x|x|Number", "b|b|Object", "s|s|Object"]);
    }

    #[test]
    fn paths_are_right_again_after_a_ref_was_followed() {
        // The trap: following a `$ref` moves the path's base and back.
        let got = visits(r##"{"a":[{"$ref":"#/s"},{"y":2}],"s":{"x":[1]}}"##, true);
        assert_eq!(got, ["a|a|Array", "a.0|0|Object", "s.x|x|Array", "s.x.0|0|Number", "a.1|1|Object", "a.1.y|y|Number", "s|s|Object"]);
    }

    #[test]
    fn without_following_a_ref_object_is_plain_data() {
        let got = visits(r##"{"a":{"$ref":"#/s"},"s":1}"##, false);
        assert_eq!(got, ["a|a|Object", "a.$ref|$ref|String", "s|s|Number"]);
    }

    fn linted_visits(json: &str) -> Vec<String> {
        let doc = Document::parse(json.to_string()).expect("a document");
        let mut seen = Vec::new();
        everything(&doc, true, &mut |path, _, _| seen.push(path.to_vec().join(".")));
        seen
    }

    #[test]
    fn a_circular_ref_is_plain_data_with_its_siblings() {
        let got = linted_visits(r##"{"s":{"next":{"$ref":"#/s","example":1}}}"##);
        assert_eq!(got, ["s", "s.next", "s.next.$ref", "s.next.example"]);
    }

    #[test]
    fn a_target_with_an_unreadable_key_is_also_walked_by_the_path_of_a_ref() {
        // The trap: both uses give the same results, so only one is walked.
        let got = linted_visits(r##"{"a":{"$ref":"#/s"},"b":{"$ref":"#/s"},"s":{"x y":1}}"##);
        assert_eq!(got, ["a", "a.x y", "b", "s", "s.x y"]);
    }

    #[test]
    fn a_target_with_an_external_ref_is_walked_by_each_path() {
        let got = linted_visits(r##"{"a":{"$ref":"#/s"},"b":{"$ref":"#/s"},"s":{"x":{"$ref":"o.json"}}}"##);
        assert_eq!(got, ["a", "a.x", "a.x.$ref", "b", "b.x", "b.x.$ref", "s", "s.x", "s.x.$ref"]);
    }

    #[test]
    fn a_ref_beside_members_of_its_target_keeps_its_path_below() {
        // The trap: `b` has an `x` of its own, where Spectral looks for `n`.
        let got = linted_visits(r##"{"a":{"$ref":"#/s"},"b":{"$ref":"#/s","x":{}},"s":{"x":{"n":1}}}"##);
        assert_eq!(got, ["a", "s.x", "s.x.n", "b", "b.x", "b.x.n", "s"]);
    }

    #[test]
    fn a_pointer_finds_what_earlier_refs_have_left() {
        let target = |json: &str| {
            let doc = Document::parse(json.to_string()).expect("a document");
            let at = doc.get(doc.root, "use").expect("a use");
            doc.resolved_ref(at).expect("a ref").target.map(|t| doc.source[doc.node(t).start as usize..doc.node(t).end as usize].to_string())
        };
        // `via` is replaced first, so the pointer leads into its target.
        let source = r##"{"via":{"$ref":"#/s","own":2},"use":{"$ref":"#/via/x"},"s":{"x":1}}"##;
        assert_eq!(target(source).as_deref(), Some("1"));
        // So what stood beside the `$ref` is gone.
        assert_eq!(target(&source.replace("/via/x", "/via/own")), None);
        // The trap: a use ahead of `via` in the document is looked up first.
        let early = r##"{"use":{"$ref":"#/via/own"},"via":{"$ref":"#/s","own":2},"s":{"x":1}}"##;
        assert_eq!(target(early).as_deref(), Some("2"));
        assert_eq!(target(&early.replace("/via/own", "/via/x")), None);
    }

    #[test]
    fn survives_cycles() {
        let got = visits(r##"{"s":{"next":{"$ref":"#/s"}}}"##, true);
        assert_eq!(got, ["s|s|Object", "s.next|next|Object"]);
    }
}
