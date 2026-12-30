# OAS document model

> The parsed OpenAPI v3 document and its components: `OasDocument`,
> `OasOperation`, `OasResponse`, `OasParameter`, `OasRequestBody`,
> `OasHeader`, `OasMediaType`, `OasExample`, and `OasComponents`. These
> are what the Parse phase produces and what generators read during
> Generate.

The OAS object model is a flat collection of sibling classes, each
carrying an `oasType` discriminator. There is **no shared base class
hierarchy** — the same design that applies to [OasSchema variants](oas-schema-variants.md)
applies here. Most generator-facing parameters are typed as
`X | OasRef<'x'>` because parsed OAS components may be either inline
or refs.

## Source

`skmtc/deno/core/oas/`

| Class | File |
|-------|------|
| `OasDocument` | `document/Document.ts` |
| `OasOperation` | `operation/Operation.ts` |
| `OasResponse` | `response/Response.ts` |
| `OasParameter` | `parameter/Parameter.ts` |
| `OasRequestBody` | `requestBody/RequestBody.ts` |
| `OasHeader` | `header/Header.ts` |
| `OasMediaType` | `mediaType/MediaType.ts` |
| `OasExample` | `example/Example.ts` |
| `OasComponents` | `components/Components.ts` |

## OasDocument

The top-level parsed OpenAPI v3 document.

```ts
class OasDocument {
  oasType: 'openapi'
  openapi: string                          // version string, e.g., '3.0.3'
  info: OasInfo
  operations: OasOperation[]                // flattened paths → operations
  servers: OasServer[]
  components: OasComponents
  tags: OasTag[]
  security: OasSecurityRequirement[]
  externalDocs: Maybe<OasExternalDocs>      // nothing when left out
  $self: Maybe<string>                      // OpenAPI 3.2
  extensionFields: Record<string, unknown>

  constructor(args: { ... })

  toTag(name: string): Maybe<OasTag>
  toJSON(): object
}
```

### Properties

A value that the document can leave out is a `Maybe`: a `Present` with the
value, or `nothing`. It is never `undefined` or `null`.

A flag has a default, so it is a plain `boolean`. Examples are `required`,
`deprecated`, `explode`, `nullable` and `readOnly`. A flag that the document
leaves out has its default, and `toJSON()` does not write it. Four flags of
an [`OasRef`](oas-ref.md#keywords-next-to-the-reference-getters) are the
exception.

A collection that the document leaves out is empty, never `undefined`. Thus
`servers`, `tags` and `security` are `[]`, and `extensionFields` is `{}`.
`components` holds an empty record for each component type. At the root of a
document, an empty `security` and no `security` have the same meaning.

The classes below the document root include `OasOperation`, `OasResponse`
and the schema classes. For these defaults, they share one frozen empty
record and one frozen empty array. Their collection fields are `Readonly`,
so the compiler refuses a write. To change a collection, make a new one.

A `title`, `description` or `summary` on any OAS class is `Maybe<string>`. It
is `nothing` (from `@skmtc/core`) when the document leaves it out, gives `''`,
or gives only whitespace. Thus a generator never writes an empty doc comment.

A text that is present has no whitespace around it. The parser removes the
spaces and the line breaks before and after the text. The whitespace inside
the text stays, line breaks included. A generator adds the line breaks that
its output needs, and does not trim.

The parsers make each `Maybe` value where they read the document. An OAS
class stores the values it gets, and its constructor does not accept
`undefined` for a `Maybe` input.

To make an instance yourself, give each `Maybe` input a `Present` or
`nothing`:

```ts
new OasTag({ name: 'pets', description: new Present('Pets of the store'), summary: nothing })
```

A test can use the entry `@skmtc/core/testing`. Its `fillers` object has an
object for each class, with all the `Maybe` inputs of that class as
`nothing`. Put it first, then add the inputs that you set:

```ts
import { Present } from '@skmtc/core/Nothing'
import { OasString } from '@skmtc/core/OasString'
import { fillers } from '@skmtc/core/testing'

new OasString(fillers.OasString)
new OasString({ ...fillers.OasString, format: new Present('email') })
```

You cannot change the fillers. The entry is for tests only: `@skmtc/core`
does not use it. The class stores a text as you give it, so trim the text
first if it can have whitespace around it.

A `Maybe` renders in a template literal: a `Present` writes its value, and
`nothing` writes `''`. Do not test a `Maybe` with a truthiness test, `??`,
`===` or `Array.isArray`: a `Present` and `nothing` are objects. Call `map`,
`or` or `valueOr`, which
[Stringable composition](../../concepts/stringable-composition.md) describes.
To get only a yes or no, call `isNothing()`.

`toJSON()` writes the value of a `Present` and leaves a `nothing` field out.
An `OasRef` gives the keywords next to a reference in the same form. Thus
`ref.description` is a `Maybe<string>`, as on a schema.

#### `operations: OasOperation[]`

The operations are flattened — the OAS paths-and-methods nesting is
folded into a single array. Each entry carries its `path` and
`method` as properties.

This is the entry point for **operation generators**. They iterate
`document.operations` and register one Projection per operation.

```ts
for (const operation of document.operations) {
  if (operation.method === 'post') {
    // ...
  }
}
```

#### `components: OasComponents`

The reusable components (schemas, parameters, responses, etc.). This is
where `OasRef` lookups land when `resolve()` is called.

This is the entry point for **model generators**. They iterate
`document.components.schemas` (or another component dictionary) and
register one Projection per component.

```ts
for (const [refName, schema] of Object.entries(document.components.schemas)) {
  // register a model Projection for this schema
}
```

#### `info: OasInfo`

The `info` block from the OAS document. Useful metadata: title,
version, description. Sometimes referenced when rendering a generated
file header. `title` and `version` are strings. `description`,
`termsOfService`, `contact` and `license` are `Maybe` values, and so is
each field of the contact and of the license:

```ts
const email = document.info.contact.map(contact => contact.email)
// → Maybe<string>
```

### Methods

#### `toTag(name: string): Maybe<OasTag>`

The tag that the document declares with this name, or `nothing` when it
declares none. An operation names its tags in `operation.tags`, and the
document describes them in `tags`:

```ts
const description = document.toTag('pets').map(tag => tag.description)
// → Maybe<string>
```

When the document declares a name twice, the first tag is the result.

#### `toJSON(): object`

`toJSON` writes the document for `JSON.stringify`. Generator code rarely
calls it: it reads the parsed model from the properties.

The classes have no `toJsonSchema` method. Core's tests write a class back
out as OpenAPI JSON with one function, `core/test/toJsonSchema.ts`. The
package does not publish that file.

## OasOperation

The most-used class for operation generators. Represents one endpoint
(path + method + spec metadata).

```ts
class OasOperation {
  oasType: 'operation'
  path: string                                          // e.g., '/users/{id}'
  method: Method                                        // 'get' | 'post' | 'put' | ...
  pathItem: Maybe<OasPathItem>                                 // nothing when the path item says nothing
  operationId: Maybe<string>                                   // nothing when left out
  summary: Maybe<string>                                       // nothing when left out or blank
  description: Maybe<string>                                   // nothing when left out or blank
  tags: readonly string[]                                      // [] when left out
  parameters: readonly (OasParameter | OasRef<'parameter'>)[]  // [] when left out
  requestBody: Maybe<OasRequestBody | OasRef<'requestBody'>>   // nothing when left out
  responses: Record<string, OasResponse | OasRef<'response'>>
  security: Maybe<OasSecurityRequirement[]>                    // as written; nothing: the root's applies
  servers: Maybe<OasServer[]>                                  // as written; nothing: the path item's or root's apply
  deprecated: boolean                                          // false when left out
  externalDocs: Maybe<OasExternalDocs>                         // nothing when left out
  extensionFields: Readonly<Record<string, unknown>>           // {} when left out

  constructor(args: { ... })

  // Body & response helpers
  toRequestBody<V>(map: (args: ToRequestBodyMapArgs) => V, mediaType?: string): Built<V> | Nothing
  toRequestBodySchema(mediaType?: string): Maybe<OasRef<'schema'>>
  toSuccessResponse(): Maybe<OasResponse | OasRef<'response'>>
  toSuccessSchema(mediaType?: string): Maybe<OasRef<'schema'>>
  toSuccessResponseCode(): Maybe<string>

  // Security and server helpers
  toEffectiveSecurity(): OasSecurityRequirement[]
  toEffectiveServers(): OasServer[]

  // Parameter helpers
  toEffectiveParameters(): (OasParameter | OasRef<'parameter'>)[]
  toParams(filter?: OasParameterLocation[]): OasParameter[]
  toParametersObject(filter?: OasParameterLocation[]): OasObject

  // Serialization
  toJSON(): object
}
```

### Properties

#### `path: string` and `method: Method`

The path template (e.g., `'/users/{id}'`) and HTTP method (`'get'`,
`'post'`, etc.). Together they uniquely identify the operation within
the document.

The `Method` type is the lowercase union of HTTP verbs:
`'get' | 'put' | 'post' | 'delete' | 'options' | 'head' | 'patch' | 'trace' | 'query'`.
Only an OpenAPI 3.2 document produces `'query'`.

#### `operationId: Maybe<string>`

The `operationId` field from the spec, or `nothing`. Used as the level-3 key in
[enrichments routing](../settings/enrichments-shape.md) and often as
the basis for generated identifier names via `toEndpointName(operation)`.

When absent, generators fall back to deriving a name from `path` +
`method`. The `toEndpointName` helper handles this fallback.

#### `parameters: readonly (OasParameter | OasRef<'parameter'>)[]`

The operation's own parameters — path, query, `querystring`, header, cookie.
May be inline or refs. The path item's parameters are not in this field. Use
`toEffectiveParameters()` to get both lists merged, or `toParams()` or
`toParametersObject()` to get them merged with each ref resolved.

#### `toEffectiveSecurity()` and `toEffectiveServers()`

An operation can leave out `security` and `servers`. Then it inherits them, so
the `security` and `servers` fields hold `nothing`. Do not read these fields
to find out what applies. Call the two methods. Each one gives an array:

| Method | Gives |
| --- | --- |
| `toEffectiveSecurity()` | The operation's own `security`, else the document's root `security`. |
| `toEffectiveServers()` | The operation's own `servers`, else the path item's, else the document's root `servers`. |

An empty array has a meaning of its own. From `toEffectiveSecurity()`, it
means that no security applies, as `security: []` on an operation does. From
`toEffectiveServers()`, it means that the document gives no server.

```ts fragment
const requirements = operation.toEffectiveSecurity()  // any one of them is enough
const baseUrl = operation.toEffectiveServers()[0]?.url ?? ''
```

#### `requestBody: Maybe<OasRequestBody | OasRef<'requestBody'>>`

The request body (for `POST`, `PUT`, `PATCH`, etc.), or `nothing` when the
operation has none. May be inline or ref. Use `toRequestBody()` to access
the contained schema with the mapper pattern.

#### `responses: Record<string, OasResponse | OasRef<'response'>>`

Map of HTTP status code → response. Codes are strings (`'200'`,
`'201'`, `'4XX'`, `'default'`). Use `toSuccessResponse()` to find the
2xx response.

### Methods

#### `toRequestBody<V>(map, mediaType?): Built<V> | Nothing`

The canonical pattern for reading the request body schema. The mapper
receives a `ToRequestBodyMapArgs` and returns whatever the caller needs.
The result is a `Maybe` of what the mapper returns. It is `nothing` when
the operation has no body, or when the body has no schema. When the mapper
returns a `Maybe`, that `Maybe` is the result.

```ts
type ToRequestBodyMapArgs = {
  schema: OasRef<'schema'>
  requestBody: OasRequestBody
  mediaType: string    // the `content` key the schema was read from
  contentType: string  // the media type to send the body as
}
```

`schema` is always a reference. The parser puts the schema of each body
into `components`, whatever its kind. A mapper can pass the reference to a
position that takes one, such as `OasObject.addProperty`. To test the type
of the schema, resolve it first: `schema.resolve().type === 'object'`.
[`schema.origin`](oas-ref.md#origin-document--structure--root) says where
the schema comes from.

```ts
const schema = operation.toRequestBody(({ schema }) => schema)
// → Maybe<OasRef<'schema'>>, the same as operation.toRequestBodySchema()

const withBody = operation.toRequestBody(({ schema }) =>
  operation.toParametersObject().addProperty({ name: 'body', schema, required: true })
)
// → Maybe<OasObject> (nothing if no request body)

const args = withBody.valueOrElse(() => operation.toParametersObject())
// → OasObject
```

The optional `mediaType` parameter is an exact lookup of a `content`
key. Without it, `toRequestBody` reads the media type that
`OasRequestBody.toJsonContent` picks.

**Why the mapper pattern?** The request body is wrapped in
`OasRequestBody → OasMediaType → schema`. Without the mapper, every
caller would walk that chain manually: map over the body, resolve it,
choose a media type, then map over its schema.
The mapper consolidates the unwrap into a single call.

#### `toRequestBodySchema(mediaType?): Maybe<OasRef<'schema'>>`

The schema of the request body, as a `Maybe`. It is `nothing` when the
operation has no body, or when the body has no schema. Use it when a
producer stores the absence:

```ts
this.body = operation
  .toRequestBodySchema()
  .map(ref => this.insert({ projection: TsProjection, ref }).toName())
```

#### `toSuccessResponse(): Maybe<OasResponse | OasRef<'response'>>`

Returns the first 2xx response from `responses`, or `'default'` if no
2xx is present. It is `nothing` when the operation has neither. The lookup
order matches generator conventions for "what's the happy-path response."

```ts
const headers = operation
  .toSuccessResponse()
  .map(response => response.resolve().headers)
  .valueOr({})
```

For the schema of the response, call `toSuccessSchema()`.

#### `toSuccessSchema(mediaType?): Maybe<OasRef<'schema'>>`

The schema of the success response, as a `Maybe`. It is `nothing` when the
operation has no success response, or when the response has no schema.

#### `toSuccessResponseCode(): Maybe<string>`

The status code (`'200'`, `'201'`, etc.) matching the response that
`toSuccessResponse()` returns, or `nothing` when there is none. Useful when the generated code needs to
include the expected response code (e.g., a fetch wrapper that
asserts `response.status === 200`).

#### `toEffectiveParameters(): (OasParameter | OasRef<'parameter'>)[]`

Returns the parameters that apply to the operation, as OpenAPI defines
them. The path item's parameters come first, then the operation's own.
An own parameter replaces a path item parameter with the same name and
location. Refs stay refs, so you can resolve each one by itself.

A `$ref` that names nothing stays in its position. The parser keeps it
only when `settings.parse.danglingRefs` lists `parameter`. Its
`resolve()` throws `DanglingRefError`:

```ts
for (const parameter of operation.toEffectiveParameters()) {
  try {
    const resolved = parameter.resolve()
    // render `resolved`
  } catch (error) {
    if (!DanglingRefError.is(error)) throw error
    // render `parameter.$ref` as unresolved
  }
}
```

`OasWebhook` has the same method.

#### `toParams(filter?): OasParameter[]`

Returns `toEffectiveParameters()` with each ref resolved. A `$ref` that
names nothing makes it throw `DanglingRefError`. The optional
`filter` parameter restricts by location:

```ts
const pathParams = operation.toParams(['path'])
const queryParams = operation.toParams(['query'])
const allButPath = operation.toParams(['query', 'header', 'cookie'])
```

#### `toParametersObject(filter?): OasObject`

Returns an `OasObject` whose properties are the operation's
parameters (after ref resolution). This is the structural
representation used to generate parameter-typed objects:

```ts
const argsObject = operation.toParametersObject(['path', 'query'])
// → OasObject with properties for each path/query param

const argsZod = generate(argsObject)
// → "z.object({ userId: z.string(), q: z.string().optional() })"
```

The required-ness from each parameter's `required` flag is
propagated into the object's `required` array.

No property of the object is `readOnly`. OpenAPI gives `readOnly` a
meaning only on a property of a body, and a request always sends its
parameters.
A document can mark a shared type `readOnly` and use it for a path
parameter. The property for such a parameter is a copy of the schema
that the parameter reaches, without the keyword. The property for any
other parameter is the parameter's schema as it is, so a `$ref` stays
a `$ref`. A model generator that leaves `readOnly` properties out of a
request type thus keeps every parameter.

### Examples

#### Generating a typed fetch wrapper

```ts
override toString(): string {
  const successCode = this.operation.toSuccessResponseCode().valueOr('200')
  const args = this.operation.toParametersObject(['path', 'query'])

  return `
    async function ${this.fnName}(args: ${args}) {
      const response = await fetch(...)
      if (response.status !== ${successCode}) throw new Error('...')
      return response.json()
    }
  `
}
```

## OasRequestBody

```ts
class OasRequestBody {
  oasType: 'requestBody'
  description: Maybe<string>                 // nothing when left out or blank
  content: Record<string, OasMediaType>      // 'application/json' → OasMediaType
  required: boolean                          // false when left out
  extensionFields: Readonly<Record<string, unknown>>  // {} when left out

  isRef(): false
  resolve(): this
  resolveOnce(): this
  toSchema(mediaType?: string): Maybe<OasRef<'schema'>>
  toJsonContent(): Maybe<JsonContent>
}
```

`toSchema()` is a shortcut for `content[mediaType].schema`. It is `nothing`
when the body does not have the media type, or when the media type has no
schema:

```ts
const schema = requestBody.toSchema()                  // application/json by default
const xmlSchema = requestBody.toSchema('application/xml')
```

`toJsonContent()` says which media type `toSchema()` reads with no argument.
It is `nothing` when the body has no such media type. The `schema` of a
`JsonContent` is a `Maybe` too:

```ts
type JsonContent = {
  mediaType: string    // the `content` key
  contentType: string  // the media type to send the body as
  schema: Maybe<OasRef<'schema'>>
}
```

## OasResponse

```ts
class OasResponse {
  oasType: 'response'
  summary: Maybe<string>                       // OpenAPI 3.2
  description: Maybe<string>                   // nothing when left out or blank
  headers: Readonly<Record<string, OasHeader | OasRef<'header'>>>    // {} when left out
  links: Readonly<Record<string, OasLink | OasRef<'link'>>>          // {} when left out
  content: Readonly<Record<string, OasMediaType>>                    // {} when there is no body
  extensionFields: Readonly<Record<string, unknown>>                 // {} when left out

  isRef(): false
  resolve(): this
  resolveOnce(): this
  toSchema(mediaType?: string): Maybe<OasRef<'schema'>>
  toJsonContent(): Maybe<JsonContent>
}
```

The shape mirrors `OasRequestBody`, with the addition of `headers`.
The `toSchema()` shortcut and `toJsonContent()` are the same.

## OasParameter

```ts
class OasParameter {
  oasType: 'parameter'
  name: string
  location: OasParameterLocation               // 'path' | 'query' | 'querystring' | 'header' | 'cookie'
  description: Maybe<string>                   // nothing when left out or blank
  required: boolean                            // false when left out; always true for a path parameter
  schema: Maybe<OasFlatSchema | OasRef<'schema'>>   // nothing when the parameter has `content`
  style: Maybe<OasParameterStyle>              // nothing when left out
  explode: boolean                             // when left out: true for `form` and `cookie`, else false
  deprecated: boolean                          // false when left out
  allowEmptyValue: boolean                     // false when left out
  allowReserved: boolean                       // false when left out
  examples: Readonly<Record<string, OasExample | OasRef<'example'>>>  // {} when left out
  content: Readonly<Record<string, OasMediaType>>                     // {} when left out
  extensionFields: Readonly<Record<string, unknown>>                  // {} when left out

  isRef(): false
  resolve(): this
  resolveOnce(): this
  toSchema(mediaType?): OasFlatSchema | OasRef<'schema'>   // throws when no schema is found
}
```

The discriminator is `location` (not `in`, which is the OAS spec's
field name — the parser renames it to avoid the reserved-word
collision in some TypeScript contexts).

`toSchema()` returns the parameter's schema (which is most of what
generators care about). The result is the schema and not a `Maybe`, so
prefer it to the `schema` field. When a parameter or header has neither
`schema` nor `content`, the parser gives it the empty schema `{}`.
It also logs a `MISSING_PARAMETER_SCHEMA` or `MISSING_HEADER_SCHEMA`
warning.

## OasHeader

Similar to `OasParameter` but without `name` or `location` (the
header name lives in the parent map's key):

```ts
class OasHeader {
  oasType: 'header'
  description: Maybe<string>                   // nothing when left out or blank
  required: boolean                            // false when left out
  schema: Maybe<OasFlatSchema | OasRef<'schema'>>   // nothing when the header has `content`
  deprecated: boolean                          // false when left out
  examples: Readonly<Record<string, OasExample | OasRef<'example'>>>  // {} when left out
  content: Readonly<Record<string, OasMediaType>>                     // {} when left out
  extensionFields: Readonly<Record<string, unknown>>                  // {} when left out

  isRef(): false
  resolve(): this
  resolveOnce(): this
  toSchema(mediaType?): OasFlatSchema | OasRef<'schema'>   // throws when no schema is found
}
```

## OasMediaType

The wrapper around a single content-type's schema and examples:

```ts
class OasMediaType {
  oasType: 'mediaType'
  mediaType: string                           // e.g., 'application/json'
  schema: Maybe<OasRef<'schema'>>             // a ref: the parser makes the schema a component
  itemSchema: Maybe<OasFlatSchema | OasRef<'schema'>>                 // OpenAPI 3.2
  examples: Readonly<Record<string, OasExample | OasRef<'example'>>>  // {} when left out
  encoding: Readonly<Record<string, unknown>>                         // {} when left out
  prefixEncoding: readonly Record<string, unknown>[]                  // [] when left out (OpenAPI 3.2)
  itemEncoding: Maybe<Record<string, unknown>>                        // OpenAPI 3.2
  extensionFields: Readonly<Record<string, unknown>>                  // {} when left out
}
```

Most generators access `OasMediaType` indirectly via
`requestBody.toSchema()` or `response.toSchema()`. Direct access is
rare.

## OasExample

```ts
class OasExample {
  oasType: 'example'
  summary: Maybe<string>                      // nothing when left out or blank
  description: Maybe<string>                  // nothing when left out or blank
  value: Maybe<unknown>                       // an example of `null` is a Present of null
  dataValue: Maybe<unknown>                   // OpenAPI 3.2
  serializedValue: Maybe<string>              // OpenAPI 3.2
  externalValue: Maybe<string>                // nothing when left out
  extensionFields: Readonly<Record<string, unknown>>  // {} when left out
}
```

Carries inline example values from the OAS spec. Stock generators
mostly ignore examples; they exist in the model for completeness and
for generators that produce doc-fixture data.

The `examples` map of a parameter, a header or a media type has one of
these, and never both:

- The entries of the document's `examples`. Each keeps its name as the key.
- The singular `example`, with the key `_default`.

When a document has both fields, Skmtc keeps one and logs
[`EXAMPLE_AND_EXAMPLES_DEFINED`](../error-codes.md#example_and_examples_defined--warning),
which says which one it keeps.

To find a singular `example`, compare the key with the constant
`SINGULAR_EXAMPLE_KEY` from `@skmtc/core`. A document can also give the
name `_default` to an entry of `examples`, and the two then look the same.

## OasComponents

The reusable-components dictionary. Holds the named schemas,
parameters, responses, etc. that `OasRef` lookups resolve against:

```ts
class OasComponents {
  oasType: 'components'
  schemas: Record<RefName, OasSchema | OasRef<'schema'>>
  responses: Record<RefName, OasResponse | OasRef<'response'>>
  parameters: Record<RefName, OasParameter | OasRef<'parameter'>>
  examples: Record<RefName, OasExample | OasRef<'example'>>
  requestBodies: Record<RefName, OasRequestBody | OasRef<'requestBody'>>
  headers: Record<RefName, OasHeader | OasRef<'header'>>
  securitySchemes: Record<string, OasSecurityScheme | OasRef<'securityScheme'>>
  links: Record<RefName, OasLink | OasRef<'link'>>
  extensionFields: Record<string, unknown>
}
```

Each record is `{}` when the document has no component of that type, and
`OasDocument.components` is an empty `OasComponents` when the document has
no `components`.

`OasRef<T>.resolve()` looks up the ref against the appropriate
dictionary (e.g., `'#/components/schemas/User'` →
`components.schemas['User']`).

The values in these dictionaries are always resolved at parse time —
they're never refs themselves. Refs in nested positions (e.g., a
property of a component schema pointing at another component) are
preserved as refs.

`removeEntry(bucket, refName)` removes one entry from the named
dictionary (`'schemas'`, `'requestBodies'`, `'headers'`, …) and
returns it as a `ComponentsEntry`, the union of all dictionary value
types. It returns `undefined` when the entry is not there.
`removeErroredItems` uses it to remove a component that failed to
parse.

## Common patterns

### Reading the request body schema

```ts
const schema = operation.toRequestBodySchema()
// schema is Maybe<OasRef<'schema'>>
```

### Reading the success response schema

```ts
const schema = operation.toSuccessSchema()
// schema is Maybe<OasRef<'schema'>>
```

### Iterating path parameters

```ts
const pathParams = operation.toParams(['path'])
for (const param of pathParams) {
  const paramSchema = param.toSchema().resolve()
  // ...
}
```

### Building an args object for a typed function

```ts
const args = operation.toParametersObject(['path', 'query'])
// args is OasObject — pass to the schema generator
const argsType = generate(args)
```

## Common questions

### Why are parameters and responses sometimes refs and sometimes inline?

OAS allows both: a parameter can be defined inline on the operation,
or named in `components.parameters` and referenced. The parser
preserves whichever the spec uses, so generator code must handle
both. `resolve()` chases the ref chain when needed.

### Why does `toRequestBody` use a mapper instead of returning the body directly?

The mapper centralizes the OasMediaType unwrap step. Without it,
every caller would resolve the body, choose the media type and read its
schema by hand — a brittle chain. The mapper lets each caller specify exactly what
shape they need from the body (the schema, the full media type,
specific examples, etc.).

### What if an operation has no `operationId`?

The `toEndpointName(operation)` helper in `core/helpers/` produces a
fallback name based on the path and method. Generator code should
prefer `toEndpointName(operation)` over reading `operation.operationId`
directly — the helper handles the fallback uniformly.

### Why is `OasComponents.schemas` a `Record<string, OasSchema>` (not refs)?

Components are the resolution targets. If `components.schemas.User`
were a ref to another schema, refs would have to chain through
components — much more complex. The parser ensures component values
are concrete (resolved at parse), while refs in nested positions
(inside a component) are preserved.

### Where do `OasRef<'parameter'>`, `OasRef<'response'>`, etc. live?

The generic `OasRef<T>` is parameterized by the resolution-target
type. Each appearance is in the position where the corresponding
component could be referenced. See [API: OasRef](oas-ref.md) for the
generic class.

## Related types

```ts
// Discriminator across the OAS model (excluding schemas)
type OasComponentType =
  | OasSchema
  | OasResponse
  | OasParameter
  | OasExample
  | OasRequestBody
  | OasHeader
  | OasSecurityScheme

// HTTP method literal
type Method = 'get' | 'put' | 'post' | 'delete' | 'options' | 'head' | 'patch' | 'trace' | 'query'

// Parameter location
type OasParameterLocation = 'path' | 'query' | 'querystring' | 'header' | 'cookie'
```

## See also

- [API: OasSchema variants](oas-schema-variants.md) — the schema half of the model
- [API: OasRef](oas-ref.md) — references and resolution
- [API: ParseContext](parse-context.md) — how this model is built
- [API: GenerateContext](generate-context.md) — how generators consume it
- [Refs and resolution concept](../../concepts/refs-and-resolution.md) — how refs resolve through components
- [Glossary: OasDocument, OasOperation, OasRef](../glossary.md)
