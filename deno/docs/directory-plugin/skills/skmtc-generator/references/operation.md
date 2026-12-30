# Operation generators: split the operation, refer to the models

An **operation generator** turns each operation (`path` + `method`)
into one definition in one file. The output differs by family: a hook, a
client function, a form and a docs page look nothing alike. What they
share is the way they are built: producers for the parts of the output,
the operation read through its own methods, and each schema taken from
a model generator by an insert.

## 1. The method

There is no skeleton for this shape. Clone the stock generator whose
output is nearest:

| Output | Clone |
|---|---|
| A function for each operation: a client call, a handler | `@skmtc/gen-effect-http`. `producers.md` walks through its classes |
| A hook over a model generator | `@skmtc/gen-tanstack-query-fetch-zod` |
| A form or other UI for each operation, with variants | `@skmtc/gen-shadcn-form` |
| A member for each operation in one class or interface | An Index: any SDK generator, such as `@skmtc/gen-go-http` (`engine.md`, "Shapes of generator") |
| Many operations in one definition | An accumulator: `@skmtc/gen-express` (`engine.md`, "Shapes of generator") |

Then follow the steps in `SKILL.md`: write the output for two
operations by hand, name its parts, and make one producer for each. The
clone shows the package layout: entry, base, projection, snippets. This
page has the rules that the clone does not show.

## 2. The subject API — read, never re-parse

Every piece of the operation comes from the engine's `OasOperation`,
by name. Re-spelling any of them (parsing the path yourself, guessing
a response shape) breaks the moment the schema evolves.

- **Name**: derive from **method + path** via core's
  `toEndpointName(operation)` (post→Create, put→Update...), then apply
  your policy (`use` prefix, `Fn` suffix). **Never `operationId`** —
  author-controlled, absent in many specs, unstable across emitters.
- **Filter**: `isSupported({ operation })` in the entry config — claim
  only what you can render (e.g. mutations require
  `!operation.toRequestBodySchema().isNothing()`). An
  unfiltered entry constructs subjects it can't handle, and each one
  that throws fails the run. OpenAPI 3.2 documents add the `query` method:
  `toEndpointType` counts it as a query, like `get`, and a `switch`
  over `operation.method` needs a `query` arm. Filter it out when your
  target has no way to send it.
- **Inputs**: `operation.toParams(['path'])` / `['query']` /
  `['header']` / `['cookie']` for individual parameters;
  `operation.toParametersObject()` for all of them as ONE object
  schema — the form you hand to a model generator (§3). A 3.2
  `querystring` parameter is the whole query string as one schema,
  taken from its single `content` entry. `['query']` does not include
  it; ask for `['querystring']`. Both include the path item's
  `parameters`; an operation's own parameter with the same name and
  location replaces the path item's. `operation.toEffectiveParameters()`
  is the same merged list with refs unresolved: use it to resolve each
  parameter by itself, for example to render a `$ref` that names nothing
  when `danglingRefs` lists `parameter`. Do not read
  `operation.parameters` for this: it holds the operation's own
  parameters only. A parameter with neither `schema` nor `content`
  reads as the empty schema `{}` (unknown), with a
  `MISSING_PARAMETER_SCHEMA` warning.
- **Request body**: `operation.toRequestBodySchema()`, a `Maybe` of a
  ref. `operation.toRequestBody(({ schema, requestBody }) => …)` also
  gives `requestBody.required`, a plain `boolean`. Its result is a
  `Maybe` too: `nothing` when there is no body.
- **Response**: `operation.toSuccessSchema()`, a `Maybe` of a ref. It is
  `nothing` when the operation has no success response, or when the
  response has no body. Build from it with `map`, and give the fallback
  for `nothing` with `valueOr` or `valueOrElse`.
- **The schema of a body or a response is always a ref.** The parser makes
  each one a component. `ref.origin` says where the schema comes from
  (`engine.md`, "A model is a `ref`").
- **Media type**: with no argument, both lookups read the JSON media
  type: `application/json`, else the first `application/…+json` or
  `application/json;…` key, else `*/*` when its schema is an object,
  array, union, intersection or `$ref` (the parser logs a
  `WILDCARD_MEDIA_TYPE` warning for that body). A body with only `text/plain` or `application/*` gives `nothing`.
  So does a scalar (string, number, boolean) or a schema with no type under
  `*/*`. To read such a body, pass the media type,
  for example `operation.toSuccessSchema('text/plain')`. `toJsonContent()` names the key it
  chose (`mediaType`) and the type to send it as (`contentType`:
  `application/json` for `*/*`); `toRequestBody`'s map gets both.
- **Request line**: `operation.path` and `operation.method` are stored
  facts; the target-syntax path template (`/users/${id}` vs
  `"/users/{id}"`) is RENDER-time work done by your lang layer's
  path-template helper inside a `toString()` body.
- **Grouping**: `operation.tags`.

## 3. The operation law: schemas in your output are peer references

An operation's params object, request body, and response are schemas —
and rendering a schema is a MODEL generator's job. The single worst
operation-generator failure is rendering one inline: it compiles, then
duplicates the model, drifts from the canonical definition, and its
imports never settle.

A body and a response are refs, so each one is a model that you insert:

```ts
const response = operation
  .toSuccessSchema()
  .map((ref) => this.insert({ projection: PeerProjection, ref }))

this.response = response
  .map((model) => new ResponseRead({ context, schemaName: model.toName() }))
  .valueOrElse(() => new ResponseVoid({ context }))
```

The inline body of `POST /users` is the model `CreateApiUsersBody`. The
name and the file are the peer's. Pass on the `OasRef` itself. Its
`refPath` tells a ref into a `$defs` entry, a property or `#/paths/…`
apart from the component of the same name. The peer renders the schema
once, at its own path. The engine adds the import to your file, and only
the name is in your tree.

The object that `toParametersObject()` builds has no component. Insert it
with `schema`, and give it a `name` from **your own settings identifier**,
so that variants stay apart:

```ts
const args = this.insert({
  projection: PeerProjection,
  schema: operation.toParametersObject(),
  name: `${capitalize(settings.identifier.name)}Args`
})
this.argsName = args.toName()
```

The peer renders the schema, and the definition is in YOUR file. The
engine can add a counter to `name`. Read the name from the result of the
insert, and do not write the `name` that you asked for into your output.
The counter is there when a model or an operation has the name in the
scope, and when your operation has a counter itself
(`settings.generate.deduplicate`).

A snippet inserts through `context`, with the path of the file it
renders into: `context.insert({ projection, ref, destinationPath })`.
Put each insert in the producer that uses its result, so that the
projection's constructor stays small (`producers.md`, rule 7). Import peer
projections through their package alias (`@skmtc/gen-zod`), never by
relative path.

In a language with types, a method often has the type of a root array or
scalar in place (`[]Pet`), and no model for it. Give the peer's router
`ref.origin === 'root' ? ref.resolve() : ref`. `@skmtc/gen-go-http` does
this with `toGoJsonType`.

When the peer declares caller options, `options` is required, and the
peer gives its type:
`this.insert({ projection: Peer, ref, options: { suffix: 'Input' } })`.
Pass a new object on each insert. A peer that declares none refuses the
key. The `schema` form takes no options, because it builds no projection.
Put what tells the call apart into `name`.

What the insert gives you is the convention: the name, the file and the
form of the declaration. When it is not what you want, follow `engine.md`, "Another
generator's output". Do not call the peer's statics, build a `ref` from
a string, or read fields of the peer's value other than its definition
and its name.

## 4. Kinds of operation

A model generator chooses by schema type, in its router. An operation
generator chooses by the kind of operation: the method, a body or none,
a response or none. The producer that holds the part chooses, in its
constructor (`producers.md`, rule 4):

```ts
this.response = response
  .map((model) => new ResponseRead({ context, destinationPath, schemaName: model.toName() }))
  .valueOrElse(() => new ResponseVoid({ context }))
```

Each kind is a snippet class of its own. Its constructor stores
producers and the names of peers, and its `toString()` writes the
target code. A library import (`useQuery`, a client class) registers in
the constructor of the producer that renders it.

When you are about to write the code for a schema by hand (a list of
fields, a validator call, the body of a type), insert it into a model
generator.

## 5. Variants

Take `variant` in `transform({ context, operation, variant })` and pass
it to the insert of your own projection:
`context.insert({ projection, operation, variant })`. Without it, each
variant gives the `main` definition, and the run reports success.

Put the variant in the name, with `withVariant` in `toIdentifierName`.
Without it, the second variant gets a counter (`Form2`). A name that you
build from `settings.identifier.name` has the variant already. This
includes the `name` of an insert in section 3.

Insert a peer with no `variant`. A peer has only the variants that the
consumer declares under its id, and the run fails for one that it does
not have. The full rules are in `engine.md`, "Variants".

## 6. Enrichments

The schema has three scopes, on the entry. The keys of the subject of an
operation are the path, the method and the variant:
`[path][method].main`. A generator with no settings keeps
`toEnrichmentSchema = () => emptyEnrichmentSchema`. An optional key is a
`setting(schema)`, and you read it as a `Maybe`. `engine.md`,
"Enrichments and options", has an example from the schema to the output,
with the consumer's config. `@skmtc/gen-shadcn-form` is a stock
generator to read: `enrichments.ts` and `ShadcnForm.ts`.

## 7. Verify

Generation is sub-second, so run it after every change. For an operation,
read in this order:

1. The **import header** of your file. Each model that you use is there as
   an import of the peer's file. When one is missing, a string holds a
   schema.
2. The peer's files. Each schema that you use has one definition, with
   the name that you expect. When you see many `Args` or a `…2` suffix, look
   at the `name` of each insert. Two inserts asked for one `name`, or the
   `name` is not from your identifier.
3. The operations that you do not support. They are absent, with no error.

## 8. Operation pitfalls

| Symptom | Fix |
|---|---|
| Names change when the spec author edits `operationId` | Derive from method+path via `toEndpointName` |
| Response/body/params rendered inline in your file | Section 3: insert into a model generator; only the name is in your tree |
| Peer model duplicated per operation | A ref was resolved and inserted with `schema`. Insert the ref: `{ projection, ref }` |
| A variant in `skmtc.config.json` has no output, and the run reports success | Pass `variant` to the insert of your projection |
| The second variant has a counter (`Form2`) | Use `withVariant` in `toIdentifierName` |
| `Cannot insert variant` | Insert the peer with no `variant` |
| `Registered definition mismatch` naming `Cached options` | The peer's name ignores options its output depends on — fix the peer's `toIdentifierName`, not your call |
| Run fails on operations you never meant to handle | Missing/loose `isSupported` |
| Path renders with wrong interpolation | Path template belongs to the lang layer, at render — never build it into a stored string |
| Peer import points into another package's source tree | Import via the `@skmtc/*` package alias |
| A helper builds a `#/components/schemas/...` string, or calls a peer's identity statics | A second copy of the insert. Use the peer's two doors (`engine.md`, "Another generator's output") |
| Peer's rendered value looks wrong in declaration position | The type and the declaration differ in that language. See `model.md`, section 6, and do not read the peer's fields |
| One constructor does every insert and builds every part | Give each part a producer, and put each insert in the producer that uses it (`producers.md`, rules 1 and 7) |
| `toString()` joins fragments for the parameters, the URL and the response | A class for each of them (`producers.md`, rule 2) |

## 9. Where the rest is

- The cache, the forms of `insert`, enrichments and variants:
  `engine.md`.
- The base factory (`toTsOasOperationProjectionBase`), `List`,
  `FunctionParameter`, `toPathTemplate` and import forms:
  `typescript.md`.
- How the model generator you insert into renders a schema:
  `model.md`.
- Accumulators (many subjects in one definition): `engine.md`,
  "Shapes of generator".
