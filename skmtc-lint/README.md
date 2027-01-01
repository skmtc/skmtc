# skmtc-lint

A Rust port of [Spectral](https://github.com/stoplightio/spectral), the OpenAPI
linter. The goals are to be much faster on large specs and to run inside
Cloudflare Workers, which allow 128 MB of memory and no `new Function`.

`skmtc lint` runs the wasm build of this crate. To put a new build into the
CLI, run `deno task wasm-sync skmtc-lint` in `deno/` (it needs Docker), then
run the tests that `deno/cli/lint/README.md` names. The crate was
named skmtc-lint before it moved into this repository.

Status: all 57 `spectral:oas` rules (46 of them recommended) in
`@stoplight/spectral-rulesets` 1.23.1, the version the harness runs;
`rules::SPECTRAL_OAS` lists them. On Cloudflare's spec all 4,542 of
Spectral's results match exactly, with paths, messages and ranges, and no
extra results. `lint` on that spec takes ~0.4 s (Spectral: 28.9 s);
`SKMTC_LINT_TIMINGS=1` prints each rule's time.

A second ruleset, `skmtc:edge-cases`, is not Spectral's. Its 42 rules
(`rules::SKMTC_EDGE_CASES`) find the places in an OpenAPI 3 document that
Skmtc reads in another way than the rules say, reads with a loss, or
removes. Most of them read one schema as it is written. The rules for an
`allOf` with a conflict read each member with its `$ref` followed, and
compare the members. They do not merge them. The four rules for a cycle
read the graph of the schemas that `$ref`s point at. The eleven rules of
`src/rules/positions.rs` read the positions of the operations, and follow
each `$ref` to the schemas that a position reaches: a string with
`format: binary` where the value is text, a `readOnly` or `writeOnly`
property on the side that does not send it, a component that has a
request form and a response form, and the forms of those cases that need
an answer of their own, such as a `required` list in another `allOf`
member. `fixtures/positions/` has
their documents and results. A ruleset file turns it on with `extends: skmtc:edge-cases`.
`fixtures/edge-cases/` has a document for each version with the results
that the rules give for it. It has the forms that are near a case and are
none, and each keyword of a rule that reads many. `tests/cake_shop_full.rs`
runs the rules on Cake Shop Full (`deno/cake-shop/full/`), the
document with one site for each case that core's tests read too.

Input is JSON or YAML, OpenAPI 2.0 to 3.2, in one file or several. Known
differences:
- `$ref`s to URLs are not followed.
- Rulesets can turn rules on and off and change their severities. Rules with a
  definition of their own are not run (see "Rulesets").
- Spectral can fail to follow `$ref`s in split documents (see "Split
  documents").
- AJV refuses a schema whose root `id` it has had before. That depends on the
  order in which Spectral comes to the schemas, and is not reproduced.
- Where Spectral crashes on a document, skmtc-lint gives results.

On 1,407 hub catalog specs (855 JSON, 552 YAML), the fixtures and Cloudflare's
spec, all 374,518 of Spectral's results match exactly, with none extra. The
specs are four random, size-stratified samples, the catalog's four 3.2 specs,
and seven picked for pointers that lead through other `$ref`s. One more sampled
spec matches except for four results that need documents from the network, and
Spectral did not finish on another.

Those figures come after the differences in each sample were fixed. What an
unseen sample gives is the better guide. Of the last one, 298 of 299 specs
matched: none of 94,461 results was missing, and ten were extra.

All 13,317 YAML specs in the catalog copy read the same as with
`@stoplight/yaml` (`harness/yaml-compare.mjs`).

The validator has three modes (`schema::validate::Options`): `EXAMPLES` is
the `schema` function's draft-04, first-error AJV; `META_04` and `META_2020`
check a schema against its meta-schema; `DOCUMENT` is the precompiled Ajv2020
document validators (`allErrors`, `ajv-errors`, `inlineRefs: false`).

## Licenses

skmtc-lint is in part a translation of Spectral and the projects it is built
with. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) has their copyright
notices and licenses, and those of the data files and libraries in it. The
extension's package has a copy. After a change of dependencies, or of what is
translated from where:

```sh
node harness/notices.mjs           # writes it; what is translated is listed in the script
node harness/notices.mjs --check   # fails when it is not up to date
```

## Split documents

`files::Project` reads a document and asks for the files its `$ref`s lead to,
so a host without a file system can hand them over. The values of all files
are in one `Document`, where a `$ref` to another file leads to a node like any
other. `SourcePlace` says which file a result is in.

Spectral resolves files while it loads them, so its results for a split
document can change from run to run. On 40 catalog specs that were split in
three ways (`harness/split.mjs`), it disagreed with itself on 4 of 118, and
crashed on 2. The errors that come and go are about `$ref`s back to the
document, as in "must define parameter". skmtc-lint follows every `$ref`
that is not circular, and gives the results of the same spec in one file.

`harness/compare-files.mjs` compares split documents, and with `--twice`
Spectral with itself:
- On the specs of DigitalOcean (3,673 files), OpenProject and Redocly's
  starter, all 3,384 results match.
- On 158 split documents, 146 match. The other 12 are ones where Spectral
  does not give the results it gives for the same spec in one file, but for
  some example checks of circular schemas, which depend on where a circle is
  broken.

Two places differ from Spectral on purpose: a `$ref` in another file that
finds nothing is reported where it stands, and a pointer into another file is
followed through `$ref`s there.

## Rulesets

`ruleset::RulesetReader` reads a ruleset and the local files it extends:
`extends` with `all`, `recommended` and `off`, `rules` with severities or
true and false, `overrides` and `except` for files and pointers, and
`parserOptions`. It reports what it does not read: rules with a definition of
their own, and rulesets from packages, URLs and JavaScript.

Of 205 public rulesets for OpenAPI on GitHub, 113 need no more than that. With
the 91 of them that extend no files, all results for two documents match
Spectral's.

## VS Code and Cursor

`vscode/` is an extension that shows the results as you type. It runs the wasm
module in a worker thread.

```sh
cd vscode
pnpm install
pnpm package                                  # dist/openapi-lint.vsix
code --install-extension dist/openapi-lint.vsix
pnpm test                                     # needs `pnpm build:wasm` once
LARGE_SPEC=<large.json> pnpm test:editor      # in VS Code, in a profile of its own
```

## Cloudflare Workers

The library builds for `wasm32-unknown-unknown` with no clock, filesystem
or environment access (timings live in the CLI). `src/wasm.rs` exports
`alloc`, `lint` and `free`, and `start`, `wanted`, `add` and `finish` for
documents in several files. `report` gives the results of one document grouped
by rule, a few of each, for hosts that cannot hold or show them all: a document
indented with tabs has 368,356. `harness/wasm-lint.mjs` runs `lint` and checks
the results against the native build:

```sh
cargo build --release --lib --target wasm32-unknown-unknown
node harness/wasm-lint.mjs <spec.json>
```

The module is 1.8 MB (0.5 MB gzipped). Locally, on the five specs in the
table below, wasm `lint` takes 0.5 to 1.2 s and peaks at 18 to 43 MB of linear
memory. The largest sampled YAML specs (4.8 and 4.5 MB) take 0.3 and 0.5 s,
and peak at 20 and 32 MB.

`worker/` is a minimal Worker around the module: POST an OpenAPI JSON or YAML
document, get Spectral-shaped results. Run locally in workerd:

```sh
cp target/wasm32-unknown-unknown/release/skmtc_lint.wasm worker/src/
cd worker && npx wrangler@4.168.0 dev
curl -X POST --data-binary @spec.json http://localhost:8787/
```

`harness/worker-check.mjs` POSTs specs to a running Worker and checks that
the results equal the native build's:

```sh
node harness/worker-check.mjs <worker url> <spec.json> [...]
```

On Cloudflare (25 November 2026) the results equal the native build's on
Cloudflare's spec, the 20 largest sampled specs and the 12 fixtures. Figures
on five large specs, one request each, before (`703f95b`) and after
(`ea51d3c`) the changes under "Speed":

| Spec | Size | CPU time before | CPU time after | Linear memory before | Linear memory after |
|---|---|---|---|---|---|
| Cloudflare | 11.0 MB | 5.6 s | 1.2 s | 48.3 MB | 33.4 MB |
| `c65b92bc400712f6` (largest) | 12.9 MB | 6.2 s | 1.0 s | 46.9 MB | 38.3 MB |
| `1e545849b84ca80c` (minified) | 10.8 MB | 9.1 s | 2.2 s | 68.4 MB | 40.3 MB |
| `e1e97aa4e2aaebf4` (most memory) | 10.7 MB | 9.5 s | 1.6 s | 75.4 MB | 42.4 MB |
| `7dd60ab8ae979928` | 5.8 MB | 6.0 s | 0.8 s | 18.1 MB | 18.1 MB |

CPU time comes from `wrangler tail` and includes reading the request body
and encoding the results. Workers' default limit is 30 s. Linear memory does
not include the request body or the result JSON, which the isolate also
holds. The test Worker was deleted afterwards.

Microsoft Graph v1.0 is the largest document tested there, on the same day,
each time in a new isolate. The memory of the YAML one is after `98ca82e`:

| Document | Size | CPU time | Linear memory | Result |
|---|---|---|---|---|
| Graph, JSON | 38.3 MB | 5.8 to 13.3 s | 125 MiB | 20 of 20 |
| Graph, YAML | 44.9 MB | 5.9 to 12.9 s | 193 MiB (328 before) | 10 of 10 (0 of 3 before) |
| Graph beta, YAML (older) | 58.4 MB | | 259 MiB (365 before) | 0 of 2 |

Cloudflare documents a limit of 128 MB for an isolate. In practice one lived
with 240 MB of wasm memory, in one or more instances, and was stopped at about
255 MB. This can change. An instance that cannot grow stops with `unreachable`,
and other requests go on.

Cloudflare gives requests at the same time to different isolates if it can. Up
to three shared one: 2, 4 and 8 of Graph's JSON passed, and 2 and 3 of its YAML.
A host should still take one large document at a time, and read its body into
the instance's memory piece by piece.

## Speed

Native `lint`, best of 3 (`harness/bench.sh`), at `703f95b` and `ea51d3c`:

| Spec | `703f95b` | `ea51d3c` | Largest step now |
|---|---|---|---|
| Cloudflare | 2.07 s | 0.49 s | `oas3-schema`, 0.21 s |
| `1e545849b84ca80c` (minified) | 3.32 s | 0.79 s | `oas3-schema`, 0.35 s |
| `7dd60ab8ae979928` | 2.28 s | 0.38 s | `oas3-valid-media-example`, 0.23 s |
| `c65b92bc400712f6` | 2.35 s | 0.47 s | `oas3-valid-media-example`, 0.16 s |

YAML input, OpenAPI 3.2 and the fixes that came with them left these about the
same: Cloudflare's spec takes 0.39 s and the minified one 0.62 s.

What made the difference:
- The validator reads a schema object's keywords once per visit.
- `Document` resolves each distinct `$ref` pointer once.
- `Walk` and the validator keep paths as references into the document. They
  become text only for results that are reported.

Not done yet: the `$..` rules each walk the whole document. One shared walk
could serve them.

## Validation

`src/schema/` validates examples as Spectral does with AJV 8 (draft-04,
`allErrors: false`) and words errors as `better-ajv-errors` does. Its
module comments list what decides error order. `harness/fixtures/oas3_0-keywords.json`
exercises one keyword per schema.

Read rule definitions from the installed package
(`harness/node_modules/@stoplight/spectral-rulesets/dist`), not from the
`spectral` clone's `main`, which is newer.

`$..` rules use `walk.rs`, which walks the source document once and
follows `$ref`s to their targets instead of expanding them at every use.
See its module comment for why that gives Spectral's results.

`Document::find_refs` says which `$ref`s Spectral's resolver replaces by their
targets. It leaves circular ones, and does not look inside an object with a
`$ref`. It looks pointers up one by one while it replaces `$ref`s, so what a
pointer through another `$ref` finds depends on the order. `Lookups` works
that out for documents that have such pointers.

`schema::compile` has the errors AJV throws while it compiles a broken
schema. Spectral reports those from the second example of a node on; the
first example gets the meta-schema's errors.

Patterns come from the spec, so they can be written to take exponential time.
`schema::linear` answers those with nested repeats in linear time. Patterns
with lookaround or backreferences still go to `regress`, which backtracks.

## YAML

The Spectral CLI reads every file with `@stoplight/yaml` 4.3.0. Its loader is
Stoplight's fork of MuleSoft's `yaml-ast-parser` (Apache License 2.0), itself
a fork of js-yaml (MIT License). `src/yaml/loader.rs` is a port of that
loader, with its error recovery, so a broken document gives the same tree,
positions and errors.

`src/yaml/mod.rs` writes the values out as JSON text, as `parseWithPointers`
builds them, and keeps the ranges and diagnostics beside them in a `Layout`.
The rules read YAML and JSON documents in the same way.

A large document's tree takes twice the room of its text. Wasm memory does not
get smaller, so what counts is the most that is in use at one time. The tree's
lists grow in blocks (`src/yaml/blocks.rs`), because a `Vec` that grows is
copied. Each block is freed when its values are written, but not in a document
with aliases, which reads nodes again. The text is freed before the document is
built, unless it has many characters that are not ASCII.

`Document::parse` reads strict JSON with a JSON parser, and everything else
with the YAML loader. That includes JSON with repeated keys or a `<<` key.
Ranges in JSON documents follow the YAML loader too. See
`Document::yaml_range`.

Two things differ from the original:
- Documents that nest deeper than 400 levels, or that grow past 2,000,000
  values through aliases or merge keys, are refused.
- Where an error position falls inside a surrogate pair, the original sees
  half a character. UTF-8 has no such position.

`harness/yaml-compare.mjs` compares the reading of files with
`@stoplight/yaml`: values, key order, diagnostics and ranges. It does not run
Spectral, so it can check thousands of files.

`harness/fixtures/` holds small specs with edge cases. Every result there
for the ported rules matches Spectral too. `harness/fixtures/yaml/` holds
edge cases for `yaml-compare.mjs`.

## Measurements

Cloudflare's OpenAPI spec (11.5 MB, 1,334 paths, 4,666 schemas):

| | Time | Peak memory |
|---|---|---|
| Spectral 6.17.1, `spectral:oas` | 28.9s | 2.5 GB |
| skmtc-lint parse, native | 17 ms | 25.6 MB heap |
| skmtc-lint parse, wasm | 46 ms | 32.8 MB linear memory |

## Commands

Rust comes from Homebrew's `rustup`. If `cargo` is not found, add
`/opt/homebrew/opt/rustup/bin` to `PATH`.

```sh
cargo test
cargo build --release
./target/release/skmtc-lint parse <spec>   # node counts, peak heap, parse time
./target/release/skmtc-lint tree <spec>    # values, diagnostics and ranges, for yaml-compare.mjs
./target/release/skmtc-lint lint <spec> [--ruleset <file>]   # Spectral-shaped JSON results
```

Wasm memory check:

```sh
cargo build --release --lib --target wasm32-unknown-unknown
node harness/wasm-memory.mjs <spec.json>
```

## Comparing with Spectral

`harness/compare.mjs` runs Spectral 6.17.1 and skmtc-lint on the same specs
and lists results that are missing, extra, or differ in message or range.
Results match on rule code, path and severity. Spectral's output is cached in
`harness/.cache`.

```sh
(cd harness && npm install)
cargo build --release
node harness/compare.mjs [--ruleset <file>] <spec.json> [...]
```

The default ruleset is `harness/oas.spectral.yaml` (`spectral:oas`). The exit
code is 0 only when there are no differences.

Spectral's failures to open URLs are left out: skmtc-lint does not open any.

`harness/corpus.txt` (JSON) and `harness/corpus-yaml.txt` list the sampled
catalog specs. Restore them (about 500 MB, gitignored) and compare
everything:

```sh
node harness/restore-corpus.mjs [<blob directory>]
ls harness/corpus/* harness/fixtures/*.json harness/fixtures/*.yaml <cloudflare.json> | xargs node harness/compare.mjs
```

The blob directory defaults to the hub checkout's copy of the catalog,
`../../skmtc-hub/.staging-r2-tree/skmtc-catalog-schemas/schemas`.
