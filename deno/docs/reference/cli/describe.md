# skmtc describe

> Report a project's preview metadata by running its bundle
> read-only: supported subjects (operations / models) per generator,
> the form-renderable enrichment descriptors, and the schema-derived
> enrichment defaults.

`describe` builds the project's bundle, loads it and the schema, then
asks each installed generator what it *would* act on — without writing
any files. The bundle is built in a temporary directory, from the
project's `deno.json` and `deno.lock` as they are (`deno bundle
--frozen`), so it writes nothing to the project. The build downloads a
pinned package only when the Deno cache lacks it, and gives up after
20 seconds. After you change a pin, run `skmtc generate` once
before `describe`: the frozen build refuses pins that `deno.lock` has
not seen, and exits 1 saying so. It's the introspection half of `generate`: the same
subject-support decisions, reported instead of executed.

## Synopsis

```
skmtc describe [project] [schema] [--json]
```

Like `clean` and `doctor`, `describe` has no interactive Ink variant —
it always runs headless and emits text or `--json`.

## Arguments

### `[project]`

The target project name. Required — when omitted, the CLI exits with a
recipe error (exit 2) pointing at `ls .skmtc/` to discover valid
project names. (Declared optional in the parser only so the recipe
error fires instead of a terse "missing argument".)

### `[schema]`

Schema source (URL or local path). Optional; falls back to
`skmtc.config.json#source`, exactly like [`generate`](generate.md).

## Options

### `--json`

Write the metadata as a single structured JSON object to stdout.
Implies `--no-input`.

## Output

Per generator:

- **Supported subjects** — the operations (path + method) or models
  (ref names) the generator's `isSupported` accepts for this schema.
- **Enrichment descriptors** — the generator's enrichment schema in a
  form-renderable shape (what a UI would render to collect enrichment
  values).
- **Enrichment defaults** — the schema-derived default enrichment
  values.
- **Enrichment schemas** (`enrichmentSchemas` with `--json`): the
  enrichments of the generator as JSON Schemas. There is one for each
  scope that the generator declares (`subject`, `generator`, `stack`).
  They keep what the descriptors do not have:
  - a `v.strictObject`
  - a number
  - a rule such as `v.regex`
  - the text of `v.description(...)`

  A project that pins an `@skmtc/core` before 0.85.1 has no
  `enrichmentSchemas`.

[`config-schema`](config-schema.md) joins the supported subjects and the
enrichment schemas into the JSON Schema of the project's config.

## See also

- [generate](generate.md) — the write half of the same pipeline
- [Enrichments concept](../../concepts/enrichments.md)
