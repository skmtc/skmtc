# skmtc config-schema

> Write the JSON Schema of a project's `skmtc.config.json`, so that an
> editor completes and checks the enrichments of each generator.

Each generator declares its own enrichments, so the settings that a config
takes depend on the stack. The subjects that a config can name depend on the
API document. `config-schema` writes one JSON Schema for the two:

```
.skmtc/<project>/.settings/
  skmtc.config.json
  config.schema.json     written by the CLI
```

The config points at the file with its `$schema` key. The CLI adds the key
the first time it writes the schema, and leaves a `$schema` that is there
already:

```json
{
  "$schema": "./config.schema.json",
  "source": "openapi.json",
  "settings": {}
}
```

An editor that reads JSON Schema then completes keys, shows the description
of a setting and marks a wrong value. An agent can read the same file.

Do not edit `config.schema.json`. Commit it: completion then works right
after a `git clone`, and a change to the settings shows in review.

## Synopsis

```
skmtc config-schema [project] [schema] [--check] [--json]
```

`config-schema` has no interactive variant. It builds the project's bundle in
a temporary directory, as [`describe`](describe.md) does, and runs the same
read-only pass.

## Arguments

### `[project]`

The name of the project. Required: without it the CLI exits 2 with a recipe
that points at `ls .skmtc/`.

### `[schema]`

The API document (a URL or a local path). Optional. Without it the command
reads `skmtc.config.json#source`, with the `overlays` of the config.

## Options

### `--check`

Write nothing. Exit 1 when there is no schema file, or it is out of date. Use it
in CI to find a committed schema that does not match the stack and the API
document.

### `--json`

Write the result as one JSON object to stdout.

## What the schema says

The CLI makes the schema from the stack and the API document, and from nothing
else. It does not read the enrichments, `include` or `skip` of the config.

- **`settings.enrichments`** has one key for each generator of the stack, and
  `_stack` when a generator reads it. A key for any other generator is an
  error.
- **Under a generator** there is one key for each subject of the document:
  - an operation generator: a path, with its methods under it
  - a webhook generator: a name, with its methods under it
  - a model generator: a model name

  These are all the subjects of the document, not only those that the
  generator's `isSupported` accepts. A run also reads the enrichments of a
  subject that another generator inserts. A key for a path, a method or a
  model that the document does not have is an error. A model generator also
  takes a key that starts with `#/`. Such a key points to a schema that is
  not a component, and the schema accepts each one.
- **Under a subject** the schema accepts each variant name, because the user
  names the variants. It needs `main`, as a run does. Each variant takes the
  generator's own schema for one subject.
- **`_generator`** takes the generator's schema for its run-constant
  settings, when the generator declares one.
- **`settings.include` and `settings.skip`** take the same generator ids and
  subjects.
- **The rest of the config** (`source`, `settings.basePath` and so on) has
  the types that the CLI reads the file with.

The schema of a generator's settings comes from the Valibot schema that the
generator declares. The description of a setting comes from
`v.description(...)` in the generator.

The schema does not refuse a config that a run accepts. So a rule that JSON
Schema cannot say is absent from the file, and a run still applies it:

- a `v.check` function
- a `v.regex` with a flag other than `u`, such as `/…/i`
- each rule after a `v.transform` in a pipe

The schema is too strict in one case: a rule on the length of a text after
`v.trim`. The schema applies the rule to the text as written. It can thus
refuse a text that has spaces around it.

## When the schema is made again

No one has to remember to run this command. `skmtc generate` makes the schema
again before each run, and `generate --watch` before each run of the watch.
The CLI writes the file only when its text changed, and the run then says so
in one line:

```
Config schema updated: API changed
```

The causes are `API changed`, when the subjects are different, and `generator
settings changed`, when the schema of a generator is different.

Run `config-schema` yourself when you changed a generator or the API document
and want the editor to know before the next run.

Three kinds of run leave the schema as it is:

- A run on a deployed stack (`skmtc.config.json#serverUrl`). It has no local
  bundle.
- A run on a document that the config does not name. That is a run with a
  `[schema]` argument that is not the config's `source`, or with an
  `--overlay` flag. The schema is for the config's own document.
- A run in the interactive view, which asks for the schema in the terminal.

## Output

In text, one line. With `--json`, one object with `projectName` and:

| `type` | Meaning | Other fields | Exit |
| --- | --- | --- | --- |
| `created` | The file did not exist and was written. | `path` | 0 |
| `updated` | The file was out of date and was written. | `path`, `causes` (`stack`, `api`) | 0 |
| `current` | The file is up to date. Nothing was written. | `path` | 0 |
| `stale` | With `--check`: there is no file, or it is out of date. | `path` | 1 |
| `unavailable` | The schema could not be made. Nothing was written. | `reason` | 1 |

`unavailable` has two usual reasons:

- The project pins an `@skmtc/core` before 0.85.1. That core cannot give the
  enrichments as JSON Schema. Move the project to a newer core.
- The CLI could not read the API document. The reason then has the message
  of the failure. The CLI does not change the file: a schema with no
  subjects would refuse every subject key of the config.

## See also

- [describe](describe.md): the same pass as JSON, with the JSON Schema of
  each generator's enrichments in `enrichmentSchemas`
- [`generate`](generate.md)
- [The config file](../settings/client-json-schema.md)
- [Enrichments concept](../../concepts/enrichments.md)
