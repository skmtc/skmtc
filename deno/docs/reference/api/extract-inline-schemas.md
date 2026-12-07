# extractInlineSchemas

> A step for before generation. It moves each inline schema that needs a
> name into `components.schemas`, and puts a `$ref` to the schema in its
> place.

A generator gets a component as a model with a `ref`. It gets an inline
schema as a value with no name, and each generator must then make a name
for it. After this step, an inline object, enum, union or intersection is a
component, and each generator gets it with the same `ref`.

No host calls this step yet. `skmtc generate` and the server do not use it.

## Source

`skmtc/deno/core/extract/extractInlineSchemas.ts`

## Signature

```ts
import { extractInlineSchemas } from '@skmtc/core/extractInlineSchemas'

export const extractInlineSchemas: (args: {
  document: Record<string, unknown>
  infix?: string
}) => {
  document: Record<string, unknown>
  overlay: ExtractionOverlay | undefined
  extracted: { key: string; pointer: string }[]
}
```

## Parameters

### `document`

An OpenAPI 3.0, 3.1 or 3.2 document, as plain JSON. The step does not change
it. Convert a Swagger 2 document first.

### `infix`

The text between the verb and the path in the name of an operation. The
default is `Api`, which gives `CreateApiUsersBody`. An empty string gives
`CreateUsersBody`. `toEndpointNameOf` takes the same value, so the key of a
body starts with the name of its operation.

## Result

### `document`

A copy of the document, with each schema that the step moved as a component.

### `overlay`

An [OpenAPI Overlay](https://spec.openapis.org/overlay/v1.1.0.html) of
version 1.1 that makes the same change to the document that you gave. It is
`undefined` when the step moved nothing. Each schema has four actions:

1. `update` adds an empty component with the key.
2. `copy` copies the schema into the component.
3. `remove` removes each member of the schema in its old place.
4. `update` puts the `$ref` in the old place.

The actions hold no schema. An edit to a schema in the source document does
not make the Overlay wrong. A schema that the source document adds or
removes does.

The Overlay applies to the document that you gave to the step. If you
converted a Swagger 2 document first, the Overlay does not apply to the
Swagger 2 file.

### `extracted`

One entry for each schema that the step moved, in the order of the moves.
`key` is its key in `components.schemas`. `pointer` is the JSON pointer of
its old place.

## Which schemas the step reads

- The schema of each media type of the request body of each operation in
  `paths`.
- The schema of each media type of each response of each operation in
  `paths`.
- Each schema in `components.schemas`.
- The schemas below those: `properties`, `items`, `prefixItems`,
  `additionalProperties`, `unevaluatedProperties`, and the members of
  `oneOf`, `anyOf` and `allOf`.

The step does not read parameters, headers, webhooks, callbacks, or the
request bodies and responses in `components`. A request body or a response
that is a `$ref` stays as it is.

## Which schemas move

| Schema | Moves |
| --- | --- |
| An object with `properties` | Yes |
| An `enum` with two values or more | Yes |
| `oneOf` or `anyOf` with two members or more, not counting `{ type: 'null' }` | Yes |
| `allOf` with two members or more | Yes |
| A scalar | No |
| An array. The step reads its `items`. | No |
| A map: `additionalProperties` and no `properties` | No |
| An `enum` with one value, and an `enum` of booleans | No |
| `allOf` with one member | No |
| A member of `allOf`. The parser merges it into the schema that has it. | No |
| A schema in `components.schemas` itself | No |

The step reads the document as its author wrote it. The parser can read a
schema as another kind, by the keys of `settings.parse`. The step does not
know those keys.

## Keys

| Place | Key |
| --- | --- |
| The request body of `POST /users` | `CreateApiUsersBody` |
| The response of the primary success code | `CreateApiUsersResponse` |
| Another response | `CreateApiUsers404Response`, `CreateApiUsersDefaultResponse` |
| A second media type of one body | `CreateApiUsersBodyMultipartFormData` |
| A schema below another | `CreateApiUsersBody_properties_address` |
| The items of an array that is a response | `GetApiUsersResponse_items` |

- The name of the operation is that of `toEndpointNameOf`, with a capital
  first letter.
- The primary success code is the one that `toSuccessResponseCode` gives.
- When a body has two media types or more, one keeps the plain key. The
  step looks for `application/json`, then for a media type that is JSON,
  then for `*/*`. If the body has none of them, its first media type keeps
  the plain key.
- A schema below another has the key of that one, and then its steps, as
  `toModelName` joins a pointer.
- A step that has a character other than a letter or a digit gets a hash.
  Thus `user_id` and `userId` give two keys.
- A key that a component has already gets a counter: `CreateApiUsersBody2`.
  The step reads the operations of `paths` first, and then
  `components.schemas`.

A generator names the component as it names each component: its
`toIdentifierName` gets the `ref`. To give a schema another key, move it
into `components.schemas` in an Overlay of your own, before this step.

## Stability

The same document gives the same result. A document that the step has read
gives itself back, with nothing in `extracted`.
