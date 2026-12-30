# Skmtc for AI Assistants

A primer for AI coding assistants and agents working with Skmtc code. **Flat and self-contained** — every section is independent, ordered by priority rather than narrative. Skim once, then jump to whichever section your task needs.

> **If you read nothing else:** Skmtc is a code generator. Generators are TypeScript classes that run inside a sandboxed Deno Worker. Generation is writing **Definition** objects (identifier → value) into **File** objects that double as a cache; every producer creates its own dependencies, so cross-generator coordination is **memoization keyed by `(identifier.name, exportPath)`**, not a dependency graph. Most defaults from generic codegen patterns (Mustache templates, plugin registries, formatting passes, dependency ordering) do **not** apply here. Verify before stating.

---

## Quick reference

| Question | Answer |
|---|---|
| Where is the engine? | `skmtc/deno/core/` — `@skmtc/core` on JSR |
| Where is the CLI? | `skmtc/deno/cli/` — `@skmtc/cli` on JSR |
| Where are stock generators? | `skmtc-generators/gen-*/` — `@skmtc/gen-*` on JSR |
| Which parts of OpenAPI does Skmtc support, and where is the output of each generator for them? | [reference/openapi-support.md](reference/openapi-support.md): the parts that Skmtc reads with no loss, by version, and the three Cake Shop documents |
| What does Skmtc do with an unusual or invalid part of an OpenAPI document? | [reference/openapi-edge-cases.md](reference/openapi-edge-cases.md): one entry for each edge case, with the reason and the `skmtc lint` rule that finds it |
| Which output languages and generators exist? | [reference/languages.md](reference/languages.md): each language package and generator, its library, and its release status |
| Engine entry point | `core/run/toArtifacts.ts` |
| Pipeline phases | Parse, Generate, Render (engine) wrapped by Bootstrap, Spawn, Persist (CLI) |
| Phase boundary | Worker boundary; host converts OAS to a JSON-cloneable v3 document |
| Cross-generator coordination | `Map` cache keyed by `(name, exportPath)`, identifier and path are pure functions |
| Output format | Unformatted source code; no formatter in pipeline |
| Customization model | `install` (JSR, enrichments only) or `clone` (source, edit anything) |
| Settings file | `.skmtc/<project>/.settings/skmtc.config.json` (old name `client.json`: deprecated, still read; fix with `skmtc migrate config <project>`) |
| Settings shape | `{ source, settings: { basePath, packages, skip, include, enrichments, parse } }` (`settings.parse` was `settings.system`, deprecated) |
| Project workspace | `.skmtc/<project>/` containing `deno.json`, `worker.ts`, `bundle.js`, `.settings/` |
| Worker permissions | `read/write/env=true`, `net=false`, `run=false` |
| Worker lifecycle | One-shot: spawned per generate, terminated after RESULT |
| Agent context dump | `skmtc agent-context --json` |
| The CLI's own guide | `skmtc guide` lists the topics; `skmtc guide <topic>` prints one |

---

## Reading priority by role and task

The user you're helping is in one of two roles. Identify which, then read only the sections listed.

### CLI user (running Skmtc, configuring projects)

| Task | Read these sections (in order) |
|---|---|
| Explain Skmtc to a user | Quick reference → The generation model → What Skmtc is → Pipeline |
| Set up a project | Quick reference → User task cards: Setup |
| Generate from a schema | Pipeline → User task cards: Generation |
| Debug a failed run | Verification → Anti-patterns: Pattern-level → User task cards: Debugging |
| Configure enrichments | Settings → User task cards: Configuring enrichments |
| Integrate with CI | User task cards: CI |

### Generator author (writing or editing generators)

| Task | Read these sections (in order) |
|---|---|
| Clone and customize a stock generator | The generation model → Decision trees → DSL → Anti-patterns → Author task cards: Customizing |
| Author a new generator | The generation model → DSL → Cross-generator coordination → Anti-patterns → Author task cards: Authoring |
| Debug wrong output | Verification → Anti-patterns → Author task cards: Debugging output |
| Understand cross-generator coordination | Cross-generator coordination → DSL |
| Swap a peer dependency | Customization seams → Author task cards: Swapping peer deps |

If unsure which role applies: read **The generation model** + **Read this first** + **Verification protocol** + **What Skmtc is / is NOT**, then route by question.

---

## The generation model

The one story every rule in this document falls out of. Hold this model and the principle tables below read as consequences, not as arbitrary conventions. (The `skmtc-generator` skill carries the authoring-weighted version.)

1. **Parse.** The engine parses the OpenAPI document into typesafe intermediate-representation objects — `OasOperation` and the `OasSchema` union. `allOf` is pre-merged. A `$ref` that closes a cycle is not: it stays a member of an `OasIntersection` (`parse.intersections`). `$ref`s are lazy (`OasRef`, resolved with `.resolve()`).

2. **Loop.** The Generate phase walks `(generator × item × variant)` and calls each generator entry's `transform({ context, operation | ref, variant })` per item (a model's `ref` is `{ refName, refPath, origin }`). `transform` returns `void` — everything a generator produces, it produces by side effect on `context`.

3. **Produce.** A generator converts each incoming IR object into a **producer**: a *Projection* or a *Snippet*. Its `transform` normally calls `context.insert({ projection, operation })` or `context.insert({ projection, ref })`. Producers, not string manipulation, are the unit of work: output is built by constructing and composing producers.

4. **Definitions in Files.** A Projection's value is wrapped in a **Definition** — essentially a key and a value: the key is an identifier (a variable or type name), the value is whatever gets assigned to it. Definitions are written into **File** objects: keyed maps `{ imports, definitions, reExports }`, with `definitions` mapping identifier name → Definition.

5. **Files have two roles.** *Render unit:* at the Render phase each File serializes to source text — imports header, then `export const <key> = <value>` (or the language's equivalent) per Definition; unformatted by design. *Cache:* during Generate, `insert` checks `(identifier.name, exportPath)` first — a hit returns the already-registered Definition, a miss constructs the producer on the spot; `findDefinition` reads a Definition back without constructing anything.

6. **Producers self-provision.** Each producer's constructor creates-or-reuses everything it depends on — peer Definitions via `insert`, library imports via `register`. `insert` does more than `register`. It computes the peer's settings and looks in the cache. On a miss it builds the value and wraps it in a Definition. It also registers the cross-file import. By the time a producer is itself registered, its dependencies are already in place.

7. **Therefore order cannot matter.** Whatever order generators run in, each one creates or reuses its dependencies at the moment it needs them, so output is always complete and identical. The `generatorKey` recorded on each Definition distinguishes safe reuse (same provenance) from a real naming collision (different provenance → `"Registered definition mismatch"`).

8. **Settings tell a Projection where it lands.** The Driver computes `ContentSettings` — the identifier it will be assigned to, the file it will be written to, its enrichments, and its variant — from the Projection's static methods; the instance reads `this.settings`. Snippets have no settings: they are anonymous fragments the parent embeds anywhere via `${...}`, which is exactly what makes them shareable and reusable.

9. **Authors declare enrichments; consumers provide them.** A generator's author declares, as a Valibot schema in `enrichments.ts`, the settings the generator needs that the document cannot supply; the consumer of the generator provides the values in `skmtc.config.json`. Everything beyond that schema is clone-and-edit — hardcoded paths and peer imports are deliberate customization seams.

10. **The engine is language-blind.** A generator declares its target language through its import graph — projection bases and snippet base imported from a lang package that owns the concrete `File` / `Import` / `Definition` subclasses and identifier factories (fact 6 below has the full detail).

---

## Read this first: six facts that override default LLM intuitions

The facts below pin the highest-drift corollaries of the model. These are the assertions you would most likely get wrong by extrapolating from other codegen tools (orval, openapi-generator, kubb).

1. **No plugin registry, no dependency graph, no topological sort — generation is writing definition objects into file objects, and every producer creates its own dependencies.** A file is `{ imports, definitions }` (plus `reExports`), with `definitions` keyed by identifier. The file map is thus also a cache, and `insert` is create-or-reuse. It returns a dependency that the run already has at `(name, exportPath)`. On a miss it builds the dependency on the spot, recursively. Cross-generator coordination is that `Map<(name, exportPath), Definition>` cache. Generator order does not affect output; never propose ordering, priorities, or a pre-generation pass.

2. **Render does not run Prettier or Biome.** No formatter runs inside `@skmtc/core`. Output is whatever generators produced. The format is a step after the run. With `settings.format`, the CLI formats TypeScript, Go and Python files. For other languages, consumers run their own formatter.

3. **Generator source code is the customization surface.** Stock generators have hardcoded export paths and peer imports (`gen-shadcn-form/src/ShadcnForm.ts` hardcodes `import { TanstackQuery } from '@skmtc/gen-tanstack-query-supabase-zod'`). To customize beyond enrichments: `skmtc clone` and edit.

4. **`OasSchema` is a union type, not a class hierarchy.** `OasSchema = OasArray | OasBoolean | OasInteger | OasNumber | OasObject | OasString | OasUnknown | OasUnion | OasIntersection`. Every variant independently implements `.isRef()` returning `false`. `OasRef` is a *sibling*, not a parent, with `.isRef()` returning `true`.

5. **The variant axis fans out at the engine, not the generator.** A single source item can produce N Definitions via named variants under `enrichments[id][path][method]` (OAS operation) or `[id][refName]` (model). `'main'` is always present — the engine throws at start if a consumer wrote variants without it. Variants flow through `ContentSettings.variant`, the `GeneratorKey`'s trailing segment, and the per-call `variant` arg in every projection static method and entry callback. A cross-generator `insert` defaults to `'main'`; passing a non-`'main'` variant the peer doesn't declare throws at the Driver (`assertPeerVariantExists`). See [concepts/variants.md](concepts/variants.md).

6. **The engine is language-blind; the import graph declares the language.** A generator imports its projection-base factories and snippet base from its language package (e.g. `toTsModelProjectionBase` / `TsSnippet` from `@skmtc/lang-typescript`) — language enters the DSL class hierarchy at the lang package's snippet base, and the engine's Drivers read it off the projection class's inherited static (`projection.lang`) when creating files and building `Definition`s. Entries (`toOasOperationEntry` / `toModelEntry`) carry **no `lang` field**; `register` passes plain data (no `Lang`, no `createFile`, no `generatorId`). The lang package also owns the identifier factories (`createVariable` / `createType`), the TS syntax helpers (`FunctionParameter`, `TsClass`, …), and `sanitizePropertyName`. All languages use the one `List` of core (`@skmtc/core/List`), which writes no brackets. Core's `Identifier` is neutral data (`name`, opaque `kind`, `exported`, opaque `typeName`) and `EntityType` no longer exists. Each output language has its own lang package. [reference/languages.md](reference/languages.md) gives each lang package and its release status. See [concepts/languages.md](concepts/languages.md).

---

## Operational principles for proposing changes

The six facts above are the *highest-priority* overrides. The table below is the broader operational principle list — apply these when proposing solutions for Skmtc code. Each row pairs a *default suggestion an LLM would reach for from generic TypeScript / codegen training data* with *what Skmtc actually requires*.

These overrides exist because well-intentioned TS conventions frequently break Skmtc's invariants. If your proposed solution matches the left column, the right column is almost always the correct alternative.

| Default intuition (from training data) | Skmtc's stance | Why |
|---|---|---|
| Add a config flag to make X customizable | `skmtc clone` the generator and edit | Customization is via source code, not configuration |
| Add a plugin API for extensibility | Generators coordinate via memoization; there is no plugin registry | Cross-generator coordination is a `Map` cache keyed by `(name, exportPath)` |
| Run Prettier or Biome in the pipeline | Don't — produce valid output and stop | The pipeline renders unformatted output by design; the host formats after the run (`settings.format`), or the consumer does |
| Provide a runtime client library | Output is committed source code | Zero Skmtc runtime in consumer bundles; generated files are reviewed via git |
| Fail closed on bad schema input | Fail open, log `ParseIssue`s, prune dependents via `removeErroredItems` | One bad schema mustn't kill the run; manifest is the canonical record |
| Templates as `.hbs` / `.mustache` files | Templates as template literals inside TypeScript classes | Type safety on interpolated values; full IDE refactoring |
| Cache between runs for speed | Each generate is from cold; spawn a fresh Worker per run | Determinism > marginal speed; no state leaks between runs |
| Make `OasSchema` a base class with subclasses | Keep it as a discriminated union of sibling classes | TS narrowing via `.isRef()` and `.type` discriminator beats runtime polymorphism |
| Use raw strings as identifier names | Use `createVariable(name)` or `createType(name)` from the lang package | The identifier's `kind` drives declaration keywords and import forms in the language layer |
| Use `as` casts to satisfy types | Use type guards or runtime checks | `as` is reserved for tests; production code narrows |
| Long `if`/`else if` chains for 3+ branches | Use `switch` with exhaustive `never` default | Codebase convention; gets compiler help on missed cases |
| Use `process.env.X` | Use `Deno.env.get('X')` | Deno codebase; engine runs in Deno workers |
| Concatenate strings to build output | Template-literal interpolation with `${...}` | Composes with any `Stringable`; preserves Snippet recursion |
| Add defensive `if (!already-registered)` around `register` calls | Just call `register` | Already idempotent via Set / Map semantics |
| Mutate `this` inside `toString()` | Set state in the constructor; `toString()` must be pure | May be called multiple times (previews, integrity checks) |
| Read another generator's rendered source | Coordinate by *identifier name*, not source text | Use `insert({ projection: Other, operation }).toName()` |
| Return content from `transform({ context, operation })` | Use `insert({ projection, operation })` or `register({ definitions, ... })` | `transform` returns `void` — the engine ignores any return; output flows through registration only |
| Write `import` statements inside template literals | Register imports via `this.register({ imports })` (own file) or `this.registerInto(path, { imports })` (cross-file) | Bypasses dedup; lands inside file body not header |
| Declare the language via a `lang` config field (entry, base, or snippet) | Import your factories and snippet base from the lang package (`toTsModelProjectionBase` / `TsSnippet` from `@skmtc/lang-typescript`) — the import graph declares the language; entries carry no `lang` | Language enters the class hierarchy at the lang snippet base; Drivers read it off the projection class's inherited static |
| Thread an `acc` accumulator through `transform` | Transforms return `void`. Insert one shared definition, and add to its value: `context.insert({ projection, params }).toValue()`. Use an Index (`toTsIndexBase`) when each part has a name of its own, and a projection with params (`toTsParamsProjectionBase`) when it has none | The engine passes no accumulator. `insert` builds the shared definition once and gives the same one to each later call |
| Give a Projection ad-hoc constructor args | Declare an options type on the base factory and pass `options` on the insert; the Driver delivers it to the identity statics and the constructor, and the instance stores it as `this.options` | Options ride the insert call, so they are typed by the peer, part of the cache identity (fold them into `toIdentifierName`), and reach every construction path — re-resolve everything else inside the constructor |
| Add a `BaseSchema` class to share schema behavior | Schema variants are sibling classes, not subclasses | Duck-typed `.isRef()` + discriminator narrowing is intentional |
| Use `Deno.writeFileSync` from a generator constructor | Use `register({ definitions, ... })` | Direct writes bypass `context.#files`; invisible to coordination and persistence |
| Mock a database in tests | Use real Supabase / real DB | Project convention — mocked tests previously masked production bugs |
| Hardcode generator-internal identifier names | Derive from the operation or the model's `ref` via `toIdentifierName` | Hardcodes break the `(name, exportPath)` cache-key uniqueness |
| Suggest "make generation order deterministic" | It already is; coordinate via `insert` | Order is structurally irrelevant; deterministic by construction |
| Add `@override` decorators or runtime type checks | Use TypeScript's structural typing + discriminated unions | Runtime overhead unnecessary; types catch this at compile time |
| Reach into `OasOperation` properties directly without `.resolve()` | Call `.resolve()` unconditionally — it is identity (`return this`) on every concrete schema variant | The common parameter type is `OasSchema \| OasRef<'schema'>`; resolution is lazy. Guarding it (`schema.isRef() ? schema.resolve() : schema`) is redundant; reserve `.isRef()` for genuine branching (`refName`) |
| Look up a peer's emitted name with `Producer.toIdentifierName(...)` | Call `insert({ projection: Producer, operation }).toName()` instead | Static lookup returns the name but skips four framework side effects: Definition registration, cross-File import registration, insertion order, and refactor re-resolution. The static call's emitted reference can fail to resolve at consumer compile time, fail to import at consumer compile time, hit TDZ at consumer runtime, or stop following a producer rename — none of those failures appear at the generator's typecheck. See [cross-generator-coordination § Why call `insert`](concepts/cross-generator-coordination.md#why-call-insert-instead-of-producertoidentifiernameop) |
| Make a file-scope export by calling `defineAndRegister` with a Snippet value | Make it a Projection and `insert` it. When it has no operation and no model, make it a projection with params (`toTsParamsProjectionBase`) | A `defineAndRegister`'d Snippet is keyed by the caller-chosen name string, not by `(Producer.toIdentifierName(...), Producer.toExportPath(...))`. Other generators cannot reach it via `insert` (no class to pass); the identifier name lives at the caller, so a rename changes two sites instead of one |
| Return a duck-typed `{ toString: () => '...' }` from a helper function in a render path | Make it a `SnippetBase` descendant class | The duck-typed object has no `context` (so `register({ imports, destinationPath })` is unavailable), no `generatorKey` (invisible to `affirmDefinition`), and isn't `instanceof SnippetBase` (rejected by generic code over the family) |
| Expose a sole-caller-hardcoded value as a Snippet constructor parameter | Inline it in the Snippet's `toString()` template | Each parameter that all callers pass identically still adds call-site verbosity, typing surface, and an invitation for a mismatched-value bug — for zero gain |
| Use casual codegen verbs like *emit*, *dispatch*, *dispatcher*, *stitch* | Name the Skmtc primitive: `register`, `insert`, `defineAndRegister`, `findDefinition` | These words map to no exported surface in `@skmtc/core`. Using them in code or prose fabricates a mental model that doesn't connect to the API. See [glossary § Skmtc vocabulary](reference/glossary.md#skmtc-vocabulary--load-bearing-terms) |

Full discussion: [`explanation/design-philosophy.md`](explanation/design-philosophy.md). Code-level failure modes for these violations: see **Anti-patterns** below.

---

## Verification protocol

Before stating any architectural claim from this document, verify against the cited code:

1. **Read the cited file** at the line range given.
2. **Verify against implementation**, not docstrings or comments. Docstrings can drift; code is canonical.
3. **If cited code has moved**, search for the named symbol. Update mental model to the new location.
4. **If you cannot find the cited symbol**, treat the claim as potentially stale and flag uncertainty.

### Specific traps

| Trap | Reality | Verify against |
|---|---|---|
| "Render runs Prettier" | It doesn't — no formatter in the pipeline | `grep -r prettier core/` returns zero hits |
| "OasSchema has a base class" | It's a union type | `core/oas/schema/Schema.ts` |
| "`insert` always integrity-checks" | The `schema` form does not: it reuses the definition that has the `name` in the file | `GenerateContext.ts` (`#insertSchema`) |
| "anyOf/oneOf discard sibling properties when length 1" | They don't — `collapseSingleMember` merges the wrapper's siblings into the member (`{ ...value, ...member }`); only a bare `$ref` member drops them (3.0 ref semantics) | `core/parse/v3-1/schema/toSchemasV3.ts` (`collapseSingleMember`) |
| "Generators can run in any order safely" | True for the Driver paths. Not for two different schemas that the `schema` form of `insert` gives one `name` in one file: the first one wins | `GenerateContext.ts` (`#insertSchema`) |
| "The worker is reused across runs" | One-shot per run; `terminate()` after each | `cli/lib/generate-worker.ts:75` |
| "Workers can make network requests" | `net: false` by default | `cli/lib/generate-worker.ts:75` |

**If you find a discrepancy between this document and the code, the code is canonical.** Flag the drift in your response so the docs can be updated.

---

## What Skmtc is

A code generator. Input: an OpenAPI document. Output: a tree of source files (TypeScript types, Zod schemas, React hooks, MSW mocks, forms, server routes) determined by installed generators. Generated files are idiomatic source code committed to the consumer's repo. The lang package of each generator sets its language (see fact 6). [reference/languages.md](reference/languages.md) lists the languages.

Engine = `@skmtc/core`. CLI = `@skmtc/cli`. Stock generators = `@skmtc/gen-*`.

## What Skmtc is NOT

- **Not a runtime library.** Build-time only.
- **Not a templating engine.** Template literals inside TS classes, not Mustache/Handlebars/EJS files.
- **Not a plugin framework with a registry.** Generators are JSR packages or local TS files listed in `deno.json#imports`.
- **Not configurable like most codegen tools.** Customization model is *clone the source*, not *pass a flag*.
- **Not TypeScript-only.** The engine is language-blind; language enters through lang packages (fact 6). Stock generators write TypeScript and other languages. [reference/languages.md](reference/languages.md) lists each lang package and generator, with its release status.
- **Not always local.** `GenerateArtifacts.generateWithSandboxApi` posts to a remote service; default is local Worker.

---

## The pipeline

### Engine phases (run in Worker)

| Phase | Entry | Input | Output | Mechanism |
|---|---|---|---|---|
| **Parse** | `ParseContext.parse` (`core/context/ParseContext.ts`) | `SkmtcDocumentInput` | `SkmtcParsedDocument` + `ParseIssue[]` | Recursive descent; per-item isolation via `tryParseAt`; cascade pruning via `removeErroredItems` |
| **Generate** | `GenerateContext.toArtifacts` (`core/context/GenerateContext.ts`) | parsed doc + settings + generators | `Map<path, File>` | Two nested loops; Driver-based memoization; recursive constructor calls |
| **Render** | `RenderContext.collate` (`core/context/RenderContext.ts`) | `Map<path, File>` | `{ artifacts, files, manifest }` | Pure serialization; `file.toString()` joins reExports + imports + definitions |

### Orchestration phases (CLI)

| Phase | Location | Action |
|---|---|---|
| **Bootstrap** | `cli/commands/generate-switch.ts` | Load skmtc.config.json; locate schema; build `bundle.js` when its inputs changed (refuses two copies of `@skmtc/core`) |
| **Pre-parse** | `cli/lib/generate-worker.ts:62` | OAS → v3 (clone-safe) |
| **Spawn worker** | `cli/lib/generate-worker.ts:43-51` | `new Worker(bundle, { permissions: {...} })` |
| **Message protocol** | `cli/lib/generate-worker.ts:83-122` | `READY` → `GENERATE` → `RESULT` (+ `ERROR` on throw) |
| **Persist** | `cli/lib/write-generated-files.ts` | Write artifacts under `basePath`; write `manifest.json` |
| **Exit** | `cli/commands/generate-switch.ts:144-152` | Exit 1 if fatal `parseIssue` or `--typecheck` failed |

### Worker boundary

The structured-clone constraint forces this: the host parses OAS and passes it to the worker as plain JSON. The worker re-parses it into `OasDocument`.

---

## The DSL: Projection vs Snippet

Both descend from `SnippetBase` (`core/dsl/SnippetBase.ts`). The differentiator: **does it have a name at file scope?**

| | Projection | Snippet |
|---|---|---|
| Base class | A class built by the lang package's projection-base veneers (`toTsModelProjectionBase`, `toTsOasOperationProjectionBase` from `@skmtc/lang-typescript`) | `TsSnippet` (the lang snippet base) when it registers; `SnippetBase` directly for pure value fragments |
| Static methods required | `id`, `type`, `toIdentifierName`, `toIdentifierType`, `toExportPath` | None |
| Instance has | `settings: ContentSettings` | `context`, optional `generatorKey` / `stackTrail` (attribution), `register()` (from `TsSnippet`, keyless) |
| Wrapped in `Definition` | Yes (by Driver) | No |
| Cached by | `(identifier.name, exportPath)` | Not cached |
| File-level export | Yes (`export const X = ...`) | No (embedded via `${...}`) |
| Reachable by other generators | Yes (via `insert({ projection: MyProjection, operation })`) | No |
| Concrete examples | `ShadcnForm`, `TanstackQuery`, `ZodProjection`, `TsProjection` | `FormFields`, `StringInput`, `SelectInput`, `CustomValue`, `Identifier` |

`Definition` extends `SnippetBase` — it's the wrapper that makes a Projection's value exportable. Drivers create `Definition`s automatically.

See [`concepts/projections-and-snippets.md`](concepts/projections-and-snippets.md).

---

## Cross-generator coordination

**Mechanism:** memoization cache on `context.#files`. Each `File` holds its definitions in its `index`. The cache key is `(identifier.name, exportPath)`. Identifier and exportPath are pure functions of `(operation, enrichments)` computed by static methods on the Projection class. Same inputs → same key → cached value reused.

**The forms of `insert`.** It takes one object. What says which definition it is goes beside `projection`:

| The object | It inserts |
|---|---|
| `{ projection, operation, variant? }` | The definition of an operation |
| `{ projection, ref, variant? }` | The definition of a model |
| `{ projection, webhook, variant? }` | The definition of a webhook |
| `{ projection, params? }` | A projection with params, or an Index |
| `{ projection, schema, name }` | A schema that the generator builds, such as `operation.toParametersObject()` |

Each form returns an `Inserted`, with `toName()`, `toIdentifier()`, `toExportPath()` and `toValue()`. An Index has `insert` too: `index.toValue().insert({ projection: Member, operation, variant })` puts a member into it.

**Code path** (for `ShadcnForm.constructor` calling `this.insert({ projection: TanstackQuery, operation })`):

1. The `insert` of the projection (`core/dsl/toProjectionInsert.ts`) gives its own file as `destinationPath` to `context.insert`.
2. `GenerateContext.insert` (`core/context/GenerateContext.ts`) instantiates `new OasOperationDriver(...)`.
3. Driver computes `settings = context.toOperationContentSettings({ projection, operation, variant, options })`.
4. Driver calls `getDefinition({ identifier, exportPath })` (`OasOperationDriver.ts`):
   - Cache hit + `affirmDefinition` passes: return cached.
   - Cache hit + generatorKey mismatch: throw `"Registered definition mismatch"`.
   - Cache hit + the cached value's `options` differ from the call's: the same throw — the peer's name must fold its options.
   - Miss: `new projection({...})` runs; wrap value in `Definition`; register in target file.
5. Driver stitches an import into the *calling* file if `exportPath !== destinationPath`.

**Cache integrity asymmetry:**

| Path | Integrity check | Same-name from different generator |
|---|---|---|
| `insert` with `operation`, `ref` or `webhook` (Driver) | `affirmDefinition` checks `generatorKey` and `instanceof projection` | Throws loudly |
| `insert` with `params` | The projection class, its generator key and its params | Throws loudly |
| `insert` with `schema` and `name` | Name only | Silent merge |
| Direct `register({ definitions })` | None (the file's Index keeps the first per key) | First wins silently |

---

## Generators: install vs clone

### Install path (JSR-only)

- `skmtc install @skmtc/gen-x <project>` adds JSR specifier to `deno.json#imports`.
- `install` and `clone` also add each generator that an entry declares in `projections` and that the project does not have. They add it as an installed package and put it in `settings.skip`. They never remove an entry from `skip`, and they do not put a generator that you name in it.
- No local source. Customization via enrichments only.
- `generate` still builds a local `bundle.js`, resolving the `jsr:` specifiers.

### Clone path (local source)

- `skmtc clone <project> -g @skmtc/gen-x` copies source into `.skmtc/<project>/gen-x/`. The `-g` flag is repeatable to clone multiple generators in one invocation.
- `deno.json#imports` entry becomes a local path.
- Every `skmtc generate` regenerates `worker.ts`. It runs `deno bundle worker.ts -o bundle.js` when an input changed. Each file of a clone is an input, so edits apply on the next run.
- The generator is now editable TypeScript.

### Customization seams in stock generators

| Seam | Location pattern | Customize by |
|---|---|---|
| Export path | `gen-x/src/base.ts` → `toExportPath` | Edit the template literal (`` `@/types/${name}.generated.ts` ``) |
| Identifier shape | `gen-x/src/base.ts` → `toIdentifierName` | Edit the name-building expression |
| Peer dependency | `gen-x/src/<Main>.ts` top-level imports | Swap the import target |
| Consumer-side component path | `gen-x/src/fields/<X>.ts` register | Change the import key |
| Capability gate | `gen-x/src/mod.ts` → `isSupported` | Change the predicate |
| Enrichment schema | `gen-x/src/enrichments.ts` | Add Valibot fields |

---

## Decision trees

### Should I clone or install a generator?

```
Need to change identifier naming, export paths, peer deps, or output shape?
├── No  → install
└── Yes → clone, then edit src/base.ts or src/<Main>.ts
```

### Should this be a Projection or a Snippet?

```
Need its own name at file scope (export const X = ...)?
├── Yes → Projection (extends a lang projection base, has static toIdentifierName/toIdentifierType/toExportPath)
└── No  → Snippet   (extends TsSnippet — or SnippetBase if it never registers —
                     anonymous, embedded via ${this.x})
```

### Where should generated string content go?

```
Final output text?       → SnippetBase descendant's toString() (template literal with ${...})
Import (own file)?        → this.register({ imports: { module: [names] } })
Import (another file)?    → this.registerInto(destinationPath, { imports }) — or, from a
                            Snippet, this.register({ imports, destinationPath })
Identifier name?          → createVariable(name) or createType(name) (from @skmtc/lang-typescript)
File path?                → toExportPath returns toWorkspacePath(`@/dir/${name}.generated.ts`)
                            '@/' is basePath, always forward slashes
TS fragment not in OAS?   → new CustomValue({ context, value: '...' })
```

### Why is my generator's output empty?

```
1. transform being called?              → Check the manifest
2. isSupported rejecting?               → Check the gate predicate
3. skip/include filters excluding?      → Check .settings/skmtc.config.json
4. transform returning instead of registering?
                                        → Return value is discarded; must use register
5. Schema shape wrong for the gate?     → e.g., gen-shadcn-form needs request body type === 'object'
```

---

## Settings and enrichments

### Top-level shape

```json
{
  "source": "./openapi.json",
  "settings": {
    "basePath": "src/generated",
    "skip": [],
    "include": [],
    "enrichments": { }
  }
}
```

### Enrichment routing

Routing keys are hardcoded per projection-base factory:

- OAS operation generators: `enrichments[generatorId][operation.path][operation.method][variant]`
- Model generators: `enrichments[generatorId][refName][variant]`
- Webhook generators: `enrichments[generatorId][webhookName][method][variant]`
- Run-constant scopes at reserved keys: `enrichments[generatorId]._generator` (one generator) and `enrichments._stack` (every generator). A generator accepts them only when its umbrella declares that scope; `v.undefined()` rejects any value.

The trailing `[variant]` level defaults to `'main'` when the consumer
writes no variants. Whenever any variant is declared, `'main'` MUST be
present (engine throws via `toVariantList` otherwise). See
[`concepts/variants.md`](./concepts/variants.md).

The payload shape beneath the routing keys is declared per-generator via Valibot in `gen-x/src/enrichments.ts`. **To know what keys a generator accepts, read its `enrichments.ts`.**

Misaddressed config never errors: every read goes through `context.readEnrichment`, and after the run the engine reports paths nothing read (`UNCONSUMED_ENRICHMENT`, `UNKNOWN_GENERATOR_ID`) and keys the schema dropped (`UNKNOWN_ENRICHMENT_KEY`, with a suggestion) on `manifest.enrichmentWarnings`. A wrong-typed value fails the run (`RUN_FAILED`, no files written), and the message names each wrong value's place in `settings.enrichments`.

### Skip and include filters

Each accepts two forms:

```json
"skip": [
  "@skmtc/gen-zod",                                           // whole-generator
  { "@skmtc/gen-zod": { "/users": ["post"] } },               // per-operation
  { "@skmtc/gen-zod": ["UserModel"] }                         // per-model
]
```

Order: `isSupported` (capability) → `include` (allow) → `skip` (deny).

---

## Source map

### Engine — `skmtc/deno/core/`

| Concept | Path |
|---|---|
| Top-level transform function | `run/toArtifacts.ts` |
| Parse phase | `context/ParseContext.ts` |
| Generate phase | `context/GenerateContext.ts` |
| Render phase | `context/RenderContext.ts` |
| Core orchestrator | `context/CoreContext.ts` |
| Stack trail (location tracking) | `context/StackTrail.ts` |
| Per-item parse isolation | `context/tryParseAt.ts` |
| Parse issue types | `context/ParseIssue.ts` |
| Settings types | `types/Settings.ts` |
| Manifest types | `types/Manifest.ts` |
| OAS schema routing | `parse/v3-0/schema/toSchemasV3.ts` + `parse/v3-1/schema/toSchemasV3.ts` |
| OAS schema variants | `oas/{object,array,union,intersection,string,integer,number,boolean,unknown}/<Name>.ts` |
| OAS ref class | `oas/ref/Ref.ts` |
| OAS document model | `oas/document/Document.ts` |
| OAS operation model | `oas/operation/Operation.ts` |
| `allOf` merging | `parse/v3-*/_merge-all-of/merge.ts` (one for each OpenAPI version: `v3-0`, `v3-1`, `v3-2`) |

### DSL — `skmtc/deno/core/dsl/`

| Concept | Path |
|---|---|
| SnippetBase root | `SnippetBase.ts` |
| Definition (export wrapper) | `Definition.ts` |
| Identifier | `IdentifierBase.ts` |
| Import base (neutral; concrete `TsImport` lives in `@skmtc/lang-typescript`) | `ImportBase.ts` |
| Re-export base (neutral; concrete `TsReExport` in `@skmtc/lang-typescript`) | `ReExportBase.ts` |
| File containers (neutral; concrete `TsFile` in `@skmtc/lang-typescript`) | `FileBase.ts`, `CodeFileBase.ts` |
| Lang contract (`Lang`, `LangSnippetConstructor`) | `Lang.ts` |
| ContentSettings | `ContentSettings.ts` |
| CustomValue (escape hatch) | `CustomValue.ts` |
| List of items and a separator, for every language | `List.ts` |
| A value that can be absent (`Maybe`, `nothing`) | `Nothing.ts` |
| Params projection-base factory | `toParamsProjectionBase.ts` |
| Index base factory | `toIndexBase.ts` |
| Operation projection-base factory (OAS) | `operation/oas/toOasOperationProjectionBase.ts` |
| Operation driver (OAS) | `operation/oas/OasOperationDriver.ts` |
| Model projection-base factory | `model/toModelProjectionBase.ts` |
| Model driver | `model/ModelDriver.ts` |

### CLI — `skmtc/deno/cli/`

| Concept | Path |
|---|---|
| Entry point | `mod.ts` |
| Per-command implementations | `commands/<name>.tsx` |
| Generate command routing | `commands/generate-switch.ts` |
| Local generate | `lib/generate-local.ts` |
| Worker spawn + protocol | `lib/generate-worker.ts` |
| Worker package | `../worker/mod.ts` |
| Worker.ts template renderer | `lib/to-worker.ts` |
| Bundle implementation | `lib/create-bundle.ts` |
| Agent context dump | `commands/agent-context.ts` |

### Stock generators — `skmtc-generators/gen-*`

Per-generator layout: `gen-x/{deno.json, mod.ts, src/{mod.ts, base.ts, enrichments.ts, <MainProjection>.ts, <Snippet>.ts}}`.

Reference example: `skmtc-generators/gen-shadcn-form/src/`.

---

## Invariants

| # | Invariant | Mechanism | Code |
|---|---|---|---|
| 1 | Identifier and exportPath are pure functions of input | Static methods take `{ operation, enrichments }`; no `this`, no async | `toOasOperationProjectionBase.ts` (factory) |
| 2 | Generate side effects are idempotent | `register({ imports })` uses `Set.add`; `register({ definitions })` first-write-wins | `GenerateContext.register` |
| 3 | Parse never throws to caller | `tryParseAt` wraps every per-item parser | `tryParseAt.ts:72-100` |
| 4 | `OasRef.resolve()` returns a typed-correct target | `resolveOnce` checks `oasType` matches expected | `Ref.ts:198-225` |
| 5 | Render does not modify file content | `renderFile` simply assembles `{ content: file.toString(), ... }` | `core/context/RenderContext.ts` (`renderFile` body) |
| 6 | Cross-generator coordination is order-independent | Cache by `(name, exportPath)`; deterministic identifiers | `OasOperationDriver.ts:133-163` |
| 7 | Worker is sandboxed | Deno permissions: `net: false`, `run: false` | `generate-worker.ts:43-51` |
| 8 | One worker per generate run | `worker.terminate()` after RESULT or ERROR | `generate-worker.ts:75` |
| 9 | OAS converted to v3 before worker | `toDocumentInput` calls `@skmtc/convert` for OAS | `generate-worker.ts:62` |
| 10 | Manifest is canonical run record | `manifest.parseIssues` populated; exit code from issue levels | `generate-local.ts:46-65` |

---

## Anti-patterns

### Pattern-level (generic codegen intuitions that don't apply)

| Anti-pattern | Why it fails |
|---|---|
| Writing strings outside `toString()` | File not in `context.#files`; invisible to coordination and persistence |
| Returning content from `transform()` | `transform` returns `void` — the engine ignores any return value |
| Raw `import` statements in template literals | Import lands in body not header; TS rejects; bypasses dedup |
| Hardcoded identifier names | Breaks cache-key uniqueness |
| Assuming generator order | Order isn't controllable; use `insert` to declare dependencies |
| Suggesting "add a config option" to a stock generator | Customization is via cloning |
| Assuming Prettier formatting | Not in pipeline; off by default in the CLI (`settings.format`) |
| Mutating `this` in `toString()` | May be called multiple times; set state in constructor |
| Reading another generator's `toString()` | Coordination is by *identifier name*, not source text |

### Skmtc-specific (code style and architectural invariants)

| Anti-pattern | Why it fails |
|---|---|
| Using `process.env.X` instead of `Deno.env.get('X')` | Deno codebase |
| Adding a `BaseSchema` class for `OasSchema` | Union is intentional, load-bearing for TS narrowing |
| Wrapping `register` in `if (!already)` | Already idempotent via Set/Map |
| Concatenating strings instead of template-literal interpolation | Loses composability with `Stringable` instances |
| Using `as` casts in production code | Use type guards; `as` is for tests only |
| Long `if/else` chains for 3+ branches | Codebase prefers `switch` with exhaustive `never` default |
| Direct mutation of `context.#files` | Private for a reason; go through `register` |
| Reading `OasSchema` params without `.resolve()` | The common parameter type is `OasSchema \| OasRef<'schema'>` |
| Guarding resolution — `schema.isRef() ? schema.resolve() : schema` | `.resolve()` is identity on concrete schemas; call it unconditionally. `.isRef()` is for branches that genuinely differ |
| Testing a value from the document with `if (x)`, `Boolean(x)`, `x !== undefined` or `x ?? y` | An absent value is `nothing`, and `nothing` is an object: the test compiles and is wrong. Use `map`, `or`, `valueOr` or `isNothing()` |
| `v.optional(schema)` with no default in an enrichment schema, or `enrichments.subject?.x ?? y` | Declare an optional setting with `setting(schema)` from `@skmtc/core/setting`. It arrives as a `Maybe`: `enrichments.subject.map(({ x }) => x).valueOr(y)`. `v.optional(schema, value)` is correct for a default |
| Testing `schema.additionalProperties` for `true`, `false` or `undefined` | Read the field: it is a `Maybe` of the schema of the values. `true` and `{}` mean the same, so give the same output for both. They arrive as an unknown schema, so send the value through the router with no test. `false` reads as `nothing`, as an absent keyword does |
| `?? {}` or `?.` on `schema.properties`, `required`, `content` or `tags` | Core always gives the collection, empty when the document leaves it out |
| A string of target code in a `Maybe`, or a test for the `Maybe` in `toString()` | Build a producer with `map` in the constructor. `toString()` then writes the field |
| Calling `resolve()` without expecting `DanglingRefError` | It throws for a `$ref` that names nothing or a loop of `$ref`s, when `parse.danglingRefs` keeps one; test with `DanglingRefError.is` |

---

## Task cards

Self-contained playbooks. Read only the one you need.

### User task cards

#### Setting up Skmtc in a project

1. Install the CLI. On macOS and Linux, run `curl -fsSL https://skmtc.dev/install | sh`. On Windows, run `irm https://skmtc.dev/install.ps1 | iex` in PowerShell. The installer bootstraps Deno if needed. To pin a version, set `SKMTC_VERSION=<version>` for `sh` (`| SKMTC_VERSION=<version> sh`). In PowerShell, run `$env:SKMTC_VERSION = '<version>'` before the install and `Remove-Item Env:SKMTC_VERSION` after it, because the variable stays set in that window. The script bakes in the required `--unstable-worker-options` flag (`@skmtc/worker` uses Deno's `Worker.deno.permissions` API, which sits behind it); a hand-rolled `deno install` without that flag makes the first `skmtc generate` exit with `Unstable API 'Worker.deno.permissions'`.
2. `skmtc init <project> <basePath>` creates `.skmtc/<project>/` and records `settings.basePath`. `<basePath>` is the folder that the app's `@/` import alias points to. When a tsconfig or a `deno.json` states the alias, leave `<basePath>` out. `init` then uses that folder. With another folder `init` warns, and `skmtc doctor` reports `project-alias/<project>`.
3. `skmtc install @skmtc/gen-typescript @skmtc/gen-zod <project>` to add generators.
4. `skmtc generate <project> <schema> --save` runs the pipeline. `<schema>` is a path or a URL. `--save` writes it as the top-level `source` of `.skmtc/<project>/.settings/skmtc.config.json`.
5. Later runs are `skmtc generate <project>`.

#### Adding a generator to an existing project

1. `skmtc install @skmtc/gen-<name> <project>` adds the JSR specifier to `deno.json`.
2. Install builds the bundle again for every project, with or without cloned generators.
3. `skmtc generate <project>`.

#### Configuring enrichments

1. Read `.skmtc/<project>/.settings/config.schema.json` to know the accepted shape. It has the settings of each generator of the stack as JSON Schema. It also has the operations and models that each generator takes. `skmtc generate` keeps it up to date. Its source is the generator's `gen-x/src/enrichments.ts`.
2. Open `.skmtc/<project>/.settings/skmtc.config.json`.
3. Add under `settings.enrichments[generatorId][...routingKeys][variant]` — routing keys depend on factory: `[path][method]` for OAS ops, `[refName]` for models. The trailing `variant` level defaults to `'main'`; declare extra variants to get N artifacts per item from a variants-aware generator.
4. `skmtc generate <project>` (no rebundle needed).
5. If the value does not land, read `manifest.enrichmentWarnings` — a typo'd routing key or leaf key is reported there with a suggestion.

#### Pinning a schema source

1. `skmtc generate <project> ./path/to/openapi.json --save` writes `source: "./path/to/openapi.json"` at the top level of `.skmtc/<project>/.settings/skmtc.config.json`. You can also edit the file.
2. `skmtc generate <project>` (no schema argument) uses the pinned source.

#### Including or excluding operations

1. Edit `.skmtc/<project>/.settings/skmtc.config.json`.
2. Per-operation: `settings.include = [{ "@skmtc/gen-x": { "/users": ["post"] } }]`.
3. Order: `isSupported` → `include` → `skip`. Empty `include: []` means no filter.

#### Debugging a failing generation

1. Re-run with `--json`: `skmtc generate <project> --json`.
2. Inspect `parseIssues` — `level: 'error'` causes exit 1, unless the issue has `leftOut: true` (an operation that no generator takes).
3. Per-operation results in manifest: `'success' | 'notSupported' | 'skipped' | 'error'`.
4. No output for an operation: check `isSupported`, `skip`/`include`, schema shape.
5. Wrong output: bug is in the generator; clone for inspection.
6. Module not found: stock generators render consumer-side import paths; either implement those modules or clone the generator.

#### Updating a schema and regenerating

1. Update the schema source.
2. `skmtc generate <project>`. Files overwritten.
3. Files no longer produced are *not* auto-deleted — clean manually or run before generating.

#### Using Skmtc in CI

1. Pin Deno version.
2. Install CLI in CI: `curl -fsSL https://skmtc.dev/install | SKMTC_VERSION=<version> sh` — the pin keeps runs reproducible. On a Windows runner, run `$env:SKMTC_VERSION = '<version>'; irm https://skmtc.dev/install.ps1 | iex` in PowerShell. With `CI` set, the installer does not change `PATH`. For the same step, run `$env:Path = "$HOME\.deno\bin;$env:Path"`. For later steps on GitHub Actions, run `"$HOME\.deno\bin" >> $env:GITHUB_PATH` in a `pwsh` step.
3. `skmtc generate <project> --no-input --json --typecheck` (builds the bundle first). On Windows, leave out `--typecheck` and run `tsc` yourself: it can report a pass when it checked nothing (skmtc/skmtc#353).
4. Archive `manifest.json` as a CI artifact.

### Author task cards

#### Adding a new field type to gen-shadcn-form

**Prerequisite:** `skmtc clone <project> -g @skmtc/gen-shadcn-form`.

1. Create `.skmtc/<project>/gen-shadcn-form/src/fields/MyInput.ts` mirroring `StringInput.ts`.
2. Edit `src/schemaToField.ts`. Add a branch returning `MyInput`.
3. Implement consumer-side `MyField` component.
4. `skmtc generate <project> --watch` for live rebundle + regenerate.

#### Customizing export paths

**Prerequisite:** Generator must be cloned.

1. Open `.skmtc/<project>/<gen-name>/src/base.ts`.
2. Find `toExportPath`. Edit path components.
3. `skmtc generate <project>` (rebuilds the bundle from the edited source).

#### Swapping the HTTP layer in gen-shadcn-form

**Prerequisite:** Both `gen-shadcn-form` and target HTTP generator installed/cloned.

1. Clone `gen-shadcn-form` if not already.
2. Edit the `TanstackQuery` import at the top of `src/ShadcnForm.ts` — change the import target.
3. `skmtc generate <project>`.

#### Authoring a new generator

1. `skmtc create <project> <gen-name> operation` (or `model`).
2. Implement `isSupported({ operation })` in `src/mod.ts`.
3. Implement Projection constructor and `toString()`.
4. Decompose into Snippet classes as needed.
5. `skmtc generate <project> --watch` to iterate.

#### Adding enrichment options to a generator

**Prerequisite:** Generator must be cloned.

1. Edit `gen-x/src/enrichments.ts`. Add fields to the Valibot schema. Wrap each field that a consumer can leave out in `setting(schema)`, from `@skmtc/core/setting`.
2. Consume the enrichments in the Projection constructor via `this.settings.enrichments`. A `setting` is a `Maybe`: read it with `map` and `valueOr`.
3. Document the new keys for users.
4. `skmtc generate <project>` (rebuilds the bundle, then regenerates).

#### Fixing a same-name collision error

Two **models** with one name do not fail by default: `settings.generate.deduplicate: increment` gives the second one a counter (`AuditLog2`) and a `DUPLICATE_NAME` warning in `manifest.parseIssues`. To choose the names, change `toIdentifierName` in a clone or use the generator's name enrichment. Two **operations** with one name get a counter in the same way. Webhooks, and models and operations with `deduplicate: none`, still throw.

If you see `Registered definition mismatch: 'X' in file 'Y'`:

1. Two generators are producing the same identifier at the same exportPath.
2. Read the two `generatorKey` values from the error.
3. **Both stock:** clone one and change `toIdentifierName`.
4. **One yours:** make `toIdentifierName` more specific (verb prefix, kind suffix, etc.).

#### Debugging a generator producing wrong output

1. Check the `insert` calls — right Projection instantiated?
2. Check schema reads — `operation.toRequestBodySchema`, `operation.toSuccessSchema`, `schema.resolve()`.
3. Check template literal interpolation — `${this.x}` calls `x.toString()`.
4. Check constructor side effects — `register()` must be in constructor, not `toString()`.

### Shared task cards

#### Inspecting project state for an AI agent

`skmtc agent-context --json` prints one JSON object:
- Each command, with its arguments and flags
- Each project: its `basePath`, its schema source and its generators
- Each deprecated config name a project uses
- The topics of the guide that the CLI carries

Use this as the first read when an agent enters a Skmtc project cold. Then
read the guide topic for the job with `skmtc guide <topic>`.

---

## Glossary

- **Producer** — the collective term for Projection | Snippet: the unit of generation work a generator converts each IR object into. Every producer creates its own dependencies during construction (the generation model, point 6).
- **Projection** — a named, file-level generated artifact. Extends a class built by the lang package's `to*ProjectionBase` veneers. Wrapped in `Definition`. Cached by `(name, exportPath)`.
- **Snippet** — an anonymous, embeddable generated fragment. Extends `SnippetBase`. Embedded via `${...}`.
- **Definition** — the `export const X = VALUE` wrapper around a Projection's value. Created by Drivers.
- **Driver** — the orchestrator for inserting a Projection: settings → cache check → instantiate → register.
- **Identifier** — neutral naming data: a name + opaque per-language `kind` (TypeScript's vocabulary: `'variable'` → `const`, `'type'` → `type`) + `exported` + opaque `typeName`. Created via the lang package's `createVariable` / `createType` factories.
- **ContentSettings** — `{ identifier, exportPath, enrichments, variant }`. Computed by Drivers from the Projection's static methods.
- **Enrichment** — user-supplied config attached to a generator, declared per-generator via Valibot in `enrichments.ts`.
- **Generator** — a JSR package (or local TypeScript directory) with an Entry as its default export.
- **Entry** — the object that represents a generator to core: its id, the subjects it takes, its enrichment schema and `transform`. A generator has one.
- **Projection base** — the foundation of Projections in a generator: their names, kinds, files, and enrichment and option types. A generator can have many.
- **Worker** — the sandboxed Deno Worker thread that runs the engine.
- **Bundle** — `bundle.js` produced by `deno bundle worker.ts -o bundle.js`.
- **Manifest** — `manifest.json` written after each generate run.
- **StackTrail** — the location-tracking accumulator threaded through parse and generate.
- **Stringable** — anything with a `toString()` method; the common interface for DSL composition.
- **clone-to-customize** — the design philosophy: stock generators are opinionated; non-default behavior comes from editing cloned source.

### Avoid: words that map to no Skmtc surface

In text about Skmtc, do not use these generic-codegen verbs. Each sounds like a Skmtc primitive but maps to no exported surface in `@skmtc/core`; name the actual method or class instead.

| Don't write | Write instead (context-dependent) |
|---|---|
| **emit** / **emission** / **emitted** | `register` / Definition registration / `insert` call / rendered output |
| **dispatch** (as a Skmtc verb) | `insert` — name the method |
| **dispatcher** (referring to the engine loop) | `GenerateContext`'s iteration over `(generator × item)` pairs — name the actual class and what it iterates |
| **dispatch on `.type`** (TypeScript discriminator usage) | switch on `.type` / narrow on `.type` |
| **field-type dispatch** (referring to `schemaToField`-style code) | field-type routing |
| **stitch** / **stitched** / **stitching** (referring to import wiring) | `register({ imports, destinationPath })` — name the actual call |
| **weave** / **graft** / **thread** (any cross-File composition) | `insert` — name the call and what it side-effects |

The mechanical reason: when a reader sees "the dispatcher emits a Definition," no clause of that sentence maps to an entry point in the code. When they see "`GenerateContext` iterates and a generator's `transform` calls `context.insert`, which constructs an `OasOperationDriver` that registers a `Definition`," every noun and verb is greppable.
