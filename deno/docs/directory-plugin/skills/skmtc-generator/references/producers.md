# Producers

How to split output into producers. Each rule shows the form that goes
wrong and the form to write. Some rules also show the form that went
too far: the rule was followed past the point where it helps. All of
these forms come from real generators that passed lint and tests.

## From output to producers

Start from the output, not from the document. `@skmtc/gen-effect-http`
writes one function for each operation:

```ts
export const getApiAccountsAccountIdD1Database = (params: typeof GetApiAccountsAccountIdD1DatabaseParams.Type) =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient;
    const request = HttpClientRequest.get(`/accounts/${params.accountId}/d1/database`).pipe(
      HttpClientRequest.setUrlParams({page: params.page}),
      HttpClientRequest.setHeaders({'cf-r2-jurisdiction': params['cf-r2-jurisdiction'] === undefined ? undefined : String(params['cf-r2-jurisdiction'])}),
    );
    const response = yield* client.execute(request);
    return yield* HttpClientResponse.schemaBodyJson(GetApiAccountsAccountIdD1DatabaseResponse)(response);
  });
```

Name each part that a reader can point at. Each one is a class:

| Part of the output | Producer | Its fields |
|---|---|---|
| The function | `EffectEndpoint` (projection) | `parameters`, `request`, `response` |
| `params: typeof X.Type` | `TypedParameter` | `name`, `schemaName` |
| `const request = … ;` | `EffectRequest` | `method`, `url`, `steps`, `yields` |
| `HttpClientRequest.setUrlParams({ … })` | `UrlParamsStep` | `entries` |
| `HttpClientRequest.setHeaders({ … })` | `HeadersStep` | `entries` |
| `page: params.page` | `QueryEntry` | `name` |
| `'x': params['x'] === undefined ? … ` | `HeaderEntry` | `name` |
| `HttpClientRequest.schemaBodyJson(X)(body)` | `BodyStep` | `schemaName` |
| The two lines that read the response | `ResponseRead` | `schemaName` |
| `yield* client.execute(request);` | `ResponseVoid` | none |

A class of this kind is short. This is all of `HeadersStep`:

```ts
export class HeadersStep extends SnippetBase {
  entries: List<HeaderEntry>

  constructor({ context, names }: HeadersStepArgs) {
    super({ context })

    this.entries = new List(
      names.map((name) => new HeaderEntry({ context, name })),
    )
  }

  override toString(): string {
    return `HttpClientRequest.setHeaders({${this.entries}})`
  }
}
```

The package has 11 classes: these ten, and a barrel. Outside its classes it has only
the config of the entry and of the base (`transform`, `isSupported`,
`toIdentifierName`, `toIdentifierType`, `toExportPath`) and
`toEnrichmentSchema`. No function returns code. Of its 27 functions and
methods, two have a complexity over 4.

## 1. One producer for each part a reader can name

**Wrong.** One class holds one field, `chain: List<Stringable[]>`, with
every call of the output. Its constructor is 230 lines, with each
condition inline (`summary === '' ? undefined : new CliSummary(…)`), and
a complexity of 30. Its `toString()` is `${this.chain}`. No string holds
target code, and lint is clean.

**Right.** One field for each part, and a template in the shape of the
output:

```ts
override toString(): string {
  return `${this.newCommand}
  ${this.summary}
  ${this.description}
  ${this.options}
  ${this.action}`
}
```

The constructor's complexity went from 30 to 4, and the output did not
change.

Ask of each field: "Is this a thing in the output?" `summary`,
`options` and `action` are. `chain`, `parts` and `calls` are not.

**Too far.** Each call of the chain is a class, also a call that is the
same in each file and is always there:

```ts
class CliSortHelp extends TsSnippet {
  override toString(): string {
    return '.configureHelp({ sortSubcommands: true })'
  }
}
```

The parent then has a field, a `new CliSortHelp({ context })` and a
`${this.sortHelp}` for a line that never changes. Write the line in the
parent's template. A call with one fact that is always there is the same
case: keep the fact as a field of the parent, and write
`.version(${JSON.stringify(this.version)})` in its template.

A part gets a producer when a template line cannot do its job:

- The part is made from a value that can be absent:
  `summary.map((text) => new CliSummary({ context, text }))`.
- The part repeats: an option, an entry, a step.
- The part has kinds (rule 4).
- The part registers an import.

A call that depends on one yes or no, and has no other content, is a
ternary in the template: `${this.hidden ? '.hideHelp()' : ''}`.

A line of a template is output text. `new Command('${this.cliName}')`
in a template writes those words into the generated file. A
`toString()` builds no producer, registers nothing and inserts nothing:
the engine calls it when it writes the files, after generation.

## 2. The constructor builds the parts, and `toString()` outputs them

**Wrong.** The constructor stores three names. `toString()` then builds
the parameter list, the URL, three pipeline steps and the response read
as six strings, joined with `\n` and `, `. Target code is written only
in `toString()`, so lint is clean, and each new step is one more branch
in a string join.

**Right.** Each of the six is a class (the table above). `toString()`
is one template over the fields.

A `toString()` longer than a few lines holds parts that have no class
yet.

## 3. A generator renders what the parser gives

An `allOf` that keeps a `$ref` reaches the router as one schema of type
`intersection`, with its `members`. Two generators rendered it.

**Wrong.** The first inspected and rewrote the members before it
rendered them:

```ts
this.members = buildMembers(schema, member => {
  if ('members' in member && 'discriminator' in member && member.members.some(hasNoKeys)) {
    const union = new TsUnion({ context, generatorKey, destinationPath, members: [],
      modifiers: { required: true, nullable: member.nullable }, schema: member })
    union.members = member.members.map(toValue)
    return union
  }
  return toValue(member)
})
```

It needed functions to find the keys that no member has, to tell which
of two schemas is narrower, to merge members into one object, and to
find a loop of members. One of those files was copied into seven
packages.

**Right.** The second gave each member to the router:

```ts
this.members = schema.members.map(member => {
  return toTsValue({ destinationPath, schema: member, required: true, context })
})
```

A target with no intersection throws from its router case, and the
message names the schema and the setting that makes the parser merge
every `allOf`:

```ts
case 'intersection':
  throw new Error(`${schema.stackTrail.toSchemaPointer()} is an allOf that keeps a $ref, which gen-effect-schema cannot render: Effect has no intersection of schemas. Set settings.parse.intersections to "merge" in skmtc.config.json, and the parser merges each allOf into one schema.`)
```

| For the same ten router cases | Wrong | Right |
|---|---|---|
| Source lines added | 3,455 | 227 |
| Functions added outside a class | 143 | 0 |
| Files that are copies of another | 18 | 0 |
| Branches added | 588 | 10 |
| Highest complexity of a new function | 19 | 1 |

The first version did not use three things that were there. The parser
merges an `allOf` and leaves a reference only where a merge cannot end.
`settings.parse.intersections` changes which references it leaves. The
router renders any schema, so it renders a member too.

Review found nine blocking faults in the first version, and three of
them came from the fixes for the first four. Each function that reads a
schema is one more reading of the document that can disagree with the
parser's.

## 4. Choose a kind in one place

When a part has kinds, the producer that holds the part chooses, in its
constructor, and types the field as the union of the classes:

```ts
response: ResponseRead | ResponseVoid

this.response = response
  .map(({ name: schemaName }) => new ResponseRead({ context, destinationPath, schemaName }))
  .valueOrElse(() => new ResponseVoid({ context }))
```

- Type the field as `ResponseRead | ResponseVoid`, not as the snippet
  base. The field then shows each case, and a new case changes the type
  where each reader sees it.
- Make two classes when the kinds differ in fields or in behavior. When
  one fact differs (`<name>` or `[name]`), keep one class with a field
  for the fact and one ternary in `toString()`.
- A schema type is chosen by the router. No class tests
  `schema.type` again.

## 5. `List` is for a real list

A real list has items of one kind, in a number the document sets:
properties, parameters, entries, steps. Build it in the constructor.
There is one `List`, from `@skmtc/core/List`, for every language. It takes
the items and a separator, which is `', '` when you give none. An item is
a value or a `Maybe` of it, never `undefined`. `List` leaves out an item
that is `nothing`, with its separator.

```ts
this.entries = new List(names.map((name) => new HeaderEntry({ context, name })))
```

A `List` writes no brackets. The producer that owns the list writes them
in its template: `` `{${this.entries}}` ``.

A list of values that the document can leave out is a `Maybe` of an
array. `List.from(schema.enums, (value) => new EnumEntry({ context, value }))`
makes a list from it, and the list is empty when the `Maybe` is `nothing`.
To render something else for an empty list, ask `list.isNothing()`.

**Wrong.** A fixed set of different parts in one `List`, and a `List`
that always has one item.

One exception is in the skeleton. A model generator's classes keep
`members` and `properties` as the type-system contract defines them (an
array and a record that peers read), and join them in `toString()`.
Keep those as they are. Use `List` for a list of your own.

## 6. Every name is in the base

**Wrong.** A snippet builds the alias that it imports a type under:
`` const alias = `${tsType.toName()}Type` ``. The alias clashes with a
model named `NodeType` beside `Node`, and the rule that has to change is
in a file about references.

**Right.** The alias is a function in `base.ts`, beside the naming rule
it must not clash with:

```ts
export const toTypeAlias = (schemaName: string): string => `${schemaName}$Type`
```

`toIdentifierName` and `toExportPath` are statics that the engine calls
before it builds anything. Any other name the generator chooses (an
alias, a suffix, a name for a part with no name) is a function in the
same file, derived from the identifier.

## 7. The producer that uses a schema inserts it

A snippet can insert a peer through `context`:

```ts
const body = context.insert({
  projection: PeerProjection,
  ref,
  destinationPath,
})
```

A model, operation or webhook projection has the same call as
`this.insert`, which writes for the file of the projection. A projection
with params and an Index do not (`engine.md`). Put the insert in the producer that uses the
result. A projection that does every insert for its parts grows into
the large constructor of rule 1.

## 8. Fields hold facts, and `toString()` writes the code

**Wrong.** The constructor goes from the schema to text:
`this.minLength = 'min length: ' + schema.minLength`.

**Right.** The constructor stores the fact
(`new Constraint({ keyword: 'minLength', value })`), and
`Constraint.toString()` writes the wording.

Core gives each value that the document can leave out as a `Maybe<T>`: a
`Present` that holds the value, or `nothing`. A `title`, `description` or
`summary` that is empty is `nothing`, and core removes the whitespace
around a text. A collection, such as `properties` or `content`, is never
absent.

**Hold a `Maybe` of a producer.** A producer that writes a part or
nothing builds the part with `map` in its constructor. Its `toString()`
writes the field and has no test. This is `TsMethodValue` of
`@skmtc/lang-typescript`, before and after:

```ts
// Before: the text `: ` goes away with the type, so toString() has a test
this.returnType = returnType

toString(): string {
  const returns = this.returnType === undefined ? '' : `: ${this.returnType}`

  return `(${this.parameters})${returns} {${this.body ?? ''}}`
}

// After: TsTypeAnnotation writes `: ` and the type
this.returnType = returnType.map((type) => new TsTypeAnnotation({ type }))
this.body = body

toString(): string {
  return `(${this.parameters})${this.returnType} {${this.body}}`
}
```

**Give an argument for an absent part one type: a required `Maybe<T>`.**
In the second form, `returnType` and `body` are `Maybe<Stringable>`. The
caller passes the `Maybe` of core as it is, `nothing`, or
`new Present(x)`. An optional argument lets a caller forget the part.

**A `Maybe` never holds a string of target code.**
`` returnType.map((type) => `: ${type}`) `` writes code outside a
`toString()`. The text that goes away with the value belongs to a small
producer in the `Maybe`, as `TsTypeAnnotation` shows.

Do not test a `Maybe`. Call one of its methods:

| You want | Write |
|---|---|
| A part that exists only when the value does | `schema.minimum.map((value) => new Constraint({ context, name: 'gte', value }))` |
| A second source when the first is absent | `operation.summary.or(operation.description)` |
| A plain value in each case | `schema.enums.map((values) => values.length).valueOr(0)` |
| Only a yes or no, such as in `isSupported` | `!operation.toRequestBodySchema().isNothing()` |
| The keys of an object that `properties` does not name | `schema.additionalProperties.map((value) => new RecordValue({ context, schema: value }))` |
| An optional setting of the consumer | `enrichments.subject.map(({ name }) => name).valueOr('pet')` |
| A fallback that does work, such as a producer that registers an import | `operation.toSuccessSchema().map((ref) => new ResponseRead({ context, ref })).valueOrElse(() => new ResponseVoid({ context }))` |

- `map` calls its function for a present value only. Thus the
  constructor of the part runs, and registers its imports, only when
  the part exists.
- When the function gives `nothing`, `map` gives `nothing`. Put a
  condition on the value inside the function:
  `text.map((text) => (text.length > 80 ? nothing : new Label({ context, text })))`.
- A snippet is a `Maybe` of its own class. A condition of your own
  needs no wrapper: `this.force = confirm ? new ForceOption({ context }) : nothing`
  is a `Maybe<ForceOption>`.
- An optional setting of the consumer is a `Maybe` too. Declare it with
  `setting(schema)` (`references/engine.md`, "Enrichments and options").
- For a value of your own that can be `undefined`, such as the result of
  `find`, start with `Maybe.fromUndefined(value)`.
- `valueOr` makes its fallback each time. `valueOrElse` runs its function
  only for `nothing`.
- A `Maybe` renders in a template: `nothing` writes `''`. A `List`
  leaves out an item that is `nothing`, with its separator.

**Wrong.** An ordinary test on a `Maybe`. A `Present` and `nothing` are
both objects, so each of these compiles and gives the wrong answer:

| Test | Result |
|---|---|
| `if (maybe)`, `maybe ? … : ''`, `Boolean(maybe)`, `invariant(maybe, …)` | Always true, also for `nothing` |
| `maybe !== undefined`, `maybe !== null` | Always true |
| `maybe ?? x`, `maybe \|\| x` | Never `x` |
| `typeof maybe === 'string'`, `Array.isArray(maybe)` | Always false |

A truthiness test on the plain value is wrong too: it leaves out
`minimum: 0` and `default: false`, which must render.

When a class must read the value itself, such as a ts-pattern arm on
`enums`, the value is in `inner`: `{ enums: { inner: P.array() } }`.

## 9. One class reads the document for several producers

When more than one producer needs a fact, read it in a plain class that
renders nothing and is named after what it reads: `ParameterDocument`
holds what the document says about a parameter.

- Each setting is then one statement:
  `override.required.valueOr(document.required)`. An optional setting of
  the consumer is a `Maybe` (rule 8).
- When the consumer can leave out the whole `override`, it is a `Maybe`
  too. Read through it with `map`, and not with `override?.x`:
  `override.map(({ required }) => required).valueOr(document.required)`.

Two constructors went from complexity 32 and 31 to 9 with this shape,
and the output did not change.

**Too far.** A constructor is over the limit, and one calculation moves
out of it into a class of its own:

```ts
class MergedOverrides<Override extends object> {
  byName: Record<string, Override>

  constructor({ lower = {}, upper = {} }: MergedOverridesArgs<Override>) {
    const names = new Set([...Object.keys(lower), ...Object.keys(upper)])

    this.byName = Object.fromEntries([...names].map((name) => [name, { ...lower[name], ...upper[name] }]))
  }
}

this.parameters = new MergedOverrides({ lower: document.parameters, upper: enrichment.parameters.valueOr({}) }).byName
```

The score is lower, and the code is not simpler: the reader opens a
class to find a function. One generator had 32 classes of this kind
among its 123. The stock generators have none. After the change it had
77 classes and one of this kind, and its output was the same.

A plain class holds several facts about one thing. Before you move code
out of a constructor, name the thing:

- The value is a fact about a thing that has a class. Make it a field
  of that class.
- Several values are facts about one thing that has no class. Make
  that class, with each value as a field.
- The value is the only fact about a thing that has no class. Keep the
  code in the constructor that uses it. Make it a function when it is
  long or when two places use it: `isBinaryOutput({ operation })`.
- The value describes no thing. It is a calculation, such as a merge of
  two maps. Make it a function: `mergeOverrides({ lower, upper })`.

Three more forms of the same fault:

- A class that holds its thing in one field (`data`, `shape`) and is
  read as `new RequestData({ … }).data`. Give the class the fields of
  the thing.
- A class that selects one kind of a part and then copies the fields of
  the kind it selected. The selection is a router: a function that
  returns the kind.
- A class that tests a yes or no in `toString()` and writes `''` for
  no. The owner holds a `Maybe` of the part, or the yes or no is a
  ternary in the template of the owner (rule 4).

## 10. One engine

Each of these is a second copy of something in "What Skmtc already
does":

- A walk over `$ref`s in a constructor, with its own set of visited
  schemas. `toModelRef` already says which reference closes a cycle.
- A `ref` built from a string of your own. It points at a schema that
  is not in the document.
- A function that copies another generator's naming rule. Insert the
  model and read the name from the result.
- A class that renders text for a schema in an operation generator.
  That is a model generator's job, reached through an insert.

## 11. A class is a part or a fact

Ask of each class: "What is this a class of?"

- A producer is a part of the output that a reader can name:
  `CliOption` is one `.addOption(…)` call.
- A plain class is a fact that the document or the consumer's settings
  give: `ParameterDocument` holds what the document says about a
  parameter.

If the only answer is what the class does for the code (it wraps a
list, it selects one of two, it merges two), the class is a function
with a class around it. A rule made you write it. The output did not.

**Wrong.** A command has settings from its operation, and an alias of
the command has settings of its own. The generator has
`OperationSettings`, `AliasSettings`, and `CommandSettingsChoice`, which
selects one of the two. Each class is small, and lint is clean. No
reader can point at a "settings choice" in the output or in the
document.

**Right.** The two settings classes are one thing: how a command
behaves, from two sources. One `CommandSettings` takes the two sources,
and each setting is one statement
(`enrichment.hidden.valueOr(document.hidden)`). Three classes became one, and
the output did not change.

"Target code is written in `toString()`" does not mean "write a class".
The code goes in the template of the producer that owns the part. A
list of children needs two brackets: they go in the template of the
producer that holds the list. A class whose `toString()` is
`[${this.entries}]` is a sign that no producer owns the list.

When a rule pushes you to add a class that is not a part and not a
fact, do not add it. Find the two things that are the same and that
the design treats as different, and make them the same:

- Two classes for one concept, and a third that selects one of them:
  one class, with the difference as an input.
- Two readers of the same keys of the document: one class reads the
  keys, and each user takes that class. While there are two readers, a
  fault can be in the difference between them.
- Two parents that write their children in different ways, with a
  class that holds the brackets for one of them: one shape for the
  two, with the children in each parent's own template.

## What to expect in numbers

Complexity of each function and method in the stock generators, from
[`scripts/complexity.ts`](https://github.com/skmtc/skmtc/tree/main/deno/docs/skills/skmtc-generator/scripts/complexity.ts) in this skill's source:

| Package | Functions | Mean | Median | Highest outside the router |
|---|---|---|---|---|
| `gen-effect-http` | 27 | 1.4 | 1 | 6 |
| `gen-typescript` | 52 | 1.9 | 1 | 6 |
| `gen-valibot` | 51 | 2.1 | 1 | 6 |
| `gen-zod` | 48 | 2.8 | 2 | 8 |

A router scores 14 to 17, one for each schema type and some more, and is
exempt.

The same script counts the classes, and lists each class that renders
nothing and holds one value or none:

| Package | Classes | Render nothing and hold one value or none |
|---|---|---|
| `gen-effect-http` | 11 | 0 |
| `gen-typescript` | 17 | 0 |
| `gen-valibot` | 17 | 0 |
| `gen-zod` | 15 | 0 |

Read the two tables together. A low score is not the goal. A generator
can get a low score with a class for each calculation, and it is then
harder to read than the one with a constructor that scores 12. A
producer with one field is not in the second count: a list item or a
step often has one field, and is right.
