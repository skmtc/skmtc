# toArtifacts

> The top-level engine function that runs the Skmtc generation pipeline
> end-to-end: **Parse → Generate → Render**. Returns the generated artifacts and
> the manifest. This is what the Worker invokes on `GENERATE` message receipt;
> direct callers (bench scripts, embedded use cases) can also invoke it.

Everything before `toArtifacts` (the CLI, the Worker bootstrap, the generator
map construction) is orchestration. Everything after it is the engine. The
function takes a parsed OAS document, a client settings object, and a
generator map factory — and produces the artifacts and manifest.

## Source

`skmtc/deno/core/run/toArtifacts.ts`

## Signature

```ts
export function toArtifacts(args: TransformArgs): {
  artifacts: Record<string, string>;
  manifest: ManifestContent;
  logs: LogLine[];
  sidecars?: Record<string, Sidecar>;
  generationMap?: GenerationMapEntry[];
  inspection?: unknown;
};

export type TransformArgs = {
  traceId: string;
  spanId: string;
  document: SkmtcDocumentInput;
  settings: ClientSettings | undefined;
  logsPath?: string;
  stackTrail: StackTrail;
  toGeneratorConfigMap: <E = undefined>() => GeneratorsMapContainer<E>;
  startAt: number;
  silent: boolean;
  logLevel?: 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';
  attribution?: AttributionState;
  inspect?: boolean;
  onArtifact?: (path: string, content: string) => void;
};
```

## Parameters

### `traceId` and `spanId`

Tracing IDs propagated from the CLI invocation. They thread through the
`StackTrail` and end up in log lines (when logging is enabled), making it
possible to correlate engine output with CLI runs.

The CLI generates a fresh `traceId` per invocation and a fresh `spanId` per
child operation. Direct callers can pass any unique-enough strings (e.g.,
timestamps + nonces).

### `document`

The parsed input document, an OpenAPI document object:

```ts
type SkmtcDocumentInput = {
  type: "oas";
  value: OpenAPIV3.Document<Record<string, never>> & {
    webhooks?: Record<string, OpenAPIV3.PathItemObject>;
  };
};
```

`value` is an OAS 3.0, 3.1 or 3.2 document, as-is: the
engine parses each version with its own parser. `toArtifacts` does not accept
Swagger 2: convert it to 3.0 first with `toV3Document` from `@skmtc/convert`,
as the CLI does. The type is the
3.0 `OpenAPIV3.Document`, widened with `webhooks` to carry the 3.1 and 3.2
webhook map.

The post-parse internal shape is the parallel
[`SkmtcParsedDocument`](../../concepts/the-three-phases.md), which also
keys the parsed `OasDocument` on `value`.

### `settings`

The validated [`ClientSettings`](../settings/client-json-schema.md) from
`skmtc.config.json`. Carries:

- `basePath` — the output directory (relative to the manifest root)
- `paths` — per-operation path overrides
- `enrichments` — per-generator enrichment payloads
- `skip` — operations to skip
- `exclude` — components to exclude

Pass `undefined` when running without a settings file (rare; most callers have
at least minimal settings).

### `toGeneratorConfigMap`

A **factory function** that returns the generator map. Called by `toArtifacts`
to obtain the current set of installed generators:

```ts
type GeneratorsMapContainer<E> = Record<string, GeneratorEntry<E>>;

toGeneratorConfigMap: <E = undefined>() => GeneratorsMapContainer<E>;
```

**Why a factory function rather than the map directly?** It defers construction
until the engine is ready to consume it. This lets the generator-bundling step
(which may run lazily) happen at the right point in the pipeline.

Each value of the map is an Entry (the result of `toOasOperationEntry`,
`toWebhookEntry` or `toModelEntry`). The Entry has the enrichment schema. The
engine iterates the map to dispatch work.

### `stackTrail`

A `StackTrail` instance threading through Parse and Generate. Carries the
current "where in the document/generator graph are we" context for error
messages and diagnostics. See [API: StackTrail](stack-trail.md).

The CLI creates an empty `StackTrail` at the top of `toArtifacts` and passes it
down.

### `silent`, `logsPath`

#### `logsPath`

When set, structured logs are written to this path during the run. When unset,
logs are written to the console only. The console lines go to stderr, so
stdout stays free for the host's own output.

The CLI sets `logsPath` to a per-invocation directory under the project's
`.skmtc/logs/`. Direct callers typically omit it.

#### `silent`

When `true`, the run prints no log line to the console, not even an error.
The returned `logs`, the manifest and the log file still have them. The CLI sets `silent: false` for normal
runs; bench scripts and tests typically set `silent: true`.

#### `logLevel`

The lowest level that the returned `logs` keep. The default is `'WARN'`,
so `logs` has no `DEBUG` or `INFO` lines unless you ask for them. At
`'INFO'` or `'DEBUG'`, a run that is not `silent` also prints its phase
lines on the console. At `'WARN'`, the console shows the same lines as
before.

#### `startAt`

A `performance.now()` (or `Date.now()`) snapshot taken before `toArtifacts` is
called. Used for the duration calculation in the returned `ManifestContent`. The
engine subtracts `startAt` from `Date.now()` at the end of the run to compute
total elapsed time.

### `onArtifact`

Optional. The run calls it with each file when the file is complete: the
path, which is a key of `artifacts`, and the text. Use it when the host can
use each file immediately, for example to count or hash it, or to keep it in
memory.

A host that writes or sends files does not need `onArtifact`. Use
[`toArtifactsSteps`](#toartifactssteps), which can wait for each write. The
run does not wait for a promise that `onArtifact` returns, and does not catch
its rejection. The type of `onArtifact` accepts an `async` function, but do
not give it one.

With `onArtifact`:

- `artifacts` of the result is empty. The host has every file from the
  calls. `manifest.files` has every file.
- For an OpenAPI document, the run gives a file when no later subject can
  write to it or read it. The run then lets the file go. The files are the
  same as without `onArtifact`.
- The run goes subject by subject: for one model or operation, every
  generator. Without `onArtifact`, one generator runs all its subjects, then
  the next generator runs. Thus, if two generators insert into one file, the
  definitions in it can be in a different order.
- Without `onArtifact`, the run takes the model generators first, then the
  operation generators, then the webhook generators. With `onArtifact`,
  each subject runs only the generators of its kind. Thus, the order of
  these kinds in the config changes no file in either run.
- A run with `attribution.postPass` or `inspect` gives every file at the
  end.
- A run that fails has no files. Drop the files that it gave before it
  failed. After the first subject that fails, the run gives no more files.
- A generator can keep an operation or schema object from an earlier
  subject. A later subject can get a different object.

The run knows when a file is complete from the `projections` that each
generator's entry lists. See [entry factories](entry-factories.md). The run
gives a file of a generator with no list at the end.

No entry lists an
[Index](projection-bases.md#totsindexbasemember-paramsconfig), or another
projection with params. The run learns the file of such a projection from its
first insert. From then, the run keeps that file to the end, because a later
subject can insert into it again. This does not delay the other files.

The first insert can also come after the run gave the file. The run then
fails, and the error names the file and the projection. This can happen if the
file is also the file of a listed projection. To prevent it, give the Index a
file that no listed projection writes to.

A list can have an operation projection with no file of its own: a member of
an Index. The run then knows that an Index will come, but not its file. Thus
it gives no planned file until the last operation has run, and holds more
files in memory. An Index can then share a file with a listed projection,
also if its first insert is in the last operation.

A generator can write to a file that the run gave earlier. This occurs if
it inserts a projection that its entry does not list, or a model that the
subject does not reach through `$ref`s. It can also happen if listed
projections share a static that answers differently through `this`. See
[`projections`](entry-factories.md#projections-readonly-declaredprojection-optional).
The run then fails, and the error names the file.

`@skmtc/server` uses `onArtifact` for a `POST /artifacts` request without
attribution. From 0.6.0, that is each request that does not send
`attribution: true`. See
[what changes in the response](../cli/deploy.md#generate-with-or-without-attribution).
Its [`runArtifacts`](../cli/deploy.md#run-a-stack-in-your-own-process)
function gives each file to the `onArtifact` of your program.

The plan that tells the run when a file is complete costs time: about 0.6 s
for a document of 18,000 operations. A run without `onArtifact` does not
build it.

The run also builds each operation and each component schema again. To use
less memory, it lets each parsed schema go when it has parsed it. It keeps
each parsed operation without its path item, parameters, request body and
responses, and lets it go before it builds the plan. A schema that is a
`$ref` goes before the run builds the plan. After the run builds the
plan, the reach keeps the models that each model it read reaches through
`$ref`s. It lets go of the lists of the models that each operation and
webhook names.

The plan builds each operation again, one at a time, and each step builds
its operation again. The run builds a schema again when the plan or a
generator reads it, and keeps it while a later subject can reach it. For a
document of 18,000 operations, the run takes about 3.2 s, not 2.5 s.

A step that reads a schema that no subject left can reach builds it again.
Thus, a generator that reads every schema of `components.schemas` must read
them one time for each document, not in each step.

## Returns

```ts
{
  artifacts: Record<string, string>;
  manifest: ManifestContent;
  logs: LogLine[];
  sidecars?: Record<string, Sidecar>;
  generationMap?: GenerationMapEntry[];
  inspection?: unknown;
}
```

A run with `attribution.postPass` returns `sidecars` and `generationMap`. A run
with `inspect` returns `inspection`.

### `artifacts`

Map from absolute artifact path → file contents (string). The path keys include
the basePath prefix when settings provide it; otherwise they're relative to the
artifact root.

The CLI writes each `[path, contents]` pair to disk as the post-engine step. The
engine itself doesn't touch the filesystem — `toArtifacts` returns a pure value.

With [`onArtifact`](#onartifact), `artifacts` is empty: the run gave each
file to that function.

### `manifest`

```ts
type ManifestContent = {
  files: Record<string, ManifestFileEntry>;
  durationMs: number;
  diagnostics: DiagnosticItem[];
  // ...
};
```

The manifest summarizes what was generated:

- **`files`** — per-artifact metadata (generator key, source operation or
  component, generation time)
- **`durationMs`** — total elapsed (using `startAt`)
- **`diagnostics`** — parse and generate issues, severity-ranked

The CLI writes the manifest to `manifest.json` alongside the artifacts. Direct
callers can inspect it for diagnostics or skip writing it.

### `logs`

The log lines of the run, at `logLevel` and above, in order. They are not
part of the manifest. A line that a subject logs carries the subject's
`trail`, which is also its key in `manifest.results`. When a transform
throws, its `ERROR` line holds the message and the error with its stack.

At `logLevel: 'INFO'`, a run that is not `silent` also returns phase
lines. There is one after parse, one for each generator, one after
render and one with the totals. See [manifest format: `logs`](../manifest-format.md#logs-beside-the-manifest)
for the shape. The CLI writes the lines to `.settings/logs.ndjson`, and
`@skmtc/server` returns them from `POST /artifacts`.

## `toArtifactsSteps`

From core 0.80. The run of `toArtifacts` with [`onArtifact`](#onartifact), in
steps. Each step gives one file. The run then stops until you ask for the next
step, so your program can write the file and wait for the write. Use it when
the host must not hold the text of every file, or when it sends files while
the run goes on.

```ts
export function toArtifactsSteps(
  args: Omit<TransformArgs, "onArtifact">,
): Generator<ArtifactStep, ReturnType<typeof toArtifacts>, void>;

export type ArtifactStep = {
  /** The path of the file, as a key of `manifest.files`. */
  path: string;
  /** The text of the file. */
  content: string;
};
```

```ts fragment
import { toArtifactsSteps } from '@skmtc/core'

using steps = toArtifactsSteps(args)
let step = steps.next()

while (!step.done) {
  await write(step.value.path, step.value.content)
  step = steps.next()
}

const { manifest } = step.value

if (manifest.parseIssues.some(({ type }) => type === 'RUN_FAILED')) {
  await removeWrittenFiles()
}
```

- The files, their order and the result are the same as with `onArtifact`.
  The result is the value that the generator returns: `artifacts` is `{}`, and
  `manifest` and `logs` are complete.
- `toArtifactsSteps` is a synchronous generator. Your program waits between
  the steps, not the run. Nothing runs before the first `next()`.
- The parse of the document is part of the first step. A step can run more
  than one subject, because a subject can complete no file.
- With `attribution.postPass` or `inspect`, the first step runs every subject.
  The steps then give the files.
- Do not change `document` or `settings` until the generator ends. Each step
  reads them again. If you change the document between two steps, later files
  have the new content, and no issue tells you.
- `manifest.endAt` includes the time that your program waited.
- If the folder of `logsPath` does not exist, the first `next()` throws the
  file error.

**Drop the files of a run that fails.** A run can fail after it gave files. It
then gives no more files, and returns a result with a `RUN_FAILED` issue and no
`manifest.files`. The files that you have are not a complete result, so delete
them.

**Stop early.** Declare the generator with `using`, or leave a `for...of`
loop with `break`. Each one calls `return()` on the generator, also when your
program throws an error. The run then closes its log file and makes no more
files. Drop the files that you have. If you do not stop a run that you leave,
its log file stays open.

If you give `return()` no value, TypeScript reports an error on the type
`Generator`. Declare the variable as `Iterator` with the same type arguments,
and call `steps.return?.()`.

## Behavior

Internally, `toArtifacts` runs three sequential phases:

```
toArtifacts
  ├── 1. Parse:     document → OasDocument (parsed model)
  ├── 2. Generate:  parsed model → File/Projection/Definition tree
  └── 3. Render:    file tree → artifacts (Record<path, contents>)
```

Each phase creates and tears down its own context (`ParseContext`,
`GenerateContext`, `RenderContext`). See
[the three phases concept](../../concepts/the-three-phases.md) for the detailed
flow.

The phases are sequential and synchronous, and so is the function. Errors from Parse cascade to
Generate via `removeErroredItems` (transitive pruning); Generate errors don't
cascade to Render — the partial output is returned.

## Example

### From a bench script

When you want to measure engine performance without the CLI/worker overhead:

```ts
import { StackTrail, toArtifacts } from "@skmtc/core";
import { toGeneratorConfigMap } from "./my-generators.ts";

const startAt = performance.now();
const result = toArtifacts({
  traceId: "bench-001",
  spanId: "bench-001",
  document: { type: "oas", value: openApiSpec },
  settings: clientSettings,
  stackTrail: new StackTrail(),
  toGeneratorConfigMap,
  startAt,
  silent: true,
});

console.log(
  `Generated ${
    Object.keys(result.artifacts).length
  } files in ${result.manifest.durationMs}ms`,
);
```

### From the Worker

The standard production path. Worker boots, receives `GENERATE` message, calls
`toArtifacts`, posts result back:

```ts
self.addEventListener("message", (event) => {
  if (event.data.type === "GENERATE") {
    const { artifacts, manifest } = toArtifacts(event.data.args);
    self.postMessage({ type: "RESULT", artifacts, manifest });
  }
});
```

This is what `skmtc generate` triggers.

### From tests

Tests of generator behavior typically build a minimal `openApiSpec` fixture,
call `toArtifacts`, and assert on `result.artifacts['some/path.ts']`:

```ts
test("zod generator produces userBody for User schema", () => {
  const result = toArtifacts({
    traceId: "t",
    spanId: "t",
    document: { type: "oas", value: minimalSpec },
    settings: undefined,
    stackTrail: new StackTrail(),
    toGeneratorConfigMap: () => ({ zod: ZodEntry }),
    startAt: 0,
    silent: true,
  });

  expect(result.artifacts["models/User.generated.ts"]).toContain("z.object");
});
```

## Common questions

### Why does `toArtifacts` need a `toGeneratorConfigMap` _function_ rather than just a map?

Deferred construction. The engine first calls the map factory after Parse has
produced the document, and it can call it more than once in a run. This lets
generator initialization happen lazily — useful when generator construction is
expensive, or when generator selection depends on runtime state. Return the
same entries on each call.

The map is `{ <name>: <entry> }`. The names are yours: the engine reads the
values, and finds an entry by its `id`. In practice, most callers' factories
return a static map, such as `() => ({ zod: ZodEntry, forms: FormsEntry })`.

### Does `toArtifacts` write to disk?

No. The function is pure: it returns artifacts as in-memory
`Record<path, contents>`. Disk writes happen in the CLI's worker-result handler,
after `toArtifacts` returns.

This separation makes the engine testable (no fs cleanup) and embeddable
(callers can route artifacts to any sink — git commits, in-memory diffs, S3,
etc.).

### What's the relationship between `toArtifacts` and the CLI?

The CLI handles:

1. Bootstrap (load `deno.json`, `skmtc.config.json`)
2. Pre-parse OAS host-side (for the `structuredClone` reason)
3. Spawn the worker
4. Pass the args (which include the pre-parsed document) to the worker
5. Worker calls `toArtifacts`
6. CLI receives the result and persists artifacts + manifest

`toArtifacts` is step 5. Steps 1–4 and 6 are CLI orchestration. See
[the three phases](../../concepts/the-three-phases.md) for the full lifecycle.

### Why `async` if the phases are synchronous?

`toArtifacts` is not `async`. It returns the result, not a promise, and the
thread does nothing else until the run ends. To wait between two files, use
[`toArtifactsSteps`](#toartifactssteps).

### Can I run multiple `toArtifacts` invocations in parallel?

Not in one thread: each call ends before the next one starts. To run them at
the same time, give each one a worker.

Your program can start two runs of [`toArtifactsSteps`](#toartifactssteps) in
one thread, and take a step from each in turn. The state of a run is in the
contexts that it makes. Core also keeps the active run in a module variable.
The static `toIdentifierName` of a projection reads it, to give the name that
the run gave. Core sets that variable for the time of a step only. Thus,
between its steps, a run does not change the names of another run.

Give each run its own `StackTrail` and its own `traceId`. If you use
`logsPath`, give each run its own `spanId` also: it is the name of the log
file.

## Related types

```ts
type SkmtcDocumentInput = {
  type: "oas";
  value: OpenAPIV3.Document<Record<string, never>>;
};

type GeneratorsMapContainer<E> = Record<string, GeneratorEntry<E>>;

type ManifestContent = {
  files: Record<string, ManifestFileEntry>;
  durationMs: number;
  diagnostics: DiagnosticItem[];
};
```

## See also

- [The three phases concept](../../concepts/the-three-phases.md) — Parse →
  Generate → Render in detail
- [The worker runtime concept](../../concepts/the-worker-runtime.md) — how
  toArtifacts is invoked
- [API: ParseContext](parse-context.md) — phase 1
- [API: GenerateContext](generate-context.md) — phase 2
- [API: RenderContext](render-context.md) — phase 3
- [API: StackTrail](stack-trail.md) — tracing parameter
- [Reference: skmtc.config.json schema](../settings/client-json-schema.md) — what
  `settings` carries
- [Glossary: toArtifacts, Manifest, Artifact](../glossary.md)
