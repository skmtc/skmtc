# ParseContext

> The Parse-phase context. Owns the in-progress parsed document,
> accumulates parse issues, tracks
> `$ref` consumers for cascade pruning, and exposes the issue-logging
> surface that parser code uses.

## Source

`skmtc/deno/core/context/ParseContext.ts`

## Class

```ts
class ParseContext {
  issues: ParseIssue[]
  logger: Logger
  silent: boolean
  protocol: ProtocolState                    // { type: 'oas', … }

  #refConsumers: Map<string, StackTrail[]>   // private
  #refErrors: Map<string, { error: unknown; location: string | undefined }[]> // private

  constructor(args: {
    input: SkmtcDocumentInput
    logger: Logger
    silent?: boolean
  })

  // Parse-phase entry
  parse(stackTrail: StackTrail): SkmtcParsedDocument
  removeErroredItems(): void

  // Ref tracking
  registerOasRef(consumer: StackTrail, ref: OasRef): void
  registerRef(consumer: StackTrail, refKey: string): void
  registerRefError(error: unknown, refKey: string | undefined): void

  // Inline schemas: an object, enum, union or intersection becomes a component
  extractSchema(args: { value: OasSchema | OasRef<'schema'>; schema: SchemaObject | ReferenceObject; stackTrail: StackTrail }): OasFlatSchema | OasRef<'schema'>
  extractMediaTypeSchema(args: { value: OasSchema | OasRef<'schema'>; schema: SchemaObject | ReferenceObject; stackTrail: StackTrail }): OasRef<'schema'>   // the `schema` of a media type becomes a component, whatever its kind
  get extracted(): { key: string; pointer: string }[]   // each position that got a `$ref` to a new component, in the order of the parse, without the schemas that the parser removed

  // The `format` of a string: `binary` is left out where the value can only be text
  toStringFormat(args: { format: string | undefined; parent: unknown; stackTrail: StackTrail }): Maybe<string>

  // Issue logging surface
  logIssueAt(issue: LogIssueAtArgs, parent?: unknown): void
  logIssue(args: LogIssueArgs): void
  logIssueNoKey(args: LogIssueNoKeyArgs): void
  log(args: LogAtArgs): void
  logSkippedFields(args: LogSkippedValuesArgs): void

  // Document getters
  get oasDocument(): OasDocument
  get documentObject(): OpenAPIV3.Document
  get parsedDocument(): SkmtcParsedDocument
}
```

## Constructor

```ts
new ParseContext({
  input: SkmtcDocumentInput,   // { type: 'oas', value: OpenAPIV3.Document }
  logger: Logger,
  silent?: boolean,            // suppress logger output; default true
})
```

For `{ type: 'oas', value: OpenAPIV3.Document }`, the constructor
initializes `protocol` as `ProtocolState` with an empty
`OasDocument` ready to be populated.

Generators don't instantiate `ParseContext` — it's created
internally by `toArtifacts`.

## Properties

### `issues: ParseIssue[]`

The accumulating issue log. Per-item parse failures, type-inference
warnings, unexpected-property warnings — all end up here.

Each issue:

```ts
type ParseIssue = {
  protocol: 'oas'
  level: 'error' | 'warning'
  type: string              // see reference/error-codes.md
  location: string
  message: string
  cause?: unknown
}
```

After the run, the issues are written into the manifest's
`parseIssues` field. There, an error in an operation that no generator
takes also has `leftOut: true`.

### `logger: Logger`

Structured logger for trace-level output. Mirrored from
`logIssueAt` when `silent` is false.

### `silent: boolean`

When true, issue-logging methods don't echo to the logger — they
only accumulate into `issues`. When false, the logger receives each
issue as a warn-level structured event.

Default: true (suppress chatter; the manifest is the canonical
record).

### `protocol: ProtocolState`

The OpenAPI protocol state:

```ts
type ProtocolState = {
  type: 'oas'
  documentObject: OpenAPIV3.Document
  oasDocument: OasDocument
}
```

Most callers access protocol state through the typed getters
(`oasDocument`, `documentObject`).

### `#refConsumers: Map<string, StackTrail[]>` (private)

Inverse index: "who pointed at this ref?" During the parse walk,
`registerOasRef` adds each OAS `$ref`, and `registerRef` adds each
security scheme that an operation names. Used by `removeErroredItems` to identify
which items to prune when their referenced schemas failed.

### `#refErrors: Map<string, { error: unknown; location: string | undefined }[]>` (private)

"What went wrong with this ref, and where?" Populated by
`registerRefError` when a ref's target fails to parse. Cross-referenced
with `#refConsumers` during cascade pruning.

In a run that gives files early (`onArtifact` without `inspect` or
`attribution.postPass`), `toReach()` empties both maps after it reads
what each subject reaches through `$ref`s. The run does not read them
after that point.

## Methods

### `parse(stackTrail: StackTrail): SkmtcParsedDocument`

The Parse-phase entry point. Walks the input document, builds the
parsed model, runs cascade pruning. Returns the
`SkmtcParsedDocument`.

It calls `toDocumentFieldsV3` to populate
`oasState.oasDocument.fields`, then `removeErroredItems`.

**Throws only when the input is not an OpenAPI 3.0, 3.1 or 3.2
document** (a string, `null`, or an object with no supported `openapi`
version). `toArtifacts` turns that throw into a `RUN_FAILED` issue.
Every other parse-time failure becomes an issue in the `issues` array.
Worst case: the returned document has fewer items than the input.

### `removeErroredItems(): void`

The cascade-pruning step. Walks `#refErrors` and `#refConsumers`
together. For OAS, it removes each component with a registered error
from the bucket its ref names, even when the error is in one
property. Then it removes every consumer of a removed component and
logs one `INVALID_DEPENDENCY_REF` issue at the consumer's location.
The message names the ref and the error that started the removal:
`Depends on '<ref>', removed because of the error at '<location>':
<message>`. That error is the issue's `cause`.

**Cascade depth: transitive.** A removed consumer can be a
component (its trail starts `components:<bucket>:<name>`). Then the
method removes the consumers of that component too, at all depths.
It visits each component one time, so cycles stop. Thus no other ref
points at a removed item.

Trails start with the frames of the trail that `parse()` gets
(`[traceId, spanId, 'parse']` through `toArtifacts`). The method
removes these frames before it reads a trail as a document address.
Issue locations keep the full trail.

### `registerRef(consumer: StackTrail, refKey: string): void`

Records a consumer that is not an OAS `$ref` under the ref key: a
security requirement that names a security scheme. An OAS `$ref`
goes through `registerOasRef`.

```ts
// In core/parse/securityRequirements.ts
check.context.registerRef(item.stackTrail.clone(), `#/components/securitySchemes/${name}`)
```

The clone is
necessary because `StackTrail` is mutable; without cloning, the
stored value would change as the walk progresses.

### `registerRefError(error: unknown, refKey: string | undefined, location?: string): void`

Called when a parse failure occurs at a component position. Stores
the error against the ref key. `undefined` `refKey` is a deliberate
no-op (used when the failure is at a non-component position).
`location` is the location of the logged error. Each
`INVALID_DEPENDENCY_REF` that the error causes names it. Without it,
the message names only the error.

Auto-called by `logIssueNoKey` for issues at component locations.
Parser code rarely calls this directly.

### `logIssueAt(issue: LogIssueAtArgs, parent?: unknown): void`

The universal issue recorder. Pushes to `issues`; mirrors to the
logger when `silent` is false.

```ts
type LogIssueAtArgs =
  | { protocol: 'oas', level: 'error', type: OasIssueType, location, message, cause? }
  | { protocol: 'oas', level: 'warning', type: OasIssueType, location, message }
```

The logged line has the message `<TYPE> at <location>: <message>`,
with the location in the document. The issue's fields go into the
line's `issue` field. `parent` is optional context for that field
(stringified for clone-safety) — not stored on the issue itself.

### `logIssue({ key, parent, type, stackTrail, ...issue }): void`

The OAS-flavored surface. Threads `key` through
`stackTrail.trace(key, st => ...)` to push a child trail, then
delegates to `logIssueNoKey`.

```ts
type LogIssueArgs = {
  key: string
  stackTrail: StackTrail
  parent?: unknown
  type: OasIssueType
  level: 'error'
  message: string
  cause?: unknown
} | {
  key: string
  stackTrail: StackTrail
  parent?: unknown
  type: OasIssueType
  level: 'warning'
  message: string
}
```

### `logIssueNoKey({ parent, type, stackTrail, ...issue }): void`

Like `logIssue` but without pushing a stack-trail key. Used when
the parser is already at the right depth.

Auto-registers `error`-level issues against the ref-key derivable
from the stack trail (via `StackTrail.toStackRef()`). This is what
makes cascade pruning work — error issues at component positions
automatically populate `#refErrors`.

### `log({ location, parent, type, ...issue }): void`

Convenience for logging an issue at a pre-computed string
location. Constructs a
`StackTrail` with `StackTrail.fromString(location)` and delegates to
`logIssueNoKey`.

Useful when:

- The natural location isn't a tree position
- The parser threw before producing an entity to attach to

### `logSkippedFields({ skipped, stackTrail, parent, parentType, type? }): void`

Records one warning per unrecognized key under `parent`. Each
skipped key is traced as a child of `stackTrail`.

`type` defaults to `UNEXPECTED_PROPERTY`.

```ts
// Typical use in OAS parsers
const { foo, bar, baz, ...skipped } = obj  // skip known keys
context.logSkippedFields({
  skipped,
  parent: obj,
  parentType: 'SchemaObject',
  stackTrail
})
```

## Getters

### `oasDocument`, `documentObject`

```ts
get oasDocument(): OasDocument
get documentObject(): OpenAPIV3.Document
```

`oasDocument` is the in-progress parsed `OasDocument` instance.
`documentObject` is the raw input (the `OpenAPIV3.Document` JSON).

### `parsedDocument`

```ts
get parsedDocument(): SkmtcParsedDocument
```

The `{ type: 'oas', value }` wrapper for the parsed document.
Used when constructing `OasRef`s (which need a document reference
for resolution).

## Examples

### Logging an issue from a parser

```ts
// In core/oas/schema/toObject.ts (example pattern)
function toObject({ value, stackTrail, context }) {
  if (!isValidObjectShape(value)) {
    context.logIssueNoKey({
      level: 'warning',
      stackTrail,
      parent: value,
      message: 'Schema has "properties" but is missing type="object"',
      type: 'MISSING_OBJECT_TYPE'
    })
    // ... proceed with inferred type
  }
}
```

### Registering a ref consumer

```ts
// In core/parse/v3-0/ref/toRefV31.ts (shortened)
export const toRefV31 = ({ ref, refType, stackTrail, context }) => {
  const oasRef = context.withStackTrail(stackTrail, () => new OasRef({ refType, $ref: ref.$ref }, context))

  context.registerOasRef(stackTrail.clone(), oasRef)

  return oasRef
}
```

The cloned stack trail captures *where* the ref was encountered.
After parse, cascade pruning uses these consumer trails to find
items to remove.

### Per-item isolation with tryParseAt

`tryParseAt` is the wrapper that catches per-item parse failures.
Generators don't write this directly — it's used by parsers like
`toSchemasV3`:

```ts
for (const [key, schema] of entries) {
  const value = tryParseAt({
    stackTrail, key, context,
    type: 'INVALID_SCHEMA',
    parent: schema,
    fn: st => toSchemaV3({ schema, stackTrail: st, context })
  })
  if (value !== undefined) output[key] = value
}
```

On throw, `tryParseAt` logs an error issue and returns undefined;
the offending entry is omitted from output.

## Common questions

### Why does cascade pruning remove the whole component and go to any depth?

The unit of failure is the component. A component without the
property that failed is a wrong form of that component. Thus all
items that reach it would also render wrongly. When the cascade
removes all items that reach a removed component, no item that
stays has a ref to a removed item. See
[error handling philosophy](../../explanation/error-handling-philosophy.md).

### Can I log issues from generator code (not parser code)?

Generators have `context: GenerateContextType`, not
`ParseContextType`. The `GenerateContextType` doesn't expose the
issue-logging surface — parse issues are parse-phase only. If a
generator detects something wrong, the right move is to throw
(caught by `#runSubjects`, mark the item as
`'error'`) rather than try to log a parseIssue.

### Why is `silent` true by default?

The manifest is the canonical record; logger output is for
debugging. Suppressing logger output by default keeps generation
quiet for the common case. Set `silent: false` when debugging
parser internals to see structured warn events as they happen.

## Related types

```ts
type SkmtcDocumentInput = { type: 'oas', value: OpenAPIV3.Document }

type SkmtcParsedDocument = { type: 'oas', value: OasDocument }
```

## See also

- [Error handling philosophy concept](../../explanation/error-handling-philosophy.md) — the two-tier model
- [Refs and resolution concept](../../concepts/refs-and-resolution.md) — how cascade pruning works
- [The three phases concept](../../concepts/the-three-phases.md) — pipeline context
- [Error codes reference](../error-codes.md) — parseIssue types
- [API: GenerateContext](generate-context.md) — what runs after ParseContext
- [Error codes](../error-codes.md) — every parseIssue type with its remediation
