# skmtc generate

> Run the Skmtc generation pipeline against a schema.

The most-used CLI command. Builds the project's bundle, parses the
schema, runs every installed generator, writes output files, writes
the manifest.

## Synopsis

```
skmtc generate <project> [schema] [--save] [--watch] [--typecheck] [--tsconfig <path>] [--tsc-cmd <cmd>] [--anchors | --no-anchors] [--count-tokens] [--overlay <overlay>] [--debug [--auto]] [--json] [--no-input]
```

## Arguments

### `<project>`

The Skmtc project name — the subdirectory name under
`<root>/.skmtc/`. Required in strict mode.

### `[schema]`

Optional. Path or URL to the schema source. If omitted, resolved
from `.settings/skmtc.config.json#source`.

If neither is set:

- Interactive mode → prompts for the source via Ink UI
- Strict mode → exits with code 2 and a recipe error

## Options

### `--save`

Store the `[schema]` argument as the top-level `source` of the
project's config file. Later runs then need no schema argument.

- The command stores the value as you typed it: a URL, or a path from
  the folder that holds `.skmtc/`.
- The command stores the source after a run with no `error` level issue.
  A run with such an issue stores nothing, and the source that was there
  stays. An issue with `leftOut: true` does not count (see
  [Exit codes](#exit-codes)). A failed `--typecheck` does not stop the
  save. `generate` takes any text a URL returns as the schema. Thus
  the command stores a source only after it gave a result.
- No other key of the config changes. The file keeps its indent and
  its trailing newline, and a `source` that was there keeps its place.
  A project on `client.json` keeps that file.
- `--save` with no `[schema]` exits with code 2.
- `--save` with `--debug` exits with code 2. A debug session stores
  nothing.
- A name that is not a project exits with code 2, as it does without
  `--save`.
- A project with no config file exits with code 1 and generates
  nothing. Run `skmtc init` first.
- A config that does not fit its schema exits with code 1 and
  generates nothing. The error names each key that does not fit.
  Repair the file.

### `-w, --watch`

The command does one run, then one more run after each change. It
continues until you press `Ctrl+C`. See [Watch mode](#watch-mode).

Do not use `--watch` with `--json`, `--save` or `--typecheck`. Each of
these flags is for one run that ends. The command exits with code 2 and
a recipe error.

### `--typecheck`

Run `tsc --noEmit` against the consumer's tsconfig after generation,
scoped to the files this run wrote. Adds a `typecheck` field to the
JSON output.

A `failed` typecheck causes exit code 1, even when the run otherwise
succeeded. Generated files stay on disk; the operator can fix the
generator and re-run.

On Windows, `--typecheck` does not work yet, and can report a pass
when it checked nothing
([#353](https://github.com/skmtc/skmtc/issues/353)). Run `tsc`
yourself instead.

### `--tsconfig <path>`

Override the tsconfig used by `--typecheck`. Default: walk up from
`basePath` looking for the nearest `tsconfig.json`.

### `--tsc-cmd <cmd>`

Override the typecheck command. Default: `npx tsc`. Useful for
projects using pnpm/bun:

```bash
skmtc generate my-api --typecheck --tsc-cmd "pnpm exec tsc"
skmtc generate my-api --typecheck --tsc-cmd "bunx tsc"
```

### `--anchors` / `--no-anchors`

Force gen-maps (attribution) output on or off, overriding
`skmtc.config.json#settings.anchors.enabled`. When on, the run writes
sidecars plus a generation map under `.skmtc/<project>/.maps/`.

### `--count-tokens`

Count the GPT tokens of the generated files with `gpt-tokenizer`.
The summary line then starts `Generated <tokens> tokens, <files> files`,
and the `--json` result gains `stats.tokens`. Without the flag, the run
does not load the tokenizer, the summary line is
`Generated <files> files[ under <basePath>] in <time>ms.`, and `stats`
has no `tokens` key.
The count grows with the output: for a large output it can take longer
than the generation.

### `--overlay <overlay>`

Apply an [OpenAPI Overlay](https://spec.openapis.org/overlay/v1.2.0.html)
document to the schema before generation. The value is a path or an
http(s) URL. A relative path starts at the Skmtc root. Give the flag
one time for each overlay: the overlays apply in the order of the
flags.

With the flag, the run does not use `overlays` of
`skmtc.config.json`. Without the flag, the run applies that list.

The run stops, with exit 1, when Skmtc cannot read an overlay or when
an action fails. A target that finds nothing gives a warning on
stderr. See [How to apply overlays before
generation](../../using/how-to/apply-overlays.md).

### `--debug`

Run generation under the V8 inspector in source mode (not the
bundle), so a debugger can pause on breakpoints in generator code
and inspect the live files map at each stop. Pairs with the Skmtc
Debug VS Code extension. Routes to a separate debug code path.

### `--auto`

With `--debug`, run generation immediately instead of waiting for a
debugger to attach.

### `--json`

Write a single structured JSON object to stdout. Implies `--no-input`.
Do not use it with `--watch`.

The engine writes its log lines, such as a `[WARN]` line for a parse
warning, to stderr, so you can pipe stdout to `jq`. The parse issues
are also in the object's `parseIssues`. A generator that writes to
stdout (`console.log`) breaks this, because the Worker shares the
CLI's stdout (see [Where warnings go](#where-warnings-go)).

### `--no-input`

Disable interactive prompts. Required arguments must be provided up
front. Failures produce recipe errors on stderr.

Automatically inferred when stdin/stdout is non-TTY (CI, pipes,
agent contexts).

## Behavior

### Schema source resolution

Resolution order:

1. Explicit `[schema]` argument on the command line
2. `skmtc.config.json#source` field
3. Interactive prompt (TTY only — strict mode fails with recipe)

The first non-undefined value wins.

### How the CLI reads YAML

The CLI reads a YAML document as YAML 1.2, which is the version that
OpenAPI names. `generate`, `overlay` and `convert` use one reader, so a
document has the same values in each command. `lint` has its own reader,
which reads YAML as Spectral does.

| In the document | Value |
| --- | --- |
| `2024-01-15`, `2024-01-15T10:00:00Z` | the string, not a date |
| `yes`, `no`, `on`, `off` | the string, not a boolean |
| `017` | the number 17 |
| `0o17`, `0x1F` | the numbers 15 and 31 |
| `1_000`, `1:30` | the string |
| `.inf`, `-.inf`, `.nan` | `null` |
| `<<: *base` | the keys of `base`, merged into the map |

The reader refuses a document that JSON cannot hold. The error names the
line. These are the causes:

- A key is in one map twice.
- The text has more than one YAML document.
- A key is a map or a list.
- A tag is not one of `!!str`, `!!int`, `!!float`, `!!bool`, `!!null`,
  `!!map` and `!!seq`.
- The value of `<<` is not a map or a list of maps.
- A string in double quotes has half of a surrogate pair, such as
  `"\ud83d"`. A full pair, such as `"😀"`, is one character.
- A key on one line has more than 1024 characters. YAML 1.2 has this
  limit. The error is `Mapping values are not allowed in this context`.
  Write the key as `? key` on one line and `: value` on the next line.
- The document has more than 1024 levels of maps and lists.
- The anchors and the aliases of the document make more than 5,000,000
  values. The values that the text itself has have no limit.

A deployed stack gets the same values as a local run: the CLI reads the
YAML and sends JSON to the stack.

A `%YAML 1.1` line does not change the rules. Put quotes around a value
that must stay a string in every YAML reader, such as `"2024-01-15"`.

Before version 0.21.0 the CLI read `2024-01-15` as a date and `017` as
the number 15, and it read `0o17` as a string.

### Routing

- Explicit `[schema]` OR `skmtc.config.json#source` set → runs
  `generateLocal` directly (no Ink UI).
- Neither set in interactive mode → mounts the Ink prompt.
- Neither set in strict mode → exits 2 with a recipe error.

### Watch mode

With `--watch`, the command generates one time and then watches these
paths:

- The project folder, `.skmtc/<project>/`. This holds the source of
  each cloned generator and the project `deno.json`.
- The schema, when it is a local file.
- Each overlay that is a local file.

The command does not watch a schema or an overlay from a URL.

A change to a watched path starts a run. Each run reads the project
config and the schema again, builds the bundle, and generates. Only the
first run can use the `bundle.js` on disk.

| Change | Starts a run? |
|---|---|
| Edit, add or delete a file of a cloned generator | Yes |
| Edit the project `deno.json` | Yes |
| Edit the schema file or an overlay file | Yes |
| Edit `skmtc.config.json` | No. The next run reads it. |

These paths in the project folder start no run:

- `.settings/`, `bundle.js`, `worker.ts` and `deno.lock`. A run writes
  them.
- The anchors folder: `settings.anchors.out`, or `.maps`. A run with
  anchors on writes it.
- `.skmtc-stack-*`. These are temporary files of `install` and
  `clone`.
- `node_modules/` and `.git/`.

The command reads the list of paths one time, at the start. Start the
command again after you change `source`, `overlays` or
`settings.anchors.out` in the config.

The command waits 250 ms after the last change before it starts a run.
Thus, a group of saves from an editor starts one run. A change during a
run starts one more run after it.

Each run prints the summary of a run without `--watch`: the files, the
parse issues and the enrichment warnings. With `--count-tokens`, it
prints the token count too.

A run that fails prints its error with a time, and the command
continues. Correct the file and save it again.

Each line of the output starts with the time:

```
[18:19:02] bundling…
[18:19:02] bundled in 5ms · generating…
[18:19:02] Generated 1 files under ./src in 27ms.
[18:19:02] watching /app/.skmtc/my-api
[18:19:02] watching /app/openapi.json
[18:19:03] changed: /app/openapi.json
```

The `watching` lines show that the command is ready. A change before
them starts no run.

Before the first run, the command reads the config and the schema one
time. An error there ends the command, with the exit code of a run
without `--watch`.

A run with `--watch` and no schema source is not a watch run. In a
terminal, the Ink prompt asks for the schema. In strict mode, the
command exits 2.

### The bundle is built when its inputs change

A local project runs a `bundle.js` built from the pins and generator
source it has now, in every mode. `generate` writes `worker.ts` from
`deno.json#imports`, then compares a fingerprint of the build's inputs
with `.settings/bundle-inputs.json`, the record of the last build. The
inputs are `deno.json`, `deno.lock`, `worker.ts`, the CLI version and
the Deno version. They also include every file of each workspace folder
and local-path import (a cloned generator), and each local file of the
last build's module graph. The record also holds a digest of the
`bundle.js` it describes. When the fingerprint matches and `bundle.js`
is that file, `generate` runs it and starts no `deno` subprocess.

In every other case it builds. It runs `deno bundle` into a temporary
file and renames it over `bundle.js`. Then it runs the new bundle. A
command running at the same time never loads a half-written bundle.
It writes the record only when it can fingerprint the inputs.

The first build of a new project writes `deno.lock` and then the
record, so the next run can reuse the bundle. These projects build on
every run:

- a project without `deno.lock` after the build, for example with
  `"lock": false`;
- a project with a `jsr:` or `npm:` import that `deno.lock` does not
  hold, because that range can change;
- a project that sets `importMap`, `scopes`, `links` or `patch`;
- a project with a `workspace` pattern, or a workspace `deno.jsonc`.

Do not commit `.settings/bundle-inputs.json`.
After you change a pin or edit a cloned generator, run
`skmtc generate` again. You do not need `skmtc bundle` first.

The build takes about 0.4 seconds with a warm Deno cache. The first
build after a pin change takes longer while Deno downloads the new
packages.

If the build fails, `generate` exits 1 with the `deno bundle` error
and writes no files. The previous `bundle.js` stays on disk, but no
command runs it. Remote generation (`skmtc.config.json#serverUrl`)
runs on the stack server and builds nothing locally.

### One copy of `@skmtc/core`

Before it bundles, the build checks the module graph of `worker.ts`
for more than one copy of `@skmtc/core` or of a `@skmtc/lang-*`
package. A graph it can't read is refused too, since nothing checks
the bundle afterwards. Generation with two copies would write empty files and exit
0, so `generate` refuses with exit 1 and names the packages that
import each copy:

```
Error: Project "api" resolves more than one copy of @skmtc/core:
  @skmtc/core 0.1.0 ← @skmtc/worker@0.1.0
  @skmtc/core 0.2.0 ← @skmtc/gen-a@0.2.0
```

Change the pins in the project's `deno.json` so that the listed
packages agree, then run `skmtc generate` again. `skmtc bundle` and
`generate --debug` run the same check (see
[bundle reference](bundle.md#one-copy-of-skmtccore)).

### Worker spawn and protocol

The CLI spawns a Deno Worker from the project's `bundle.js` —
remote-only and hybrid projects alike. Worker permissions:
`read`, `write`, `env=true`; `net=false`, `run=false`.

Three-message protocol: `READY` (worker boot) → `GENERATE` (host →
worker with `{ document, clientSettings }`) → `RESULT` (worker → host
with `{ artifacts, manifest }`). On unrecoverable worker error,
`ERROR` is posted instead.

See [the-worker-runtime concept](../../concepts/the-worker-runtime.md).

### Format of the files

With [`settings.format`](../settings/client-json-schema.md#settingsformat-optional)
in the config, the CLI formats the files before it writes them. Without the
setting, it writes them as the generators made them. When Skmtc cannot format a
file, it writes that file as the generator made it. It also prints a warning on
stderr, and the exit code does not change. See
[How to format generated files](../../using/how-to/format-generated-files.md).

### Persisting the manifest

After the worker returns, the CLI writes:

- Every artifact to its resolved destination path under `basePath`
- `.skmtc/<project>/.settings/manifest.json` — the canonical record

Each run that does not fail overwrites the manifest. A run with a
`RUN_FAILED` issue writes nothing (see
[Worker-side failures](#worker-side-failures)). See
[manifest-format](../manifest-format.md).

### The JSON Schema of the config

After the run, `generate` makes the JSON Schema of the project's config
again, from the bundle and the API document of the run. This is one more
read-only pass in a Worker. The CLI writes
`.settings/config.schema.json` only when the content of the schema changed.
The run then says so in one line. The first time, it also adds
`$schema` to the config.

The run does not read the schema. A schema that the CLI cannot make
does not stop the run: the line says why. With `--json`, the result is
in `configSchema`.

The schema is for the document that the config names. These runs leave
it as it is:

- a run on a deployed stack (`serverUrl`)
- a run with a `[schema]` argument that is not the config's `source`. With
  `--save` it becomes the `source`, so the CLI makes the schema.
- a run with `--overlay`
- a run in the interactive view

See [config-schema](config-schema.md).

### Where warnings go

The engine writes its log lines to stderr in every mode. A parse
warning is one `[WARN]` line, and a parse error is one `[ERROR]` line.
On stdout the engine writes only the result: the summary and the
`Parse issues` list in text mode, or the JSON object with `--json`.

The Worker runs in the CLI process, so a generator's `console.log`
also goes to the CLI's stdout, and with `--json` it breaks the JSON.
A generator that prints its own lines must use `console.error`.

## JSON output

> **Two JSON shapes — read carefully.** The `--json` stdout shape
> documented here is **different** from the on-disk
> `manifest.json` shape (described in
> [`reference/manifest-format.md`](../manifest-format.md)). Stdout
> flattens `files` to a top-level string array of paths and **does
> not** include the per-item `results` tree. Recipes assuming the
> manifest shape against stdout will silently produce `null`. When
> writing a `jq` recipe, decide first *which JSON* you are
> querying.

```jsonc
{
  "type": "generated",
  "projectName": "my-api",
  "basePath": "mobile-app/src",            // or null if not configured
  "manifestPath": ".skmtc/my-api/.settings/manifest.json",
  "stats": {
    "tokens": 201029,                      // only present with --count-tokens
    "lines": 1234,
    "files": 753,
    "totalTimeMs": 180
  },
  "files": [
    "mobile-app/src/types/User.generated.ts",
    "mobile-app/src/services/useCustomer.generated.ts",
    "..."
  ],
  "errors": [
    ["trace-1778185255674", "span-1778185255674", "generate",
     "@skmtc/gen-zod", "BrokenModel", "variant", "main"]
  ],
  // Each entry is a path through manifest.results ending at an 'error'
  // leaf. Shape: [traceId, spanId, "generate", generatorId, ...item, "variant", variant].
  "parseIssues": [
    {
      "protocol": "oas",
      "level": "warning",
      "type": "MISSING_OBJECT_TYPE",
      "location": "components:schemas:User",
      "message": "..."
    }
  ],
  "typecheck": {                           // only present with --typecheck
    "type": "passed",
    "tsconfig": ".../tsconfig.json",
    "filesChecked": 42
  },
  "savedSource": {                         // only present with --save
    "source": "./schema.json",
    "configPath": ".../.skmtc/my-api/.settings/skmtc.config.json",
    "changed": true,                       // false when it was already stored
    "stored": true                         // false for an error issue without leftOut
  }
}
```

When `generate` cannot read the schema, or cannot apply an overlay, it
prints this object, prints the reason on stderr too, and exits 1:

```jsonc
{
  "type": "failed",
  "projectName": "my-api",
  "stage": "schema",
  "reason": "could not apply the overlays:\n  fixes.yaml: $.info.title: The target selects a primitive value, which takes only a primitive value. The new value is an object"
}
```

### Field reference

- **`type`**: always `"generated"` on success.
- **`projectName`**: echoed from the argument.
- **`basePath`**: the resolved `basePath` from `skmtc.config.json` (string)
  or `null` if not configured.
- **`manifestPath`**: where the manifest was written.
- **`stats`**: aggregate counts. `tokens` is present only with
  `--count-tokens`, and counts via `gpt-tokenizer` on the artifact
  contents. It is never `null`: test for the key.
- **`files`**: every destination path written by this run.
  Resolved paths (after `basePath` application).
- **`errors`**: An array of *paths* through `manifest.results`. Each
  path terminates at a leaf whose result value is `'error'`. The
  shape is `[traceId, spanId, "generate", generatorId, ...item,
  "variant", variant]`. The item has one or more elements:
  - OAS operation: `path, method`
  - Webhook: `"webhook", name, method`
  - Model: `refName`

  For example, a failed `GET /pets` is
  `[…, "generate", "@skmtc/gen-md-docs", "/pets", "get", "variant", "main"]`.
  `errors[i][0]` is **not** a file path. To find the file of an
  error, look up the item with the `toExportPath` of the generator.
- **`parseIssues`**: forwarded verbatim from
  `manifest.parseIssues`. Each issue has `protocol`, `level`,
  `type`, `location`, `message`, optional `cause`. An `error` issue in
  an operation that no generator takes also has `leftOut: true`.
- **`configSchema`**: what the run did with the JSON Schema of the
  config. Its `type` is `created`, `updated`, `current` or
  `unavailable`. It also has `path` or `reason`. A run that
  leaves the schema as it is has no `configSchema`. See
  [config-schema](config-schema.md#output).
- **`typecheck`**: present only with `--typecheck`. See subsection.

### `--typecheck` output shape

Discriminated on `type`:

```jsonc
// All good
{
  "type": "passed",
  "tsconfig": ".../tsconfig.json",
  "filesChecked": 42
}

// Errors in this run's files
{
  "type": "failed",
  "tsconfig": "...",
  "filesChecked": 42,
  "diagnostics": [
    {
      "file": "mobile-app/src/forms/Customer.generated.tsx",
      "line": 23,
      "column": 7,
      "code": 2322,
      "category": "error",
      "message": "Type 'string | undefined' is not assignable to type 'string'."
    }
  ]
}

// Couldn't find a tsconfig walking up from basePath
{ "type": "no-tsconfig", "message": "...", "hint": "..." }

// tsc command itself failed (no npx, no tsc installed, etc.)
{ "type": "tsc-error", "message": "...", "hint": "..." }

// Nothing to check (no files written)
{ "type": "skipped", "reason": "no-files", "message": "..." }
```

Only `type: "failed"` causes exit 1. The other outcomes are
informational.

## Examples

### Basic generation

```bash
skmtc generate my-api ./schema.json
```

### First run: generate and store the schema source

```bash
skmtc generate my-api ./schema.json --save
skmtc generate my-api                      # the next run
```

### Agent / CI invocation

```bash
skmtc generate my-api --json --no-input
```

### With typecheck

```bash
skmtc generate my-api --json --typecheck --tsc-cmd "pnpm exec tsc"
```

### Watch mode while you edit a cloned generator

```bash
skmtc clone my-api -g @skmtc/gen-shadcn-form --json
skmtc generate my-api ./schema.json --watch
```

Each save of a file in `.skmtc/my-api/gen-shadcn-form/` builds the
bundle and generates again. Press `Ctrl+C` to stop.

### Source pinned in skmtc.config.json

After setting `"source": "./schema.json"` in skmtc.config.json:

```bash
skmtc generate my-api
```

No schema argument needed.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success — no fatal parse issues, typecheck (if requested) passed |
| `1` | parseIssue at level `error` without `leftOut: true`, OR `--typecheck` returned `type: "failed"`, OR worker error, OR the bundle build failed, OR the module graph holds more than one copy of `@skmtc/core` or a `@skmtc/lang-*` package, OR the schema could not be read (for a URL: a status that is not 2xx, or a body that is not a schema) |
| `2` | Required argument missing (recipe error on stderr), OR `--watch` passed with `--json`, `--save` or `--typecheck` |

With `--watch`, the command exits 0 on `Ctrl+C`. A run that fails does
not end it.

### An invalid part of the document

An invalid operation makes the run fail only when the project generates
from it:

| What is wrong | Exit code |
|---|---|
| An operation or a webhook that no generator in the stack takes is invalid | `0`. The issue stays in `parseIssues` with `leftOut: true`, and in the text output |
| An operation or a webhook that a generator in the stack takes is invalid | `1` |
| A component schema is invalid, or another part outside one operation | `1` |
| A generator throws | `1`, and the run writes no files |
| `--typecheck` fails | `1` |

A generator takes an operation unless one of these is true:

- It is not an operation generator. For a webhook, it is not a webhook
  generator. A model generator takes no operation, also when it makes a
  model from a schema in the operation. When that operation is invalid,
  the run does not make the model.
- `settings.skip` names the whole generator.
- The generator has an `include` filter for operations, and the filter
  does not name the operation.
- Its `skip` filter names the operation for every variant, with an empty
  list.

`isSupported` has no effect here. A generator with no filter takes the
operation, also when its `isSupported` refuses it.

The project bundle must have a `@skmtc/core` that writes `leftOut`. With
an earlier core, each `error` issue makes the run exit `1`.

## Worker-side failures

When the worker encounters an unrecoverable error
(`toArtifacts` throws), it synthesizes a `RUN_FAILED` issue with
`level: "error"` and posts it via the manifest. Its `location` names
the phase that failed, for example `toArtifacts:render`, and its
`cause` holds the stack. The CLI sees the issue, prints it, and exits 1.

A run with a `RUN_FAILED` issue **writes no files and no manifest**.
The CLI keeps the files and the `manifest.json` of the last run that
did not fail. The next run reads that manifest to remove the files
that it no longer writes. Thus, after a failed run, the manifest
on disk is the record of an earlier run. Read the cause in the output
of `skmtc generate` (`parseIssues` with `--json`), and in the `ERROR`
lines of `.skmtc/<project>/.settings/logs.ndjson`.

## See also

- [`skmtc bundle`](bundle.md) — build the bundle without generating
- [`skmtc doctor`](doctor.md) — diagnose setup before generating
- [manifest format](../manifest-format.md) — what the run produced
- [error codes](../error-codes.md) — interpret `parseIssues`
- [CLI overview](overview.md) — shared conventions and workflow
- [How to debug a failing generation](../../using/how-to/debug-failing-generation.md) — when generation fails
