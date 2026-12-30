# Enrichments

> Settings a generator needs that its input document cannot supply. The
> generator's author declares them as a Valibot schema; the consumer of the
> generator provides the values in `skmtc.config.json`; the engine validates the
> values and delivers them to the Projection at generate time.

Enrichments have two sides, and this page keeps them apart.

## Two perspectives

**The author declares what the generator needs.** A generator derives most of
what it produces from the document. Whatever the document cannot carry — a
form's submit label, an API's path prefix, the cursor convention for paging —
the author declares in `enrichments.ts` as a Valibot schema. That schema is
the generator's complete settings contract: nothing outside it reaches the
generator, and tools can read it to render or fill a form.

**The consumer provides the values.** A consumer of a generator (the project
that installs it) supplies values for the declared settings in
`skmtc.config.json#settings.enrichments`, keyed so the engine can route each value
to the generator and item it belongs to. The consumer can set only what the
author declared; anything else is a clone-and-edit change.

Caller options are a third party here: typed data one generator passes to
another on an insert (`{ options }`). They belong to the calling generator,
not to the consumer, and are covered under [variants](variants.md) and in the
[projection bases reference](../reference/api/projection-bases.md).

## For consumers

### What enrichments are (and aren't)

Enrichments **are**:

- Values for settings the author declared, at one of three scopes — per-item
  (`subject`), per-generator (`generator`), or per-composition (`stack`)
- Declared per-generator via a single composite Valibot schema
- Validated at config load (structure) and at generate time (values),
  with addressing audited after the run
- Supplied by the user in `.settings/skmtc.config.json`
- Available at generation time as the
  `this.settings.enrichments.{subject,generator,stack}` umbrella inside a
  Projection

Enrichments **are not**:

- A general configuration system for _all_ customization
- A replacement for cloning when you need behavioral changes
- A way to change identifier naming, export paths, or output template structure
  (those are clone-time changes)
- A filter for which operations the generator runs against

The mental model: enrichments are the inputs the _author_ of a generator
declared it needs from the consumer. Everything else stays hardcoded as the
clone seam.

### The three scopes

An enrichment is a generator-owned opaque leaf at one of three scopes. The scope
is selected by **how deep its key sits** in `skmtc.config.json#settings.enrichments`:

| Scope         | Key path                 | Varies       | What it's for                                                                                                       |
| ------------- | ------------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------- |
| **subject**   | `[id][subject][variant]` | per item     | The original per-operation / per-model override — one value per `(refName)` or `(path, method)`, resolved per item. |
| **generator** | `[id]._generator`        | run-constant | A single bag for one generator across the whole run — the generator's own knobs that don't vary per item.           |
| **stack**     | `._stack`                | run-constant | A single bag shared across _every_ generator in the composition — one value the whole stack reads.                  |

- `subject` is the enrichment that has always existed: its storage
  (`[id][subject][variant]`) is **unchanged**. What's new is that it's now one
  member of a three-scope umbrella.
- `generator` lives inside a generator's own slot, alongside its subject keys,
  under the reserved key `_generator`.
- `stack` lives at the top level of the enrichments record, a sibling of the
  generator-id keys, under the reserved key `_stack`.

#### Reserved keys are `_`-prefixed

The two run-constant scopes use **reserved** keys. The rule:

- `_stack` — the only reserved _top-level_ key (sibling of generator ids).
- `_generator` — the only reserved _per-generator_ key (sibling of subject
  names).
- Every other key is a **customer** key — a generator id at the top level, a
  subject name inside a slot — and **must not start with `_`**.

The underscore names belong to `skmtc.config.json` only. The umbrella the engine
assembles and a generator's schema use the plain names: `_stack` is read into
`stack`, `[id]._generator` into `generator`, and the subject leaf into
`subject`. There is no `_subject` key: the subject leaf sits at the routing
path (`[id][path][method][variant]` or `[id][refName][variant]`), under
customer-named keys. A generator writes `v.object({ subject, generator, stack })` in
`enrichments.ts` and reads `this.settings.enrichments.stack` — never the
underscore form. Core reads the reserved keys by their literal spelling in
`GenerateContext.parseEnrichments`.

A generator opts into a scope by declaring it. A scope declared
`v.undefined()` rejects any value at its key, and every generator in the run
parses the same `_stack`, so a stack value is only valid when each of them
declares `stack`. Which scopes a generator declares is in its `enrichments.ts`.
Some stock generators declare `generator`, such as `@skmtc/gen-zod`, and no
stock generator declares `stack`. To add a scope, clone the generator and
declare it.

Core's single predicate is the source of truth:

```ts
// core/types/Enrichments.ts
export const isReservedEnrichmentKey = (key: string): boolean =>
  key.startsWith("_");
```

The reserved-key segregation is a core / migration concern only — generators
never iterate enrichments themselves. They read each scope by known key through
the typed umbrella (`ContentSettings`) or the helper readers (everywhere else),
so they can't trip over the reserved keys.

### Where enrichments live

User-supplied enrichments go in `skmtc.config.json`. Key depth selects the scope. The
subject scope's routing keys under each generator depend on the kind of
subject; the payload shape _under_ the leaf-locating keys is
defined by the generator's Valibot schema (see
[routing structure](#the-routing-structure) below):

```json
{
  "source": "./openapi.json",
  "settings": {
    "basePath": "src/generated",
    "enrichments": {
      "_stack": { "apiTitle": "Acme API" },
      "@skmtc/gen-shadcn-form": {
        "_generator": { "defaultSubmitLabel": "Save" },
        "/contacts": {
          "post": {
            "main": {
              "title": "Create Contact",
              "submitLabel": "Save",
              "fields": [
                {
                  "moduleSelect": { "schemaPath": ["officeIds"] },
                  "label": "Offices",
                  "references": "GetOffices"
                }
              ]
            }
          }
        }
      }
    }
  }
}
```

Three scopes are visible here:

- `_stack` — top-level reserved key; one bag shared across every generator in
  the composition.
- `["@skmtc/gen-shadcn-form"]._generator` — per-generator reserved key; one bag
  for this generator.
- `["@skmtc/gen-shadcn-form"]["/contacts"].post.main` — the subject leaf.
  `/contacts` and `post` are the **routing** keys (the engine navigates these),
  `main` is the variant; everything beneath is the **payload** shape declared by
  the generator's Valibot schema.

A generator accepts a value at `_generator` or `_stack` only when its umbrella
declares that scope. A scope declared `v.undefined()` rejects any value, and
`_stack` is read by every generator in the run, so setting it needs every one
of them to declare a `stack` member that accepts it. The example above is
therefore valid only for a form generator that declares both scopes.

### The routing structure

Routing applies to the **subject** scope only — the per-item leaf. (The
`generator` and `stack` scopes are run-constants at fixed reserved keys; they
aren't routed by item.) Core reads the subject leaf from the generator's id, the
subject and the variant. Each kind of subject has its own key path:

| Subject   | Subject path read                                                             |
| --------- | ----------------------------------------------------------------------------- |
| Operation | `enrichments.${generatorId}.${operation.path}.${operation.method}.${variant}` |
| Model     | `enrichments.${generatorId}.${modelKey}.${variant}`                           |
| Webhook   | `enrichments.${generatorId}.${webhook.name}.${webhook.method}.${variant}`     |

Specifically:

- **OAS operation generators** route by
  `(operation.path, operation.method, variant)` — the literal OpenAPI path,
  lowercase HTTP verb, and variant name.
- **Model generators** route by `(modelKey, variant)`. The model key is the
  component name as it appears under `components.schemas`. For a model at any
  other place it is the whole pointer, such as
  `#/components/schemas/Pet/properties/tag`.

The trailing `variant` level defaults to `'main'` when the consumer declares no
variants. Whenever any variant is declared, `'main'` MUST be present (the engine
throws via `toVariantList` otherwise). See [`variants.md`](./variants.md).

There is no `operationId`-based routing for OAS, and no separate "projection
kind" or "projection key" routing level. Beneath the engine-routed keys, the
leaf value's shape is whatever the generator's Valibot schema declares — see
[enrichments-shape reference](../reference/settings/enrichments-shape.md) for
the actual routing details and complete examples.

### Finding the settings of a stack

The CLI writes a JSON Schema of the config beside it, in
`.settings/config.schema.json`. The schema has the settings of each
generator of the stack, and the operations and models that each
generator supports in the API document. The config's `$schema` key
points at the file, so an editor completes the keys and marks a wrong
value while you write. `skmtc generate` keeps the file up to date. See
[config-schema](../reference/cli/config-schema.md).

### Validation and warnings

Three loud layers validate enrichments. A structurally invalid block
fails at CLI load. A wrongly-typed value in a reached leaf fails the
run: the run writes no files, and the error names each wrong value's
place in `skmtc.config.json`. A declared variant block missing `main`
throws.

What those layers cannot see is *addressing* — a typo'd generator id,
path, method, or model name makes the lookup miss silently, and an
unknown leaf key is stripped before the generator sees it. The engine
audits both after every run and reports on
`manifest.enrichmentWarnings` (also printed as an "Enrichment
warnings" block in CLI output):

| Type | Level | Meaning |
|---|---|---|
| `UNCONSUMED_ENRICHMENT` | warning | A configured routing path no lookup consumed — typo'd path/method/model name, or an entry orphaned by spec evolution |
| `UNKNOWN_GENERATOR_ID` | warning | A top-level key matching no generator in the run |
| `UNKNOWN_ENRICHMENT_KEY` | warning | A leaf key the generator's schema does not declare (with a nearest-key suggestion: `submitLabl` → did you mean `submitLabel`?) |
| `SKIPPED_SUBJECT_ENRICHMENT` | info | Addressed correctly, but the subject is excluded by `skip`/`include`. Also one entry of a skipped generator that no read used, when the run read other entries of it |
| `SKIPPED_GENERATOR_ENRICHMENT` | info | The whole generator is skipped, and the run read none of the enrichments that exist for it. A different generator can insert the definitions of a skipped generator, and those inserts read its enrichments |

Warnings never affect output or fail the run. If a
customization silently doesn't land, this is the first place to look:
`jq '.manifest.enrichmentWarnings' out.json`. Full shape:
[manifest format](../reference/manifest-format.md#enrichmentwarnings).

### Common patterns

#### Per-operation titles and labels

The most common enrichment pattern. The form generator's `title` and
`submitLabel` enable per-form text without cloning:

```json
{
  "enrichments": {
    "@skmtc/gen-shadcn-form": {
      "/users": {
        "post": { "main": { "title": "Create User", "submitLabel": "Create" } }
      },
      "/users/{id}": {
        "put": { "main": { "title": "Edit User", "submitLabel": "Save" } },
        "delete": { "main": { "title": "Delete User", "submitLabel": "Delete" } }
      }
    }
  }
}
```

#### Field-level overrides

When a schema field needs special handling that the generator's default routing
doesn't cover:

```json
{
  "enrichments": {
    "@skmtc/gen-shadcn-form": {
      "/contacts": {
        "post": {
          "main": {
            "fields": [
              {
                "moduleSelect": { "schemaPath": ["officeIds"] },
                "references": "GetOffices"
              }
            ]
          }
        }
      }
    }
  }
}
```

This tells the form generator: when rendering the `officeIds` field of
`POST /contacts`, take its selectable values from the `GetOffices` operation
instead of the default renderer for a string array. `moduleSelect.schemaPath`
is the join key that names the field; an optional `module` beside it binds
the field to a consumer component.

#### Operation-reference patterns

A common enrichment shape across generators: pointing one operation at another.
The `references` field in form fields above is an example — the form's
`officeIds` field references the `GetOffices` operation as the source of
selectable values.

This is how generators compose across the operation graph without hardcoded
knowledge of specific operations.

### The relationship to clone-vs-install

Enrichments fit in the middle of the customization gradient:

```
1. Use stock         → install + accept defaults
2. Configure         → enrichments in skmtc.config.json      ← here
3. Customize behavior → clone + edit source
4. Author new        → write a generator from scratch
```

Enrichments are level 2. They let you tweak per-operation behavior without
bringing source into your project. The price: you can only tweak what the
generator's author chose to expose.

If the generator doesn't expose what you need:

- **Stop and consider**: maybe the answer is to clone (level 3) and add the
  enrichment field yourself.
- **Or**: clone and just hardcode the desired behavior — no enrichment needed if
  it's project-specific anyway.

Adding enrichments to a stock generator (to expose what users have been
hardcoding) is a reasonable upstream contribution. Adding enrichments to a
clone-then-published fork is fine for project- local needs.

## For authors

### From the config to a Projection

The enrichments of a generator are its settings: one block under its id. They
describe the generator, and not one definition. So the schema is on the
[Entry](../reference/glossary.md#entry), the object that represents the
generator to core. All its Projections use that one schema, also when they have
different bases.

When core makes the settings of a Projection, it does these steps:

```
Projection's id
  ──▶  the generator's Entry:  entry.toEnrichments({ context, operation, variant })
  ──▶  context.parseEnrichments({ generatorId, subjectPath, schema })
  ──▶  typed enrichments
  ──▶  name and export path  ──▶  ContentSettings  ──▶  Projection
```

1. Core finds the Entry that has the Projection's `id`. It must also have the
   Projection's type.
2. Core calls `toEnrichments` on the Entry, with the subject and the variant.
   The factory makes this method. It knows the id and the schema of the
   generator, and where its kind of subject has its values (`subjectPath`).
3. `toEnrichments` calls `context.parseEnrichments`, which does the same work
   for each kind. It reads the three scopes and records each read. It reports
   each key that the schema does not have, and it parses the values. A value of
   the wrong type fails the run.
4. Core gives the typed result to `toIdentifierName` and `toExportPath`. Then it
   makes the `ContentSettings`.
5. The Projection reads the result from `this.settings.enrichments`.

This has three results:

- **The stack must have the Entry of each generator whose Projection is
  inserted.** Without the Entry, core cannot read its enrichments.
- **The Projections of a generator have the type of its Entry.** The Entry of
  an operation generator knows only where the values of operations are.
- **A projection base states only the type of the enrichments**, as its type
  argument. TypeScript does not compare that type with the Entry's schema. Take
  the type from the schema with `v.InferOutput`, and use it for the Entry and
  for each base.

### Core owns the hierarchy; the generator owns the leaf

The design fact that explains everything else on this page: core's top-level
type for enrichments (`core/types/Enrichments.ts`) is

```ts
type GeneratorEnrichments = Record<
  string,
  ModelEnrichments | OasPathEnrichments
>;
```

Each generator-id slot is a subject hierarchy ending in
`EnrichmentLeaf = unknown` (plus the optional reserved `_generator` leaf); the
reserved top-level `_stack` key holds the stack leaf. Core's Valibot schema
types every leaf as `v.unknown()`. **There is no canonical enrichment leaf shape
in core** — at any of the three scopes.

The leaf shapes are only in the schema of the generator's Entry
(`toEnrichmentSchema`). That schema sets the shape of `subject`, `generator` and
`stack`. Core parses each leaf with it, and the generator gets only the parsed
result.

Two consequences worth knowing:

- **Different generators at the same routing key never collide.**
  `enrichments['@skmtc/gen-shadcn-form']['/users']['post']` and
  `enrichments['@skmtc/gen-msw']['/users']['post']` can have completely
  different shapes. Each generator reads only its own slice and parses only
  against its own schema.
- **Adding a new enrichment field is a purely local change.** Generators can
  extend their own schemas independently — no coordinated core update, no
  canonical schema to maintain. This is what makes the
  clone-and-add-an-enrichment path viable for forks.

The split is also what lets enrichments stay an _opaque_ lever for core while
being a _fully-typed_ one for the generator's own constructor.

### Declaring and consuming enrichments

The author wraps each setting that a consumer can leave out in `setting(...)`,
from `@skmtc/core/setting`. The consumer writes a plain value or no key. The
generator gets a [`Maybe`](../reference/glossary.md#maybe) in each case, as it
does for a value that the document leaves out.

Declaring the Valibot schema, how the engine assembles and parses the
umbrella at generate time, reading it off `this.settings.enrichments`,
the extensions-vs-enrichments decision, and the AI-driven
`EnrichmentRequest` surface all live in the authoring guide:
[add enrichment options](../authoring/how-to/add-enrichment-options.md).

## Common questions

### Are enrichments validated?

Yes, at three levels. A structurally invalid `enrichments` block fails
at CLI load (`ConfigValidationError`). A wrongly-typed value in a leaf
the routing reaches fails the run. The run writes no files, and the
message names each wrong value's place in `skmtc.config.json`. And
since `@skmtc/core@0.28.0`, the addressing layer warns too: see
"Validation and warnings" above.

### Can I extend a stock generator's enrichments without cloning?

No. The enrichment schema is part of the generator's source. To add new keys,
you clone the generator and edit `enrichments.ts`.

### Are enrichments hot-reloadable?

Yes — they're runtime config, not bundle code. Edit `skmtc.config.json`, re-run
`skmtc generate`, the new values apply. No rebundle needed. This is part of why
enrichments are the right lever for narrow per-operation tweaks.

### What about per-model enrichments (vs per-operation)?

Model generators (like `gen-zod` or `gen-typescript`) route the subject scope by
`refName` (then `variant`):

```json
{
  "enrichments": {
    "@skmtc/gen-zod": {
      "UserModel": { "main": { "description": "A user account" } }
    }
  }
}
```

`refName` → `variant` locates the subject leaf; the value beneath the variant
**is** the validated subject payload. (`variant` defaults to `'main'`.)

### Can I share enrichment values across generators?

Yes — that's exactly what the **stack** scope is for. The reserved top-level
`_stack` key holds one leaf every generator in the composition can read (via
`toStackEnrichment(context, schema)`). Each consuming generator passes a
_partial_ schema describing only the fields it reads — Valibot ignores unknown
keys, so fields other generators consume don't interfere.

Every generator in the run parses the same `_stack` value, and a scope
declared `v.undefined()` rejects any value. So a stack value is valid only
when each generator in the run declares a `stack` member that accepts it
(`setting(...)` at least). No stock generator does; clone each generator of
the run and declare the scope in its `enrichments.ts`.

What you _can't_ share is a **subject** or **generator** scope leaf — each
generator declares its own shape independently there. If you want the same
per-item value across generators without using `_stack`, you replicate the
relevant portion to each generator's section.

### Do enrichments survive when I clone the generator?

User data in `skmtc.config.json` is unaffected by cloning. But if the clone keeps the
same routing shape (same projection-base factory) **and** the same generator
`id`, the existing enrichments still land. If you change the `id` (which you
typically do when you republish), update the `skmtc.config.json` keys to match the new
id.

## Further reading

- [Clone vs install](clone-vs-install.md) — where enrichments fit on the
  customization gradient
- [Projects and workspaces](projects-and-workspaces.md) — where `skmtc.config.json`
  lives
- [Settings reference: skmtc.config.json schema](../reference/settings/client-json-schema.md)
- [Settings reference: enrichments shape](../reference/settings/enrichments-shape.md)
- [How to configure enrichments](../using/how-to/configure-enrichments.md) — the task-level guide
  for configuring enrichments
- [Add enrichment options](../authoring/how-to/add-enrichment-options.md) — how to declare
  a new enrichment in your generator

