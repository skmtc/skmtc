# How to compose with another generator

> Reference another generator's Projection from your generator's
> output — by name, not by source text.

## When to use this

Your generator's output needs to reference what another generator
produces. Common cases: a hook generator referencing a Zod schema,
a form generator referencing a mutation hook, a TypeScript
operation generator referencing a model.

## Prerequisites

- Both generators installed (the peer can be cloned, JSR-stock,
  or another local generator).
- Familiarity with [cross-generator coordination](../../concepts/cross-generator-coordination.md).

## Steps

### Import the peer Projection class

```ts
import { ZodProjection } from '@skmtc/gen-zod'
import { TsProjection } from '@skmtc/gen-typescript'
```

You import the **class** (with its static methods like
`toIdentifierName` and `toExportPath`), not its rendered output. The
class is what the engine uses as a cache key.

If the peer is a sibling clone in your project, import via the
project's local path:

```ts
import { ZodProjection } from '@local/gen-zod/src/ZodProjection.ts'
```

### Call `insert` from the constructor

In your Projection's constructor, declare what you need:

```ts
// CreateHookBase = toTsOasOperationProjectionBase<EnrichmentSchema>({...}) in your base.ts

class CreateHook extends CreateHookBase {
  bodyName: string

  constructor(args: OasOperationProjectionConstructorArgs<EnrichmentSchema>) {
    super(args)

    // `isSupported` of the entry takes only operations with a body
    const ref = args.operation.toRequestBodySchema().valueOrElse(() => {
      throw new Error('The operation has no request body')
    })

    this.bodyName = this.insert({ projection: ZodProjection, ref }).toName()
  }
}
```

When your generator also takes operations with no body, insert the peer
inside `map`. The field is then a `Maybe<string>`:
`toRequestBodySchema().map(ref => this.insert({ projection: ZodProjection, ref }).toName())`.

`this.insert` takes one object: the peer Projection, and next to it what
says which definition you need. The schema of a request body or of a
response is a ref, so give it as `ref`. The other forms are:

```ts
// In a model projection: the TypeScript type of the same model
this.insert({ projection: TsProjection, ref: this.ref })

// The hook of the same operation
this.insert({ projection: TanstackQuery, operation })

// A schema that you build yourself: it has no name, so you give one
this.insert({
  projection: TsProjection,
  schema: operation.toParametersObject(),
  name: `${settings.identifier.name}Args`
})
```

For a component known only by name (from `toSchemasRefNames()`),
build its ref with `toSchemaComponentRef(refName)`.

### Pass options when the peer declares them

Some peers declare caller options — typed data that changes what they
produce. You must then give the `options` key, and the type checker
tells you its shape:

```ts
const input = this.insert({ projection: PeerProjection, ref, options: { suffix: 'Input' } })
```

Pass a fresh object per insertion. A peer that declares no options
refuses an `options` key.

### Get the identifier name from what `insert` returns

Each form returns an [`Inserted`](../../reference/api/dsl-inserted.md):

```ts
const zodName = this.insert({ projection: ZodProjection, ref }).toName()
// → e.g., "createApiUsersBody"
```

`toName()` gives the name that the definition of the peer has in the run.

### Reference the name in your template

```ts
override toString(): string {
  return `() => useMutation({
    mutationFn: (body) => fetch('/users', {
      method: 'POST',
      body: JSON.stringify(${this.bodyName}.parse(body))
    }).then(r => r.json())
  })`
}
```

The import lands automatically — `insert` adds the import of the peer's
file to your file.

## Verification

After regenerating, your file should:

1. Have an `import { ... } from '<peer-export-path>'` line at the
   top
2. Reference the imported name inline

Inspect:

```bash
cat src/generated/<your-output-path>.ts
```

The peer file should also exist with the expected identifier:

```bash
cat src/generated/<peer-export-path>.ts
```

Both generators contributed; the engine registered the peer's
definition once even if multiple consumers reference it.

## Why composition is by-name, not by-source-text

A naive composition might say "let me grab the peer's
`toString()` result and stitch it into my output." This breaks
two ways:

1. **Order-dependent.** If your `toString()` runs before the
   peer's, the peer's output doesn't exist yet.
2. **Duplicate registration.** Stitching the source means each
   consumer carries its own copy.

By-name composition sidesteps both. You declare the peer
contribution (via `insert`), receive an `Inserted`, and reference its
`toName()` in your template.
The engine handles the file materialization and import injection.

See [how idempotency works](../../explanation/how-idempotency-works.md).

## Troubleshooting

- **`identifier` does not exist on the result** — `insert` returns an
  `Inserted`, not a definition. Use `.toName()`, or `.definition` for the
  definition.
- **A type error on `schema`** — The `schema` form does not take a ref.
  Give an `OasRef` as `ref`.
- **Import line not in output** — Confirm the `insert` call actually runs.
  It must be reachable from the Projection's constructor.
- **Compile error: "Cannot find module ..."** — Peer generator
  isn't installed in the project. Run `skmtc list <project>` to
  confirm.

## Two ways to call it

There are two related methods:

- **`this.insert`** (on a model, operation or webhook projection base —
  wraps the context method, auto-fills `destinationPath`)
- **`this.context.insert`** (on `GenerateContext`
  directly — caller supplies `destinationPath`)

Both are valid; prefer the projection-base wrapper in generator
code. Use `this.context.insert` in a projection with params, which has no
`insert`, and in an Index, whose `insert` puts the definition into the
Index.

## Related

- [API: GenerateContext](../../reference/api/generate-context.md) —
  the reference of `insert` and its forms
- [Cross-generator coordination concept](../../concepts/cross-generator-coordination.md)
- [Recipe: composing multi-generator stacks](../recipes/composing-multi-generator-stacks.md) —
  the broader walked example using `gen-shadcn-form` and
  `gen-shadcn-table`
- [How to swap a peer dependency](swap-a-peer-dependency.md) —
  the related "I want a different peer" task
- [How idempotency works](../../explanation/how-idempotency-works.md)
