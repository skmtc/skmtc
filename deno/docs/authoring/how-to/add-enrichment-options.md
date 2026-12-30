# How to add enrichment options

> Extend a cloned generator's enrichment schema to expose new
> user-facing options in `skmtc.config.json`.

## When to use this

You want users to override some behavior of your cloned generator
without further code changes. The mechanism is
[enrichments](../../concepts/enrichments.md) — per-operation
configuration passed from `skmtc.config.json` to the Projection.

## Prerequisites

- The generator cloned into your project.
- Light familiarity with [Valibot](https://valibot.dev/) (the
  validation library Skmtc uses for enrichment schemas).

## Steps

### Edit `gen-x/src/enrichments.ts`

The file declares a Valibot schema via `toEnrichmentSchema`. The
schema is the **three-scope enrichment umbrella** — an object with
`subject`, `generator`, and `stack` keys — not a flat object of your
fields. Your per-item options live under `subject`; the two
run-constant scopes (`generator`, `stack`) are declared
`v.undefined()` when you don't use them.

```ts
// A generator with no enrichments, such as gen-msw: it re-exports
// core's empty umbrella.
import { emptyEnrichmentSchema, type EmptyEnrichments } from '@skmtc/core'
export const toEnrichmentSchema = () => emptyEnrichmentSchema
export type EnrichmentSchema = EmptyEnrichments
```

`emptyEnrichmentSchema` is the umbrella with all three scopes
`v.undefined()`. `toEnrichmentSchema` is a **required** field of the
entry config, and only of the entry config. The enrichments of a
generator are under its id, so the schema is the generator's. Each
projection base states only the type, as its type argument.

`skmtc create` writes `toEnrichmentSchema: () => emptyEnrichmentSchema`
in `src/mod.ts` and no `enrichments.ts`. Create the file, and import
`toEnrichmentSchema` from it in `mod.ts`.

### Add Valibot fields under `subject`

Put the fields users can set per item under `subject`. Wrap each
field they can omit in `setting(...)`. Keep `generator` and
`stack` as `v.undefined()` unless you use those scopes:

```ts
import * as v from 'valibot'
import { setting } from '@skmtc/core/setting'

// The per-item leaf — what a user writes for one model/operation.
export const zodSubject = setting(
  v.object({
    description: setting(v.string()),
    strict: setting(v.boolean())
  })
)

// The three-scope umbrella. This generator only reads `subject`.
export const enrichmentSchema = v.object({
  subject: zodSubject,
  generator: v.undefined(),
  stack: v.undefined()
})

export type EnrichmentSchema = v.InferOutput<typeof enrichmentSchema>
export const toEnrichmentSchema = () => enrichmentSchema
```

`setting(schema)` changes only what the generator gets. The user can
leave the key out of `skmtc.config.json`, or write a plain value. The
generator gets a [`Maybe`](../../reference/glossary.md#maybe): a
`Present` with the value, or `nothing`. The key is always there.

For a field with a default value, write `v.optional(schema, value)`.
The generator then gets a plain value, because the field is never absent.

`gen-zod` is built on `toTsModelProjectionBase`, so the subject
routing path is `enrichments[generatorId][refName][variant]`. The
trailing `variant` level is `'main'` by default and **must be present**
whenever any variant is declared. Users write the subject leaf
directly under the variant key:

```jsonc
{
  "enrichments": {
    "@skmtc/gen-zod": {
      "User": {
        "main": { "description": "A user account", "strict": true }
      }
    }
  }
}
```

For OAS operation generators (`toTsOasOperationProjectionBase`) the
subject path is `enrichments[generatorId][path][method][variant]`. The two
run-constant scopes, when used, live at `enrichments[generatorId]._generator`
and the top-level `enrichments._stack`. See
[enrichments shape](../../reference/settings/enrichments-shape.md)
for the routing details.

### Consume in the Projection

`this.settings.enrichments` is the parsed umbrella. Read your per-item
options off its `subject` scope in the constructor:

```ts
// In ZodProjection.ts
constructor({ context, ref, settings }: ModelProjectionArgs<EnrichmentSchema>) {
  super({ context, ref, settings })

  const { subject } = this.settings.enrichments

  // The definition writes the `description` of its projection as JSDoc.
  this.description = subject.map(({ description }) => description)
  this.isStrict = subject.map(({ strict }) => strict).valueOr(false)
}

override toString(): string {
  return `z.${this.isStrict ? 'strictObject' : 'object'}({ ... })`
}
```

`subject` is a `Maybe`, and so is each `setting` in it. `map` reads
through both, and `valueOr` gives the fallback for an absent setting.
(The `generator` and `stack` scopes, if you declared them, read the same
way — `this.settings.enrichments.generator` / `.stack`.)

Do not test a setting with `if (strict)`, `strict ?? false` or
`subject?.strict`. A `Maybe` is an object, so these tests can compile and
give the wrong answer. For a yes or no, call `isNothing()`.

### Optional companions on the entry

Three entry fields refine how tooling treats the schema; none is
needed for generation. `supportsVariant: () => true` says the
generator accepts extra variants under the subject key.
`toEnrichmentDefaults` seeds default values from the schema for an
editor to persist. `toVariants` names the variants that the seed has
for a subject, when the document gives it more than `main`.
`v.title('Label')` on a field names it in a form.
See [entry factories](../../reference/api/entry-factories.md).

Add `v.description('…')` to each setting, in a `v.pipe` on its schema:

```ts
name: setting(v.pipe(v.string(), v.description('The name of the model.')))
```

The CLI makes a JSON Schema of each project's config from your schema
(see [config-schema](../../reference/cli/config-schema.md)). An editor
shows the description where the consumer writes the value. A comment
in `enrichments.ts` does not reach the consumer.

### Document for users

Add the schema fields to your generator's README. If this is an
internal clone, write a project-local README at
`.skmtc/<project>/<gen>/README.md` so future maintainers know
what enrichments exist.

### Regenerate

```bash
skmtc generate my-project
```

`generate` rebuilds the bundle from your edited source first.

Then add some test enrichments to `skmtc.config.json` and verify the
output reflects them.

## Verification

Set an enrichment in `.skmtc/<project>/.settings/skmtc.config.json`
(the subject leaf under the `main` variant). The old name of this
file, `client.json`, still works, but the CLI reports it as
deprecated. To move to the new name, run
`skmtc migrate config <project>`.

```jsonc
{
  "settings": {
    "enrichments": {
      "@skmtc/gen-zod": {
        "User": {
          "main": { "description": "test description" }
        }
      }
    }
  }
}
```

Regenerate. Inspect the User schema's output — the JSDoc should
appear above the declaration.

## Troubleshooting

- **Enrichment silently ignored** — Read `manifest.enrichmentWarnings`
  first: a key the schema drops and a routing path nothing consumed
  are both reported there, with a suggestion. Most common causes:
  schema-key typo, or the fields declared on the umbrella root
  instead of under `subject`.
- **The run fails with `must include a 'main' variant`** — a value in
  `skmtc.config.json` sits directly under the item key instead of under
  `[…][variant]`, so its keys were read as variant names. Nest it
  under `main`.
- **The run fails with `Enrichments for '<generator>' do not match its
  enrichment schema`.** A required field is missing or a type
  doesn't match. The run writes no files, and the files of the last
  good run stay. `skmtc generate` prints the error, and the message
  names each wrong value's place in `skmtc.config.json`. Use
  `setting(...)`, or `v.optional(schema, value)`, for everything that
  can reasonably default.
- **Changes not visible after edit** — Check that you edited the
  clone the project's `deno.json` points at. `generate` builds the
  bundle again when a file of that source changed.

## Forwards compatibility

Adding new optional enrichment fields is **always safe**. Old
`skmtc.config.json` files (without your new fields) keep working —
they just don't get the new behavior. Removing or changing
existing fields is a breaking change.

## The umbrella in depth

### How enrichments are declared

Each generator declares ONE **composite** schema covering all three scopes —
`v.object({ subject, generator, stack })` — in `gen-x/src/enrichments.ts`. Each
member describes the leaf at that scope; unused scopes are declared
`v.undefined()`:

```ts
// gen-shadcn-form/src/enrichments.ts
import * as v from "valibot";
import { lensInputModuleType, moduleSelect, setting } from "@skmtc/core";

// Text that the output shows. An empty text is a value, so the schema refuses it.
const shownText = v.pipe(v.string(), v.minLength(1));

export const formFieldItem = v.object({
  // `moduleSelect` is the field binding: `schemaPath` (the join key) plus an
  // optional consumer component bound to the field's lens.
  moduleSelect: v.pipe(moduleSelect(lensInputModuleType), v.title("Input")),
  label: setting(shownText),
  placeholder: setting(v.string()),
  references: setting(v.string()),
});

// The subject-scoped leaf — the per-operation form override.
export const formSchema = setting(
  v.object({
    title: setting(shownText),
    description: setting(shownText),
    submitLabel: setting(shownText),
    fields: setting(v.array(formFieldItem)),
  }),
);

// The three-scope enrichment umbrella. This generator only consumes the
// subject scope; `generator` / `stack` are unused (declared `v.undefined()`).
export const enrichmentSchema = v.object({
  subject: formSchema,
  generator: v.undefined(),
  stack: v.undefined(),
});

export type EnrichmentSchema = v.InferOutput<typeof enrichmentSchema>;
export const toEnrichmentSchema = () => enrichmentSchema;
```

`toEnrichmentSchema` is **required** on the entry factory. The engine
parses the umbrella of each projection of the generator with it (see
[how routing works](#how-routing-works-at-generate-time)). The projection
base takes the type only, as its type argument:

```ts
// gen-shadcn-form/src/mod.ts
export const ShadcnFormEntry = toOasOperationEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,
  // ...
});
```

```ts
// gen-shadcn-form/src/base.ts
export const ShadcnFormBase = toTsOasOperationProjectionBase<EnrichmentSchema>({
  id: denoJson.name,
  // ...
});
```

Write the type argument on each base. A base with no type argument has
enrichments of type `undefined`.

A generator with **no enrichments at any scope** declares core's
`emptyEnrichmentSchema` (every member `v.undefined()`) instead of hand-rolling
the umbrella:

```ts
// gen-typescript/src/enrichments.ts
import { type EmptyEnrichments, emptyEnrichmentSchema } from "@skmtc/core";

export const toEnrichmentSchema = () => emptyEnrichmentSchema;

export type EnrichmentSchema = EmptyEnrichments;
```

This declaration is the canonical source of truth for what enrichment fields the
generator accepts. **To know what payload a generator's enrichments take, read
its `enrichments.ts`.**


### How routing works at generate time

For each Projection the engine builds:

1. Core finds the generator's entry by the projection's `id`, and takes
   the enrichment schema from it.
2. Core reads the **raw umbrella** from the three storage spots, through
   `context.readEnrichment`, which records every read for the post-run audit:
   - `subject` — `readEnrichment([id, <subject…>, variant])` at the path shown
     in the [routing table](../../concepts/enrichments.md#the-routing-structure)
     for that projection-base kind.
   - `generator` — `readEnrichment([id, '_generator'])`.
   - `stack` — `readEnrichment(['_stack'])`.
3. Keys under `subject` and `generator` that the schema does not declare are
   reported as `UNKNOWN_ENRICHMENT_KEY` warnings. The `stack` bag is exempt:
   other generators own its other keys.
4. The `{ subject, generator, stack }` raw object is parsed **once** through the
   schema of the entry. A wrong-typed value throws here, with a
   message that names each wrong value's place in `skmtc.config.json`. The item's
   result is `error`, and the run fails.
5. Core makes the name, the export path and the rest of the settings with the
   parsed umbrella. The Projection gets it as `settings.enrichments`.

A projection base does not read or parse enrichments. The
single `EnrichmentType` generic on the projection chain now _means_ this
`{ subject, generator, stack }` umbrella — the chain stays single-param; there
are no new type parameters per scope.

### How enrichments are consumed

Inside a Projection, the validated three-scope umbrella is available as
`this.settings.enrichments`. Read the scope you want — `.subject`, `.generator`,
or `.stack` — each typed (and `undefined` when the generator declares nothing
for that scope). The constructor turns each `setting` into a producer or a
plain value, and `toString()` writes the fields:

```ts
// gen-shadcn-form/src/ShadcnForm.ts
// In the constructor:
const { subject } = settings.enrichments

this.title = subject.map(({ title }) => title).map((text) => new FormTitle({ context, text }))
this.formDescription = subject
  .map(({ description }) => description)
  .map((text) => new FormDescription({ context, text }))
this.submitLabel = subject.map(({ submitLabel }) => submitLabel).valueOr('Submit')

// The template:
override toString(): string {
  return `(${this.parameter}) => {
    return (
      <Form>
        ${this.title}
        ${this.formDescription}
        ${this.fields}
        <Button>${this.submitLabel}</Button>
      </Form>
    )
  }`
}
```

`FormTitle` writes the `<h2>` around the text, so the tag goes away with the
setting. The field is not `description`, because the definition writes a
field of that name as its JSDoc.

The enrichments are pre-validated by the engine using the generator's declared
composite Valibot schema, so the Projection can assume the shape is correct.
Unknown keys are stripped, and reported as `UNKNOWN_ENRICHMENT_KEY` on
`manifest.enrichmentWarnings`. A `setting` that the consumer leaves out arrives
as `nothing`.

#### Reading scopes outside a Projection

`this.settings.enrichments` only exists where there's a `ContentSettings` — i.e.
inside a Projection. The `generator` and `stack` scopes are run-constants, so
they're often needed elsewhere: in `transform` or in an accumulator
snippet. Do not read them in `isSupported`
([the reason](#enrichments-arent-a-filter--dont-gate-issupported-on-them)).
From those contexts (anywhere holding a `context`), read them with the
helper readers from `@skmtc/core`:

```ts fragment
import { toGeneratorEnrichment, toStackEnrichment } from "@skmtc/core";

// generator-scoped leaf — context.settings.enrichments[id]._generator
const genConfig = toGeneratorEnrichment(context, id, generatorSchema);

// stack-scoped leaf — context.settings.enrichments._stack
const stackConfig = toStackEnrichment(context, stackSchema);
```

The return type is inferred from the schema you pass — no cast. Each reader
looks up by a known reserved key and never enumerates, so a generator can't trip
over the reserved keys. (There is no `subject` reader here: the subject scope is
per-item and is resolved by the engine into `ContentSettings`.)

Declare the scope on the umbrella as well (`generator: generatorSchema`,
`stack: setting(stackSchema)`): the engine parses every projection's
umbrella against the same `_generator` / `_stack` values, and a scope left
`v.undefined()` rejects any value at that key. For `_stack` that holds for
every generator in the run, so a stack value can only be set once each of
them declares a `stack` member that accepts it.


## Design guidance

### Enrichments aren't a filter — don't gate `isSupported` on them

A common authoring mistake on opt-in generators (forms, tables, page shells) is
to write `isSupported` so it returns `true` only when the operation has the
generator's enrichment payload. That makes "having an enrichment" the on/off
switch.

```ts
// ❌ Wrong — enrichment doubles as the on/off switch
isSupported({ context, operation }) {
  return getEnrichment(context, operation) !== undefined
}

// ✅ Right — declare capability; let skmtc.config.json gate intent
isSupported({ operation }) {
  return ['post', 'put', 'patch'].includes(operation.method) &&
    operation
      .toRequestBodySchema()
      .map(schema => schema.resolve().type === 'object')
      .valueOr(false)
}
```

Two reasons to avoid the wrong form:

1. **`isSupported` declares capability, not user intent.** A generator that
   _could_ produce output for `POST` with a JSON body should say so. Whether the
   user _wants_ it to is a configuration concern.
2. **Enrichment is for customizing shape, not selecting set.** Once enrichment
   doubles as the switch, you can't have an enrichment with all-default values —
   you have to invent a sentinel. Code smell.

The right control for "only run for these operations" is the **`include`
allow-list** (or `.skip` deny-list) in `skmtc.config.json#settings`, applied _outside_
the generator. See
[`using/how-to/skip-or-include-operations.md`](../../using/how-to/skip-or-include-operations.md).


### Extensions vs enrichments: who owns it, and how often does it change?

Two places per-field metadata can live:

- **OpenAPI `x-*` extensions** — written into the schema document itself,
  exposed on every `Oas*` variant as
  `extensionFields: Record<string, unknown>`. Travel with the schema through
  Parse untouched. A schema with no extension has `{}`.
- **Enrichments** — declared per-generator in `enrichments.ts`, supplied by the
  consumer in `.settings/skmtc.config.json`.

Pick along two axes:

|                                 | Stable data (rarely changes)                                                           | Volatile data (changes independently of schema)                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **You author the schema**       | OpenAPI extension — the data ships with the schema and every consumer gets it for free | Enrichment — keep the volatile bit in `skmtc.config.json` where it's a local edit, not a schema re-publish |
| **You only consume the schema** | Enrichment — you can't edit the upstream document anyway                               | Enrichment                                                                                                 |

Why the asymmetry: editing an extension means changing the schema document (and,
if it's published, re-shipping it). Editing an enrichment is a config change in
the consumer's `skmtc.config.json`. So extensions earn their keep when the data is
_stable enough_ that the re-publish cadence is fine, and _universal enough_ that
every consumer wants the same value.

```yaml
# Schema-author + stable: canonical display label
components:
  schemas:
    Customer:
      type: object
      properties:
        firstName:
          type: string
          x-label: "Given name"
```

```ts
// In a generator: read the extension off the parsed schema
const property = resolved.properties["firstName"];
// A custom value has no extension fields
const label = property?.type === "custom"
  ? undefined
  : property?.extensionFields["x-label"];
```

```ts
// Schema-consumer + volatile: which list endpoint backs this field today
// → consumer's enrichment in skmtc.config.json, NOT an extension
{
  "@scope/gen-shadcn-form": {
    "/customers": {
      "post": { "fields": [{ "id": "officeId", "references": "GetOffices" }] }
    }
  }
}
```

Cross-generator wiring (the operation-reference protocol — see
[cross-generator coordination](../../concepts/cross-generator-coordination.md#pattern-operation-reference-consumer-chosen-peer))
is always volatile by nature, so it always lives in the consumer's enrichment.

A common smell when you _do_ own the schema: declaring an enrichment field that
just mirrors a stable schema property — display labels, canonical descriptions,
formats. Move it to an extension and the data stays with the schema, surviving
any consumer's `skmtc.config.json` edits.


### AI-driven enrichments — `EnrichmentRequest`

A second enrichment path exists for cases where the _generator_ wants to
_request_ an enrichment value rather than wait for the user to author one. The
shape (`core/types/EnrichmentRequest.ts`):

```ts
type EnrichmentRequest<EnrichmentType> = {
  prompt: string;
  enrichmentSchema: v.BaseSchema<
    unknown,
    EnrichmentType,
    v.BaseIssue<unknown>
  >;
  content: string;
};
```

The input type is `unknown`, because the input and the output differ: a
`setting` takes a plain value and gives a `Maybe`. An LLM writes the input.
Thus a tool that converts the schema to JSON Schema must convert the input
type (`typeMode: 'input'` in `@valibot/to-json-schema`).

A generator can implement `toEnrichmentRequest(ref)` on its entry config.
The function returns either a request descriptor (prompt + schema + content to
feed an LLM) or `undefined` to skip. Tooling that integrates with an LLM fulfils
the request, validates the response against the schema, and persists the result
into `skmtc.config.json` as if the user had authored it.

The flow:

```
generator.toEnrichmentRequest(ref)             → { prompt, schema, content }
                ↓
host AI tooling calls LLM with prompt + content
                ↓
LLM response parsed against schema
                ↓
result written into skmtc.config.json#enrichments[generatorId][refName]
                ↓
next run consumes the result like a user-authored enrichment
```

Two ways this fits with the wider model:

- The leaf shape is still owned by the generator (same Valibot schema). The AI
  path doesn't bypass validation — it just defers the _author_ of the leaf from
  "the user" to "an LLM constrained by the schema."
- The wire format is the same `skmtc.config.json` slice. Tooling that doesn't fulfil
  requests ignores them; the project still works with whatever user-authored
  enrichments are present.

This is a deferred-fill pattern. It suits enrichments where the value is
_derivable_ from the schema (a sensible default label, a sample value, a
description) but you'd rather not hand-author hundreds of them across a large
API.


## Related

- [Enrichments concept](../../concepts/enrichments.md)
- [Enrichments shape reference](../../reference/settings/enrichments-shape.md)
- [How to configure enrichments (user-side)](../../using/how-to/configure-enrichments.md) —
  the consumer's view of what you're exposing
