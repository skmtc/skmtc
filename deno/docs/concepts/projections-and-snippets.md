# Projections and Snippets

> The DSL's two-level model: named exportable artifacts (Projections) and
> anonymous embedded fragments (Snippets). Both descend from `SnippetBase`. The
> distinguishing question is whether the unit of output needs a name at file
> scope.

A Projection produces an `export const X = …` declaration. A Snippet produces a
fragment that gets spliced into a Projection's body via template-literal
interpolation. The split makes file-scope identity a deliberate choice, not a
default.

## The one-line distinction

A Projection has a name and a file. A Snippet has neither.

Projections produce `export const NAME = VALUE;` (or `export type NAME = …;`)
declarations. They're addressable, importable, and participate in
cross-generator coordination through the `(name, exportPath)` cache. Snippets
produce JSX elements, function bodies, type fragments, or any other
stringifiable value that gets _embedded into_ a Projection.

## Why two levels?

The split maps onto JSX components vs JSX expressions. Top-level React
components have names, get imported by other modules, and exist in their own
files. JSX expressions (`<Button onClick={...} />`) are anonymous and embedded
in their parent's rendering. Skmtc's DSL makes the same cut.

The alternative — a single "unit" abstraction — would force every snippet to
have a name and a path, even ones that exist only as an inline `<StringField />`
JSX element. That's overhead with no benefit to the cross-generator coordination
story (which only needs file-scope items in its cache). The two-level split
keeps the cache small and the authoring ergonomics natural.

## Projections

The full-citizen class for unit-of-output:

- Extends a projection base *built by a factory*. The language veneer's
  factory returns the class the generator subclasses:
  `toTsModelProjectionBase(config)` or `toTsOasOperationProjectionBase(config)`
  (from `@skmtc/lang-typescript`). Core's underlying factories
  (`toModelProjectionBase(base, config)` and siblings) do the assembly.
- Has a class-level `id` (the generator package name)
- Has static methods on the class: `toIdentifierName`, `toIdentifierType`,
  `toExportPath`. It has no enrichment schema. Core parses the enrichments with
  the schema of the generator's entry, and the Projection gets the result
- Has instance properties: `settings: ContentSettings` (= identifier +
  exportPath + enrichments), plus `context` and `generatorKey`
- Has the instance method `insert`, when its base is for a model, an operation or
  a webhook. It has the forms of `context.insert`, and always uses the file of
  the projection (`this.settings.exportPath`). The other two bases
  [are different](#the-projection-base-factories)

Drivers wrap a Projection's output value in a `Definition`, which produces the
`export const NAME = VALUE;` statement. The Projection's `toString()` produces
just the VALUE; the wrapping is automatic.

### Examples in stock generators

- `ZodProjection` (`gen-zod`) — produces
  `export const userBody = z.object({...})`
- `TsProjection` (`gen-typescript`) — produces `export type UserBody = { ... }`
- `ShadcnForm` (`gen-shadcn-form`) — produces
  `export const CreateUserForm = (props) => ...`
- `TanstackQuery` (`gen-tanstack-query-fetch-zod`) — produces
  `export const useCreateUser = (args) => ...`

Each is a class that extends an operation or model projection base. Each has the
static `toIdentifierName` / `toExportPath` pair that makes it addressable in the
cache.

### The Entry, the bases and the Projections of a generator

A generator has one Entry, which represents it to core. It can have
many projection bases, and many Projections can extend one base.

| Generator | Entry | Bases and Projections |
| --- | --- | --- |
| `gen-kotlin-spring` | Its default export | Eight bases, with one Projection on each: three for operations, three Indexes and two with params. `SpringControllerMethod` is a method in the controller of its tag. `SpringControllerClass` is that controller, an Index |
| `gen-shadcn-select` | `ShadcnSelectApiEntry` | One base, `ShadcnSelectApiBase`, with three Projections: `ShadcnSelectInput`, `ShadcnSelectField` and `PathParams` |

A name does not show if a class is an Entry. `TopEntry` in `gen-md-docs` is
a Projection: it is an entry on a contents page.

The `id` of each base is the `id` of the Entry. A base for a model, an
operation or a webhook also has the `type` of the Entry. In the two examples,
the Entry and these bases are for operations. A base with params, such as an
Index, has no subject, so a generator of each type can have one.

A generator that needs models inserts them from a model generator, such as
`gen-zod`. Core refuses a Projection for a different kind of subject from the
Entry of its generator. This is because an Entry knows where to
find the enrichments of its own kind of subject only. See
[enrichments](enrichments.md#from-the-config-to-a-projection).

### The projection-base factories

| Factory (lang veneer)              | Source unit                           | When                                             |
| ---------------------------------- | ------------------------------------- | ------------------------------------------------ |
| `toTsModelProjectionBase`          | An OAS schema component (a `refName`) | Generators that produce one file per type/schema |
| `toTsOasOperationProjectionBase`   | An OAS operation (path + method)      | Generators that produce one file per endpoint    |
| `toTsWebhookProjectionBase`        | An OpenAPI webhook (name + method)    | Generators that produce one file per webhook     |
| `toTsParamsProjectionBase`         | Params that the caller gives          | A definition that is for no subject              |
| `toTsIndexBase`                    | Params that the caller gives          | A definition that holds other definitions        |

Each factory takes the generator's config (`id`, `toIdentifierName`,
`toIdentifierType`, `toExportPath`, …) and returns the
class to extend — there is no subclassable `ModelProjectionBase` class to
import.

`toExportPath` receives `toWorkspacePath`, and returns the `WorkspacePath` that
it gives: `toWorkspacePath('@/models/user.ts')`. The option `{ suffix: false }`
keeps a fixed file name, such as `mod.rs`.

A projection class can extend its base and override a static: `toExportPath`,
`toIdentifierName` or `toIdentifierType`. Thus a second Projection on one base
can have a name and a file of its own.

The model, operation and webhook bases have `this.insert(...)`. It is
`context.insert` for the file of the projection, so you do not pass
`destinationPath`. The other two bases are different:

- A base from `toTsParamsProjectionBase` has no `insert`. Call
  `this.context.insert` with `destinationPath: this.settings.exportPath`.
- The `insert` of an Index puts the definition into the Index. To use a peer
  that is not a member, call `this.context.insert` in the same way.

### An Index and its members

An Index is a Projection that holds definitions, each under its identifier. An
example is the service of an SDK with one method for each operation. The Index
is only a container. It has no rule for what it accepts, and it knows nothing
about operations or models.

- An Index base comes from `toIndexBase<Member, Params>` in core, through the
  factory of the language: `toTsIndexBase`, `toGoIndexBase`.
- `Member` is the type of the values that the Index holds. `Params` says which
  Index it is, such as the tag of a service.
- A member has a normal projection base. A base with no `toExportPath` has no
  file, so its definition is only in the Index. A base with `toExportPath` has a
  file of its own. The Index then holds the definition, and its file imports it.

The entry connects the two. It inserts the Index, and then inserts the member
into it:

```ts fragment
context
  .insert({ projection: Service, params: toServiceParams(operation) })
  .toValue()
  .insert({ projection: ServiceMethod, operation, variant })
```

## Snippets

The anonymous fragment class:

- Extends the language's snippet base directly (`TsSnippet` from
  `@skmtc/lang-typescript`, which carries `register`) — or core's language-blind
  `SnippetBase` when it never registers anything
- No required static methods
- No `settings` property
- Receives constructor arguments like `destinationPath` from the parent that
  will embed it
- Embedded into a parent via `${this.snippet}` template-literal interpolation
- The parent calls `toString()` on the snippet implicitly via the template
  literal

### Examples in stock generators

- `FormFields` (`gen-shadcn-form`) — a list of field renderings inside a form
- `StringInput`, `SelectInput`, `CheckboxInput`, etc. — individual JSX field
  elements
- `CustomValue` — escape hatch wrapping arbitrary TS fragments that don't fit
  the OAS-derived schema model
- `Identifier` — a name with entity-type tracking (technically a Snippet, though
  rarely thought of that way)
- `Definition` — yes, even Definition is technically a Snippet (see below)

## How Definition bridges them

`Definition` extends `SnippetBase` but plays a special bridging role: it's the
wrapper that makes a Projection's value exportable.

```
Projection.toString()
       ↓ produces VALUE (e.g., "z.object({...})")
Definition.toString()
       ↓ produces "export const NAME = VALUE;\n"
File.toString()
       ↓ produces the complete file with imports + definitions
```

So `Definition` is the bridge between "unit of output" (Projection) and
"rendered TypeScript declaration." It's a Snippet in the sense that it extends
`SnippetBase`, but its role is specifically projection-wrapping. You rarely
construct one directly — Drivers do.

## The composition model

JavaScript template literals call `String()` on interpolated values, which falls
back to `.toString()`. Every `SnippetBase` descendant implements `toString()`,
so they compose naturally:

```ts
class CreateUserForm extends ShadcnFormBase {
  fields: FormFields; // ← a Snippet
  clientName: string;

  constructor(args) {
    super(args);
    this.fields = new FormFields(args);
    this.clientName = this.insert({
      projection: TanstackQuery,
      operation: args.operation,
    }).toName();
  }

  override toString() {
    return `(props: CreateUserFormProps) => {
      const form = useForm({...})
      const mutator = ${this.clientName}()
      return (
        <Form {...form}>
          <form onSubmit={...}>
            ${this.fields}        // ← Snippet's toString() embedded here
            <Button>Submit</Button>
          </form>
        </Form>
      )
    }`;
  }
}
```

The interpolation pattern is the entire composition mechanism. No registry, no
slot system, no callback API. Anything that has a `toString()` (which is
everything that extends `SnippetBase`) can be embedded.

## When to use which

- **Other generators might reference it by name** → Projection
- **It needs a file-scope export (`export const X = ...`)** → Projection
- **It's a fragment inside another generator's output** → Snippet
- **Unsure** → Probably Snippet. Promote to Projection only when cross-file
  identity is needed.

The cost asymmetry: turning a Snippet into a Projection later is simple
(subclass a base, add static methods). Turning a Projection into a Snippet is
also simple but removes it from the cross-generator coordination cache. Default
to Snippet unless you have a reason.

## Choosing the right primitive — mechanical traps to avoid

Three shapes that look reasonable but break the framework's invariants in
specific ways. Each has the same root: reaching for an ad-hoc construction when
a Projection or `SnippetBase` descendant fits.

### File-scope export via a Snippet + `defineAndRegister`

```ts
// ❌ A supplemental file-scope type, registered as a sibling Definition
// in the parent's exportPath, wrapping a Snippet instead of a Projection
class FormValuesSnippet extends SnippetBase {
  override toString() {
    return `{ firstName: string; email: string }`;
  }
}

defineAndRegister(context, {
  identifier: createType(`${name}Values`),
  value: new FormValuesSnippet({ context }),
  destinationPath: settings.exportPath,
});
```

This _does_ land an `export type CreateCustomerFormValues = {...}` line in the
File. It also fails on three framework guarantees:

| Guarantee                                                                          | Why it fails                                                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Cache-key identity is `(Producer.toIdentifierName(op), Producer.toExportPath(op))`** | A Snippet has no static `toIdentifierName` / `toExportPath`. The Definition is keyed by whatever name string the caller built. `context.findDefinition({ name, exportPath })` works only for callers who know the exact name string — there's no Producer class to drive the lookup. |
| **`insert({ projection: Producer, operation })` requires a Projection class**      | There is no class to pass. The Definition is unreachable through the operation-reference protocol; future generators that want this same type must re-derive the name string at their own call site.                                                                             |
| **Rename safety**                                                                  | The identifier name lives at the caller (`${name}Values`). Renaming the convention means editing every caller plus every consumer reading by that name. A Projection's `toIdentifierName` is one site.                                                                               |

Fix: extend the appropriate projection base.
`class FormValuesType
extends MyFormBase { static override toIdentifierName(...) {...} override
toString() {...} }`,
then `insert({ projection: FormValuesType, operation })`. The mechanics now match the rest of
cross-generator composition.

A definition that is for no single operation or model, and that many subjects
use, is a projection with params (`toTsParamsProjectionBase`). Call
`insert({ projection, params })` from each subject. The first insert builds the
definition, and each later insert finds it.

### Ad-hoc `{ toString: () => '…' }` returned from a helper function

```ts
// ❌ A helper that returns a duck-typed Stringable
const renderRow = (cols: number, inner: string) => ({
  toString: () =>
    `<div className="grid gap-4 sm:grid-cols-${cols}">${inner}</div>`,
});
```

This satisfies `Stringable` structurally and renders correctly when
interpolated. It also lacks every framework affordance a real Snippet provides:

| Affordance                                                                    | Why it fails                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`context` access (and therefore `register({ imports, destinationPath })`)** | The object has no `context`. If the markup ever needs to import a peer component (a UI library `<Row>`, a hand-written helper), the import has to bubble up to whichever caller has `context` — coupling the caller to the helper's internals.         |
| **`generatorKey`**                                                            | The integrity machinery (`affirmDefinition`, `findDefinition`'s mismatch detection) operates on values carrying a `generatorKey`. The duck-typed object has none, so it's invisible to the integrity layer if it ever ends up wrapped in a Definition. |
| **`instanceof SnippetBase`**                                                  | Generic code that operates on "SnippetBase or its descendants" can't treat the duck-typed object as a member of the family.                                                                                                                            |

Fix: a real snippet — extend the language's snippet base (`TsSnippet` from
`@skmtc/lang-typescript`, which carries `register`) with its `register` calls
in the constructor.

```ts fragment
import { TsSnippet } from "@skmtc/lang-typescript";

class FormRow extends TsSnippet {
  constructor({ context, cols, inner, destinationPath }) {
    super({ context });
    this.cols = cols;
    this.inner = inner;
    // any imports the markup needs go here
  }
  override toString() {
    return `<div className="grid gap-4 sm:grid-cols-${this.cols}">${this.inner}</div>`;
  }
}
```

Same line count once the class is written; every framework guarantee restored.

### Snippet over-parameterized with sole-caller hardcoded values

This one is _not_ about the Projection-vs-Snippet choice — the Snippet is the
right primitive, but its constructor signature is wider than necessary:

```ts
// ❌ Five constructor args; four are hardcoded by the sole caller
class FormFooter extends SnippetBase {
  constructor({
    context, destinationPath,
    formIdVar,        // always 'formId'
    isSavingVar,      // always 'isSaving'
    cancelHandlerExpr,// always 'props.onCancel'
    submitLabelExpr   // genuinely varies
  }) { ... }
}
```

Mechanically: every parameter that all callers pass identically still gets typed
in the signature, passed at every call site, closed over by the constructor, and
read by `toString()`. The cost is in the type surface and the call-site
verbosity — not in framework invariants.

Diagnostic question per parameter: _would a hypothetical second caller pass a
different value here?_ If no → inline the value in the Snippet, remove the
parameter.

This is adjacent to the two anti-patterns above (each is about reaching for the
wrong shape) but the failure mode is API-design debt, not framework breakage.
Listed here because the same triage question — "is this the right shape?" —
catches all three.

## Snippets need destinationPath passed in

Because Snippets don't have their own `exportPath`, they can't register imports
against their own file — they need to know where their parent is going to land.
The convention: the parent passes `destinationPath` as a constructor argument.

```ts fragment
import { TsSnippet } from "@skmtc/lang-typescript";

class StringInput extends TsSnippet {
  constructor({ context, name, destinationPath }) {
    super({ context });
    this.name = name;

    // Register against the parent's destination file
    this.register({
      imports: { "@/components/fields/string-field": ["StringField"] },
      destinationPath,
    });
  }

  override toString() {
    return `<StringField name="${this.name}" />`;
  }
}
```

The parent Projection has its own `exportPath` from `this.settings.exportPath`,
so it doesn't need this dance. Snippets nested inside a Projection (or another
Snippet) follow the chain — each parent passes `destinationPath` down to its
children.

This is the "side-effect on context with explicit destination" pattern: Snippets
register their imports immediately during construction, before the parent's
`toString()` even runs. By the time `File.toString()` assembles the final
output, all imports across all nested Snippets have already accumulated in the
file's import map.

## Common questions

### Can a Snippet reach other generators?

Yes. A Snippet has no `insert` of its own, so it calls
`context.insert({ projection, ref, destinationPath })`. It passes the
`destinationPath` that its parent gave it. The returned `Inserted` gives the
name of the peer, as in a Projection.

That said: most cross-generator coordination _happens_ in Projection
constructors, where `this.insert` knows the file.
Snippets that compose generators are unusual but not forbidden.

### Why isn't `register` on Projections only?

`register` lives on the language's snippet base — `TsSnippet` in
`@skmtc/lang-typescript` — because both layers need it and both are built on
that base: Snippets register imports for themselves (against the parent's
file), and Projections (whose bases are built on `TsSnippet` by the veneer
factories) register imports and definitions for their target file. Core's
`SnippetBase` is language-blind and has **no** `register` — register
ergonomics are typed by each language's concise vocabulary, which core can't
name. The same primitive serves both layers — only `destinationPath` differs.

### Is `Definition` really a Snippet?

By inheritance, yes. By role, no — it's a bridging wrapper that Drivers create
automatically. The fact that `Definition extends
SnippetBase` is more of a
technical detail than a conceptual claim. In practice, you compose Projections
(which become Definitions via Drivers) with anonymous Snippets, and you never
touch `Definition` directly.

### Can I have multiple Projections in one file?

Yes. Each Projection has its own `Definition`; the file holds a
definitions map keyed by the identifier's declaration slot. Multiple
Projections targeting the same `exportPath` add their entries to the same
file's Index. The file's `toString()` joins them with blank lines.

### What if I want a named export but not a full Projection?

Use `register({ definitions: [new TsDefinition({...})] })` directly. This is the
escape hatch — you produce a Definition without going through a Projection base.
The trade-off: no cross-generator coordination (no cache, no integrity check)
for that definition.

Useful when producing boilerplate that doesn't need to be addressable from other
generators (e.g., a constants table, a default-values object).

### Can a Snippet contain another Snippet?

Yes — composition is unlimited depth. A `FormFields` snippet contains multiple
`StringInput` / `SelectInput` snippets. Each child Snippet embeds itself via
`${this.fields}` in the parent's `toString()`. Imports propagate up via shared
`destinationPath`; the file's import map accumulates contributions from every
nested snippet.

## Further reading

- [How generators produce output](how-generators-produce-output.md) — who
  instantiates Projections and when; the pull-based model
- [Composing output with Stringable](stringable-composition.md) — how Projection
  and Snippet `toString()` methods compose into rendered output
- [Cross-generator coordination](cross-generator-coordination.md) — how
  Projections find each other
- [The three phases](the-three-phases.md) — where Projections and Snippets fit
  in Parse / Generate / Render
- [API reference: projection-bases](../reference/api/projection-bases.md)
- [API reference: dsl-snippet-base](../reference/api/dsl-snippet-base.md)
- [API reference: dsl-definition](../reference/api/dsl-definition.md)
- [Anatomy of a generator](../authoring/anatomy-of-a-generator.md) — the
  authoring orientation
