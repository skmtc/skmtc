# Glossary

> Alphabetized terminology with one-line definitions and links to
> fuller treatment.

## Coming from React or other codegen tools

Analogues, not equivalences — landing pads for readers arriving with
React or generic-codegen priors. Once a term lands, switch to the
Skmtc-native definition below; the analogues lose detail.

| Term | ≈ Analogue | The catch |
|---|---|---|
| Projection | An exportable React component | In memory until Render; coordinate by name, not source text |
| Snippet | A JSX expression embedded in a parent | No file-scope name; registers imports against the parent's `destinationPath` |
| `SnippetBase` | The shared base of component and expression | The literal DSL spine — Projections and Snippets both descend from it |
| `toTs*ProjectionBase` factories | Factories returning specialized component base classes | Pick by what drives the Definition: a model, an operation, a webhook or params |
| `Definition` | The `export const Component = …` wrapper | The Driver adds the `export const`; don't write it in `toString()` |
| `ContentSettings` | A props bag computed before construction | Built from the Projection's static methods, then handed to the constructor |
| `Identifier` | A name + per-language kind | The kind drives declaration keywords and imports under `verbatimModuleSyntax` |
| `Stringable` | Anything with `.toString()` | The composition contract for template-literal interpolation |
| `CustomValue` | An inline TS fragment not from the schema | Wraps hand-written expressions so they compose with the DSL |
| Import | `import { X } from 'y'` | Register via `register({ imports })`; raw `import` lines in templates land in the file body |
| `Driver` | A render function that constructs and mounts | Cache lookup → construct on miss → register Definition and imports |
| `GenerateContext` | A Redux store + React's reconciler | Owns the dispatch loop, file map, manifest results, StackTrail |
| `transform` | A `useEffect` body per `(operation, variant)` | Returns `void`; output happens via `register` / `insert` calls |
| `isSupported` | A feature-flag check | Capability gate, not user intent — user intent is `include` / `skip` |
| `toIdentifierName` / `toExportPath` | Pure `(name, file)` functions | Must be pure — the cross-generator cache depends on it |
| `entry.toEnrichments` | A `useSelector` keyed to this subject + variant | The factory makes it. It gives the place of the values to `context.parseEnrichments`, which parses them with the schema of the entry |
| `Inserted` | A `useQuery` result handle | `.toName()` for the name; `.toValue()` for the value, such as an Index to insert into |
| `GeneratorKey` | A composite primary key | Pipe-delimited; compared in `affirmDefinition` to detect collisions |
| `findDefinition` | A cache `.get(key)` | Looks up by `(name, exportPath)`; `undefined` on miss |
| `affirmDefinition` | A cache integrity check | Key mismatch throws "Registered definition mismatch" |
| Cache key vs. `GeneratorKey` | Map key vs. row identity | The cache key is narrower by design; the integrity check catches collisions loudly |
| Variant | A case of "one source item, several artifacts" | Named string axis; `'main'` is always present |
| Variants-aware generator | A component that renders per prop | Folds `variant` into `toIdentifierName`, typically via `withVariant` |
| Variants-unaware generator | A component that ignores the variant prop | Every caller's variant resolves to the shared `'main'` Definition |
| `withVariant(base, variant)` | PascalCase-aware concatenation | `withVariant('Form', 'main')` → `'Form'`; kebab-case variants become PascalCase suffixes |
| `'main'` | The always-present default branch | Engine-guaranteed; filled in when no enrichments are configured |
| Project | A workspace folder for one schema-to-code mapping | Lives at `<root>/.skmtc/<project>/`; not the consumer app |
| `skmtc.config.json#settings` | A `tsconfig.json`-style config | Carries `basePath`, `source`, `enrichments`, `include`, `skip`, `parse` |
| `enrichments` | Per-item prop overrides | Routed per subject: path/method (operations) or refName (models) |
| `basePath` | The `@` alias root in `tsconfig.paths` | Required, relative; must match the consumer bundler's alias |
| `include` | An allow-list | Empty array = no filter |
| `skip` | A deny-list | `skip` wins over `include` |
| `manifest.json` | A build-output manifest like `stats.json` | Read it for diagnostics before guessing |
| Parse phase | A schema → AST step | Lenient input, strict diagnostics |
| Generate phase | The reconcile / render pass | Produces the in-memory `File` map; where every `transform` runs |
| Render phase | Writing the AST out to source files | No formatter runs — the host formats after the run (`settings.format`), or the consumer does |
| `ParseIssue` | A non-fatal compile warning | Prunes downstream dependents without aborting the run |
| `StackTrail` | A breadcrumb trail | Every issue's location is a trail's `toString` |

## Skmtc vocabulary — load-bearing terms

Every term in this list maps to a specific construct in the exported
surface of `@skmtc/core` or of a language package. When writing about
Skmtc, prefer these terms. Terms that don't appear here (and aren't in
the alphabetized entries below) likely don't have a referent in the
code.

| Category | Terms |
|---|---|
| **Pipeline phases** | Parse, Generate, Render — the three phases `CoreContext` runs in order |
| **Primitive methods on `GenerateContext`** | `register`, `insert`, `findDefinition` |
| **Functions of a language package** | `register`, `defineAndRegister` (for example, from `@skmtc/lang-typescript`) |
| **DSL nouns** | `File`, `Definition`, `Identifier`, `Snippet`, `Projection`, `Index`, `Inserted`, `ContentSettings`, `Stringable`, `List`, `Maybe` |
| **Static-method contracts on projection classes** | `toIdentifierName`, `toIdentifierType`, `toExportPath` |
| **Driver orchestration classes** | `OasOperationDriver`, `ModelDriver`, `WebhookDriver` |

---

## A

### `affirmDefinition`

The Driver-side integrity check on every cache hit: the cached
`Definition`'s `generatorKey` must match the caller's, else it throws
"Registered definition mismatch". See
[files-and-dedup](../concepts/files-and-dedup.md#the-integrity-layer-affirmdefinition--generatorkey).

### Agent-native operation modes

The three modes every state-touching CLI command supports: interactive
(TTY + Ink UI), strict text (non-TTY plain stdout), and strict JSON
(`--json` flag). See [CLI overview](cli/overview.md).

## B

### basePath

The `settings.basePath` field in `skmtc.config.json`: both the on-disk root
for generated files and the bundler `@` alias root in the consuming
app. See
[projects-and-workspaces](../concepts/projects-and-workspaces.md#basepath-alignment-with-the-consuming-app).

### Bundle

`bundle.js` — the compiled JS file the Skmtc Worker loads, produced by
`deno bundle worker.ts -o bundle.js`. `skmtc generate` builds it
again when an input of the build changed. See
[the-worker-runtime](../concepts/the-worker-runtime.md).

## C

### Cache key

The `(identifier.name, exportPath)` pair that looks up a `Definition`
in the file's Index; decides *whether* to reuse, while the
[Generator key](#generator-key) decides *that* reuse is safe. See
[files-and-dedup](../concepts/files-and-dedup.md#cache-key-vs-integrity-key).

### Capability gate

A generator's `isSupported({ operation })` predicate deciding whether
it handles a given operation/model; `false` yields a `notSupported`
manifest outcome. See
[anatomy of a generator](../authoring/anatomy-of-a-generator.md).

### Cascade pruning

The `removeErroredItems` mechanism that removes a component with a
parse error and prunes every item that reaches it from the parsed
document, at any depth. See
[error-handling-philosophy](../explanation/error-handling-philosophy.md#tier-2-cross-ref-via-removeerroreditems).

### clone-to-customize

The design philosophy: stock generators ship hardcoded values that mark
customization seams; users `skmtc clone` the generator and edit the
source. See [clone-vs-install](../concepts/clone-vs-install.md).

### `ContentSettings`

The `settings` instance property on Projection classes, computed by the
Driver from the Projection's static methods; carries `identifier`,
`exportPath`, and `enrichments` for the current item.

### CustomValue

An escape-hatch Snippet wrapping an arbitrary TypeScript fragment not
expressible through the OAS-derived schema model; the `type: 'custom'`
branch of [`schemaToValueFn`](#schematovaluefn) dispatch. See
[the CustomValue reference](api/dsl-custom-value.md).

## D

### Definition

The `export const NAME = VALUE;` (or `export type NAME = …;`) wrapper
around a Projection's output value, created by Drivers and carrying the
`generatorKey` that feeds [`affirmDefinition`](#affirmdefinition). See
[files-and-dedup](../concepts/files-and-dedup.md).

### Deduplication

The behavior of `register` calls on the same `File`: `imports` dedup
via `Set.add`, `definitions` via `Map.has` first-write-wins,
`reExports` per module-and-entity-type. See
[files-and-dedup](../concepts/files-and-dedup.md#the-dedup-rules).

### `destinationPath`

The file path a Snippet's imports or child definitions register against
— the file being registered *into* right now, as opposed to
[`exportPath`](#exportpath). See
[stringable-composition](../concepts/stringable-composition.md#exportpath-vs-destinationpath).

### Driver

The orchestrator class for inserting a Projection
(`OasOperationDriver`, `ModelDriver`): computes
settings, performs the cache lookup, instantiates on miss or affirms on
hit, registers the `Definition`. See
[files-and-dedup §What Drivers do](../concepts/files-and-dedup.md#what-drivers-do--in-one-sentence-each).

## E

### Enrichment

User-supplied configuration in `skmtc.config.json`. Core parses it with
the Valibot schema of the generator's [Entry](#entry)
(`toEnrichmentSchema`), and gives the result to the Projection. Three scopes by
key depth: `subject` (per operation or model, under a variant key),
`generator` (`[id]._generator`, one generator) and `stack` (`._stack`,
every generator). Misaddressed entries are reported on
`manifest.enrichmentWarnings`. See [enrichments](../concepts/enrichments.md).

### `EnrichmentRequest`

A generator-initiated request (`{ prompt, enrichmentSchema, content }`)
for an LLM-fillable enrichment, returned by the optional
`toEnrichmentRequest(ref)`. See
[enrichments §AI-driven enrichments](../authoring/how-to/add-enrichment-options.md#ai-driven-enrichments--enrichmentrequest).

### Entity type (`TsIdentifier.type`)

The per-language declaration discriminant on a language package's
identifier subclass — TypeScript's vocabulary is
`'variable' | 'type' | 'class' | 'interface' | 'namespace' | 'property' | 'method'`. See
[stringable-composition](../concepts/stringable-composition.md#identifier-and-entity-kinds).

### Entry

The object that represents a [generator](#generator) to core. It holds
what core must know about the generator as a whole: its `id`, the
subjects it takes, its enrichment schema, and `transform`. A generator
has one Entry, and can have many
[projection bases](#projection-base), all of the Entry's type.
`toOasOperationEntry`,
`toModelEntry` or `toWebhookEntry` makes it. See
[entry factories](api/entry-factories.md).

### `exportPath`

The file path where a Projection's `Definition` lives, returned by the
static `toExportPath`; contrast
[`destinationPath`](#destinationpath). Both have the type
[`WorkspacePath`](#workspacepath). See
[stringable-composition](../concepts/stringable-composition.md#exportpath-vs-destinationpath).

## F

### File (DSL class)

The in-memory representation of a generated file: its imports and
re-exports, each with its own dedup rule, and its definitions in an
[Index](#index). Render serializes it with `file.toString()`. See
[files-and-dedup](../concepts/files-and-dedup.md).

## G

### Gen-map (anchors)

The attribution sidecar an opted-in run writes next to each generated
file, mapping byte ranges of output back to the generator, schema
location, and variant that produced them. Toggled by
`skmtc.config.json#settings.anchors.enabled` or `--anchors` /
`--no-anchors` on [generate](cli/generate.md).

### Generator

A JSR package (or local TypeScript directory) that has an
[Entry](#entry) as its default export. See
[generators-as-packages](../concepts/generators-as-packages.md).

### Generator key

A branded composite identifier on every `Definition` — five shapes (OAS
operation, webhook, model, Index, generator-only) — used by
[`affirmDefinition`](#affirmdefinition) to detect cache-hit collisions.
See
[files-and-dedup](../concepts/files-and-dedup.md#the-generator-key-shapes).

### Global state

`~/.skmtc/` — auth token, shadow project state, schema caches. Lives
outside any project; check it when local state alone doesn't explain a
failure.

## H

### Hub (skmtc-hub)

The hosted service behind `login`, `deploy`, `promote`, `push`, and
`pull`: accounts (users or orgs) own deployed stacks and the projects that
run them. See
[what-is-skmtc-hub](../explanation/what-is-skmtc-hub.md).

## I

### `Identifier`

Neutral naming data (name + opaque per-language `kind` + `exported` +
`typeName`), created via the language package's `createVariable` /
`createType` factories. See
[stringable-composition](../concepts/stringable-composition.md#identifier-and-entity-kinds).

### `include` / `skip` filters

`skmtc.config.json#settings.include` and `.skip` — operation/model
allow-lists and deny-lists; filter order is `isSupported` → `include`
→ `skip`. See
[skip or include operations](../using/how-to/skip-or-include-operations.md).

### Index

A container for Definitions, with one way to write and read them. Each
Definition has its [`Identifier`](#identifier), and the Index finds the
Definition through it.

A generator makes an Index with `toIndexBase<Member, Params>`, through
the factory of its language (`toTsIndexBase`, `toGoIndexBase`). Such an
Index is a Projection with params: its name and its file come from its
params. It has no rule for what it accepts, and it is not only for
operations.

The generator's [Entry](#entry) inserts the Index, and then inserts each
member into it: `context.insert({ projection: Service, params }).toValue().insert({ projection: ServiceMethod, operation })`.
The member's [projection base](#projection-base) says where the member goes:

- With no `toExportPath`, the member is only in the Index.
- With `toExportPath`, the member has a file of its own. The Index holds
  it, and the file of the Index imports it.

A code File holds one Index as its content. A File without Definitions,
such as a JSON file, has no Index. The value of a Definition can be
another Index, so a class is an Index inside the File's Index. Other
Files can import only the Definitions at the File level. See
[projections-and-snippets](../concepts/projections-and-snippets.md#an-index-and-its-members).

### Index path

The list of keys that leads from a File's Index to one Definition, such
as `[PetsController, getPet]`. A name matches the first Definition with
that name; an [`Identifier`](#identifier) matches exactly one.

### `insert`

The one function that gives a generator the Definition of a Projection.
It constructs and registers the Definition the first time, and reuses it
after that. It also adds the import when the Definition is in another
file. It takes one object. The key beside `projection` says what to
insert:

- `operation`, `ref` or `webhook`;
- `params`, or nothing, for a Projection with params and for an
  [Index](#index);
- `schema` and `name`, for a schema that the generator builds itself.

`context.insert`, `this.insert` of a Projection and `insert` of an Index
return an [`Inserted`](#inserted). An Index does not take the last form.
A Projection with params that is not an Index has no `insert` of its own.
See
[how-generators-produce-output](../concepts/how-generators-produce-output.md#where-output-actually-comes-from).

### `Inserted`

The return type of every form of [`insert`](#insert): `settings`,
`definition`, `toName()`, `toIdentifier()`, `toExportPath()` and
`toValue()`. See
[cross-generator-coordination](../concepts/cross-generator-coordination.md).

### Integrity key

Synonym for [Generator key](#generator-key) in contexts contrasting it
with the [Cache key](#cache-key).

### `isSupported`

A generator's capability-gate predicate. See
[Capability gate](#capability-gate).

## J

### `JsonFile`

Sibling to [`File`](#file-dsl-class) for JSON output: one `content`
field, serialized with `JSON.stringify`, last-write-wins on conflicts.
See
[files-and-dedup §JsonFile](../concepts/files-and-dedup.md#jsonfile--the-sibling-for-json-output).

## L

### Lenient input, strict diagnostics

The error-handling philosophy: parse fails open (one bad item doesn't
kill the run), but every dropped item and type inference is logged as a
`ParseIssue`. See
[error-handling-philosophy](../explanation/error-handling-philosophy.md).

### `List`

Items and the separator between them: `new List(items, separator)`, from
`@skmtc/core/List`. It is the only list, for every output language. It
drops an item that is `nothing`, with its separator. It writes no
brackets: the producer that owns the list writes them in its template.
See
[stringable-composition §The List builder](../concepts/stringable-composition.md#the-list-builder).

## M

### `Maybe`

A value that can be absent: a `Present` with the value, or `nothing`.
Use `map`, `or`, `valueOr` and `valueOrElse` on it. A `Maybe` is an object,
so `if (maybe)` is always true and `maybe ?? x` never gives `x`. Core uses
it for a value that the document can leave out, and for a [`setting`](#setting)
that the consumer can leave out. See
[stringable-composition](../concepts/stringable-composition.md#nothing-maybe-and-group).

### Manifest

`manifest.json` — the canonical record of every generation run, written
to `.skmtc/<project>/.settings/manifest.json` and overwritten per run.
See [the-manifest](../concepts/the-manifest.md) and the
[manifest-format reference](manifest-format.md).

### Loop of `$ref`s

A chain of `$ref`s that comes back to a `$ref` it has passed: `A` is a
`$ref` to `B`, and `B` to `A`. The chain never gets to a component that
is not a `$ref`, so it names nothing, the same as a `$ref` to no
component. The parser logs `DANGLING_REF`, and `OasRef.resolve()`
throws `DanglingRefError`. `OasRef.toLoop()` gives the references of
the loop.

### `Modifiers`

The `{ required, nullable, description? }` triple on every
`TypeSystemValue`. The two flags are plain booleans; polarity is
`required`, not `optional`. See
[the-type-system §Modifiers](../concepts/the-type-system.md#modifiers--required-not-optional).

## O

### `OasRef`

The class representing an OpenAPI `$ref`; constructed during parse with
a live reference to the in-progress document, resolves lazily. See
[refs-and-resolution](../concepts/refs-and-resolution.md).

### `OasSchema`

The discriminated union of schema variant classes (`OasObject`,
`OasArray`, `OasUnion`, `OasIntersection`, the scalar variants,
`OasUnknown`) — sibling classes with a `.type` discriminator, not a class
hierarchy.

### `OasIntersection`

The schema variant for an `allOf` that keeps a reference, usually one
that closes a cycle. A value matches every member. See
[OAS schema variants](api/oas-schema-variants.md#oasintersection--type-intersection).

### `oasType`

The runtime tag on parsed OAS items (`'schema'`, `'parameter'`,
`'response'`, etc.), used by `OasRef.resolveOnce` for the
type-integrity check.

### `origin`

Where the model of a [ref](#ref) comes from:

- `'document'`: the document has it in `components.schemas`.
- `'structure'`: the parser made it from an inline object, union,
  intersection or enum.
- `'root'`: the parser made it from an inline array or scalar that is
  the `schema` of a media type.

See
[refs-and-resolution](../concepts/refs-and-resolution.md#where-a-model-comes-from-origin).

### Overlay

An [OpenAPI Overlay](https://spec.openapis.org/overlay/v1.2.0.html)
document of version 1.0, 1.1 or 1.2: a list of actions that change an
OpenAPI document. Each action has a JSONPath `target` (RFC 9535), and
an `update` or a `copy` to merge, or `remove: true`. A project lists its overlays in `overlays` of
`skmtc.config.json`, and Skmtc applies them to the schema before it
generates. `skmtc overlay` applies them and prints the result. See
[How to apply overlays](../using/how-to/apply-overlays.md).

### Options (caller options)

Typed data the calling generator passes on an [`insert`](#insert):
`{ projection, ref, options }`. The
peer declares the type on its base factory, receives it in
`toIdentifierName` / `toExportPath` and the constructor, and stores it
as `this.options`. Part of the [cache key](#cache-key) in effect: fold
options into the name whenever the output depends on them. Contrast
[Enrichment](#enrichment), the project author's per-subject
configuration.

### Overlay

An [OpenAPI Overlay](https://spec.openapis.org/overlay/v1.0.0.html)
document that patches the [schema source](#schema-source) before
generation. Use it to repair a definition that has errors or that gives
its intent only in prose. Listed in order in `client.json#overlays`, beside `source`; each
applies to the document as its author wrote it, before normalization.
OpenAPI only.

## P

### Parse phase

The first engine phase — converts `SkmtcDocumentInput` to
`SkmtcParsedDocument` under lenient input, strict diagnostics. See
[the-three-phases](../concepts/the-three-phases.md).

### Parse settings (`settings.parse`)

The settings that tell the parser how to read some schemas:
`allOf`, `not`, `anyOf`, `responseContradictions`, `danglingRefs`
and `intersections`. Only the Parse phase reads them. The core type
is `ParseSettings`.

`settings.system` is the old, deprecated name, and `SystemSettings` is
the old name of the type. When a config has both keys, `parse` wins
and core logs one warning. To move a project to the new name, run
`skmtc migrate config <project>`. See
[the skmtc.config.json schema](settings/client-json-schema.md#settingsparse-optional).

### `ParseContext`

The Parse-phase context class: parser state, the issue list, and the
cascade-pruning maps. See
[the ParseContext reference](api/parse-context.md).

### `ParseIssue`

A structured diagnostic entry produced during parse. See
[error-codes](error-codes.md) and the
[manifest format](manifest-format.md).

### Peer-pin check

The pre-flight verification on `skmtc clone` that the cloned
generator's `@skmtc/core` version matches the project's pin; override
with `--force`.

### `PendingDefinition`

The entry that `ModelDriver` keeps for a model while the constructor
of the model's projection runs. A reference back to the model in that
time finds this entry: `toModelRef` returns it `suspended`, and the
engine does not make a second projection. See
[the-type-system §Handling recursive types](../concepts/the-type-system.md#handling-recursive-types--pending-entries).

### Preview (manifest)

A manifest entry pairing a `PreviewModule` with a source descriptor,
produced by a generator's optional `toPreviewModule` hook for UI / IDE
tooling. See
[the-manifest](../concepts/the-manifest.md#previews--for-tooling).

### Projection

A named, file-level generated artifact, wrapped in `Definition` and
cached by `(identifier.name, exportPath)`; pull-based — instantiated
only when an `insert` call asks for it. See
[projections-and-snippets](../concepts/projections-and-snippets.md).

### Projection base

The class that Projections in a generator extend. It holds what they
share: how to name a definition, its kind, its file, and the types of
their enrichments and options. Its `id` says which generator the
Projections are part of. A generator can have many bases, and many
Projections can extend one base. See
[projection bases](api/projection-bases.md).

## R

### Recipe error

A structured error from strict-mode CLI commands when a required
argument is missing: Usage, Example, and a Discover line pointing at
the follow-up command. Exit code 2.

### ref

The value that names a model: `{ refName, refPath, origin }`, the type
`RefParts`. A model entry gets it, and `insert({ projection, ref })`
takes it. An [`OasRef`](#oasref) has these fields, so it fits as it is.
The schema of each body and response is a ref. See
[refs-and-resolution](../concepts/refs-and-resolution.md#where-a-ref-points-refname-and-refpath)
and [`origin`](#origin).

### refConsumers

`ParseContext.#refConsumers` — a map recording every `$ref` encounter,
used during cascade pruning to identify consumers of a failed schema.
See [the StackTrail reference](api/stack-trail.md).

### refErrors

`ParseContext.#refErrors` — errors keyed by the `$ref` they
invalidated, used during cascade pruning. See
[the StackTrail reference](api/stack-trail.md).

### `register`

How generator code adds imports, re-exports and definitions to a file.
Use the `register` function of the language package, or `register` and
`registerInto` on a projection. They make the file when it does not
exist, then call `context.register`.

`context.register` is the lowest level, a method of `GenerateContext`.
It takes the language's import objects, and throws when the file does
not exist. Generator code does not call it directly. See
[how-generators-produce-output §register](../concepts/how-generators-produce-output.md#contextregister-destinationpath-imports-definitions-reexports-).

### "Registered definition mismatch"

The runtime error thrown by [`affirmDefinition`](#affirmdefinition)
when two different generators land on the same cache key. See
[files-and-dedup §Reading a mismatch error](../concepts/files-and-dedup.md#reading-a-registered-definition-mismatch-error).
Two models or two operations with one name get it only with
`settings.generate.deduplicate` set to `none`. By default the second
one gets a counter and a `DUPLICATE_NAME` warning.

### Remote-only project

A Skmtc project whose `deno.json#imports` contains only JSR-installed
generators (no local clones); bundles and generates like any other
project.

### Render phase

The third engine phase — serializes the file map to `{ path: content }`
artifacts; pure serialization, no formatter. See
[the-three-phases](../concepts/the-three-phases.md).

### `RenderContext`

The Render-phase context class: a thin wrapper around file iteration
and `file.toString()`. Does not format output.

### `ResultsHandler`

The log handler that converts `logger.warn` / `logger.error` calls
into manifest `results` leaves — a generator that logs an error
contributes to the results tree without throwing. See
[the-manifest §results](../concepts/the-manifest.md#results--what-happened-per-generator-item-pair).

### `ResultType`

The leaf-value type in the manifest's `results` tree
(`'success' | 'warning' | 'error' | 'skipped' | 'notSupported'`);
`'success'` does not guarantee output — check `files`. See
[manifest-format](manifest-format.md#results).

## S

### Sandbox API

A hosted-execution alternative to the local Worker: the host posts the
schema to a remote Skmtc service, which runs the engine and returns
artifacts + manifest. Authenticated via a stored token.

### Schema source

The OpenAPI document Skmtc generates from — positional on
`skmtc generate <project> <source>` or pinned in `skmtc.config.json#source`.

### `schemaToValueFn`

The static dispatch every `ModelProjection` class exposes: receives a
schema-plus-context bag and returns a structurally matching
[`TypeSystemValue`](#typesystemvalue). See
[the-type-system](../concepts/the-type-system.md).

### `setting`

`setting(schema)`, from `@skmtc/core/setting`. It declares a key of an
[enrichment](#enrichment) schema that the consumer can leave out. The
generator gets a [`Maybe`](#maybe). See
[enrichments shape](settings/enrichments-shape.md#where-the-shape-comes-from).

### `SkmtcDocumentInput`

The input document shape — `{ type: 'oas', value }` — that the Worker
receives on the `GENERATE` message.

### `SkmtcParsedDocument`

The parsed counterpart to `SkmtcDocumentInput`:
`{ type: 'oas', value: OasDocument }`.

### `skmtc.config.json`

The config file of a project, at
`.skmtc/<project>/.settings/skmtc.config.json`. It holds the schema
`source` and `settings`: `basePath`, `enrichments`, `include`, `skip`,
`parse` and more. `client.json` is the old, deprecated name of this
file, and it still works. To move a project to the new name, run
`skmtc migrate config <project>`. See
[the skmtc.config.json schema](settings/client-json-schema.md).

### Snippet

An anonymous, embeddable generated fragment: no `settings`, no
`exportPath`, no cache participation; embedded via template-literal
interpolation. See
[projections-and-snippets](../concepts/projections-and-snippets.md).

### `SnippetBase`

The root class for all DSL elements — provides `context`,
`generatorKey`, and `register()`; both Projections and Snippets extend
it.

### Stack (hub)

An immutable, deployed version of a Skmtc project on the hub —
identity `deno.json#name` (`@account/slug`), addressed by semver.
Stored and deployed by [deploy](cli/deploy.md); hub projects pin one.
[promote](cli/promote.md) points the stack's `production` alias at one.

### `StackTrail`

The mutable stack of string frames threaded through Parse that tracks
the walker's position; stringifies as a colon-separated path. See
[the StackTrail reference](api/stack-trail.md).

### Strict mode

CLI behavior when `--no-input` is passed (or stdout is non-TTY): no Ink
UI, no prompts, required arguments up front; failures produce recipe
errors on stderr.

### Stringable

The structural type for anything with a `toString(): string` method —
the DSL's composition mechanism via template-literal interpolation. See
[stringable-composition](../concepts/stringable-composition.md).

## T

### `transform`

The per-item hook in a generator's `mod.ts` entry, called once per
matched `(operation | model, variant)`; returns `void` — output happens
via side effects (`register`, `insert`). See
[how-generators-produce-output](../concepts/how-generators-produce-output.md#why-transform-returns-nothing).

### `tryParseAt`

The per-item parse-isolation helper: runs a parser callback inside a
`stackTrail.trace`, catches throws, logs an error issue, and returns
`undefined` so the entry is omitted. See
[error-handling-philosophy §Tier 1](../explanation/error-handling-philosophy.md#tier-1-per-item-isolation-via-tryparseat).

### `TypeSystemValue`

The discriminated-union intermediate representation a model generator
produces from an `OasSchema` — structural variants, most
carrying [`Modifiers`](#modifiers). See
[the-type-system](../concepts/the-type-system.md).

## V

### Variant

A named axis below `(operation, method)` / `refName` along which one source item produces *N* Definitions
instead of one (section-edit forms, wizard steps, mock scenarios).
Defaults to `'main'`. See [variants](../concepts/variants.md).

### `verbatimModuleSyntax`

The TypeScript compiler option requiring `import { type X }` for
type-only imports; Skmtc's `Identifier` tracks entity types to render
correct imports under it.

## W

### Webhook

The OpenAPI 3.1 and 3.2 subject for server-initiated calls. It is
structurally an Operation Object keyed by **name** rather than URL path,
with inverted request/response semantics. It is a distinct subject
(`OasWebhook`), never routed through an operation generator. See
[webhook generators](api/webhook-generators.md).

### Worker

The sandboxed Deno Worker thread that runs the engine, one-shot per
generate run. See
[the-worker-runtime](../concepts/the-worker-runtime.md).

### `worker.ts`

A derived file in `.skmtc/<project>/worker.ts`, templated from
`deno.json#imports` by every `skmtc generate` (and `skmtc bundle`);
regenerated, not hand-edited.

### `WorkspacePath`

The branded string type of a file path in a run, such as
`@/models/user.ts`. A generator makes one with `toWorkspacePath`, which
the engine passes to `toExportPath`. See
[projects-and-workspaces](../concepts/projects-and-workspaces.md#how-a-file-is-routed).

## Cross-references

- [The three phases](../concepts/the-three-phases.md) — fuller treatment of most terms here
- [Manifest format](manifest-format.md)
- [Error codes](error-codes.md)
