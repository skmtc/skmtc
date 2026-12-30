# Engine rules

What the engine does with your producers, and the rules that a clone of
a stock generator does not show. Read the section for the work in hand.

The engine has three phases: parse, **generate** (your code runs here)
and render (`toString()` runs once for each file, only here). During
generate the output does not exist. Your code builds producers that the
engine can walk, attribute, reuse and take imports from.

## The package

Generator source code is the customization surface. Stock generators
write their export paths and their peer imports in the source, so a
clone is where you change them.

```
gen-x/  deno.json          name @scope/gen-*, @skmtc/* as caret ranges (^x.y.z),
                           lint plugin jsr:@skmtc/lint-plugin
        mod.ts             re-exports, and `export { entry as default }`
        src/mod.ts         the entry: toModelEntry / toOasOperationEntry
        src/base.ts        names and export paths, through the lang base factory
        src/enrichments.ts the enrichment schema
        src/XProjection.ts the projection: its constructor builds the value tree
        src/<router>.ts    schema type to producer
```

- Declare `@skmtc/*` dependencies as caret ranges, also where the
  source you cloned pins them exactly. An exact pin of core puts a
  second copy of core in the bundle when the project pins another one.
  Name `@skmtc/core` in your own `deno.json`, and not only the language
  package. A caret range on a version before 1.0 accepts patches only:
  `^0.85.0` accepts `0.85.1` and refuses `0.86.0`. A minor of a `@skmtc`
  package can break your generator, and a patch does not.
- Change the names and paths in `base.ts` and the classes behind the
  router. Keep the rest of the shape.

## Identity before construction

`toIdentifierName`, `toIdentifierType` and `toExportPath` are statics.
The engine computes them from the subject, the enrichments and the
variant, and it builds no producer to do so. This is how the engine
looks a definition up before it builds one, and how another generator
knows where your definition will be.

- A name depends only on what the statics receive. It never depends on
  what a constructor found.
- Models take their name from `ref.refName`, with core's `camelCase`,
  `capitalize` and `decapitalize`. Operations take theirs from the
  method and the path, with core's `toEndpointName` (`post` gives
  `Create`, `put` gives `Update`). No stock generator reads
  `operationId`.

## The cache

No plugin registry, no dependency graph, no topological sort: the cache
is the file map, keyed by identifier name and export path, and every
producer creates its own dependencies. The order of generators does not
change which files, definitions and names a run gives. Do not propose
an order, a priority or a pass before generation.

- When your code inserts a model, the engine looks the definition up.
  On a hit it reuses the definition, runs no constructor, and adds the
  import. On a miss it builds the model.
- A reference back to a model that is still under construction (a
  cycle) goes through `toModelRef`. See `model.md`.
- A definition can claim the name of another where the engine cannot
  give it a counter. The run then fails with
  `Registered definition mismatch`. That is a webhook, a name with
  options, or a definition that a generator registers itself.
- Two models or two operations with one name do not fail. The second
  gets a counter (`AuditLog2`, `createApiOrders2`) and a
  `DUPLICATE_NAME` warning, unless `settings.generate.deduplicate` is
  `none`. The order of the document decides which one gets the
  counter. For models it is the order of `components.schemas`. For
  operations it is the order of `paths`, then of the methods. An
  operation that your entry does not take claims no name (`isSupported`,
  `include`, `skip`). The language package sets the scope of a name
  (`toNameScope` of its `Lang`): the file (TypeScript, Python), the
  folder (Go, Java, Rust), or the whole run (Swift, Erlang). Two
  models, operations or Indexes with one name get a counter only when
  the name is in one scope. In a language with one declaration in each
  file (`oneDeclarationPerFile` of its `Lang`: Java), two definitions
  with one file get a counter too, also when the two paths differ only
  in case.
  Read a
  peer's name from the insert, or call
  the static `toIdentifierName` on the peer's class in the run: both
  give the name with the counter. The static only reads the name. It
  gives the generator's own name outside a run, for a name with
  options, and when you call it away from its class
  (`const { toIdentifierName } = Peer`).
- An operation with no file of its own can be in more than one Index. It
  claims its name in each Index, so it can have a counter in one and none
  in the other. The static does not say which Index it asks about, and gives the
  name from the first. Read the name from the insert into that Index.
- A projection with params, such as an Index, also gets a counter when
  another definition has its name (`PetsService2`). Read its name from the
  insert: its static gives the name with no counter.
- `toExportPath` returns a `WorkspacePath`. Only the function
  `toWorkspacePath`, which the engine gives it, makes one:
  `toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath('@/models/x.ts')`.
  It adds the suffix of generated files. For a file with a fixed name,
  such as `mod.rs`, pass `{ suffix: false }` as the second argument.
- A projection class can extend its base and override a static, such as
  `toIdentifierName`. `HandlerInput` of `@skmtc/gen-hono` does this.
- `toExportPath` gets `name`, the name of the definition in the run.
  Build the path from `name` where the file must have the name of its
  declaration. The second `Interval` is then in `Interval2.java`. A
  path that you build from the subject or from `params` stays as it is.
  This applies to a model, an operation and a projection with params.
- An inline definition that you name yourself gets its name from the
  engine. Before you make the identifier, call
  `this.context.claimInlineName({ name, destinationPath, lang })` and
  use the name it returns. `insert({ projection, schema, name })` does
  this for its `name`. The name has a counter when a model or an operation
  has it in the scope. It also has the counter of the definition that
  the engine builds now: in `createApiOrders2`, the name
  `CreateApiOrdersArgs` becomes `CreateApiOrdersArgs2`. A name that you
  build from `settings.identifier.name` has that counter already and gets
  no other: `CreateApiOrders2Args`. Two inline schemas that ask for one
  name get no counter.
- **A hit is by name and path, never by input.** The cache returns
  what the first caller built, so everything your output depends on
  must be in the name or the path: the subject, the variant, the
  options. A model hit is checked against its generator key and its
  options. The engine does not check a schema that you build. The
  `schema` form of `insert` reuses whatever holds `name` at that path. Two
  different schemas with one `name` then share the first one's
  definition, with no error. Give each schema its own `name`: your
  identifier name plus its role (`Args`, `Params`).
- **The cache lasts one run; what outlives it is a hash of your
  output.** Each run builds every file again. The CLI keeps a hash of
  each file it wrote and skips the write when the new text is the same.
  A host can store a result under a hash of the document and the stack
  (the hub does, for operation code). Both hold only when the same
  document, enrichments and generator code give the same bytes, so
  build your output from those three alone. A date, a random id, an
  environment variable or a counter in module state makes every run a
  change, and makes a stored result wrong.

## Another generator's output

A peer has two doors: `insert`, and an API that the peer's package
exports. `insert` takes one object. What says which definition it is
goes beside `projection`:

| You insert | The object |
|---|---|
| The definition of an operation | `{ projection, operation }` |
| A model | `{ projection, ref }` |
| The definition of a webhook | `{ projection, webhook }` |
| A projection with params, or an Index | `{ projection, params }` |
| A schema that you build, such as `operation.toParametersObject()` | `{ projection, schema, name }` |

- The operation, model and webhook forms also take `variant`,
  `noExport`, and the `options` of a peer that declares them. The
  language package decides what `noExport` does. TypeScript leaves out
  `export`, and some packages do not read it: the skill of the language
  says which.
- `this.insert` on a model, operation or webhook projection writes for
  the projection's own file. From a snippet, call `context.insert` and
  give `destinationPath`: the file that the snippet renders into.
- A projection with params has no `insert`, and the `insert` of an Index
  puts a member into the Index. To use a peer in one of these, call
  `this.context.insert` with `destinationPath: this.settings.exportPath`.
- Each form returns an **`Inserted`**: `toName()`, `toIdentifier()`,
  `toExportPath()`, `toValue()`, `settings` and `definition`.
- To know a peer's name and path and build nothing, call
  `context.toModelContentSettings`. For a projection with params or an
  Index, call `context.toParamsContentSettings({ projection, params })`.
- Import a peer's projection through its package name
  (`@skmtc/gen-zod`), never through a relative path.
- The engine writes the import for what you insert. You write no import
  for a peer.
- An insert asks the `isSupported` of the projection's entry, and it
  throws for a subject that the entry rejects (core 0.87.0). This holds
  for your own projections too. So `isSupported` names each subject
  that the generator can render. In the `isSupported` of your entry,
  take only the subjects that your peers can render.
- A peer must be in the stack, because its entry tells core how to parse
  its enrichments. An insert of a generator that is not in the stack
  fails, and the message names the generator to add. List each projection you insert in the entry's `projections`:
  before the run starts, it then names each of their generators that
  the stack lacks. This check does not read the list of an entry that
  `settings.skip` names.
- A peer in the stack takes every subject that it supports. A consumer
  who wants only what you insert names the peer in `settings.skip`:
  its entry stays in the stack. The peer's own peers must be in the
  stack too, because your insert of the peer can insert them.

What the insert gives you is the convention: the name, the file, the
form of the declaration. When it is not what you want:

1. Do not call the peer's `toIdentifierName` or `toExportPath`, do not
   read the peer's enrichments, and do not build a `ref` from a string
   of your own. Attribution, enrichment routing and recursion all key
   on real refs.
2. Do not render a wider type for a shape you know
   (`Map<String, Any?>` for a known object).
3. Find how other code generators solve the same case. The usual
   answer is to make a named declaration and refer to it by name. Write
   a projection with params for it, and insert that projection. The
   first insert builds the declaration, and each later insert finds it.
4. Derive that name from the schema's own `stackTrail`, where you need
   it. `components/schemas/Order/properties/metadata` gives
   `OrderMetadata`. A trail that starts at an operation uses the
   operation's name (`CreateApiOrdersBody`). Start from `components` or
   `paths`, because the head of the trail holds frames that change with
   each run. Throw on a trail you do not know.
5. If the solution needs something the engine lacks, stop and report
   the gap. Do not write the engine's part in the generator.

## Shapes of generator

- **Projection.** One definition for each subject. The entry calls
  `context.insert({ projection, operation, variant })` or
  `context.insert({ projection, ref, variant })`.
- **Projection with params.** One definition for each set of params, and
  no subject. Its base comes from core's `toParamsProjectionBase`, or
  from the form of it in your lang package (`toTsParamsProjectionBase`).
  For a language package with no form of its own, give core's the
  snippet base of the language as its first argument:
  `toParamsProjectionBase(JavaSnippet, config)`, from
  `@skmtc/core/toParamsProjectionBase`. A class from core's factory has
  no `this.register` and no `this.registerInto`. Call the `register`
  function of the language package:
  `register(this.context, { …args, destinationPath: this.settings.exportPath })`.
  The statics get `params`. Two inserts with the same params give the
  same definition. Build the name or the path from the params. Two sets
  of params with one name in one file fail the run.
- **Index.** Many subjects add a named member to one declaration, such
  as a method for each operation in one class. An Index is a projection
  with params that also holds definitions. Make its base with your lang
  package's Index base, such as `toTsIndexBase` or `toGoIndexBase`:

  ```ts fragment
  // Service.ts: the container. Its params say which service it is.
  const ServiceBase = toGoIndexBase<ServiceMethod, ServiceParams>({
    id: denoJson.name,
    toIdentifierName: ({ params }) => toServiceName(params.name),
    toIdentifierType: () => ({ type: 'type' }),
    toExportPath: ({ params, toWorkspacePath }) => toWorkspacePath(toServicePath(params.name)),
  })

  // The entry inserts the Index, and then the member into it.
  transform({ context, operation, variant }) {
    const service = context.insert({ projection: Service, params: toServiceParams(operation) })

    service.toValue().insert({ projection: ServiceMethod, operation, variant })
  }
  ```

  - The first type argument is the type of the members. The second is
    the type of the params. Leave the params out when the run has one
    such Index.
  - The Index is only a container. It takes members of any kind: an
    operation, a model, a webhook, or another Index.
  - The base of the member decides its place. With no `toExportPath`, the
    member has no file, and the engine writes it only in the Index. With
    `toExportPath`, the member has a file of its own. The Index holds the
    member, and the file of the Index imports it.
  - Only an operation base and a base with params can leave out
    `toExportPath`. A model and a webhook always have a file of their
    own.
  - Set `importsMembers: false` in the config of the base when the code
    of the Index reaches its members another way, such as an `import()`
    at run time. The Index still holds each member, and its file gets no
    import of them.
  - Go lets a file have any name, so this path comes from `params`. Where
    the file must have the name of its declaration, as in Java, build the
    path from `name`: `({ name, toWorkspacePath }) => …`.
  - The name of a member is unique in its Index. When two operations with
    no file of their own have one name there, the second gets a counter.
    With `settings.generate.deduplicate` set to `none`, it fails.
  - The params decide if the variants of a subject share an Index. Put
    the variant in the params and in the name to get one Index for each
    variant.
  - List each member projection in the entry's `projections`. An Index
    has no subject, so it is not in that list.
  - An Index that writes a part for each member that it holds, such as
    the accessor of a service in a client, overrides `addDefinition`.
    Call `super.addDefinition(definition)` first. For a member with a
    file of its own, the engine calls it again for each insert of that
    member. So add the part only when `this.definitions.length` is
    larger after that call.

  Clone `@skmtc/gen-go-http`: `Services` is an Index of the services,
  `Service` is an Index of methods, and `ServiceMethod` is the member. In
  `@skmtc/gen-md-docs`, `TagGroup` has no file and is an Index in the
  Index `TopContents`.

  The entry inserts members after the constructor of the Index runs. The
  Index can also insert members from its own constructor, with
  `this.insert`. Thus build each part of the Index in the constructor over
  the `definitions` array, which grows as members arrive. In `toString()`, only filter, sort and
  join those definitions. A count is a snippet that reads the length of
  the array when it renders. gen-md-docs' `TopContents` shows this.
- **Accumulator.** Many subjects add to one definition, and what they add
  has no name of its own. Make the definition a projection with params,
  with a method that adds an item. The entry inserts the projection and
  calls that method on `toValue()`. That method is the one exception to
  "a constructor and `toString()`". The constructor builds each `List`
  over an array, and the method adds to the array. This works because a
  `List` reads its items when it renders. Clone `@skmtc/gen-express` (`ExpressApp`).

## Variants

The variant axis fans out at the engine, not the generator. One subject
can give several definitions through variants that the consumer
declares in enrichments. `'main'` is always present.

The consumer writes each variant as a key below the subject. The value
of the key is the `subject` enrichment of that variant:

```json
{
  "settings": {
    "enrichments": {
      "@scope/gen-forms": {
        "/quotes/{id}": {
          "patch": {
            "main": { "title": "Edit quote" },
            "customer": { "title": "Customer details" }
          }
        }
      }
    }
  }
}
```

- The engine calls `transform` once for each key, in the order of the
  keys. A subject with no keys gets one call, with `'main'`.
- A subject that has keys must have `main`. If it does not, the run
  stops with `must include a 'main' variant`. A value that the consumer
  writes with no variant level gives the same message, with the names of
  the settings as the variants: `Found variants: title`.
- A variant name has lower-case letters and digits, in words with one
  `-` between them: `line-items`. Another key stops the run with
  `have a variant name that is not valid`. The names that your
  `toVariants` gives must have this form too.
- A generator whose schema is `emptyEnrichmentSchema` has no variants.
  A key under its id fails the run with
  `reads no enrichments here. Remove the value.`

Where you get the variant:

| Place | `variant` |
|---|---|
| `transform`, `isSupported` and `toPreviewModule` of the entry | An argument |
| `toIdentifierName` and `toExportPath` of the base | An argument |
| A projection | `this.settings.variant` |
| `insert` of an operation, a model or a webhook | A key that you can leave out. The default is `'main'` |
| `insert` with `params` or with `schema` | No key. Put the variant in the `params` or in the `name` |

Your own definitions need these steps:

1. Take `variant` in `transform({ context, operation, variant })` and
   pass it to the `insert` of your projection.
2. Put it in the name, with `withVariant(name, variant)` in
   `toIdentifierName`. `'main'` gives the name as it is, and
   `'line-items'` adds `LineItems`. Build the export path from that
   name, so that each variant has its file. When the language has a
   name class, apply `withVariant` first, so that the rules of the class
   apply to the whole name:
   `new GoName(withVariant(toEndpointName(operation), variant)).toExported()`.
3. When a projection inserts another projection of your generator, pass
   `variant: this.settings.variant` to that insert. Without it, that
   definition has the settings of `main` in each variant.
4. When the entry has `toPreviewModule`, put the variant in the name of
   the preview too. Two previews with one name fail the run with
   `Cannot override preview module`.

A generator that leaves out step 1 or step 2 does not always fail:

| Fault | Result |
|---|---|
| `transform` does not pass `variant` to `insert` | Each call inserts the `main` definition, and the later calls find it. The run reports success, and the other variants have no output |
| The `insert` gets `variant`, and the name does not | The second variant of an operation or a model gets a counter (`Form2`) and a `DUPLICATE_NAME` warning. With `settings.generate.deduplicate` set to `none`, the run fails with `Registered definition mismatch`. A webhook gets no counter and always fails with that message |

The skeleton does neither of the first two steps, and some stock
generators that have settings for a subject do neither, such as
`@skmtc/gen-zod`. A clone of one of them gives only the `main` variant
until you add the steps. `@skmtc/gen-shadcn-form` has both, in `mod.ts`
and `base.ts`, and `@skmtc/gen-hono` has step 3.

A peer is different:

- Insert a peer with no `variant`. Each variant of your definition then
  uses the peer's `main` definition, and the file of each imports it.
- Pass a variant to a peer only when the consumer declares that variant
  under the id of the peer too. If the peer does not have it, the run
  fails with `Cannot insert variant 'customer' for 'PATCH /quotes/{id}'`,
  and the message lists the variants that the peer has.

Use a variant when the consumer wants more than one definition from one
subject. For one definition with other content, declare a setting. For a
form that the calling generator chooses, declare options.

A variant can also come from the document, such as an operation with
two commands:

- Make each one a variant. Name them in the entry's `toVariants`, and
  give the settings of each in `toEnrichmentDefaults`. The engine runs
  the subject one time for each variant that the config has. Do not loop
  over them in `transform`.
- The seed must be in the config before the run. The hub saves it.
  `skmtc generate` does not: copy `enrichmentDefaults` from
  `skmtc describe --json` into `settings.enrichments`. With no seed, the
  subject has only `main`. Say this in the README of the generator.
- When each variant has a name of its own from its settings, such as a
  command name, `withVariant` is not needed in the name.

## Enrichments and options

**Enrichments** are settings that the document cannot give. The
consumer writes them in `skmtc.config.json`. Its old name,
`client.json`, still works, and the CLI reports it as deprecated.

Enrichments are the settings of the generator, in one block under its
id. So there is one schema, on the entry. For each projection, core:

1. finds the entry that has the projection's id and type;
2. calls the entry's `toEnrichments`, which the factory makes. It knows
   where its kind of subject has its values, and gives that place to
   `context.parseEnrichments`;
3. reads the three scopes and parses them with the entry's schema;
4. gives the typed result to `toIdentifierName` and `toExportPath`, and
   to the projection as `this.settings.enrichments`.

Your part:

- Declare them in `enrichments.ts` as a valibot schema with three
  scopes: `subject`, `generator` and `stack`. That schema is all a
  consumer can set.
- Wrap each key that a consumer can leave out in `setting(schema)`, from
  `@skmtc/core/setting`. This holds for a whole scope too. The consumer
  writes a plain value or no key, and you get a `Maybe`. For a key with a
  default, write `v.optional(schema, value)`: you get a plain value. This
  is for a key in a scope that is always present. In a scope that is a
  `setting`, make the key a `setting` too, and give the default one
  time, with `valueOr`.


  One setting for each form, and one for the whole generator, from the
  schema to the output:

  ```ts
  // enrichments.ts: the schema, its type, and the function for the entry
  export const enrichmentSchema = v.object({
    subject: setting(v.object({ title: setting(v.string()) })),
    generator: setting(v.object({ submitLabel: setting(v.string()) })),
    stack: v.undefined()
  })

  export type EnrichmentSchema = v.InferOutput<typeof enrichmentSchema>

  export const toEnrichmentSchema = () => enrichmentSchema

  // Form.ts: the constructor of the projection
  const { subject, generator } = this.settings.enrichments

  this.title = subject.map(({ title }) => title).map((text) => new FormTitle({ context, text }))
  this.submitLabel = generator.map(({ submitLabel }) => submitLabel).valueOr('Submit')
  ```

  `title` is a `Maybe` of a producer, so `toString()` writes
  `${this.title}` and has no test. A form with no title gets no title
  element.

  The consumer writes the values in `skmtc.config.json`. The subject
  value is below the variant key, and `main` is the variant of a subject
  that has no others:

  ```json
  {
    "settings": {
      "enrichments": {
        "@scope/gen-forms": {
          "_generator": { "submitLabel": "Save" },
          "/quotes/{id}": {
            "patch": { "main": { "title": "Edit quote" } }
          }
        }
      }
    }
  }
  ```

  | Subject | The keys below the id of the generator |
  |---|---|
  | An operation | The path, the method in lower case, the variant |
  | A model | The name of the component, the variant. A model that the parser made from an inline schema has a component name too, such as `Pet_properties_tag`. For a model that a `$ref` in the document points at inside a component or a path, the whole pointer (`#/components/schemas/Pet/properties/tag`) is in the place of the name |
  | A webhook | The name of the webhook, the method, the variant |

  When you test a setting, write the value below `main`. A value with no
  variant level stops the run with `must include a 'main' variant`
  ("Variants").

- Say what each setting does with `v.description('…')`, in a `v.pipe`
  on the setting's schema: `setting(v.pipe(v.string(),
  v.description('The name of the model.')))`. The CLI makes a JSON
  Schema of the consumer's config from your schema, and an editor shows
  that text where the consumer writes the value. A comment in
  `enrichments.ts` does not reach the consumer.
- Do not test a `setting` with `if (x)`, `x ?? y` or `x?.y`. A `Maybe` is
  an object, so these can compile and are wrong. Use `map`, `valueOr` and
  `isNothing()`.
- Give the schema to the entry config as `toEnrichmentSchema`, a
  function. Each base factory takes the type of
  the schema as its type argument
  (`toTsModelProjectionBase<EnrichmentSchema>({ … })`). Write that
  argument on each base: a base with none has enrichments of type
  `undefined`. Core does not compare the argument with the schema, so
  take the type from the schema in `enrichments.ts`
  (`v.InferOutput<typeof enrichmentSchema>`). A schema that you type by
  hand is `v.GenericSchema<unknown, EnrichmentSchema>`: with a `setting`,
  the input and the output differ.
- The id of a generator is the `name` in its `deno.json`. Do not set an
  `id` on a projection class. To give a clone another id, change that
  `name`.
- A generator with none exports
  `toEnrichmentSchema = () => emptyEnrichmentSchema`, and its bases
  take `EmptyEnrichments`.
- In a projection, read each scope from `this.settings.enrichments`. In
  `transform` or `toPreviewModule`, call
  `toEnrichments({ context, operation, variant })` on your own entry (a
  model entry takes `ref`, a webhook entry takes `webhook`). Do not read
  enrichments in `isSupported`: `skmtc config-schema` calls it without
  them, and the project then gets no config schema. Give your
  entry its type, or TypeScript reports TS7022:
  `const entry: OasOperationEntry<EnrichmentSchema> = toOasOperationEntry({ … })`.
  With no subject, read one scope with `toGeneratorEnrichment` or
  `toStackEnrichment`.
- The `skmtc.config.json` keys of the last two scopes are
  `[id]._generator` and `_stack`. `_stack` is beside the generator ids,
  because all generators share it.
- Declare each scope you read. A scope left as `v.undefined()` rejects
  any value at its key, so `_stack` needs every generator of the run to
  declare `stack`. Most stock generators declare no settings, and no
  stock generator declares `stack`.
- A value of the wrong type fails the run, and the message names its
  place in `skmtc.config.json`. Keys that the schema drops are listed in
  `manifest.enrichmentWarnings`.

**Options** come from the generator that calls you, on the insert:
`this.insert({ projection: Peer, ref, options: { suffix: 'Input' } })`.

- A projection declares its options type as the second type parameter
  of its base factory (`toTsModelProjectionBase<E, Options>`). The
  statics and the constructor receive them, and the instance stores
  them as `this.options`.
- Options are identity. When the output depends on them, put them in
  `toIdentifierName`, or a second insert with other options fails with
  `Registered definition mismatch`.
- `options` is required when the peer declares options, and a type
  error when it declares none. Declare `T | undefined` to make it
  optional. Pass a new object on each insert.
- State in a module is never a channel between generators.

## A model is a `ref`

`ref` is `{ refName, refPath, origin }` (`RefParts`). `refName` is the last
part of the pointer, and `refPath` is the pointer before it:
`#/components/schemas` for a component, something deeper for a ref into
a `$defs` entry, a property or `#/paths/…`. An `OasRef` fits it as it
is.

- `origin` says where the schema comes from:
  - `'document'`: the document has it in `components.schemas`.
  - `'structure'`: the parser made it from an inline object, enum, union
    or intersection.
  - `'root'`: the parser made it only because it is the schema of a body
    or of a response. It is an array or a scalar.
- A typed SDK writes the type of a root schema in place:
  `ref.origin === 'root' ? ref.resolve() : ref`. A model generator of
  such a language takes no root schema:
  `isSupported({ ref }) { return ref.origin !== 'root' }`.
- A type position does not have an inline object, a union, or an enum
  of two values or more. The parser makes each of them a model with the
  origin `'structure'`, a map too, and the position has a `$ref`. Render
  the name of that model, as for each `$ref`. A position can still hold
  a scalar or an array, and a string or a number with an `enum` of one
  value. A member of an `OasIntersection` can be an inline object.
- Every model API takes the whole `ref`: `insert({ projection, ref })`,
  `toModelRef({ …, ref })`, `context.resolveSchemaRefOnce(ref)`,
  `toIdentifierType(ref, context)`, and the `ref` key of the statics,
  `isSupported`, `transform` and the projection constructor
  (`this.ref`).
- Core keys a deep ref's model by its whole pointer. The name is yours,
  and `ref.refName` alone repeats across positions (two
  `…/properties/disk`).
- When you hold only a component's name (from `toSchemasRefNames()`),
  `toSchemaComponentRef(refName)` gives its `ref`.

## Construction, render and failure

- A producer registers its imports in its constructor.
- `toString()` is a method on the class. An arrow function in a field
  breaks attribution.
- A throw fails the run. The engine records the error on that subject,
  runs the others so that the `RUN_FAILED` issue lists each failure,
  and writes no files. The parser accepts faults in a document.
  Generate does not accept a bug in a generator or a wrong enrichment
  value.

## Read the types, and check against the run

- `OasSchema` is a union type, not a class hierarchy. Each member has
  `.isRef()` that returns `false`. `OasRef` is beside the union, with
  `.isRef()` that returns `true`.
- The parser merges an `allOf`, except a `$ref` that closes a cycle.
  That schema is an `OasIntersection` (`type: 'intersection'`), and the
  references it keeps are in `members`.
- Generation takes less than a second. Run it after each change, and
  read in this order: the manifest (the definitions you expect, at the
  paths you expect, parse issues, errors on a subject); then one
  output file, import header first; then `deno lint`; then, when you
  use a peer, that its definition is there once and your file imports
  it.

## The language layer

The engine is language-blind; the import graph declares the language. A
generator imports its base factories and its snippet base from a lang
package, and the engine reads the language off the projection class.
Base factory names, snippet classes, identifier factories and import
rules are in `typescript.md`.

## Pitfalls

| Symptom | Fix |
|---|---|
| An import is missing, or is in the middle of a file | Register it. A string held a producer |
| A shared model has two definitions | Refer to the peer through `insert`, not by its name |
| `Registered definition mismatch` | Two definitions claim one name and path, and the engine cannot give the second a counter ("The cache") |
| A variant in `skmtc.config.json` has no output, and the run reports success | `transform` does not pass `variant` to `insert` ("Variants") |
| The second variant of a subject has a counter (`Form2`), or a webhook with variants fails with `Registered definition mismatch` | The name does not have the variant. Use `withVariant` in `toIdentifierName` |
| `Cannot insert variant` | Insert the peer with no `variant`, or declare the variant under the id of the peer |
| A model or an operation has a name with a counter (`AuditLog2`) | Two of them have one name. Read the `DUPLICATE_NAME` warning in the manifest, and give one of them another name in `toIdentifierName` |
| A file does not have the name of its declaration (`Interval2` in `Interval.java`) | Build the path from the argument `name` of `toExportPath` |
| `Registered definition mismatch` that names `Cached options` | The peer's output depends on its options and its name does not. Put the options in `toIdentifierName` |
| A peer's name is wrong in your output | Read `.toName()` from the result of the insert |
| `insertResult.identifier` is a type error | Each insert returns an `Inserted`. Use `.toName()` or `.toIdentifier()` |
| `Type 'string' is not assignable to type 'WorkspacePath'` | Return `toWorkspacePath('@/…')` from `toExportPath`. Type a `destinationPath` as `WorkspacePath`, and pass on the one that you get |
| `The projection has no file of its own. Insert it into an Index` | The base has no `toExportPath`. Call `insert` on the Index: `index.toValue().insert({ … })`. Or give the base a `toExportPath` |
| It works once and fails on recursion or on a ref | Build the tree in the constructor, and take references from `toModelRef` |
| An enrichment has no effect | The routing key does not match. Read `manifest.enrichmentWarnings` |
| Edits to the output are gone | Change the generator |
| The router sends a custom value to the wrong class | `schema.type === 'custom'` is a real case of the router |
| `null` passes a guard for an optional value | `!== undefined` lets `null` pass. Test both |
| An optional setting acts as if the consumer wrote it in each run | `setting(…)` gives a `Maybe`, and the code tests it with `if (x)`, `x ?? y` or `x?.y`. Use `map` and `valueOr` |
| A test with `=== undefined` on a field from core never matches | Core gives a value that the document leaves out as `nothing`. Use `map`, `or` or `valueOr` on the field |
| `if (x)`, `Boolean(x)` or `x !== undefined` on a field from core is always true, or `x ?? y` never gives `y` | `nothing` is an object, not a nullish value. Use `map` or `valueOr`, or `!x.isNothing()` for a yes or no |
| `Array.isArray(schema.enums)` or `typeof schema.format === 'string'` is always false, or a ts-pattern arm such as `{ format: 'binary' }` never matches | A value that is present is a `Present`. Use `map` or `valueOr`. In a pattern, match the value in `inner`: `{ format: { inner: 'binary' } }` |
| `Property 'length' does not exist on type 'Present<…>'` | Read the value through `map` or `valueOr`: `schema.enums.map((values) => values.length)` |
| `new OasString({ format: 'email' })` does not compile | The constructor needs each `Maybe` input, and a value as a `Present`. Give each input, or in a test spread the filler from `@skmtc/core/testing` first: `{ ...fillers.OasString, format: new Present('email') }` |
| A `ref` built from a string of your own | Use the peer's two doors |
| `DanglingRefError` from `insert`, `resolve()` or an accessor such as `toParams()` | A `$ref` names nothing, and `settings.parse.danglingRefs` (old name `settings.system`, deprecated) lists its kind. Catch it where you insert or resolve that kind (for parameters, resolve each entry of `operation.toEffectiveParameters()`), test it with `DanglingRefError.is(error)` (your bundle can have another copy of core, so `instanceof` can be false), throw any other error again, and render a fallback or fail the item. By default (`[]`) the parser removes what holds such a `$ref`, and you do not see it |
| Your code reads fields of a peer's value other than its definition and name | Those fields are private to the peer and change without notice |
| A schema that you build renders as another schema's definition | Two inserts with `schema` have one `name` at one path, and the second got the first one's definition. Name each from your identifier name plus its role |
| Every file is written again on a run that changed nothing | The output reads a clock, a random value, the environment or module state — build it from the document, enrichments and generator code alone |
