# The three phases

A Skmtc generation run is a pipeline. The interesting work happens in three
sequential phases — **Parse**, **Generate**, and **Render** — each producing an
immutable artifact that the next consumes.

This document explains what each phase does, why the boundaries are drawn where
they are, and what invariants depend on the separation. It's organized for
understanding, not lookup; for the API surface of each phase see
[the API reference](../reference/api/core-overview.md).

## The shape of the pipeline

```
Schema input ──▶  PARSE  ──▶  GENERATE  ──▶  RENDER  ──▶  Artifacts
                  │            │             │
                  │            │             │
              parsed model  files map   serialized
              + issues      (in-memory) strings
```

Each arrow is a one-way data hand-off. By the time a phase finishes, its output
is locked in — the next phase reads it but can't change it. This is structural:
each phase has its own context class (`ParseContext`, `GenerateContext`,
`RenderContext`) that holds the in-progress state, and the hand-off to the next
phase is a method call that produces an output value.

```ts
// core/run/toArtifacts.ts (sketch)
const parseContext  = new ParseContext({ input, ... })
const parsedDocument = parseContext.parse(stackTrail)

const generateContext = new GenerateContext({ document: parsedDocument, settings, ... })
const { files }       = generateContext.toArtifacts(stackTrail)

const renderContext = new RenderContext({ files, ... })
const { artifacts } = renderContext.render(stackTrail)
```

The phases share a `StackTrail` (for location tracking in diagnostics) and a
`Logger`. Everything else flows phase-to-phase as an explicit return value.

## Why three phases?

You could imagine fewer or more. Single-phase ("everything in one pass") is what
most simple codegen tools do. Two-phase ("parse and render") is the next step
up. Three-phase is where Skmtc settles, and the reasons are concrete:

**Parse is separate because** the parse-time error model is fundamentally
different from generate-time. Parsing tolerates partial failure (one bad schema
doesn't kill the run; it produces a `ParseIssue` and prunes downstream
consumers). Generate is permitted to assume everything in `parsedDocument` is
valid. Combining the two would force every generator to defensively handle
malformed schemas.

**Generate is separate from Render because** cross-generator coordination needs
a settled model of "what files exist and what's in them" before serialization.
Two generators may both contribute imports to the same file; the order of
contributions doesn't affect output, but only because Render runs after both are
done. If Render were interleaved with Generate, generator A's output would
already be a string by the time generator B tried to add an import to the same
file.

**Render is separate from Persist because** the in-memory artifact map is the
boundary with the host process. Inside the Worker, Render produces
`Record<path, content>`. The Worker then `postMessage`s this back to the host,
which writes to disk. The host doesn't have a notion of `File` or `Definition`;
it sees only `{ path, content }`. That clean boundary is what lets the host be
permission-unconstrained while the Worker is sandboxed.

## Phase 1: Parse

**Purpose:** Convert raw schema input into a typed, navigable internal model
that downstream phases can rely on.

**Input:** `SkmtcDocumentInput` — `{ type: 'oas', value: OpenAPIV3.Document }`.

**Output:** `SkmtcParsedDocument` (`{ type: 'oas', value: OasDocument }`), plus
a populated `ParseContext.issues` array.

**Where it runs:** Inside the Worker. (The host _does_ run a pre-parse step for
OAS — see [the worker runtime concept](the-worker-runtime.md) for why — but the
parse always happens worker-side.)

### Inline schemas become components

A generator gets each object, enum, union and intersection as a model with a
`ref`. The parser makes sure of this. At each position that holds a schema,
it calls `ParseContext.extractSchema`. An inline schema of one of those kinds
becomes a schema in `components.schemas`, and the position gets a `$ref` to
it. The request body of `POST /users` becomes `CreateApiUsersBody`.

The `schema` of a media type is always a ref. When it is an inline array or
scalar, the parser makes a component of it too. An array or a scalar at any
other position stays in place.

So a schema that the author named and a schema that the parser named reach a
generator in the same form. A generator that must tell them apart reads the
`origin` of the ref: `'document'`, `'structure'` or `'root'`. An example is a
generator that writes the fields of an inline request body under the heading of
the body. See
[Where a model comes from](refs-and-resolution.md#where-a-model-comes-from-origin).

The parser does not change the input document.
[`extractInlineSchemas`](../reference/api/extract-inline-schemas.md) runs
the parser and writes the same change into a copy of the document, and as an
Overlay. Each schema that it moves has the extension `x-skmtc-extracted`, with
the origin as its value. That page lists the keys.

### Request and response forms

A `readOnly` property is one that a client does not send. A `writeOnly`
property is one that the API does not send. So a schema that a request
and a response share is two models. Before the parse, the parser writes
both into its copy of the document (`splitSchemaForms`):

```yaml
# In the document. POST /records takes it, and GET /records/{id} gives it.
Record:
  type: object
  required: [id, name]
  properties:
    id:         { type: string, readOnly: true }
    name:       { type: string }
    created_on: { type: string, readOnly: true }

# What a generator gets.
RecordRequest:
  type: object
  required: [name]
  properties:
    name: { type: string }
RecordResponse:
  type: object
  required: [id, name]
  properties:
    id:         { type: string, readOnly: true }
    name:       { type: string }
    created_on: { type: string, readOnly: true }
```

The request body refers to `RecordRequest`, and the response refers to
`RecordResponse`. There is no `Record`. A generator needs no code for
`readOnly` or `writeOnly`: each form is an ordinary component.

The rules:

- A schema with no `readOnly` and no `writeOnly` property, in it or
  below it, does not change.
- The request form of a schema does not have its `readOnly` properties.
  The response form does not have its `writeOnly` properties.
- The inline schema of a body, a response, a parameter or a header
  becomes the form of its side.
- A component changes in its place only when every reference to it has
  the same side. Then it becomes the form of that side and keeps its
  name.
- A component that a request and a response reach becomes
  `<Name>Request` and `<Name>Response` when a form differs from the
  component. A form differs when it leaves out a property. It differs
  too when it refers to a component that has a form of its own. So
  `Order` with a `Customer` that has a `readOnly` `id` has two forms,
  and `OrderRequest` refers to `CustomerRequest`.
- A name that the document has gets a counter: `RecordRequest2`.
- Three kinds of schema get no forms. See
  [Schemas that stay as written](#schemas-that-stay-as-written).

#### Sides

A parameter is on the request side, and a response header on the
response side. A side reaches a schema through each `$ref`, but not
through a property that its form leaves out.

These places have no side:

- A webhook and a callback.
- A component that no operation reaches.
- A media type of `components.mediaTypes` that a request and a response
  use (OpenAPI 3.2). A media type there that one side uses is a position
  of that side.

A part of the document that the parser does not read has no side also.
An example is a `$ref` in an `example`.

#### Schemas that stay as written

The step makes forms only where the result is plain. In three cases a
schema stays as the document has it. It is then one model, with each
`readOnly` and `writeOnly` property, as before the step:

- **A place without a side refers to it.** A webhook gets the same
  schema when an operation uses the component too. A request body of
  `components.requestBodies` that an operation and a webhook use is an
  example.
- **A `$ref` points to a place below it.** An example is
  `#/components/schemas/Record/properties/id`. The same applies to a
  `$ref` to the schema of a position by its path, such as
  `#/paths/~1records/post/requestBody/content/application~1json/schema`.
  The schema that has the `$ref` stays as written too.
- **A discriminator names a property that a form leaves out.** The
  schema with the discriminator stays, and each schema that the union
  can be. A request needs the property to say which schema it sends.
  The form must be one of a side that reaches the schema. A `writeOnly`
  property in a union that only requests use is no case. The union can
  be each member of its `oneOf` or `anyOf`, and each schema that its
  `mapping` names. It can be each schema with the union in its `allOf`
  too.

A schema that stays as written keeps each component that it refers to as
written too. So no `$ref` in it points at a form.

The parse reports one `SCHEMA_KEPT_AS_WRITTEN` warning for each such
schema that a form would change. Its message gives the reason. The rules
`skmtc-one-sided-component-used-without-side`,
`skmtc-ref-into-schema-with-forms` and `skmtc-one-sided-discriminator`
of `skmtc lint` find the three cases in a document. See
[OpenAPI edge cases](../reference/openapi-edge-cases.md).

#### Which properties a form leaves out

A schema is `readOnly` when one of these is true:

- It has `readOnly: true`.
- It is a `$ref` to a schema that is `readOnly`.
- A member of its `allOf` is `readOnly`.

In OpenAPI 3.0 the parser reads a `$ref` alone: `readOnly` beside it
does not count. The same rules decide for a property and for the target of a
`$ref`. `readOnly` on a schema that is not a property leaves nothing
out. `writeOnly` follows the same rules.

When the document gives two signals about a property, each form keeps
the property. A property that stays by mistake gives a loose type. A
property that a form leaves out by mistake gives a request that a client
cannot make.

The case is a property that another schema of the same object has again
without `readOnly`. That schema says what the property is for this
object. The request form keeps the property in each schema of the
object, and keeps its name in `required`:

```yaml
Policy:
  type: object
  properties:
    id:   { type: string, readOnly: true }
    name: { type: string }
# An item of a batch patch. It sends `id` to say which policy it changes.
PolicyPatch:
  allOf:
    - $ref: '#/components/schemas/Policy'
    - type: object
      required: [id]
      properties:
        id: { type: string }
```

The request form of `PolicyPatch` has `id`. The request form of `Policy`
has no `id`, so the form of `PolicyPatch` has `Policy` in place of the
`$ref`, with `id`. The order of the members does not count. The target
of a `$ref` member counts, and so does an `allOf` inside the `allOf`.
The same applies to a schema with a `oneOf` or an `anyOf`. When the
schema has the property without the keyword, a member that marks it does
not take it out.

#### A union with a discriminator

With no `mapping`, the value of the discriminator property is the name
of the schema. So when a member of a union gets forms, the form of the
union gets a `mapping` entry with the name that the document has:

```yaml
# In the document. `Dog` has a `readOnly` property, and `Cat` has none.
Pet:
  oneOf:
    - $ref: '#/components/schemas/Dog'
    - $ref: '#/components/schemas/Cat'
  discriminator: { propertyName: kind }

# What a generator gets for the request.
PetRequest:
  oneOf:
    - $ref: '#/components/schemas/DogRequest'
    - $ref: '#/components/schemas/Cat'
  discriminator:
    propertyName: kind
    mapping: { Dog: '#/components/schemas/DogRequest' }
```

The value on the wire stays `Dog`. For a `mapping` that the document
has, the step points each value at the form of its side.

#### `required`

A form takes the name of a property that it leaves out from each
`required` of the same object:

- The `required` of the schema that has the property.
- The `required` of each member of the `allOf` that the schema is in or
  has. For a member that is a `$ref`, the form of the target does this.
  The form of the target can keep the name. Then the form has the
  target in place of the `$ref`, without the name.
- The `required` of each member of an `anyOf` or a `oneOf` of the
  schema. This does not apply to a member that is a `$ref`.
- The `required` beside an `anyOf` or a `oneOf`. This applies when a
  member marks the property and no member has it without the mark.

The form has no `required` when it loses each of its names. A form
keeps these as written:

- The `required` of a union member that is a `$ref`, when the schema
  around the union marks the property.
- A `required` below `not`, `if`, `then` or `else`, and the names in
  `dependentRequired`.
- The `required` of a component that a member of an `allOf` in it refers
  back to. That member can mark the property.

One limit: a member of an `allOf` can be a `$ref` to a schema that stays
as written. The form then takes a name from a `required` beside it,
although the property is still there through the `$ref`.

#### Parse issues

A parse issue in a form has the location of the component that the
author wrote, and its message names that component. A fault that both
forms have is one issue. The `form` of a ref says which component a
form comes from. See [`OasRef`](../reference/api/oas-ref.md#form).

### Mechanism

The walk is recursive descent. `core/parse/v3-{0,1}/document/toDocumentFieldsV3.ts`
destructures the OAS document and traces each top-level field (`info`, `paths`,
`components`, …) into a child parser. Each child parser does the same for its
sub-fields. The accumulated location is carried in a `StackTrail`:

```ts
operations: stackTrail.trace(
  "paths",
  (st) => toOperationsV3({ paths, stackTrail: st, context }),
);
```

Every `trace(key, fn)` pushes `key` onto the trail before calling `fn`, and pops
it after. So an error at
`paths['/users']['post'].requestBody.content['application/json'].schema.properties.email`
has a precise location string in its `ParseIssue` without any individual parser
explicitly threading path information.

### Two-tier error isolation

Parse uses two complementary mechanisms to ensure one bad item doesn't kill the
run.

**Tier 1 — per-item isolation via `tryParseAt`.** Every per-item parser is
wrapped:

```ts
// core/parse/v3-{0,1}/schema/toSchemasV3.ts
for (const [key, schema] of entries) {
  const value = tryParseAt({
    stackTrail,
    key,
    context,
    type: "INVALID_SCHEMA",
    parent: schema,
    fn: (st) => toSchemaV3({ schema, stackTrail: st, context }),
  });
  if (value !== undefined) {
    output[key] = value; // bad entries silently omitted
  }
}
```

A throw inside `toSchemaV3` becomes a `level: 'error'` `ParseIssue`, and the key
is skipped in the output map.

**Tier 2 — cascade pruning via `removeErroredItems`.** During the walk, every
`$ref` consumer is recorded. When a component has a parse error,
`removeErroredItems` removes the component. It removes each item that
referenced it, with an `INVALID_DEPENDENCY_REF` issue at the location of that
item. The cascade is transitive: when it removes a component, it also removes
the consumers of that component, at all depths.

The downstream Generate phase sees a smaller document with all surviving items
guaranteed valid. The mechanism in full — the two maps, the pruning walk,
and the implementation choices it rests on — is in
[error handling philosophy](../explanation/error-handling-philosophy.md#tier-2-cross-ref-via-removeerroreditems).

### Type-inference fallbacks

`toSchemaV3` (`core/parse/v3-{0,1}/schema/toSchemasV3.ts`) dispatches on
`schema.type`. But OAS documents in the wild often omit `type` for object-shaped
schemas. Rather than failing, Skmtc infers:

- Has `properties` → assume `type: 'object'`, log a `MISSING_OBJECT_TYPE`
  warning.
- Has `items` → assume `type: 'array'`, log a `MISSING_ARRAY_TYPE` warning.
- Has a string-shaped `enum` or recognized string `format` → assume
  `type: 'string'`, log a `MISSING_STRING_TYPE` warning.
- Otherwise → fall through to `toUnknown`, which produces an `OasUnknown`
  schema.

"Be lenient on input, strict on diagnostics" — incorrect schemas produce code
anyway, but every assumption shows up in the issue log.

### Forward-reference handling

A `$ref` may point at a definition that hasn't been parsed yet. Skmtc handles
this without a two-pass scheme by giving each `OasRef` a live reference to the
in-progress document:

```ts
// core/parse/v3-{0,1,2}/ref/toRefV31.ts
const oasRef = context.withStackTrail(stackTrail, () =>
  new OasRef({ refType, $ref, nullable }, context)
)

context.registerOasRef(stackTrail.clone(), oasRef)

return oasRef
```

The `OasRef` constructor stores `context.parsedDocument` — a
`SkmtcParsedDocument` wrapping the _same
mutable_ `OasDocument` instance that the rest of the parse is filling in. The
`OasRef`'s `.resolve()` looks up its target at call time. Resolution succeeds as
long as the target has been populated by the time anyone resolves — which is
always true after parse completes.

### Output guarantees

By the time `parse()` returns:

- Every item in the output `OasDocument` parsed without
  throwing.
- Every item that depended on a failed schema has been pruned, with an issue
  logged.
- `ParseContext.issues` contains the full diagnostic record.

The Generate phase can iterate `oasDocument.operations` and trust every
operation; it doesn't need defensive checks for "what if the request body schema
is malformed."

## Phase 2: Generate

**Purpose:** Walk the parsed document with the configured generators, producing
an in-memory map of files-to-render.

**Input:** `SkmtcParsedDocument`, `ClientSettings`, `toGeneratorConfigMap()`
(provides the registered generators).

**Output:** `{ files: Map<string, FileBase>, previews, enrichmentWarnings }`.

**Where it runs:** Inside the Worker.

### The outer loop

`GenerateContext.toArtifacts` (`core/context/GenerateContext.ts`) iterates
the configured generators. The model generators run first, then the
operation generators, then the webhook generators. Generators of one kind
run in the order of the config. For each generator, it applies the
whole-generator `skip` check, then dispatches by generator type:

```ts
generators.forEach(entry => {
  stackTrail.trace(entry.id, st => {
    if (this.settings.skip.includes(entry.id)) return

    switch (entry.type) {
      case 'oasOperation': this.#runSubjects(entry, operationSubjects, filters, st); break
      case 'webhook':      this.#runSubjects(entry, webhookSubjects, filters, st); break
      case 'model':        this.#runSubjects(entry, modelSubjects, filters, st); break
    }
  })
})
```

`#runSubjects` iterates the subjects and the variants of each. A subject is an
OpenAPI operation, a webhook or a refName. For each
variant, it calls the generator's `isSupported` capability gate, applies
item-level filters, then calls `entry.transform`. Both get the
subject (`operation`, `webhook` or `ref`). The transform is
where the generator produces its output — but not by returning strings (it
returns `void`). Instead, the transform calls
`context.insert({ projection: MyProjection, operation })` or
`context.insert({ projection: MyProjection, ref })`, which delegate to Drivers.

### The other order: subject by subject

A host can pass `onArtifact` to `toArtifacts`. The run then gives each file
to the host when the file is complete, and lets it go. For that, the outer
loop goes subject by subject: for one model or one operation, it runs every
generator of that kind.

- The models run in document order.
- The operations run in document order. An operation runs after the last
  model that it can reach.
- After each subject, the run gives the files that no later subject holds.

A file plan tells the run which subjects hold a file. The plan comes from
the `projections` that each entry lists, and from the `$ref`s that the
parser read.

No entry lists an Index, so the plan does not know its file. The run learns
the file from the first insert of the Index, and keeps it to the end. An
entry can also list a member of an Index that has no file of its own. Each
operation then holds every planned file, and the run gives the files after
the last operation.

The two orders write the same files. If two generators insert into one
file, the definitions in it can be in a different order. The order
generator by generator takes the model generators first. Thus, the order
of the kinds in the config changes no file, in either order. See
[`onArtifact`](../reference/api/to-artifacts.md#onartifact).

[`toArtifactsSteps`](../reference/api/to-artifacts.md#toartifactssteps) is the
same run in steps. It stops after each file, so the host can write the file
before the run makes the next one.

### The Driver lifecycle

When `transform` calls `context.insert({ projection: TanstackQuery, operation })`:

1. `new OasOperationDriver(...)` runs
   (`core/dsl/operation/oas/OasOperationDriver.ts`).
2. Driver computes
   `settings = context.toOperationContentSettings({ projection, operation })`,
   which parses the enrichments with the schema of the generator's entry. Then it
   calls the Projection's static `toIdentifierName`, `toIdentifierType` and
   `toExportPath`.
3. Driver looks up
   `context.findDefinition({ name: settings.identifier.name, exportPath: settings.exportPath })`.
4. **Cache hit + `affirmDefinition` passes:** Driver returns the cached
   `Definition`. No work done.
5. **Cache hit + `generatorKey` mismatch:** Driver throws
   `Registered definition mismatch`. Loud failure. Two models or two
   operations with one name do not get here by default. The second one
   has a counter in its name (`settings.generate.deduplicate`).
6. **Cache miss:** Driver instantiates
   `new projection({ context, operation, settings, options })`. The Projection's
   _constructor_ runs. It can call `register({ imports, ... })`, and
   `insert(...)` for its own dependencies, recursively. After the constructor returns, Driver wraps the value
   in a `Definition` and registers it via
   `context.register({ definitions: [definition], destinationPath: settings.exportPath })`.
7. If the calling file differs from `settings.exportPath` (e.g., a form file is
   asking for a hook in a services file), Driver also registers an import stitch
   into the calling file via `context.register({ imports, destinationPath })`.

### Why order doesn't matter

This is the single most important property of the Generate phase. Two facts
combine to make it work:

1. `toIdentifierName` and `toExportPath` are _pure functions_ of
   `(operation, enrichments, variant)`. Same inputs → same outputs.
2. The cache key is `(identifier.name, exportPath)`.

So whichever generator's `transform` runs first for a given
`(projection, operation)` pair triggers the construction. Later generators that
depend on the same projection (e.g., a form depending on a mutation hook) get a
cache hit. The output `#files` map has the same files in each order of the
outer loop. Some parts of a file can change with the order. See
[the other order](#the-other-order-subject-by-subject).

This is what underlies "generators run in any order" — it's a structural
property, not a feature you have to maintain.

### Output structure

`context.#files: Map<string, FileBase>`. The concrete code file class comes
from the language package (`TsFile` in `@skmtc/lang-typescript`); each one
contains:

- `imports: Map<module, TsImport>` — populated by
  `register({ imports })`. The per-module merge is what dedupes.
- `reExports: Map<module, TsReExport>` — populated by
  `register({ reExports })`.
- `index: FileIndex<TsDefinition>` — the definitions, keyed by
  declaration key, populated by `register({ definitions })`.
  First-write-wins.

The `JsonFile` variant is used when the path ends in `.json`; instead of
definitions, it holds a JSON value.

By the time Generate finishes, every file's contents are fully determined. The
map is what's handed to Render.

## Phase 3: Render

**Purpose:** Serialize the files map to a `Record<path, content>` artifacts
payload.

**Input:** `Map<string, FileBase>` from Generate.

**Output:**
`{ artifacts: Record<path, string>, files: Record<path, metadata> }`.

**Where it runs:** Inside the Worker.

### Mechanism

`RenderContext.collate` (`core/context/RenderContext.ts`) iterates the files
map and calls `file.toString()` on each:

```ts
const fileObjects: FileObject[] = fileEntries.map(([destinationPath, file]) => {
  return stackTrail.trace(destinationPath, (st) => {
    return renderFile({
      content: file.toString(),
      destinationPath,
      basePath: this.basePath,
    });
  });
});
```

Rendering a code file is language-specific: core declares the abstract
`FileBase`, and the language's file class owns `toString()`.
`TsFile.toString()` (`lang-typescript/src/TsFile.ts`) joins three
sections:

```ts
const body = [reExports, imports, definitions.map(definition => definition.toString())]
  .filter(section => Boolean(section.length))
  .map(section => section.join('\n'))
  .join('\n\n')
```

That's the entire transformation. Imports get assembled from the per-module
import map. Definitions get stringified via their own `toString()`
(which produces `export const X = VALUE;` via the `Definition` wrapper). The
sections are joined with blank lines. No formatting, no analysis, no
transformation.

### What Render does _not_ do

Render does not format. `renderFile` takes the `content` produced by
`file.toString()` and returns it unmodified:

```ts
const renderFile = (
  { content, destinationPath, basePath }: RenderFileArgs,
): FileObject => {
  const path = toResolvedArtifactPath({ basePath, destinationPath });
  return {
    content: content, // ← raw, no formatting
    path,
    destinationPath,
    lines: content.split("\n").length,
    characters: content.length,
  };
};
```

A `grep` for `prettier.format` across `@skmtc/core` returns zero hits. No
formatter — Prettier, Biome, `deno fmt`, or otherwise — runs inside the
pipeline. **The output of Render is unformatted.**

This is a deliberate architectural choice, not an omission: generators make
syntactically valid code, and the format is a separate step after the run. The
host can do that step with [`@skmtc/format`](../../format/README.md), which the
CLI runs with the formatters in
[`settings.format`](../reference/settings/client-json-schema.md#settingsformat-optional).
Or the consumer runs their own formatter (typically a pre-commit hook or build
script).

### Output structure

`{ artifacts, files }` where:

- `artifacts: Record<resolvedPath, content>` — the actual file contents keyed by
  their resolved disk path (with `basePath` applied).
- `files: Record<resolvedPath, { destinationPath, lines, characters }>` —
  metadata used by the manifest.

This is what the Worker `postMessage`s back to the host.

## Phase boundaries as invariants

The three-phase model encodes several invariants that other code relies on:

1. **Parse output is immutable to Generate.** Generate doesn't add or remove
   items from `oasDocument`; it only reads. If you needed to add a synthetic
   operation, you'd have to do it during parse, not generate.

2. **Generate output is fully determined before Render.** Render is pure
   serialization; if a definition isn't in `#files` by the end of Generate, it
   won't appear in output. There's no "Render-time hook" for adding content.

3. **The Worker boundary aligns with the parse-safety boundary.** OAS gets
   converted to v3 host-side (so the clone-safe JSON crosses cleanly), then
   parsed worker-side. `structuredClone` cannot copy the parsed class
   instances, which have cyclic back-references.

4. **The Worker boundary is also the security boundary.** Generators run
   sandboxed (no network, no subprocess). The host handles disk I/O outside the
   sandbox. The three-phase model maps cleanly onto this: parse and generate (in
   the worker) trust nothing from the host; persist (on the host) trusts only
   the artifact paths and contents that the worker returned.

## Common questions

**Can a generator run before Parse finishes?**

No. Generate operates on `SkmtcParsedDocument`, which only exists after Parse
completes. The two phases are strictly sequential.

**Can generators see each other's output during Generate?**

Yes — through the cache. When Generator A calls
`insert({ projection: BProjection, operation })`, the Driver instantiates `B` (if not cached)
and returns an `Inserted<...>` carrying the identifier name. A can use that name
in its own template. A cannot read B's _body_ (`toString()` output), but it
doesn't need to — coordination is by name, not by content.

**Can Render call back into Generate?**

No. Render is a one-way serialization. If your generator needs to know something
about other generators' output, it must happen during Generate via the
cross-generator coordination mechanism, not in Render.

**What happens if I throw in a generator's `transform`?**

`#runSubjects` (`core/context/GenerateContext.ts`) catches
it, logs an error, and marks the operation as `'error'` in the manifest. The
other operations still run, so the manifest records every failure. When every
generator has run, any error fails the run: a `RUN_FAILED` issue at
`toArtifacts:generate` lists the failed items, and the run writes no files.
The parser tolerates faults in the schema. Generators and enrichments are
your own code and configuration, so an error in them is a bug to fix.

**What happens if I throw in a Projection's _constructor_?**

The throw propagates up through the Driver, then up through `insert` in
the calling generator's `transform`. The catch in `#runSubjects`
handles it. So a constructor failure becomes an operation-level error in the
same way a transform-level failure does.

**Can two generators write to the same file?**

Yes — this is the common case. The form generator and the Tanstack Query
generator both write definitions into different files, but they also both write
imports into each other's files (when forms reference hooks). The `Set`-based
deduplication in `register({ imports })` handles same-module collisions; the
`Map.has` gate in `register({ definitions })` enforces first-write-wins.
Same-name collisions from different generators throw via `affirmDefinition` on
the Driver path.

## Further reading

- [How generators produce output](how-generators-produce-output.md) —
  `GenerateContext.toArtifacts`'s iteration loop and the pull-based Projection
  model.
- [Files, deduplication, and integrity](files-and-dedup.md) — what Drivers
  register into, and the `generatorKey` integrity check on top.
- [The Worker runtime](the-worker-runtime.md) — what happens at the worker
  boundary.
- [Cross-generator coordination](cross-generator-coordination.md) — the cache
  mechanism in depth.
- [Error handling philosophy](../explanation/error-handling-philosophy.md) — the manifest as
  canonical run record.
- [`reference/api/parse-context.md`](../reference/api/parse-context.md) — Parse
  API surface.
- [`reference/api/generate-context.md`](../reference/api/generate-context.md) —
  Generate API surface.
- [`reference/api/render-context.md`](../reference/api/render-context.md) —
  Render API surface.
