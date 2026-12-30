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
- **Under a generator** there is one key for each subject that the generator
  supports. Those are the subjects that its `isSupported` accepts:
  - an operation generator: a path, with its methods under it
  - a webhook generator: a name, with its methods under it
  - a model generator: a model name

  A key for a path, a method or a model that the generator does not support
  is an error. A model generator also takes a key that starts with `#/`. Such
  a key points to a schema that is not a component, and the schema accepts
  each one.
- **Under a subject** the user names the variants. The schema accepts each
  key that is a variant name. Such a name has lower-case letters and digits,
  in words with one `-` between them: `line-items`. A subject with no variants (`{}`) is right: a run
  reads it as `main` alone. A subject that has a variant needs `main` too, as
  in a run. Each variant takes the generator's own schema for one subject.
- **`_generator`** takes the generator's schema for its run-constant
  settings, when the generator declares one.
- **`settings.include` and `settings.skip`** take the same generator ids and
  subjects.
- **The rest of the config** (`source`, `settings.basePath` and so on) has
  the types that the CLI reads the file with.

The schema of a generator's settings comes from the Valibot schema that the
generator declares. The description of a setting comes from
`v.description(...)` in the generator.

In the settings of a generator, the schema does not refuse a value that a
run accepts. So a rule that JSON Schema cannot say is absent from the file,
and a run still applies it:

- a `v.check` function
- a `v.regex` with a flag other than `u`, such as `/…/i`, and a rule that
  ignores case, such as `v.hexadecimal`
- a `v.regex` that is not valid with the `u` flag, such as one with `\@`
- each rule after a transformation in a pipe, such as `v.trim`,
  `v.toLowerCase` or `v.transform`. The rule is about the changed value. A
  `v.description` after a transformation stays.
- each rule after a schema other than `v.string`, `v.number` or `v.array`. An
  example is `v.maxLength` after `v.union`, `v.optional` or `v.tuple`. The run
  can change the value before it applies the rule. The rules inside an option,
  a key or a `v.optional` stay.
- each key of `v.metadata` other than `title`, `description` and `examples`
- each `format`, such as that of `v.email`, `v.url` or `v.isoDate`. An editor
  reads a format in its own way, which can be stricter than the rule.

There is one exception. For a setting with `v.fallback`, the config can leave
out the key. But the schema refuses a value that does not fit, because the
run does not use that value: it uses the fallback.

A generator whose `toEnrichmentSchema` does not return a plain `v.object`
gets no check of its settings. `v.intersect`, `v.objectWithRest` and `v.lazy`
are such schemas. The schema then accepts each value there.

## When the schema is made again

No one has to remember to run this command. `skmtc generate` makes the schema
again after each run, and `generate --watch` after each run of the watch. A run
that reports an error makes it too. The CLI writes the file only when its
content changed, and the run then says so in one line:

```
Config schema updated: .skmtc/my-api/.settings/config.schema.json
```

In strict mode, `skmtc install` and `skmtc clone` make the schema too, after
they build the bundle. The editor thus shows the settings of a new generator
before the next run. Two conditions apply:

- The config names a `source`, because the schema needs the API document. A
  project with no `source` gets its schema from the first
  `skmtc generate <project> <schema> --save`.
- The config has no `serverUrl`. As in a run, the schema of a project on a
  deployed stack stays as it is.

If one of these two commands cannot make the schema, it prints the reason and
still succeeds:

```
Config schema not updated: <reason>
```

These commands do not make the schema. The next `skmtc generate` does:

- `install` and `clone` in the interactive view. They build no bundle.
- `skmtc create`. A generator that you have not written yet has no settings.
- `skmtc init`. The project has no generator yet.

Run `config-schema` yourself when you changed the source of a generator or the
API document and want the editor to know before the next run.

Three kinds of run leave the schema as it is:

- A run on a deployed stack (`skmtc.config.json#serverUrl`). It has no local
  bundle.
- A run on a document that the config does not name. That is a run with a
  `[schema]` argument that is not the config's `source`, or with an
  `--overlay` flag. The schema is for the config's own document. With
  `--save` the config names the document of the run, so the CLI makes the
  schema.
- A run in the interactive view, which asks for the schema in the terminal.

## Output

In text, one line. With `--json`, one object with `projectName` and:

| `type` | Meaning | Other fields | Exit |
| --- | --- | --- | --- |
| `created` | The file did not exist and was written. | `path` | 0 |
| `updated` | The file was out of date and was written. | `path` | 0 |
| `current` | The file is up to date. Nothing was written. | `path` | 0 |
| `stale` | With `--check`: there is no file, or it is out of date. | `path` | 1 |
| `unavailable` | The schema could not be made. Nothing was written. | `reason` | 1 |

`unavailable` has these usual reasons:

- The CLI could not read the API document, or could not build the bundle.
- The project pins an `@skmtc/core` before 0.85.1. That core cannot make the
  schema of the config. Move the project to a newer core.
- A generator reads its enrichments in `isSupported`. This step asks each
  generator which subjects it supports, and it does not send the enrichments
  of the config. It can thus fail here while a run works. That is a fault of
  the generator, not of the config: `isSupported` must not read enrichments.
  The reason names the generator.
- An `isSupported` threw another error. The reason has the message of the
  error.

In each case the CLI does not change the file. A schema with no subjects
would refuse every subject key of the config.

## The file in Git and in a deploy

The CLI compares the content of the file, not its text. A formatter or a
checkout with other line ends can thus change the file, and it stays up to
date.

`skmtc deploy` does not upload the file. The CLI makes it again from the
bundle and the API document.

## See also

- [describe](describe.md): the same pass as JSON, with this schema in
  `configSchema`
- [`generate`](generate.md)
- [The config file](../settings/client-json-schema.md)
- [Enrichments concept](../../concepts/enrichments.md)
