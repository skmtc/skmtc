# Composing output with Stringable

> Skmtc builds generated code by composing typed `Stringable` values
> through template-literal interpolation. It is not a templating
> system (no Mustache, Handlebars, EJS) and not raw string
> concatenation. Every DSL primitive — `TsDefinition`, `Identifier`,
> `Snippet`, `CustomValue`, `List` — implements
> `toString(): string`, and writing `${value}` inside a template
> literal triggers the chain recursively.

If you have built code generators before, the default expectation
is one of two shapes: external template files
(`render('foo.hbs', { name })`) or string concatenation
(`'export const ' + name + ' = '`). Skmtc works differently.
Generators write template literals that interpolate other DSL
values, and the values know how to render themselves. The
composition is type-checked, IDE-refactorable, and recursive.

This page explains how that composition works, what the
participating primitives are, and the patterns that fall out of
the design.

For *who runs and when* (`GenerateContext.toArtifacts` + Projection
instantiation), see
[how-generators-produce-output.md](how-generators-produce-output.md).
This page covers *how the output gets built once a generator is
running*.

## The one-line definition

A `Stringable` is anything with a `toString(): string` method. The
DSL's composition model is: build output by interpolating
`Stringable` values into template literals. Each interpolation
calls `toString()` on the value; the result is spliced into the
surrounding string. Values can themselves be template literals
holding more `Stringable`s, so the composition is recursive and
arbitrarily deep.

## The `Stringable` contract

```ts
// core/dsl/Stringable.ts
export type Stringable = {
  toString: () => string
}
```

That is the whole type. There is no interface ceremony, no
registry, no markers. Any object with a `toString` method
satisfies it — including plain strings (`'abc'.toString() === 'abc'`),
numbers, and JS built-ins. The minimal contract is what makes the
composition uniform: a Snippet, a Projection, a `List` of
Identifiers, and a raw string all behave the same way inside
`${...}`.

## The composition mechanism is template-literal interpolation

Template literals in JavaScript call `.toString()` on every
interpolated value. Skmtc's DSL leans on that:

```ts
// A typical Snippet's toString
override toString(): string {
  return `<${this.componentName} {...form.register('${this.fieldName}')}>
    ${this.children}
  </${this.componentName}>`
}
```

`${this.componentName}` interpolates a string. `${this.fieldName}`
interpolates a string. `${this.children}` interpolates whatever
`children` is — another Snippet, or a `List` of Snippets with the
separator `\n`. Each value's `toString()` runs at the moment of
interpolation. The result is one composed string.

The chain is recursive. A `Definition.toString()` interpolates
its `value` (which is another `Stringable`); that value's
`toString` may interpolate further Snippets, which interpolate
`Identifier` instances. The chain runs depth-first, leaf strings
at the bottom, fully composed string at the top.

### A concrete trace

`gen-typescript`'s `TsProjection` produces something like
`export type User = { id: string; name: string };`. The trace from
the top-level `File.toString()` call is roughly:

```
TsFile.toString()
└─ joins file.imports → "import { ... } from '...'"
└─ joins file.index.definitions, each calls TsDefinition.toString()
   TsDefinition.toString()         // lang-typescript/src/TsDefinition.ts
   ├─ toTsKeyword(this.identifier.type)  → "type"
   ├─ ${this.identifier.name}            → "User"
   └─ ${this.value}                      → Snippet.toString()
                                           └─ for each property: value.toString()
                                              (each is "id: string", "name: string", ...)
```

No template engine is involved. No string concatenation operator
either. The whole tree is reduced by JavaScript's own template
literal machinery.

## The participating primitives

Every DSL class implements `Stringable`. Below is the roster a
generator author works with most often, grouped by role.

### Roots and wrappers

| Class | `toString()` output | Source |
|---|---|---|
| `SnippetBase` | (abstract — subclasses override) | `core/dsl/SnippetBase.ts` |
| `Definition` | `export <const|type> <name> = <value>;` | `core/dsl/Definition.ts` |
| `CustomValue` | The wrapped string verbatim | `core/dsl/CustomValue.ts` |
| `Inserted.toName()` | The peer Projection's identifier name (string return; not a `toString`) | `core/dsl/Inserted.ts` |

`SnippetBase` is the abstract root for **Projections** (named,
file-scope artifacts wrapped in `Definition`) and **Snippets**
(anonymous, embedded fragments). Both implement their own
`toString()` to define how they render. `register()` is not on
`SnippetBase` — it lives on each language package's snippet base
(`TsSnippet` from `@skmtc/lang-typescript`), which both layers are
built on.

`TsDefinition` (from `@skmtc/lang-typescript`) is the file-scope
wrapper that produces `export const ... = ...;` or
`export type ... = ...;`. Its `toString()` maps the identifier's
`kind` to the declaration keyword (`toTsKeyword`) and interpolates
`this.identifier` and `this.value` — further `Stringable`s.

`CustomValue` is the escape hatch for an arbitrary fragment that
doesn't have a structured DSL representation
(`Required<UserBody>`, `keyof typeof Status`, etc.).

### Identifier and entity kinds

| Class | Role |
|---|---|
| `Identifier` | Neutral naming data: a name + opaque per-language `kind`. `toString()` returns the name. |

`Identifier` (`core/dsl/IdentifierBase.ts`) is created via the language
package's factory functions: `createVariable(name)` or
`createType(name)` from `@skmtc/lang-typescript`. The `kind` they
write (`'variable'` / `'type'`) travels with the identifier and is
what `TsDefinition.toString()` maps to `const` vs `type` in the
rendered declaration (`toTsKeyword`). It also controls whether
`register({ imports })` renders `import { X }` or
`import { type X }` under `verbatimModuleSyntax`.

### The `List` builder

There is one `List`, for every output language: `@skmtc/core/List`. It
holds items and the separator that goes between them:

```ts
import { List } from '@skmtc/core/List'

const names = new List(['a', 'b', 'c'])          // a, b, c
const lines = new List(['a', 'b', 'c'], '\n')    // a\nb\nc
const pair = new List(['id', 'string'], ': ')    // id: string
```

| Part | Role |
|---|---|
| `new List(items, separator = ', ')` | Joins the present items with the separator. |
| An item | A value, or a `Maybe` of it. Never `undefined` or `null`. |
| `List.from(values, toItem, separator = ', ')` | A `List` made from a `Maybe` of an array. Each value becomes an item through `toItem`. `nothing` gives an empty list. |
| `isNothing()` | True when no item is present. |

**A list writes no brackets.** The producer that owns the list writes
them in its template. The reader then sees the shape of the output in
one place:

```ts fragment
export class QueryKey extends TsSnippet {
  tags: List

  constructor({ context, tags }: QueryKeyArgs) {
    super({ context })
    this.tags = new List(tags.map(tag => toStringLiteral(tag)))
  }

  override toString(): string {
    return `[${this.tags}]`
  }
}
```

The same list can go in `{${this.fields}}`, `(${this.parameters})` or
`<${this.types}>`.

### `Nothing`, `Maybe` and `Group`

A `List` drops each item that is absent, with its separator. `Nothing` is
the value for absence. Import these names from their subpaths,
`@skmtc/core/Nothing` and `@skmtc/core/Group`, or from `@skmtc/core`.

| Export | Role |
|---|---|
| `Nothing`, `nothing` | A value that is absent. `nothing` is the shared instance. It renders `''`. |
| `Present<T>` | A value that is present. Its `inner` field holds the value. It renders the value. |
| `Maybe<T>` | `Present<T> \| Nothing`. Core gives each value that the document can leave out as a `Maybe`, and each [`setting`](../reference/glossary.md#setting) that the consumer can leave out. |
| `Maybe.fromUndefined(value)` | `nothing` for `undefined`. A `Present` for each other value: `null`, `''`, `0` and `false` are values. A value that is a `Maybe` already is the result as it is. |
| `toProse(text)` | A `Maybe<string>` from a text that can be `undefined`. It trims the text and gives `nothing` for blank text. Core applies it to each title, summary and description, also next to a `$ref`. Thus you need it only for a text of your own. |
| `Nothing.is(value)` | True when `value` is a `Nothing`. It also knows a `Nothing` from another copy of core in the same bundle, where `instanceof` fails. |
| `Group` | `Group.from(list, open, close)`. Writes the list between two brackets, such as `(` and `)`. Gives `nothing` for a list with no present item. Use it when an empty list must write no brackets. |

A `Present` and a `Nothing` have the same four methods. Thus you call them on
a `Maybe` and do not test which of the two you have:

| Method | On a `Present` | On a `Nothing` |
|---|---|---|
| `map(build)` | Calls `build` with the value and gives the result as a `Maybe`. | Gives `nothing`. Does not call `build`. |
| `or(fallback)` | Gives itself. | Gives `fallback`, which is a `Maybe`. |
| `valueOr(fallback)` | Gives the value. | Gives `fallback`, which is a plain value. |
| `valueOrElse(make)` | Gives the value. Does not call `make`. | Calls `make` and gives its result. |

Use `valueOrElse` when the fallback does work, such as a producer that
registers an import. `valueOr` makes its fallback each time, also when
nothing uses it.

```ts
import { Maybe, nothing } from '@skmtc/core'

const description = Maybe.fromUndefined<string>('A user\nMore text')
const summary: Maybe<string> = nothing

const firstLine = description.map(text => text.split('\n')[0])   // Present: 'A user'
const label = summary.or(firstLine)                              // Present: 'A user'
const text = summary.valueOr('No summary')                       // 'No summary'
```

`map` never puts a `Maybe` in a `Maybe`. When `build` gives a `Maybe`, `map`
gives that `Maybe` as it is. Thus `build` can also remove a value:

```ts
import { type Maybe, nothing, Present } from '@skmtc/core'

const maxLength: Maybe<number> = new Present(0)
const limit = maxLength.map(value => (value > 0 ? `max ${value}` : nothing))   // nothing
```

When `build` gives a snippet, `map` gives that snippet or `nothing`, because
a snippet is present by itself. A `List` takes each result as an item, and
its item type is the type of the snippets:

```ts fragment
const row = new List(
  [new Name({ context, name }), description.map(text => new DescriptionClause({ context, description: text }))],
  ' '
)   // List<Name | DescriptionClause>
```

To read the value of a `Present`, use `valueOr`, or narrow with `Nothing.is`
and read `inner`. To get only a yes or no, call `isNothing()`.

A `Present` and `nothing` are both objects, so an ordinary test compiles and
gives the wrong answer:

| Test | Result |
|---|---|
| `if (maybe)`, `Boolean(maybe)`, `maybe !== undefined` | Always true, also for `nothing` |
| `maybe ?? fallback` | Never gives `fallback` |
| `maybe === undefined`, `Array.isArray(maybe)`, `typeof maybe === 'string'` | Always false |

A `List` reads presence from each item's `isNothing()`. It never renders an
item to find out whether it is empty. A `List` with no present item is absent
itself, so a parent `List` drops it too:

```ts
import { List, nothing } from '@skmtc/core'

const dropped = `${new List(['a', nothing, 'b'])}`              // 'a, b'
const nested = `${new List(['a', new List([nothing]), 'b'])}`   // 'a, b'
const kept = `${new List(['a', '', 'b'])}`                      // 'a, , b': '' is a value
```

`List.from` and `Group` remove the two conditions that a list in optional
brackets needs. An enum shown in docs as ``(`a`, `b`)``, and as nothing when the
schema lists no values, is one expression:

```ts
import { Group, List, nothing, Present } from '@skmtc/core'

const enums = new Present(['a', 'b'])
const values = Group.from(List.from(enums, value => `\`${value}\``), '(', ')')   // '(`a`, `b`)'
const absent = Group.from(List.from(nothing, value => `${value}`), '(', ')')     // nothing
```

Build a part that exists only when its input is present with `map`. The
constructor takes the value itself, so it runs, and registers its imports,
only when the part exists:

```ts fragment
this.description = operation.description.map(text => new BodyOption({ context, text }))
```

The text around the value, such as a keyword or a comma, belongs in the
`toString()` of that part. Do not put a string of target code in a `Maybe`.
The parent then writes `${this.description}` and has no test.

A snippet is a `Maybe` of its own class, with no `Present` around it. `map`
gives the snippet that `build` constructs, so the field above is a
`Maybe<BodyOption>`. A condition of your own gives the same type:

```ts fragment
this.textOption = binaryOutput ? new TextOption({ context }) : nothing
```

### The Snippet roster

Snippets are anonymous classes that extend the language's snippet
base — `TsSnippet` from `@skmtc/lang-typescript`, which carries
`register` — and implement `toString()`. Stock generators ship
many of them — field renderers (`StringInput`, `SelectInput`,
`DatePickerInput`), parameter helpers (`PathParams`,
`ReactRouterPathParams`, `FunctionParameter`, `toPathTemplate`),
and per-format helpers.

A Snippet looks like:

```ts fragment
import { TsSnippet } from '@skmtc/lang-typescript'

export class StringInput extends TsSnippet {
  #fieldName: string

  constructor({ context, destinationPath, fieldName }: Args) {
    super({ context })
    this.#fieldName = fieldName
    this.register({
      destinationPath,
      imports: { '@/components/Input': ['Input'] }
    })
  }

  override toString(): string {
    return `<Input {...form.register('${this.#fieldName}')} />`
  }
}
```

State is captured in the constructor; imports get registered up
front (a side-effect on the file's import map); `toString()`
produces the inline JSX fragment. Parent code splices it via
`${stringInput}` in its own template.

## `toString()` must be pure

`Definition.toString()` is called multiple times — at least once
for the final serialization, plus during preview and integrity
hooks. Snippets composed inside it are interpolated each call.

This means **`toString()` must be referentially transparent**:

- Don't mutate `this` inside `toString()`. Two calls would produce
  different strings, and the integrity check sees the discrepancy.
- Don't read from anything that changes during the run
  (`Date.now()`, mutable module state, etc.).
- Don't trigger side effects (calling `register()` from inside
  `toString()` registers the same thing repeatedly; the dedup
  saves you, but the call is wasted work — and any non-idempotent
  side effect would silently misbehave).

The right pattern is to set state in the constructor and let
`toString()` read it. If you find yourself wanting to compute
something lazily, store the cached result on `this`. The
constructor is where side effects belong; `toString()` is the
projection.

## `exportPath` vs `destinationPath`

Two path strings appear constantly in generator code, and they
mean different things:

- **`exportPath`** is where a Projection's `Definition` *lives* —
  the file the `export const X = ...` is written into. Determined
  by the Projection's static `toExportPath`. Only Projections
  have an `exportPath`; it's a pure function of
  `(operation, enrichments, variant, options)`.
- **`destinationPath`** is the file *currently being registered
  into*. Determined by the caller. Whatever Snippet, Projection,
  or `register` call is happening "right now" passes
  `destinationPath` to say "the side effect lands here."

Both have the type `WorkspacePath`, a branded string. A generator gets one
only from `toWorkspacePath`, which the engine passes to `toExportPath`.
TypeScript refuses a plain string in its place.

Same file: when a Projection is registering its own
`Definition`, `destinationPath` equals `this.settings.exportPath`.
Different file: when a parent file (a form) references a
Projection living elsewhere (a model), `destinationPath` is the
parent's path, and the Driver registers an import linking the
parent to the Projection's `exportPath`.

Snippets have **no** `exportPath` — they are embedded into a
parent, not exported at file scope. They receive
`destinationPath` from the parent as a constructor argument and
register their own imports against it.

## Composition vs the import channel

The composition model handles file *bodies* — declarations and
the snippets inside them. It does **not** handle imports. Imports
travel through a separate channel: the language package's
`register(context, { imports, destinationPath })`, or `this.register`
in a projection or a snippet.

Why the split:

- Imports need **deduplication**. Two snippets in the same file
  that both register `{ zod: ['z'] }` should produce one import
  line. The file's `imports: Map<module, Set<name>>` dedups on
  registration.
- Imports need to **render in the file header**, not inline. A
  template literal that contains `import { z } from 'zod'` lands
  in the file body at whatever position the snippet was spliced.
  The header is built separately from `File.imports`.
- Imports need to know **entity kinds** for `verbatimModuleSyntax`.
  The identifier's `kind` propagates into the import form (the
  Driver's `TsImport.fromIdentifier`, or an explicit
  `{ name, type: 'type' }` tag), so `import { type Foo }` renders
  correctly for type-only identifiers.

So the rule of thumb is: **anything inside the file's body
composes through template literals; anything at the file header
goes through `register({ imports })`.**

This is why a Snippet's constructor typically calls `register`
for its dependencies — registering imports is a side effect that
must run before serialization, and the constructor is where side
effects live.

## A worked composition

A simplified `ShadcnForm` snippet that composes Inputs into a
`form.handleSubmit` block:

```ts
class ShadcnForm extends TsSnippet {
  #fields: List<SnippetBase>
  #submitFn: string

  constructor({ context, destinationPath, operation, properties }: Args) {
    super({ context })

    // Field snippets register their own imports
    this.#fields = new List(
      properties.map(prop => toFieldSnippet({ context, destinationPath, prop })),
      '\n'
    )

    // Cross-generator coordination: pull the mutation hook's name
    this.#submitFn = context.insert({
      projection: TanstackQuery,
      operation,
      destinationPath
    }).toName()

    // Register the form library imports
    this.register({
      destinationPath,
      imports: {
        'react-hook-form': ['useForm'],
        '@/components/ui/button': ['Button'],
        '@/components/ui/form': ['Form'],
      }
    })
  }

  override toString(): string {
    return `
      const form = useForm()
      const { mutate } = ${this.#submitFn}()
      return (
        <Form onSubmit={form.handleSubmit(mutate)}>
          ${this.#fields}
          <Button type="submit">Submit</Button>
        </Form>
      )
    `
  }
}
```

Notice what is doing what:

- **Composition** builds the JSX body. `${this.#fields}` interpolates a
  `List<SnippetBase>` whose `toString()` joins each field's
  rendered JSX with newlines. `${this.#submitFn}` interpolates the
  name of the mutation hook.
- **Registration** wires up the imports. The form library imports
  are registered during construction. Each field snippet
  registers its own component imports during *its* construction.
  None of those `import { ... }` lines appear in this template.
- **Coordination** runs through `insert`. `.toName()` gives the name of
  the peer, and the template uses it. The `insert` call also
  constructs and registers the peer's `Definition`.

## Common patterns

### Conditional inclusion

An item that can be absent is a `Maybe`. The list drops it when it is
`nothing`:

```ts fragment
this.options = new List([
  alwaysIncluded,
  someCondition ? conditionalValue : nothing,
  Maybe.fromUndefined(optional)
])
```

The template writes the brackets, and an empty list gives `{}`. When an
empty list must write nothing at all, use `Group`:

```ts fragment
this.options = Group.from(new List([a, b, c]), '{ ', ' }')
```

### Object literals and other pairs

A pair is a `List` of two items with the separator `': '`. An object
literal is a list of pairs, in the braces of the template:

```ts fragment
export class RequestConfig extends TsSnippet {
  entries: List<List>

  constructor({ context, method, body }: RequestConfigArgs) {
    super({ context })

    this.entries = new List([
      new List(['method', toStringLiteral(method)], ': '),
      body.map(value => new List(['body', value], ': '))
    ])
  }

  override toString(): string {
    return `{${this.entries}}`   // {method: 'POST', body: <body>}
  }
}
```

`body` is a `Maybe`. When it is `nothing`, the object has no `body` key.

### One item for each property

Map the entries of the record to items:

```ts fragment
this.validators = new List(
  Object.entries(schema.properties).map(
    ([key, property]) => new PropertyValidator({ context, destinationPath, key, property })
  ),
  ',\n'
)
```

Each item is a Snippet, so it registers the imports that it needs.

### Composing into a definition

A projection holds the Snippet, and its `toString()` writes it:

```ts fragment
class RequestConfigProjection extends RequestConfigBase {
  config: RequestConfig

  constructor({ context, operation, settings }: OasOperationProjectionConstructorArgs) {
    super({ context, operation, settings })

    this.config = new RequestConfig({
      context,
      method: operation.method,
      body: operation
        .toRequestBodySchema()
        .map(ref => this.insert({ projection: TsProjection, ref }).toName())
    })
  }

  override toString(): string {
    return `${this.config}`
  }
}

context.insert({ projection: RequestConfigProjection, operation })
```

`insert` puts the projection in a `TsDefinition`. The `toString()` of that
definition writes the projection, which writes `RequestConfig` and its `List`.

### Composing a Snippet into another Snippet

A parent Snippet just interpolates the child:

```ts
return `<Form>
  ${this.#fields}     // List<SnippetBase>
  ${this.#footer}     // FooterSnippet
</Form>`
```

The parent doesn't call `.toString()` explicitly — the template
literal does that automatically.

## Common questions

### Why not use Mustache / Handlebars / EJS?

Three reasons:

1. **Type safety.** A template literal is checked by the TS
   compiler. `${this.identifier}` only compiles if `identifier`
   is in scope and has a `toString` method (which it does — every
   object does). External templates are opaque to the type
   system.
2. **IDE refactoring.** Renaming `identifier` to `name` updates
   every template-literal interpolation across the codebase.
   External templates would need separate find-and-replace.
3. **No build step.** A `.hbs` file is a separate artifact that
   needs loading, parsing, and caching. Template literals are
   just JavaScript syntax.

### Why doesn't `register` produce strings?

`register` is for *file map* updates — adding a `Definition` to
the file's Index, an import to `File.imports`, a re-export.
None of those are strings at registration time; they are
structured entries in maps. Serialization to strings happens at
Render time, when `File.toString()` joins them.

Composition handles the *contents of a Definition's value* — the
right-hand side of `export const X = ...`. That part is a string.
The split keeps file-structure concerns (deduplication,
ordering, import grouping) separate from value-composition
concerns.

### What if I need to interpolate a number?

Numbers have a built-in `toString()`. Interpolate them directly:
`${count}` interpolates `count.toString()`. No conversion needed.

For formatted numbers (locale-aware decimals, etc.), the
codebase has `formatNumber` in `core/helpers/formatNumber.ts`.

### Can I use array `.join()` instead of `List`?

Use `List`. `[a, b, c].join(', ')` makes a string at once, so its items
are no longer producers. A `List` keeps the items until the render, and
it drops an absent item together with its separator. A `join` writes an
extra comma for an item that renders `''`.

### What happens if I pass a non-`Stringable` to `${...}`?

JavaScript calls `.toString()` on it. Every JS value has a
`toString` (either from `Object.prototype` or its own
implementation). So the type system never blocks the
interpolation — but you'll get `[object Object]` for plain
objects that haven't overridden `toString`. The result is
visible in the output immediately; this is a noisy failure mode,
not a silent one.

### Is `Stringable` a class or an interface?

Neither in the TypeScript sense — it's a structural type alias.
You don't `implements Stringable`; you just have a `toString`
method. This is duck typing at the type level. The structural
match lets primitives, DSL classes, and any third-party value
participate without ceremony.

## Further reading

- [How generators produce output](how-generators-produce-output.md)
  — `GenerateContext.toArtifacts`, `register`, `insert`; *who runs and
  when* (this page covers *how output composes*)
- [Files, deduplication, and integrity](files-and-dedup.md) —
  what `register({ imports })` and `register({ definitions })`
  actually mutate, and the dedup rules that govern repeated
  writes
- [Projections and Snippets](projections-and-snippets.md) — the
  two specializations of `SnippetBase` and when to use each
- [Cross-generator coordination](cross-generator-coordination.md)
  — how `Inserted.toName()` gives you a peer's identifier name
  for interpolation
- [API: SnippetBase](../reference/api/dsl-snippet-base.md) — the
  abstract root class
- [API: Definition](../reference/api/dsl-definition.md) — the
  file-scope wrapper
- [API: Identifier](../reference/api/dsl-identifier.md) — the
  name + entity-type primitive
- [API: Import](../reference/api/dsl-import.md) — the import
  channel (registered, not composed)
