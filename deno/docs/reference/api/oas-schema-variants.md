# OAS schema variants

> The union type `OasSchema` and its nine constituent classes:
> `OasObject`, `OasArray`, `OasUnion`, `OasIntersection`, `OasString`,
> `OasInteger`, `OasNumber`, `OasBoolean`, `OasUnknown`. Sibling classes
> with a shared duck-typed interface — **not a class hierarchy**.

`OasSchema` is one of the most common parameter types in Skmtc
generator code. Its shape — a discriminated union of sibling
classes, not a base class with subclasses — is intentional and
load-bearing for the type-narrowing behavior generators depend on.

## Source

`skmtc/deno/core/oas/schema/Schema.ts` (the union type)
`skmtc/deno/core/oas/{object,array,union,intersection,string,integer,number,boolean,unknown}/<Name>.ts` (variants)

## The union type

```ts
type OasSchema =
  | OasArray
  | OasBoolean
  | OasInteger
  | OasNumber
  | OasObject
  | OasString
  | OasUnknown
  | OasUnion
  | OasIntersection
```

Nine independent classes. Each is a top-level class (no shared
parent). They share a structural interface via duck typing, not via
inheritance.

## Why not a class hierarchy?

A common LLM intuition: "These should all extend a `BaseSchema`
class." Skmtc's design rejects this for specific reasons:

1. **TypeScript narrowing works on discriminated unions.** With a
   union, `if (schema.type === 'object')` narrows `schema` to
   `OasObject` automatically. A base class hierarchy would force
   runtime type checks (`instanceof`) or downcasts (`as
   OasObject`).

2. **Each variant has variant-specific methods that don't
   generalize.** `OasObject.addProperty()`, `OasArray.items` (a
   property unique to arrays), `OasUnion.variants` — there's no
   sensible base interface that captures all of them.

3. **Sibling-classes-plus-duck-typed-common-interface is what TS
   does well.** The pattern matches how
   `{ type: 'object'; ... } | { type: 'array'; ... }` discriminated
   unions work elsewhere in TypeScript.

Don't "clean up" this union into a hierarchy or add a `BaseSchema`
class — the flat union is deliberate, and every generator consumes it
with an exhaustive switch (see
[the type system](../../concepts/the-type-system.md)).

## Shared interface across variants

Every variant independently implements:

```ts
class OasXxx {
  oasType: 'schema' = 'schema'        // discriminator at the OasComponentType level
  type: '...'                          // discriminator at the OasSchema level

  isRef(): this is OasRef<'schema'>    // type guard, always returns false
  resolve(): this                      // resolves to itself (no-op for non-refs)
  resolveOnce(): this                  // one-step resolve, also no-op
}
```

And `OasRef<'schema'>` is a *sibling* (not a parent) that
implements:

```ts
class OasRef<T> {
  oasType: 'ref' = 'ref'
  type: 'ref' = 'ref'

  isRef(): this is OasRef<T>           // returns true
  resolve(): ResolvedRef<T>            // chases the chain
  resolveOnce(): OasRef<T> | ResolvedRef<T>
}
```

The duck-typed `isRef()` is the load-bearing type guard. A
parameter typed `OasSchema | OasRef<'schema'>` can be narrowed by
calling `.isRef()`:

```ts
function handle(value: OasSchema | OasRef<'schema'>) {
  if (value.isRef()) {
    // value is narrowed to OasRef<'schema'>
    const resolved = value.resolve()
    // resolved is OasSchema (the variant union)
  } else {
    // value is narrowed to OasSchema
    if (value.type === 'object') {
      // value is now OasObject
    }
  }
}
```

## Variants

### The schema at a position: `OasFlatSchema`

```ts
type OasFlatSchema = Exclude<OasSchema, OasObject | OasUnion | OasIntersection>
```

These positions have the type `OasFlatSchema | OasRef<'schema'>`:

- a property, and `additionalProperties`,
- the `items` of an array,
- a member of a union,
- the schema of a media type, a parameter or a header.

The parser makes each object, union and intersection a component schema, so
such a position has a ref to it.
After `isRef()` gives `false`, the value is a scalar, an array or an
`OasUnknown`.

The parser also makes a component of a string or a number with an `enum` of
two values or more. The type does not show that, because an enum is an
`OasString` or a number with `enums`.

Three schemas can still be an object, a union or an intersection:

- a schema in `components.schemas`,
- a member of an `OasIntersection`,
- the object that `operation.toParametersObject()` builds.

### `OasObject` — `type: 'object'`

```ts
class OasObject {
  oasType: 'schema'
  type: 'object'
  properties: Readonly<Record<string, OasFlatSchema | OasRef<'schema'> | CustomValue>>  // {} when left out
  required: readonly string[]                                                           // [] when left out
  nullable: boolean                                                                 // false when left out
  title: Maybe<string>                                                              // nothing when left out or blank
  description: Maybe<string>                                                        // nothing when left out or blank
  // ... other JSON Schema object fields
  extensionFields: Readonly<Record<string, unknown>>                                // {} when left out
  additionalProperties: boolean | OasFlatSchema | OasRef<'schema'> | undefined      // as written: read `toRecordValue()`

  isRef(): false
  resolve(): this
  resolveOnce(): this
  toRecordValue(): Maybe<OasFlatSchema | OasRef<'schema'>>  // the schema of the map part
  get isClosed(): boolean                                   // `additionalProperties: false`
  addProperty(args: { name, schema, required }): OasObject  // builder; returns mutated this
  // ... methods specific to objects
}
```

The `addProperty` builder method enables the
`operation.toParametersObject().addProperty(...)` pattern that form
generators use to augment OAS parameters with form-specific fields.

#### The map part: `toRecordValue()` and `isClosed`

An object can have keys that `properties` does not name. The keyword
`additionalProperties` describes them, and a generator reads it through
two members:

| The document has | `toRecordValue()` | `isClosed` |
|---|---|---|
| no `additionalProperties` | `nothing` | `false` |
| `false` | `nothing` | `true` |
| `true` | a `Present` of an `OasUnknown` | `false` |
| `{}` | a `Present` of an `OasUnknown` | `false` |
| a schema or a `$ref` | a `Present` of it | `false` |

`true` and `{}` mean the same: the object can have other keys, and the
document says nothing about their values. A generator gives the same
output for both.

Thus `true` needs no case of its own. The value is a schema or a ref in
each case, and it goes through the router of the generator:

```ts
const record = objectSchema
  .toRecordValue()
  .map(schema => new RecordValue({ context, schema, destinationPath }))
```

To learn if the document leaves the keyword out, test both members:
`schema.toRecordValue().isNothing() && !schema.isClosed`.

The field `additionalProperties` holds the keyword as the document has
it. A generator does not read it. An `OasRef` has neither member, so call
them on the object that `resolve()` gives.

### `OasArray` — `type: 'array'`

```ts
class OasArray {
  oasType: 'schema'
  type: 'array'
  items: OasFlatSchema | OasRef<'schema'>
  minItems: Maybe<number>      // nothing when left out
  maxItems: Maybe<number>      // nothing when left out
  uniqueItems: boolean         // false when left out
  // ... other array fields

  isRef(): false
  resolve(): this
}
```

### `OasUnion` — `type: 'union'`

The parsed result of `oneOf` and `anyOf` schemas. The parser maps
these to a single internal `OasUnion` representation.

```ts
class OasUnion {
  oasType: 'schema'
  type: 'union'
  members: (OasFlatSchema | OasRef<'schema'>)[]
  discriminator: Maybe<OasDiscriminator>  // nothing when left out
  // ... other fields
}
```

`oneOf` vs `anyOf` distinction is preserved via the underlying parse
metadata; the union representation is similar for both.

### `OasIntersection` — `type: 'intersection'`

An `allOf` that keeps a reference. A value matches every member.

```ts
class OasIntersection {
  oasType: 'schema'
  type: 'intersection'
  members: (OasSchema | OasRef<'schema'>)[]
  title: Maybe<string>          // nothing when left out or blank
  description: Maybe<string>    // nothing when left out or blank
  nullable: boolean             // false when left out, as each flag here
  readOnly: boolean
  writeOnly: boolean
  deprecated: boolean
  // ... example, default, externalDocs, extensionFields

  isReadOnly(): boolean
  isWriteOnly(): boolean
  toParts(): OasSchema[]   // without intersections, refs resolved
}
```

The parser usually merges the members of an `allOf` into one schema.
[`settings.parse.intersections`](../settings/client-json-schema.md#settingsparse-optional)
sets which `$ref`s the parser keeps. By default it keeps a `$ref` that
closes a cycle: its target leads back to the schema that has the `$ref`.

The `members` are the kept references and, at most, one other schema.
All other members of the `allOf` merge into that schema. It has the
place of the first of them. The keywords next to the `allOf` that
describe the schema (`title`, `description`, `example`, `examples`,
`x-*`) are on the intersection. A `nullable`, `readOnly`, `writeOnly`,
`deprecated` or `default` in a member that is not a reference moves to
the intersection.

A member with the keywords of one type only, such as `required` or
`minItems`, has that type. A kept reference merges with nothing, so its
target keeps its `example` and `examples`. A member that is not a
reference also keeps them when no other member merged into it. When
other members merged into it, it has the examples that the
[merge gives](#the-examples-of-a-merged-schema). A `null` example of a
nullable member moves to the intersection with the `nullable`.

A member can lead back to its own intersection with no property between
(`Plan: { properties, oneOf: [{ $ref: Plan }] }`). `resolve()` does not
go into the members, so it ends. A generator that goes into them must
stop at a schema it has read. `toParts()` gives each schema one time, so
it ends.

### `OasString` — `type: 'string'`

```ts
class OasString {
  oasType: 'schema'
  type: 'string'
  enums: Maybe<Nullable extends true ? (string | null)[] : string[]>   // nothing when left out: any string
  format: Maybe<string>        // 'date', 'date-time', 'email', 'uri', etc.; nothing when left out
  pattern: Maybe<string>       // nothing when left out
  minLength: Maybe<number>     // nothing when left out; 0 is a limit
  maxLength: Maybe<number>     // nothing when left out
  contentMediaType: Maybe<string>   // what the text is, such as 'application/json'; nothing when left out
  contentSchema: Maybe<OasFlatSchema | OasRef<'schema'>>   // the schema of the value in the text; nothing when left out
}
```

A string can hold a value of its own. The `data` of a server-sent event is
text, and many APIs put JSON in it. OAS 3.1 and 3.2 describe that value with
`contentMediaType` and `contentSchema`. The schema is still a string, and the
generator decides whether to parse it. To go to the value with a schema path,
use the segment `contentSchema`: `event.traverse(['data', 'contentSchema'])`.

A constraint that the schema leaves out is `nothing`, never `undefined`. A
constraint that the schema gives is a `Present`, with the value in `inner`.
Build from a constraint with `map`, and get a plain value with `valueOr`:
`schema.minLength.map(value => new MinLength({ context, value }))`. A
truthiness test is wrong for two reasons: a `Present` and `nothing` are
objects, and `0` is a limit.

`nullable` tells you if the value can be null. Do not look for `null` in
`enums` to find out. A nullable schema is nullable whether its `enums`
holds a `null` member or not. Only a nullable schema can hold a `null`
member. On a schema that is not nullable, the parser removes a `null`
member and logs an `INVALID_ENUM` warning.

### `OasInteger` and `OasNumber`

Distinct types — integers are not just specially-formatted numbers
in OAS:

```ts
class OasInteger {
  oasType: 'schema'
  type: 'integer'
  minimum: Maybe<number>              // nothing when left out
  maximum: Maybe<number>              // nothing when left out
  exclusiveMinimum: boolean           // false when left out
  exclusiveMaximum: boolean           // false when left out
  multipleOf: Maybe<number>           // nothing when left out
  enums: Maybe<Nullable extends true ? (number | null)[] : number[]>   // nothing when left out
  format: Maybe<'int32' | 'int64'>    // nothing when left out
}

class OasNumber {
  oasType: 'schema'
  type: 'number'
  minimum: Maybe<number>              // nothing when left out
  maximum: Maybe<number>              // nothing when left out
  exclusiveMinimum: boolean           // false when left out
  exclusiveMaximum: boolean           // false when left out
  multipleOf: Maybe<number>           // nothing when left out
  enums: Maybe<Nullable extends true ? (number | null)[] : number[]>   // nothing when left out
  format: Maybe<'float' | 'double'>   // nothing when left out
}
```

The split exists because TypeScript and most validation libraries
treat them differently (e.g., Zod has `z.number().int()` vs
`z.number()`).

### `OasBoolean` — `type: 'boolean'`

```ts
class OasBoolean {
  oasType: 'schema'
  type: 'boolean'
  default: Maybe<Nullable extends true ? boolean | null : boolean>   // nothing when left out
  example: Maybe<Nullable extends true ? boolean | null : boolean>   // nothing when left out
}
```

Every schema class holds `default` and `example` the same way (`OasArray`
names its field `defaultValue`). The value is `nothing` when the schema leaves
it out. `null` is a value, and only a nullable schema can hold it. A
`default: null` next to a reference replaces the target's default.
`OasUnion` and `OasUnknown` take any JSON value: `Maybe<JsonValue>`.

Every schema class also holds `examples: Maybe<JsonValue[]>`. It has each
entry of the schema's `examples` array (OpenAPI 3.1 and 3.2), in document
order. The parser does not check an entry against the schema's type. When the
schema has no `example`, `example` holds the first entry. The value is
`nothing` for a 3.0 schema and for an empty array. A `$ref` keeps the
`examples` written next to it, and `resolve()` applies them, as
[the examples of a merged schema](#the-examples-of-a-merged-schema)
says.

#### The examples of a merged schema

An example is an example of the schema that has it. The parser merges
the members of an `allOf` two at a time, and one rule gives the examples
of each merge:

- Two schemas that each limit the values make a new schema. The merged
  schema has the examples of neither.
- A schema that only annotates limits nothing. The merged schema then
  has the examples of the other schema. If the annotations have an
  `example` or `examples`, the merged schema has those instead.

- A `type` that the other schema has too limits nothing more. The other
  schema keeps its examples.

A schema only annotates when each of its keywords is an annotation:

- `title`, `description`, `externalDocs`, `deprecated`, `default`
- `example`, `examples`
- `nullable`, `readOnly`, `writeOnly`
- `discriminator`, `xml`
- `x-*`

The parser reads `example` and `examples` as one: the schema that gives
either one replaces both.

```yaml
# The merged schema has the example { id: '2' }.
allOf:
  - $ref: '#/components/schemas/Pet'
  - description: The pet of this owner.
    example: { id: '2' }
```

In `allOf: [{ $ref: Pet }, { nullable: true }]` the merged schema has
the examples of `Pet`. `Pet` has `type: object`, so the merged schema
of `allOf: [{ $ref: Pet }, { type: object }]` has them too. A member
with `type: object` and an example is not an annotation, so its example
does not replace the examples of `Pet`. When the two schemas have the
same `type` and no other keyword that limits the values, the example of
the later schema wins.

The `example` and `examples` next to the `allOf` are those of the
result, and they win.

The rule is the same for an `allOf`, a `oneOf` or an `anyOf` of one
member. The keywords next to it are the other schema of the merge:

```yaml
# Pet has the example { id: '1' }, which has no `tag`.
# PetWithTag has no example.
PetWithTag:
  allOf:
    - $ref: '#/components/schemas/Pet'
  required: [tag]
  properties:
    tag: { type: string }
```

For a `$ref` member, the keywords stay on the reference, and
`resolve()` applies the rule to its copy of the target. A keyword
limits the values only when it changes the copy. These keywords limit
nothing:

- a keyword that the type of the target does not take (`minLength`
  next to a reference to an object)
- an `enum` or a `format` that does not fit the type
- a keyword with the value that the target has
- `uniqueItems: false`, and `exclusiveMinimum: false` or
  `exclusiveMaximum: false` in OpenAPI 3.0

The `example` and `examples` come from one place. When the reference
has either one, the copy has none from the target. The copy takes an
`example`, and each entry of `examples`, only when the value fits the
type of the target. When no value fits, the reference has no examples
of its own.

Along a chain of references, `resolve()` applies the keywords of each
reference in turn. The schema that one reference gives is the target of
the next.

The rule is the same where two members have the same property, the same
`items` or the same `additionalProperties`. A second member that only
describes the property keeps the example of the first. A second member
that limits the property, such as with an `enum`, removes it.

The parse settings decide which schemas merge, and the rule applies
only to a merge. A `$ref` that
[`settings.parse.intersections`](../settings/client-json-schema.md#settingsparse-optional)
keeps merges with nothing, and its target keeps its examples. With
`allOf: 'latestWins'`, a later member whose type contradicts the
earlier members replaces them, and keeps its examples.

When a member has a `oneOf` or an `anyOf`, the merge gives a union. The
rule gives the examples of the union and of each of its members. The
example of an `allOf` member that only annotates goes on the union, and
not on each union member. A union member that merges with a schema that
limits the values has no examples.

A union member that the merge does not change stays as it is
in the document. A `$ref` stays a `$ref` and has the examples of its
target. An inline member keeps its own. A `nullable` next to the
`allOf` makes the union nullable.

A change only to the examples, at any depth, is no change. The merge
removes the example of a property that both schemas limit, and the
member stays a `$ref`. This is the usual discriminated union, where the
union declares the discriminator property and each member narrows it.

The keywords next to a union can give a property an example, and a
`$ref` member can give the same property a different example:

```yaml
# MediaHeader is the same as TextHeader, with `example: video`.
TextHeader:
  type: object
  properties:
    kind: { type: string, example: text }
Header:
  type: object
  properties:
    kind: { example: image }
  oneOf:
    - $ref: '#/components/schemas/TextHeader'
    - $ref: '#/components/schemas/MediaHeader'
```

The member stays a `$ref` to `TextHeader`. The example `image` is then
in no schema. A generator reads `text`, the example of the member.

This is a decision, not a gap. An example describes a value, and does
not limit the values. So an example must never change a named schema
into a copy with a new name. A copy changes the names of types in
generated code, and code that uses the old names does not compile. The
test "an example beside the union does not make a copy" in
`core/parse/unionRefNestedExample.test.ts` holds this decision.

`collateExamples` uses the `example` of a schema when the schema has
one. If the schema has none, it makes an example from the properties,
the items, or the union members.

A reader that is not a JSON reader can give a value that JSON cannot hold, such
as a `Date` for `example: 2024-01-15` in YAML. The parser removes such a value
with an `INVALID_EXAMPLE` or `INVALID_DEFAULT` warning.

### `OasUnknown` — `type: 'unknown'`

The fallback variant when the parser can't infer a more specific
type. Carries the original OAS schema object for inspection:

```ts
class OasUnknown {
  oasType: 'schema'
  type: 'unknown'
  value: OpenAPIV3.SchemaObject     // the original schema
}
```

When a generator encounters `OasUnknown`, the practical move is to
either:

- Skip it (the operation/field has incomplete typing)
- Render a generic fallback (e.g., `unknown` in TS, `z.unknown()` in
  Zod)

## Discriminator pattern

The recommended way to handle `OasSchema` in a generator:

```ts
function generate(schema: OasSchema | OasRef<'schema'>): string {
  if (schema.isRef()) {
    return /* handle ref */
  }

  switch (schema.type) {
    case 'object':  return generateObject(schema)    // schema is OasObject
    case 'array':   return generateArray(schema)     // schema is OasArray
    case 'string':  return generateString(schema)    // etc.
    case 'integer': return generateInteger(schema)
    case 'number':  return generateNumber(schema)
    case 'boolean': return generateBoolean(schema)
    case 'union':   return generateUnion(schema)
    case 'intersection': return generateIntersection(schema)
    case 'unknown': return generateUnknown(schema)
    default: {
      const _exhaustive: never = schema
      throw new Error(`Unhandled schema type: ${JSON.stringify(_exhaustive)}`)
    }
  }
}
```

The `_exhaustive: never` default ensures the compiler catches missed
variants if new ones are added.

## Examples

### Type-narrowed access to variant-specific fields

```ts
function describe(schema: OasSchema): string {
  switch (schema.type) {
    case 'object':
      return `object with ${Object.keys(schema.properties).length} properties`
    case 'array':
      return `array of ${describe(schema.items.resolve())}`
    case 'string':
      // `format` is a `Maybe`: `nothing` when the schema gives none.
      return schema.format.map(format => `string (${format})`).valueOr('string')
    case 'union':
      return `union of ${schema.variants.length}`
    // ...
  }
}
```

`schema.properties` is only accessible inside the `case 'object'`
branch — TypeScript narrows the union to `OasObject` based on the
discriminator.

### Common parameter pattern

Most generator-facing API parameters are typed as
`OasSchema | OasRef<'schema'>` because parsed OAS schemas may be
either inline or refs:

```ts
function process(s: OasSchema | OasRef<'schema'>) {
  if (s.isRef()) {
    return process(s.resolve())  // recursively process the resolved schema
  }
  // s is now narrowed to OasSchema
  // ...
}
```

### Mixing variants in cross-generator coordination

`insert` has one form for a ref and one for a schema:

- `insert({ projection, ref })` → routes through the model cache (strict
  integrity)
- `insert({ projection, schema, name })` → registers the definition as
  `name` (loose integrity). `schema` is `OasSchema | OasVoid`, and never a
  ref

The schema of a request body or a response is always a ref, so a generator
doesn't need to handle ref-vs-inline there. The schema form is for a schema
that the generator builds itself, such as `operation.toParametersObject()`.

## Common questions

### Why not add a `BaseSchema` to share methods?

The methods that look shared (`isRef`, `resolve`, `resolveOnce`)
have variant-specific implementations:

- On schema variants: `isRef()` returns `false`, `resolve()` returns
  `this`
- On `OasRef`: `isRef()` returns `true`, `resolve()` chases the chain

A base class would either need to be abstract (forcing override in
every variant) or have implementations that get overridden (the
base methods would be dead code). The duck-typed approach skips
the dance.

The deeper reason: TypeScript's structural discriminated unions
narrow much better than nominal inheritance hierarchies. The
codebase leans into TypeScript's strengths.

### What if I need a new schema variant?

You'd add a new class with its own `type` literal, then add it to
the `OasSchema` union. The parser would also need a branch in
`toSchemaV3` to dispatch to it.

This is a substantive change — touching every generator's
`switch (schema.type)` to add the new case. In practice, the nine
variants cover JSON Schema's primitives plus the Skmtc-specific
unions, intersections and unknown. New variants would be rare.

### How does `OasUnion` represent `oneOf` vs `anyOf`?

Both map to `OasUnion` with the same shape. The distinction is
sometimes preserved via metadata on the parent operation/parameter,
but generators usually treat them the same — render a TS union type
or Zod discriminated union.

The OAS spec's intended semantic distinction (`oneOf` = exactly
one, `anyOf` = at least one) rarely matters for code generation,
where both become `A | B` or `z.union([A, B])`.

### Why is `OasUnknown` a separate variant rather than `null`?

Generators need to know "this schema couldn't be resolved to a
specific type" vs "this property doesn't have a schema." Conflating
them via `null` would lose that signal. `OasUnknown` is "we know
there's a schema, we just don't know its shape" — a meaningful
condition to handle (render `unknown`, `any`, or `z.unknown()`).

### Where does `OasRef<'schema'>` fit?

It's not in the `OasSchema` union. The common parameter type for
"schema-or-ref-to-schema" is `OasSchema | OasRef<'schema'>`. The schema of a
media type is only a ref: `Maybe<OasRef<'schema'>>`.

The split lets generators handle refs explicitly without forcing
them to handle the resolve step on every access. See
[OasRef reference](oas-ref.md).

## Related types

```ts
// The union
type OasSchema =
  | OasArray | OasBoolean | OasInteger | OasNumber
  | OasObject | OasString | OasUnknown | OasUnion
  | OasIntersection

// Used in generator-facing signatures
type OasSchemaOrRef = OasSchema | OasRef<'schema'>

// The schema of a request body or a response (may be absent)
type MediaTypeSchema = Maybe<OasRef<'schema'>>

// The broader union including non-schema components
type OasComponentType =
  | OasSchema
  | OasResponse
  | OasParameter
  | OasExample
  | OasRequestBody
  | OasHeader
  | OasSecurityScheme
```

## See also

- [API: OasRef](oas-ref.md) — the sibling class for references
- [API: OasDocument model](oas-document-model.md) — broader OAS model
- [Refs and resolution concept](../../concepts/refs-and-resolution.md) — how refs interact with schemas
- [Projections and Snippets concept](../../concepts/projections-and-snippets.md) — what generators do with schemas
- [The type system](../../concepts/the-type-system.md) — the union every generator consumes with an exhaustive switch
- [Glossary: OasSchema, OasRef, oasType](../glossary.md)
