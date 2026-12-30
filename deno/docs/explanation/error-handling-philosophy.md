# Error handling philosophy

> Why parse fails open and the manifest is the canonical run record: Skmtc
> treats partial output with full diagnostics as more valuable than zero output
> with a single root-cause error. One bad schema shouldn't kill the run.

The philosophy in one sentence: **lenient input, strict diagnostics**.

Many codegen tools fail closed — one parse error halts everything, forcing the
user to fix the schema before getting any output. Skmtc fails open: it parses
what it can, prunes what it can't, logs every decision, and produces output for
the surviving items. The manifest is the structured record of what worked and
what didn't.

This isn't anything-goes leniency. Diagnostics are exhaustive; every dropped
item, every cascading failure, every type-inference fallback is logged with
location and reason. The user gets both the output they could have _and_ full
visibility into what was sacrificed.

## The one-line definition

Parse never throws to its caller. Generator transforms catch errors per item,
and any such error then fails the run. The manifest records every outcome. Exit
codes are derived from the manifest, not from process throws.

## Two-tier error isolation in Parse

Parse uses two complementary mechanisms to ensure one bad item doesn't kill the
run.

### Tier 1: per-item isolation via `tryParseAt`

Every per-item parser is wrapped in `tryParseAt`:

```ts
// core/parse/v3-{0,1}/schema/toSchemasV3.ts
for (const [key, schema] of entries) {
  const value = tryParseAt({
    stackTrail,
    key,
    context,
    type: "INVALID_SCHEMA",
    parent: schema,
    fn: (st) => toSchemaV3({ schema, stackTrail: st, context }),
  });
  if (value !== undefined) {
    output[key] = value;
  }
  // ← if value is undefined, the entry is silently omitted from output
}
```

A throw inside `toSchemaV3` becomes a `level: 'error'` `ParseIssue`, and the key
is skipped in the output map. The siblings continue parsing. The error stays in
the issue log with full stack-trail location.

This is **per-item** isolation. The unit can be one schema, one operation, one
parameter — whatever the level the `tryParseAt` wraps.

### Tier 2: cross-ref via `removeErroredItems`

What happens when a parsed item references a _failed_ item via `$ref`?

During the parse walk, every `$ref` encounter calls
`context.registerOasRef(stackTrail.clone(), oasRef)`. This builds a map:
`#refConsumers: Map<refKey, StackTrail[]>` — "who pointed at this ref?"

A parser can log an error-level issue anywhere inside a component, for example
at `components:schemas:User:properties:email`. Then `logIssueNoKey` registers
the error against the ref of that component (`#/components/schemas/User`) with
`context.registerRefError(error, refKey, location)`. This builds:
`#refErrors: Map<refKey, { error, location }[]>` — "what went wrong with this
ref, and where?" A warning never registers a ref error.

Both maps hold document trails. `parse(stackTrail)` records the frames of its
trail (`[traceId, spanId, 'parse']` through `toArtifacts`). `removeErroredItems`
removes these frames before it reads a trail as a document address.

After the main walk finishes, `removeErroredItems` walks both maps together:

1. It removes each component that has a registered error. It removes the entry
   from the bucket that the ref names: `#/components/requestBodies/X` removes
   request body `X`, not schema `X`.
2. It removes each consumer of a removed component. Each removal logs one
   `INVALID_DEPENDENCY_REF` at the location of the consumer.
3. A removed consumer can be a component (its trail starts
   `components:<bucket>:<name>`). Then `removeErroredItems` removes the
   consumers of that component too, at all depths. It does not visit a
   component two times, so cycles stop.

So if `User` fails to parse and `CreateUserRequest.parameters[0]` referenced
`User`, that operation gets pruned from `oasDocument.operations`, with an
`INVALID_DEPENDENCY_REF` issue at the operation's location explaining why.

The cascade is **transitive**. If `Post` references `User` and `Comment`
references `Post`, an error in `User` removes `User`, `Post` and `Comment`.

Each item that a dependency removes gets one `INVALID_DEPENDENCY_REF`. The
component with the error keeps its own issue. The message names the ref that
the item depends on, and the error that started the removal. This is the
issue for `Comment`:
`Depends on '#/components/schemas/Post', removed because of the error at
'components:schemas:User:properties:email': <message>`. That error is the
`cause` of the issue.
## How the mechanism is engineered

The high-level model (parse fails open, refs are cloned, cascade prunes
consumers) rests on four small implementation choices, each easy to
overlook on a casual read. None of them are load-bearing in isolation; together
they are what makes the model true rather than aspirational.

### 1. Empty parsed document issued at construction, mutated in place

`ParseContext` constructs an empty `OasDocument` _before_ the walk starts
(`core/context/ParseContext.ts`). Every `OasRef` constructed during the walk
holds a reference to `context.parsedDocument`, which wraps that same instance:

```ts
// core/parse/v3-{0,1,2}/ref/toRefV31.ts
const oasRef = context.withStackTrail(stackTrail, () =>
  new OasRef({ refType, $ref, nullable }, context)
)

context.registerOasRef(stackTrail.clone(), oasRef)

return oasRef
```

`OasDocument.#fields` is `undefined` at this point — every getter throws
(`Document.ts`: `Accessing 'openapi' before fields are
set`). At the end of
parse, `parse()` mutates the same instance via
`oasState.oasDocument.fields = toDocumentFieldsV3(...)`. All the refs that
captured the empty wrapper now resolve through the now-populated fields.
Without this pattern, lazy ref resolution would require either two passes (parse
all schemas first, then resolve refs) or strict topological ordering of
components in the source document. The issued-empty-then-mutated trick avoids
both.

### 2. The `toStackRef` + `registerRefError` no-op composition

`StackTrail.toStackRef()` returns a `$ref` string _only_ when the trail points
at a recognized component position (`['components', <bucket>, <name>]`) — and
returns `undefined` otherwise (`StackTrail.ts`).

`ParseContext.registerRefError` is a deliberate no-op on `undefined`:

```ts
// core/context/ParseContext.ts
registerRefError(error: unknown, refKey: string | undefined): void {
  if (!refKey) return
  // ...
}
```

The two compose. Inside `logIssueNoKey`, every error-level issue runs:

```ts
// core/context/ParseContext.ts
this.registerRefError(issue.cause ?? issue.message, stackTrail.toStackRef());
```

Parser code never has to know whether it's at a component position. The trail
shape decides; non-component errors fall through silently. This is the bridge
between two different addressing schemes — tree positions (held by trails) and
`$ref` strings (used by consumers). Every component-position error automatically
becomes eligible for cascade pruning; every other error stays in the issue log
but doesn't fan out.

See [the StackTrail reference](../reference/api/stack-trail.md) for
the full address-bridge story.

### 3. `removeItem` reads only the first three trail segments

When cascade pruning runs, each stored consumer trail is passed to
`OasDocument.removeItem`. The trail can be arbitrarily deep — wherever the
parser was when it hit the `$ref` — but `removeItem` only looks at
`[first, second, third]`:

```ts
// core/oas/document/Document.ts
case 'paths': {
  const index = this.#fields!.operations.findIndex(
    ({ path, method }) => path === second && method === third
  )
  // ... splice and return
}
case 'components': {
  return this.#fields!.components!.removeSchema(third as RefName)
}
```

So a deeply-nested consumer trail like
`paths./users.post.requestBody.content.application/json.schema` prunes the whole
`POST /users` operation. The deeper segments are discarded.

The granularity is by design: OAS operations and components are atomic at the
pruning level. There is no useful "remove the request body schema but keep the
rest of the operation" — either the operation parses or it gets pruned. The same
is true for components.

### 4. `tryParseAt` re-enters `stackTrail.trace` on the error path

`tryParseAt` runs its callback inside `stackTrail.trace(key, ...)`. By the time
a thrown error reaches the surrounding `catch`, the trace has already popped
`key` from the trail (that's `trace`'s pop-on-both-paths guarantee). To log the
error at the _child_ position, `tryParseAt` opens a fresh trace:

```ts
// core/context/tryParseAt.ts
try {
  return stackTrail.trace(key, (childStack) => fn(childStack));
} catch (error) {
  // ...
  stackTrail.trace(key, (childStack) => {
    context.logIssueNoKey({
      level: "error",
      stackTrail: childStack,
      // ...
    });
  });
  return undefined;
}
```

Without the re-trace, the error would log at the _parent_ location, and every
per-item failure would point at its container instead of the offending item.
With the re-trace, `INVALID_SCHEMA` issues land at `components:schemas:User`
instead of `components:schemas`.

This is also why issues stay accurately located even though the trail itself is
mutable and shared across the walker.

## Why remove the whole component, and all items that reach it?

The unit of failure is the component. An error in one property `p` of `X`
removes all of `X`, not only `p`. `X` without `p` is a wrong form of `X`, thus
all items that reach `X` would also render wrongly. Skmtc does not record
failures for each property.

The cascade goes to all depths for the same reason. When `removeErroredItems`
removes a consumer of `X` that is a component, the consumers of that component
point at a missing component. `removeErroredItems` removes them too. Thus no
item that stays in the document has a ref to a removed item. The generate phase
never gets a `DanglingRefError` because of a parse error.

The cost: this rule removes more operations than a rule for each property.
The manifest records each removal. It shows the root `INVALID_SCHEMA`, and each
removed item has an `INVALID_DEPENDENCY_REF` that names that error.

## Type-inference fallbacks (the other lenient lever)

OAS documents in the wild often omit `type` on schemas — the JSON Schema spec
made it optional. Skmtc infers when it can rather than failing:

- Schema has `properties` → assume `type: 'object'`. Logs a
  `MISSING_OBJECT_TYPE` warning.
- Schema has `items` → assume `type: 'array'`. Logs `MISSING_ARRAY_TYPE`.
- Schema has `default` or `example` that's a string → assume `type: 'string'`.
  Logs `MISSING_STRING_TYPE`.
- Schema has a recognized string `format` (`date`, `date-time`, etc.) → assume
  `type: 'string'`. Logs `MISSING_STRING_TYPE`.

These are **warnings**, not errors. The output is produced; the warning is
logged. A consumer reviewing the manifest sees both: "I got my types" and "by
the way, three of your schemas were missing `type` fields and I inferred them —
you might want to fix the source."

This is the leniency-strictness pairing in action. Lenient on input (we don't
refuse to parse), strict on diagnostics (we log every inference).

## The manifest as canonical run record

The manifest at `<root>/.skmtc/<project>/.settings/manifest.json` is the
**source of truth** for what happened in the last run. The on-screen output
reports a summary; the manifest reports every decision.

### Top-level structure

```ts
{
  deploymentId: string         // identifies the run
  traceId, spanId: string      // log correlation
  startAt, endAt: number       // unix-ms; (endAt - startAt) = wall time
  files: Record<path, {        // every file written
    lines, characters, destinationPath
  }>
  previews: Record<…, Preview>
  results: ResultsItem         // per-(generator × item) outcome
  parseIssues: ParseIssue[]    // always present; empty array = no issues
}
```

### The `results` map

Nested: `traceId → spanId → "generate" → generatorId → item →
"variant" → variant → ResultType`. The item is one to three levels:

- OAS operation: `[path][method]`
- Webhook: `["webhook"][name][method]`
- Model: `[refName]`

See
[manifest format → results](../reference/manifest-format.md#results).

```jsonc
{
  "trace-1778185255674": {
    "span-1778185255674": {
      "generate": {
        "@skmtc/gen-shadcn-form": {
          "mutation": {
            "CreateApplicant": { "variant": { "main": "success" } }
          },
          "query": {
            "GetApplicants": { "variant": { "main": "notSupported" } }
          }
        },
        "@skmtc/gen-zod": {
          "ApplicantModel": { "variant": { "main": "error" } }
        }
      }
    }
  }
}
```

Each leaf is one of:

- `success` — generator ran, produced output for this item
- `warning` — produced output with a recoverable issue logged
- `error` — generator threw or returned failure; output missing or partial
- `skipped` — item matched but deliberately skipped (e.g., by `skmtc.config.json`
  filters)
- `notSupported` — generator's `isSupported` returned false — _expected_ for
  items outside the generator's scope

### Per-operation results

The result granularity is `(generator × item)`. If you have 100 operations and 5
generators, the manifest contains up to 500 results. You can ask "which
operations did this generator process, and how?"

## Exit code derivation

The CLI exits non-zero when any parse issue has `level: 'error'` and no
`leftOut: true`. An issue has `leftOut: true` when it is in an operation that
[no generator in the stack takes](../reference/cli/generate.md#an-invalid-part-of-the-document).
The output does not need that part of the document, and the user often cannot
fix it.

```
1. parseIssues has no level: 'error' entry without leftOut: true
2. typecheck (if --typecheck) passed
   → Exit 0

vs

1. parseIssues contains any level: 'error' entry without leftOut: true
   → Exit 1

or

1. typecheck (if --typecheck) failed
   → Exit 1

or

1. Missing required CLI args in strict mode
   → Exit 2 with recipe error
```

This is the agent contract. A CI run that exits 0 is success. A run that exits 1
has its failures in the `parseIssues` array of its `--json` output, which agents
can parse and present.

A run with an `error` issue and no `RUN_FAILED` issue still writes its files and
its manifest. A run with a `RUN_FAILED` issue writes neither, and the manifest on
disk is that of the last run that did not fail. Its cause is in the output of
`skmtc generate` and in `logs.ndjson`.

## Why no thrown exceptions to the caller?

A throw-based error model is wrong for Skmtc's use case:

1. **Partial output is valuable.** A schema with 100 operations and one broken
   schema can still produce 99 useful files. Throwing on the first error kills
   the other 99.

2. **The manifest is structured.** Errors as exception messages lose structure —
   they're strings. The manifest is JSON, which agents can grep, transform, and
   route.

3. **Cascading failures need representation.** A single broken `User` schema
   produces many `INVALID_DEPENDENCY_REF` issues. A throw model would surface
   only the first; the manifest surfaces all of them as separate entries.

4. **Recoverable warnings exist.** Missing `type` fields, unexpected properties
   — these aren't errors but deserve recording. Throws can't carry warnings; the
   manifest can.

## Common questions

### What if my generator wants to fail loudly?

Generators _can_ throw. The catch in `#runSubjects` records
`result: 'error'` for that operation, and the run fails when every generator has
run. A generator that cannot make correct output for an operation should
throw: the run then writes nothing, rather than code that is wrong.

Whole-run failure (exit 1) comes from any `error` issue without
`leftOut: true`. A throw outside the
per-item catches, or any per-item error during generation, gives a `RUN_FAILED`
issue that names the phase that failed.

### Why are warnings still mirrored to stderr instead of just the manifest?

For developer ergonomics. Looking at the manifest after every run is overhead;
seeing warnings flow past on stderr surfaces issues in-the-moment. The manifest
is the canonical record; stderr is the human-readable preview.

### Can I filter out specific warnings?

Not at the engine level. The leniency-strictness pairing is intentional — we
want users to see what was inferred. If a warning is genuinely noise (e.g., your
schema legitimately doesn't declare `type` for historical reasons), the right
answer is to fix the source schema, not silence the warning.

### What if I want to abort generation on the first error?

There's no `--strict-parse` flag. You can post-process the manifest: if
`parseIssues.some(i => i.level === 'error' && !i.leftOut)`, treat the run as
failed and discard the partial output. CI flows often do this with a follow-up `jq` check
after `skmtc generate`.

### Does this philosophy apply to errors during generation too?

No. Parse reads outside input, the schema, so it tolerates faults and reports
them. Generation runs your own code, the generators and their enrichments, over
a document that Parse has already made safe. An error there is a bug or a wrong
value to fix, so the run fails and writes no files.

Each `(generator, operation)` pair still runs inside a try/catch in
`#runSubjects`, so one throw does not hide the others. The manifest
records the result of each operation, and the `RUN_FAILED` message lists each
distinct error once, with the items it failed. A wrong enrichment value names
its place in `skmtc.config.json`.

The Render phase is intentionally simpler — it's pure serialization of the file
map produced by Generate. Errors at Render time typically indicate a structural
bug (something is in `#files` that can't be stringified), which is a bug to fix
rather than a recoverable diagnostic.

## Further reading

- [The three phases](../concepts/the-three-phases.md) — where Parse-time errors get isolated
- [Refs and resolution](../concepts/refs-and-resolution.md) — how the ref-error cascade
  works
- [StackTrail reference](../reference/api/stack-trail.md) — the mutable position-stack that
  addresses, locates, and bridges to `$ref` strings
- [The manifest](../concepts/the-manifest.md) — the structured run record `parseIssues`
  lives in, plus the `results` tree and `previews`
- [Manifest format reference](../reference/manifest-format.md) — the full
  Valibot schema
- [Error codes reference](../reference/error-codes.md) — the full list of issue
  types
- [How to debug a failing generation](../using/how-to/debug-failing-generation.md) — the diagnosis workflow
  using the manifest
- [Design philosophy: lenient input, strict diagnostics](design-philosophy.md)
  — the broader rationale
