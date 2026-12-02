# Projection bases

> The factory functions that build a generator's file-level Projection
> base class: `toTsModelProjectionBase` and
> `toTsOasOperationProjectionBase` (the authoring-facing veneers in
> `@skmtc/lang-typescript`) over core's `toModelProjectionBase` and
> `toOasOperationProjectionBase`.

A "Projection" is a named, file-level generated artifact. The two
projection flavors differ in their input — schema components (model)
or OAS operations — but share the same instance API. There are no named base classes to
extend directly: the factory *returns* the base class, configured
with the generator's statics. Only the types of that class and of its
instances have names (see [Types of the returned class](#types-of-the-returned-class)).

## Source

Core factories (language-blind; first argument is the language
snippet base):

- `skmtc/deno/core/dsl/model/toModelProjectionBase.ts`
- `skmtc/deno/core/dsl/operation/oas/toOasOperationProjectionBase.ts`

Lang veneers (authoring-facing; pre-bind `TsSnippet` and add the
register ergonomics):

- `skmtc/deno/lang-typescript/src/toTsModelProjectionBase.ts`
- `skmtc/deno/lang-typescript/src/toTsOasOperationProjectionBase.ts`

A third flavor exists for OpenAPI 3.1 and 3.2 webhooks — see
[webhook generators](webhook-generators.md).

## The two bases

| Factory (veneer) | Source unit | Use for |
|---|---|---|
| `toTsModelProjectionBase` | A schema component (`refName`) | Generators that produce one file per type / schema (gen-typescript, gen-zod) |
| `toTsOasOperationProjectionBase` | An OAS operation (path + method) | Generators that produce one file per endpoint (gen-shadcn-form, gen-tanstack-query) |

Every class the factories return extends the language snippet base
(`TsSnippet`, which extends core's `SnippetBase`), so Projections are
technically Snippets — but with substantial additional structure
(static methods, settings, projection-base convenience methods).

## Two layers: veneer and core factory

Generator code calls the single-argument veneer:

```ts fragment
import { toTsModelProjectionBase } from '@skmtc/lang-typescript'

export const MyBase = toTsModelProjectionBase<EnrichmentSchema>(config)
```

The veneer delegates to core's two-argument factory,
`toModelProjectionBase(base, config)`, passing `TsSnippet` as the
first positional argument — the language snippet base the returned
class extends. Core stays language-blind (the base arrives as an
opaque `LangSnippetConstructor`); the language enters the hierarchy
at its root. The veneer also parameterizes the config with
`TsIdentifierType`, so `toIdentifierType`'s return type tightens to
TypeScript's entity vocabulary, and adds the `register` /
`registerInto` methods core deliberately doesn't define (see below).

## Types of the returned class

Each factory has two named types. One is the class, with its statics.
The other is an instance, with the members that a projection reads on
`this`. Do not extend these types. Extend the class that the factory
returns.

| Factory | Class | Instance |
|---|---|---|
| `toModelProjectionBase` | `ModelProjectionBaseClass` | `ModelProjectionInstance` |
| `toOasOperationProjectionBase` | `OasOperationProjectionBaseClass` | `OasOperationProjectionInstance` |
| `toOasOperationIndexBase` | `OasOperationIndexBaseClass` | `OasOperationIndexInstance` |
| `toWebhookProjectionBase` | `WebhookProjectionBaseClass` | `WebhookProjectionInstance` |

The TypeScript veneers use the same names with a `Ts` prefix, such as
`TsModelProjectionInstance`. A veneer's instance also has the methods of
`TsProjectionRegister`: `register` and `registerInto`.

Three interfaces in core hold the members that these types share:

- `ProjectionModelInserts`: `insertModel` and `insertNormalizedModel`.
- `ProjectionOperationInserts`: `insertOperation`.
- `OasOperationBaseStatics`: the statics of the operation class and the
  Index class.

## Common shape

### Factory config object

You hand this object to the veneer (e.g.
`toTsOasOperationProjectionBase(config)`). Required vs optional
matches the source type (`OasOperationProjectionBaseConfig` in
`toOasOperationProjectionBase.ts`):

```ts
{
  id: string                                  // required — generator package name
  toIdentifierName: (args) => string          // required — pure function: the cache-key name
  toIdentifierType: (subject, context) => IdentifierType
                                              // required — the non-name identifier parts,
                                              //   e.g. () => ({ type: 'variable' })
  toExportPath?: (args) => string             // pure function: file path from input; required unless toIndex is given
  toIndex?: (args) => IndexProjection         // optional — the Index the definition goes in; its file is then the definition's file
  toEnrichmentDefaults?: (args) => E | undefined  // optional — seed values
}
```

- **`toIdentifierName`** and **`toExportPath`** are *load-bearing
  pure functions*. They produce the cache key for cross-generator
  coordination. Same inputs → same key. Both receive
  `{ ref | operation, enrichments, variant }`. A model's `ref` is
  `{ refName, refPath }` (`RefParts`). Read `ref.refName` for the name.
  Read `ref.refPath` only to tell deep targets apart.

  For a model or an operation, the engine adds a counter to the name
  when another one has it in the same scope
  (`settings.generate.deduplicate`). In a run, the static
  `toIdentifierName` of a model or operation projection class returns
  the name with that counter. The static only reads the name that the
  engine gave the definition. In three cases it returns the name as the
  config gives it:

  - outside a run
  - for a call with options
  - for a call away from its class
    (`const { toIdentifierName } = Projection`)

  The `toExportPath` of a model or operation config also gets `name`:
  the name of the definition in the run, with its counter. A config
  that builds its path from `name` thus gets the file of that name
  (`({ name }) => `` `@/models/${name}.java` ``). The static
  `toExportPath` takes `name` as an optional argument. Without it, the
  static asks `toIdentifierName` of its class when the config reads
  `name`.
- **`toIdentifierType`** returns the *non-name* parts of the
  identifier — `{ type, typeName?, exported? }`
  (`core/dsl/IdentifierType.ts`). It is context-aware and runs only
  on cache-miss; the engine assembles the full identifier as
  `lang.toIdentifier({ name: toIdentifierName(args), ...toIdentifierType(subject, context) })`.
  Under the TypeScript veneer the return is `TsIdentifierType`, whose
  `type` is bound to `TsEntityType`
  (`'variable' | 'type' | 'class' | 'interface' | 'namespace' | 'property' | 'method'`).
  For most value-producing generators this is
  `() => ({ type: 'variable' })`.
- **`toEnrichmentSchema` is not a key of a base.** Only an entry has
  it (see [entry factories](entry-factories.md)). The base takes the
  type of the enrichments as its first type argument, `E`:
  `toTsModelProjectionBase<EnrichmentSchema>(config)`. Write it on each
  base. A base with no type argument has enrichments of type
  `undefined`. A generator with no enrichments uses `EmptyEnrichments`,
  the type of `emptyEnrichmentSchema`.
- **`isSupported` is not a key of a base.** Only an entry has it
  (see [entry factories](entry-factories.md)). An insert builds the
  definition for the subject it gets and asks nothing first.
- **Caller options.** The veneers take a second type parameter,
  `ProjectionOptions` — `toTsModelProjectionBase<E, Options>(config)`
  and the operation siblings — forwarded to core's third
  (`toModelProjectionBase<E, IdType, Options>(base, config)`). It is
  typed data a calling generator passes on an insert (`{ options }`).
  When declared, `toIdentifierName`
  and `toExportPath` receive `options` next to
  `{ ref | operation, enrichments, variant }`, the constructor
  receives it, and the instance stores it as `this.options`. Options
  are part of identity: fold them into `toIdentifierName` whenever the
  output depends on them, or a cache hit built with different options
  throws `Registered definition mismatch`. Declare `T | undefined` to
  make the slot optional.

Note: **A base does not parse enrichments.** Core reads the project's
enrichment settings and parses them with the schema of the generator's
entry. The base states only the type of the result, as its type
argument. To read the enrichments outside a projection, call
[`toEnrichments`](entry-factories.md#toenrichments-made-by-the-factory)
on the generator's entry.

### Class statics produced by the factory

The factory returns a class with the following statics
(`OasOperationProjectionBaseClass` in `toOasOperationProjectionBase.ts`,
`ModelProjectionBaseClass` in `toModelProjectionBase.ts`):

| Static | Source |
|---|---|
| `id` | `config.id` |
| `type` | factory-hardcoded discriminator (`'oasOperation'` or `'model'`) |
| `toIdentifierName` | `config.toIdentifierName` |
| `toIdentifierType` | `config.toIdentifierType` |
| `toExportPath` | the Index's file when `config.toIndex` is given, else `config.toExportPath` |
| `toIndex` | `config.toIndex` |
| `toEnrichmentDefaults` | delegates to `config.toEnrichmentDefaults`; returns `undefined` when omitted |
| `lang` | inherited from the language snippet base (`TsSnippet.lang`) — the Drivers read it off the class, pre-construction |

Core reads the subject scope per item —
`enrichments[id][refName][variant]` (model),
`enrichments[id][path][method][variant]` (OAS) — plus the
run-constant `enrichments[id]._generator` and `enrichments._stack`
scopes. For a model that is not a component, the whole pointer takes
the place of `refName`.

The `type` static is the discriminator the engine's dispatcher reads
to route each entry to its loop: operations or models.

### Instance properties

- `context: GenerateContextType` — inherited from `SnippetBase`
- `settings: ContentSettings<EnrichmentType>` — computed by the
  Driver. Has `identifier`, `exportPath`, `enrichments`, `variant`.
- `operation: OasOperation` (operation base only) —
  the source operation.
- `ref: RefParts` (model base only) — the source schema's ref,
  `{ refName, refPath }`.
- `options: ProjectionOptions` — the caller's options as passed on the
  insert; `undefined` when the projection declares none.

The factory constructor injects `generatorKey` into the snippet-base
super call, so subclasses don't construct it. The key holds the
generator id, the operation or ref, and the variant.

### Instance methods

The projection-base convenience layer auto-fills `destinationPath`
from `this.settings.exportPath`:

```ts
// Operation base
insertOperation<V, E, P>(
  projection: OperationProjection<V, E, P>,
  operation: OasOperation,
  ...rest: [args?: { noExport?: boolean; variant?: string; options?: P }]
): Inserted<V, E>

// All bases
insertModel<V, E, P>(
  projection: ModelProjection<V, E, P>,
  ref: RefParts,  // an OasRef fits; toSchemaComponentRef(name) for a component name
  ...rest: [args?: { noExport?: boolean; variant?: string; options?: P }]
): Inserted<V, E>

insertNormalizedModel<V, S, E, P>(
  projection: NormalizedModelProjection<V, E, P>,
  args: { schema: S, fallbackName: string },  // ← no destinationPath needed
  ...rest: [args?: { noExport?: boolean; variant?: string; options?: P }]
): InsertNormalizedModelReturn<V, S>
```

These delegate to the corresponding methods on `GenerateContext`,
filling in `destinationPath: this.settings.exportPath`. Generator
code typically uses these wrappers rather than the underlying
context methods directly.

`P` is the peer's declared options type. The trailing argument is
optional when the peer declares no options (an `options` key is then a
type error) and required when it does — the `ProjectionOptionsRest`
type in `@skmtc/core` encodes that rule.

`defineAndRegister` is not a method of a projection. To build a
`TsDefinition` and register it, call the function
`defineAndRegister(context, args)` from `@skmtc/lang-typescript` with
`this.context`. Its `args` must have a `destinationPath`
(`TsDefineAndRegisterArgs`, `lang-typescript/src/register.ts`).

### `register` lives on the lang veneer — core defines none

Core's factories deliberately define **no** `register` — register
ergonomics are typed by each language's concise vocabulary, which
core can't name. The override lives in the language package's
projection-base veneer (`toTsModelProjectionBase` and its siblings),
which adds two methods:

```ts
// Own-file: destinationPath is always this projection's settings.exportPath
register(args: TsRegisterArgs): void

// Explicit cross-file path
registerInto(destinationPath: string, args: TsRegisterArgs): void
```

`TsRegisterArgs` (`lang-typescript/src/register.ts`) has
`imports?`, `reExports?`, `definitions?`, `custom?` — and *no*
`destinationPath`. Both methods delegate to the lang package's
`register` *function*, which converts the concise import form into
`TsImport` objects, creates the destination `TsFile` on first write,
and hands pure data to the neutral `context.register` — whose
argument type is `ContextRegisterArgs`
(`core/context/generateTypes.ts`): standardized `ImportBase[]` /
`ReExportBase[]` / `DefinitionBase[]` plus a required
`destinationPath: string`.

Snippets sit one level down: `TsSnippet.register` takes
`TsRegisterArgs & { destinationPath: string }` — a snippet has no
`settings.exportPath`, so the parent must supply the target file
explicitly.

Mechanical consequence on a Projection:

```ts
class MyProjection extends MyGenBase {
  constructor(args) {
    super(args)

    // ✅ Correct: no destinationPath. register targets the
    //   projection's own export file.
    this.register({
      imports: { 'my-runtime-lib': ['someHelper'] }
    })

    // ❌ Fails typecheck: TS2353 — 'destinationPath' does not exist
    //   in type 'TsRegisterArgs'. Use registerInto for another file.
    this.register({
      imports: { 'my-runtime-lib': ['someHelper'] },
      destinationPath: this.settings.exportPath
    })
  }
}
```

`register` removes the caller's ability to choose `destinationPath`
because a Projection has a single legitimate default target file —
its own `settings.exportPath`. Writing into a file the Projection
doesn't own is an explicit act, spelled `registerInto(path, args)`.

## Factory functions

The factories take a configuration object and return a class
constructor. Generator authors call the factory to produce a base
class, then extend it.

### `toTsOasOperationProjectionBase<E>(config)`

```ts
// gen-shadcn-form/src/base.ts (abridged; real source)
import { camelCase, capitalize, toMethodVerb, withVariant } from '@skmtc/core'
import { toTsOasOperationProjectionBase } from '@skmtc/lang-typescript'
import type { EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

export const ShadcnFormBase = toTsOasOperationProjectionBase<EnrichmentSchema>({
  id: denoJson.name,

  toIdentifierName({ operation, variant }): string {
    const verb = capitalize(toMethodVerb(operation.method))
    const base = `${verb}${camelCase(operation.path, { upperFirst: true })}Form`

    return withVariant(base, variant)
  },

  toIdentifierType: () => ({ type: 'variable' }),

  toExportPath({ operation, enrichments, variant }): string {
    const name = this.toIdentifierName({ operation, enrichments, variant })

    return `@/forms/${name}.generated.tsx`
  }
})
```

The returned base is then extended by the actual Projection class:

```ts
class ShadcnForm extends ShadcnFormBase {
  constructor(args: OasOperationProjectionConstructorArgs<EnrichmentSchema>) {
    super(args)
    // ...
  }

  override toString(): string {
    return `...`
  }
}
```

### `toTsModelProjectionBase<E>(config)`

Same shape but the parameter is `{ ref, enrichments, variant }`
instead of `{ operation, enrichments, variant }`. Used for
generators that produce one file per schema component.

`ref` is the model's `RefParts`: `{ refName, refPath }`. A component's
`refPath` is `#/components/schemas`. A ref into a `$defs` entry or a
property has a deeper `refPath`, and its own model. Code that holds only
a component's name builds its ref with `toSchemaComponentRef(refName)`
from `@skmtc/core`.

```ts
// gen-zod/src/base.ts (real source)
import { camelCase, decapitalize } from '@skmtc/core'
import { toTsModelProjectionBase } from '@skmtc/lang-typescript'
import type { EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

export const ZodBase = toTsModelProjectionBase<EnrichmentSchema>({
  id: denoJson.name,

  toIdentifierName({ ref }): string {
    return decapitalize(camelCase(ref.refName))
  },

  toIdentifierType: () => ({ type: 'variable' }),

  toExportPath({ ref, enrichments, variant }): string {
    const name = this.toIdentifierName({ ref, enrichments, variant })

    return `@/types/${decapitalize(name)}.generated.ts`
  }
})
```

## Pure function requirement

`toIdentifierName` and `toExportPath` **must be pure functions** of
their inputs:

- No `this`-side state. (Hence why they're static — `this` isn't an
  instance.)
- No async. Synchronous return.
- No environmental reads (no `Date`, `Math.random`, `process.env`,
  etc.).

The reason: their outputs become the cache key for cross-generator
coordination. If `toIdentifierName(args)` returned different names
on successive calls, the cache would lose its uniqueness invariant
and the order-independence guarantee would break.

The engine relies on this for models. With no projection options,
`toModelContentSettings` calls the two statics once in a run for each
projection, ref and variant. It keeps the name and the export path and
uses them again.

`toIdentifierType` is deliberately *not* under this constraint: it
receives the `context` and runs only on cache-miss, so it may derive
the declaration type from the resolved schema.

The purity invariant is **convention-enforced, not type-enforced**.
The TypeScript type signature doesn't prevent impurity; relying on
convention is the cost of the design choice.

See [cross-generator-coordination concept](../../concepts/cross-generator-coordination.md#identifier-and-exportpath-are-pure-functions).

## Instance construction

The Projection's constructor signature varies by base
(`dsl/operation/oas/types.ts`, `toModelProjectionBase.ts`):

```ts
// Operation projection
type OasOperationProjectionConstructorArgs<E = undefined> = {
  context: GenerateContextType
  settings: ContentSettings<E>
  operation: OasOperation
}

// Model projection
type ModelProjectionArgs<E = undefined> = {
  context: GenerateContextType
  settings: ContentSettings<E>
  ref: RefParts
}
```

The Driver constructs the Projection with these args; generators
write the constructor body that:

1. Calls `super(args)`
2. Composes with peer generators via `insertOperation` /
   `insertNormalizedModel`
3. Registers imports via `this.register({ imports })` (own-file;
   `registerInto` for any other file)

## Common questions

### Why static methods instead of methods on the instance?

`toIdentifierName` and `toExportPath` are called by the Driver
*before* the Projection instance exists — the Driver needs them to
compute the cache key, which determines whether to construct the
instance at all. Static-on-class is the right shape for "available
without an instance."

### Can I override `toIdentifierName` per instance?

No. The static methods are bound to the class via the factory.
Per-instance variation would defeat the cache-key purity invariant
(different instances would compute different names for the same
input, breaking memoization).

If you need per-operation variation in identifier shape, encode it
in `toIdentifierName({ operation, enrichments, variant })` — make
the function branch on properties of the operation or enrichment
payload.

### What if I want to extend an existing projection base?

You can extend the class produced by the factory, but the static
methods are bound at factory time — overriding them in a subclass
is brittle (the cached factory-produced methods take precedence in
most paths).

The cleanest pattern is to use the factory directly with your own
configuration. If you're extending a stock generator, clone-then-
edit `src/base.ts` rather than subclassing.

### What's the relationship between the projection base's `insertOperation` and `GenerateContext.insertOperation`?

The projection-base method wraps the context method, auto-filling
`destinationPath` from `this.settings.exportPath`. So:

```ts
this.insertOperation(Peer, op)
// ≡
this.context.insertOperation({
  projection: Peer,
  operation: op,
  destinationPath: this.settings.exportPath
})
```

Generators almost always use the projection-base form because it
reads cleaner and gets the destination right by default.

### How does a projection register a Definition directly?

Call the function `defineAndRegister` from `@skmtc/lang-typescript`:

```ts
defineAndRegister(this.context, {
  identifier,
  value,
  destinationPath: this.settings.exportPath
})
```

Use it in the rare case where you register a Definition without a peer
Projection. Examples are a constants table and a default-values
object. They must render as `export const X = ...`, but they do not
need a Projection of their own. Always give a `destinationPath`.

Direct `defineAndRegister` bypasses cross-generator coordination
(the resulting Definition isn't discoverable via `insertOperation`
from other generators). Use only for definitions that don't need
cross-generator discoverability.

## Related types

```ts
// Constructor argument shapes
type OasOperationProjectionConstructorArgs<E = undefined> = {
  context: GenerateContextType
  settings: ContentSettings<E>
  operation: OasOperation
}

type ModelProjectionArgs<E = undefined> = {
  context: GenerateContextType
  settings: ContentSettings<E>
  ref: RefParts
}

// Static-method argument shapes (OAS shown; model swaps operation → ref)
type ToOasOperationIdentifierNameArgs<E = undefined> = {
  operation: OasOperation
  enrichments: E
  variant: string
}

type ToOasOperationExportPathArgs<E = undefined> = {
  operation: OasOperation
  enrichments: E
  variant: string
}
```

## See also

- [API: SnippetBase](dsl-snippet-base.md) — what projection bases extend
- [API: GenerateContext](generate-context.md) — what the projection-base methods delegate to
- [API: Identifier](dsl-identifier.md) — `toIdentifierName` / `toIdentifierType` and the identifier data model
- [API: ContentSettings](content-settings.md) — what `settings` carries
- [Projections and Snippets concept](../../concepts/projections-and-snippets.md) — the two-level model
- [Cross-generator coordination concept](../../concepts/cross-generator-coordination.md) — pure functions and the cache
- [Authoring tutorials](../../authoring/tutorials/02-authoring-a-model-generator.md) — building on these bases end to end
