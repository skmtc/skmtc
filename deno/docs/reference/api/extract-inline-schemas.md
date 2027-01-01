# extractInlineSchemas

> A step for before generation. It moves each inline schema that needs a
> name into `components.schemas`, and puts a `$ref` to the schema in its
> place.

A generator gets a component as a model with a `ref`. It gets an inline
schema as a value with no name, and each generator must then make a name
for it. After this step, an inline object, enum, union or intersection is a
component, and each generator gets it with the same `ref`. So is the root
schema of a body or a response, whatever its kind.

No host calls this step yet. `skmtc generate` and the server do not use it.

## The parser extracts, and the step writes the result

The parser extracts these schemas in each run, when it reads a document.
Thus a generator gets an object, enum, union or intersection as a model,
with or without this step. It also gets the `schema` of each media type as
a model. The parser changes only the parsed document, and
not the document that you gave.

This step has no rules of its own. It runs the parser, and reads which
positions the parser gave a `$ref` and with which key. It then writes the
same change into a copy of the document, and as an Overlay. Call it when you
need the changed document or the Overlay.

The parser extracts some schemas that the step cannot write, because they
have no position in the document:

- **A schema of a merged `allOf`.** The parser merges the members of an
  `allOf` into one schema. An inline property of that schema is in a
  member, or in the target of a `$ref` member. The schema itself does not
  have it.
- **A schema below a wrapper with one member.** The parser reads `anyOf`
  with an object and `{ type: 'null' }` as that object. Its position for a
  property of the object has no member index.
- **A schema in `unevaluatedProperties`.** The parser reads the keyword as
  `additionalProperties`.

The parser makes each of these a component in each run, with the same key.
The document and the Overlay of the step do not have them.

The step also leaves these schemas in place:

- **A schema with a parse error at or below it.** The step then does not
  change the position of the issue. The parser removes the same operations
  and components with and without the step.
- **A scalar, or a schema with no type, that is the schema of `*/*`.** A
  string, a number or a boolean under `*/*` is not a JSON body, with or
  without an `enum`. A schema with no type (`{}`) does not say that the body
  is JSON. The parser makes the schema a component, and still does not read
  the body as JSON. In the document, a `$ref` under `*/*` is a JSON body. Thus the step does not
  write one there.

An issue in an extracted schema is at the position where the author wrote
the schema.

The parser can remove an operation, a webhook, a parameter of a path item
or a component. It then also removes the schemas that it extracted from
it. If another place has a `$ref` to one of those schemas, the parser
removes that place too.

A union can have `type`, `properties` or `required` next to its `oneOf` or
`anyOf`. The parser merges those keywords into each member. A member that
the merge does not change stays as the document has it. A `$ref` member
is then a `$ref` to its component, and the parser makes no copy of the
component.

A member that the merge changes is a new schema with no
position in the document. The parser makes it a component, and the step
does not move it. Its key has `merged` before its index:
`Pet_properties_owner_anyOf_merged_1`. Thus the components are the same
with and without the step.

## The origin of a moved schema

A generator reads
[`OasRef.origin`](oas-ref.md#origin-document--structure--root) to learn
where the schema of a reference comes from. The step keeps that origin. It
writes the extension `x-skmtc-extracted` on each schema that it moves, with
the origin as the value:

```json
{
  "components": {
    "schemas": {
      "GetApiUsersResponse": {
        "type": "array",
        "items": { "$ref": "#/components/schemas/GetApiUsersResponse_items" },
        "x-skmtc-extracted": "root"
      },
      "GetApiUsersResponse_items": {
        "type": "object",
        "x-skmtc-extracted": "structure"
      }
    }
  }
}
```

| Value | The schema |
| --- | --- |
| `structure` | An object, a union, an intersection, or an enum of two values or more |
| `root` | An array or a scalar that is the `schema` of a media type |

The parser reads the extension. Thus a reference to a moved schema keeps
its `origin` in a parse of the changed document. A component with no such
extension, or with another value, has the origin `document`.

The step leaves some schemas in place, such as a schema of a merged
`allOf`. The parser extracts each of these again in each run, and gives it
its origin.

## Source

`skmtc/deno/core/extract/extractInlineSchemas.ts`

## Request and response forms

The parser reads a component that a request and a response share as two
components, when it has a `readOnly` or a `writeOnly` property. See
[Request and response forms](../../concepts/the-three-phases.md#request-and-response-forms).
The step writes that change too, before it moves the inline schemas:

- Each form is a component: `RecordRequest` and `RecordResponse`.
- Each `$ref` to `Record` points at the form of its side.
- The step removes `Record`, unless a place without a side refers to
  it. A webhook, a callback and a component that no operation uses are
  such places.
- A component changes in its place only when every reference to it has
  the same side. Then it loses its `readOnly` or its `writeOnly`
  properties.
- One side and a place without a side can use the same component. That
  component stays as written, and gets one form: `RecordRequest` or
  `RecordResponse`.

Each form has the extension `x-skmtc-form`, with the key of the
component that the author wrote and the side:

```json
{
  "components": {
    "schemas": {
      "RecordRequest": {
        "type": "object",
        "properties": { "name": { "type": "string" } },
        "x-skmtc-form": { "source": "Record", "side": "request" }
      }
    }
  }
}
```

The parser reads the extension. Thus a parse of the changed document
gives the same [`OasRef.form`](oas-ref.md#form) and the same locations
of parse issues.

## Signature

Import it from `@skmtc/core/extractInlineSchemas`.

```ts fragment
export const extractInlineSchemas: (args: {
  document: OpenAPIV3.Document
}) => {
  document: OpenAPIV3.Document
  overlay: ExtractionOverlay | undefined
  extracted: { key: string; pointer: string }[]
  forms: Record<string, { source: string; side: 'request' | 'response' }>
}
```

## Parameters

### `document`

An OpenAPI 3.0, 3.1 or 3.2 document, as plain JSON. The step does not change
it. Convert a Swagger 2 document first.

The step reads the document as a file has it. One object at two places
moves from each place. A document that has an object inside itself stops
the step with an error. Write such a cycle as a `$ref`.

## Result

### `document`

A copy of the document, with each schema that the step moved as a component.

### `overlay`

An [OpenAPI Overlay](https://spec.openapis.org/overlay/v1.1.0.html) of
version 1.1 that makes the same change to the document that you gave. It is
`undefined` when the step moved nothing. Each schema has five actions:

1. `update` adds an empty component with the key.
2. `copy` copies the schema into the component.
3. `update` writes the extension `x-skmtc-extracted` on the component.
4. `remove` removes each member of the schema in its old place.
5. `update` puts the `$ref` in the old place.

A `$ref` can point to a place below a schema that moves. The step gives it
the place that its target moves to:
`#/components/schemas/GetApiUsersResponse/properties/address`. The step
reads a `$ref` with percent escapes (`%7Bid%7D`) as the pointer that it
names. The Overlay has one `update` for each such `$ref`, before the actions
of the schemas.

The actions of a moved schema hold no schema. An edit to such a schema in
the source document does not make the Overlay wrong. A schema that the
source document adds or removes does.

The actions of the request and response forms come first, and they hold
schemas:

1. For each schema that changes in its place, a `remove` of its members
   and an `update` with the new schema.
2. For each form, an `update` that adds the component, with the
   extension `x-skmtc-form`.
3. For each component that the forms replace, a `remove`.

An edit in the source document to a component with a form makes
these actions wrong. Run the step again.

The Overlay applies to the document that you gave to the step. If you
converted a Swagger 2 document first, the Overlay does not apply to the
Swagger 2 file.

### `extracted`

One entry for each schema that the step moved, in the order of the parse: a
schema comes after the schemas below it. `key` is its key in
`components.schemas`. `pointer` is the JSON pointer of its old place. A
schema that the parser removed has no entry. The old place of a schema
in a form is in the form: `#/components/schemas/RecordRequest/properties/owner`.

### `forms`

One entry for each request form and response form that the step wrote,
by the key of the form. `source` is the key of the component that the
author wrote, and `side` is `'request'` or `'response'`.

## Which schemas the parser reads

The parser reads each position of the document that holds a schema. These
are the parameters, request bodies, responses and headers of `paths` and
of webhooks. The entries of `components` and the schemas below all of
those are positions too. A
parameter, a request body, a response or a header that is a `$ref` stays as
it is. A `$ref` with keywords next to it stays a `$ref` too.

## Which schemas move

| Schema | Moves |
| --- | --- |
| An object. A map and an object with no properties are objects too. | Yes |
| An `enum` with two values or more | Yes |
| A union: `oneOf` or `anyOf` with two members or more, not counting `{ type: 'null' }` | Yes |
| An intersection | Yes |
| The `schema` of a media type, whatever its kind | Yes, but not a scalar or a schema with no type under `*/*` |
| A scalar at any other place | No |
| An array at any other place. The parser reads its `items`. | No |
| A schema with no type and no `properties`, at any other place | No |
| An `enum` with one value, and an `enum` of booleans, at any other place | No |
| A `$ref`, with or without keywords next to it | No |
| A schema in `components.schemas` itself | No |
| A schema that a `$ref` of the document points at | No |

A `$ref` can point at an inline schema:
`#/components/schemas/Pet/properties/owner`. That schema is already a model,
the target of the `$ref`. It does not become a component. The parser puts
the same `$ref` in its place, so `Pet` and each other schema with that
`$ref` use one model. A schema below it moves, with a key from its pointer:
`Pet_properties_owner_properties_home`.

A parse error in that schema has the effect of an error in a component. The
parser removes the schema and each place that uses it. The operation or
component that has the schema is one of those places. Without the `$ref`,
the schema of a response is inline, and the parser removes only the
property that has the error. With a `$ref` to it from a second operation,
the parser removes the two operations.

The parser parses the schema first, and decides from the result. Thus the
rule is about what the schema is, and not about how its author wrote it:

- `anyOf` with an object and `{ type: 'null' }` is an object that can be
  null, and moves. So does `oneOf` or `allOf` with one object.
- `anyOf` with a `$ref` and `{ type: 'null' }` is a `$ref`, and stays.
- An `allOf` that the parser merges into an object is an object, and moves.
  One that it merges into a string stays, unless it is the `schema` of a
  media type.
- A key of `settings.parse` can make the parser read a schema as another
  kind. The rule then applies to that kind.

## Keys

| Place | Key |
| --- | --- |
| The request body of `POST /users` | `CreateApiUsersBody` |
| The response of the primary success code | `CreateApiUsersResponse` |
| Another response | `CreateApiUsers404Response`, `CreateApiUsersDefaultResponse` |
| A second media type of one body | `CreateApiUsersBodyMultipartFormData` |
| A parameter of an operation | `ListApiUsersStatusParam` |
| A parameter of a path item | `ApiUsersIdStatusParam` |
| A header of a response | `ListApiUsersResponseXRateLimitHeader` |
| `components.parameters.Filter` | `FilterParam` |
| `components.headers.RateLimit` | `RateLimitHeader` |
| `components.requestBodies.User` | `UserBody` |
| `components.responses.NotFound` | `NotFoundResponse` |
| A schema below another | `CreateApiUsersBody_properties_address` |
| The items of an array that is a response | `GetApiUsersResponse_items` |

- The name of the operation is that of `toEndpointNameOf`, with a capital
  first letter.
- The primary success code is the one that `toSuccessResponseCode` gives.
- When a body has two media types or more, one keeps the plain key. The
  step looks for `application/json`, then for a media type that is JSON,
  then for `*/*`. If the body has none of them, its first media type keeps
  the plain key.
- A media type that does not keep the plain key adds its name. `*/*` has
  no letters, so it adds `Any`: `CreateApiUsersBodyAny`.
- The `itemSchema` of a 3.2 media type adds `Item`:
  `GetApiEventsResponseItem`.
- A schema below another has the key of that one, and then its steps, as
  `toModelName` joins a pointer.
- A member of a union has the index that the document gives it. The parser
  takes `{ type: 'null' }` out of a union, and the other members keep their
  index. After a `null` member, the first key is `Pet_properties_owner_anyOf_1`.
- The parser reads a union in a union as one union. A member of the inner
  union has the steps of its pointer: `Pet_properties_owner_anyOf_1_anyOf_0`.
- An `allOf` can merge a union with a union. A member then has the index of
  each of the two members that made it: `Pet_allOf_properties_owner_anyOf_1_0`.
- The parser merges the keywords next to a union into each member, and it
  merges the `allOf` of a member. A member that this merge changes has
  `merged` before its index: `Pet_properties_owner_anyOf_merged_1`. A schema
  below it has that key first: `Pet_properties_owner_anyOf_merged_1_properties_home`.
  A list has no key `merged`, so no schema of the document has this key.
- A step that has a character other than a letter or a digit gets a hash.
  Thus `user_id` and `userId` give two keys.
- A key that a component of the document has gets a counter:
  `CreateApiUsersBody2`. So does a key that two positions want.
- A schema below a body, a response or a parameter has the key that this
  one gets. Below `CreateApiUsersBody2`, the key is
  `CreateApiUsersBody2_properties_address`.
- An array body has the key of the body: `GetApiUsersResponse`. Its items
  have a key below that one: `GetApiUsersResponse_items`.
- A key has 120 bytes at most, as UTF-8. A generator names a file after a
  model, and a file name has 255 bytes at most.
- A longer key keeps its first part and its last steps, as many as fit. It
  has a hash of the whole key between them:
  `CreateApiV1AccountsAccountBody_1kq1kgs_properties_treasury_properties_tosAcceptance`.
- A key can have a `/`, a `~` or a `%` in it. The name of a component can
  have one, and so can a response code such as `4XX/5XX`. The `$ref` to the
  key has `~1`, `~0` or `%25` in that place.
- The counter has no mark before it. If a component has the key
  `Pet_properties_a`, the property `a` of `Pet` gets `Pet_properties_a2`.
  A property `a2` of `Pet` then gets `Pet_properties_a22`.
- A parameter has the name that its `name` gives, and not its `in`.

A generator names the component as it names each component: its
`toIdentifierName` gets the `ref`. To give a schema another key, move it
into `components.schemas` in an Overlay of your own, before this step.

## Stability

The same document gives the same result. A document that the step has read
gives itself back, with nothing in `extracted`.
