# Attribution and gen-maps

> Skmtc's **provenance** subsystem. When emission is enabled, a
> generation run produces — alongside the code — a **sidecar** per
> file that maps text ranges in the generated output back to the
> generator, schema location, and variant that produced them, plus a
> project-level **generation map** for reverse queries ("which files
> came from `User`?", "which files did `gen-zod` produce?"). It lives
> in `core/anchors/`. Location capture is always on. Emission of the
> on-disk artifacts is opt-in and off by default, and only a run that
> emits them instruments its snippets.

For the engine pipeline it sits inside, see
[the-three-phases.md](../../concepts/the-three-phases.md). For the run
record it runs *alongside* (but is not part of), see
[the-manifest.md](../../concepts/the-manifest.md).

## The two artifacts

### The sidecar — one per generated file

A **sidecar** is a JSON document carried alongside each generated
source file, named `<filePath>.skm.json`. It records, for that file,
every **anchor** — a text range plus the attribution of whatever
producer contributed it. A producer is a `Snippet` or `Definition`;
a file's Definitions and the Snippets nested inside them each
contribute one anchor. Sidecar granularity is therefore *text
range* — finer than a whole file, finer than a whole Definition.

### The generation map — one per project

The **generation map** (`_map.ndjson`) is a project-level
newline-delimited-JSON index with **one row per Definition**
(landmark), not per anchor. Each row pairs a generated artifact with
the schema location, generator, and variant it came from. It is the
reverse-query index.

The generation map is a *projection* of the sidecars:
`entriesForSidecar` (`core/anchors/generationMap.ts`) extracts one row
per landmark from each sidecar, and the run concatenates them. It
prefers the anchor whose AST path is empty (the landmark node itself),
and falls back to the first anchor of that landmark.

Both are in `<root>/.skmtc/<project>/.maps/` by default
(`settings.anchors.out`). The CLI wholly rewrites that folder on each
run, so it is derived output and not a history. Do not commit it: the CLI does not add
the folder to `.gitignore`, so add it yourself. For
a history, store the `.maps` tree or the `sidecars` field of each run
yourself.

## Turning it on: `AttributionState` and `skmtc.config.json`

Location capture is **always on** and needs no configuration. What you
opt into is **emission**: the sidecars and the generation map. A run
that emits also instruments its snippets.

The engine-level config is `AttributionState`
(`core/types/AttributionState.ts`), threaded into `toArtifacts`. It
has a single field — the post-pass config:

```ts
type AttributionState = {
  postPass?: {
    parser?: ParserAdapter          // AST landmark/path resolution
    schemaSrc: string               // e.g. 'openapi.json' → sidecar.src
    generatorMeta?: GeneratorMetaLookup  // generatorId → { version, registry }
  }
}
```

- **No `postPass`** (or no `attribution` at all): capture still
  happens, but nothing is emitted — the run produces no sidecars.
- **With a `postPass` block**: the post-render pass runs and surfaces
  `sidecars` + `generationMap` on the `toArtifacts` result.

For a CLI user the switch is `skmtc.config.json#settings.anchors`
(`core/types/Settings.ts`):

```jsonc
{ "settings": { "anchors": { "enabled": true, "out": ".maps" } } }
```

`out` is optional (defaults to `.maps`). The CLI flags `--anchors` /
`--no-anchors` override `anchors.enabled` for a single run.
`cli/lib/to-attribution-payload.ts` converts the `anchors` block
into the worker's `SerializableAttribution` payload. For
`@skmtc/server`, the switch is `attribution: true` in the body of the
request.

The instrumentation only observes the render, so it does not change the
text of a definition. In a run of the whole result, attribution changes
no file. On `@skmtc/server`, a request without attribution takes each
file as it is made, so a file that more than one generator inserts into
can have its definitions in another order (`SKILL.md`, section 3).

## How it works

The mechanism has four stages.

```
PARSE ───────▶ GENERATE ─────────▶ RENDER ──────────────▶ host
  │               │                  │  └─ [post-pass]      │
Stage 1         Stage 2            Stage 3                Stage 4
location      producer-tree      resolve spans,          upgrade,
capture       instrumentation    build sidecars          write .maps/
(always on)   (when postPass set) (when postPass set)
```

1. **Location capture, in Parse.** Every parsed OAS node keeps the last
   frame of the visitor's `StackTrail`. A producer's schema pointer
   comes from that trail later (`stackTrail.toSchemaPointer()`).
2. **Instrumentation, in Generate.** Every DSL element extends
   `SnippetBase`. In a run with a `postPass` config
   (`context.capturesRender`), the constructor installs a `toString`
   that records which producer renders, the parent and child edges,
   and the text span of each producer. A run with no `postPass`
   installs none. Authors of generators write nothing for it.
3. **The post-pass, in Render.** There is no separate pass. For each
   code `File`, `RenderContext` renders once with the capture open and
   runs `postPass` (`core/anchors/postPass.ts`) over the text and the
   spans. It derives the attribution tuple of each span, resolves the
   landmark and the AST path if a `ParserAdapter` is present, and
   builds the sidecar. A JSON artifact has no producer tree and gets
   no sidecar. Attribution is a switch for the whole run: a generator
   cannot leave one file out.
4. **The host.** The Worker returns `sidecars` and `generationMap` as
   fields of the result, *separate from the manifest*. The CLI then
   upgrades each sidecar with a real parser (see "The worker boundary")
   and writes them with `writeSidecars`
   (`core/anchors/writeSidecars.ts`, called from
   `cli/lib/generate-local.ts`). A run that fails writes none.

## The Sidecar v2 format

A sidecar is **pooled and position-indexed** (`sidecarSchema` in
`core/anchors/sidecar.ts`). Rather than repeating strings, it
holds flat **pools** and an **anchor table** of integer indices into
them:

```ts
const sidecarSchema = v.object({
  v: v.literal(2),       // format version
  f: v.string(),         // file path, relative to basePath
  src: v.string(),       // schema source (e.g. 'openapi.json')
  parser: v.string(),    // "<id>@<version>" or 'none'
  R: v.array(registryEntry),     // registry pool  { host, type }
  G: v.array(sidecarGenerator),  // generator pool { name, version, r }
  S: v.array(v.string()),        // schema-pointer pool
  V: v.array(v.string()),        // variant pool
  L: v.array(v.string()),        // landmark pool
  P: v.array(v.string()),        // AST-path pool ('.'-joined)
  A: v.array(anchorRow),         // the anchor table
  N: v.optional(v.array(v.string())),  // producer-name pool (optional)
  An: v.optional(v.array(v.number()))  // A[i]'s producer → N (optional)
})
```

Each **anchor row** (`anchorRow`) is a 7-tuple of pool indices plus a
text range. `from` and `to` are UTF-16 code-unit offsets, as
`String.slice` takes them, and not UTF-8 bytes. The two are the same
only for ASCII text, so a host in another language must not slice
bytes with them:

```
[ Li, Pi, gi, si, vi, from, to ]
   │   │   │   │   │
   │   │   │   │   └─ V[vi]  variant
   │   │   │   └───── S[si]  schema pointer
   │   │   └───────── G[gi]  generator   (G[gi].r indexes into R)
   │   └───────────── P[Pi]  AST path inside the landmark
   └───────────────── L[Li]  landmark (enclosing top-level export)
```

A minimal sidecar for a file holding one `User` type, as the Worker
returns it (no AST parser):

```json
{
  "v": 2,
  "f": "src/types/User.generated.ts",
  "src": "openapi.json",
  "parser": "none",
  "R": [{ "host": "jsr.io", "type": "jsr" }],
  "G": [{ "name": "@skmtc/gen-typescript", "version": "", "r": 0 }],
  "S": ["#/components/schemas/User"],
  "V": ["main"],
  "L": ["User"],
  "P": [""],
  "A": [[0, 0, 0, 0, 0, 0, 142]]
}
```

The single `A` row reads: landmark `L[0]="User"`, path `P[0]=""`
(the landmark node itself), generator `G[0]`, schema pointer
`S[0]`, variant `V[0]="main"`, text range `[0, 142)`.

A **landmark** is the top-level export that a span is in: the name of
a `Definition` (`User`, `createUser`). `buildSidecar` leaves out a span
with no landmark.

The `parser` field is the adapter id (`oxcAdapter.id` is
`"oxc@<version>"`) or `'none'` when the AST step did not run. A reader
that re-anchors a file warns when the parser differs.

The format is frozen at **v2** and validated by Valibot
(`sidecarSchema`). A change to the format raises `v`.

## The attribution tuple

`attribute()` (`core/anchors/attribute.ts`) is a pure function
over a producer that yields:

```ts
type Attribution = {
  generatorId: string                 // from the generatorKey; '<unknown>' if none
  schemaPointer: string               // document-relative schema pointer ('' if none)
  variant: string                     // from the key; defaults to 'main'
  definitionName: string | undefined  // identifier name, for Definition producers
  producerName: string                // the producer's class name
}
```

`generatorId` and `variant` come from parsing the producer's
`generatorKey` (see [generators-as-packages.md](../../concepts/generators-as-packages.md)
for the key shapes). `schemaPointer` is resolved in priority order:

1. The producer's **own position** — `stackTrail.toSchemaPointer()`
   when its `StackTrail` is non-empty. `toSchemaPointer()` strips the
   run's operational prefix so the pointer is document-relative.
2. Otherwise, a **coarse** fallback derived from the `generatorKey`.
   Pointers have no protocol prefix:
   - OAS operation → `#/paths/<escaped-path>/<method>`
   - Model → its ref's pointer: `#/components/schemas/<refName>` for a
     component, the whole pointer for a ref into a `$defs` entry, a
     property or `#/paths/…`
   - Generator-only / no key → `''` (empty — no schema location)

Path segments are RFC 6901 JSON-Pointer escaped (`~`→`~0`,
`/`→`~1`). A producer with no `generatorKey` (a test double or a
runtime-orphaned Snippet) gets `generatorId: '<unknown>'`.
`producerName` is the producer's class name (e.g. `TsObject`),
carried in the sidecar's optional `N` / `An` pools.

## The worker boundary — the parser runs on the host

The AST step needs a TypeScript/JavaScript parser. The implemented
`ParserAdapter` is `oxcAdapter`, backed by the Rust `oxc-parser` via
napi. **Native parsers do not bundle into a Deno Worker**, so the
post-pass in the Worker runs with no parser:

- A sidecar from the Worker has `parser: 'none'`. It has the text
  ranges, the attributions, the generators, the schema pointers and
  the variants. Its landmark names come from the identifier of the
  enclosing `Definition`, and its AST paths are empty.
- `oxcAdapter` is **not** re-exported from `@skmtc/core/Anchors`,
  because that import would break the Worker bundle. Host code imports
  it from `@skmtc/core/Anchors/oxc`.
- The CLI runs `upgradeSidecar({ sidecar, source, parser: oxcAdapter })`
  on each sidecar after the Worker returns
  (`cli/lib/generate-local.ts`). This fills the AST paths of a
  TypeScript or JavaScript file whose text is all ASCII. A file with a
  non-ASCII character keeps `parser: 'none'` and empty paths, because
  `upgradeSidecar` returns such a sidecar as it was. A file in another
  language has empty paths too. A host that does not call
  `upgradeSidecar`, such as `@skmtc/server`, gives the Worker form.

`AttributionState` holds a `parser` (an object with functions) and a
`generatorMeta` (a function), and neither survives structured clone.
The wire type `SerializableAttribution` (`core/worker/types.ts`)
carries only plain data. `buildAttributionState`
(`core/worker/mod.ts`) makes the state again in the Worker, with no
parser.

### After a formatter

The sidecars and the manifest's `characters` and `lines` describe
the files that the host gives out. When the host formats them
(`settings.format` in the CLI, `formatter` in `createServer`),
`formatRun` of `@skmtc/format` moves the ranges to the formatted
text. It matches the words and symbols of the two texts, so it needs
no parser and works for every language. When a project runs its own
formatter after `skmtc generate`, nothing moves the ranges, and a
reader takes its drift path (the Vite plugin's `reanchor.ts`) for
each formatted file.

## `doctor` checks

`skmtc doctor` runs three gen-maps checks
(`cli/lib/doctor-anchors.ts`), each `skipped` when anchors are not
enabled:

| Check id | What it verifies |
|---|---|
| `anchors-config/<project>` | The `settings.anchors` block in `skmtc.config.json` is well-formed. |
| `anchors-coverage/<project>` | Every file in `manifest.files` has a matching `.skm.json` sidecar. `ok` at ≥ 95%, `warning` below (JsonFile artifacts have no sidecar — expected). |
| `anchors-staleness/<project>` | No sidecar's mtime is older than the file it describes — a stale sidecar means the file changed without a re-generate. |

## Public API surface

The contract for tooling is `@skmtc/core/Anchors`
(`core/anchors/mod.ts`):

- **Types** — `Sidecar`, `RegistryEntry`, `SidecarGenerator`,
  `AnchorRow`, `GenerationMapEntry`, `Span`, `Attribution`,
  `ParserAdapter`, `LandmarkLocation`.
- **Schemas** — `sidecarSchema`, `anchorRow`, `sidecarGenerator`,
  `registryEntry`, `generationMapEntry` (Valibot; use for
  validation / round-trip).
- **Functions** — `postPass`, `upgradeSidecar`, `writeSidecars`,
  `entriesForSidecar`, `toNdjson`, `parseNdjson`, `emptySidecar`.

`AttributionState` is exported from `@skmtc/core/AttributionState`.
`oxcAdapter` is host-only, at `@skmtc/core/Anchors/oxc` (never
import it into worker-bundled code).

`resolveSpans`, `attribute` and the interning of `buildSidecar` are
not exported.

## Limitation: generator versions

`cli/lib/to-attribution-payload.ts` leaves `generatorMeta` undefined.
The entries of the generator pool thus have `version: ''` and the
default `jsr.io` registry.

## Relationship to the manifest's `previews`

Sidecars are **not part of the manifest**. `sidecars` and
`generationMap` are separate fields on the `toArtifacts` result.
There are two provenance channels:

| | `previews` (manifest) | gen-maps (sidecars) |
|---|---|---|
| Opt-in? | Always on (if a generator implements the hook) | Opt-in via `anchors` |
| Granularity | Per subject and variant | Per text range |
| Carries | A module + a source descriptor (operation/model) | Full anchor table, AST paths, generator version |
| Lives in | `manifest.json` | `.maps/*.skm.json` + `_map.ndjson` |
| Consumer | A UI listing generated artifacts | A viewer mapping code spans ↔ schema |

Use `previews` for "list what was generated and roughly where it came
from"; use gen-maps for "trace this exact span of code." See
[the-manifest.md](../../concepts/the-manifest.md#previews--for-tooling).

## Further reading

- [The three phases](../../concepts/the-three-phases.md) — the Parse / Generate /
  Render pipeline
- [The worker runtime](../../concepts/the-worker-runtime.md) — the
  structured-clone boundary
- [Generators as packages](../../concepts/generators-as-packages.md) — `generatorKey`
  shapes, which `attribute()` parses for `generatorId` / `variant`
- [The StackTrail](../../reference/api/stack-trail.md) — the parse-phase position
  stack behind location capture
- [`skmtc-architecture` skill §7](SKILL.md)
- Source: `core/anchors/` (the subsystem), `core/dsl/SnippetBase.ts`
  (instrumentation), `core/context/CoreContext.ts` (post-pass
  wiring), `cli/lib/doctor-anchors.ts` (the `doctor` checks)
