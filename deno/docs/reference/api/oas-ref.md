# OasRef

> The class representing an OpenAPI `$ref`. Lazy resolution against a
> mutable parsed document; type-integrity checked at resolve time; a
> loop of `$ref`s names nothing.

## Source

`skmtc/deno/core/oas/ref/Ref.ts`

## Class signature

```ts
class OasRef<T extends OasRefData['refType']> {
  oasType: 'ref'
  type: 'ref'

  constructor(fields: RefFields<T>, document: SkmtcParsedDocument)

  // Methods
  isRef(): this is OasRef<T>
  resolve(): ResolvedRef<T>
  resolveOnce(): OasRef<T> | ResolvedRef<T>
  toLoop(): OasRef<T>[] | undefined
  toJSON(): OpenAPIV3.ReferenceObject

  // Fields and getters
  $ref: string
  refName: RefName
  refPath: string
  refType: OasRefData['refType']
  get origin(): RefOrigin   // 'document' | 'structure' | 'root'
  get form(): Maybe<SchemaForm>   // { source, side } for a request form or a response form
  get document(): SkmtcParsedDocument
}
```

## Type parameter

`T extends OasRefData['refType']` — the *expected* category of the
ref target. One of:

- `'schema'` (most common)
- `'requestBody'`
- `'parameter'`
- `'response'`
- `'example'`
- `'header'`
- `'securityScheme'`

Different `refType`s are distinct types. A function declaring
`OasRef<'schema'>` won't accept `OasRef<'parameter'>` at compile
time.

## Constructor

```ts
new OasRef(
  { refType, $ref }: RefFields<T>,
  document: SkmtcParsedDocument
)
```

Constructed during parse by `toRefV31`. The `document` argument is
the **in-progress parsed document**, held by reference. Mutations to
the document after construction are visible through this reference —
this is what makes lazy resolution work for forward `$ref`s.

You should not need to construct `OasRef` directly outside the parse
layer.

## Properties

### `oasType: 'ref'`

The runtime tag. Lets discriminated-union narrowing distinguish
`OasRef` from `OasObject`, `OasParameter`, etc. — all of which have
their own `oasType` literal.

### `type: 'ref'`

Duplicate of `oasType`. Kept for compatibility with the
`OasSchema` union (which uses `type` as its discriminator).

### `refType`, `$ref`, `refName`, `refPath`

The ref data, as fields. `refType` is the kind of component that the
reference points to. `$ref` is the reference as written. `refName` is
its last segment, and `refPath` is the pointer before it.

### Keywords next to the reference (getters)

These getters give the keywords next to the reference (see
`SiblingKeywords`). Examples are `nullable`, `readOnly`, `description`,
`format`, `minLength`, `properties` and `required`. You cannot set
them. An absent keyword reads as it does on a schema:

- A text or a value, such as `description`, `format`, `minLength` or
  `default`, is a [`Maybe`](../glossary.md#maybe). It is `nothing` when
  the keyword is absent.
- `nullable`, `readOnly` and `writeOnly` are plain booleans, and are
  `false` when the keyword is absent. `'nullable' in ref` is always true.
  They say nothing about the target, which can still be nullable.
  `isReadOnly()` and `isWriteOnly()` also read the target.
- `deprecated`, `uniqueItems`, `exclusiveMinimum` and `exclusiveMaximum`
  have three states. `undefined` keeps the value of the target, and
  `false` replaces it.
- `properties`, `required` and `extensionFields` are always a collection.
  The collection is empty when the keyword is absent.
- `additionalProperties` is a `Maybe` of a schema or a ref, as
  [on an object](./oas-schema-variants.md#the-field-additionalproperties).
  `false` reads as `nothing`. `siblings.additionalProperties` keeps the
  keyword as written, because `false` replaces the value of the target.

The getters read the read-only
`siblings` field. It holds only the keywords that are present. All
references without keywords share one frozen empty object.

`siblings` is an own field, so `isDeepEqual` and `assertEquals` compare
the keywords of two references. `skmtc inspect` also shows the
keywords of a reference under `siblings`.

### `#document` (private)

A reference to the parsed document for resolution lookups. Accessed
via the public getter `document`.

## Methods

### `isRef(): this is OasRef<T>`

Type guard. Always returns `true`. Mirrored on every schema variant
class (which return `false`). Used by callers handling
`OasSchema | OasRef<'schema'>` parameters:

```ts
function handle(value: OasSchema | OasRef<'schema'>) {
  if (value.isRef()) {
    // value is narrowed to OasRef<'schema'>
    const resolved = value.resolve()
  } else {
    // value is narrowed to OasSchema
    if (value.type === 'object') { ... }
  }
}
```

### `resolve(): ResolvedRef<T>`

Recursively resolves the ref to its final non-ref target. If the
target is itself a `$ref`, follows the chain. A chain of any length
resolves when it gets to a component that is not a `$ref`.

**Throws:**

- `DanglingRefError` (`Ref "<$ref>" names nothing in the document`)
  if a link in the chain names nothing in the document, or if the
  chain loops (see [`toLoop()`](#toloop-oasreft--undefined)). For a
  loop, the message says `leads into a loop of $refs (…)`, and the error's
  `loop` lists the `$ref`s of the loop. The parser removes such a ref,
  unless `skmtc.config.json` `settings.parse.danglingRefs` lists its
  kind. (`settings.system`, the old name of `settings.parse`, still
  works, but the CLI reports it as deprecated. To move to the new
  name, run `skmtc migrate config <project>`.)
  Test for it with `DanglingRefError.is(error)`.
- `Ref type mismatch for "<$ref>"` if the `$ref` names the wrong part
  of `components` for `refType`. An example is a `requestBody` ref to
  `#/components/schemas/Pet`. The parser logs a `REF_TYPE_MISMATCH`
  error and removes what holds such a ref, so a parsed document has
  none.
- `Ref type mismatch for "<$ref>"` if the resolved target has the
  wrong `oasType` (e.g., a `OasRef<'schema'>` that resolves to a
  parameter)

### `resolveOnce(): OasRef<T> | ResolvedRef<T>`

Performs one step of resolution. If the target is itself a `$ref`,
returns the next `OasRef`; if it's a non-ref item, returns the
resolved value.

Useful when you specifically want to detect ref chains. Most callers
want `resolve()` instead.

**Throws same errors as `resolve()`** for this one step. A `$ref` in a
loop names a component, so `resolveOnce()` returns the next `OasRef`
for it.

### `toLoop(): OasRef<T>[] | undefined`

The references that make the loop this ref's chain comes back to, from
the first one it comes back to. `undefined` when the chain gets to a
component that is not a `$ref`.

For `A` a `$ref` to `B`, and `B` a `$ref` to `A`, `A.toLoop()` is
`[A, B]`, and `B.toLoop()` is `[B, A]`. A property that is a `$ref` to
`A` leads into the loop but is not part of it: its `toLoop()` is
`[A, B]` too.

**Throws:** what `resolveOnce()` throws at a step of the chain.

### `toJSON(): OpenAPIV3.ReferenceObject`

Serialization for `JSON.stringify`. Returns `{ $ref }`. For a component
it is `#/components/<bucket>/<refName>`. For any other target it is the
whole pointer, written one way. Core unescapes each segment, then writes
it as RFC 6901 does, with no percent escapes:
`#/paths/~1disks~1{diskId}/parameters/0`. It does not write the keywords
next to the reference.

**Throws:** `DanglingRefError` for a `$ref` with no name
(`#/components/schemas/`). Written out, that `$ref` would name nothing,
so the caller decides what to write in its place.

## Getters

### `$ref`

The raw `$ref` string, e.g., `'#/components/schemas/User'`.

### `refName` and `refPath`

The two parts of the `$ref`'s pointer. `refName` is the last segment,
unescaped (`%20` is a space, `~1` is `/`, `~0` is `~`). `refPath` is the
pointer before it, with no percent escapes.

| `$ref` | `refPath` | `refName` |
| --- | --- | --- |
| `#/components/schemas/User` | `#/components/schemas` | `User` |
| `#/components/parameters/UserId` | `#/components/parameters` | `UserId` |
| `#/components/schemas/__sharedInput/$defs/schema0` | `#/components/schemas/__sharedInput/$defs` | `schema0` |
| `#/paths/~1disks~1%7BdiskId%7D/parameters/0` | `#/paths/~1disks~1{diskId}/parameters` | `0` |
| `#/components/schemas/` | `#/components/schemas` | empty: the `$ref` names nothing |

A `refPath` that is a bucket names a component, which resolves in
`components`. Any other `refPath` points into the document's content;
see [Where a ref points](../../concepts/refs-and-resolution.md#where-a-ref-points-refname-and-refpath).
A `$ref` that does not start with `#` is remote: it points outside the
document. Its `refPath` keeps the file, so `other.yml#/components/schemas/A`
has `refPath` `other.yml#/components/schemas` and `refName` `A`, and it
names nothing here. Core does not fetch. Bundle the files into one
document first; see
[External `$ref`s](../settings/source-resolution.md#external-refs-in-oas-specs).

With `origin`, the two fields make an `OasRef<'schema'>` a `RefParts`, the
shape the model API takes. Pass the ref as it is:
`insert({ projection: Peer, ref })`, `resolveSchemaRefOnce(ref)`,
`toModelRef({ …, ref })`.

### `origin: 'document' | 'structure' | 'root'`

Where the component schema comes from. The parser makes some inline
schemas component schemas, and puts a reference in their place (see
[Inline schemas become components](../../concepts/the-three-phases.md#inline-schemas-become-components)).
`origin` says why the schema is a component:

| `origin` | The reference names |
| --- | --- |
| `'document'` | A component that the document has in `components.schemas` |
| `'structure'` | An inline object, union, intersection, or enum of two values or more. The parser makes it a component at each place of the document |
| `'root'` | An array or a scalar that is the `schema` of a media type: of a body, of a response, or of the `content` of a parameter or a header. At any other place it stays inline |

A schema that the parser made from others also has `'structure'`. An
example is a property of a merged `allOf`. The value is `'document'` for
these references too:

- a place inside a schema (`#/components/schemas/Pet/properties/owner`)
- nothing (a `$ref` that `settings.parse.danglingRefs` keeps)
- a component that is not a schema (`OasRef<'response'>`)

The `schema` of every media type is a reference. A typed SDK can write an
array or a scalar in place, with no model of its own. It resolves such a
root schema and keeps the other references:

```ts
const schema = operation
  .toSuccessSchema()
  .map(ref => (ref.origin === 'root' ? ref.resolve() : ref))
```

The model generator of that language then leaves the root schemas out:

```ts
isSupported({ ref }) {
  return ref.origin !== 'root'
}
```

A generator that writes the fields of an inline request body under the
body's heading reads `origin` too:

```ts
// The author wrote this schema inline: write its fields here.
const inlineBody = operation
  .toRequestBodySchema()
  .map(schema => (schema.origin === 'document' ? nothing : schema))
// → Maybe<OasRef<'schema'>>
```

The getter does not resolve the reference, so it does not throw. A copy
(`clone()`) has the origin of the reference.
[`extractInlineSchemas`](extract-inline-schemas.md) writes the origin on
each schema that it moves, so the schema keeps its origin in a parse of
the changed document.

### `form`

The form that the target is, as a [`Maybe`](../glossary.md#maybe). The
parser makes two components of a component that a request and a
response share, when it has a `readOnly` or a `writeOnly` property. See
[Request and response forms](../../concepts/the-three-phases.md#request-and-response-forms).
A reference to one of the two has a `form`:

| Field | Value |
| --- | --- |
| `source` | The key of the component that the author wrote: `Record` for `RecordRequest` |
| `side` | `'request'` for the form without `readOnly` properties. `'response'` for the form without `writeOnly` properties |

`form` is `nothing` for each other reference. The `origin` of a form is
`'document'`: the author wrote the schema, and the parser gave it its
key. The getter does not resolve the reference, so it does not throw.

A generator renders a form as any other model. It reads `form` only to
name the component that the author wrote, such as in a comment.

### `refType`

The expected category of the target. The type-parameter value `T`.

### `document`

The discriminated `SkmtcParsedDocument` this ref resolves through.
It contains an `OasDocument`.

## Type-integrity check

`resolveOnce()` performs a check after lookup:

```ts
if (resolved.isRef()) {
  if (resolved.refType !== this.refType) {
    throw new Error(
      `Ref type mismatch for "${this.$ref}". Expected "${this.refType}" but got "${resolved.refType}"`
    )
  }
} else {
  if (resolved.oasType !== this.refType) {
    throw new Error(
      `Type mismatch for "${this.$ref}". Expected "${this.refType}" but got "${resolved.oasType}"`
    )
  }
}
```

This catches OAS documents where a `$ref` from a position expecting
(say) a schema actually points at a parameter — a wrong-bucket
reference. The check is enforced at resolution time, not at
construction.

## Forward-reference handling

The trick that lets `OasRef` work without two-pass parsing:

```ts
// core/parse/v3-1/ref/toRefV31.ts
const oasRef = context.withStackTrail(stackTrail, () =>
  new OasRef({ ...siblings, refType, $ref }, context)  // ← holds the mutable document
)

context.registerOasRef(stackTrail.clone(), oasRef)

return oasRef
```

`context.parsedDocument` returns the **same mutable instance** that
the parser is filling in. By the time anyone calls
`someRef.resolve()`, the document is fully populated even if the
ref was encountered before its target during the walk.

See [refs-and-resolution concept doc](../../concepts/refs-and-resolution.md#the-forward-ref-problem).

## Related types

```ts
// Generic type representing a resolved ref
type ResolvedRef<T extends OasRefData['refType']> =
  Extract<OasComponentType, { oasType: T }>

// Union of all resolvable types
type OasComponentType =
  | OasSchema       // union: OasObject | OasArray | ...
  | OasResponse
  | OasParameter
  | OasExample
  | OasRequestBody
  | OasHeader
  | OasSecurityScheme

// Ref field data
type RefFields<T extends OasRefData['refType']> = {
  refType: T
  $ref: string
}
```

## Examples

### Basic resolution

```ts fragment
import { OasRef } from '@skmtc/core'

// Constructed during parse; you typically receive one
const userRef = new OasRef<'schema'>({
  refType: 'schema',
  $ref: '#/components/schemas/User'
}, document)

// Resolve to the underlying schema
const userSchema = userRef.resolve()
console.log(userSchema.type)  // 'object'
```

### Type-guarded handling

```ts
function processSchemaOrRef(s: OasSchema | OasRef<'schema'>) {
  if (s.isRef()) {
    const { refName, refPath } = s
    console.log(`Found ref to ${refName} in ${refPath}`)
    const resolved = s.resolve()
    return process(resolved)
  }

  // s is OasSchema here — narrowed via discriminated union
  return process(s)
}
```

### Chained refs

```ts
// $ref: '#/components/schemas/AliasToUser'
// where AliasToUser is { $ref: '#/components/schemas/User' }
const chained = parameter.toSchema()

const oneStep = chained.resolveOnce()
// oneStep is still an OasRef (points at User)

const final = chained.resolve()
// final is the User schema (chased through both hops)
```

### One-hop with retry

```ts
function describeChain(ref: OasRef<'schema'>): string[] {
  const chain: string[] = [ref.$ref]
  let current = ref.resolveOnce()
  while (current.isRef()) {
    chain.push(current.$ref)
    current = current.resolveOnce()
  }
  chain.push(`(${current.oasType})`)
  return chain
}
```

## Common questions

### Can I find a loop of `$ref`s before `resolve()` throws?

Call `toLoop()`. It is `undefined` when the chain gets to a component:

```ts
const loop = ref.toLoop()

if (loop !== undefined) {
  // `ref` names nothing: `loop` holds the references of the loop
}
```

The parser keeps a loop only when `parse.danglingRefs` lists its
kind, so a generator meets one only then.

### What's the difference between `oasType` and `refType`?

- `refType` is what the `OasRef` *expects* (set at construction).
- `oasType` is what the *resolved value* actually is.

The integrity check compares them. Mismatch = wrong-bucket
reference.

### Is `OasRef` covariant in its type parameter?

No — `OasRef<'schema'>` and `OasRef<'parameter'>` are distinct
types. The type parameter is used as a discriminator and to narrow
return types. This is what enforces compile-time correctness for the
type-integrity check.

### Can I construct an `OasRef` outside the parse layer?

You can, but you'd need a `SkmtcParsedDocument` to resolve against.
In practice, generators receive `OasRef`s from the parsed model —
they don't construct new ones.

### What about external `$ref`s (multi-file)?

Not supported. The `$ref` is resolved within
`context.parsedDocument`, which is single-document. Bundle multi-file
schemas before passing to Skmtc.

## Cross-references

- [Refs and resolution concept](../../concepts/refs-and-resolution.md) — the mental model
- [OAS schema variants](oas-schema-variants.md) — the union `OasRef` resolves into
- [Error codes](../error-codes.md) — `DANGLING_REF`, `REF_TYPE_MISMATCH`
- [API: ParseContext](parse-context.md) — where `OasRef`s get constructed during parse
