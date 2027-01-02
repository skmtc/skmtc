# OpenAPI edge cases

> What Skmtc does where an OpenAPI document is not plain. One entry for
> each case, with the reason.

An edge case is a place in a document where the result of a run can
surprise its author. This page is the standard answer for each one. Use it
before you examine a case as a new problem. For the plain parts of OpenAPI
that Skmtc reads with no loss, see
[What Skmtc supports of OpenAPI](./openapi-support.md).

Each entry is also a rule of the `skmtc:edge-cases` ruleset of
[`skmtc lint`](./cli/lint.md#the-skmtcedge-cases-ruleset). The name of the
rule is the heading of the entry. Run the ruleset to find the edge cases of
a document before you run a generator on it.

## How Skmtc chooses a reading

1. When the rules and practice accept the same values, Skmtc parses to the
   simplest schema.
2. When they differ, Skmtc follows the rules.
3. Skmtc follows practice only when the meaning is clear and the case is
   common in real documents.

"The rules" are the OpenAPI specification of the version of the document,
and the JSON Schema dialect that it uses. "Practice" is what the authors of
real documents mean. The counts on this page are from 1,981 real documents
(2026-11-25). A count "of 17,607 APIs" is from the public APIs on Skmtc
(2027-01-01).

## Severities

| Severity | Meaning |
| --- | --- |
| `error` | Skmtc removes the schema, and each schema and operation that refers to it |
| `warn` | Skmtc leaves a keyword out, or the reading is not decided. Also a document that contradicts itself or is not clear: a `readOnly` or a `writeOnly` property in `required`, a discriminator property with such a keyword, a member that no value is valid for, and a file where the value is text |
| `info` | Skmtc reads what the author means, which is not what the rules say, or reads the schema in another form. Also a keyword that says nothing by the rules, where the document is probably wrong. Also a valid document where a request and a response do not have the same properties, or where only one schema of an `allOf` has the keyword of a property |

## Cases that remove a schema

A rule of this section reports nothing in a part of the document that
Skmtc does not read, because Skmtc removes nothing there. Examples: below
`patternProperties`, `if` or `not`, in callbacks, and in
`components.pathItems`.

A member of a `oneOf` or an `anyOf` is a special place for a `not` and
for an `allOf` conflict. Skmtc leaves such a member out of the union, and
gives no issue for that. It removes the schema when the union has no
member left. The message of `skmtc-not`, `skmtc-allof-type-conflict` and
`skmtc-allof-enum-conflict` says so for a schema in such a member. The
rule does not say which of the two occurs.

This is for the member itself, and for the members of its `allOf`. A
`not` or a conflict in a property or in the `items` of a member removes
the schema. So does the case of `skmtc-exclusive-bound-number` in a
member.

In OpenAPI 3.0 the keywords beside a `$ref` have no effect. These four
rules report nothing for a schema with a `$ref` in that version.

One question has no answer yet: must Skmtc give an issue for a member
that it leaves out? See
[skmtc#821](https://github.com/skmtc/skmtc/issues/821).

### skmtc-empty-union

- **Document:** a `oneOf` or an `anyOf` with no member.
- **The rules:** the document is not valid, because the list must have one
  member or more. No value is valid for a list with none.
- **Skmtc:** removes the schema, with the issue `INVALID_SCHEMA`. It also
  removes each schema and operation that refers to it.
- **To change it:** add the members, or remove the keyword.
- **Note:** the rules of `spectral:oas` report this in OpenAPI 3.1, and do
  not report it in OpenAPI 3.0. Skmtc reads an `allOf` with no member as a
  schema with no `allOf`.

Skmtc keeps the schema in these places, and the rule reports nothing there:

- Beside a `$ref`, or beside an `allOf` of one `$ref`. Skmtc leaves the
  keyword out.
- In a member of a `oneOf` or an `anyOf` that has another member. Skmtc
  leaves that member out. If each member is such a schema, then Skmtc
  removes the schema that holds them. The rule reports it there.
- In a part of the document that Skmtc does not read. Examples: below
  `patternProperties`, `if` or `not`, and in callbacks.

### skmtc-not

- **Document:** a schema with `not`.
- **Why it is a case:** `not` says which values are not valid. It does not
  say what a valid value is. Most output languages have no type for "each
  value but these". Generated code can do few useful checks with it.
  Speakeasy gives the same reason: a generator must make code for each
  possible schema but one. See
  [How to define union types in OpenAPI](https://www.speakeasy.com/blog/openapi-tips-oneof-allof-anyof).
- **Skmtc:** the parse setting `not` in `skmtc.config.json` controls it.

| `"parse": { "not": … }` | Skmtc |
| --- | --- |
| `"strict"` (the default) | Removes the schema, with the issue `INVALID_SCHEMA`. A wrong type is worse than no type |
| `"unknown"` | Keeps the schema with its other keywords, and reads `not` as any value |

- **In the document:** where you can, write the values that are valid. Use
  an `enum`, a `oneOf` or a `pattern` in place of the `not`.

### skmtc-exclusive-bound-number

- **Versions:** 3.0.
- **Document:** `exclusiveMinimum` or `exclusiveMaximum` with a number, in
  a schema with the type `number` or `integer`.
- **The rules:** in 3.0 the keyword is `true` or `false`, beside `minimum`
  or `maximum`. The document is not valid.
- **Skmtc:** follows the rules. It removes the schema, with the issue
  `INVALID_SCHEMA`.
- **To change it:** write `minimum: 1` with `exclusiveMinimum: true`, or
  change the document to 3.1.
- **Documents:** 5.

### skmtc-allof-type-conflict

- **Document:** an `allOf` whose members have different types, such as
  `object` and `string`. `integer` and `number` are no conflict, and a type
  of `null` is none.
- **What the rule reads:** each member with its `$ref` followed, and the
  members of an `allOf` in a member. It compares the members, each property
  that two members have, and the items of two arrays. The keywords beside an
  `allOf` of two members or more are one member more. The message names the
  property that has the conflict. The rule does not read the `callbacks` of
  an operation, because Skmtc does not read them.
- **The rules:** a value must be valid against each member, so no value is
  valid.
- **Skmtc:** removes the schema, with the issue `INVALID_SCHEMA`.
- **To change it:** set `"parse": { "allOf": "latestWins" }` in the
  settings of `skmtc.config.json`. Skmtc then keeps the schema with the
  keywords of the later member, and gives a warning.

### skmtc-allof-enum-conflict

- **Document:** an `allOf` with two members that have an `enum`, where the
  two lists share no value. A `const` is an `enum` of one value. The rule
  reads the members as `skmtc-allof-type-conflict` does.
- **The rules:** a value must be in each list, so no value is valid.
- **Skmtc:** removes the schema, with the issue `INVALID_SCHEMA`.
- **To change it:** set `"parse": { "allOf": "latestWins" }`, as for
  `skmtc-allof-type-conflict`. Skmtc then keeps the `enum` of the later
  member.

## Cases that lose a keyword

### skmtc-keyword-not-read

- **Document:** a schema with `patternProperties`, `prefixItems`, `if`,
  `then`, `else`, `contains`, `dependentRequired`, `dependentSchemas`,
  `propertyNames` or `xml`. Also a `discriminator` on a schema with no `oneOf` or `anyOf`.
  Also `unevaluatedProperties` beside an `allOf`, an `anyOf` or a `oneOf`.
- **Skmtc:** reads the schema without the keyword, with the issue
  `UNEXPECTED_PROPERTY`.
- **Why:** Skmtc has no form for these keywords. Conditional schemas and
  `patternProperties` are a deliberate limit.

### skmtc-keyword-without-type

- **Document:** a schema with no `type`, and a keyword for one type only.
  Examples: `minLength`, `minimum`, `maxItems` and `required`.
- **The rules:** a value of that type must match, and each other value is
  valid.
- **Practice:** a value of that type that matches.
- **Skmtc:** follows neither. It reads the schema as any value and leaves
  the keyword out, with the issue `UNEXPECTED_PROPERTY`.
- **Why:** the case is rare, Skmtc reports it, and each reading takes more
  code than it is worth.
- **To change it:** add the `type`.
- **Documents:** 27 for a string keyword, 20 for `required`.

### skmtc-required-boolean

- **Document:** `required: true` or `required: false` in the schema of a
  property.
- **The rules:** `required` is a list of names, on the object that has the
  properties.
- **Skmtc:** follows the rules. It leaves the keyword out, with the issue
  `UNEXPECTED_PROPERTY`. The property is optional.
- **Documents:** 22.

### skmtc-default-type-mismatch

- **Document:** a `default` whose value does not have the `type` of the
  schema, such as `default: '1'` on an integer. Also `default: null` on a
  schema that is not nullable.
- **The rules:** a default must match the type (3.0), or should (3.1 and
  later).
- **Skmtc:** follows the rules. It removes the default, with the issue
  `INVALID_DEFAULT`.
- **Documents:** 148.

### skmtc-enum-type-mismatch

- **Document:** an `enum` with a value of another type than the schema.
  Example: `enum: ['1', '2']` on an integer.
- **The rules:** no value is valid.
- **Practice:** the integers that the strings write.
- **Skmtc:** follows neither. It removes the whole `enum`, with the issue
  `INVALID_ENUM`, so each value of the type is valid.
- **Documents:** 26.

### skmtc-enum-null-without-nullable

- **Document:** an `enum` that lists `null`, on a schema whose `type` does
  not allow null.
- **The rules:** null is not valid.
- **Practice:** null is valid.
- **Skmtc:** follows the rules. It removes `null` from the enum, with the
  issue `INVALID_ENUM`.
- **To change it:** say that the schema is nullable.
- **Documents:** 33. Ticket: skmtc/skmtc#399.

### skmtc-nullable-beside-ref

- **Versions:** 3.0.
- **Document:** `nullable` beside a `$ref`.
- **The rules:** 3.0 ignores each keyword beside a `$ref`.
- **Practice:** the target or null.
- **Skmtc:** follows the rules. It leaves `nullable` out, with the issue
  `UNEXPECTED_PROPERTY`.
- **To change it:** write `nullable: true` beside an `allOf` of the `$ref`.
- **Documents:** 64.

### skmtc-null-type-in-3-0

- **Versions:** 3.0.
- **Document:** a schema with `type: 'null'`.
- **The rules:** 3.0 has no type `null`.
- **Practice:** in a `oneOf` or an `anyOf`, the other members or null.
- **Skmtc:** not decided. Today it leaves the member out of a `oneOf` or an
  `anyOf` with no issue, so null is not valid. In other places it reads the
  schema as any value.
- **To change it:** write `nullable: true`.
- **Documents:** 24. Ticket: skmtc/skmtc#398.

### skmtc-type-list-in-3-0

- **Versions:** 3.0.
- **Document:** a `type` that is a list of names.
- **The rules:** in 3.0 a `type` is one name.
- **Practice:** one of the types, as in 3.1.
- **Skmtc:** not decided. Today it reads the schema as any value, with no
  issue.
- **To change it:** write a `oneOf` with a schema for each type. For null,
  write `nullable: true`: 3.0 has no type `null`.
- **Documents:** 20. Ticket: skmtc/skmtc#397.

### skmtc-const-in-3-0

- **Versions:** 3.0.
- **Document:** a schema with `const`.
- **The rules:** 3.0 has no `const`.
- **Skmtc:** follows the rules. It leaves `const` out, with the issue
  `UNEXPECTED_PROPERTY`.
- **To change it:** write an `enum` of one value.
- **Documents:** 12.

### skmtc-type-beside-single-ref

- **Document:** a `type` beside an `allOf`, an `anyOf` or a `oneOf` that
  has one member, a `$ref`.
- **The rules:** the values of the target that also have the type.
- **Skmtc:** not decided. Today the result depends on the keyword. Beside
  an `allOf` Skmtc reads the target alone. Thus the `type` does not narrow
  the target, and does not exclude a null that the target allows. Beside an
  `anyOf` the same schema can parse to another result.
- **To change it:** do not depend on the `type`. Change the target.
- **Ticket:** skmtc/skmtc#402.

### skmtc-type-beside-union-excludes-member

- **Document:** a `type` beside a `oneOf` or an `anyOf`, and a member with
  another type. Example: `type: object` beside a `oneOf` with a string
  member. The rule reads a member with its `$ref` followed, also a `$ref`
  that leads back to the schema.
- **No case:** a union of one `$ref`, which is the case of
  `skmtc-type-beside-single-ref`. Also a member or a schema with no type.
  Also a union where each member has another type, which is the case of
  `skmtc-type-beside-union-excludes-each-member`. Also a member that
  allows null, when the schema allows null too: null is valid for that
  member.
- **Why it is a case:** a value must have the type beside the union and
  the type of one member. Thus no value is valid for the member.
- **To change it:** if a value of the member is valid, correct the `type`
  beside the union, or remove it. If not, remove the member.
- **Not decided (skmtc/skmtc#833):** today core leaves the member out of
  the union, with no issue.
- **Ticket:** skmtc/skmtc#833.

### skmtc-type-beside-union-excludes-each-member

- **Severity:** `error`.
- **Document:** a `type` beside a `oneOf` or an `anyOf` where each member
  has another type. Example: `type: object` beside a `oneOf` of a string
  member and an array member.
- **No case:** a union with a member of the type beside it, or with a
  member that has no type. Also a union where the schema and a member
  allow null: null is valid for the schema.
- **Why it is a case:** a value must have the type beside the union and
  the type of one member. Thus no value is valid for the schema.
- **To change it:** correct the `type` beside the union, or remove it.
- **Not decided (skmtc/skmtc#833):** today core leaves each member out.
  Then the union has no member, and core removes the schema with the issue
  `INVALID_SCHEMA`. It also removes each schema and operation that refers
  to the schema.
- **Ticket:** skmtc/skmtc#833.

### skmtc-callbacks

- **Document:** an operation with `callbacks`.
- **Skmtc:** does not read them, with no issue. Generators get the
  operation without them.
- **Why:** a deliberate limit. No generator writes code for a request that
  the API sends to its client.

### skmtc-additional-operations

- **Versions:** 3.2.
- **Document:** a path with `additionalOperations`.
- **Skmtc:** leaves out each of these operations, with the issue
  `UNSUPPORTED_OPERATION_METHOD`.
- **Why:** Skmtc reads the methods that have a field of their own, and
  `query` in 3.2.

### skmtc-mutual-tls

- **Document:** a security scheme of the type `mutualTLS`.
- **Skmtc:** removes the scheme, with the issue `INVALID_SECURITY_SCHEME`.
  It keeps the operations that name it.
- **Why:** the connection carries the scheme, so generated code has
  nothing to send for it.

### skmtc-keyword-of-another-type

- **Severity:** `info`.
- **Document:** a schema with a `type`, and a keyword of another type.
  Examples: `minimum` in a string, `items` in an object, and `format` in a
  boolean. Where the `type` is a list, the keyword is of none of its types.
- **No case:** a schema with a `$ref` or with an `allOf` of one `$ref`.
  Skmtc reads the keyword with the schema that the `$ref` names.
  Also a `type` that Skmtc has no form for, such as `file`.
- **The rules:** the keyword says nothing about a value of the type of the
  schema.
- **Skmtc:** follows the rules. It reads the schema without the keyword,
  with the issue `UNEXPECTED_PROPERTY`.
- **Why a rule:** the `type` is frequently wrong. An object with `items`
  was probably meant as an array.
- **To change it:** correct the `type`, or remove the keyword.

The keywords of each type:

| Type | Keywords |
| --- | --- |
| string | `minLength`, `maxLength`, `pattern` |
| number and integer | `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum`, `multipleOf` |
| array | `items`, `minItems`, `maxItems`, `uniqueItems` |
| object | `properties`, `required`, `additionalProperties`, `minProperties`, `maxProperties` |

Skmtc reads `format` in a string, a number and an integer.

## Cases where Skmtc follows practice

### skmtc-properties-without-type

- **Document:** a schema with `properties` and no `type`.
- **The rules:** a value that is not an object is valid too.
- **Skmtc:** reads an object. In 3.0 it adds the issue
  `MISSING_OBJECT_TYPE`, at the level `debug`.
- **Documents:** 197 in 3.0, 102 in 3.1 and later.

### skmtc-items-without-type

- **Document:** a schema with `items` and no `type`.
- **The rules:** a value that is not an array is valid too.
- **Skmtc:** reads an array, with the issue `MISSING_ARRAY_TYPE`.
- **Documents:** 48.

### skmtc-nullable-enum-without-null

- **Document:** a nullable schema with an `enum` that does not list
  `null`.
- **The rules:** null is not valid: the enum does not list it.
- **Skmtc:** reads null as valid, because the schema says that it is
  nullable.
- **Documents:** 356.

### skmtc-nullable-in-3-1

- **Versions:** 3.1 and later.
- **Document:** `nullable: true`.
- **The rules:** 3.1 has no `nullable`, so null is not valid.
- **Skmtc:** reads null as valid, beside a `type` and beside a `$ref`.
- **To change it:** write the type `null`.
- **Documents:** 246 beside a `type`, 41 beside a `$ref`.

### skmtc-nullable-beside-single-allof

- **Document:** `nullable: true` beside an `allOf` of one `$ref`.
- **The rules:** null is valid only when the target accepts it.
- **Skmtc:** reads the target or null.
- **Why:** this spelling is how authors of 3.0 documents write a nullable
  reference.
- **Documents:** 175.

### skmtc-additional-properties-beside-allof

- **Document:** `additionalProperties: false` beside an `allOf`.
- **The rules:** the keyword sees only the properties beside it. Thus no
  value with a property of a member is valid.
- **Skmtc:** reads an object with the properties of each member and no
  others. An `allOf` can keep a `$ref` (see `parse.intersections`). That
  case has no decision: Skmtc closes only the member that the others
  merge into.
- **Documents:** 10. Ticket: skmtc/skmtc-generators#117.

## Cycles

A cycle is a schema that leads back to itself through `$ref`s. Skmtc
reports no parse issue for a cycle, so these rules are the way to find one
before a generator writes code for it. The rules look at the way back. It
goes through the members of an `allOf`, an `anyOf` or a `oneOf`, or through
a value. A value is a property or the items of an array.

A schema that holds a value of its own type, such as a tree, is no edge
case. Skmtc reads it with no loss, and Cake Shop Main has one. No rule
reports it.

`skmtc-member-of-itself`, `skmtc-variant-extends-union` and
`skmtc-required-cycle` give one result for each cycle, at its first schema
in the document.

A schema can lead back to itself through the members of an `allOf`, an
`anyOf` or a `oneOf` only, with no property between. Two rules find such a
cycle. `skmtc-variant-extends-union` finds a cycle that goes through an
`allOf` and through a union. `skmtc-member-of-itself` finds each other one.

For most such cycles, Skmtc reports no issue, and the Zod and TypeScript
generators write code that does not work. The TypeScript type refers to
itself (`TS2456`), and the Zod schema calls itself without end. Thus,
correct the document before a generator writes code for it.

One form is different. When each schema of the cycle is only an `allOf` of
one `$ref`, Skmtc reads a loop of `$ref`s. It removes those schemas and
reports `DANGLING_REF`.

### skmtc-member-of-itself

- **Severity:** `warn`.
- **Document:** a schema that has itself as a member, such as
  `{ "properties": { … }, "oneOf": [{ "$ref": "#/components/schemas/X" }] }`
  in the schema `X`. It is also two or more schemas that lead back
  through one keyword, such as an `allOf` in each.
- **The rules:** the schema has no meaning. To check a value, a validator
  must check the same schema again, without end.
- **Skmtc:** has no decided reading. For most forms it keeps each `$ref`
  of the cycle. A generator then gets a type that contains itself as a
  member. Most output languages cannot write that type.
- **To change it:** remove the member that is the schema itself. When it
  is the only member, remove the keyword that it is in. Skmtc removes a
  schema whose `oneOf`, `anyOf` or `allOf` has no member. For two or
  more schemas, remove one `$ref` of the cycle. When you cannot change the
  document, use an overlay.
- **Documents:** 5 of 17,607 APIs on Skmtc. Ticket: skmtc#815.

### skmtc-variant-extends-union

- **Severity:** `warn`.
- **Document:** a parent with a `oneOf` or an `anyOf` of its variants.
  Each variant has the parent in its `allOf`. Some tools write a
  tagged union in this form. The parent frequently has a `discriminator`.
- **The rules:** the schema has no meaning. A variant must be valid for
  the parent, and the parent must be valid for one variant, without end.
- **In practice:** each variant has the keywords that the parent has
  beside its union. The parent is one of its variants.
- **Skmtc:** has no decided reading. It keeps each `$ref` of the cycle, so
  a generator gets a type that contains itself as a member. Most output
  languages cannot write that type.
- **To change it:** move the `properties` and the `required` of the parent
  to a new base schema. Keep the union and the `discriminator` in the
  parent, because Skmtc reads a `discriminator` only beside a union. Then
  let each variant have the base in its `allOf`, in place of the parent.
  When the parent has no properties, remove the parent from the `allOf`
  of each variant. When you cannot change the document, use an overlay.
- **Documents:** 23 of 17,607 APIs on Skmtc. Ticket: skmtc#815.

### skmtc-required-cycle

- **Severity:** `warn`.
- **Document:** a cycle where each way back goes through a required
  property. A schema on the way that allows `null`, or a type other than
  `object`, ends the cycle. The rule does not report such a cycle.
- **The rules:** a valid value has no end, so no value that an API can send
  is valid.
- **Skmtc:** follows the rules. It does not change the schema.
- **To change it:** make one property of the cycle optional.

### skmtc-allof-member-in-cycle

- **Severity:** `info`.
- **Document:** a `$ref` in an `allOf` of two or more members. The target
  of the `$ref` leads back to the schema that has the `allOf`, through a
  property. Skmtc reads an `allOf` of one member as that member, so the
  rule does not report it.
- **Skmtc:** keeps the `$ref` and does not merge its target. A generator
  gets an intersection of the `$ref` and the other members. It does not get
  one object with the properties of each member.
- **To change it:** set `"parse": { "intersections": "merge" }` in the
  settings of `skmtc.config.json`. Skmtc then merges the target where it
  can. A merge that needs its own result removes the schema, with the issue
  `INVALID_SCHEMA`.

## Cases where the position decides

A schema can say one thing in one position and another thing in a second
position. A position is the schema of a parameter, of a header, or of a
media type of a request body or a response. For a media type of
OpenAPI 3.2, the `itemSchema` is a position too. The schema alone does not
say which meaning applies.

A request does not have a `readOnly` property. Thus a request does not
reach a schema that is only below such a property. In the same way, a
response does not reach a schema that is only below a `writeOnly` property.

Each rule here finds the form in the document. Its message describes the
case: what the document has, why that is a case, and what you can change.
The message does not say what Skmtc does. Each entry here has the decision
for its case, with its ticket. A rule follows each `$ref` from a
position to the schemas that the position reaches, through `properties`,
`items`, `additionalProperties`, `allOf`, `anyOf` and `oneOf`. It reports a
schema one time, with the first position that reaches it.

The rules read the operations of `paths`. They do not read callbacks,
because Skmtc does not read them.

### A model for a request and a model for a response

A schema with `readOnly` or `writeOnly` properties is two objects:

| Keyword | In a request | In a response | Example |
| --- | --- | --- | --- |
| `readOnly` | Left out | Present | `id` |
| `writeOnly` | Present | Left out | `password` |
| Neither | Present | Present | `name` |

This section is the decision of skmtc/skmtc#807. The record test
`core/parse/positionEdgeCases.test.ts` states what core does.

The decision has these rules:

1. A model with no `readOnly` or `writeOnly` property, on it or below it,
   is one model with its own name.
2. A model that only requests use loses its `readOnly` properties and keeps
   its name.
3. A model that only responses use loses its `writeOnly` properties and
   keeps its name.
4. A model has two forms only when requests and responses use it and the
   forms differ. Then a generator gets `<Name>Request` without the
   `readOnly` properties and `<Name>Response` without the `writeOnly`
   properties. It gets no `<Name>`.
5. Three kinds of schema are exceptions to rules 2 to 4. Such a schema is
   one model with its own name and each property, as the document has it.
   Each schema that it refers to is an exception too. The parse issue
   `SCHEMA_KEPT_AS_WRITTEN` gives the reason:
   - A place with no side refers to the schema
     (`skmtc-one-sided-component-used-without-side`).
   - A `$ref` points to a place in the schema
     (`skmtc-ref-into-schema-with-forms`).
   - A discriminator names a `readOnly` or a `writeOnly` property of the
     schema (`skmtc-one-sided-discriminator`).

The `required` list of each form leaves out the properties that the form
leaves out.

"Below it" is a schema that the model refers to. If `Order` has a
`Customer`, and `Customer` has a `readOnly` `id`, then `Order` has two
forms too. `OrderRequest` refers to `CustomerRequest`.

```yaml
# In the document. POST /records uses it in the request, and
# GET /records/{id} uses it in the response.
Record:
  type: object
  required: [id, name]
  properties:
    id: { type: string, readOnly: true }
    name: { type: string }

# What a generator gets by the decision.
RecordRequest:
  type: object
  required: [name]
  properties:
    name: { type: string }
RecordResponse:
  type: object
  required: [id, name]
  properties:
    id: { type: string, readOnly: true }
    name: { type: string }
```

### skmtc-request-and-response-forms

- **Severity:** `info`.
- **Document:** a schema of `components.schemas` that a request reaches
  and a response reaches, with a `readOnly` or a `writeOnly` property. The
  property is on the schema, or on a schema that it reaches.
- **Why it is a case:** the document is valid. The rules depend on the
  version. In OpenAPI 3.0 a request should not send a `readOnly` property,
  and a response should not send a `writeOnly` property. Thus the one
  schema describes two objects, which should not have the same properties.
  In OpenAPI 3.1 and 3.2 the keywords are annotations. A `writeOnly` value
  is never present when a client retrieves the object from the API. The
  API manages a `readOnly` value, and can ignore it in a request or treat
  it as an error. Thus the document does not say what the API does with a
  `readOnly` property of a request. The message names the properties of
  the schema.
- **To change it:** no change is necessary. To have one object for each
  schema, give the request its own schema without the `readOnly`
  properties. Or give the response its own schema without the `writeOnly`
  properties.
- **Decision (skmtc/skmtc#807):** a generator gets two models,
  `<Name>Request` and `<Name>Response`, and no `<Name>`. A schema that one
  of the next three rules reports too is an exception. It is one model, as
  the document has it.
- **Ticket:** skmtc/skmtc#807.

A `$ref` can point to a place in the schema that has a `readOnly` or a
`writeOnly` property, on it or below it. That is a use of the schema by
the side that has the `$ref`. A `$ref` to a place with no such property,
such as a plain string, is no use of the schema.

The rule reports nothing for these schemas:

- A schema that only requests reach, or that only responses reach. An
  example is a schema that a request reaches only through a `readOnly`
  property.
- A schema that no operation reaches.
- A schema with no such property, on it or below it.

Cake Shop Main has this case: requests and responses use its schema `Cake`.

### skmtc-one-sided-component-used-without-side

- **Severity:** `info`.
- **Document:** a schema of `components.schemas` that a request reaches,
  with a `readOnly` property on it or below it. A place with no side
  reaches the schema too. The same applies to a schema that a response
  reaches, with a `writeOnly` property. The message says which sides reach
  the schema, and names the first place with no side.
- **Also:** a position can have its schema in place, with such a property
  in it. A place with no side uses that schema too. An example is an entry
  of `components.requestBodies` that an operation and a webhook use. The
  result is at the schema, and the message names the position.
- **A place with no side:**
  - An operation of `webhooks`, and a callback. A callback in a callback
    is one too.
  - A schema of `components.schemas` that no side reaches.
  - Each other component that no operation of `paths` uses, such as an
    entry of `components.requestBodies` or `components.parameters`.
  - The schema of a position that a request and a response read: a media
    type of `components.mediaTypes` in OpenAPI 3.2.
  - A place in `paths` that is not the schema of a position. An example
    is a header in the `encoding` of a media type.
  - The value of `example`, `examples`, `default`, `enum`, `const` or an
    extension in a schema that a side reads.
- **A use:** a `$ref`, or a value of a discriminator `mapping` or
  `defaultMapping`, in each keyword of a schema. Such a place also uses
  each schema that the first schema refers to.
- **Why it is a case:** the document is valid. The API sends the request
  of a webhook and of a callback, and the client receives it. Thus
  "request" and "response" have the opposite direction there, and the
  specification does not say how `readOnly` and `writeOnly` apply. For a
  schema that no operation reaches, nothing says whether it is for a
  request or for a response. Thus the document does not say which
  properties the object has in that place.
- **To change it:** no change is necessary. To make each object plain, use
  a separate schema for the side. When requests and responses reach the
  schema, use a separate schema for the place with no side.
- **Decision (skmtc/skmtc#807):** the schema is one model, with its name
  and each property as the document has it. Each side gets that model
  also. So a request type can have a `readOnly` property. Each schema that
  this schema refers to is one model too. The parse issue
  `SCHEMA_KEPT_AS_WRITTEN` names the schema.
- **Limits:** a schema can stay as written only because a schema with a
  result refers to it. The rule reports the first schema, not each schema
  below it. A path item can be a `$ref` to `components.pathItems`. The
  rule reads its operations as operations of `paths`, and the parser does
  not read them. In OpenAPI 3.0 the rule does not read the keywords beside
  a `$ref`.
- **Ticket:** skmtc/skmtc#807.

A `$ref` can point to a place in the schema that has a `readOnly` or a
`writeOnly` property, on it or below it. That is a use of the schema by
the place that has the `$ref`.

### skmtc-ref-into-schema-with-forms

- **Severity:** `info`.
- **Document:** a `$ref` to a place in a schema. A value of a
  discriminator `mapping` or `defaultMapping` that points to one is a case
  too. The reference can be in each keyword of a schema. One of these is
  true:
  - The place has a `readOnly` or a `writeOnly` property, on it or below
    it.
  - The place is such a property.
  - The place has no such property, and the schema around it has.
  - The schema with the reference has such a property, and a side that
    uses that schema leaves the property out.
- **The place:** below a schema of `components.schemas`, or in the schema
  of a parameter, a header or a media type. Also an object that has the
  schema of a position, such as a parameter.
- **Example:** `$ref: '#/components/schemas/Record/properties/id'`, where
  `id` is `readOnly`.
- **No case:** a `$ref` to a schema of `components.schemas` by its name.
  Also a `$ref` between two schemas with no such property.
- **Why it is a case:** a request and a response can have different
  properties of such a place. The `$ref` does not say which of the two
  reads the place. When the place is such a property, the schema with the
  `$ref` has the keyword too. Nothing at the `$ref` shows that. A place
  with no such property is the same for a request and for a response. But
  a tool can read the schema around it as two objects. Then the place is
  there two times, and the `$ref` names one place.
- **To change it:** make the place a schema of `components.schemas`, and
  refer to it by its name. For a place that is such a property, a name
  does not remove the keyword. If the value does not have the keyword,
  refer to a schema without it. If it does, give the new schema a name
  that shows the keyword.
- **Decision (skmtc/skmtc#807):** the schema that has the place is one
  model, with each property as the document has it. So is the schema with
  the `$ref`. The `$ref` stays as written. Each schema that these schemas
  refer to is one model too. The parse issue `SCHEMA_KEPT_AS_WRITTEN`
  names each of them.
- **Ticket:** skmtc/skmtc#807.

### skmtc-required-of-one-sided-property-in-allof

- **Severity:** `warn`.
- **Document:** a `required` list that names a property, where another
  schema of the same object has that property as `readOnly`. A request
  reaches the object. The same applies to `writeOnly` and a response.
- **The same object:** the schema with an `allOf` and each member of the
  `allOf`, with each `$ref` followed. Also one member of an `anyOf` or a
  `oneOf`, together with the schema that has the union. That schema can be
  a member of the `allOf`.
- **No case:** a list and a property in one schema, which is the case of
  `skmtc-read-only-required-in-request`. Also a schema that only extends a
  schema with the case. The rule reports the case one time, at the schema
  that has the list and the property.
- **Why it is a case:** the rules are those of
  `skmtc-read-only-required-in-request` and
  `skmtc-write-only-required-in-response`. They depend on the version in
  the same way. Here the list and the property are in two schemas. Thus a
  reader of one schema does not see the case.
- **To change it:** if the side must have the property, remove the
  keyword. If not, use a separate schema for the side, without the name in
  `required`.
- **Decision (skmtc/skmtc#807):** the `required` lists of the object do
  not have the name in the model of that side.
- **Limits:** in OpenAPI 3.1 and 3.2 a schema can have `required` or
  `properties` beside a `$ref`. The rule does not read them there. Two
  schemas can each have the other in their `allOf`. They are one object,
  and the rule reports the case at each of the two.
- **Ticket:** skmtc/skmtc#807.

### skmtc-one-sided-property-redeclared-in-allof

- **Severity:** `info`.
- **Document:** one schema of an `allOf` has a property as `readOnly`.
  Another schema of the same object has the property again, without the
  keyword. A schema of the object is a member of the `allOf`, or the
  schema beside the `allOf`. A request reaches the object. The same
  applies to `writeOnly` and a response.
- **No case:** a schema that only extends a schema with the case. The rule
  reports the case one time, at the schema that has the two schemas.
- **Why it is a case:** the document is valid. The schemas describe one
  object, and each schema of an `allOf` applies to it. In OpenAPI 3.1 and
  3.2 one schema with the keyword is enough. A tool should then treat the
  property as one with the keyword (JSON Schema 2020-12). OpenAPI 3.0 has
  no rule for a keyword that only one of the schemas has. In each version
  the schema without the keyword does not show it. Thus a reader of that
  schema alone sees a property with no keyword.
- **To change it:** write the keyword in each schema that has the
  property, or in none.
- **Decision (skmtc/skmtc#807):** the model of that side keeps the
  property, and keeps its name in `required`.
- **Limits:** in OpenAPI 3.1 and 3.2 a schema can have `properties` beside
  a `$ref`. The rule does not read them there. Two schemas can each have
  the other in their `allOf`. They are one object, and the rule reports
  the case at each of the two.
- **Ticket:** skmtc/skmtc#807.

### skmtc-one-sided-discriminator

- **Severity:** `warn`.
- **Document:** a schema with a `discriminator` that a request reaches.
  The `discriminator` names a property that is `readOnly` in one of the
  schemas below. The same applies to `writeOnly` and a response.
  - The schema itself, or a schema of its `allOf`.
  - A member of its `oneOf` or `anyOf`, at each depth. The rule follows a
    `$ref`, an `allOf` and a union in a union.
  - A schema that a value of `mapping` or `defaultMapping` names.
  - A component with this component in its `allOf`, and each component
    that extends it. This applies to a `discriminator` at the top of a
    component.
- **No case:** the keyword of the other side. An example is a `writeOnly`
  discriminator property when only a request reaches the schema.
- **Why it is a case:** the discriminator property says which member a
  value is. Thus a value of the union needs it. In OpenAPI 3.0 a request
  should not send a `readOnly` property, so the two contradict. In OpenAPI
  3.1 and 3.2 the API manages a `readOnly` value, and can ignore it in a
  request or treat it as an error. A `writeOnly` value is never present
  when a client retrieves the object from the API.
- **With a `defaultMapping`:** in OpenAPI 3.2 the discriminator property
  can be optional when the `discriminator` has a `defaultMapping`. A value
  without the property is then the member of `defaultMapping`. Thus the
  document does not say whether the side can name another member.
- **To change it:** remove the keyword from the property. With a
  `defaultMapping`, remove it only if the side can name another member.
- **Decision (skmtc/skmtc#807):** the schema with the `discriminator` is
  one model, and so is each schema of the union. Each has its properties
  as the document has them. The parse issue `SCHEMA_KEPT_AS_WRITTEN` names
  each of them.
- **Limits:** the rule reads 4,096 schemas at most for one
  `discriminator`.
- **Ticket:** skmtc/skmtc#807.

### skmtc-binary-in-text-position

- **Severity:** `warn`.
- **Document:** a string with `format: binary` that a text position
  reaches. The string is the content of a file.
- **Why it is a case:** text can carry a file only in an encoded form,
  such as base64. OpenAPI has one form for bytes and one for a file in
  text. In OpenAPI 3.0 `format: binary` is a sequence of bytes, and
  `format: byte` is a base64 string. In OpenAPI 3.1 and 3.2
  `format: binary` is not a format of the specification. A file in a text
  format such as JSON has `contentEncoding` there. When a position for
  bytes reaches the string too, the one schema describes a file and a text
  value.
- **To change it:** for a file as text, write `format: byte` in OpenAPI
  3.0, and `contentEncoding: base64` in OpenAPI 3.1 and 3.2. For a file as
  bytes in a body, give the position a media type that can carry bytes.
  For a file as bytes in a parameter, send it in a request body with such
  a media type. The method must have a request body, as `post` and `put`
  do. For plain text, remove the `format`. Where the two kinds of position
  reach the string, give the text position its own schema.
- **Decision (skmtc/skmtc#806):** the parse issue
  `BINARY_IN_TEXT_POSITION` names the text position. The result depends on
  the other positions of the string:
  - Only text positions reach the string. It is a plain string.
  - A position for bytes reaches the string too. The string stays a file,
    in the text position also, because one schema gives one model.
- **Ticket:** skmtc/skmtc#806.

| Position | The value is |
| --- | --- |
| A parameter or a header, with a `schema` or a `content` | Text |
| A body with a JSON media type: `application/json`, a type that ends in `+json`, and the types for lines of JSON such as `application/x-ndjson` | Text |
| A body with `application/x-www-form-urlencoded` | Text |
| A body with `text/*` | Text |
| A body with an XML media type: `application/xml`, or a type that ends in `+xml` | Text |
| A body with `multipart/*` or `application/octet-stream` | Bytes |
| A body with another media type, such as `image/png` or `application/pdf` | Bytes |
| A body with `*/*` | Bytes |

The rule reports each string that a text position reaches. Its message
says which of the two cases the string is. The rule also reads the
operations of `webhooks`.

### skmtc-read-only-required-in-request

- **Severity:** `warn`.
- **Document:** a `readOnly` property that is in the `required` list of
  its object, in a schema that a request reaches. A request reaches the
  schema of each of its parameters and of each media type of its body.
- **Why it is a case:** the rules depend on the version. In OpenAPI 3.0 a
  client should not send a `readOnly` property in a request, and
  `required` has effect on the response only. Thus the list does not say
  the same thing for a request and for a response. In OpenAPI 3.1 and 3.2
  `readOnly` is an annotation, and `required` applies to each value. Thus
  a request must have the property. But the API manages the value, and can
  ignore it in a request or treat it as an error. The example of the
  specification is a PUT that sends a required `readOnly` property back.
  Thus the document does not say what the API does with the property of a
  request.
- **To change it:** if a client sets the property in a request, remove
  `readOnly`. If a request does not have the property, use a separate
  schema for the request, without the property. In OpenAPI 3.1 and 3.2, if
  a client only sends the value back, no change is necessary.
- **Decision (skmtc/skmtc#807):** the model that a request uses does not
  have the property. Its `required` list does not have the name.
- **Ticket:** skmtc/skmtc#807.

The rule reports each such property. A property can also be the
discriminator property of a union, or a property that another schema of an
`allOf` has again. Each of these is a case of its own rule too.

A property is `readOnly` when one of these has the keyword:

- The schema of the property.
- The schema that the `$ref` of the property leads to.
- A member of the `allOf` of the property, or the schema that such a member
  refers to. A member can have an `allOf` too.

A member of an `anyOf` or a `oneOf` is one choice only, so the rule does
not read the keyword there. In OpenAPI 3.1 and 3.2 the keyword can also be
beside the `$ref`. In OpenAPI 3.0 a keyword beside a `$ref` has no effect,
so the rule does not read it there.

The rule reads the `required` list of the object that has the property. It
does not read a `required` list of another member of an `allOf`.

The rule does not read the operations of `webhooks`, because there the API
sends the request.

Cake Shop Main has this case: its schema `Cake` is the body of
`post /cakes`, and the `required` list has the `readOnly` properties `id`
and `createdAt`.

### skmtc-read-only-in-request

- **Severity:** `info`.
- **Document:** a `readOnly` property that is not in `required`, in a
  schema that a request reaches.
- **Why it is a case:** the document is valid. In OpenAPI 3.0 a client
  should not send a `readOnly` property in a request. Thus the schema has
  a property that the request should not have. In OpenAPI 3.1 and 3.2 the
  API manages the value, and can ignore the property in a request or treat
  it as an error. The specification does not say whether a request should
  have it. Thus the document does not say whether a request has it.
- **To change it:** no change is necessary. To make the request plain, use
  a separate schema for it, without the property.
- **Decision (skmtc/skmtc#807):** the model that a request uses does not
  have the property.
- **Ticket:** skmtc/skmtc#807.

The rule reads the same forms as `skmtc-read-only-required-in-request`.

### skmtc-write-only-required-in-response

- **Severity:** `warn`.
- **Document:** a `writeOnly` property that is in the `required` list of
  its object, in a schema that a response reaches. A response reaches the
  schema of each of its headers and of each of its media types.
- **Why it is a case:** the rules depend on the version. In OpenAPI 3.0 a
  server should not send a `writeOnly` property in a response, and
  `required` has effect on the request only. Thus the list does not say
  the same thing for a request and for a response. In OpenAPI 3.1 and 3.2
  `writeOnly` is an annotation. The value is never present when a client
  retrieves the object from the API. But `required` applies to each value.
  Thus a response that retrieves the object cannot meet the list and the
  keyword.
- **To change it:** if a response must have the property, remove
  `writeOnly`. If not, use a separate schema for the response, without the
  property.
- **Decision (skmtc/skmtc#807):** the model that a response uses does not
  have the property. Its `required` list does not have the name.
- **Ticket:** skmtc/skmtc#807.

The rule reads `writeOnly` in the forms that
`skmtc-read-only-required-in-request` reads `readOnly` in.

### skmtc-write-only-in-response

- **Severity:** `info`.
- **Document:** a `writeOnly` property that is not in `required`, in a
  schema that a response reaches.
- **Why it is a case:** the document is valid. In OpenAPI 3.0 a server
  should not send a `writeOnly` property in a response. In OpenAPI 3.1 and
  3.2 the value is never present when a client retrieves the object from
  the API. Thus the schema has a property that such a response does not
  have.
- **To change it:** no change is necessary. To make the response plain,
  use a separate schema for it, without the property.
- **Decision (skmtc/skmtc#807):** the model that a response uses does not
  have the property.
- **Ticket:** skmtc/skmtc#807.

Cake Shop Main has this case: its schema `Cake` is in the responses of the
cake operations, and it has the `writeOnly` property `recipeNotes`.

## Cases with no rule

`skmtc lint` has no rule for these cases:

- An `allOf` where only one member allows null. Skmtc reads null as valid.
  By the rules it is not. 39 documents. The linter has no rule for it yet.
  Such a rule must read the schema that each member refers to. The rules
  for an `allOf` with a conflict do that.
- A `type` beside an `allOf` that keeps a `$ref` to a schema that allows
  null. The linter has no rule for it yet, for the same reason.
- A schema that is only a `$ref`, in a loop of such schemas. Skmtc removes
  what holds the `$ref`, with the issue `DANGLING_REF`. Its message names
  the loop.
- A `$ref` to another file or to a URL. Skmtc removes what holds it, with
  the issue `DANGLING_REF`. Bundle the files into one document first. The
  linter has no rule for it yet. When the other file is not there, the
  linter reports the reference as `invalid-ref`.

## Cake Shop Full

Cake Shop Full is one document that has each case of this page. It is
Cake Shop Main, the document with only what Skmtc supports, with one
schema or operation more for each case. Each of these has the key
`x-skmtc-edge-case` with the name of its case.

You can read it on Skmtc, as the API
[Cake Shop Full](https://skmtc.dev/skmtc/apis/cake-shop-full). Its source is
in the Skmtc repository, in `deno/cake-shop/full/`, in OpenAPI 3.0, 3.1 and
3.2. Use it to see what a generator writes for each case.

This table gives the place of each case in the document. Each name is a
link to that schema on Skmtc. A name that starts with `EdgeCase` is a
component schema, but `EdgeCaseMutualTls` is a security scheme. A name that
ends in `30` is only in the 3.0 document, and its link goes to the 3.0
revision. A name that ends in `31` is only in the 3.1 and 3.2 documents.

| Rule | In Cake Shop Full |
| --- | --- |
| `skmtc-empty-union` | [`EdgeCaseEmptyUnion`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseEmptyUnion) |
| `skmtc-not` | [`EdgeCaseUnionMemberLeftOut`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseUnionMemberLeftOut), [`EdgeCaseNot`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseNot) |
| `skmtc-exclusive-bound-number` | [`EdgeCaseNumericExclusiveMinimum30`](https://skmtc.dev/skmtc/apis/cake-shop-full/revisions/e94aa14b5d8a/schema?at=/components/schemas/EdgeCaseNumericExclusiveMinimum30) |
| `skmtc-allof-type-conflict` | [`EdgeCaseAllofMembersOfTwoTypes`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseAllofMembersOfTwoTypes) |
| `skmtc-allof-enum-conflict` | [`EdgeCaseAllofEnumsShareNoValue`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseAllofEnumsShareNoValue) |
| `skmtc-keyword-not-read` | [`EdgeCaseKeywordWithNoForm`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseKeywordWithNoForm), [`EdgeCaseDiscriminatorWithoutUnion`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseDiscriminatorWithoutUnion), [`EdgeCaseUnevaluatedPropertiesBesideAllof`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseUnevaluatedPropertiesBesideAllof) |
| `skmtc-keyword-without-type` | [`EdgeCaseStringKeywordWithoutType`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseStringKeywordWithoutType), [`EdgeCaseRequiredWithoutType`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseRequiredWithoutType) |
| `skmtc-required-boolean` | [`EdgeCaseRequiredBoolean`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseRequiredBoolean) |
| `skmtc-default-type-mismatch` | [`EdgeCaseDefaultStringOnNumber`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseDefaultStringOnNumber), [`EdgeCaseDefaultNullNotNullable`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseDefaultNullNotNullable) |
| `skmtc-enum-type-mismatch` | [`EdgeCaseIntegerEnumOfStrings`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseIntegerEnumOfStrings) |
| `skmtc-enum-null-without-nullable` | [`EdgeCaseEnumNullWithoutNullable`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseEnumNullWithoutNullable) |
| `skmtc-nullable-beside-ref` | [`EdgeCaseNullableBesideRef30`](https://skmtc.dev/skmtc/apis/cake-shop-full/revisions/e94aa14b5d8a/schema?at=/components/schemas/EdgeCaseNullableBesideRef30) |
| `skmtc-null-type-in-3-0` | [`EdgeCaseNullTypeMember30`](https://skmtc.dev/skmtc/apis/cake-shop-full/revisions/e94aa14b5d8a/schema?at=/components/schemas/EdgeCaseNullTypeMember30) |
| `skmtc-type-list-in-3-0` | [`EdgeCaseTypeList30`](https://skmtc.dev/skmtc/apis/cake-shop-full/revisions/e94aa14b5d8a/schema?at=/components/schemas/EdgeCaseTypeList30) |
| `skmtc-const-in-3-0` | [`EdgeCaseConst30`](https://skmtc.dev/skmtc/apis/cake-shop-full/revisions/e94aa14b5d8a/schema?at=/components/schemas/EdgeCaseConst30) |
| `skmtc-type-beside-single-ref` | [`EdgeCaseTypeBesideSingleAllofSameType`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseTypeBesideSingleAllofSameType), [`EdgeCaseTypeBesideSingleAnyofSameType`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseTypeBesideSingleAnyofSameType), [`EdgeCaseTypeBesideSingleAllofToNullable`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseTypeBesideSingleAllofToNullable), [`EdgeCaseNarrowingTypeBesideSingleAllof`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseNarrowingTypeBesideSingleAllof) |
| `skmtc-callbacks` | The operation `post /edge-cases/callbacks` |
| `skmtc-additional-operations` | The path `/edge-cases/additional-operations`, in 3.2 |
| `skmtc-mutual-tls` | [`EdgeCaseMutualTls`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/securitySchemes/EdgeCaseMutualTls) |
| `skmtc-keyword-of-another-type` | [`EdgeCaseKeywordOfAnotherType`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseKeywordOfAnotherType) |
| `skmtc-properties-without-type` | [`EdgeCasePropertiesWithoutType30`](https://skmtc.dev/skmtc/apis/cake-shop-full/revisions/e94aa14b5d8a/schema?at=/components/schemas/EdgeCasePropertiesWithoutType30), [`EdgeCasePropertiesWithoutType31`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCasePropertiesWithoutType31) |
| `skmtc-items-without-type` | [`EdgeCaseItemsWithoutType`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseItemsWithoutType) |
| `skmtc-nullable-enum-without-null` | [`EdgeCaseNullableEnumWithoutNull`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseNullableEnumWithoutNull) |
| `skmtc-nullable-in-3-1` | [`EdgeCaseNullableBesideRef31`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseNullableBesideRef31), [`EdgeCaseNullableBesideType31`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseNullableBesideType31) |
| `skmtc-nullable-beside-single-allof` | [`EdgeCaseNullableBesideSingleAllof`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseNullableBesideSingleAllof) |
| `skmtc-additional-properties-beside-allof` | [`EdgeCaseAdditionalPropertiesFalseBesideMergingAllof`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseAdditionalPropertiesFalseBesideMergingAllof), [`EdgeCaseAdditionalPropertiesFalseBesideKeptRefAllof`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseAdditionalPropertiesFalseBesideKeptRefAllof) |
| `skmtc-member-of-itself` | [`EdgeCaseSchemaMemberOfItself`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseSchemaMemberOfItself) |
| `skmtc-variant-extends-union` | [`EdgeCaseVariantExtendsItsUnion`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseVariantExtendsItsUnion) |
| `skmtc-required-cycle` | [`EdgeCaseRequiredCycle`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseRequiredCycle) |
| `skmtc-allof-member-in-cycle` | [`EdgeCaseAllofMemberLeadsBack`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseAllofMemberLeadsBack) |
| `skmtc-binary-in-text-position` | The operation `post /edge-cases/binary-in-text-position` |
| `skmtc-read-only-required-in-request` | The operation `post /edge-cases/read-only-required-in-request` |
| `skmtc-read-only-in-request` | The operation `post /edge-cases/read-only-in-request` |
| `skmtc-write-only-required-in-response` | The operation `get /edge-cases/write-only-required-in-response` |
| `skmtc-write-only-in-response` | The operation `get /edge-cases/write-only-in-response` |
| `skmtc-request-and-response-forms` | The schema of the operation `post /edge-cases/request-and-response-forms` |
| `skmtc-ref-into-schema-with-forms` | The operation `post /edge-cases/ref-into-schema-with-forms` |
| `skmtc-one-sided-component-used-without-side` | The schema of the operation `post /edge-cases/one-sided-component-used-without-side` |
| `skmtc-required-of-one-sided-property-in-allof` | The schema of the operation `post /edge-cases/required-of-one-sided-property-in-allof` |
| `skmtc-one-sided-property-redeclared-in-allof` | The schema of the operation `post /edge-cases/one-sided-property-redeclared-in-allof` |
| `skmtc-one-sided-discriminator` | The schema of the operation `post /edge-cases/one-sided-discriminator` |
| `skmtc-type-beside-union-excludes-member` | [`EdgeCaseTypeBesideUnionExcludesMember`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseTypeBesideUnionExcludesMember) |
| `skmtc-type-beside-union-excludes-each-member` | [`EdgeCaseTypeBesideUnionExcludesEachMember`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseTypeBesideUnionExcludesEachMember) |
| No rule | [`EdgeCaseAllofOneMemberAllowsNull`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseAllofOneMemberAllowsNull), [`EdgeCaseTypeBesideKeptRefToNullable`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseTypeBesideKeptRefToNullable), [`EdgeCaseRefToAnotherFile`](https://skmtc.dev/skmtc/apis/cake-shop-full/schema?at=/components/schemas/EdgeCaseRefToAnotherFile) |

## See also

- [`skmtc lint`](./cli/lint.md): the command that runs the rules.
- [Error codes](./error-codes.md): the issues that a run reports.
