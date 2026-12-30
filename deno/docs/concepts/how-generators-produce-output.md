# How generators produce output

> Two facts that flip the default mental model from other codegen
> tools: `transform` is a fire-and-forget hook (its return value
> does not produce artifacts), and Projection classes are
> instantiated *on demand* by `insert` calls (writing a Projection
> class does not, by itself, cause it to run). Output is produced by
> side-effect through `context.register` and `context.insert`.

The whole mechanism in one page:
[Definitions and files](definitions-and-files.md). This page deepens
its producer side.

If you have written generators for other tools (orval,
openapi-generator, kubb), you probably expect this. The engine
walks the schema and calls your transform for each item. Then it
writes to disk what your transform returns.
Maybe with templates as the rendering step. Skmtc works
differently in two specific ways that, if missed, lead to silent
no-output bugs no error message will ever explain.

## The one-line definition

`GenerateContext.toArtifacts` walks `(generator × item × variant)`
and calls `entry.transform({ context, operation | webhook | ref,
variant })` on each. **`transform` returns `void` — the engine does
nothing with a return value.** All artifact production happens through
side effects on `context` — `register` and `insert`. The engine
constructs a Projection only when an `insert` call asks for it;
a Projection that nobody asks for is never constructed.

## What `GenerateContext.toArtifacts` actually does

`GenerateContext.toArtifacts` (`core/context/GenerateContext.ts`)
iterates the configured generators: the model generators first, then
the operation generators, then the webhook generators. Generators of one
kind run in the order of the config. For each one, it
routes by `type` to one loop, `#runSubjects`, with the items of that
kind:

- `oasOperation` — over `oasDocument.operations`
- `webhook` — over `oasDocument.webhooks`
- `model` — over schema refNames

Each item is a subject (`core/context/Subject.ts`). A subject holds
what is different for its kind. That is its place in the trail, the
location of its enrichments and the filter that names it. It also
holds how the loop calls the entry with it. The
loop is a nested `forEach` — over subjects, then over each subject's
variants — that calls `transform` per `(subject, variant)`:

```ts
// core/context/GenerateContext.ts (#runSubjects, simplified)
subjects.forEach(subject => {
  stackTrail.trace(subject.trail, subjectTrail => {
    const enrichments = this.readEnrichment([entry.id, ...subject.enrichmentPath])
    const variants = toVariantList({ opEnrichments: enrichments, generatorId: entry.id, operationLabel: subject.label })
    variants.forEach(variant => {
      subjectTrail.trace(['variant', variant], st => {
        try {
          if (!subject.isSupported({ entry, context: this, variant })) {
            this.#captureSubjectResult('notSupported', st)
            return
          }
          if (filteredByInclude || filteredBySkip) {
            this.#captureSubjectResult('skipped', st)
            return
          }
          subject.transform({ entry, context: this, variant })
          // ... preview hook
          this.#captureSubjectResult('success', st)
        } catch (error) {
          this.#failItem(error, st)
        }
      })
    })
  })
})
```

Notice what is **not** here:

- The iteration never constructs a Projection. There is no
  `new SomeProjection(...)` anywhere in this loop.
- The iteration does not look at what `transform` returned. `transform`
  is typed to return `void`; the loop captures only a per-item
  *result status* (`'success'` / `'skipped'` / …), never a value.

Output is whatever `transform` did to `context` during its
execution. If `transform` didn't call `register` or `insert`,
nothing is produced. The item is still marked `'success'` in the
manifest — successful execution, no artifact.

## Why `transform` returns nothing

`transform` is typed `(...) => void`. If you have written generators
for map/fold-shaped tools, the instinct is to *return* your output and
let the engine write it — here, nothing you `return` reaches the
output. Everything a generator produces, it produces by calling
`register` / `insert` on `context`. Cross-item state, if a generator
needs it, lives on the generator's own module scope or on `context`.

## Where output actually comes from

Two channels on `GenerateContext`, both called via side effect:

### `context.register({ destinationPath, imports?, definitions?, reExports? })`

The lowest-level registration API
(`core/context/GenerateContext.ts`). Takes pure data
(`imports: ImportBase[]`, `reExports: ReExportBase[]`,
`definitions`) and mutates the file at `destinationPath` — which
must already exist; `register` never creates files and throws on a
miss (callers pre-create through their language, e.g. the
lang-typescript register function):

- `definitions` are added via the file's `addDefinition`
  (first-write-wins per declaration slot)
- `imports` are merged via the file's `addImports` (per-module merge)
- `reExports` are merged via the file's `addReExports`

A generator that needs full control can build a `Definition`
itself and register it directly. Stock generators rarely do this
for primary artifacts — they go through the projection-base
wrappers — but they often register raw `imports` for peer
dependencies.

### `context.insert({ projection, … })`

The cross-generator coordination API. It takes one object. What says
which definition you want goes beside the projection:

- `operation` — an operation.
- `ref` — a model. An `OasRef` fits, and so does the `ref` that a model
  entry gets.
- `webhook` — a webhook.
- `params`, or nothing — a projection with params, or an
  [Index](projections-and-snippets.md#an-index-and-its-members).
- `schema`, `name` and `destinationPath` — a schema that the generator
  builds itself.

The first three forms also take `destinationPath?`, `noExport?`,
`variant?` and `options`. `options` is the peer's caller options:
required when the peer declares an options type, refused when it does
not.

For an operation, a model and a webhook, `insert` delegates to a Driver
class (`OasOperationDriver`, `ModelDriver`, `WebhookDriver`)
that:

1. Computes `settings = { identifier, exportPath, enrichments }`.
   Core parses the enrichments with the schema of the generator's
   entry. The identifier and the path come from the Projection's
   static `toIdentifierName` / `toIdentifierType` / `toExportPath`
   methods. `toIdentifierName` and `toExportPath` receive the
   enrichments, and the call's `variant` and `options`.
2. Looks up `(identifier.name, exportPath)` in the file's Index, the
   cache.
3. **On cache miss:** calls `new MyProjection(...)`. The constructor
   gets `context`, the subject, `settings` and `options`. A model
   projection also gets `destinationPath`. The Driver then wraps the
   value in a `Definition`, and registers it.
4. **On cache hit:** runs `affirmDefinition` integrity check
   (matches `generatorKey`, `value instanceof projection`); returns
   the cached `Definition`.
5. Stitches an import into `destinationPath` if it differs from
   `settings.exportPath`.

Each form returns an `Inserted`. The calling generator typically uses
`inserted.toName()` to splice the peer's identifier name into its own
template. `toValue()` gives the value, such as an Index to insert into.

#### A schema that the generator builds

`context.insert({ projection, schema, name, destinationPath })` is for a
schema that is not in the document, such as
`operation.toParametersObject()`. It has no ref, so the caller gives the
name and the file. The engine builds the value with the projection's
`schemaToValueFn`, and registers a `Definition` with that name
(`core/context/GenerateContext.ts`).

The schema of a body or of a response is always a ref. Insert it with
`ref`: `operation.toRequestBodySchema()` and
`operation.toSuccessSchema()` give a `Maybe` of that ref.

#### `insert` of a projection

A model, operation or webhook projection has `this.insert(...)`, with the
same forms. It always uses the file of the projection, so you do not pass
`destinationPath`.

A projection from the params base has no `insert`: call
`this.context.insert` with a `destinationPath`. The `insert` of an Index
is different: it puts the definition into the Index.

## Projections are pull-based

The Projection class **does nothing on its own**. Defining
`export class MyProjection extends MyBase ...` in `mod.ts`
(where `MyBase = toTsOasOperationProjectionBase({...})` is the
factory-built base from `base.ts`) makes the class available; it
does not register the class with the engine or arrange for it to
be called.

The only thing the engine calls is `transform`. If `transform`
doesn't ask for the Projection, the constructor never runs:

```ts
// In your generator's mod.ts
export default toOasOperationEntry({
  id: '@my/gen-thing',
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  transform: ({ context, operation, variant }) => {
    // This call is what causes MyProjection's constructor to fire.
    // Without it, MyProjection is a class that the engine never instantiates.
    context.insert({
      projection: MyProjection,
      operation
    })
  }
})
```

The same Projection class can be instantiated from multiple
directions:

- Your own `transform` calls `context.insert({ projection: MyProjection, operation })`.
- A *peer* generator's `transform` calls `context.insert({ projection: MyProjection, operation })`
  because it needs your output (cross-generator coordination).
- Another Projection's constructor calls `this.insert({ projection: MyProjection, operation })`
  recursively.

Whichever call is *first* hits the cache miss and triggers the
constructor. Subsequent callers hit the cache and reuse the result.
The `(identifier.name, exportPath)` cache key is what makes this
order-independent — see [cross-generator-coordination.md](cross-generator-coordination.md).

## Silent failure modes

These are the most common authoring mistakes. None produces an
error message; you have to *know* to check.

### "I wrote a Projection, generation succeeded, no file appeared"

The `transform` didn't call `insert`. The Projection class is
defined; the engine has no reason to construct it. Add the `insert`
call in `transform`.

The manifest will show `'success'` for the item (transform
executed without throwing) and an empty (or missing) entry for the
expected file in `files`. If you see "success but no output," this
is almost always the cause.

### "I returned the Definition from transform and got no output"

```ts
transform: ({ context, operation, variant }) => {
  return new TsDefinition({ ... })  // ← discarded
}
```

`transform` returns `void`; the return value is ignored, not used for
output. Replace with `register({ definitions: [...], destinationPath: ... })`
or `insert(...)`.

### "Imports show up in the file body, not at the top"

```ts
override toString(): string {
  return `
    import { z } from 'zod'      // ← lands in the body
    export const ${name} = ${value}
  `
}
```

Imports written inline in a template literal end up in the file
body, after the imports header that `File.toString()` produces.
They also bypass the dedup pass on `currentFile.imports` so the
same import can repeat. The fix is to register the imports in the
constructor: `this.register({ imports })` in a projection, or
`this.register({ imports, destinationPath })` in a snippet. Outside a
class, call the language package's `register(context, { imports,
destinationPath })`.

### "Definition appears twice in the same file"

Probably a non-pure `toIdentifierName` or `toExportPath` — same input
producing different output across calls. The cache splits into two
entries. A model call with no projection options cannot cause this: it
keeps its first name and export path for the run. See
[cross-generator-coordination.md](cross-generator-coordination.md#identifier-and-exportpath-are-pure-functions).

### "`Registered definition mismatch`"

A Driver hit the cache, looked up `(identifier.name, exportPath)`,
found a Definition whose `generatorKey` doesn't match what the
current `insert` call computed. Two different generators landed
on the same `(name, exportPath)` pair. Either rename one or change
its export path so the keys differ. See
`core/dsl/model/ModelDriver.ts` for the check.

Two models or two operations with one name do not get this error by
default. The second one gets a counter (`AuditLog2`) and a
`DUPLICATE_NAME` warning. See
[`settings.generate`](../reference/settings/client-json-schema.md#settingsgenerate-optional).

## Related invariants

### `toString()` must be pure

`Definition.toString()` is called multiple times — at least once
for the final serialization, plus during preview/integrity hooks. Generators
that mutate `this` inside `toString()` get inconsistent output.
Set state in the constructor; `toString()` should be a pure
function of `this` at the time it's called.

If you find yourself wanting to compute something in `toString()`,
either compute it in the constructor and store it on `this`, or
compute it in a getter that's referentially transparent for the
lifetime of the instance.

### `register({ imports })` is the only legitimate way to add imports

Why the API channel exists at all when template literals can write
`import` statements: `currentFile.imports` is a
`Map<module, Set<name>>`. Registration mutates the Set, which:

- Dedupes automatically across multiple calls.
- Renders into a single import statement per module at file
  serialization time.
- Cooperates with `verbatimModuleSyntax`-aware rendering through
  the `Identifier`'s entity-type tag.

None of that happens for imports written inline in a template. The
inline version *looks* like it works (the output file has the
import line) but the line ends up in the body, not deduped, and
not entity-type-aware.

### `transform` runs once per item; the Projection constructor runs once per cache key

The `toArtifacts` loop is per-item. The Projection's constructor
is per-cache-key. If two iterations of `transform` ask for the
same `(identifier.name, exportPath)` Projection, the constructor
runs once. If three peer generators all ask for the same
Projection, the constructor runs once. The relationship between
how many `transform` calls happen and how many constructor calls
happen is mediated by the cache.

## Common questions

### How does the engine know which generators to run?

The `toGeneratorConfigMap` argument to `toArtifacts` returns a
`Record<string, GeneratorEntry>`. `toArtifacts` iterates
`Object.values(map)`. Each Entry has a `type` field
(`'oasOperation' | 'webhook' | 'model'`) and `toArtifacts`
routes by that.

A generator's `mod.ts` exports an Entry made by
`toOasOperationEntry`, `toWebhookEntry`, or `toModelEntry`.
The exported Entry is what populates the map.

### Can I produce output without a Projection?

Yes. A generator whose `transform` calls the language package's
`register(context, { definitions: [new TsDefinition({...})],
destinationPath })` produces output without ever defining a Projection
class. Projections give you (a) cross-generator coordination via the
`(name, exportPath)` cache and (b) the `insert` convenience for
peers. If you need neither, that
function is enough.

### What if I throw from `transform`?

`toArtifacts` catches it (`GenerateContext.ts`), logs to
`logger.error`, and marks the item `'error'` in the manifest
results. The other items still run, so the run reports every
failure. When every generator has run, any error fails the run
with a `RUN_FAILED` issue, and the run writes no files.

### What if I throw from a Projection's constructor?

The throw goes from the `new MyProjection(...)` call
in the Driver, up through `insert`,
to the `transform` that called it. The try/catch of
`toArtifacts` catches it. Same outcome: `toArtifacts` marks
the item `'error'`, the other items still run, and then the run fails.

### What's the order of operations within one `transform` call?

```
transform({ context, operation, variant }) {
  context.insert({ projection: MyProjection, operation })
    └─ Driver computes settings (calls projection.toIdentifierName, toExportPath)
       └─ Cache lookup on (name, exportPath)
          └─ MISS: new MyProjection({ context, operation, settings, options })
             └─ Projection constructor runs; may call register({ imports })
                and insert for its own dependencies
             └─ Projection's value is wrapped in Definition
             └─ context.register({ definitions: [definition], destinationPath: exportPath })
          └─ HIT: affirmDefinition integrity check, return cached
       └─ If destinationPath !== exportPath, stitch an import into destinationPath
    └─ Returns Inserted<V, EnrichmentType>
  // nothing returned — output was produced by the insert side effect
}
```

The Projection's constructor is where most of the "real work"
happens — it produces the value (the `Definition.value`) and
registers its own dependencies (peer Projections, peer imports).

### Does `transform` need to be synchronous?

Yes. `toArtifacts`'s generate loop is synchronous. Generators that
need async work (e.g., HTTP enrichment fetches) must complete
before the Generate phase — typically by pre-computing enrichments
at config time. The Worker boundary is also synchronous-message;
no top-level await of network calls from `transform`.

### Why is `toArtifacts` push-and-discard rather than push-and-collect?

Side effects on `context` accumulate into a single file map. A
collect-and-merge approach would require `transform` to return
*structured* output (something the engine could fold into the file
map), which means the engine would have to know about file paths,
import dedup, the projection cache, and the type-system. Side
effects through the API channels keep that knowledge in `context`
and let `transform` stay shaped however the generator author
wants.

## Further reading

- [Composing output with Stringable](stringable-composition.md) —
  how the values registered here compose into rendered output
- [Files, deduplication, and integrity](files-and-dedup.md) — what
  `register` mutates, the dedup rules for the three file maps,
  and the `generatorKey` integrity check that surfaces
  "Registered definition mismatch"
- [The type system](the-type-system.md) — the
  `schemaToValueFn` contract that `insert` invokes for a schema that
  the generator builds
- [Cross-generator coordination](cross-generator-coordination.md)
  — how the `(name, exportPath)` cache makes generator order
  irrelevant
- [Projections and Snippets](projections-and-snippets.md) — the
  two-level DSL: file-scoped artifacts vs embedded fragments
- [The three phases](the-three-phases.md) — where the Generate
  phase sits in the pipeline
- [Error handling philosophy](../explanation/error-handling-philosophy.md) — how
  per-item throws become manifest entries, not crashes
- [The manifest](the-manifest.md) — where `toArtifacts`'s per-item
  `results` and the generators' `previews` / `mappings` land for
  tooling
- [Recipe: composing multi-generator stacks](../authoring/recipes/composing-multi-generator-stacks.md)
  — the pattern walked end-to-end via `gen-shadcn-form` and
  `gen-shadcn-table`
- [API: GenerateContext](../reference/api/generate-context.md) —
  full method signatures for `register` and `insert`
- [API: Projection bases](../reference/api/projection-bases.md) —
  the factory pattern for the Projection base classes
