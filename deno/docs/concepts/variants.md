# Variants

A **variant** is a named axis below `(operation, method)` (operations)
or `refName` (models) along which
a single source item can produce *N* Definitions instead of one.
Variants are how Skmtc handles a consumer whose UI or runtime
produces multiple artifacts from a single endpoint or schema. The
common cases:

- **section-edit forms** for a broad `PATCH` endpoint
- **wizard-step flows** for multi-step `POST`s
- **mock-scenario flavours** (`success` / `error` / `slow`) for a
  single mocked route
- **coercive vs strict** zod schemas for the same component model

## TL;DR

- Variants live one level deeper than the pre-variants enrichment
  leaf:
  - OAS:    `enrichments[generatorId][path][method][variantName]`
  - Model:  `enrichments[generatorId][refName][variantName]`
- `'main'` is always present. If the consumer writes any variants at
  all without `'main'`, the engine throws at start.
- A generator becomes **variants-aware** when its `toIdentifierName`
  reads `variant` and folds it into the returned name (typically via
  `withVariant(base, variant)`). Variants-unaware generators destructure
  the arg and ignore it.
- Cross-generator `insert` defaults to
  `'main'`. Pass an explicit non-`'main'` variant only when you know
  the peer declares it; the Driver throws otherwise.
- Variants are the project author's axis, declared in enrichments.
  Caller *options* (`{ options }` on an insert) are the calling
  generator's axis: typed data the peer declares on its base factory
  and folds into its name. Use a variant for a shape the project
  chooses; use options for a shape the calling generator decides per
  call.
- Variants are local to the variants-aware generator. The form
  generator can have `customer` / `location` variants without
  `gen-zod`, `gen-typescript`, or `gen-tanstack-query` knowing
  variants exist. The zod-variants generator can have `coercive`
  variants without operation generators threading them — operation
  callers stay on `'main'` unless they opt in.

## What problem the variant axis solves

A single OpenAPI operation can map to several distinct UI artifacts.
A broad `PATCH /v2/quoting/quotes/{quoteId}` body with 11 fields is
naturally split, in a FieldPlan-style UI, across 5+ section-edit pages
— each editing 1–2 fields against the same endpoint. Pre-variants,
Skmtc assumed a 1:1 between operation and Definition: one form per
`(operation, method)`. Producing N forms from one endpoint required
hand-coding the extras.

The same 1:1 problem exists for models: a `Customer` component schema
might naturally produce *both* a strict zod schema (for JSON bodies)
*and* a coercive variant (`z.coerce.*` for query-param parsing). One
schema, two emitted modules.

The 1:1 leaked across three layers — the enrichment shape, the
`toIdentifierName` / `toExportPath` cache key, and the engine's
per-item dispatch — and meant everything past the first artifact
stayed hand-coded.

The variant axis lifts that 1:1 to 1:N. One operation (or one
refName), N Definitions, each labelled by a string variant name.
The variant flows through:

- **Enrichment routing** — variant names are the keys one level
  deeper than the pre-variants leaf (both operation and model arms).
- **The engine's per-item dispatch** — `#runSubjects` has a nested
  `forEach` over the variants of each item.
- **`ContentSettings.variant`** — every Projection's settings bag
  carries the variant it was constructed for.
- **`toIdentifierName`, `toExportPath`, `transform`,
  `isSupported`, `toPreviewModule`**
  — every callback that runs per `(item, variant)` receives the
  variant string. Models' `transform` and `toPreviewModule`
  receive it too.
- **`GeneratorKey`** — `variant` is the last segment. An operation
  key has 4 segments (`id|path|method|variant`). A model key has 3
  segments (`id|modelKey|variant`). The `modelKey` is a component's
  `refName`, or the whole pointer of any other model.
- **`StackTrail`** — each variant adds the frames `variant` and
  `<name>` after the item frames (`[<root>, <gen-id>, <path>, <method>,
  'variant', <name>]` for operations; `[<root>, <gen-id>, <refName>,
  'variant', <name>]` for models).
- **Manifest source** — `OasOperationSource` and `ModelSource` both carry the variant; one manifest entry per
  `(item, variant)`.

## The six invariants

These hold the design together. If implementation hits a snag and
decisions need re-making, preserve these.

### 1. Variants are an enrichment-level routing axis

They aren't a separate config block, a magic field on operations, or
a side-channel. The level one step deeper than today's leaf IS the
variant. The engine reads variants by `Object.keys` on that level.
No introspection, no `typeof` check, no shape guessing.

### 2. `'main'` is always present

Every operation that any generator processes has a `'main'` variant.
If the consumer didn't write enrichments at all for a `(generator,
operation)`, the engine dispatches a single pass with `variant:
'main'` and an empty umbrella. A `subject` that the generator declares with
`setting` is then `nothing`. If the consumer wrote any
variant keys, `'main'` MUST be among them — the engine throws at
start with `"must include a 'main' variant"` otherwise.

The throw is intentional. Allowing missing `'main'` would force the
engine to introspect every enrichment block to decide whether to
inject one synthetically, and would force cross-gen
`insert` to fall back silently when the requested variant
didn't exist on the peer. The always-present invariant turns both
into impossible-by-construction properties.

### 3. The cache key stays narrow

`(name, exportPath)` remains the `findDefinition` cache key. Variant
is added to `GeneratorKey` (the trailing segment), not to the cache
key.

This is deliberate. A variants-aware generator that forgets to fold
`variant` into `toIdentifierName` produces TWO Definitions with the same
`(name, exportPath)` cache key — the second variant's `findDefinition`
hits the cached entry from the first variant, and the Driver's
`affirmDefinition` integrity check compares `generatorKey`s, sees the
trailing `|main` vs. `|customer` mismatch, and throws
`"Registered definition mismatch"`. Loud, consumer-visible failure
beats a silently doubled `export const Foo` ending up in one file.
The operation Driver (4-segment keys) and the model Driver (3-segment
keys with the variant in slot 3) throw it when
`settings.generate.deduplicate` is `none`. With the default,
`increment`, the second variant gets a counter (`Foo2`) and a
`DUPLICATE_NAME` warning, which shows the same fault. A webhook gets
no counter: its second variant always fails with
`"Registered definition mismatch"`.

One fault is silent. When `transform` does not pass `variant` to
`insert`, each call inserts the `main` Definition. The later calls
find it in the cache with the same `generatorKey`. The run reports
success, and the other variants have no output. The two steps are thus
separate: pass `variant` to the `insert`, and fold it into the name.

### 4. Variants are local to the variants-aware generator

Adopting variants in one generator does not require the ecosystem to
be variants-aware. Peers default to `'main'` regardless of the
caller's variant. The form generator can have `description` /
`validity` variants without `gen-zod`, `gen-typescript`, or
`gen-tanstack-query` knowing variants exist — each peer is invoked
with `'main'`, its single Definition is shared across all variants
of the caller, and each variant's file gets an import to that shared
Definition.

### 5. Variant mismatches throw

A caller can pass a `variant` to `insert` that the peer does not have in
its enrichments. The Driver then throws (`assertPeerVariantExists`), and
the message lists the available variants. Same for missing-
`main` at engine start. Loud failures replace silent wrong-output.

### 6. Variant names are kebab-case, case-sensitive at runtime

A variant name is lowercase ASCII letters and digits joined by single
hyphens, with a letter in the first word:
`^[a-z0-9]*[a-z][a-z0-9]*(-[a-z0-9]+)*$`. Core exports this pattern as
`variantNameRegex`, and applies it in four places:

- A run stops when a key of the variant level is not a variant name.
  The message names each such key:
  `have a variant name that is not valid: lineItems`.
- The entry's `toVariants` can give such a name. The seed of that
  subject then has `main` only. The result has a `RUN_FAILED` issue for
  the generator.
- The JSON Schema of the config marks such a key in an editor.
- An insert with `variant` stops the run when the value is not a
  variant name.

The rule removes the usual collision: `withVariant('Form', 'line-items')`
produces `'FormLineItems'`, and a variant named `lineItems` would give
the same suffix. It also keeps a space or a dot out of the identifiers
and the file names that `withVariant` makes.

One collision stays. A word that starts with a digit has no capital, so
`line-2` and `line2` both give `FormLine2`. The engine reports two such
variants of one subject as it reports any two definitions with one name.

A name of digits only, such as `2`, is not a variant name. The engine
would run it before `main`, and `withVariant` would give it the name of
a counter (`Form2`).

The check for `main` comes first. A value with no variant level thus
still gets the message `must include a 'main' variant`.

## Lifecycle: how a variant flows through the engine

For an operation with enrichment `{ main: {…}, customer: {…} }`
under `gen-shadcn-form`:

1. **Engine** (`GenerateContext.#runSubjects`) reads
   `enrichments[id][path][method]`, computes the variant list via
   `toVariantList` (`['main', 'customer']`), and runs an inner
   `forEach` over them.
2. For each variant, the engine adds the frames `variant` and
   `<name>` to the `StackTrail`. Then it invokes the generator's `transform({
   context, operation, variant })`.
3. `transform` typically calls `context.insert({ projection:
   ShadcnForm, operation, variant })`. The variant flows into the
   Driver.
4. **Driver** (`OasOperationDriver`) stores `variant` on the
   instance, asserts the peer declares it (always succeeds when
   `variant === 'main'`; otherwise checks the peer's enrichment
   block), and calls `context.toOperationContentSettings({operation,
   projection, variant})`.
5. **Context** parses the enrichments of the variant with the schema
   of the generator's entry. It calls the projection's
   `toIdentifierName` and `toExportPath` with the enrichments and the
   variant. It calls `toIdentifierType` for the other identifier parts.
   Then it makes a `ContentSettings` with the variant, and returns it
   to the Driver.
6. **Projection constructor** runs with `args.settings.variant`
   already populated. When it inserts a schema that it built, it makes
   `name` from `settings.identifier.name`. Thus `withVariant` also puts
   the variant in that name.
7. **Definition registration** stamps `generatorKey` from
   `toOasOperationGeneratorKey({generatorId, operation, variant})`,
   a 4-segment string with the variant as the trailing segment.

The model arm is structurally identical with three substitutions.
`#runSubjects` reads `enrichments[id][refName]`.
`context.toModelContentSettings({ref, projection, variant})`
builds the settings. The registered `generatorKey` is
`toModelGeneratorKey({generatorId, ref, variant})`, a 3-segment
string ending in the variant.

## When NOT to use variants

Cross-cutting per-operation overrides are NOT variants:

- A global `title` override for one form → that's an enrichment
  field on the form's per-variant inner schema, not a separate
  variant.
- A theme override (`darkMode: true`) for one form → enrichment field.
- A language override for one operation → enrichment field.

Variants partition output into distinct Definitions. Enrichments
parameterise a single Definition's content. The test: would the
consumer want N distinct generated files (variants) or one
parameterised file (enrichment)?

## Cross-generator behaviour

The most common pattern: a variants-aware form composes with several
variants-unaware peers (`TanstackQuery`, `TsProjection`,
`ZodProjection`).

```ts
class FormProjection extends FormBase {
  constructor(args) {
    super(args)

    // Default 'main' — both 'main' and 'customer' variants of this
    // form land on the same TanstackQuery Definition (cache hit on
    // the second call). The peer's import is registered to each
    // variant's file independently.
    const hookName = this.insert({
      projection: TanstackQuery,
      operation: args.operation
    }).toName()
    // …
  }
}
```

The peer Definition is registered exactly once; the peer's import is
registered to BOTH variant files. Test that pins this:
`core/context/GenerateContext.cross-variant.test.ts`.

To get a peer Definition for each variant, add
`variant: this.settings.variant` to the `insert` call. Do this only when
the peer is variants-aware AND declares the variant in its own
enrichment block. If it does not, the Driver throws.

## Worked example

A FieldPlan section-edit case. One `PATCH /v2/quoting/quotes/{quoteId}`
endpoint, three section-edit forms.

**`skmtc.config.json`:**

```jsonc
{
  "settings": {
    "enrichments": {
      "@skmtc/gen-shadcn-form": {
        "/v2/quoting/quotes/{quoteId}": {
          "patch": {
            "main":     { "title": "Edit Quote" },
            "customer": { "title": "Customer details", "fields": [/* … */] },
            "location": { "title": "Property location", "fields": [/* … */] }
          }
        }
      }
    }
  }
}
```

**Generated files** (after `skmtc generate`):

```
@/forms/PatchQuotesQuoteIdForm.generated.tsx           ← 'main' variant
@/forms/PatchQuotesQuoteIdFormCustomer.generated.tsx   ← 'customer' variant
@/forms/PatchQuotesQuoteIdFormLocation.generated.tsx   ← 'location' variant
@/services/usePatchQuotesQuoteId.generated.ts          ← shared TanstackQuery hook
@/types/quoteUpdate.generated.ts                       ← shared body type
```

Each variant gets its own form file. In that file, the type of the
form's props has the name of the variant
(`PatchQuotesQuoteIdFormCustomerProps`). The body type and the
TanstackQuery hook have one Definition each, and all three form files
import them. The body is a ref to a component (`QuoteUpdate` in this
example), so each form inserts the same model.

## Worked example — model variants

A `gen-zod-variants` generator emits both a strict and a coercive
zod schema for the same component model.

**`skmtc.config.json`:**

```jsonc
{
  "settings": {
    "enrichments": {
      "@scope/gen-zod-variants": {
        "Customer": {
          "main":     { "coerce": false },
          "coercive": { "coerce": true }
        },
        "Order": {
          "main":     { "coerce": false },
          "coercive": { "coerce": true }
        }
      }
    }
  }
}
```

**Generator `toIdentifierName` / `toExportPath` (variants-aware):**

```ts
toIdentifierName: ({ ref, variant }) =>
  withVariant(`${ref.refName}Schema`, variant),
toIdentifierType: () => ({ type: 'variable' }),
toExportPath: ({ ref, variant, toWorkspacePath }) =>
  toWorkspacePath(`@/schemas/${withVariant(ref.refName, variant)}.generated.ts`)
```

**Generated files** (after `skmtc generate`):

```
@/schemas/Customer.generated.ts            ← 'main' variant (strict)
@/schemas/CustomerCoercive.generated.ts    ← 'coercive' variant (z.coerce.*)
@/schemas/Order.generated.ts
@/schemas/OrderCoercive.generated.ts
```

Inside the Projection, branch on `this.settings.variant === 'coercive'` to
pick `z.coerce.number()` vs `z.number()`. Or read the setting:
`this.settings.enrichments.subject.map(({ coerce }) => coerce).valueOr(false)`.
An operation generator that needs the coercive flavour
for query-param parsing calls
`this.insert({ projection: ZodVariants, ref, variant: 'coercive' })`;
`assertPeerVariantExists` throws loudly if the consumer didn't declare
that variant for the requested model.

## Variants that the document gives

The consumer declares variants in the config. Some variants come from
the document: an operation with two commands, or a model with two
forms. The generator does not add these in a run. It puts them in the
seed, and the seed goes into the config before the run.

1. The entry names the variants of a subject in `toVariants`. `main` is
   always one of them.
2. Core calls `toEnrichmentDefaults` one time for each name, and writes
   each result under that name in the seed.
3. The seed goes into `settings.enrichments`. The hub saves it into the
   config of a project. `skmtc generate` does not: copy
   `enrichmentDefaults` from `skmtc describe --json` into the config.
4. The run reads the keys of the subject, as for each other variant.

```ts fragment
toOasOperationEntry({
  // One variant for each command that the document gives the operation.
  toVariants: ({ operation }) => toExtraCommandNames(operation),
  toEnrichmentDefaults: ({ operation, variant }) => toCommandDefaults(operation, variant),
  transform({ context, operation, variant }) {
    context.insert({ projection: Command, operation, variant })
  }
})
```

Do not loop over these in `transform`. A loop gives the definitions no
place in the config, so the consumer cannot change or remove one of them.

A run does not call `toVariants`. A config with no seed has only `main`
for such a subject. Under `skmtc generate`, the other definitions are
absent until the seed is in the config. See
[entry factories](../reference/api/entry-factories.md).

## Authoring a variants-aware generator

Fold the variant axis into `toIdentifierName` / `toExportPath` — each
variant needs its own cache key, and the Driver throws on a mismatch —
and read the per-variant leaf off `this.settings.enrichments`.
The canonical implementation is
[`skmtc-generators/gen-shadcn-form`](https://github.com/skmtc/skmtc-generators/tree/main/gen-shadcn-form)
post-`@skmtc/core@0.5.0`.

## Cross-references

- How-to: [skip or include operations](../using/how-to/skip-or-include-operations.md) — the per-variant skip/include shape.
- Concept: [`cross-generator-coordination.md`](./cross-generator-coordination.md) — how peers default to `'main'`.
- Concept: [`projections-and-snippets.md`](./projections-and-snippets.md) — `ContentSettings.variant`.
- Reference: `reference/settings/enrichments-shape.md` — the variant level in the routing diagram.
