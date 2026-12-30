# ContentSettings

> The per-Projection settings object: `identifier`, `exportPath`,
> `enrichments`, and `variant`. Core parses the enrichments with the
> schema of the generator's entry. The identifier and the path come
> from the Projection's static methods (`toIdentifierName`,
> `toIdentifierType`, `toExportPath`). The Projection constructor gets
> the settings as `args.settings`, and keeps them as `this.settings`.

`ContentSettings` is the smallest yet most load-bearing class in the
DSL. It's the **only** thing connecting a Projection instance to its
identifier (name + entity type), its export path, and its enrichments.
Drivers compute it before construction; Projections consume it during
`toString()`.

## Source

`skmtc/deno/core/dsl/ContentSettings.ts`

## Constructor

```ts
class ContentSettings<E = undefined> {
  identifier: IdentifierBase
  exportPath: WorkspacePath
  enrichments: E
  variant: string

  constructor(args: {
    identifier: IdentifierBase
    exportPath: WorkspacePath
    enrichments: E
    variant: string
  })

  static empty(args: {
    identifier: IdentifierBase
    exportPath: WorkspacePath
    variant?: string            // defaults to 'main'
  }): ContentSettings<undefined>
}
```

```ts
new ContentSettings({
  identifier: IdentifierBase,    // the assembled identifier (name + lang-typed parts)
  exportPath: WorkspacePath,     // the file path this Projection lands in, normalized
  enrichments: E,                // the validated enrichment payload (or undefined)
  variant: string                // 'main' for variants-unaware Projections
})
```

The generic parameter `E` is the enrichment shape — declared by the
generator's `toEnrichmentSchema` factory. When the generator declares
no enrichments, `E = undefined`.

## Properties

### `identifier`

The Projection's name and entity-type marker. Used in two ways:

1. **In the rendered output** — wrapped by `Definition`, this becomes
   the `export const NAME =` or `export type Name =` declaration.
2. **In the cross-generator coordination cache** — the
   `(identifier.name, exportPath)` pair is the cache key. Two
   generators producing the same name in the same file converge on
   one entry.

See [API: Identifier](dsl-identifier.md) for the entity-type
semantics (`TsEntityType`:
`'variable' | 'type' | 'class' | 'interface' | 'namespace' | 'property' | 'method'`; the
rendered declaration keyword for `'variable'` is `const`) and the
factory functions.

### `exportPath`

The file path where this Projection's `Definition` will live in the
output. Computed by the Projection's static `toExportPath()` method,
typically:

```ts
toExportPath({ operation, toWorkspacePath }): WorkspacePath {
  return toWorkspacePath(`@/forms/${toEndpointName(operation)}.tsx`)
}
```

The engine gives `toWorkspacePath` to `toExportPath`. The function takes a
path in any form, and does two things to it. It normalizes the path. It
inserts the generated suffix (`.generated`, or
`settings.generatedSuffix`). Thus for `@/forms/CreateUser.tsx`, `exportPath`
is `@/forms/CreateUser.generated.tsx`. With `{ suffix: false }` it inserts
no suffix, for a file with a fixed name.

`exportPath` is a `WorkspacePath`, so the Drivers find its file by that
key and do not normalize it again. A plain string is not a
`WorkspacePath`. To make settings yourself, give the path to
`normalizeWorkspacePath` first (see
[Projects and workspaces](../../concepts/projects-and-workspaces.md)).
That gives no suffix: use `context.to*ContentSettings` to get the path
the engine uses.

The path is the second half of the cache key — two Projections with
the same `identifier.name` but different `exportPath` are *distinct*
entries (no collision).

The Driver also uses `exportPath` to route the Projection's
`register({ definitions })` call to the right `File`.

### `enrichments`

The validated enrichment payload for this specific Projection
instance. Core finds it from the generator's id, the subject and the
variant, and parses it with the schema of the generator's entry. The
key path depends on the subject: operation, model, or webhook.
The [enrichments-shape reference](../settings/enrichments-shape.md)
shows the three routing structures.

The result is type-narrowed to `E`, the schema declared by the
generator's `toEnrichmentSchema` factory. It is `undefined` for a
Projection with no enrichments (`E = undefined`).

For all others it is the `{ subject, generator, stack }` umbrella. The
schema wraps a part that the user can leave out in
[`setting`](../settings/enrichments-shape.md#where-the-shape-comes-from).
Such a part is a `Maybe`: `nothing` when the user leaves it out. The
Projection's constructor reads it with `map` and `valueOr`.

## Factory

### `ContentSettings.empty(args)`

A convenience factory for the no-enrichments case. Equivalent to:

```ts
new ContentSettings({
  identifier,
  exportPath,
  enrichments: undefined
})
```

Used by Drivers when constructing settings for generators that don't
declare an enrichment schema. The static method makes the intent
explicit: "no enrichments here, just the identifier and path."

```ts
const settings = ContentSettings.empty({
  identifier: createVariable('userBody'),
  exportPath: normalizeWorkspacePath('@/types/userBody.generated.ts')
})
// → ContentSettings<undefined>
```

## Use sites

### In Projection constructors (via `this.settings`)

The Driver constructs `ContentSettings` and passes it to the
Projection constructor:

```ts
const settings = new ContentSettings({
  identifier: lang.toIdentifier({
    name: projection.toIdentifierName({ operation, enrichments, variant }),
    ...projection.toIdentifierType(operation, context)
  }),
  // `toWorkspacePath` normalizes the path and adds the suffix
  exportPath: projection.toExportPath({ operation, enrichments, variant, toWorkspacePath }),
  enrichments,
  variant
})

const instance = new projection({
  context,
  operation,
  settings              // ← passed in
})
```

Inside the Projection, the settings are available as `this.settings`:

```ts
// ShadcnFormBase = toTsOasOperationProjectionBase({...}) in base.ts

class ShadcnForm extends ShadcnFormBase {
  title: Maybe<FormTitle>
  submitLabel: string

  constructor({ context, operation, settings }: OasOperationProjectionConstructorArgs<EnrichmentSchema>) {
    super({ context, operation, settings })

    const { subject } = this.settings.enrichments

    // FormTitle writes `<h2>…</h2>`
    this.title = subject.map(({ title }) => title).map(text => new FormTitle({ context, text }))
    this.submitLabel = subject.map(({ submitLabel }) => submitLabel).valueOr('Submit')
  }

  override toString(): string {
    return `
      <Form>
        ${this.title}
        ${this.fields}
        <Button>${this.submitLabel}</Button>
      </Form>
    `
  }
}
```

The identifier is used implicitly when the Projection's `Definition`
is rendered (`export const ${this.settings.identifier.name} = ...`).

### In Drivers (assembled by the context)

Drivers (`OasOperationDriver`, `ModelDriver`, `WebhookDriver`)
get `ContentSettings` from the context. The context finds the entry of
the projection's generator and gets the enrichments from it. Then it
calls the projection's static methods. The flow:

```ts
// In toOperationContentSettings (conceptually)
const enrichments = entry.toEnrichments({ context, operation, variant })
const name = projection.toIdentifierName({ operation, enrichments, variant })
const identifier = lang.toIdentifier({
  name,
  ...projection.toIdentifierType(operation, context)
})
// `toWorkspacePath` normalizes the path and adds the suffix
const exportPath = projection.toExportPath({ operation, enrichments, variant, toWorkspacePath })

const settings = new ContentSettings({ identifier, exportPath, enrichments, variant })

const instance = new projection({ context, operation, settings })
```

`toIdentifierName` and `toExportPath` are pure functions of
`(operation, enrichments, variant)`. Two calls with the same inputs
produce the same name and path — which is why the cache key
`(identifier.name, exportPath)` is stable across generator
iterations. (`toIdentifierType` is context-aware and runs only on
cache-miss.)

### In the cache key

`GenerateContext.findDefinition({ name, exportPath })` searches by
those two fields exactly. They're derived from
`ContentSettings.identifier.name` and `ContentSettings.exportPath`,
respectively. The full `ContentSettings` instance isn't part of the
key — just the two scalars.

Why not the full object? Identity stability. Each call to a
`to…ContentSettings` method builds a new `ContentSettings`, and equal
inputs give an equal name and path. Keying by scalars sidesteps the
issue of comparing object references. (With no projection options,
`toModelContentSettings` calls `toIdentifierName` and `toExportPath`
once in a run for each projection, ref and variant.)

## Examples

### Empty (no enrichments)

```ts
const settings = ContentSettings.empty({
  identifier: createVariable('userBody'),
  exportPath: normalizeWorkspacePath('@/types/userBody.generated.ts')
})

// In the Projection
// UserBodyBase = toTsModelProjectionBase({...}) in base.ts

class UserBody extends UserBodyBase {
  override toString(): string {
    // No enrichments available; type is undefined
    return `z.object({ name: z.string() })`
  }
}
```

### With enrichments

```ts
const enrichmentSchema = v.object({
  subject: setting(v.object({
    title: setting(v.string()),
    submitLabel: setting(v.string())
  })),
  generator: v.undefined(),
  stack: v.undefined()
})

type EnrichmentSchema = v.InferOutput<typeof enrichmentSchema>

const settings = new ContentSettings<EnrichmentSchema>({
  identifier: createVariable('createUserForm'),
  exportPath: normalizeWorkspacePath('/forms/CreateUser.generated.tsx'),
  // `subject` and each setting in it is a `Maybe`
  enrichments: v.parse(enrichmentSchema, {
    subject: { title: 'Create User', submitLabel: 'Create' },
    generator: undefined,
    stack: undefined
  })
})

settings.enrichments.subject.map(({ title }) => title).valueOr('')
// → 'Create User'
```

[In Projection constructors](#in-projection-constructors-via-thissettings)
shows how a Projection reads them.

## Common questions

### Why is `enrichments` inside settings rather than a separate constructor arg?

Settings is the *bundle*: identifier, exportPath, and enrichments all
flow together from the Driver. Splitting them would require every
Projection constructor to accept three args instead of one — and
would make it harder for projection-base classes to forward them.

The single `settings` object is the consistent interface across
the projection bases. An Index and a projection with params have it too,
with no enrichments.

### Why does `ContentSettings.empty` exist if I can just pass `enrichments: undefined`?

Two reasons:

1. **Intent clarity** — `ContentSettings.empty({...})` reads as "no
   enrichments here," while `new ContentSettings({..., enrichments: undefined})`
   looks like an oversight.
2. **Type correctness** — `ContentSettings.empty` returns
   `ContentSettings<undefined>` directly, so downstream code sees the
   precise type rather than `ContentSettings<E>` where `E` could be
   anything.

Functionally they're equivalent; semantically the factory is
preferable.

### Can I mutate `settings` after construction?

Don't. `ContentSettings` is treated as immutable by the engine.
Mutating `this.settings.identifier.name` after construction would
desync the cache key from the actual rendered name, leading to
duplicate or missing definitions.

If you need a different identifier for some reason, construct a
fresh `ContentSettings` and a fresh `Definition`. Don't reach into
the existing object.

### What if my generator needs additional per-instance data beyond `ContentSettings`?

Pass it via the Projection's constructor `args` object:

```ts
// MyBase = toTsOasOperationProjectionBase({...}) in base.ts

class MyProjection extends MyBase {
  constructor(args: {
    context, operation, settings,
    customData: { ... }       // ← additional field
  }) {
    super(args)
    this.customData = args.customData
  }
}
```

Then read it as `this.customData` in `toString()`. This is the
escape hatch for data that doesn't fit the identifier/path/enrichments
shape.

### Where does `ContentSettings` not flow?

Snippets. Snippets don't have a `settings` object — they're anonymous
helpers, not addressable units. Snippets receive their parameters via
their constructor's `args` and have no identifier or exportPath of
their own.

If a Snippet needs enrichment data, the parent Projection extracts it
from `this.settings.enrichments` and passes it to the Snippet
constructor.

## Related types

```ts
class ContentSettings<E = undefined> {
  identifier: IdentifierBase
  exportPath: WorkspacePath
  enrichments: E
  variant: string
}
```

## See also

- [API: Identifier](dsl-identifier.md) — what `settings.identifier` is
- [API: Projection bases](projection-bases.md) — how settings are constructed and forwarded
- [API: GenerateContext](generate-context.md) — `findDefinition({ name, exportPath })` uses the settings' values
- [Reference: enrichments shape](../settings/enrichments-shape.md) — how `settings.enrichments` is routed
- [Cross-generator coordination concept](../../concepts/cross-generator-coordination.md) — why settings drive the cache key
- [Projections and Snippets concept](../../concepts/projections-and-snippets.md) — settings' role in Projections
- [Glossary: ContentSettings, Identifier, Enrichments](../glossary.md)
