# Cross-generator coordination

> Why generators can run in any order and still produce consistent
> output: memoization keyed by deterministic identifiers, with cache
> hits guaranteed to produce the same Definition that a fresh
> construction would.

The whole mechanism in one page:
[Definitions and files](definitions-and-files.md). This page deepens
its multi-generator side.

Cross-generator coordination in Skmtc is **memoization keyed by
`(identifier.name, exportPath)`**, where both halves of the key are
pure functions of the input. Same inputs → same key → same cached
value. Generator execution order does not affect output.

## The one-line definition

When a generator needs output from a peer generator (e.g., a form
generator needs the Zod validator for its request body), it calls
`insert({ projection: PeerProjection, ref })` or
`insert({ projection: PeerProjection, operation })`. The Driver computes
the peer's identifier and exportPath, looks up the cache. Cache hit:
returns the existing Definition. Cache miss: constructs the peer
Projection, registers it, returns it. Either way, the consumer gets
the peer's name back via `.toName()` and uses it in its own template.

## The problem coordination solves

A multi-generator pipeline has dependencies. A form generator needs
the Zod schema for validation. A query hook generator needs the
TypeScript type for arguments. A table generator needs the query
hook to fetch data.

The naive answer is "run the dependency generator first." But that
requires:

- Knowing which generator goes first (a topological sort)
- Maintaining dependency declarations as generators evolve
- Handling conditional dependencies
- Resolving ambiguity when two generators could "be first"
- Coupling generators tightly — generator A has to know it depends
  on generator B

Skmtc's answer: **make order irrelevant**. Coordination happens
through a Map cache. Whoever needs a definition asks for it; if it's
already in the cache, return the cached value; if not, construct it.
Order of asking doesn't matter — same inputs produce the same
outputs.

## The mechanism: memoization by `(name, exportPath)`

The cache lives in `GenerateContext.#files`. Each `File` holds its
definitions in its `index` (a `FileIndex` in most languages). The cache key is
`(identifier.name, exportPath)` — name is the key within the file's
map, exportPath identifies which file's map.

Both halves of the key are computed by **static methods on the
Projection class**:

- `toIdentifierName({ operation, enrichments, variant, options })` → the name string
- `toExportPath({ operation, enrichments, variant, options, toWorkspacePath })` → the `WorkspacePath` of the file

`options` is present only when the Projection declares an options type
on its base factory: typed data the caller passes on the insert
(`{ options }`). It is part of identity for the same reason `variant`
is — fold it into the name whenever the output depends on it.

(A third static, `toIdentifierType`, supplies the non-name parts of
the identifier — entity type, exportedness — and runs only on cache
miss. It is not part of the cache key.)

These methods are required to be **pure functions** of their inputs.
No `this`-side state. No environmental reads. No async.

The purity invariant is what makes the memoization work. Two callers
asking for the same projection on the same operation compute the
same key. The first call creates the entry; subsequent calls hit
the cache.

## Identifier and exportPath are pure functions

From `gen-shadcn-form/src/base.ts`:

```ts
export const ShadcnFormBase = toTsOasOperationProjectionBase<EnrichmentSchema>({
  id: denoJson.name,

  toIdentifierName({ operation, variant }): string {
    const verb = capitalize(toMethodVerb(operation.method))
    const base = `${verb}${camelCase(operation.path, { upperFirst: true })}Form`
    return sanitizeIdentifier(withVariant(base, variant))
  },

  toIdentifierType: () => ({ type: 'variable' }),

  toExportPath({ operation, enrichments, variant, toWorkspacePath }): WorkspacePath {
    const name = this.toIdentifierName({ operation, enrichments, variant })
    return toWorkspacePath(`@/forms/${name}.generated.tsx`)
  }
})
```

The engine passes `toWorkspacePath` to `toExportPath`. It is the one way
to make a `WorkspacePath`, the branded type of a file path in the run.

Notice the constraints:

- Functions of `(operation, enrichments, variant, options)` only
- No `this`-side state read (this.someField doesn't influence outcome)
- No async (no Promise, no `await`)
- No environmental reads (no Date, no Math.random, no `process.env`)

If you violated any of these, two callers with the same
`(operation, enrichments, variant, options)` could compute different keys. The cache
would split into two entries, generators would produce duplicate
definitions with subtle differences, and the order-independence
guarantee would break.

The purity invariant is convention-enforced, not type-enforced.

## The Driver flow

There is one insert function. What says which definition you want goes
beside the projection:

| Call | Inserts |
|---|---|
| `insert({ projection, operation, variant?, options? })` | The definition of an operation |
| `insert({ projection, ref, variant?, options? })` | The definition of a model |
| `insert({ projection, webhook, variant?, options? })` | The definition of a webhook |
| `insert({ projection, params? })` | The definition of a projection with params, or an Index |
| `insert({ projection, schema, name })` | The definition of a schema that the generator builds itself |

`context.insert` also takes `destinationPath`: the file that uses the
definition. The schema form requires it, because that file gets the
definition. In a model, operation or webhook projection, call
`this.insert`. It has the same forms, and always uses the file of the
projection. A projection from the params base has no `insert`: call
`this.context.insert` with a `destinationPath`. The `insert` of an Index
is different: it puts the definition into the Index.

When code calls `context.insert({ projection: MyProjection, operation })`:

1. **Compute settings.** Driver calls `MyProjection.toIdentifierName(...)`
   and `MyProjection.toExportPath(...)` with the call's `variant` and
   `options` to produce the cache key (`toIdentifierType` fills in the
   rest of the identifier).

2. **Look up cache.** Driver calls
   `context.findDefinition({ name, exportPath })`.

3. **Cache hit?** Driver runs `affirmDefinition` integrity check:
   does the cached Definition's `generatorKey` match this Projection's
   `generatorKey`? Does its value implement `MyProjection`? Were its
   options equal to this call's? If yes → return cached. A
   `generatorKey` or options mismatch → throw
   `"Registered definition mismatch"` (for options: the Projection
   forgot to fold them into its name).

4. **Cache miss?** Driver instantiates `new MyProjection({...})`. The
   constructor runs — it may register imports, and call `insert` for
   *its* dependencies recursively. The Driver wraps the result in a
   `Definition`.

5. **Register the new Definition** in the target file via
   `context.register({ definitions, destinationPath: exportPath })`.

6. **Stitch the import.** If the calling file is different from the
   Projection's `exportPath`, register an import in the calling file
   pointing at the new Definition.

The recursion is depth-first. A form generator that calls
`insert({ projection: TanstackQuery, operation })` starts the full
construction of `TanstackQuery`. That construction has its own `insert`
calls for the Zod schema and the TS type. When the first `insert`
returns, the file map has the whole dependency chain.

`ModelDriver` also keeps a `PendingDefinition` entry for the model
while the Projection's constructor runs. This is the
*model-recursion* cycle-break. A `Ref` Snippet that calls
`toModelRef` for a model in that state gets it back `suspended`,
so a self-referential schema does not recurse. See
[the-type-system.md §Handling recursive types](the-type-system.md#handling-recursive-types--pending-entries).

## Why order doesn't matter

The structural argument:

- Two generators A and B exist. A depends on B's output.

- **Scenario 1**: A's `transform` runs first. A's constructor inserts
  B's Projection for the operation → the engine constructs it and
  caches it. Then B's own outer-loop `transform` runs → makes the same
  `insert` call → cache hit, no work.

- **Scenario 2**: B's `transform` runs first. The engine constructs B's
  Projection and caches it. Then A's `transform` runs → makes the same
  `insert` call → cache hit. The constructor of A's Projection gets
  B's name.

In both scenarios, the final `#files` map is identical. The only
difference is *which* `transform` triggered B's construction. The
output bytes are the same.

This is a **structural** property, not a heuristic. The system
*can't* produce order-dependent output because:

1. Cache lookup is the first step in the Driver flow
2. Keys are pure functions of input
3. Constructor side effects (`register`) are idempotent (Set/Map semantics)

Idempotency by construction is the
[design philosophy](../explanation/design-philosophy.md) principle
this property realizes.

## Cache integrity asymmetries

The integrity-check rigor differs by code path:

| Path | Check | Same-name collision from different generator |
|---|---|---|
| `insert` with `operation`, `ref` or `webhook`, through a Driver | `affirmDefinition`: `generatorKey` match + `instanceof` check | **Throws loudly** |
| `insert` with `params`, or with neither (an Index) | The definition must be of the same projection class and have equal params | **Throws loudly** |
| `insert` with `schema` and `name` | Name-only check | **Silent merge** |
| Direct `register({ definitions })` | Key-only check in the file's Index | First-write-wins silently |

The asymmetry is a known gap — the schema form
lacks the strict integrity check that the Driver path has. It matters
only when two calls give the same `name` to *different* schemas in one
file. The name of a model or an operation is safe: the schema gets a
counter. Use the schema form only for a schema that your generator
builds, such as `operation.toParametersObject()`. The schema of a body
or of a response is always a ref, so insert it with `ref`.

## Coordination is by name, not by content

A key consequence of the memoization model: **generators never read
each other's `toString()` output**. They reference peer outputs by
identifier name.

```ts
// In ShadcnForm's constructor
this.clientName = this.insert({ projection: TanstackQuery, operation }).toName()
// → e.g., "useCreateUsers"

// In ShadcnForm's toString
return `
  const mutator = ${this.clientName}()
  // ...
`
```

Each form of `insert` returns an `Inserted`. It has these members:

| Member | Gives |
|---|---|
| `toName()` | The name of the peer's identifier |
| `toIdentifier()` | The identifier |
| `toExportPath()` | The file of the definition |
| `toValue()` | The value: the peer's projection, such as an Index to insert into |
| `settings`, `definition` | The `ContentSettings` and the `Definition` |

The form embeds the name in its template. It never reads what
TanstackQuery's `toString()` actually produces.

This is the right architecture. Reading another generator's source
text would couple the consumer to formatting choices and force
re-parsing. Coordination by name keeps the interfaces clean and the
peer free to change its template internally.

## Why call `insert` instead of `Producer.toIdentifierName(op)`?

Static `Producer.toIdentifierName(op)` returns the same string as
`insert({ projection: Producer, operation }).toName()`, unless the engine
added a counter to the name. It's tempting to prefer the
static call — it looks lighter, doesn't allocate, and the name is what
the consumer's `toString()` actually needs. Don't. The static call
computes the name; `insert` *also* runs the four side effects
the framework needs to make that name resolve at render time.

| What `insert({ projection: Producer, operation })` does | What static `Producer.toIdentifierName(op)` skips |
|---|---|
| **Registers the producer's `Definition`** at `Producer.toExportPath(op)`. On a cache miss, the Driver instantiates `new Producer(...)`, wraps the value, and writes it into the target `File`'s Index. | If no Driver path ever runs the producer for `op`, the producer's value is never wrapped in a `Definition` and never lands in any `File`. The consumer's rendered code references an identifier no `File` exports. |
| **Registers the cross-File import.** When `consumer.settings.exportPath !== Producer.toExportPath(op)`, the Driver calls `register({ imports, destinationPath })` so the consumer's File has an `import { ProducerName } from 'producer/path'` entry. | The consumer's File contains the name string but no import line for it. The consumer app fails to resolve the symbol at TypeScript-compile time as `Cannot find name 'ProducerName'`. |
| **Establishes Definition registration order within a File.** The Driver writes the producer's Definition into the file's Index before returning control to the consumer's constructor — so when the File is later serialized, the producer's `export const` appears before the consumer's. | When the consumer's `toString()` produces an eager top-level expression that reads the producer's value at module load — e.g., `export const X = { ...PRODUCER_CONST }` — the producer can land *after* the consumer in the same File's serialization order. Result: `Cannot access 'PRODUCER_CONST' before initialization` (TDZ) at consumer-app runtime. The error is silent at TypeScript-compile time; it surfaces only when the generated code executes. |
| **Re-resolves the producer on every cache miss.** The Driver re-evaluates `Producer.toIdentifierName`, `Producer.toExportPath`, and (on miss) runs the constructor — including any nested `insert` calls. Refactors to the producer (rename, move, new transitive imports, new variant) follow through every consumer automatically. | The static call returns whatever the producer's `toIdentifierName` currently produces, but contributes nothing to import wiring, dependency Definition registration, or transitive composition. If the producer's `exportPath` moves, every static call site keeps returning the right name string while *no* call site updates the consumer File's import to point at the new location. |

Default: call `insert({ projection: Producer, operation })` and use `.toName()`. The
static form is justified only inside a static method on the
*consumer's* own Projection class, where `this` doesn't exist and the
call site has no constructor through which to side-effect anything.
Even there, a separate `insert` call must run elsewhere in
the dispatch chain so the producer's Definition and import are wired.

## Type-level coupling between generators

The cache-based coordination above wires *names*, *Definitions*, and
*imports* at Skmtc's generate time. There's a separate axis where one
generator's emitted output references the *TypeScript type* of another
generator's emitted value at the consumer app's compile time.

Two ways to write that type into the emitted output:

**By identifier** — emit a type expression that names the producer's
emitted type directly:

```ts
// Emitted in the consumer's output:
type Dto = CustomerCustomerDto
```

Use when the producer emits a named type and the consumer's emitted
code needs exactly that name in scope. The producer's identifier must
be importable into the consumer's File — same import-registration
requirement as any cross-File reference.

**By TypeScript inference** — emit a type expression derived from the
producer's emitted *value* using TS type operators:

```ts
// Emitted in the consumer's output:
type Dto = NonNullable<ReturnType<typeof useCustomer>['data']>
```

Use when the producer emits a value (hook, function, const) and the
consumer wants whatever type the value happens to expose. The consumer
doesn't need to know — or hardcode — the producer's identifier for the
type alias; whatever shape the producer's value has is what flows.

These solve different problems. The choice between them is about
*what's emitted in the consumer's output*, not about how the framework
wires things. Both still require the producer's value to be reachable
at the consumer app's compile time, which is what
`insert({ projection: Producer, operation })` in the consumer's
constructor wires.

## Common patterns

### Pattern: inserting a sibling Projection

```ts
// In base.ts
const MyBase = toTsOasOperationProjectionBase<EnrichmentSchema>({
  id, toIdentifierName, toIdentifierType, toExportPath
})

// In MyProjection.ts
class MyProjection extends MyBase {
  peerName: string

  constructor(args) {
    super(args)
    this.peerName = this.insert({
      projection: PeerProjection,
      operation: args.operation
    }).toName()
  }

  override toString() {
    return `... ${this.peerName} ...`
  }
}
```

The form with `operation` is the right call when you need a sibling
operation Projection (e.g., a form generator needs its mutation hook).

### Pattern: inserting the model of a body or a response

```ts
// Maybe<string>: `nothing` when the operation has no request body
this.bodyTypeName = operation
  .toRequestBodySchema()
  .map(ref => this.insert({ projection: TsProjection, ref }).toName())
```

The `schema` of each media type is a ref, so a body and a response are
always models. When the document has the schema inline, the parser makes
a component of it and gives the component a name.
`operation.toSuccessSchema()` gives the ref of the success response in
the same way.

### Pattern: inserting a schema that the generator builds

```ts
const argsType = this.insert({
  projection: TsProjection,
  schema: operation.toParametersObject(),
  name: `${this.settings.identifier.name}Args`
})
this.argsTypeName = argsType.toName()
```

The document has no such schema, so it has no ref and no name of its
own. The generator gives the name. The definition goes into the file of
the projection.

### Pattern: inserting into an Index

An Index is a definition that holds other definitions, such as a class
with one method for each operation. The entry inserts the Index first,
and then inserts the member into it:

```ts
transform({ context, operation, variant }) {
  const service = context.insert({
    projection: Service,
    params: toServiceParams(operation)
  })

  service.toValue().insert({ projection: ServiceMethod, operation, variant })
}
```

The first operation of a service constructs the Index. Each later
operation with the same params gets the same Index. See
[Index in the glossary](../reference/glossary.md#index).

### Pattern: composing in a Snippet

A Snippet inside a Projection can also insert peer Projections. A
Snippet has no file, so it has no `insert` of its own. Call
`context.insert` and pass `destinationPath`.

```ts
class FieldDispatch extends SnippetBase {
  refTargetName?: string

  constructor({ context, schema, destinationPath }) {
    super({ context })

    if (schema.isRef()) {
      this.refTargetName = context.insert({
        projection: SomePeerProjection,
        ref: schema,
        destinationPath
      }).toName()
    }
  }

  override toString() {
    return this.refTargetName ?? '/* inline */'
  }
}
```

### Pattern: operation-reference (consumer-chosen peer)

The patterns above cover *statically-known* peers — your
generator imports the peer's Projection class and hands it a specific
schema or operation. The **operation-reference protocol** covers the
harder case: your generator's output for one operation depends on
some *other* operation, whose identity the consumer specifies as a
string in their enrichment.

Example case: a form renders a field whose values come from a list
endpoint that the consumer names. The form generator doesn't know in
advance which endpoint backs the field; the consumer points at one
(by tag, fieldName, or path) in their enrichment payload.

```ts
// Inside a Snippet that decides what to render for one field.
// `field` is the entry of this field in the enrichments. `references` is
// a `setting`, so it is a `Maybe` of the tag, e.g. 'GetOffices'.
const operation = field.references.map(tag =>
  // 1. Look up the operation by name (here: a tag). The consumer
  //    has chosen the lookup key — its meaning is part of the
  //    consumer-generator's enrichment schema, not core.
  Maybe.fromUndefined(context.document.value.operations.find(op =>
    op.tags.includes(tag) &&
    // 2. Take only an operation that the producer can render. An
    //    insert of another operation throws. The producer's package
    //    exports the predicate, which is the function its entry uses.
    isSelectInputSupported({ context, operation: op })
  ))
)

// 3. Insert — same insert as the static-peer pattern.
//    The Driver dedupes Definition registration across calls and
//    registers the import on the calling file.
// 4. Keep the name in a producer. Its toString() writes the markup:
//    `<${this.selectName} lens={lens.focus('${this.path}').defined()} />`
// With no reference, or no such operation, build a plain field.
this.input = operation
  .map(operation => context.insert({
    projection: ShadcnSelectInput,
    operation,
    destinationPath: settings.exportPath
  }))
  .map(select => new SelectField({ context, path, selectName: select.toName() }))
  .valueOrElse(() => new PlainField({ context, path }))
```

The four meeting points between consumer and producer:

| Meeting point | Lives in |
|---|---|
| The reference string (tag / fieldName / path) | Consumer's enrichment payload, declared in the consumer's `enrichments.ts` |
| The predicate for an operation | A function that the producer's package exports, and that the `isSupported` of its entry uses |
| `toIdentifierName(op)` / `toExportPath(op)` | Producer's `base.ts` (the content-addressed identity) |
| `insert` call | Consumer's Projection / Snippet constructor |

The consumer imports the producer's Projection as a *type-level
package dependency* — exactly like `gen-shadcn-form` imports
`ShadcnSelectInput` from `gen-shadcn-select`. No runtime config
sharing, no cross-namespace enrichment peeking, and the dedup +
import-registration that the static-peer pattern gets stays intact.

**Anti-pattern**: reading the producer's enrichments directly from
`context.settings.enrichments['@scope/gen-other']`. That couples the
consumer to the producer's leaf shape (which is the producer's
private choice) and breaks the dependency-graph model. If you find
yourself reaching for it, you want an operation-reference enrichment
instead.

## Common questions

### Can two different generators produce the same identifier at the same path on purpose?

No — the Driver path will throw `"Registered definition mismatch"`.
The cache is a uniqueness invariant. If two generators legitimately
need the same name in the same place, one of them needs to
disambiguate (e.g., by adding a prefix in its `toIdentifierName`).

Two models, and two operations, are the exception. By default the
second one that claims a name gets a counter (`AuditLog2`) and a
`DUPLICATE_NAME` warning. Each reference has the name of its
definition. See
[`settings.generate`](../reference/settings/client-json-schema.md#settingsgenerate-optional).

### What if my Projection has a non-pure `toIdentifierName`?

The system will still run, but you lose the order-independence
guarantee. Cache lookups can be inconsistent, you may see duplicate
definitions appear or "Registered definition mismatch" errors that
are hard to debug. A model call with no projection options keeps its
first name and export path for the run, so the first call decides
both. The purity invariant is enforced by convention, not by the type
system.

### Is `transform` itself memoized?

No. The outer loop iterates `(generator, operation)` pairs and calls
each generator's `transform`. The memoization is at the *Projection*
level, not the generator level. A generator's `transform` runs once
per operation; the Projection's *constructor* may be skipped if the
cache is hit.

### Why is the schema form looser than the Driver path?

A schema that a generator builds has no place in the document. Thus the
engine has no key that says which schema a definition came from. It
compares only the name and the file. To keep two such schemas apart,
make `name` from `this.settings.identifier.name`, which is unique in its
scope.

### Can I read peer generators' source text in an emergency?

You shouldn't. The interface between generators is the *name*.
Reading source text couples you to formatting and breaks if the peer
generator changes its template literal. If you need more from a peer
than its name, the right answer is to add an enrichment to its
schema or contribute a public API to the peer.

### What's the cost of a cache miss vs hit?

A cache miss runs the full Projection constructor — which can
recursively trigger more constructions if the Projection has its own
`insert` calls. A cache hit is a Map lookup plus the
integrity check, basically free. In practice, the first generator
that asks for a given Projection pays the construction cost; all
later askers get hits.

### What happens if I `insert` from a generator that isn't installed?

You get a TypeScript error at the import level (the Projection class
isn't importable). Cross-generator coordination requires the peer
generator to be in `deno.json#imports` (either as a JSR install or a
local clone) so its source can be bundled into `worker.ts`.

## Further reading

- [How generators produce output](how-generators-produce-output.md) — `GenerateContext`'s iteration over `(generator × item)` pairs, `transform` as a side-effect hook, the pull-based Projection model that this page's cache key sits inside
- [Files, deduplication, and integrity](files-and-dedup.md) — the integrity-key (`generatorKey`) layer on top of the cache key documented here, plus the dedup rules for the file maps Drivers write into
- [Composing output with Stringable](stringable-composition.md) — how `Inserted.toName()` plugs into a consuming generator's template
- [The three phases](the-three-phases.md) — the broader pipeline context
- [Projections and Snippets](projections-and-snippets.md) — the DSL layer
- [How idempotency works](../explanation/how-idempotency-works.md) — the design rationale
- [API reference: generate-context](../reference/api/generate-context.md)
- [How to compose with another generator](../authoring/how-to/compose-with-another-generator.md) — the task-level guide
