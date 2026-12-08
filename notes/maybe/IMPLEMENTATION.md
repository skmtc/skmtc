# Maybe types: implementation decisions

The owner made these decisions on 2026-11-20. They set how `@skmtc/core`
expresses absence, empty values and expected failures, so that generators
need fewer decisions. The aim is a low cyclomatic complexity in generator
code.

Sources:

- [`gen-cli.md`](gen-cli.md): the gen-cli report. It groups the 397 decision
  points that are left in gen-cli by what they test.
- [`README.md`](README.md): the design of the classes.
- [`prototype/mod.ts`](prototype/mod.ts): the prototype of `Nothing`,
  `Maybe`, `Loop`, `Wrap` and `Group`.
- The trial ran on copies of gen-cli, gen-zod and gen-typescript. This folder
  does not hold them. The generators are on the branch `exp/maybe-present` of
  skmtc-generators.

## 1. `Nothing` and `Maybe`

- `Nothing` is our own class. We do not import Effect's `Option` (see
  [Not taken from Effect](#not-taken-from-effect)).
- `Nothing` is a singleton, exported as `nothing`. Its `toString()` returns
  `''`.
- `Maybe<T> = T | Nothing`. There is no `Some` wrapper. A present value stays
  the value itself, so a template literal renders it with no extra step.
- `Nothing.is(value)` tests a symbol on the value, as Effect's `isOption`
  tests its `TypeId`. It does not use `instanceof`: when a bundle holds two
  copies of core, `instanceof` gives `false` (the same trap as
  `DanglingRefError.is`).
- A separator belongs to a `List`, never to a template literal. In
  `${a}, ${b}`, a `b` that is `Nothing` leaves `, ` in the output. A lint
  rule in `@skmtc/lint-plugin` can find this.

## 2. Collections default to empty

A collection that the document leaves out is an empty collection (`{}` or
`[]`), set in the parser. It is never `Maybe`. JSON Schema states this for
`properties` ("Omitting this keyword has the same assertion behavior as an
empty object") and for `required` ("the same behavior as an empty array").

Default to empty:

- `properties`, `patternProperties`, `required`
- `parameters`, `tags`
- `headers`, `examples`, `links`, `callbacks`, `components.*`
- `discriminator.mapping`, response `content`

These keywords are different. Keep them as `T[] | Nothing`:

| Keyword | Left out | Empty |
| --- | --- | --- |
| `enum` | any value is valid | no value is valid |
| `security` (operation) | the root's security applies | no security: "To remove a top-level security declaration, an empty array can be used" |
| `servers` (path item, operation) | the parent's servers apply | the specification does not say |

`allOf`, `anyOf` and `oneOf` can default to `[]`. The specification says that
each "MUST be a non-empty array", so a valid document never holds `[]`.

`additionalProperties` is not a collection. When it is left out, its value is
`true` (any other key is valid), not `false`.

At the root of the document:

- `servers` defaults to `[]`, not to the specification's `[{ url: '/' }]`. That
  server tells a generator nothing: paths are relative to `/` already, and the
  base URL usually comes from the caller.
- `security` defaults to `[]`. At the root, left out and empty both mean no
  security.
- `components` defaults to an empty `OasComponents`, whose collections are
  empty. gen-cli's `document.components?.securitySchemes ?? {}` then goes.

How core does it:

- Each constructor sets the default, for example
  `this.properties = fields.properties ?? emptyRecord`. The input types stay
  optional. The instance fields lose `| undefined`.
- The default is one shared, frozen empty record or array
  (`core/helpers/empty.ts`), and the fields are `Readonly`. A new `{}` or
  `[]` for each instance made the parsed model 19% to 27% larger than on
  main (Cloudflare 29.2 to 34.7 MB, Microsoft Graph 96.7 to 115.7 MB). With
  the shared empties it is 0.3% to 0.6% larger (measured 2026-12-07).
  `OasDocument` and `OasComponents` keep their own empties: a document has
  one of each.
- `toJsonSchema()` leaves out an empty collection. OpenAPI 3.0's JSON Schema
  requires at least one item in `required`.
- `toJsonSchema` is no longer a method (2026-12-07). No generator on
  skmtc-generators `origin/main` or `origin/registry` called it, and no run
  needs it. Each field decision here had to be repeated in 25 methods. It
  is now one function, `core/test/toJsonSchema.ts`, for core's tests and
  `.scripts/openapi-grid-core.ts`. The package does not publish it. Where
  these notes say `toJsonSchema()`, read that function. skmtc-verify's
  `settings-map/core-schema.ts` calls the method and needs its own copy
  when it moves to this core.
- `enum`, operation `security`, and path item and operation `servers` keep
  `| undefined` until step 4 of the order of work, when they become
  `| Nothing`.
- For `security` and `servers`, `undefined` means "inherited". Core resolves
  the inheritance: `operation.toEffectiveSecurity()` (own, else root) and
  `operation.toEffectiveServers()` (own, else path item, else root). Each
  gives an array, as `toEffectiveParameters()` does. gen-cli
  (`CliRequestData.ts:171`) and gen-md-docs (`OperationDoc.ts:49`) each
  resolved it themselves. The parser gives each operation its document, as
  it gives `OasSecurityRequirement`. Webhooks do not get them: the root
  `servers` describe the API, not where a webhook goes.
- `SiblingKeywords` keeps optional fields. There `undefined` means "does not
  override the target", and its doc comment says so.

The gen-cli report counts 73 of 125 `??` that give an empty default. Most of
them go when the source gives the default. Some read gen-cli's own `x-forge-*`
extensions, and those stay until the generator parses its extensions with
defaults (section 7).

## 3. Scalars

A JSON key has three states: left out, `null`, or a value. `?.` and `??` treat
`null` and `undefined` as the same, so code that uses them loses `null`.

An example in core today, `oas/schema/siblings.ts:140`:

```ts
default: over?.default ?? base.default,
```

For `{ allOf: [{ $ref: X }], default: null }`, where `X` has `default: 'a'`,
the merged default is `'a'`. The reference site said `null`. Line 139 does the
same with `example`. With `Nothing`, a key that is left out is `Nothing`, and
`null` stays `null`. `??` cannot merge them, because `Nothing` is an object.

| Group | Fields | Type |
| --- | --- | --- |
| The specification gives a default | `deprecated`, `readOnly`, `writeOnly`, `nullable`, `uniqueItems` (`false`); parameter `required` (`false`, and `true` for a path parameter); `style` (from `in`); `explode` (`true` when `style` is `form`); `allowReserved` (`false`) | The parser sets the default. Never `Nothing` |
| Left out means no constraint or no text | `title`, `description`, `summary`, `format`, `pattern`, `minimum`, `maximum`, `minLength`, `maxLength`, `multipleOf`, `minItems`, `maxItems` | `T \| Nothing` |
| Left out is not `null` | `default`, `example`, `const` | `JsonValue \| Nothing` |

- `minimum: 0` is a value. A test such as `if (schema.minimum)` drops it.
  `Nothing.is` does not.
- Use `JsonValue`, not `unknown`. `unknown | Nothing` is `unknown`, so the type
  says nothing.
- `''`, `false` and `0` are values, as in the prototype. **This changes the
  prototype on one point:** `prototype/mod.ts` treats `null` as absent
  (`O.fromNullable`). Here `null` is a value.

### Prose that is empty

`title`, `description` and `summary` become `Nothing` when they are `''` or
hold only whitespace. A text that is present has no whitespace around it.
The parsers do this where they read the text from the document
(`toProse(value: string | undefined)`), since 2026-12-07. Before that date
the OAS class constructors did it, and they did not trim. A constructor now
stores the value it gets, and reads a field that is left out as `nothing`.

- A reference site can remove the target's text with
  `{ allOf: [{ $ref }], description: '' }`. `OasRef` keeps its keywords as
  written. The merge (`toSiblingAnnotations`) reads a keyword that the
  reference gives through `toProse`, so `''` gives `Nothing`. A keyword that
  the reference leaves out keeps the target's text.
- A generator does not trim a text, and it adds the line breaks that its
  output needs. The line breaks inside a text stay.
- A generator then never renders an empty doc comment (`/** */`) or
  `.describe('')`, and it needs no test for `''`.
- `pattern: ''`, `const: ''`, `default: ''` and `''` in `enum` stay values.

The cost: `toJsonSchema()` leaves out `description: ''`. The owner accepted
this. No code outside `core/oas` calls `toJsonSchema()` in skmtc or
skmtc-generators. skmtc-hub was not checked.

## 4. A new `List` in `@skmtc/core`

The `List` in `@skmtc/lang-typescript` does too much. A new, smaller `List`
goes into core. Core is the right place, because a separator that the caller
gives holds no TypeScript syntax.

- `new List(items: Stringable[], separator = ', ')`.
- `toString()` drops each absent item and joins the others with the
  separator. It decides presence from structure. It never renders an item to
  find out whether it is empty.
- A `List` with no present items is absent too. A parent `List` then drops it
  with its separator. `Nothing`, `List` and later `Wrap` implement one
  absent check, `isNothing()`. On a `List`, it returns `true` when no item is
  present. A part that is built with `from` (section 9) does not implement
  it.
- No bookends. A part such as `.conflicts(${list})`, which renders only when
  the list has items, needs a class that puts a prefix and a suffix around
  content and is absent when the content is absent (`Wrap` in the prototype).
  Add it when a generator needs it.
- No `skipEmpty` and no `undefined` items. `Nothing` is the one way to say
  that an item is absent.
- The `List` in `@skmtc/lang-typescript` is removed in the same breaking
  release, so there is one `List`.
- Core's `GeneratedValueList` goes in that release too. It renders each item
  to find the `EMPTY` marker, which is the presence test by rendering that
  this design removes. No code in skmtc, skmtc-generators or skmtc-hub uses
  it (checked 2026-11-20).

This settles finding 5 of the gen-cli report. The part says it is absent: it
is `Nothing`, or its `from` gives `Nothing` (section 9). The parent `List`
drops it.
That replaces both "the parent decides whether a child exists" (`design.md`)
and "the condition in the part" (gen-cli).

## 5. Expected failures as values

Effect keeps failures that you expect (its error channel) apart from bugs
(defects, which it throws). Core does the same:

- A failure that you expect is a value.
- A bug in a generator is still thrown.

**Dangling refs.** `client.json` `settings.system.danglingRefs` stays the
switch between the two modes:

| Mode | Today | Change |
| --- | --- | --- |
| Strict (kind not in `danglingRefs`, CLI) | The parser removes what holds the ref and logs `DANGLING_REF` (`ParseContext.ts:701`). No generator sees the ref | None |
| Tolerant (kind in `danglingRefs`, skmtc-hub) | `resolve()`, `insertModel` and `toParams()` throw `DanglingRefError`. The generator must catch it | They return `T \| DanglingRef`. The generator decides with one router arm |

- `DanglingRef` is a class with `isDangling()`, as core tells `OasRef` apart
  with `isRef()` and `PendingDefinition` with `isPending()`. Its check uses a
  symbol, as `Nothing.is` does. There is no wrapper: a ref that resolves is
  the value itself.
- `ModelRef` gets a tag, `state: 'built' | 'suspended' | 'dangling'`. With
  ts-pattern's `.exhaustive()`, the compiler names each ref snippet that has
  no arm for `'dangling'`.
- The generator decides in all modes. Core does not choose a fallback,
  because in skmtc-hub the generator must decide.

Why: the same stock generators run in both modes. Today the type does not show
the dangling case, so in skmtc-hub each stock generator except gen-md-docs
fails the run when it meets a dangling ref. gen-md-docs uses `safeResolve`,
which has a bare `catch {}`, so it also hides real bugs in `resolve()` as a
plain name. The value form removes the reason to write that catch.

Core already does this for one kind: when `danglingRefs` lists `allOfMember`,
a dangling `allOf` member is `{}` (`ParseContext.ts:784`).

## 6. Accessors always return a value

An accessor that can find nothing returns an empty object, not `undefined`.
Example: `operation.toSuccessResponse()?.resolve()` puts a `?.` at each call
site. The accessor can return an empty response. Core already has
`OasVoid.empty()` for a schema that is not there. The skill idiom
`?? OasVoid.empty()` then goes too.

## 7. Parse, don't validate

Check a fact one time, at the boundary. Then give the generator data that is
complete and normalized.

- In core's parser, use valibot `v.pipe(schema, v.transform(...))`. Core
  already uses it 10 times in `parse/` and `types/`.
- Enrichment schemas give their defaults with `v.optional(schema, default)`.
- `toGeneratorEnrichment` returns the schema's defaults, not `undefined`.
  gen-cli has `toGeneratorEnrichment(...) ?? {}` (`ProgramSettings.ts:71`).
- A generator can check a precondition one time in a class, as gen-cli's
  `OpenApiDocument` does.

## 8. Lookup tables with mapped types

A table takes the place of router arms that only map a key to a value. A
mapped type over the keys makes the table complete: the compiler finds a
missing key.

gen-cli today (`CommandPath.ts:78`):

```ts
const METHOD_NAMES: Readonly<Record<string, string>> = { post: 'create', put: 'update', patch: 'edit' }

METHOD_NAMES[method] ?? method
```

The key type is `string`, so the table can leave out a method, and each read
needs `?? method`. With core's `Method` type:

```ts
const METHOD_NAMES = {
  get: 'get',
  put: 'update',
  post: 'create',
  delete: 'delete',
  options: 'options',
  head: 'head',
  patch: 'edit',
  trace: 'trace',
  query: 'query'
} as const satisfies { readonly [M in Method]: string }

METHOD_NAMES[method]
```

- `satisfies` checks that each `Method` has an entry and keeps the literal
  types. When core adds a method (as OpenAPI 3.2 added `query`), the table
  does not compile until it has the new entry.
- The `?? method` decision goes.
- A table of classes can tie each key to its own arguments:
  `{ [K in Kind]: new (args: ArgsFor<K>) => Part }`.
- Keep ts-pattern for routing that tests more than one key.

## 9. A part with a required input is built with `from`

A part that exists only when an input is present has a static `from`. `from`
gives `Nothing` when the input is absent. Otherwise it constructs the part.
FP calls this a smart constructor.

```ts
type BodyOptionArgs = { description: string }

class BodyOption {
  description: string

  // Present values only.
  constructor({ description }: BodyOptionArgs) {
    this.description = description
  }

  static from({ description }: { description: Maybe<string> }): BodyOption | Nothing {
    return Nothing.is(description) ? nothing : new BodyOption({ description })
  }

  toString(): string {
    return `.option('--body <value>', ${JSON.stringify(this.description)})`
  }
}
```

(`nothing` is the `Nothing` singleton, exported from `@skmtc/core`.)

- The constructor takes present values only. `new BodyOption({ description })`
  with a `Maybe<string>` is a type error, so the compiler sends the caller to
  `from`.
- `Nothing.is` is a type guard (`value is Nothing`), so `description` is a
  `string` in the other branch, with no `as`.
- The constructor runs only when the input is present. Imports that it
  registers are registered only then.
- `from` holds the one decision, in the part, with no callback. A
  `Maybe.map(description, d => new BodyOption(d))` call would add an arrow
  function, and `complexity.ts` counts that as one more function.
- The return type is `Maybe<BodyOption>`. The parent's field has that type,
  and a `List` drops the part when it is `Nothing`.
- When the part needs more than one input, `from` tests each one.

## Not taken from Effect

**`Option`.** Checked on `effect@4.1.4`:

- `Option.none().toString()` gives `"none()"`, and `Option.some('x')` gives
  `'some("x")'`. `None` cannot render `''` unless we change its prototype, and
  each `Some` must be unwrapped before it renders. In v3, both render as JSON.
- An import of `npm:effect@4.1.4/Option` downloads all of the package
  (58 MB). Core also ships to npm, so each user of core would install it.
- We take the names where they fit. v4 renamed `fromNullable` to
  `fromNullishOr`.

**The Effect runtime** (`Effect.gen`, services, layers). Generation is
synchronous and deterministic.

**`pipe` in generators.** Effect's `pipe` is synchronous, so that is not the
reason:

1. Generator output is a tree. A snippet has many children and is built with
   nested constructors. `pipe` passes one value through a line of steps.
2. Skmtc builds with classes, not render functions. Each `pipe` step is a
   function, so callbacks would replace child classes.
3. Data-last calls need curried helpers or Effect's `dual`, which takes both
   argument orders and so gives two call styles. Without them, each step is a
   lambda, and `complexity.ts` counts each lambda as a function.

`pipe` fits the parse phase, where data goes through a line of steps. Valibot's
`v.pipe` already does this (section 7).

## Expected effect on gen-cli

These are estimates from the classification in [`gen-cli.md`](gen-cli.md),
not measurements.

| Change | Decision points removed |
| --- | --- |
| `Nothing` and the new `List` | about 75 (absence tests, `toString()` that returns `''`, about 8 ternaries) |
| Empty defaults at the source | about 60 of 73 |
| `override.x ?? document.x` | 0 of 49: these are rules |
| Router arms, `&&`, `\|\|`, loops | 0 of 118 |

The decision points go from 397 to about 260 (−35%). The highest score stays
12 (`CliValueChoice`, the router of value kinds).

## Order of work

1. `Nothing` and the new `List` in core: about half a day with tests. Done
   on branch `feat/maybe-nothing-list` (core 0.45.0): `core/dsl/Nothing.ts`,
   `core/dsl/List.ts`, subpath exports `@skmtc/core/Nothing` and
   `@skmtc/core/List`, and a section in
   `docs/concepts/stringable-composition.md`.
2. Empty defaults for collections in core: 1 to 2 days, plus updates to the
   stock generators. Core part done on the same branch, in the same unreleased
   core 0.45.0. Each constructor sets the default; `OasComponents` and
   `OasDocument` set theirs where they store their fields, not in the getters.
   `toJsonSchema()` and `toJSON()` leave empty collections out
   (`helpers/omitEmpty.ts`). Still to do in skmtc-generators after core
   publishes: remove the dead `?? {}`, `?? []` and `?.` (44 places in 31
   files), and fix `gen-md-docs/src/snippets/Parameters.ts:80`, which tests
   `parameter.content !== undefined`.
3. Measure gen-cli again with `complexity.ts` and `classify-branches.ts`.
   Measured 2026-11-20 on core 0.45.0, with gen-zod 0.4.4 and gen-typescript
   0.2.19 from skmtc-generators in place of the cli-sandbox clones:

   |  | Total | Decision points | `??` | `?.` |
   | --- | --- | --- | --- | --- |
   | Before step 2 (port only) | 883 | 396 | 125 | 47 |
   | After step 2 | 868 | 381 | 114 | 43 |

   Step 2 removed 15 decisions, not the "about 60 of 73" estimated below.
   Most of gen-cli's 34 remaining empty-collection fallbacks do not read core
   fields:

   - 14 read gen-cli's own records (`shape.versions[name] ?? []`). A total
     record or a `Map` with a default in gen-cli removes them.
   - 11 read enrichments and `x-forge-*` extensions. Step 7 (valibot
     defaults) removes them.
   - 4 read `enum` (step 4), and 3 follow an accessor that can give
     `undefined`: `toSuccessResponse()`, `requestBody`, `servers[0]` (step 6).

   Pilot of `Nothing`, the core `List` and `from` on `CliOption.ts` (the five
   chain calls, the help text) and `CliCommand`'s option list:

   |  | Functions | Total | Decision points |
   | --- | --- | --- | --- |
   | `CliOption.ts` before | 14 | 26 | 12 |
   | `CliOption.ts` after | 17 | 29 | 12 |
   | gen-cli | 487 → 490 | 868 → 871 | 381 → 381 |

   - `from` moves a rule (`field.mandatory`, "a boolean whose default is
     `true`") into one place. It does not remove it, and it adds a function.
   - The help text's `.filter((part) => part !== undefined && part !== '')`
     went, but `field.description === '' ? nothing : …` came back: the
     description is `''`, not `Nothing`, when the document has none.
   - The Cloudflare output is the same except for 11,206 blank lines that the
     absent `--no-` options no longer leave. The core `List` drops `nothing`
     with its separator. 75 engine tests and 52 of 58 end-to-end tests pass,
     as before.

   Decisions go away only where absence is data from the parser to the
   output: the core `List` holds the one branch, and step 4 gives `Nothing`
   for an empty description. A rule stays a decision.
4. Scalars to `Nothing` in the parser: 2 to 4 days, a breaking change.
   - 4a, prose, done: `title`, `description` and `summary` are
     `Maybe<string>` on every OAS class (`helpers/toProse.ts`), `nothing` for
     left out, `''` or whitespace. `OasRef` keeps them as written, for the
     sibling merge. `toJsonSchema()` leaves `nothing` out
     (`helpers/omitNothing.ts`); it now also writes examples and server
     variables as JSON, not as class instances. `Modifiers.description` and
     lang-typescript's `withDescription` take `Maybe<string>`.
   - gen-cli reads core's prose through `src/text.ts` (`toText`,
     `firstText`) and still renders `''` for none. Decision points 381 → 375,
     total 871 → 868; the Cloudflare output is unchanged. The stock gen-zod and
     gen-typescript read no prose.
   - 4b, constraints, done: `format`, `pattern`, `minLength`, `maxLength`,
     `minimum`, `maximum`, `multipleOf`, `minItems`, `maxItems`,
     `minProperties` and `maxProperties` are `Maybe<T>` (`fromUndefined` in
     `dsl/Nothing.ts`). `exclusiveMinimum`, `exclusiveMaximum` and
     `uniqueItems` are `boolean`, `false` when left out (the specification's
     default). `TypeSystemString.format` is `Maybe<string>`.
   - gen-zod (the copy in `notes/maybe`): `ZodConstraint.from` holds the one
     absence check, and each schema class builds its limits as a core `List`.
     Decision points 77 → 69, total 124 → 117. It also writes `.min(0)` for
     `minLength: 0`, which its truthiness test used to skip. gen-typescript:
     `format` is `Maybe`, 48 decisions, unchanged. gen-cli reads none of these
     fields. The Cloudflare output is unchanged.
   - The skmtc-model skeleton pins published core (`^0.40.0`) and is outside
     the workspace, so CI tests it as authors use it. Its `format` field moves
     to `Maybe<string>` after core 0.45 is published.
   - 4c, `default` and `example`, done: on each typed schema class they are
     `Maybe<Nullable extends true ? T | null : T>`; on `OasUnion` and
     `OasUnknown`, `Maybe<JsonValue>` (`types/JsonValue.ts`). `null` is a
     value. The parsers' argument types put `undefined` outside the
     conditional (`(Nullable extends true ? T | null : T) | undefined`), so
     the constructor narrows it with no `as`. `toSiblingValue` keeps `null` at
     a nullable site, and `firstDefined` falls back only on `undefined`: a
     `default: null` next to a reference replaces the target's (the bug at
     `siblings.ts:140`). Core has no `const` field yet.
   - `collateExamples` reads `example` through `omitNothing`; its truthiness
     test would have taken `nothing` for an example.
   - gen-cli: `shownDefault` is `nothing` when the schema gives no default,
     and the help text tests it with `Nothing.is`. The field is `unknown`, so
     the type check could not see the change; with the old test, the
     Cloudflare output gets `(default: {})` on 18,970 lines. Output unchanged
     with the fix.
   - 4d, done: `enums` on each typed schema class is
     `Maybe<Nullable extends true ? (T | null)[] : T[]>` (`nothing`: any value
     is valid; `[]`: no value is). `OasServerVariable.enums`, operation and
     webhook `security` and `servers`, and path item `servers` are
     `Maybe<T[]>`. `toEffectiveSecurity()` and `toEffectiveServers()` test
     them with `Nothing.is`. The parser's security filter reads them through
     `omitNothing`.
   - `TypeSystemString<Nullable>`: `enums` is
     `Maybe<Nullable extends true ? (string | null)[] : string[]>`, and
     `modifiers.nullable` is the same `Nullable`. The default
     (`boolean | undefined`) keeps every existing use compiling. A type test
     (`types/TypeSystem.test.ts`) checks that `TypeSystemString<false>`
     refuses a `null` member.
   - Found: TypeScript allows `x === undefined` for any type, so a comparison
     on a `Maybe` field type-checks and is always false. `Union.ts`'s
     `toLiteralValues` had one (fixed). Each step now searches for
     `=== undefined`, truthiness and `??` on the changed fields.
   - gen-cli: the union's enum list holds `nothing` for a member that is not a
     string, and `every` with a `!Nothing.is` type predicate narrows it; the
     old `values !== undefined` test was always true. Decision points
     375 → 372. gen-zod: the `enums &&` before `Array.isArray` went, 69 → 65.
     The Cloudflare output is unchanged.
   - Decided (2026-11-20): `nullable` means the schema can be null, so
     `enums`, `default` and `example` can hold `null` only when it is true.
     A nullable schema is nullable whether its `enum` lists `null` or not. A
     `null` member on a schema that is not nullable does not make it
     nullable: `parseEnum` removes that member, keeps the others, and logs an
     `INVALID_ENUM` warning (before, the whole `enum` went, so any value
     passed). `toSiblingEnums` removes it the same way, with no warning,
     because the merge has no parse context.
     - The spec reads more strictly. 3.0.3: "Other Schema Object constraints
       retain their defined behavior, and therefore may disallow the use of
       `null`". The Clarify-Nullable proposal answers `nullable: true` plus
       `enum: [1, 2, 3]` with "No". 2020-12 checks `type` and `enum`
       separately. We read the author's intent: Cloudflare (3.0.3) writes
       129 nullable enums without a `null` member and 227 with one, for the
       same kind of field, and none with a `null` member and no `nullable`.
     - A stricter reading would be a `client.json` system flag, as
       `danglingRefs` is. Not needed now.
     - gen-cli's null filter is a CLI concern (an argument cannot be null;
       cf sends `--x null` as the string), not a signal for core.
     - gen-zod (fixed in our copy): a `null` member rendered as the string
       `"null"` (`z.enum(["a", "null"]).nullable()`, 9 schemas in the
       Cloudflare output). The four scalar snippets now render the members
       through `withoutNull`, and `.nullable()` lets null through. A list
       with no member left renders `z.never()`, so `enum: [null]` on a
       nullable schema passes only null. The real string `"null"` stays
       (`parent.id` writes `enum: ["null"]`). In the Cloudflare output the
       9 `"null"` members go, and nothing else changes (594 `.nullable()`
       before and after). Decision points 65 → 69: the empty-list case is a
       new rule in each snippet. Port to skmtc-generators after the release.
     - Found: `ZodConstraints.test.ts` still built a constraint with
       `value: undefined` after 4b's `ZodConstraint.from` (fixed). Three
       gen-zod tests import `@skmtc/test-support`, which lives in
       skmtc-generators and is not in the notes, so they do not run here.
5. Dangling refs as values, accessors that always return a value, and
   enrichment defaults: not estimated.

## The objective, restated (2026-11-20)

The owner's aim for this push: be more opinionated about generator
structure. Generators are composable objects, not string concatenation and
helper functions. `Nothing`, the core `List` and `from` serve that: an absent
part is a value, so a list drops it and a template renders it as `''`, and
the caller needs no condition. We are the main users for now, so the push
happens before the public uses it.

gen-cli is a weak benchmark for this. Of its 210 remaining absence checks,
about 38 read core data. 82 read its own inputs (x-forge extensions,
enrichments, overrides) and 90 are local lookups (`Map.get`, `.at(-1)`,
`find`). The stock generators read core data far more.

Stock generators at skmtc-generators `origin/main` 2aedc8a (18 generators):
34 `? … : ''` fragments, 41 `.join()` calls, 41 helper functions that build
strings, 61 `skmtc/no-undefined-maybe` sites. (A first count used the local
checkout, which was 5 commits behind; these replace it.)

## The `skmtc/no-undefined-maybe` lint rule

In `deno/lint-plugin` (0.2.0). It flags `=== undefined`, `??`, `?.` and
truthiness on the names of core's `Maybe` fields, because Deno lint has no
types. On the stock generators it finds 61 sites, all real. On gen-cli it
finds 10 false positives: gen-cli copies core fields into its own `string`
fields with the same names. It is a porting aid for our own port.

## gen-md-docs on core 0.45 and core `List`

`notes/maybe/gen-md-docs`. Commit `925c3c05` is the stock copy, unchanged:
check it out for the before readings. The next commit is the port.

| | Before | After |
|---|---|---|
| Decision points | 305 | 239 |
| absence tests | 86 | 58 |
| `?.` | 45 | 21 |
| `??` | 39 | 19 |
| Cyclomatic total (functions) | 640 (335) | 597 (358) |
| Largest function | 20 (`OperationDoc.constructor`) | 13 (`Parameter.constructor`) |
| Functions over 10 / over 5 | 4 / 21 | 2 / 10 |
| `no-undefined-maybe` sites | 32 | 0 |
| gen-eval | 2 fails, 18 warnings | 2 fails, 12 warnings |
| producer classes | 88% (12 other) | 94% (6 other) |
| `? … : ''` / `.join` / string helpers | 1 / 2 / 6 | 1 / 2 / 6 |

- Output: the golden kitchen-sink test passes unchanged, and all 107 tests
  pass.
- gen-md-docs no longer imports `@skmtc/lang-typescript`: it used that
  package only for its `List`. A Markdown generator needs no TypeScript
  layer.
- Each optional part has a `static from` that gives `nothing` when the part
  is absent: `Constraint`, `Bound`, `Constraints`, `Enums`, `InlineCode`,
  `Description`, `DescriptionClause`, `Summary`, `ExternalDocs`, `Security`,
  `Scopes`, `MediaTypes`, `Parameters`, `OperationParameters`,
  `ParameterNote`, `Responses`, `LabeledList`, `Properties`, `Title`, the
  YAML fields. A list of parts drops the absent ones, so the
  `.values.length > 0` checks went.
- A bookend (`(…)`) is the part's own `toString()`, and its `from` gives
  `nothing` for an empty list. This replaced lang-typescript's `bookends` and
  `skipEmpty`.
- `OAuth2` with no parts: `new List(['OAuth2', parts], ' — ')` replaced a
  condition in `toString()`.
- An accumulator keeps its own array and wraps it in a core `List` by
  reference (`linkItems`, `groups`, `sectionItems`). An empty list is
  `nothing`, so the "add the list on the first entry" pushes went.
- `OperationDoc` reads `toEffectiveSecurity()` and `toEffectiveServers()`.
  The inheritance code it had (`operation.servers ?? pathItem.servers ??
  document.servers`) went.
- `Description.from` trims, and treats blank text as `nothing`: the keywords
  next to a `$ref` are not normalized.
- Decisions that `from` only moves: each `from` has its one test
  (`length === 0 ? nothing : …`). Most of the 58 absence tests left are
  these, one per part, in one place.
- gen-eval counted `static` methods as extra methods, so each `from` was a
  warning. The lint rule `skmtc/method-discipline` already leaves statics
  out; gen-eval now does too (`packages/gen-eval/src/parse.ts`).
- Open: `depth` in `Schema` is passed down only for the indentation of
  nested bullets. An `Indent` part that indents its children would remove
  it. The owner: not important, leave it.

## `List.from` and `Group` in core

Decided 2026-11-20. Not a `List` in the parser model: absent and empty
enums mean different things (any value, no value), and each target renders
the items and the separator its own way. Instead core absorbs the two
conditions a list in bookends needs:

- `List.from(values, toItem, separator)`: a `Maybe` array to a `List`;
  `nothing` gives an empty list.
- `Group.from(list, open, close)`: the list between bookends, `nothing`
  when no item is present. This brings bookends back as their own part,
  outside `List`.

gen-md-docs: `Enums` and `Constraints` went; `TypeFacets` builds both groups.

## Status, end of 2026-11-20

The stock generators are ported in skmtc-generators worktree
`skmtc-generators-worktrees/core-maybe`, branch `feat/core-0.45-maybe`:

| Commit | What |
|---|---|
| `786e89f` | Pins core 0.45.0, lang-typescript 0.14.7, lang-kotlin 0.11.29; root `links` to this worktree (remove before merge); gen-zod, gen-typescript, gen-md-docs from these notes |
| `87e47a6` | gen-shadcn-form, gen-supabase-hono (supabase-hono reads `toEffectiveSecurity()`: root bearer security now applies) |
| `d91aafa` | gen-valibot, gen-express (`toEffectiveSecurity()` too), gen-arktype |
| `42b92a9` | gen-kotlin-jackson, gen-kotlin-spring |
| `96e0f62` | gen-md-docs on `Group` and `List.from` |
| `c153cb5` | gen-effect-schema (output identical on six real documents); gen-effect-http needed no change |

The other generators (msw, shadcn-select, shadcn-table, both tanstack-query,
fetch-example) needed no change. Workspace tests: 733 pass, 1 fails: the
test that wants one `@skmtc/core@0.45.0` in the lockfile, because `links`
resolves core locally. It passes once 0.45.0 is published and `links` goes.

Open, in order:

1. valibot: core uses 1.5.0 (since 0.44.2), skmtc-generators pins 1.1.0 at
   the root, in gen-effect-schema and gen-fetch-example. Move them to 1.5.0;
   the Kotlin port then may not need its named type arguments on
   `toGeneratorEnrichment`.
2. Done in core on 2026-12-07: `toProse` trims present text, the parsers
   call it, and the prose next to a `$ref` is normalized in the merge (blank
   to `nothing`, `undefined` still "no override"). Still open: gen-md-docs's
   `toText` and the other trims in the stock generators can go, and the
   JSDoc output change on the stock tests is not measured.
   The parsers also convert the other `Maybe` fields where they read them,
   with `fromUndefined`: 102 sites in 18 files (`format`, `default`,
   `example`, `enums` and the limits).
   Step 2, done on 2026-12-07: each `Maybe` input of an OAS class is
   required, with no `undefined`, and the constructors convert nothing.
   `security`, `servers` and a server variable's `enums` are `Maybe` inputs
   too. Each of the 28 classes with a `Maybe` input has a frozen `filler`
   constant, with every `Maybe` input as `nothing`. A construction that sets
   only some inputs spreads it first:
   `new OasString({ ...OasString.filler, format: 'email' })`. 1,781 sites
   in the tests use it. Core's own source does not: the parsers and the
   class methods give each input by name, so the compiler reports a new
   input that a site forgets (owner, 2026-12-07: keep `filler` for tests).
   The `example` and `default` of `OasUnknown`, `OasUnion` and
   `OasIntersection` are `Maybe<JsonValue>` inputs: the parsers call
   `toJsonValue`, and `clone` reads a value next to a reference through
   `toSiblingValue(…, isJsonValue)`. No constructor converts a value now.
   The stock generators construct OAS classes at 392 sites in their tests
   and at 1 site in source (gen-shadcn-form `Table.ts`). They need `filler`
   when they move to this core.
3. The structure pass: the valibot and arktype ports added module-level
   string helpers (`toBooleanEnum`, `toEnumSyntax`, `toMemberlessEnum`);
   make them parts. Lint rules for the proven patterns.
4. Release: core PR (skmtc) merges and publishes 0.45.0; then the generators
   PR drops `links`, bumps each generator, and merges.
5. Known old bugs seen on the way, not fixed: gen-shadcn-form renders
   `label="undefined"` for an array without `x-label`, and an empty heading
   for a nested object; gen-express `toString()` has
   `${list.values.length > 0 ? … : ''}` fragments; gen-typescript renders a
   nullable integer enum `[1, null]` as `(1 |  | null)`, which is not valid
   TypeScript, and a null string member as `'null'`.

## gen-cli: its own inputs (2026-12-07)

The owner asked why gen-cli does not show the drop of the trial (gen-md-docs
222 to 101 branches, gen-zod 54 to 28). There are three causes:

- The trial's `Maybe` was a class with `when`, `fromPredicate`, `nonEmpty`
  and `otherwise`, and its tool gave these forms a score of 0. The decision
  stayed, inside the framework class. Core has no such form: the test for a
  part that can be absent is in the `from` of that part, and the tool counts
  it.
- The trial also changed the structure of the two generators. gen-cli got
  that change before the `Maybe` work (483 to 397).
- Most of gen-cli's absence tests read its own inputs, not core data (see
  "The objective, restated").

Decided (owner, 2026-12-07): core gets no helper function for `Maybe`
(`mapMaybe`, `when`). The test stays in the `from` of the part.

A pass on gen-cli's own inputs, with no helper and no change to core. The
output for the Cloudflare document is the same after each step
(`214f9d5b68f6`, 6,598 files), and the 93 tests pass.

| Step | Decision points |
| --- | --- |
| Before | 354 |
| One entry for each body property, in place of four records by name | 328 |
| `CliValue` holds a `Maybe` call; one class for "the native key wins over the vendor key" | 319 |
| The body's document facts in one class; `from` on `--body` and `--content-type` | 311 |
| A valibot default in gen-cli's own schemas for `x-forge-*` records | 307 |

What removed a decision:

- A list of entries in place of records by name. A lookup in a record needs
  a fallback (`shape.versions[name] ?? []`); a field of an entry does not.
- A value that is always given. `PropertyVersion.alternatives` is a list of
  one schema, not `undefined`. A property's name is an input, not
  `path.at(-1) ?? ''`.
- One class for a rule that several classes repeated: `SchemaKeys`,
  `OperationKeys`, `BodyDocument`.
- A `from` in place of one condition that the constructor and `toString()`
  each tested again (`CliContentTypeOption`: 5 to 2).

What did not: a `from` in place of one condition that is tested one time.
The decision moves, and the count stays.

`CliStringValue` and `CliBooleanValue` were producers that rendered `''`.
They existed only to hold `kind` and `takesValue`. `CliValue` is now a plain
class with a `call: Maybe<CliChoices | CliArgParser>`, and a string or a flag
has `call: nothing`.

Of the 307 that remain, 136 are router arms, `&&`, `||` and `if`, and 39 are
a `??` with a value from another source (`override.x ?? document.x`). These
are rules. 30 are a `??` with an empty default. About 15 of them can still
go with a change to core:

- 12 read enrichments (`enrichment.parameters ?? {}`). A valibot default
  removes them, but `toGeneratorEnrichment` takes `v.GenericSchema<T>`, which
  has one type for the input and the output.
- 3 read a boolean that core gives as `undefined` (`deprecated`, `explode`
  and `required` on a parameter or a body).

So gen-cli ends near 290 (−27% from 397), not 260.

## Trial: a present value is a `Present` (2026-12-08)

Branch `exp/maybe-present`, made from `feat/maybe-nothing-list`. It is local
only. The branch `feat/maybe-nothing-list` keeps the design above.

The question: can a value have `map`, so that a generator needs no
`Nothing.is(x) ? nothing : new Part(x)`? With `Maybe<T> = T | Nothing` it
cannot, because a present value is a plain string. In this trial a present
value is an object of a core class.

```ts
type Maybe<T> = Present<T> | Nothing

description.map((text) => new CliDescription({ context, text })) // build a part
description.map((text) => text.split('\n')[0])                   // change a value
summary.or(firstLine)                                            // fall back to a Maybe
security.valueOr([])                                             // fall back to a value
```

- `Present` renders its value, so `${description}` is the same as before.
  `JSON.stringify` writes the value, and leaves out a `Nothing`.
- `map` returns a `Maybe`. When the function gives a `Maybe`, `map` returns
  it as it is, so a `Maybe` never holds a `Maybe`.
  `minLength.map((n) => n > 0 ? new Min(n) : nothing)` is a filter.
- `Nothing` has the same three methods. No method is a free function.
- `Present.inner` reads the value as data, after `Nothing.is` has ruled out a
  `Nothing`. The first name was `value`. The owner chose `inner`, because
  generators use `value` as a field name for other things.
- A snippet is present by itself. `SnippetBase` has the mark of a `Present`,
  `inner` (the snippet), `map`, `or` and `valueOr`. Thus
  `binaryOutput ? new CliTextOption({ context }) : nothing` is a
  `Maybe<CliTextOption>` with no `new Present(...)`, and `map` gives the
  snippet that its function builds.
- The types need no `as`.

### What was changed

| Package | Change | Check |
| --- | --- | --- |
| `core` (source) | 48 compiler findings. 37 are `ref?.x ?? this.x` in `clone()`, now `Maybe.fromUndefined(ref?.x).or(this.x)` | `deno check mod.ts` passes |
| `core` (tests) | 97 files: 1,518 `new Present(...)` and 5 `.inner`. 10 new tests for `Present`, `map`, `or`, `valueOr`, `Maybe.fromUndefined` and a snippet as a `Maybe` | 3,675 tests pass with the type check. Before the port: 1,445 type errors |
| `core` (`List`) | An item is `T \| Maybe<NoInfer<T>>`. The compiler reads the item type from the plain items only, so a list of different parts needs no type argument. A first form, `readonly T[]`, made a generator write `List<Maybe<Part>>` and was reverted | 3,675 core tests pass |
| `core` (`map`) | `Built<U>`: when the function builds a snippet, `map` has the type of that snippet or `Nothing`, not `Present<snippet>` | In the run above |
| `core` (`toProse`) | Now an export. `OasRef` keeps `title` and `description` as written, so a generator calls `toProse(ref.description)` | In the run above |
| `.scripts` | 3 places in `work-run.ts` and `openapi-grid-core.ts` | `deno task test:rest`: 5,247 tests pass |
| Docs | `concepts/stringable-composition.md`, 2 reference pages, 4 pages of the generator skill, the lint-plugin README | `deno task verify-docs`: only the 3 version checks fail (see "Open") |
| `lang-typescript` | `withDescription` and 6 callers | 473 tests pass |
| `gen-typescript` copy | 3 `toString()` | Types pass, through gen-cli |
| `gen-zod` copy | 4 classes | Types pass, through gen-cli |
| `gen-cli` copy | 13 files | Types pass, 93 tests pass, output `214f9d5b68f6` (6,598 files) unchanged |

### gen-md-docs and gen-md-types on the trial

`gen-md-docs/` and `gen-md-types/` at the worktree root. Commit `e3c154d61`
is the stock pair, unchanged: gen-md-docs 0.4.6 and gen-md-types 0.1.6 from
skmtc-generators `0d69914c`. Commits `b32d09e66` and `f7e4072d6` are the
port. The older copy (0.2.2, core 0.45) is in git at `78487f8b0`.

The "before" column is the stock pair on core 0.68.1, the core that this
branch started from. The run is `scripts/measure.ts` on the Cloudflare
document (27.5 MB), nine runs of each tree in turn, median.

| | Before | After |
| --- | --- | --- |
| Generation time | 2,247 ms | 2,353 ms (+4.7%) |
| Memory after the run (RSS) | 758 MB | 706 MB |
| Peak memory (RSS) | 803 MB | 752 MB |
| Heap that stays after a collection | 60 MB | 60 MB |
| gen-md-types: functions, mean, largest, branches | 105, 2.20, 15, 126 | 104, 2.01, 11, 105 |
| gen-md-docs: functions, mean, largest, branches | 170, 1.89, 13, 151 | 170, 1.78, 12, 132 |
| gen-md-docs functions over 10 | 3 | 2 |
| Files that import `@skmtc/lang-typescript` | 16 | 0 |
| Tests | 38 and 82 pass | 36 and 82 pass |

- Output: 4,125 files. 5 files differ, in 13 lines. Each is a summary with
  a space or a line break at its end (`"Get override codes
  (deprecated)\n"`), which this core trims in the parser. The stock output
  has a broken link line there.
- Time. The first reading was 2,342 ms and 2,517 ms (+7.5%). A CPU profile
  showed the cause in core's `List.toString()`, which asks each item
  `isNothing()` when it writes. Two changes in core took about 70 ms off: a
  property read in place of `'isNothing' in value`, and one loop in place
  of `filter` and `join`. What is left, from the profile: about 60 ms more
  in `List` than in the lang-typescript `List`, about 30 ms more in the
  parser and about 40 ms more in gen-md-types. The lang-typescript `List`
  drops `undefined` items one time, in its constructor. The core `List`
  cannot: an accumulator adds items to the array later.
- Memory. The 50 MB drop was not traced to a cause.
- The 758 MB is the RSS of the Deno process with an 8 GB heap limit. The
  figure to compare with other runs is the smallest V8 old space the run
  completes in (`scripts/heap.ts`): 400 MB after the port, and 384 MB with
  `onArtifact`.
- A fault in the first version of `scripts/heap.ts`: it read the document
  with `await` at module level, and the source text then stayed for the
  whole run (52 MB for Cloudflare). Each figure from that version is too
  large by that text: 456 MB and 440 MB after the port, 504 MB and 488 MB
  before it (not measured again), and 3,944 MB and 3,888 MB for Microsoft
  Graph. The parsed Cloudflare document is 27 MB, not 79 MB.
- Where the heap is, just before render: the parsed document 27 MB, core's
  parsed model about 47 MB, gen-md-types snippets 145 MB, core `dsl` 43 MB,
  gen-md-docs snippets 20 MB. The output is 26 MB of text.
- Why `onArtifact` saves only 16 MB. `OperationDocBase.toExportPath` is
  `({ options }) => options.documentPath`, and only `transform` gives that
  option. The file plan calls the static with no options, gets an error,
  and has no file for any of the 3,572 documents. It gives the 552 index
  pages early and every document at the end. `FilePlan.unanswered` counts
  these (10,649 here), and no code reads the count.
- Each document writes every type it refers to again. Microsoft Graph is
  874 MB of text in 18,629 files.

#### Three trials for memory, not committed (2026-12-08)

Each trial is a run with `onArtifact`. The figure is the smallest V8 old
space the run completes in. "Lazy" is the host side of `skmtc-rs`: the Rust
scan, the document read on demand, and the source kept compressed. It ran
on this core with no change. The scan's closures were not used, because
this core does not take them.

| | Cloudflare, JSON | Cloudflare, lazy | Graph, JSON | Graph, lazy |
|---|---|---|---|---|
| The generators as they are | 384 MB | 376 MB | about 3,800 MB | not run |
| Trial 1: an export path that the plan can ask for | 176 MB | 160 MB | 304 MB | 280 MB |
| Trial 1 and trial 2: type rows not kept | 120 MB | 104 MB | 272 MB | 248 MB |

Each run of a document gave the same files, byte for byte.

- **Trial 1.** `toExportPath` in `gen-md-docs/src/base.ts` as
  `options?.documentPath ?? toDocsExportPath(operation)`. Each document is
  then released after its operation. It is wrong for two operations with
  the same path (`-2.md`): the plan and the insert then give two paths. The
  82 tests pass.
- **Trial 2.** `toTypeRows` in `gen-md-types/src/snippets/TypeDefinition.ts`
  keeps the rows of each type for the whole run: 41 MB at the last file of
  Cloudflare. The trial builds the rows for each document.
- **Time, Cloudflare,** median of 5 runs, JSON and lazy: as they are 3.34 s
  and 4.26 s; trial 1, 3.19 s and 4.12 s; trials 1 and 2, 3.42 s and 4.23 s.
- **Time, Microsoft Graph,** one run each, JSON and lazy: as they are
  40.3 s and 40.1 s; trial 1, 36.9 s and 38.4 s; trials 1 and 2, 51.7 s and
  54.1 s.
- The lazy document saves 8 to 24 MB. It costs about 0.9 s on Cloudflare
  and 0 to 2.4 s on Microsoft Graph. During the scan the Wasm instance has
  30 MB (Cloudflare) and 45 MB (Graph) outside the V8 heap.
- **What holds the heap on Microsoft Graph after both trials.** The live
  heap is flat from the first file to the last: about 150 MB more than
  before the parse. Core has almost all of it: built schemas and refs
  (`parse` 30 MB, `oas` 33 MB), the run's tables (`context` 27 MB) and
  about 40 MB of maps and arrays. The two generators have about 12 MB. The
  models run first, and a built schema stays until the last operation that
  can read it.
- **The hub** does not run a large document whole. `deep-parts.ts` cuts it
  into parts of at most 8 MB of planned Markdown. Since 2026-12-06 a part
  under 2 MB tries a Dynamic Worker first, and the Container takes the
  others (skmtc-hub#4083). The hub measured that a loaded Worker stops at
  about 276 MiB of heap (skmtc-hub#4026). No trial was run on a part.
- The scripts are in the session's scratch folder and are not in the
  repository, because `lazyheap.ts` loads code of `skmtc-rs`.
- `?.trim()` went from 7 places. The parser gives each title, summary and
  description through `toProse`.
- `OperationDoc` reads `toEffectiveSecurity()` and `toEffectiveServers()`.
  Its constructor went from 13 to 8.
- `Enums` went. `TypeFacets` builds the enum group with `List.from` and
  `Group.from`.
- The lint rule `skmtc/no-undefined-maybe` gave 9 findings, all wrong: 6
  are a field with the name of a `Maybe` field on another class
  (`document.servers`, `info.title`), 3 are `??` after `?.` with `nothing`
  as the fallback. The rule is now silent on `??` after an optional chain.
- `cond ? new Part() : nothing` stays in 44 places in gen-md-docs. `map`
  replaces only a test of a `Maybe`.

### Results

| | Before | After |
| --- | --- | --- |
| gen-cli decision points | 307 | 297 |
| gen-zod decision points | 106 | 89 |
| gen-typescript decision points | 65 | 60 |
| `Nothing.is` in the three copies and `lang-typescript` | 16 | 0 |
| `from` methods in gen-cli | 5 | 3 |
| gen-cli generation of the Cloudflare document, median of 3 | 2,041 ms | 2,031 ms |
| Memory (RSS) of that run | 570 MB | 576 MB |

Part of the gen-zod drop comes from the new structure of its constraint
code (a `List` of three `map` results in place of `if` and `push`), and the
raw-value design can have that structure too.

### Costs that the trial found

1. **Core's tests.** They give plain values to the OAS classes and compare
   fields with plain values. Each such place needs `new Present(...)` or
   `.inner`. **Paid:** a script took the position of each compiler error,
   found the expression there with the TypeScript parser, and put
   `new Present(...)` around it. It fixed 1,433 of 1,445 errors. 12 type
   errors and 52 assertions that failed at run time were fixed by hand. The
   52 compare a field inside an array or with `null`, where the expected
   value has type `unknown` and the compiler reports nothing.
2. **Checks that compile and stop matching.** The compiler did not report
   these 9 places. A search found them.
   - `Array.isArray(enums)`: 5 (gen-zod 4, gen-typescript 1).
   - A ts-pattern arm `format: 'binary'`: 3 (gen-cli).
   - A field of type `unknown` that holds a `Maybe`, compared with
     `=== true`: 1 (gen-cli).
3. **Two types for a part that can be absent.** `map` gave `Maybe<Part>`. A
   condition that is not a `Maybe` (`binaryOutput ? new Part() : nothing`)
   gave `Part | Nothing`. **Solved:** a snippet is present by itself, so the
   two are one type, `Maybe<Part>`.
4. **A read as data needs an accessor.** gen-cli has 3 reads and 6 ts-pattern
   arms. **Solved in part:** the accessor is `inner`, which no generator uses
   for another thing. A ts-pattern arm with the old `{ value: ... }` is a
   compile error.
5. **`new Present(x)` where code makes a `Maybe` by hand.** 5 places in core
   source, 1 in gen-cli (`CommandAbout`, for a string).
6. **The skeleton of the generator skill is not ported.**
   `docs/skills/skmtc-generator/skeleton` has its own import map with a
   published core, so the workspace does not compile it.
   `MyLibString.toString()` reads `enums?.length`, which is always
   `undefined` on a `Present`. Port it when a core with `Present` is
   published.

### Decided (owner, 2026-12-08)

- The input of an OAS class stays `Maybe<T>`. A type `T | Maybe<T>` gives
  three ways to pass one value, and only test code gets a benefit.
- Cost 2 (checks that compile and stop matching) is a minor issue and does
  not stop the design. It stays in this list.
- The memory cost is acceptable. One run on the Cloudflare document makes
  about 137,000 `Present` objects (about 115,000 in the parse, 22,000 in
  gen-cli), and RSS goes from 570 MB to 576 MB. The measure script parses
  the document two times, so its count of 251,953 is too high.
- `Maybe` stays a type. A constant with the same name holds the function
  that makes a `Maybe`: `Maybe.fromUndefined(value)`. The free function
  `fromUndefined` is removed (174 calls in 48 files changed).
- A design is judged on three things: it is simple, most of all in a
  customer's generator; it is consistent and has no edge cases; it is fast
  and uses the least memory.

- The accessor of a `Present` is `inner`.
- A part counts as a `Maybe` by itself, with no `new Present(...)` around it.

### Open

- The version checks of `deno task verify-docs` fail, as they must before a
  release: `deno task bump core --minor`, `deno task bump lang-typescript
  --minor` and `deno task bump-plugin` are not run. A bump belongs to the
  release, which the owner has not decided.
- The other stock generators and the skeleton (cost 6) are not ported.
- `OasRef` gives `title` and `description` as `string | undefined`, and each
  other class gives a `Maybe<string>`. A `Maybe<string>` on `OasRef` too
  would remove `toProse` from generators.
- The time that `List.toString()` takes for `isNothing()` (see "gen-md-docs
  and gen-md-types on the trial").
- A lint rule for cost 2. `Array.isArray`, `typeof` and a ts-pattern arm on a
  `Maybe` are always wrong.
- `or` and `valueOr` compute the fallback before the call. No case in the
  three copies needed a fallback that is computed late.
