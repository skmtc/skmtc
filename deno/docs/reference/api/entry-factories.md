# Entry factories

> An Entry is the object that represents a generator to core.
> `toOasOperationEntry` and `toModelEntry` make it from a config
> object. The `type` of the Entry says which subjects core gives to
> the generator: operations or models.

An Entry holds what core must know about the generator as a whole:

- which generator it is (`id`);
- which subjects the generator takes (`type`, `isSupported`);
- which settings a consumer can give it (`toEnrichmentSchema`);
- what to do with each subject (`transform`).

A generator has one Entry. The names, kinds and files of its
definitions are in its [projection bases](projection-bases.md), and it
can have many of those.

A generator's `src/mod.ts` calls one of these factories and exports
the result as the package default. The pipeline iterates over the
exported entry. For each operation or schema component (model) it
visits, the dispatcher calls the entry's `transform` callback. A
variants-aware generator gets one call for each variant.

Output is produced by side effects inside `transform`, not by the
return value (`transform` returns `void`) — see
[how-generators-produce-output](../../concepts/how-generators-produce-output.md).

## Source

- `skmtc/deno/core/dsl/operation/oas/toOasOperationEntry.ts` — `OasOperationEntry`
- `skmtc/deno/core/dsl/model/toModelEntry.ts` — `ModelEntry`

Argument-shape type files:

- `skmtc/deno/core/dsl/operation/oas/types.ts`
- `skmtc/deno/core/dsl/model/types.ts`

(A third flavor exists for OpenAPI 3.1 and 3.2 webhooks — see
[webhook generators](webhook-generators.md).)

## The two factories at a glance

| | `toOasOperationEntry` | `toModelEntry` |
|---|---|---|
| **Iterates** | OAS operations (`oasDocument.operations`) | Schema components (refNames) |
| **`type` discriminator** | `'oasOperation'` | `'model'` |
| **`transform` subject arg** | `operation: OasOperation` | `ref: RefParts` |
| **`transform` return** | `void` | `void` |
| **`isSupported`** | Optional; default `() => true` | Optional; default `() => true` (predicate gets `ref`, no `operation`) |
| **Enrichment routing path** | `enrichments.<id>.<operation.path>.<operation.method>.<variant>` | `enrichments.<id>.<refName>.<variant>` |
| **Companion projection-base factory (veneer)** | `toTsOasOperationProjectionBase` | `toTsModelProjectionBase` |

The two factories share the same backbone; the differences are
small but consequential. The rest of this page enumerates the
config surface and documents the model asymmetry.

## Common config fields

These appear on both factories:

### `id: string` (required)

The generator's identifier — by convention the JSR package name read
from the local `deno.json`:

```ts
import denoJson from '../deno.json' with { type: 'json' }

toModelEntry({
  id: denoJson.name,
  // ...
})
```

This `id` is what consumers reference under
`skmtc.config.json#settings.enrichments[id]` and what appears in the
manifest. It's the lookup key for enrichment routing.

### `transform: ({ context, <operation|ref>, variant }) => void` (required)

The per-item callback. The dispatcher calls it once for every
operation or every schema component (model) — and, for
variants-aware generators, once per declared variant — that the
engine visits. Output is produced **only** through side effects on
`context` (`insert`, the lang `register` function) — the return
type is `void` in both factories.

```ts
transform({ context, operation, variant }) {
  context.insert({ projection: MyProjection, operation, variant })
}
```

Thread `variant` into the insert call when the generator is
variants-aware; omitting it constructs everything as `'main'`.

When one definition holds the output of many operations, such as a class
with a method for each operation, `transform` inserts an
[Index](projection-bases.md#totsindexbasemember-paramsconfig) first. Then
it inserts the member into it:

```ts
transform({ context, operation, variant }) {
  const service = context.insert({ projection: Service, params: { name: 'pets' } })

  service.toValue().insert({ projection: ServiceMethod, operation, variant })
}
```

A model entry's subject is `ref: RefParts`, the model's `refName`,
`refPath` and `origin` in one value. The engine sweeps the schema
components, so the `ref` it passes has `refPath` `#/components/schemas`.
Pass the `ref` to the insert as it is:
`context.insert({ projection: MyProjection, ref })`.

### `toEnrichmentSchema: () => v.GenericSchema<unknown, EnrichmentType>` (required)

A factory returning the Valibot schema for this generator's
`{ subject, generator, stack }` enrichment umbrella. Required (not
optional) — a generator with no enrichments passes
`emptyEnrichmentSchema` from `@skmtc/core`. See
[enrichments](../../concepts/enrichments.md).

`EnrichmentType` is the output of the schema: what the generator reads. The
input is what the consumer writes, and its type is `unknown`. The two differ
for a [`setting`](../settings/enrichments-shape.md#where-the-shape-comes-from),
which takes a plain value and gives a `Maybe`.

```ts
import { toEnrichmentSchema, type EnrichmentSchema } from './enrichments.ts'

toModelEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,
  // ...
})
```

### `supportsVariant?: () => boolean` (optional)

Whether this generator entry supports variants. Defaults to
`() => false` when omitted.

### `projections?: readonly DeclaredProjection[]` (optional)

Every projection class the generator can insert for a subject. List its
own projections. An Index, or another projection with params, has no
subject, so do not list it. List the members of an Index, also those with
no file of their own. Also list each projection of another generator that it inserts, such as the model projection an operation
generator takes its schemas from.

```ts
toOasOperationEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,
  projections: [HookProjection, ZodProjection],
  transform: ({ context, operation, variant }) => {
    context.insert({ projection: HookProjection, operation, variant })
  }
})
```

Core reads only statics from the list (such as `id`, `type`, `hasFile` and
`toExportPath`), and constructs nothing. With the list, core can know
before a run which files the generator can write. The list is
optional. In a run with [`onArtifact`](to-artifacts.md#onartifact), a list
that does not have a projection the generator inserts can make the run fail.

The list does not say which file an Index is in. A run with `onArtifact`
learns that from the first insert of the Index, and then keeps the file to
the end. If the members of the Index have their own files, that insert can
be too late. The run fails if it gave the file before that insert. To
prevent this, give the Index a file that no listed projection writes to.

An operation projection with no `toExportPath` has no file of its own. If a
list has one, a run with `onArtifact` gives the planned files only after the
last operation.

Projections can have the same `type`, `id` and `toExportPath` function.
Core compares the function by reference. To find the files before the
run, core asks only one of these projections, and uses its answer for
the others. Thus, the answer of `toExportPath` must not change with the
class that core calls it on, through `this`.

### `toEnrichmentDefaults?: ({ context, <operation|ref>, variant }) => EnrichmentType | undefined` (optional)

Compute the DEFAULT enrichment values for an item from its schema —
the seed the CMS persists and the user then edits. Typically a thin
forward to the projection base's static of the same name
(`toEnrichmentDefaults: MyProjection.toEnrichmentDefaults`) so the
logic has a single home in `base.ts`.

The function returns the parsed form, so a `setting` in the result is a
`Maybe`. Core writes a `Present` as its value, and writes no key for
`nothing`.

When the function throws, that item has no default, and the other
defaults stay. The result then has one `RUN_FAILED` issue for the
generator.

### `toVariants?: ({ context, <operation|ref|webhook> }) => string[]` (optional)

The variants that the seed has for a subject beside `main`. Use it when
the document says that a subject has more than one definition, such as
an operation with two commands.

- `main` decides if a subject has a seed. A subject has none when
  `isSupported` refuses `main`, or when `main` has no default. Core
  does not call `toVariants` for such a subject.
- `main` is always in the seed of a subject. The list can name it or
  leave it out.
- Core calls `toEnrichmentDefaults` one time for each name. The name is
  the `variant` argument.
- Each name is a variant name: lower-case letters and digits, in words
  with one `-` between them (`variantNameRegex`). For another name, the
  seed of the subject has `main` only. The result then has one
  `RUN_FAILED` issue for the generator.
- Core writes each result under that name: `[id][path][method][variant]`.
- Without it, the seed has `main` only.
- Core leaves out another variant that `isSupported` refuses, and one
  that has no default.
- When the function throws, the seed of the subject has `main` only. The
  result then has one `RUN_FAILED` issue for the generator.
- An entry with `toVariants` reports `supportsVariant: true`, unless it
  sets `supportsVariant` itself.

A run does not call `toVariants`. The variants of a run are the keys of
the subject in `skmtc.config.json`. So the seed must be in the config
before the run:

- The hub saves the seed into the config of a project.
- `skmtc generate` does not read the seed. `skmtc describe --json`
  prints it as `enrichmentDefaults`. Copy the block of the generator
  into `settings.enrichments`.

With no seed in the config, such a subject has only `main`.

### `toPreviewModule?: ({ context, <operation|ref> }) => PreviewModule` (optional)

Generates an entry for the manifest's `previews` section, which the
Editor UI uses to render previewable artifacts. Omit for generators
whose output isn't meant to be surfaced in the previewer (most
infrastructure generators), include for those that produce a
preview-worthy artifact (forms, tables, types).

```ts
toPreviewModule: ({ context, operation, variant }) => {
  const settings = context.toOperationContentSettings({
    projection: MyProjection,
    operation,
    variant
  })

  return { name: settings.identifier.name, exportPath: settings.exportPath }
}
```

`toOperationContentSettings` gives the name and the path that the
definition has in the run. A model entry calls `toModelContentSettings`
with `ref`. `PreviewModule` is `{ name: string; exportPath: string }`.

### `toEnrichmentRequest?: <R extends EnrichmentType>(operation|ref) => EnrichmentRequest<R> | undefined` (optional)

For the AI-driven enrichment request system. The generator declares
"I'd like enrichment values of *this* shape for *this* operation/
schema" and the enrichment service can respond. Most generators
don't use this. See
[enrichments concept](../../authoring/how-to/add-enrichment-options.md#ai-driven-enrichments--enrichmentrequest).

## Both factories: `isSupported`

```ts
isSupported?: ({
  context,
  operation,
  variant
}: IsSupportedOasOperationArgs) => boolean
```

The capability gate. Returns `true` for operations this generator can
handle, `false` otherwise. Omitting it advertises support for every
operation. The model factory's shape differs only in the subject — see
the model note at the end of this section.

```ts
isSupported({ operation }) {
  return ['post', 'put', 'patch'].includes(operation.method) &&
    operation
      .toRequestBodySchema()
      .map(schema => schema.resolve().type === 'object')
      .valueOr(false)
}
```

Three rules:

1. **It's a capability claim, not user intent.** Don't gate on
   enrichment *presence* — the right opt-in/opt-out lever is
   `skmtc.config.json#settings.skip` / `.include`, applied outside the
   generator.
2. **The predicate receives no enrichments.** The args are
   `{ context, operation, variant }` (models:
   `{ context, ref, variant }`) — a gate that needs
   already-authored enrichment values reads them with
   `myEntry.toEnrichments({ context, operation, variant })` (models:
   `{ context, ref, variant }`).
3. **Only the entry has it, and an insert asks it.** A projection
   base has no `isSupported`. From core 0.87.0, an insert asks the
   entry of the projection's generator, with the subject and the
   variant of the insert. If the answer is `false`, the insert throws
   and names the generator and the subject. This holds for an insert
   from another generator and for an insert from the generator
   itself. Thus `isSupported` names each subject that the generator
   can render, not only the subjects that its `transform` starts from.
   To share a predicate with other generators, export the function
   from your package.

**Model entries have an optional `isSupported`, symmetric with
operations.** The three rules above all apply, with one shape
difference: the model predicate receives `{ context, ref,
variant }` (no `operation`) — resolve the schema yourself when the
gate needs it. When omitted it defaults to `() => true`, so every
model is dispatched.

```ts
isSupported({ context, ref }) {
  const schema = context.resolveSchemaRefOnce(ref)
  return !schema.isRef() && schema.type === 'object'
}
```

The predicate gets the whole `ref` (`{ refName, refPath, origin }`). Pass
it whole to `resolveSchemaRefOnce`, so the lookup finds a deep target, not
a component of the same name. An insert calls no predicate.

The engine also visits the schemas that the parser made components. One of
them can be the root schema of a body or a response, such as an array. A
model generator of a typed language, whose SDK writes such a schema in
place, leaves them out:

```ts
isSupported({ ref }) {
  return ref.origin !== 'root'
}
```

See [`origin`](oas-ref.md#origin-document--structure--root).

## What the factory returns

Each factory returns a `*Entry` value with the same shape as the
config you handed in, plus:

- `type: 'oasOperation' | 'model'` — the
  discriminator the dispatcher reads to route to the right
  per-kind loop.
- `isSupported` — always present on a built entry (defaulted to
  `() => true` when omitted).
- `supportsVariant` — always present. The default is `() => false`, and
  `() => true` for an entry with `toVariants`.
- `toEnrichments` — see the next section.

### `toEnrichments` (made by the factory)

```ts
toEnrichments: ({ context, operation, variant }) => EnrichmentType  // operation entry
toEnrichments: ({ context, ref, variant }) => EnrichmentType        // model entry
toEnrichments: ({ context, webhook, variant }) => EnrichmentType    // webhook entry
```

The enrichments of the generator for one subject and variant. The
config does not have this key: the factory makes the method from `id`
and `toEnrichmentSchema`. The method gives the place of the subject's
values to
[`context.parseEnrichments`](generate-context.md), which reads and
parses them. Core calls it for each Projection. In a Projection, read
`this.settings.enrichments`. Call `toEnrichments` where there are no
settings, such as in `transform`, `isSupported` or `toPreviewModule`.

If the config of an entry uses the entry, give the entry its type.
Without the type, TypeScript reports TS7022:

```ts
const myEntry: OasOperationEntry<EnrichmentSchema> = toOasOperationEntry<EnrichmentSchema>({
  // …
  transform: ({ context, operation, variant }) => {
    const enrichments = myEntry.toEnrichments({ context, operation, variant })
    // …
  }
})
```

### The returned shape

From the source types:

```ts
// OAS — operation/oas/toOasOperationEntry.ts
type OasOperationEntry<E = undefined> = {
  id: string
  type: 'oasOperation'
  transform: (args: TransformOasOperationArgs) => void
  toEnrichmentSchema: () => v.GenericSchema<unknown, E>
  toEnrichments: (args: ToOasOperationEnrichmentsArgs) => E
  isSupported: (args: IsSupportedOasOperationArgs) => boolean
  supportsVariant: () => boolean
  toPreviewModule?: (args: ToOasOperationPreviewModuleArgs) => PreviewModule
  toEnrichmentRequest?: <R extends E>(op: OasOperation) => EnrichmentRequest<R> | undefined
  toEnrichmentDefaults?: (args: ToOasOperationEnrichmentsArgs) => E | undefined
  toVariants?: (args: Omit<ToOasOperationEnrichmentsArgs, 'variant'>) => string[]
  projections?: readonly DeclaredProjection[]
}

// Model — dsl/model/toModelEntry.ts
type ModelEntry<E = undefined> = {
  id: string
  type: 'model'
  transform: (args: TransformModelArgs) => void
  toEnrichmentSchema: () => v.GenericSchema<unknown, E>
  toEnrichments: (args: ToModelEnrichmentsArgs) => E
  isSupported: (args: IsSupportedModelArgs) => boolean   // subject is ref, not operation
  supportsVariant: () => boolean
  toPreviewModule?: (args: ToModelPreviewModuleArgs) => PreviewModule
  toEnrichmentRequest?: <R extends E>(ref: RefParts) => EnrichmentRequest<R> | undefined
  toEnrichmentDefaults?: (args: ToModelEnrichmentsArgs) => E | undefined
  toVariants?: (args: Omit<ToModelEnrichmentsArgs, 'variant'>) => string[]
  projections?: readonly DeclaredProjection[]
}
```

## Two complete examples

### OAS operation entry

```ts
// gen-curl/src/mod.ts
import { toOasOperationEntry } from '@skmtc/core'
import { CurlCmd } from './CurlCmd.ts'
import { toEnrichmentSchema, type EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

const curlEntry = toOasOperationEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,

  isSupported({ operation }) {
    return true   // every HTTP operation produces a curl command
  },

  transform({ context, operation }) {
    context.insert({ projection: CurlCmd, operation })
  },

  toPreviewModule: ({ context, operation, variant }) => {
    const settings = context.toOperationContentSettings({
      projection: CurlCmd,
      operation,
      variant
    })

    return { name: settings.identifier.name, exportPath: settings.exportPath }
  }
})

export default curlEntry
```

### Model entry

```ts
// gen-meta/src/mod.ts
import { toModelEntry } from '@skmtc/core'
import { MetaProjection } from './MetaProjection.ts'
import { toEnrichmentSchema, type EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

const metaEntry = toModelEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,

  // Optional capability gate (symmetric with operations). The predicate
  // gets the model's `ref`, not a schema — resolve it yourself. Omit to
  // support every model.
  isSupported({ context, ref }) {
    const schema = context.resolveSchemaRefOnce(ref)
    return !schema.isRef() && schema.type === 'object'
  },

  transform({ context, ref }) {
    const schema = context.resolveSchemaRefOnce(ref)
    if (schema.isRef() || schema.type !== 'object') return

    context.insert({ projection: MetaProjection, ref })
  }
})

export default metaEntry
```

### Wrapping the factory to take user options

Some generators accept entry-time configuration (e.g.,
`gen-typescript` accepts a `scalars` map). The pattern is a thin
wrapper that takes options, applies them, and calls the underlying
factory:

```ts
// gen-typescript/src/mod.ts
export const toTypescriptEntry = (options: TypescriptEntryOptions = {}) => {
  if (options.scalars !== undefined) {
    setCustomScalars(options.scalars, { replace: options.replaceScalars })
  }
  return toModelEntry<EnrichmentSchema>({
    id: denoJson.name,
    toEnrichmentSchema,
    transform({ context, ref }) {
      context.insert({ projection: TsProjection, ref })
    }
  })
}

// Default-config export for backward compatibility
export const typescriptEntry = toTypescriptEntry()
```

This is fine but global: `setCustomScalars` mutates module-scoped
state, so two pipelines in the same process with different scalar
maps would step on each other. Run such pipelines sequentially.

## Relationship to the projection-base factory

The Entry (`src/mod.ts`) represents the generator. A projection base
(`src/base.ts`) is the foundation of Projections in the generator. A
field is on the Entry when it describes the generator, and on the base
when it describes definitions. Two fields are on both: `id`, which
connects the base to its generator, and `toEnrichmentDefaults`, which
the Entry usually takes from the base.

| Config field | Entry (`src/mod.ts`) | Projection base (`src/base.ts`) |
|---|---|---|
| `id` | yes | yes (must match) |
| `transform` | yes | — |
| `isSupported` | yes | — |
| `toEnrichmentSchema` | yes | — (the base takes the type, as its type argument) |
| `toIdentifierName` | — | yes |
| `toIdentifierType` | — | yes |
| `toExportPath` | — | yes |
| `toPreviewModule` | yes | — |
| `toEnrichmentRequest` | yes | — |
| `toEnrichmentDefaults` | yes (typically forwards the base's static) | yes |
| `supportsVariant` | yes | — |
| `projections` | yes (optional) | — |

The two factories don't share code. Both need the `id`, so the
convention is to take it from `deno.json` in both.

The enrichment schema is on the entry only. The enrichments of a
generator are one block under its `id`, so the schema is the
generator's. When core makes the settings of a projection, it finds
the entry with the projection's `id`, and calls its `toEnrichments`.
The projection gets the result. This gives three rules:

- **Give the projections of a generator the `type` of its entry.** An
  entry knows where to find the values of its own kind of subject only.
  Core refuses a projection that has a different type. An Index and a
  projection with params have no subject and no enrichments, so this rule
  is not for them.

- **Put each generator that another generator inserts in the stack.**
  An insert of a generator that is not in the stack fails. Before the
  run starts, it reads the `projections` of each entry that
  `settings.skip` does not name. It fails if the stack lacks one of
  their generators, and the message names each one. A peer in the
  stack takes every subject. To stop that, name the peer in
  `settings.skip`. Its entry stays in the stack, and the run writes
  only what another generator inserts. The peer's own peers must be in
  the stack too. The check before the run does not look for them. If
  the stack lacks one, its insert fails.
- **Write the type argument on each base**
  (`toTsModelProjectionBase<EnrichmentSchema>({ … })`). It is the type
  of the entry's schema. A base with no type argument has enrichments
  of type `undefined`. Core does not compare the type argument with the
  schema. Take the type from the schema, in `enrichments.ts`
  (`type EnrichmentSchema = v.InferOutput<typeof enrichmentSchema>`),
  and do not write it by hand.

See [projection-bases](projection-bases.md).

## Common questions

### Can the same generator produce both model and operation output?

No. A generator has one Entry, and all its Projections for a subject have
the `type` of that Entry. Core refuses a Projection that has a different type.
Write two generators. The operation generator can insert the
Projections of the model generator, as `gen-tanstack-query-fetch-zod`
does with `gen-zod`.

### Can I have multiple Projections for one Entry?

Yes. The Entry's `transform` can call `context.insert` with as many
different Projections as you like — for the same operation/ref or across
multiple. The typical case is one primary Projection plus auxiliary Snippets
embedded inside it (Snippets don't need their own Entry).

For more complex setups where one Projection should drive several
sibling Projections, the primary's constructor calls
`this.insert({ projection: OtherProjection, operation })` itself — the Entry's
`transform` only needs to kick off the primary.

### What's the difference between `id` on the Entry and `id` on the projection base?

They are the same id. The Entry's `id` is the id of the generator.
The projection base's `id` says which generator its Projections are
part of. Core uses it to find the generator's Entry, and the
enrichments under `skmtc.config.json#settings.enrichments[id]`. Use
`denoJson.name` in both places.

### How do `isSupported` and `transform` read enrichments?

Neither receives an enrichment argument — both get
`{ context, <operation|ref>, variant }`. In `transform`, code that needs
the parsed `{ subject, generator, stack }` umbrella calls
[`toEnrichments`](#toenrichments-made-by-the-factory) on its Entry. A
Projection gets the same umbrella as `this.settings.enrichments`.

Do not read enrichments in `isSupported`. It says what the generator can
render, from the document alone (see
[Enrichments aren't a filter](../../authoring/how-to/add-enrichment-options.md#enrichments-arent-a-filter--dont-gate-issupported-on-them)).
The step that makes the JSON Schema of a project's config calls
`isSupported` without the enrichments of the config. An `isSupported` that
reads a required setting throws there, and the project gets no schema.

### What happens when `transform` throws?

The dispatcher catches it, logs to `logger.error`, and marks the
item `'error'` in the manifest. Siblings continue. Throws never
propagate out of the generator's pass.

### Can `transform` be async?

No. `transform` is typed `(...) => void` and the dispatcher invokes
it synchronously (nothing is awaited). Any async work must happen
pre-Generate (typically at config time, or via the
enrichment-request system).

### Does `toEnrichmentRequest` actually fire?

Only when an enrichment service is wired up to the pipeline. Most
local generations don't use it. See
[enrichments concept](../../authoring/how-to/add-enrichment-options.md#ai-driven-enrichments--enrichmentrequest).

## See also

- [API: Projection bases](projection-bases.md) — the sister factory that builds the per-item class
- [API: GenerateContext](generate-context.md) — what `context` inside `transform` exposes
- [Concept: How generators produce output](../../concepts/how-generators-produce-output.md) — why `transform`'s return value is discarded
- [Concept: Generators as packages](../../concepts/generators-as-packages.md) — where `src/mod.ts` sits in the package layout
- [Concept: Enrichments](../../concepts/enrichments.md) — routing paths, parsing, AI-driven requests
- [Concept: Cross-generator coordination](../../concepts/cross-generator-coordination.md) — `isSupported` as capability claim
- [Tutorial 02: Authoring a model generator](../../authoring/tutorials/02-authoring-a-model-generator.md)
- [Tutorial 03: Authoring an operation generator](../../authoring/tutorials/03-authoring-an-operation-generator.md)
- [Tutorial: authoring a model generator](../../authoring/tutorials/02-authoring-a-model-generator.md) — building an entry end to end
