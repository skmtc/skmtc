# Authoring a model generator

> Build a new generator from scratch that produces one file per
> schema component. By the end you'll have the model-generator
> pattern in your fingers and can apply it to any output target.

## What you'll build

A small generator (`schema-meta`) that produces per-schema metadata:

```ts
// src/generated/Pet.meta.ts
export const PetMeta = {
  name: 'Pet',
  properties: ['id', 'name', 'category', 'photoUrls', 'status']
} as const
```

Useful for runtime introspection or test fixtures. The output is
deliberately simple so you can focus on the **authoring flow**,
not the output's complexity.

## Prerequisites

- A Skmtc project initialized.
- Familiarity with [the projections-and-snippets concept](../../concepts/projections-and-snippets.md).
- Light TypeScript fluency.

## Step 1: Scaffold with `skmtc create`

```bash
skmtc create my-project schema-meta model
```

This scaffolds a model generator at
`.skmtc/my-project/schema-meta/`. The `model` argument tells the
CLI which factory to wire up (`toModelEntry`, not
`toOasOperationEntry`). See [`skmtc create` reference](../../reference/cli/create.md).

Open the scaffolded files. The skeleton is intentionally minimal:

```
.skmtc/my-project/schema-meta/
├── deno.json
├── mod.ts
└── src/
    ├── mod.ts                     # the Entry (toModelEntry)
    ├── base.ts                    # toTsModelProjectionBase({...}) — the base factory call
    └── SchemaMetaProjection.ts    # the Projection class extending the base
```

The class file is `<MainModule>Projection.ts` where
`MainModule = camelCase(packageName, { upperFirst: true })` — so
`schema-meta` → `SchemaMeta` → file `SchemaMetaProjection.ts`.

Note the scaffold does **not** create `enrichments.ts`. Add it
manually if your generator needs enrichments — see
[how to add enrichment options](../how-to/add-enrichment-options.md).

## Step 2: Implement `toIdentifierName`, `toIdentifierType`, and `toExportPath` in `base.ts`

`base.ts` calls `toTsModelProjectionBase({...})` (the
TypeScript projection-base veneer from `@skmtc/lang-typescript`)
and exports the resulting class. The pure `toIdentifierName` /
`toIdentifierType` / `toExportPath` functions are *config fields*
on that call — not free-standing exports:

```ts
// src/base.ts
import { camelCase, decapitalize } from '@skmtc/core'
import type { EmptyEnrichments } from '@skmtc/core'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { toTsModelProjectionBase } from '@skmtc/lang-typescript'
import type { TsIdentifierType } from '@skmtc/lang-typescript'

export const SchemaMetaBase = toTsModelProjectionBase<EmptyEnrichments>({
  id: '@local/schema-meta',

  toIdentifierName({ ref }): string {
    return `${decapitalize(camelCase(ref.refName))}Meta`
  },

  toIdentifierType: (): TsIdentifierType => ({ type: 'variable' }),

  toExportPath({ ref, toWorkspacePath }): WorkspacePath {
    return toWorkspacePath(`@/${ref.refName}.meta.ts`, { suffix: false })
  }
})
```

`toExportPath` returns what `toWorkspacePath` gives. That function makes
the path the key of a file in the run. By default it puts the suffix of
generated files (`.generated`) before the extension. This generator has
its own suffix, `.meta`, so it gives `{ suffix: false }`.

The base has no enrichment schema: the entry in `src/mod.ts` states
it (Step 4). The base takes the type of the enrichments as its type
argument. This generator takes no user configuration, so that type is
`EmptyEnrichments`. For a generator with enrichment options,
see [how to add enrichment options](../how-to/add-enrichment-options.md).

`toIdentifierName` returns the name string. `toIdentifierType`
declares what kind of declaration that name gets: `{ type:
'variable' }` produces a `const` declaration (a runtime value),
`{ type: 'type' }` a type declaration. Under
`verbatimModuleSyntax: true`, this distinction is load-bearing —
see [the Identifier reference](../../reference/api/dsl-identifier.md).

**These functions must be pure** — same input → same output, no
side effects. This is the load-bearing property that makes
[cross-generator coordination](../../concepts/cross-generator-coordination.md)
work.

## Step 3: Implement the Projection class

Open `src/SchemaMetaProjection.ts`. The class extends the base
returned by `toTsModelProjectionBase` (not the abstract
`ModelProjectionBase` directly):

```ts
import { List } from '@skmtc/core/List'
import type { GenerateContextType, RefParts, ContentSettings, EmptyEnrichments } from '@skmtc/core'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { toStringLiteral } from '@skmtc/lang-typescript'
import { SchemaMetaBase } from './base.ts'

type ConstructorArgs = {
  context: GenerateContextType
  ref: RefParts
  settings: ContentSettings<EmptyEnrichments>
  destinationPath: WorkspacePath
}

export class SchemaMetaProjection extends SchemaMetaBase {
  modelName: string
  propNames: List<string>

  constructor({ context, ref, settings }: ConstructorArgs) {
    super({ context, ref, settings })

    // The schema is resolved here, from the model's ref.
    const schema = context.resolveSchemaRefOnce(ref)

    const names = schema.isRef() || schema.type !== 'object'
      ? []
      : Object.keys(schema.properties ?? {})

    this.modelName = toStringLiteral(ref.refName)
    this.propNames = new List(names.map(name => toStringLiteral(name)))
  }

  override toString(): string {
    return `{
  name: ${this.modelName},
  properties: [${this.propNames}]
} as const`
  }
}
```

Three things to note:

- A [`List`](../../concepts/stringable-composition.md#the-list-builder) holds the items and puts a
  separator between them. The default separator is `', '`. The brackets are
  part of the output, so they are in the template of `toString()`.
- The constructor receives the model's `ref`, not a schema. A `ref` is
  `{ refName, refPath, origin }` in one value. The constructor resolves the
  schema with `context.resolveSchemaRefOnce(ref)`. A component's
  `refPath` is `#/components/schemas`. A ref to a `$defs` entry or a
  property has a `refPath` inside the document.
- `super(args)` only passes the three canonical fields
  (`context`, `ref`, `settings`). The pipeline also passes
  `destinationPath` to every model projection, but it does not go up
  to `super()`.

The `toString()` returns the **value side** of the
`export const X = ...` statement. The wrapping happens in the
`Definition` class automatically.

## Step 4: Wire up `src/mod.ts`

`src/mod.ts` is the **Entry**: a `toModelEntry({...})` call whose
result becomes the package's default export. The pipeline iterates
over every schema component in the document and invokes the Entry's
`transform` callback for each one, with the component's `ref`.

The scaffold writes a minimal Entry — opening the file should show
something close to:

```ts
// src/mod.ts
import { emptyEnrichmentSchema, toModelEntry } from '@skmtc/core'
import { SchemaMetaProjection } from './SchemaMetaProjection.ts'
import denoJson from '../deno.json' with { type: 'json' }

const schemaMetaEntry = toModelEntry({
  id: denoJson.name,
  toEnrichmentSchema: () => emptyEnrichmentSchema,
  transform({ context, ref }) {
    context.insert({ projection: SchemaMetaProjection, ref })
  }
})

export default schemaMetaEntry
```

Two things to internalize:

1. **`transform` is fire-and-forget.** It returns `void`; any return
   value is ignored, never persisted as output. The way artifacts get
   produced is the side-effect `context.insert(...)` call —
   that's what triggers the Driver to construct your Projection (if
   not already cached), wrap the result in a `Definition`, and
   register it in the file map.
2. **Model entries have an optional `isSupported`** — declare it to
   gate which models the engine dispatches (a `false` result records
   `notSupported` and skips `transform`); omit it and every model is
   dispatched. The predicate receives `{ context, ref, variant }` — no
   schema, so resolve it yourself. Use `isSupported`
   for a *capability* claim (the schema shapes this generator can
   handle); for user opt-in/out, prefer skmtc.config.json `include`/`skip`:

```ts
isSupported({ context, ref }) {
  const schema = context.resolveSchemaRefOnce(ref)
  return !schema.isRef() && schema.type === 'object'
}
```

This is now symmetric with operation entries (tutorial 03's Step 2
implements `isSupported` on the Entry config too). You can equally
filter inside `transform` — but `isSupported` makes the capability
explicit and surfaces the model as `notSupported` rather than a silent
no-op.

`toEnrichmentSchema` is **required** — the scaffold wires it to core's
`emptyEnrichmentSchema` (no user options). When you need user-facing
options, replace it with your own three-scope umbrella schema; see
[how to add enrichment options](../how-to/add-enrichment-options.md).
The rest of the config surface — `toPreviewModule`, `toMappingModule`,
and the rarely-used `toEnrichmentRequest` — is documented in the
[entry-factories reference](../../reference/api/entry-factories.md).

## Step 5: Compose with peer Projections

For this generator, you don't need to. If you wanted to reference
another generator's registered name (e.g., the TypeScript type from
`gen-typescript`), you'd call `this.insert` from the constructor:

```ts
constructor(args: ConstructorArgs) {
  super({ context: args.context, ref: args.ref, settings: args.settings })
  this.tsName = this.insert({ projection: TsProjection, ref: args.ref }).toName()
}
```

See [how to compose with another generator](../how-to/compose-with-another-generator.md).

## Step 6: Iterate with `skmtc generate --watch`

```bash
skmtc generate my-project --watch
```

Watch mode. Re-runs generation on each source change, so you don't
run `skmtc generate` by hand after every edit.

Leave it running for the rest of your authoring work — every save
regenerates. This loop is how generator authoring is meant to feel:
edit TypeScript, save, read the new output.

Make a change to `SchemaMeta.toString()`, save, and watch the
output update. Verify via:

```bash
cat src/generated/Pet.meta.ts
```

## What just happened

You created a model generator from scratch. The structure:

- **`src/mod.ts`** exports the `Entry` — `toModelEntry({ id,
  transform({ context, ref }) { context.insert({ projection: SchemaMetaProjection, ref }) } })`
- **`src/base.ts`** holds the `toTsModelProjectionBase({...})`
  factory call. The pure `toIdentifierName` / `toIdentifierType` /
  `toExportPath` are config fields on that call.
- **`src/SchemaMetaProjection.ts`** holds the Projection class
  that extends the base returned by the factory, resolves its
  schema inside the constructor, and renders via `toString()`.

This pattern is shared across **every** model generator —
`gen-typescript`, `gen-zod`, `gen-valibot`, `gen-arktype`. Look
at any of their sources to confirm.

## Next steps

- [Tutorial 03: Authoring an operation generator](03-authoring-an-operation-generator.md) —
  operations differ in a few important ways
- [How to add enrichment options](../how-to/add-enrichment-options.md) —
  expose user-configurable behavior
- [How to compose with another generator](../how-to/compose-with-another-generator.md) —
  reference other generators' output by name
- [Projections and Snippets concept](../../concepts/projections-and-snippets.md)
- [API: Projection bases](../../reference/api/projection-bases.md)
