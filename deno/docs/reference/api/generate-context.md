# GenerateContext

> The Generate-phase context. Owns the file map, orchestrates
> per-generator transforms, mediates cross-generator coordination
> through Drivers, and provides the `register` and `insert` functions
> that generators use to register output.

## Source

`skmtc/deno/core/context/GenerateContext.ts`

## Class

```ts
class GenerateContext implements GenerateContextType {
  document: SkmtcParsedDocument
  settings: RunSettings
  logger: Logger
  captureCurrentResult: (result: ResultType, stackTrail: StackTrail) => void
  toGeneratorConfigMap: <E = undefined>() => GeneratorsMapContainer<E>

  #files: Map<string, FileBase>            // private
  #previews: Record<string, Preview>       // private

  constructor(args: {
    document: SkmtcParsedDocument
    settings: ClientSettings | undefined
    logger: Logger
    captureCurrentResult: ...
    toGeneratorConfigMap: ...
  })

  toArtifacts(stackTrail: StackTrail): GenerateResult
  register(args: ContextRegisterArgs): void
  registerJson(args: RegisterJsonArgs): void
  registerMarkdown(args: RegisterMarkdownArgs): void
  getFile(filePath: WorkspacePath): FileBase | undefined
  getFileByWorkspacePath(path: WorkspacePath): FileBase | undefined
  addFile<File extends FileBase>(file: File): File
  get inspectedFiles(): ReadonlyMap<string, FileBase>
  insert<V, Params>(args: InsertParamsArgs<V, Params>): Inserted<V, undefined>
  insert<V, E, P>(args: InsertOasOperationArgs<V, E, P>): Inserted<V, E>
  insert<V, E, P>(args: InsertModelArgs<V, E, P>): Inserted<V, E>
  insert<V, E, P>(args: InsertWebhookArgs<V, E, P>): Inserted<V, E>
  insert<S, V, E, P>(args: InsertSchemaArgs<S, V, E, P>): InsertedSchema<S>
  claimInlineName(args: ClaimInlineNameArgs): string
  findDefinition(args: FindDefinitionArgs): DefinitionBase | undefined
  toOperationContentSettings<V, E, P>(args: ToOperationSettingsArgs<V, E, P>): ContentSettings<E>
  toWebhookContentSettings<V, E, P>(args: ToWebhookSettingsArgs<V, E, P>): ContentSettings<E>
  toModelContentSettings<V, E, P>(args: BuildModelSettingsArgs<V, E, P>): ContentSettings<E>
  toParamsContentSettings<V, Params>(args: InsertParamsArgs<V, Params>): ContentSettings
  resolveSchemaRefOnce(ref: RefParts): OasSchema | OasRef<'schema'>
}
```

## Constructor

Constructed internally by `toArtifacts`. Generators receive a
`GenerateContextType` (the interface) on their `transform`'s `context`
parameter — not the class directly.

You won't typically instantiate `GenerateContext` yourself unless
writing engine-level test scaffolding.

## Properties

### `document: SkmtcParsedDocument`

The parsed source document, wrapped in the discriminated union:

```ts
type SkmtcParsedDocument =
  | { type: 'oas', value: OasDocument }
```

`type` is always `'oas'`.

### `settings: RunSettings`

The user's `skmtc.config.json#settings` block, with a default for each
setting that generation reads. It is never `undefined`. When the host
gives no settings, each of these settings has its default:

| Setting | Default |
| --- | --- |
| `basePath` | `''` |
| `packages`, `include`, `skip` | `[]` |
| `enrichments` | `{}` |
| `generatedSuffix` | `'.generated'` |
| `generate` | `{ deduplicate: 'increment', fileCase: 'merge' }` |

Read a setting as it is, with no `?.` and no `??`. The type is in
`@skmtc/core/Settings`, and `toRunSettings(settings)` makes one from the
settings of a host.

### `logger: Logger`

The structured logger of the run. A transform can log through it, for
example `context.logger.warn('could not collate example')`. A line
that a transform logs carries the stack trail of the item, and
`toArtifacts` returns it in `logs`. A `warn` line sets the result of
the item to `'warning'`, and an `error` line sets it to `'error'`.

### `captureCurrentResult: (result: ResultType, stackTrail: StackTrail) => void`

Called by the engine to record per-item outcomes
(`success | warning | error | skipped | notSupported`) into the
manifest. Generators don't call this directly.

### `toGeneratorConfigMap`

A function returning the configured generator map. Called by
`toArtifacts` to iterate generators. Generators don't call this.

### `#files`, `#previews` (private)

The accumulated file map (`Map<path, FileBase>`) and preview
objects. Mutated by `register` and the Drivers. Read through
`getFile`, `getFileByWorkspacePath`, `inspectedFiles`, and
`findDefinition`.

The key of a file is its normalized path. `addFile` normalizes the
path of the file it adds, and writes that path to `file.path`.

## Methods

### `getFile(filePath: WorkspacePath): FileBase | undefined`

The file at `filePath`, or `undefined`. The engine looks `filePath` up
as it is first, because a key is a normalized path. It normalizes
`filePath` only when it is not a key.

### `getFileByWorkspacePath(path: WorkspacePath): FileBase | undefined`

The file at a normalized path, or `undefined`. The engine looks the
path up as it is and does not normalize it again. When there is no
file at a `WorkspacePath`, there is no file at that path in any form.
The Drivers use it for `ContentSettings.exportPath`.

### `toArtifacts(stackTrail: StackTrail): GenerateResult`

The engine entry point. Iterates the configured generators, applies
skip/include filters, calls each generator's `transform` for every
matching operation/model, accumulates output. Returns
`{ files, previews }`.

Generators don't call this — it's invoked by the engine.

### `register(args: ContextRegisterArgs): void`

The neutral side-effect API — **pure data**, already standardized
into language objects (`core/context/generateTypes.ts`):

```ts
type ContextRegisterArgs = {
  imports?: ImportBase[]
  reExports?: ReExportBase[]
  definitions?: (DefinitionBase | undefined)[]
  custom?: Stringable
  destinationPath: WorkspacePath
}
```

The engine never sees a concise, TS-shaped import vocabulary and
never creates files here: callers pre-create the destination file
through their language (the lang package's `register` function, the
Drivers), and a file-miss is a loud throw.

Generator code does not call this directly — it uses the language
package's concise form (`TsRegisterArgs`:
`imports?: Record<string, ImportNameArg[]>`, `reExports?`,
`definitions?`, `custom?`), through `this.register(...)` on a
Projection (own-file), `this.registerInto(path, ...)`, or the
standalone `register(context, args)` function from
`@skmtc/lang-typescript` — which converts to structured objects,
creates the `TsFile` on first write, and delegates here.

**Idempotent.** Imports merge per module via `TsImport.merge`;
definitions first-write-wins per declaration slot. Safe to call
repeatedly with the same payload.

Common usage from a Projection constructor (the veneer's own-file
wrapper):

```ts
this.register({
  imports: {
    'react-hook-form': ['useForm'],
    '@/components/ui/form': ['Form']
  }
})
```

### `registerJson(args: RegisterJsonArgs): void`

For files whose destination path ends in `.json`. Registers a JSON
value as the file's content.

```ts
type RegisterJsonArgs = {
  destinationPath: WorkspacePath
  json: Record<string, unknown>
}
```

The destination file must be created as a `JsonFile` (happens
automatically when the path ends in `.json`).

### `insert(args): Inserted`

Insert the definition of a projection. `insert` takes one object. The
object has the projection class, and the key next to it says which
definition it is:

| Form | Arguments | Inserts |
|---|---|---|
| Operation | `{ projection, operation, variant? }` | The definition of an operation projection |
| Model | `{ projection, ref, variant? }` | The definition of a model projection |
| Webhook | `{ projection, webhook, variant? }` | The definition of a webhook projection |
| Params | `{ projection, params? }` | The definition of a projection with params, such as an Index |
| Schema | `{ projection, schema, name, destinationPath }` | The definition of a schema that the generator builds itself |

`insert` is idempotent. The first call builds the definition and
registers it in its file. Each later call for the same definition gives
the same one. When `destinationPath` is another file, that file gets the
import.

Each form returns an [`Inserted`](dsl-inserted.md). Use `.toName()` to
get the name of the peer for your template, and `.toValue()` to get its
value.

A model, operation or webhook projection has `this.insert(...)` with the
same forms. It always uses the file of the projection as
`destinationPath`. A projection from the params base has no `insert`:
call `this.context.insert` with a `destinationPath`. An Index has `insert`
too, without the schema form: it puts the definition into the Index. See
[projection bases](projection-bases.md).

The operation, model and webhook forms throw
`"Registered definition mismatch"` when the cache has a definition at the
same `(name, exportPath)` from a different generator. For two models or
two operations with one name, they throw only when
`settings.generate.deduplicate` is `none`. By default the second one
gets a counter in its name, and `.toName()` returns that name.

#### An operation: `{ projection, operation }`

```ts
type InsertOasOperationArgs<V, E, P> = {
  projection: OasOperationProjection<V, E, P>  // class, not instance
  operation: OasOperation
  index?: IndexTarget                          // an Index passes itself
  destinationPath?: WorkspacePath              // the file that uses the definition
  noExport?: boolean
  variant?: string                             // 'main' when omitted
  options: P                                   // only when the peer declares options
}
```

`P` is the peer's `ProjectionOptions`: caller options the peer declared
on its base factory. A peer that declares none takes no `options` key;
a peer that declares `T | undefined` takes it optionally.

A projection with no `toExportPath` has no file of its own. Insert it
into an Index: `index.insert({ projection, operation })`.

#### A model: `{ projection, ref }`

```ts
type InsertModelArgs<V, E, P> = {
  projection: ModelProjection<V, E, P>
  ref: RefParts
  index?: IndexTarget
  destinationPath?: WorkspacePath
  noExport?: boolean
  variant?: string
  options: P                                   // only when the peer declares options
}
```

`ref` is the model's `RefParts`: `{ refName, refPath, origin }`. An
`OasRef<'schema'>` fits it as it is: `insert({ projection: Peer, ref })`.
For a component known only by name, build the ref with
`toSchemaComponentRef(refName)`, which gives `refPath`
`#/components/schemas`.

The schema of a request body and of a response is a ref, so it uses this
form.

A cache hit whose options differ from the call's throws
`"Registered definition mismatch"`, so a peer whose output depends on its
options must fold them into `toIdentifierName`.

Model Projections use this form to refer to each other. For example, a
Zod Projection refers to a TypeScript-type Projection for the same ref.

#### A webhook: `{ projection, webhook }`

```ts
type InsertWebhookArgs<V, E, P> = {
  projection: WebhookProjection<V, E, P>
  webhook: OasWebhook
  index?: IndexTarget
  destinationPath?: WorkspacePath
  noExport?: boolean
  variant?: string
  options: P                                   // only when the peer declares options
}
```

See [webhook generators](webhook-generators.md).

#### A projection with params: `{ projection, params }`

```ts
type InsertParamsArgs<V, Params> = {
  projection: ParamsProjection<V, Params>
  params: Params                               // omit it for a projection with no params
  index?: IndexTarget
  destinationPath?: WorkspacePath
}
```

The projection has no subject. Its name and its file come from its
params, so two inserts with the same params give the same definition.
`insert` throws when two different params give one definition.

An entry inserts an Index in this form, and then inserts a member into
its value:

```ts
context
  .insert({ projection: Service, params: { name: 'pets' } })
  .toValue()
  .insert({ projection: ServiceMethod, operation, variant })
```

#### A schema: `{ projection, schema, name, destinationPath }`

```ts
type InsertSchemaArgs<S extends OasSchema | OasVoid, V, E, P> = {
  projection: NormalizedModelProjection<V, E, P>
  schema: S
  name: string                                 // the name of the definition
  destinationPath: WorkspacePath               // the file that gets the definition
  noExport?: boolean
}
```

Use this form for a schema that the generator builds itself, such as
`operation.toParametersObject()`. The schema has no component, so it has
no name of its own. A ref does not fit this form: insert it with `ref`.

The router of `projection` (`schemaToValueFn`) renders the schema, and
the form constructs no projection. Thus it takes no `variant` and no
`options`: put what makes the definition different into `name`.

`insert` asks `claimInlineName` for the name, and caches by that name and
`destinationPath`. **Name-only check**: it does not verify which
generator made the definition (a known integrity gap). Read the name
with `.toName()`, because the name can have a counter.

### `claimInlineName({ name, destinationPath, lang, projection? }): string`

The name in the run of a definition that a generator names itself: an
inline schema. Call it before you make the identifier, and use the
name it returns.

```ts
claimInlineName(args: {
  name: string
  destinationPath: WorkspacePath
  lang: Lang
  projection?: unknown
}): string
```

The name has a counter in two cases
(`settings.generate.deduplicate: increment`):

- A model or an operation has `name` in the scope of
  `destinationPath` (`lang.toNameScope`). The engine first names the
  models and the operations of each declared projection class. It also
  names the component models of `projection`. Without
  `projection`, it names those of the model that it builds now. A
  model or an operation thus always has its name. The run adds one
  `DUPLICATE_NAME` warning.
- The definition that the engine builds now has a counter. The inline
  definition gets the same counter. A `name` that contains the name of
  that definition (in any case) has the counter already. Thus
  `${settings.identifier.name}Body` gets no other counter.

Two inline schemas that ask for one name get that one name: the
caller decides what that is. With `deduplicate: none`, the method
returns `name`.

### `findDefinition({ name, exportPath }): DefinitionBase | undefined`

Cache lookup. Returns the existing Definition or `undefined`.

```ts
findDefinition(args: {
  name: string
  exportPath: WorkspacePath
  into?: IndexPath   // the path to an Index in the file to look in
}): DefinitionBase | undefined
```

(There is no `defineAndRegister` on `GenerateContext` — the
define-and-register combinator lives in the language package:
`defineAndRegister(context, args)` from `@skmtc/lang-typescript`.
A `TsSnippet` also has it as a method. A projection does not, so it
calls the function.)

Used by Drivers as the first step of insert flows. A generator does not
need it to make a definition once: `insert` finds the definition or
builds it. For a definition that is for no operation and no model, insert
a [projection with params](projection-bases.md#totsparamsprojectionbaseparamsconfig).

### `toOperationContentSettings<V, E, P>(args)`, `toModelContentSettings<V, E, P>(args)`

Compute `ContentSettings` (identifier + exportPath + enrichments)
for a projection on a given operation or ref. Used by Drivers;
generators rarely call directly. `args` carries `options` on the same
terms as the insert calls: required when the projection declares
options, absent otherwise.

Each method finds the entry with the projection's `id` and calls its
[`toEnrichments`](entry-factories.md#toenrichments-made-by-the-factory)
first. Then it calls the projection's statics with the result. It
throws when the stack has no entry with the `id`, or when the entry
and the projection have different types. The three methods for a
subject (operation, webhook, model) also throw when the `isSupported`
of the entry rejects the subject. This holds for a call that only
reads a name or a path, too.

`toModelContentSettings` calls `toEnrichments` and `toIdentifierType`
each time. With no options, it calls `toIdentifierName` and
`toExportPath` once in a run for each projection, ref and variant. With
options, it calls them each time.

### `toParamsContentSettings<V, Params>({ projection, params }): ContentSettings`

The identifier and the export path of a projection with params, such as
an Index. It takes the arguments of the `params` form of `insert`. It
builds nothing and registers nothing. The result has no enrichments,
because the projection has no subject.

### `parseEnrichments<E>({ generatorId, subjectPath, schema }): E`

Read the `{ subject, generator, stack }` enrichments of a generator and
parse them with `schema`. The `toEnrichments` of an entry calls it. A
generator calls `toEnrichments` on its entry.

- `subjectPath` is the place of the subject's values under
  `[generatorId]`, with the variant. An example is
  `['/pets', 'get', 'main']`.
- It records each read. After the run, core uses the record to report
  the enrichments that nothing read.
- It reports each key that the schema does not have as
  `UNKNOWN_ENRICHMENT_KEY`. It does not check the `stack` scope, because
  all generators share that scope.
- It throws when a value does not agree with the schema. The message
  gives the place of each wrong value in `skmtc.config.json`.

### `resolveSchemaRefOnce(ref): OasSchema | OasRef<'schema'>`

One-step ref resolution. With `refPath` `#/components/schemas`, it
reads the component named `refName`. With any other `refPath`, it reads
the target that the parser kept under the whole pointer, such as a
`$defs` entry. Throws `DanglingRefError` when no schema is there.

A model projection receives its `ref` in the constructor; pass it as it
is: `resolveSchemaRefOnce(ref)`. An `OasRef<'schema'>` fits too. A
model's recursion goes
through `toModelRef`, not through this call (see
[recursive types in the type system](../../concepts/the-type-system.md#handling-recursive-types--pending-entries)).

Used internally during model dispatch; generators reaching for
schemas usually use `OasRef.resolve()` instead.

## Examples

### Inside a Projection constructor

```ts
// MyBase = toTsOasOperationProjectionBase<E>({ id, toIdentifierName, toIdentifierType, toExportPath }) in base.ts

class MyProjection extends MyBase {
  argsTypeName: string
  bodyTypeName: Maybe<string>
  hookName: string

  constructor(args: OasOperationProjectionConstructorArgs<EnrichmentSchema>) {
    super(args)

    const { operation, settings } = args

    // A schema that the generator builds: it gets a name
    this.argsTypeName = this.insert({
      projection: TsProjection,
      schema: operation.toParametersObject(),
      name: `${settings.identifier.name}Args`
    }).toName()

    // The body is a ref to a model
    this.bodyTypeName = operation
      .toRequestBodySchema()
      .map(ref => this.insert({ projection: TsProjection, ref }).toName())

    this.hookName = this.insert({ projection: TanstackQuery, operation }).toName()

    // Register imports
    this.register({
      imports: {
        'react-hook-form': ['useForm'],
        '@hookform/resolvers/zod': ['zodResolver']
      }
    })
  }
}
```

### Inside a Snippet

A Snippet has no `insert` of its own, so it calls `context.insert` with
an explicit `destinationPath`:

```ts
type MyFieldSnippetArgs = {
  context: GenerateContextType
  ref: OasRef<'schema'>
  destinationPath: WorkspacePath
}

class MyFieldSnippet extends TsSnippet {
  modelName: string

  constructor({ context, ref, destinationPath }: MyFieldSnippetArgs) {
    super({ context })

    this.modelName = context
      .insert({ projection: SomeProjection, ref, destinationPath })
      .toName()
  }
}
```

## Common questions

### What's the difference between `context.insert` and `this.insert` on a projection base?

Same name, two methods. The one on `GenerateContext` takes an
explicit `destinationPath`. The one on a model, operation or webhook
projection always uses `this.settings.exportPath` as
`destinationPath`, and forwards to the context method. The one on an
Index puts the definition into that Index.

### Can I read `#files` directly?

Not directly — it's private, because direct mutation would bypass
deduplication, cache integrity checks, and the `register` contract.
Read seams: `findDefinition` for the cross-generator cache,
`getFile(path)` for a single file, and the read-only
`inspectedFiles` map for enumeration (an inspection/tooling seam,
not a coordination surface).

### What happens if `transform` throws?

`#runSubjects` catches the throw and marks the result of that
subject as `'error'` in the manifest. It logs one `ERROR` line with
the message and stack of the error, at the trail of the subject.
Then it continues with the other subjects. When every generator has
run, `toArtifacts` throws `GenerationFailure`, which lists every
subject that failed. The run writes no files.

### Can I `insert` a projection of a generator that isn't installed?

You'll get a TypeScript error at the import level — the peer
Projection class isn't importable. Cross-generator coordination
requires the peer to be in `deno.json#imports` so its source is
bundled into `worker.ts`.

### How does `register` know which File to register into?

The `destinationPath` argument. The neutral `context.register`
never creates files — a miss is a loud throw. The file is
pre-created by the caller's language layer: the lang package's
`register` function constructs the `TsFile` on first write (and the
Drivers do the same on their paths). `registerJson` /
`registerMarkdown` create their `JsonFile` / `MarkdownFile`
counterparts.

### What's the relationship between `register` and Drivers?

Drivers call `register` (specifically `register({ definitions })`)
as part of their flow. Generators *can* call `register` directly,
but typically call `insert`, because it handles the Driver lifecycle
(cache check, peer construction, integrity verification).

Direct `register({ definitions })` bypasses cross-generator
coordination — the Definition exists in the file but isn't
discoverable via `findDefinition` from other generators in the
correct way. Use only for one-off definitions that don't participate
in cross-generator dispatch.

## Related types

```ts
// What insert returns
class Inserted<V, E> {
  settings: ContentSettings<E>
  definition: GeneratedDefinition<V>
  toName(): string                        // settings.identifier.name
  toIdentifier(): IdentifierBase          // settings.identifier
  toExportPath(): WorkspacePath           // settings.exportPath
  toValue(): V                            // definition.value
}

// Per-item result tracking
type ResultType = 'success' | 'warning' | 'error' | 'skipped' | 'notSupported'

// Engine output
type GenerateResult = {
  files: Map<string, FileBase>
  previews: Record<string, Preview>
}
```

## See also

- [Cross-generator coordination concept](../../concepts/cross-generator-coordination.md) — the memoization model
- [The three phases concept](../../concepts/the-three-phases.md) — pipeline context
- [API: ParseContext](parse-context.md) — what runs before GenerateContext
- [API: RenderContext](render-context.md) — what runs after
- [API: Projection bases](projection-bases.md) — the classes that `insert` takes, and their own `insert`
- [API: Definition](dsl-definition.md) — what `register({ definitions })` accepts
- [How generators produce output](../../concepts/how-generators-produce-output.md) — the operational model over this API
