# Inserted

> The return value of each form of `insert`. Carries
> the peer Projection's `ContentSettings` and resulting
> `Definition`, plus four accessor helpers — most importantly
> `toName()`, which is how the consuming generator splices the
> peer's identifier into its own template.

For the broader pull-based-Projection story this class participates
in, see
[how-generators-produce-output.md](../../concepts/how-generators-produce-output.md).
For cross-generator coordination, see
[cross-generator-coordination.md](../../concepts/cross-generator-coordination.md).

## Source

`skmtc/deno/core/dsl/Inserted.ts`

## Class

```ts
class Inserted<V extends GeneratedValue, EnrichmentType = undefined> {
  settings: ContentSettings<EnrichmentType>
  definition: GeneratedDefinition<V>

  constructor(args: {
    settings: ContentSettings<EnrichmentType>
    definition: GeneratedDefinition<V>
  })

  toName(): string
  toIdentifier(): IdentifierBase
  toExportPath(): WorkspacePath
  toValue(): V
}
```

`GenerateContext.insert` constructs the `Inserted` after it has built
the `Definition` of the peer, or has found it in the cache. The
consuming generator receives this instance and uses the helpers
to wire the peer's name into its own output.

## Generic parameters

| Parameter | Role |
|---|---|
| `V extends GeneratedValue` | The Projection's value type. The `projection` of the insert gives it. For the schema form, the `type` of the schema gives it. |
| `EnrichmentType = undefined` | The Projection's enrichment shape. Defaults to `undefined` for Projections without enrichments. |

The parameters come from the type argument of the Projection's base.
Thus `inserted.settings.enrichments` has the correct type at the call
site, and you write no annotation there.

## Properties

### `settings: ContentSettings<EnrichmentType>`

The peer's content settings — the bundle of
`{ identifier, exportPath, enrichments, variant }` computed by the Driver
from the Projection's static methods. Same instance as the one on
the Projection class (`peerProjection.settings`).

### `definition: GeneratedDefinition<V>`

The peer's `Definition` — the `export const NAME = …;` wrapper
that lives in the peer's `exportPath`. Same instance the Driver
registered (or, on cache hit, the cached one).

## Methods

### `toName(): string`

Returns `this.settings.identifier.name`. The peer's identifier
name as a plain string. This is the most-used accessor — it's
what a consuming generator interpolates into its own template:

```ts
const inserted = this.insert({ projection: TanstackQuery, operation })

return `<Form onSubmit={form.handleSubmit(${inserted.toName()})} />`
```

### `toIdentifier(): IdentifierBase`

Returns `this.settings.identifier`. The full `IdentifierBase`
object — useful when the consumer needs more than the name (the
`typeName` annotation or `exported` flag, or — after narrowing to
the language subclass — the declaration `type`) for an import
registration:

```ts fragment
import { TsIdentifier, isTypeOnly } from '@skmtc/lang-typescript'

const identifier = inserted.toIdentifier()

this.register({
  imports: {
    [inserted.toExportPath()]: [
      identifier instanceof TsIdentifier && isTypeOnly(identifier.type)
        ? { name: identifier.name, type: 'type' }
        : identifier.name
    ]
  }
})
```

(In practice, the Driver already registers the cross-file import
when `destinationPath !== exportPath` — most consumers don't need
to do this manually.)

### `toExportPath(): WorkspacePath`

Returns `this.settings.exportPath`. The peer's file path, normalized
(`@/src/models/User.ts`). Useful
when constructing import statements for cases the Driver hasn't
handled automatically (rare — see note on `toIdentifier`).

### `toValue(): V`

Returns `this.definition.value`. The Projection's raw value
(typed as `V`, the Projection's value type). Most consumers don't
read the peer's value directly — coordination is by name, not by
content. The exception is an Index: `toValue()` gives the Index, and the
generator inserts a member into it.

```ts
context
  .insert({ projection: Service, params: { name: 'pets' } })
  .toValue()
  .insert({ projection: ServiceMethod, operation, variant })
```

## Examples

### Pulling a mutation hook's name into a form template

```ts
class CreateUserForm extends SnippetBase {
  #submitFn: string

  constructor({ context, destinationPath, operation }: Args) {
    super({ context })
    const inserted = context.insert({
      projection: TanstackQuery,
      operation,
      destinationPath
    })
    this.#submitFn = inserted.toName()    // 'useCreateUser'
  }

  override toString(): string {
    return `
      const { mutate } = ${this.#submitFn}()
      return <Form onSubmit={form.handleSubmit(mutate)}>…</Form>
    `
  }
}
```

The hook lives in a different file; the Driver stitches the
cross-file import automatically because `destinationPath` (form)
differs from the hook's `exportPath`.

### Wiring a model's type into a TanStack Query argument

```ts
const userType = context.insert({ projection: TsProjection, ref, destinationPath })

const body = `
  export const useUpdateUser = (input: ${userType.toName()}) => {
    // ...
  }
`
```

## Common questions

### Why not just return the `Definition` from `insert`?

Two reasons. First, the *name* is what the consumer almost always
wants (for template interpolation); the `Definition` is the
container. A separate wrapper class lets the API surface the
common case (`.toName()`) as a one-liner while keeping the full
`Definition` accessible.

Second, the wrapper carries the `ContentSettings` separately from
the `Definition`. The settings include enrichments (typed via
`EnrichmentType`) that aren't on the `Definition` itself.
Consumers that need the peer's enrichments read
`inserted.settings.enrichments`.

### Can `Inserted` be `undefined`?

No. `insert` always returns an
`Inserted` instance. If the peer Projection's constructor throws,
the throw propagates up through the Driver and out of the
`insert` call — the dispatcher's per-item try/catch catches it
and marks the item `'error'`. There is no "the peer wasn't
generated, so we got `undefined` back" path.

### Does `Inserted` participate in caching?

No. `Inserted` is a transient wrapper: each `insert` call constructs a
new one. The cache lives in each file's `index`;
the `Inserted` instances are built fresh from cached `Definition`s
on each lookup.

## See also

- [Concept: cross-generator coordination](../../concepts/cross-generator-coordination.md)
- [Concept: how generators produce output](../../concepts/how-generators-produce-output.md)
- [Concept: composing output with Stringable](../../concepts/stringable-composition.md)
- [API: GenerateContext.insert](generate-context.md#insertargs-inserted)
- [API: ContentSettings](content-settings.md)
- [Glossary: Inserted](../glossary.md#inserted)
