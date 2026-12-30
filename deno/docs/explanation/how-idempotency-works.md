# How idempotency works

> Why generator order doesn't affect output — and what the system
> would have to break for that to stop being true.

## The question

A code generator pipeline that runs multiple generators against
the same schema typically has to answer: **what if two generators
want to produce the same thing?** In Skmtc, two generators producing
`Foo` schemas in the same file converge on one definition — the
file ends up with one `export const foo = ...`, not two.

Even more strongly: **the order in which the generators run
doesn't matter**. Whichever of `gen-zod` and `gen-shadcn-form`
gets to a model first, the output is the same.

How does this work? And what invariants does it rest on?

## The short answer

Cross-generator coordination is **memoization**. Every
`insert` call is keyed by `(identifier.name, exportPath)`. If an entry
with that key exists, `insert` returns it. If not, `insert` creates it.
Both ways give an `Inserted`, so the caller cannot tell which of the
two it got.

For this to work, two invariants must hold:

1. **`identifier.name` and `exportPath` are pure functions of
   input.** Two generators producing a `Foo` schema in the same
   destination derive the same key.
2. **`register`'s side effects are idempotent** — `Set` for
   imports, `Map.has` for definitions. Repeated calls converge on
   the same state.

These two together make order irrelevant. The system *can't*
allow order to matter.

## The invariants that combine

### Identifier and exportPath are pure functions

The cache key is `(identifier.name, exportPath)`. Both come from
config fields supplied to the projection-base factory. From the
stock `gen-zod/src/base.ts`, without its options:

```ts fragment
import { camelCase, decapitalize } from '@skmtc/core/strings'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { sanitizeIdentifier, toTsModelProjectionBase } from '@skmtc/lang-typescript'
import type { EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

export const ZodBase = toTsModelProjectionBase<EnrichmentSchema>({
  id: denoJson.name,

  toIdentifierName({ ref }): string {
    return sanitizeIdentifier(decapitalize(camelCase(ref.refName)))
  },

  toIdentifierType: () => ({ type: 'variable' }),

  toExportPath({ ref, enrichments, variant, toWorkspacePath }): WorkspacePath {
    const name = this.toIdentifierName({ ref, enrichments, variant })
    return toWorkspacePath(`@/types/${decapitalize(name)}.generated.ts`)
  },
})
```

`ZodProjection` (in a separate file) extends `ZodBase` — the
factory result — and provides the per-instance `toString()`. The
factory wires `toIdentifierName` and `toExportPath` onto the class
as statics so the cache key can be computed without
instantiating.

`toIdentifierName` and `toExportPath` are **pure functions** of
their inputs. Given the same `ref`, they return identical
identifier names and paths. No mutation, no random suffixes, no
timestamps.

This is the load-bearing property. If `toIdentifierName` were
non-deterministic — say, by including a timestamp or a random
ID — each call to it would produce a fresh key. The cache would
miss, and the file would accumulate duplicates. A model call with
no projection options is different. `toModelContentSettings` keeps
the first name and export path for the run, so the first call
decides both.

The purity invariant is enforced by convention, not by the type
system. A generator author *could* write a non-pure
`toIdentifierName`. Doing so would silently break idempotency.

### Cache key uses both deterministically

`GenerateContext.findDefinition({ name, exportPath })` searches
by exactly those two fields. The check is:

```ts
findDefinition({ name, exportPath }): Definition | undefined {
  const file = this.#files.get(exportPath)
  if (!file) return undefined
  return file.findDefinitions({ name })?.[0]
}
```

A `Map.get` lookup, nothing more. The first registration with a
given key wins; subsequent ones return the existing entry.

The `(name, exportPath)` pair is the **only** dimension along
which definitions can collide. Two definitions with the same
name but different paths are independent. Two definitions with
different names in the same path are independent. Same name,
same path → same definition.

### `register`'s side effects are idempotent

Generators contribute to a file via `register({ imports,
destinationPath, definitions })`. Each piece of state register
manages is idempotent:

- **Imports** accumulate into `Map<module, Set<importNameKey>>`.
  A `Set` is order-insensitive and duplicate-rejecting. Registering
  the same import twice produces one entry.
- **Definitions** are added via `Map.set`, gated by `Map.has`.
  If a definition with the given identifier name already exists,
  the register call doesn't overwrite it. First-writer-wins.

The two together mean **register is safe to call multiple times
with the same arguments**. The file's state converges on one
correct value regardless of how many generators contribute it.

## Walking through a concrete scenario

Two generators, two orderings, identical output.

The setup: `gen-shadcn-form` produces a form for `CreateUser`.
The request body is a `$ref` to the component `User`. In its
constructor, the form Projection calls
`this.insert({ projection: ZodProjection, ref })` with that ref.
`gen-zod` independently iterates all schemas and produces the same
`user` Zod schema. We want the file to end up with one
`user` definition either way.

A run takes the model generators first, whatever the order of the
config. Thus, in this stack, `gen-zod` always runs first, as in
Order A. Order B shows what the cache does when the form gets to
the model first. That can happen between two generators of one kind,
which run in the order of the config.

### Order A: gen-zod first

1. The engine iterates generators. `gen-zod` runs first.
2. `gen-zod`'s `transform({ context, ref })` for `User` calls
   `context.insert({ projection: ZodProjection, ref })`.
3. Driver calls `findDefinition({ name: 'user', exportPath:
   '@/types/user.generated.ts' })`. Not found.
4. Driver creates a `ZodProjection` instance, wraps it in a
   `Definition`, and registers it. File map now contains
   `user.generated.ts → { user: Definition }`.
5. `gen-shadcn-form` runs. Its `transform` calls
   `context.insert({ projection: ShadcnForm, operation })`, which
   constructs the form Projection.
6. The constructor of the form Projection calls
   `this.insert({ projection: ZodProjection, ref })`.
7. The ref names the `User` component. Driver derives
   key `('user', '@/types/user.generated.ts')`.
8. `findDefinition` returns the existing entry from step 4. The engine
   constructs no new Projection.
9. The Driver adds the import to the form's file (`import { user } from
   '@/types/user.generated.ts'`). The form writes the name `user` in
   its output.

Final state: one `user` definition, imported by the form.

### Order B: gen-shadcn-form first

1. The engine iterates. `gen-shadcn-form` runs first.
2. `gen-shadcn-form`'s `transform` constructs the form Projection.
3. The constructor of the form Projection calls
   `this.insert({ projection: ZodProjection, ref })`.
4. `findDefinition({ name: 'user', exportPath:
   '@/types/user.generated.ts' })`. Not found.
5. Driver creates a `ZodProjection` instance, wraps it in a
   `Definition`, registers it. File map now contains
   `user.generated.ts → { user: Definition }`.
6. The Driver adds the import to the form's file.
7. `gen-zod` runs. Its `transform({ context, ref })` for `User` calls
   `context.insert({ projection: ZodProjection, ref })`.
8. Driver derives key `('user', '@/types/user.generated.ts')`.
9. `findDefinition` returns the existing entry from step 5. The engine
   constructs no new Projection.

Final state: one `user` definition, imported by the form.

### Result: identical `#files` map

Both orderings produce the same `#files` map. The Render phase
walks the map and produces the same strings. Each file in this
scenario has one generator that adds definitions to it, so the two
orderings give the same bytes.

The cache makes order irrelevant *by construction*. Generators
don't need to know about each other's existence. They can be
written and tested in isolation.

## Edge cases

### Same-name collisions across generators

What if two unrelated generators independently produce a `Foo`
definition in the same file? It depends on the insertion path:

- **Driver path** (`insert` with `ref`, `operation` or `webhook`): the
  second writer throws
  `Registered definition mismatch` via `affirmDefinition`
  (`core/dsl/operation/oas/OasOperationDriver.ts`,
  `model/ModelDriver.ts`).
  The collision is loud. Two models or two operations with one name
  are the exception. By default the second gets a counter and a
  `DUPLICATE_NAME` warning (`settings.generate.deduplicate`).
- **Params path** (`insert` with `params`, and an Index): a different
  projection class throws. Different params also throw.
- **Schema path** (`insert` with `schema` and `name`): a lookup by name
  only. The second caller gets the definition of the first.
- **Bare `register({ definitions })` path**: silent
  first-write-wins via `Map.has`. The second is dropped.

The last two are a known sharp edge. Two scenarios where it happens:

1. **Two generators that `register` the same name** (e.g., two
   generators that each register a `User` helper type). The
   first to run wins. The user typically doesn't want both
   anyway, so the collision is harmless if benign.
2. **Two `insert` calls that give one `name` to unrelated
   schemas** (see below).

The engine doesn't warn about same-name overwrites. A future
improvement would add a diagnostic for this case.

### Schemas that a generator builds

A generator gets a model in one of two ways:

- **`insert({ projection, ref })`**: the document has the schema, or
  the parser made a component from it. The ref is the identity. Strict
  integrity — all generators that insert the same ref converge. The
  `schema` of each body and response is a ref, also when the document
  has it inline.
- **`insert({ projection, schema, name })`**: the generator built the
  schema itself, for example with `operation.toParametersObject()`.
  The schema has no place in the document, so `name` is its identity.
  A model or an operation can have that name already. The engine then
  gives the schema a counter.

The integrity gap is in the second form. Two calls with different
names for the *same* schema produce two separate definitions. Two calls
with one name for *different* schemas in one file get one definition.
The engine cannot see either case, because it compares the name only.

This is a known limitation — see the [status and roadmap](status-and-roadmap.md).
The mitigation: insert with `ref` when a ref exists. For a schema that
you build, make `name` from the name of your own projection.

### Pure functions that aren't really pure

A generator's `toIdentifierName` could depend on context state
(e.g., reading `this.context.someState`), accidentally violating
purity. The cache would then miss inconsistently — sometimes
hitting, sometimes missing, depending on what state had been
mutated when. (A model call with no projection options keeps its first
answer, as described above.)

This is an anti-pattern: generator authors should treat
`toIdentifierName` and `toExportPath` as pure functions of their
inputs.

### Memoization can't work if `toString()` is non-pure

The cache returns existing `Definition` instances. Their `value`
is a Projection. The Projection's `toString()` is called once at
Render time. If a generator's `toString()` reads state that
changed between calls, the output could vary.

In practice this is rare — Projection state is initialized at
construction (via the constructor args) and immutable thereafter.
But the failure mode exists for generator authors who write
`this.someField = newValue` in `toString()`.

## See also

- [Cross-generator coordination concept](../concepts/cross-generator-coordination.md) —
  the practical walkthrough
- [Why three phases](why-three-phases.md) — Generate's invariant
  is one of three
- [API: GenerateContext](../reference/api/generate-context.md) — the
  `register`, `findDefinition` and `insert` surface
- [API: ContentSettings](../reference/api/content-settings.md) — what the
  cache key is derived from
- [Status and roadmap](status-and-roadmap.md) — the integrity
  gap of the schema form and related known limitations
- [Design philosophy](design-philosophy.md) — idempotency as a
  load-bearing principle
