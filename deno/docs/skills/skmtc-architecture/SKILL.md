---
name: skmtc-architecture
version: 0.1.7
description: |
  Understand what Skmtc is, how its engine works, and the
  architectural invariants — for agents building or extending
  infrastructure *around* Skmtc rather than authoring generators or
  running the CLI. Covers the three-phase pipeline, the host/Worker
  boundary, cross-generator coordination, the manifest, the
  attribution / gen-maps (provenance) subsystem, the package graph,
  the Deno and JSR platform, and the design decisions that make Skmtc
  behave unlike a typical codegen tool.

  Use this skill when the user asks "what is Skmtc", "how does the
  Skmtc engine work", "explain the Skmtc architecture", or is
  building platform infrastructure around Skmtc — a hosted generate
  API, a schema or generator registry, tracing or provenance
  tooling, a web app or SaaS that wraps the engine, or
  platform-level CI integration. This skill is the system mental
  model. It does NOT cover authoring generators (→ skmtc-generator),
  running CLI commands (→ skmtc-cli), or diagnosing broken runs
  (→ skmtc-debug).
allowed-tools:
  - Bash
  - Read
  - Glob
  - Grep
  - Write
  - Edit
metadata:
  internal: true
---

# Skmtc architecture

This skill is the **system mental model** for agents building
infrastructure around Skmtc — a hosted generation service, a schema
or generator registry, provenance and tracing tooling, a web app
that wraps the engine. It explains *what Skmtc is, how it works, and
why it behaves the way it does* — deeply enough to reason about and
extend, without the generator-authoring or CLI-operating detail the
sibling skills carry.

Skmtc is **counter-intuitive on purpose**. Most of what generic
codegen and generic backend-infra training data would suggest is
actively wrong here. The fastest way to make a bad architectural
proposal is to extrapolate from another tool. Read §1 and §9 before
proposing anything.

## 1. The facts that override default LLM intuitions

These override what training-data priors suggest about codegen
tools. The first five are the facts of [`llms.md`](../../llms.md). An
infra builder needs facts 1, 2, 5 and 6 most.

1. **No plugin registry, no dependency graph, no topological sort.**
   Cross-generator coordination is a `Map` cache keyed by
   `(identifier.name, exportPath)`. The order of generators does not
   change which files, definitions and names a run gives.

2. **Render does not run Prettier or Biome.** No formatter runs
   inside `@skmtc/core`. Render is unformatted by design. The host
   formats after the run (`settings.format`), or the consumer does.

3. **Generator source code is the customization surface.** Stock
   generators have *deliberately* hardcoded export paths and peer
   imports. To customize beyond enrichments: clone the generator and
   edit it. There are no config flags for paths or output shape.

4. **`OasSchema` is a union type, not a class hierarchy.** Sibling
   classes (`OasObject`, `OasArray`, `OasString`, …) each
   independently implement `.isRef()` returning `false`. `OasRef` is
   a *sibling* with `.isRef()` returning `true`. There is no
   `BaseSchema`.

5. **The variant axis fans out at the engine, not the generator.** The
   consumer declares variants as keys below a subject in
   `settings.enrichments`. The engine runs each subject once for each
   variant, for operations, models and webhooks. `'main'` is always
   present. Each variant has its own leaf in `results` and its own
   generator key, and `include` and `skip` can name one variant. See
   [`concepts/variants.md`](../../concepts/variants.md).

6. **Every generation run is from cold.** One Deno Worker is spawned
   per `generate`, runs Parse → Generate → Render once, posts the
   result back, and is terminated. No warm pool, no cross-run cache,
   no incremental rebuild. `toArtifacts` is a pure function of
   `(document, settings, generators)`. Determinism is chosen over
   speed deliberately — **caching belongs outside the engine**, keyed
   on input hashes.

## 2. What Skmtc is

> Skmtc is a code generator. It takes one **OpenAPI** document and
> produces
> **source files** — types, runtime validators, query hooks, forms,
> mocks, server routes — all derived from that one schema, in one
> run, all consistent with each other. The output is committed to the
> consumer's repository like any other source code; there is **zero
> Skmtc runtime** in the consumer's bundle. The engine is
> **language-blind**: a generator declares its target
> language by importing its projection-base factories and snippet
> base from a `@skmtc/lang-*` package — the import graph alone
> carries the language; entries have no `lang` field. Each output
> language has one `lang-*` package. For each language package and
> generator, and its release status, see
> [`reference/languages.md`](../../reference/languages.md).

The crucial reframing for an infrastructure builder: **Skmtc is an
engine with several thin hosts, not a CLI.** The CLI is one host.
The mental decomposition:

| Layer | Package | Role |
|---|---|---|
| **Engine** | `@skmtc/core` | The three-phase pipeline. Entry point: `core/run/toArtifacts.ts`. |
| **Worker host** | `@skmtc/core/worker` | Wraps the engine in a Deno Worker `postMessage` handler. `@skmtc/worker` only re-exports it, for projects whose `worker.ts` still imports that name. |
| **CLI host** | `@skmtc/cli` | Local developer surface: scaffold, install, bundle, generate, watch. |
| **HTTP host** | `@skmtc/server` | Hono app — the hosted "Sandbox API". `POST /artifacts`. |
| **MCP host** | `@skmtc/mcp` | Model Context Protocol server surface. It sends requests to a deployed `@skmtc/server`. |
| **Schema normalizer** | `@skmtc/convert` | Swagger 2 → OAS 3.0; OAS 3.0, 3.1 and 3.2 pass through and are parsed natively. Runs *before* the engine. |
| **Formatter** | `@skmtc/format` | Formats the files of a run after the engine returns them, and moves the attribution with the text. |
| **Language packages** | `@skmtc/lang-*` | The base factories and the snippet base for one output language. |
| **Generators** | `@skmtc/gen-*` | The actual codegen logic, distributed as JSR packages. |

Every host does the same thing: get a schema, call `toArtifacts`,
do something with `{ artifacts, manifest }`. **A SaaS is just
another host of the same engine.**

Why Skmtc has this design, and when another tool fits better:
[`explanation/design-philosophy.md`](../../explanation/design-philosophy.md)
and
[`explanation/comparison-to-other-tools.md`](../../explanation/comparison-to-other-tools.md).

## 3. How it works — the pipeline

A generation run is a one-way pipeline of three phases, each
producing an immutable artifact the next consumes:

```
        ┌─────────────── HOST PROCESS ───────────────┐
        │  bootstrap · fetch schema · OAS pre-parse   │
        └──────────────────────┬──────────────────────┘
                               │  postMessage(GENERATE)
        ┌──────────────────────▼──────────────────────┐
        │        DENO WORKER  (sandboxed)             │
        │   PARSE  ─▶  GENERATE  ─▶  RENDER            │
        │   model     files map      { path: text }   │
        │   +issues   (in memory)    artifacts        │
        └──────────────────────┬──────────────────────┘
                               │  postMessage(RESULT)
        ┌──────────────────────▼──────────────────────┐
        │  HOST: write files to disk · write manifest │
        └─────────────────────────────────────────────┘
```

- **Parse** — schema → typed object model (`OasDocument`). Lenient: a per-item parser that throws becomes a
  `ParseIssue`; `removeErroredItems` then removes any component with
  an error and prunes every `$ref` consumer that reaches it, at any
  depth. Generate can trust every surviving item.
- **Generate** — walk the configured generators over the parsed
  document, producing an in-memory `Map<path, File>`. Generators
  produce output via side effects (`register` / `insert`), never by
  return value. Memoized **Drivers** dedupe and coordinate (§4).
- **Render** — serialize each `File` to a string by joining
  re-exports, imports, and definitions. **No formatter runs.** Output
  is `Record<path, content>`.

Each phase boundary is an immutable hand-off — the next phase reads,
never mutates. Detail:
[`concepts/the-three-phases.md`](../../concepts/the-three-phases.md).

### The host / Worker boundary

The engine physically runs in a **Deno Worker** spawned by the host,
one per run (fact 6). The boundary is `postMessage`, which uses the
structured-clone algorithm. A plain `OpenAPIV3.Document` is JSON, so
it survives structured clone. The host upgrades Swagger 2 to OAS 3.0
via `@skmtc/convert` (OAS 3.0, 3.1 and 3.2 pass through unchanged),
then posts the plain document. The Worker parses it into the object
model.

The Worker boundary is also the **security boundary**. The Worker is
spawned with Deno permissions `read: true, write: true, env: true,
net: false, run: false`. Generator code (third-party JSR packages or
team-edited clones) cannot make network calls or spawn subprocesses.
It is a *soft sandbox* — it limits the blast radius of a buggy or
compromised generator, not a determined attacker. Schema fetching
happens host-side, before the Worker exists. Detail:
[`concepts/the-worker-runtime.md`](../../concepts/the-worker-runtime.md),
[`explanation/security-model.md`](../../explanation/security-model.md).

### The engine entry point

A host calls one function:

```ts
toArtifacts({
  traceId, spanId, startAt,          // run correlation
  document,                          // SkmtcDocumentInput ({ type: 'oas', value })
  settings,                          // ClientSettings: basePath, packages, enrichments, include, skip,
                                     //   parse, generate, format, generatedSuffix, anchors
  toGeneratorConfigMap,              // () => the registered generators
  stackTrail,                        // position/trace stack
  silent,
  logLevel,                          // optional — the lowest level kept in `logs`; default 'WARN'
  attribution,                       // optional — turns on gen-maps (§7)
  inspect,                           // optional — adds an `inspection` snapshot to the result
  onArtifact                         // optional — gets each file; `artifacts` is then {}
}): { artifacts: Record<string,string>; manifest: ManifestContent;
      logs: LogLine[];               // the message and stack of each failed item are here
      sidecars?; generationMap?; inspection? }
```

It is pure with respect to its inputs and does no I/O of its own
beyond reading. `core/worker/mod.ts` and `server/src/createServer.ts`
are two independent callers of it. Study them as the templates for
another host.

`toArtifactsSteps` is the same run as a synchronous
generator. It takes the same arguments without `onArtifact`, stops after
each file, and returns the result. Use it for a host that must write or
send a file before the run makes the next one. See
[`to-artifacts.md`](../../reference/api/to-artifacts.md#toartifactssteps).

A host that takes each file as it is made (`onArtifact` or
`toArtifactsSteps`) has two rules that a host of the whole result does
not have:

- **The files can differ in the order of their definitions.** Such a
  run goes subject by subject, and each subject runs every generator.
  A file that more than one generator inserts into can then have its
  definitions in another order. The files, the definitions and the
  names are the same. Do not compare or hash the output of the two
  kinds of run byte for byte.
- **A file that the host has is closed.** A generator that reads or
  writes it later fails the run with `File '…' was complete and given
  to the host before this subject used it`, or `… before the first
  insert of '<Index>'`. The causes are in the generator: an entry that
  does not list a projection it inserts in `projections`, or an Index
  that has the file of a listed projection. The CLI does not use these
  calls, so such a generator can pass in the CLI and fail on a server.

## 4. How it works — cross-generator coordination

This is the single most counter-intuitive piece. There is **no
dependency graph and no topological sort.** Coordination is
**memoization**:

- A generator that needs a peer's output calls
  `this.insert({ projection: PeerProjection, operation })`, or gives
  `ref` for a model.
- A **Driver** (`OasOperationDriver`, `ModelDriver`, `WebhookDriver`) computes a cache key `(identifier.name, exportPath)`
  — both pure functions of `(operation, enrichments, variant, options)`
  via the peer's static methods. `options` is typed data the caller
  passes on the insert; a peer that uses it folds it into the name.
- **Cache hit** → the existing `Definition` is reused, after an
  integrity check (generator key, class, and the caller's options — a
  hit built with different options throws). **Miss** → the
  peer's Projection is constructed (which may recurse), wrapped in a
  `Definition`, registered, and its import stitched into the calling
  file.

Because the key is a pure function of inputs, whichever generator
asks first triggers construction and everyone after gets a cache
hit. The order of generators thus does not change **which files,
definitions and names** a run gives. It can change the order of the
definitions in a file that more than one generator inserts into (§3,
"The engine entry point"). A `generatorKey` integrity check throws
`"Registered definition mismatch"` if two different
generator-and-input pairs collide on one cache key. Two models or two
operations with one name are the exception: the second gets a counter
and a `DUPLICATE_NAME` warning (`settings.generate.deduplicate`). The
order of the document decides which one: `components.schemas` for
models, `paths` and then the methods for operations. The names thus do
not depend on the order of a run.

**Why this matters for infra:** order-independence means there is
nothing to schedule or sequence. Determinism means the *correct
caching layer is outside the engine* — cache the whole
`{ artifacts, manifest }` result keyed on a hash of
`(schema, settings, bundle)`. Never try to cache *inside* a run.
Detail:
[`concepts/cross-generator-coordination.md`](../../concepts/cross-generator-coordination.md).

## 5. The DSL in one screen

You do not need to author generators to build infrastructure, but
you should recognize the vocabulary (defer authoring to
`skmtc-generator`):

- A **generator** is a JSR package. Its default export is its
  **entry**, the object that represents the generator to core. The
  entry holds what core must know about the generator as a whole: its
  id, the subjects it takes, its enrichment schema, and `transform`. It
  is built with `toOasOperationEntry`, `toModelEntry` or
  `toWebhookEntry`. One generator takes one kind of subject.
- A **projection base** is the foundation of Projections in a
  generator: their names, kinds, files, and enrichment and option
  types. One generator can have several. A base comes from a
  `@skmtc/lang-*` package, which gives the generator its language. The
  Drivers read the language from the Projection class.
- **The entry gives the enrichments of its generator.** Core calls the
  entry's `toEnrichments` where it makes a Projection's settings. So the
  stack must have the entry of each generator whose Projection is
  inserted, and a generator's Projections have the type of its entry.
  This lookup by id finds
  data about a generator. It does not set an order, and Projections
  still coordinate through the cache (§4). The steps are in
  [`concepts/enrichments.md`](../../concepts/enrichments.md#from-the-config-to-a-projection).
- **Enrichments have three scopes, at fixed keys of
  `settings.enrichments`.** A subject value is at
  `[id][path][method][variant]` for an operation,
  `[id][modelKey][variant]` for a model and
  `[id][name][method][variant]` for a webhook. `[id]._generator` is one
  value for a generator, and `_stack` is one value for all generators
  of the stack. A value at a key that no generator reads gives no
  error: the run lists it in `manifest.enrichmentWarnings` (§6).
- The entry's `transform` hook runs once for each subject and variant
  that the entry takes. It produces output by calling `register` /
  `insert`, and its return value is discarded.
- A **Projection** is a *named, file-scope* artifact (`export const
  X = …`), wrapped in a `Definition`, cached by `(name, exportPath)`,
  reachable by other generators. A **Snippet** is an *anonymous*
  fragment embedded into a Projection's body via template-literal
  interpolation.
- A **projection with params** is a definition with no subject. Its
  name and its file come from its params, so two inserts with the same
  params give one definition. An **Index** is a projection with params
  that also holds other definitions, such as a class that has a method
  for each operation. A member whose base has no `toExportPath` is
  written only in its Index. It has no file of its own, so do not look
  for one in `manifest.files`.
- Templates are TypeScript template literals inside classes — not
  `.hbs`/`.mustache` files. Composition is by `${...}` interpolation
  of anything `Stringable`. (Generators are *authored* in
  TypeScript/Deno regardless of the target language they emit.)

**Vocabulary discipline:** in Skmtc prose use `register`, `insert`,
`render`. Avoid *emit*, *dispatch*, *stitch* — they map to no
exported surface. See
[`reference/glossary.md`](../../reference/glossary.md#skmtc-vocabulary--load-bearing-terms).

## 6. The manifest — the run contract and tracing

Every run returns a manifest. It is the **canonical record of a run**:
the terminal output is a summary, and the manifest is the full story.
The engine returns it also for a run that fails. What the host does
with it differs:

- The HTTP host returns it in the response of each run.
- The CLI writes it to `.skmtc/<project>/.settings/manifest.json` only
  for a run that does not fail. For a run with a `RUN_FAILED` issue it
  writes no files and keeps the manifest of the last good run, because
  the next run reads that manifest to remove old files. The failure is
  then in the output of the command and in `.settings/logs.ndjson`.

```ts
type ManifestContent = {
  deploymentId: string      // the run: the time of the run, as a string
  traceId: string           // OpenTelemetry-shaped correlation key
  spanId: string            // sub-span within the run
  region?: string           // core does not set it
  files:    Record<path, { lines, characters, destinationPath }>
  results:  ResultsItem     // nested tree of per-(generator × item × variant) outcomes
  previews                  // UI metadata: a module and a source descriptor for each subject and variant,
                            //   only from a generator with toPreviewModule
  parseIssues: ParseIssue[] // every Parse-phase diagnostic, then the DUPLICATE_NAME warnings of the Generate phase
  enrichmentWarnings?: EnrichmentWarning[] // enrichment values at a key that no generator read
  startAt, endAt: number    // unix ms; endAt - startAt = worker wall time
}
```

What an infra builder must internalize:

- **Tracing is built in.** `traceId` / `spanId` are
  OpenTelemetry-shaped. The `StackTrail` carries them as its root
  frames, and each frame is one level of the `results` tree — so an
  outcome is addressable as
  `traceId → spanId → generate → generatorId → item → "variant" → variant`,
  where the item is one to three levels (`[path][method]`,
  `["webhook"][name][method]` or `[refName]`). Core sets
  `deploymentId` to the time of the run and leaves `region` unset. A
  host that wants a region or a deployment id of its own adds it to
  what it stores.
- **Exit / status derives from `parseIssues`, not from throws.** The
  CLI returns exit 1 for any parse issue with `level: 'error'` and no
  `leftOut: true` (an error in an operation that no generator in the
  stack takes), and for a failed `--typecheck`. The engine *fails open* — a bad schema does not throw, it logs. Your
  HTTP host must compute status from `manifest.parseIssues`, not from
  a `try/catch` around `toArtifacts`.
- **`results` outcomes:** `success` means "the transform ran without
  throwing" — **not** "produced output". `notSupported` is normal (a
  generator that doesn't apply to an item). `skipped` is filter
  exclusion. Diagnose "no output" via the `files` map, not `results`.
- **A generator that throws fails the whole run.** The engine records
  the error for that subject, runs the others, and returns a
  `RUN_FAILED` issue and no files. The message and the stack of each
  failed item are in the `logs` of the result, not in the manifest.
- **No history.** The on-disk manifest is overwritten by every run
  that does not fail. If you want run history, **persist each manifest
  yourself** — it is already the right per-run telemetry payload.
- **A retry gives the same failure.** A run depends only on its
  inputs. Correct the input.

Detail: [`concepts/the-manifest.md`](../../concepts/the-manifest.md),
[`reference/manifest-format.md`](../../reference/manifest-format.md).

## 7. Provenance — the attribution / gen-maps subsystem

`core/anchors/` is the **provenance layer**. Location capture is always on;
**emission is opt-in**: pass `attribution: { postPass: {...} }` to
`toArtifacts` (the engine-level `AttributionState` has no `enabled`
field — the `skmtc.config.json#settings.anchors.enabled` switch is the
user-facing toggle). When emission is on, the run produces two extra
artifact types alongside the code:

- **Sidecar** (`<file>.skm.json`) — one per generated file. A
  pooled, position-indexed map: text ranges in the rendered file
  (UTF-16 code-unit offsets, as `String.slice` takes them, not bytes) →
  **attribution tuples** `{ genId, srcPtr, variant, defName }`, plus
  generator version and source registry. It is a *source map for
  provenance* — it answers "which generator, which schema location,
  which variant produced *this span* of code?". `srcPtr` is a schema
  pointer like `#/components/schemas/User`.
- **Generation map** (`_map.ndjson`) — a project-level, per-Definition
  **reverse-query index**: "which files came from refName `User`?",
  "which files did `gen-zod` produce?". Wholly rewritten each run.

Both live under `.skmtc/<project>/.maps/`. The CLI does not add this
folder to `.gitignore`. Add it yourself.
Mechanism: `SnippetBase` instrumentation caches each producer's
rendered text; a post-pass walks the producer tree and AST-resolves
the spans to landmarks. The AST parser (`oxc-parser`) does not
bundle into a Worker, so **inside the Worker** landmark names come
from `Definition` identifiers, and a sidecar from the Worker has
`parser: 'none'`. The CLI then runs `upgradeSidecar` with the `oxc`
adapter on each sidecar, on the host (`cli/lib/generate-local.ts`).
This fills the AST paths of a TypeScript or JavaScript file whose text
is all ASCII. A file with a non-ASCII character keeps `parser: 'none'`
and empty paths. A file in another language has empty paths too.
Another host that wants the paths calls `upgradeSidecar` itself.

A lighter channel exists too: the manifest's `previews`
pair a module with a **source
descriptor** (`{ generatorId, operationPath, operationMethod }` etc.)
for each subject and variant — enough for a UI to say "this form was
generated from `POST /contacts`". Only a generator whose entry has
`toPreviewModule` adds to it, so `previews` is often `{}`.

**If you are building provenance or "trace generated code back to
its schema" tooling, build on this subsystem** (`Sidecar`,
`GenerationMapEntry`, `AttributionState` — exported from
`@skmtc/core/Anchors`). Do not reinvent it.

Full treatment — the four-stage mechanism, the Sidecar v2 format,
the worker-side parser omission, the `doctor` checks:
[`attribution-and-gen-maps.md`](attribution-and-gen-maps.md).

## 8. The package graph and dependencies

### The `@skmtc/*` packages

| Package | Its `@skmtc/*` dependencies |
|---|---|
| `@skmtc/core` | None. The engine, and the Worker host at `@skmtc/core/worker` |
| `@skmtc/lang-*` | `core` |
| `@skmtc/gen-*` | `core`, one `lang-*` package, and its peer generators |
| `@skmtc/convert` | `swagger2openapi` and `openapi-down-convert`, and not `core`. It reads YAML and JSON, and changes Swagger 2 to OAS 3.0 |
| `@skmtc/format` | `core` |
| `@skmtc/server` | `core`, `convert`, `format` |
| `@skmtc/cli` | `core`, `convert`, `format`, `server` |
| `@skmtc/worker` | `core`. It only re-exports `@skmtc/core/worker` |
| `@skmtc/mcp` | None. It calls a deployed `@skmtc/server` over HTTP |

Each package's `deno.json` is canonical for its dependencies and
versions, not this skill.

### Runs on Deno

- `deno bundle` is the bundler — it compiles a project's `worker.ts`
  into `bundle.js`.
- `new Worker(...)` with `deno.permissions` is the sandbox.
- **JSR** is the package registry. Generators and packages are
  *ordinary JSR packages* — there is no bespoke registry layer (that
  was explicitly rejected). Two registries are in play: `jsr.io`
  (public) and `jsr.skmtc.dev` (the Skmtc private registry).
- The hosted Sandbox API runs on **Deno Deploy**.

The project is **Deno-locked**, and that is an accepted trade. The
*generated output*, however, does not need Deno: it runs anywhere
its language runs.

### Key third-party dependencies

| Dependency | Used for |
|---|---|
| `valibot` | Runtime validation of the manifest, settings, parse issues, generator configs, and sidecars. Each schema has the annotation `v.GenericSchema<…>` with its TS type, so a schema that differs from its type is a compile error. Keep the annotation. |
| `oxc-parser` | AST parsing for the attribution post-pass (chosen over `tsc` because `tsc` won't bundle into a Worker). |
| `openapi-types` | Type definitions for OpenAPI documents. |
| `hono` | The `@skmtc/server` HTTP framework. |
| `@modelcontextprotocol/sdk` | The `@skmtc/mcp` server. |
| `swagger2openapi` | Swagger 2.0 → OpenAPI 3.0 conversion inside `@skmtc/convert`. |
| `@cliffy/command`, `ink`, `react` | CLI command parsing and terminal UI. |

**Version-pin discipline:** published `@skmtc/*` packages declare
their `@skmtc/*` dependencies as **caret ranges** (`^0.29.0`; on 0.x a
caret admits patch releases only), so packages released a patch apart
resolve one copy of `@skmtc/core`. The release cascade moves each lower
bound forward when a dependency releases. The project's `deno.json`
keeps an **exact** `@skmtc/core` pin, written from the lower bound of
the CLI's range, and the generated `worker.ts` imports `@skmtc/core`,
so that pin is the one version every range settles on. `skmtc doctor`
checks that it matches the CLI's.
Lower bounds *can* lag between packages; always read `deno.json`.

## 9. Building infrastructure around Skmtc

The user's context: a **GitHub-like SaaS** for hosting APIs and
generators, running them, and supporting tracing and provenance.
Here is how the engine's concepts map onto that platform — and where
the engine stops and your platform code begins.

### The integration map

| Platform concern | What the engine gives you | What you build |
|---|---|---|
| **Hosting APIs (schemas)** | A schema enters `toArtifacts` as `SkmtcDocumentInput` — `{ type:'oas', value: OpenAPIV3.Document }`. `@skmtc/convert` upgrades Swagger 2 to OAS 3.0 *before* the engine; OAS 3.0, 3.1 and 3.2 pass through. | Schema storage, versioning, ingest validation, the normalize-on-ingest-or-on-run decision. |
| **Hosting generators** | Generators are ordinary JSR packages (`@skmtc/gen-*`). `jsr.skmtc.dev` is already a JSR-compatible private registry. | A registry UX; discovery, search, featured ranking; the publish pipeline. |
| **Running generators** | A run needs a **bundle** — `worker.ts` (templated from the import map) compiled to `bundle.js`. `toArtifacts` then executes it. Three reference hosts exist: local Worker (CLI), Hono `POST /artifacts` (`@skmtc/server`), the Worker message protocol (`@skmtc/core/worker`). | The run service: validate → convert → `toArtifacts` → return/store `{ artifacts, manifest }`. Bundle build & cache. Execution pooling if you need throughput. |
| **Tracing** | `traceId`, `spanId` and `deploymentId` already populate the manifest and `StackTrail`; the `results` tree is trace-addressable. Core does not set `region`. | Shipping them to an observability backend; cross-run dashboards. |
| **Config UI** | Core's `toConfigJsonSchema` makes a JSON Schema of `skmtc.config.json` for a stack and a document: the settings of each generator, and the operations and models that each generator takes. The Worker's describe result has it as `configSchema`. `@skmtc/server` has `/subjects`, `/enrichment-defaults`, `/descriptors` and `/validate`. From 0.11.1 it also has `POST /config-schema`, which takes the body of `/subjects` and answers `{ configSchema, parseIssues }`. | A form or an editor for enrichments, with these as its data. |
| **Provenance** | The attribution / gen-maps subsystem (§7): `sidecars` + `generationMap`, opt-in via `attribution`. | Persisting and serving them; a viewer that maps generated code ↔ schema ↔ generator version. |

### `@skmtc/server` is the seed of the SaaS

`server/src/createServer.ts` is a Hono app. Its main route is
`POST /artifacts`: validate a body with exactly one of `schema` or
`source` → convert → `toArtifacts` → `{ artifacts, manifest, logs }`,
and with `attribution: true` in the body also `sidecars` and
`generationMap`. A run that fails has no `sidecars` or
`generationMap`. The other routes are `GET /generators`,
`POST /subjects`, `POST /config-schema`, `POST /enrichment-defaults`,
`POST /descriptors`, `POST /validate`, `POST /to-v3-json` and
`GET /openapi.json`.
`GET /`, `GET /index.md` and `GET /llms.txt` give the home page of the
stack. A production run service is this pattern with
auth, tenancy, persistence, and bundle management added around it.
The MCP host already calls a deployed instance of this server.

A request runs without attribution unless its body has
`attribution: true`. A host that reads the generation map sends
`attribution: true`. Without attribution, the server passes `onArtifact`
and no `attribution`, so the two rules of §3 for a host that takes each
file apply to it. It collects the files itself, because core then
returns `artifacts: {}`. If the manifest has a `RUN_FAILED` issue, it
drops the files. A host that uses `onArtifact` must do the same.

The package also exports `runArtifacts`: the run of
`POST /artifacts` without HTTP, for a host in the same process. The host
gives the document as an object and can pass its own `onArtifact`. See
[`deploy.md`](../../reference/cli/deploy.md#run-a-stack-in-your-own-process).

`POST /artifacts` with `Accept: application/x-ndjson` sends
one line for each file while the run makes the next ones, then one
`result` line. A stream with no `result` line is not a complete run. See
[`deploy.md`](../../reference/cli/deploy.md#get-each-file-as-a-stream).

### Where the engine stops — build these at the platform layer

The engine deliberately does **schema in → artifacts out** and
nothing else. It has **no notion of**:

- **Users, identity, auth, multi-tenancy.** A Skmtc "project" is a
  *generator configuration*, **not a tenant**. Tenancy is entirely
  yours to build.
- **Persistence or run history.** `toArtifacts` returns a value; the
  on-disk `manifest.json` is overwritten by each run that does not
  fail.
- **Result caching.** Determinism makes this safe and easy — cache
  `{ artifacts, manifest }` by a hash of `(schema, settings, bundle)`
  — but it is *your* layer, never the engine's.
- **A warm execution pool, rate limiting, quotas.** Fact
  6: one cold Worker per run. Pool at the *container/process* level
  if you need throughput; never share a context across runs. The
  CLI's Worker sends the whole result in one message. A host that
  needs each file as it is made uses `toArtifactsSteps` or the NDJSON
  form of `POST /artifacts`.
- **A formatter.** Render is unformatted by design. The host formats
  after the run with `@skmtc/format`, which also moves the
  attribution: `formatter` in `createServer`, or `formatRun` in your
  own host.
- **Network access for generators.** The Worker has `net: false`.
  What a generator needs must be in its inputs, and the host fetches
  before the engine runs.
- **A plugin / hook API.** There isn't one and it is a rejected
  design. Extension happens by cloning generators or by writing a
  new host — not by hooking the engine.

## 10. Boundaries with other skills

- **skmtc-generator** — authoring and editing generators (Projections,
  Snippets, the DSL, customization seams). Load when *writing
  generator code*.
- **skmtc-cli** — running the CLI, configuring `skmtc.config.json`,
  enrichments, skip/include. Load when *operating* Skmtc.
- **skmtc-debug** — diagnosing broken runs (no output, wrong output,
  errors). Verify-first stance. Load when *something is broken*.
- **skmtc-retro** — end-of-session reflection / friction capture.
- **This skill (skmtc-architecture)** — the system mental model for
  reasoning about and building infrastructure *around* the engine.

If the question is *how the system works* or *how to build a service
around it*, this skill. If it is *how to write a generator*, *how to
run a command*, or *why a run is broken*, hand off.

## 11. Cross-references

**Concepts** —
[`the-three-phases.md`](../../concepts/the-three-phases.md) ·
[`the-worker-runtime.md`](../../concepts/the-worker-runtime.md) ·
[`the-manifest.md`](../../concepts/the-manifest.md) ·
[`stack-trail.md` (reference)](../../reference/api/stack-trail.md) ·
[`cross-generator-coordination.md`](../../concepts/cross-generator-coordination.md) ·
[`generators-as-packages.md`](../../concepts/generators-as-packages.md) ·
[`attribution-and-gen-maps.md`](attribution-and-gen-maps.md)

**Explanation** —
[`design-philosophy.md`](../../explanation/design-philosophy.md) ·
[`security-model.md`](../../explanation/security-model.md) ·
[`comparison-to-other-tools.md`](../../explanation/comparison-to-other-tools.md) ·
[`status-and-roadmap.md`](../../explanation/status-and-roadmap.md)

**Reference** —
[`glossary.md`](../../reference/glossary.md) ·
[`manifest-format.md`](../../reference/manifest-format.md) ·
[`llms.md`](../../llms.md) (consolidated operational reference)

**Source landmarks** — `core/run/toArtifacts.ts` (engine entry) ·
`core/worker/mod.ts` (Worker host) · `server/src/createServer.ts` (HTTP
host) · `core/context/` (the three context classes) · `core/anchors/`
(attribution / gen-maps).
