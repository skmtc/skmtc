# Proposal: a JSON Schema for each project's `skmtc.config.json`

Status: proposal only, nothing built. Checked on core 0.82.0 and CLI
0.23.33, on 2026-12-30.

## The problem

The settings of a project are hard to find. Each generator declares its own
enrichments, in its entry's `toEnrichmentSchema()`. Core does not know their
shapes. So a person or an agent who edits
`skmtc.config.json#settings.enrichments` has nothing to tell them:

- which settings a generator in the stack takes,
- what shape each setting has,
- which operations and models a generator supports,
- what a setting does.

They learn it from the generator source, or from the issues of a run.

## What exists today

- **`skmtc describe <project> --json`** runs the bundle with the API document
  in a read-only `DESCRIBE` pass. It returns the supported subjects of each
  generator, the enrichment descriptors and the enrichment defaults. It writes
  nothing to the project.
- **The server** has the same data at `POST /subjects`, `POST /descriptors`
  and `POST /enrichment-defaults`, and checks a config at `POST /validate`.
- **A run** checks each value against the generator's schema, and reports
  unknown keys and enrichments that nothing read.
- **`validateConfig`** is called from the server only. The CLI has no command
  that checks a config without a run.

Nothing gives this data to the editor in which the config is written.

## Measured on the trigger.dev `api` project

`skmtc describe api --json` on `trigger.dev/.skmtc/api`:

| Generator | Subject type | Supported subjects |
| --- | --- | --- |
| `@skmtc/gen-zod` | model | 957 |
| `@skmtc/gen-typescript` | model | 957 |
| `@triggerdotdev/gen-api-routes` | operation | 266 |

The subjects are exact, and they are the keys that the schema needs.

The descriptors are not good enough for a schema. The walker
(`typeFor` in `core/enrichments/toEnrichmentDescriptor.ts`) knows `string`,
`number`, `boolean`, `picklist`, `object` and `array`. It reports each other
type as `text`:

- `gen-zod` declares `messages` and `onlyWith` with `v.strictObject(...)`.
  The descriptor reports each as one `text` field, without the inner keys.
- `gen-api-routes` declares its whole `subject` enrichment as an object. The
  descriptor reports one `text` field.
- A `number` is reported as `text`.
- Rules such as `v.regex(...)` and `v.minLength(1)` are not reported.
- The generators explain each setting in code comments. A comment does not
  exist at run time, so no explanation is reported. The walker reads only
  `v.title(...)`.

The descriptor was made to draw forms in the hub. It stays as it is.

## The proposal

Build a JSON Schema for the project's `skmtc.config.json` from two inputs: the
stack and the API document. Give it to the config through a `$schema` key.
Editors then complete keys, show the explanation of a setting, and mark a
wrong value. An agent can read the same file.

The schema is an output of the `DESCRIBE` pass. It is not an output of
`generate`, because a config must exist before a run, and the schema is needed
while the config is written.

### Inputs

- **The stack:** each entry's `toEnrichmentSchema()`, and whether the entry
  supports variants.
- **The API document:** the subjects that each generator supports.
- **`source` and the overlays of the config:** they decide which document is
  read.

The enrichments of the config are not an input.
`core/run/toSupportedSubjects.ts` does not read them. So the schema does not
depend on the values that it describes.

### Two layers

- **Stack layer.** For each generator: the shape of its subject leaf, its
  `_generator` leaf, and the `_stack` leaf. It changes only when the stack
  changes.
- **API layer.** For each generator: its supported subjects as keys. A model
  generator has one key for each `refName`. An operation generator has one key
  for each path, with its methods under it. Each key points at the leaf of
  that generator in `$defs`. It changes when the API document changes.

The variant keys stay open, because the user names the variants.

### Where the schema is made

The worker makes the stack layer, because the Valibot schemas live there. It
converts each entry's schema with `@valibot/to-json-schema` and returns the
result with the `DESCRIBE` response. The result is plain JSON, so it goes
through `postMessage`.

The host makes the API layer from the supported subjects, and joins the two.
The CLI and the hub runner then use one implementation.

### The converter, tested

`@valibot/to-json-schema` with valibot 1.5.0, on a sample with the shapes of
the `gen-zod` schema:

| Valibot | JSON Schema |
| --- | --- |
| `v.strictObject` | object with `additionalProperties: false` |
| `v.regex(...)` | `pattern` |
| `v.minLength(1)` on an array | `minItems: 1` |
| `v.description(...)` | `description` |
| `v.number()` | `type: number` |
| `v.picklist` | `enum` |

Two cases need handling:

- `v.check(...)` cannot be converted, and the converter throws. Run it with
  `errorMode: 'ignore'`. The rule is then absent from the schema, and the run
  still applies it.
- A scope declared `v.undefined()` becomes a required empty schema. Leave
  these scopes out, as the descriptor walker does.

### Explanations of settings

Decided on 2026-12-30: a generator explains each setting with
`v.description(...)` on the setting's schema. A comment is not enough, because
only `v.description(...)` reaches the schema.

The generators that explain their settings in comments today need this change.
`gen-zod` in the trigger.dev project is one of them.

## When the schema is made again

It is made again when an input changes:

1. **The stack changes.** `skmtc install` and `skmtc clone` write the schema
   after they build the bundle.
2. **A project is made, or its `source` is set.** `skmtc create` and
   `skmtc init` write it, so the first config that a user opens has completion.
3. **The API document changes at the same `source`.** No local command sees
   this. An option of `skmtc describe` writes the schema on request, and watch
   mode calls the same step.

`skmtc generate` does not write the schema. It can compare a hash of the
inputs, kept in the schema file, with the stack and the document of the run,
and warn when the schema is out of date.

## Local and hosted

**Local.** The schema is a file in the project's `.settings` directory, beside
`skmtc.config.json`, and the config's `$schema` key points at it. It works
with cloned generators, with a private API and without a network. It has both
layers.

**Hosted on skmtc.dev.** The hub has two clear events: a stack is deployed,
and an API gets a new revision. It makes the schema again at each.

- The stack layer is a good fit: one URL for each version of a stack, which
  never changes and can be cached. The subject keys stay open in it.
- The API layer has a limit. An editor gets a `$schema` URL without a token,
  and an API document on the hub needs a token. A schema that lists the paths
  of a private API cannot be given to an editor.
- The hub does not know a generator that was cloned and changed locally, until
  the stack is deployed.

So the local file is the full schema. The hosted schema is for a config that
has no local file yet, and for the hub's own editor.

## Additions for agents

An agent sees no marks in an editor, so the schema alone helps it less. Two
small additions do more for it:

- **A local check.** Call `validateConfig` from `skmtc lint` or
  `skmtc doctor`, so a config can be checked without a run.
- **A filter on `describe`.** Return the leaf of one generator, or of one
  subject. The full output for the trigger.dev project is 110 KB.

## Rejected

- **A schema from the descriptors.** The descriptors lose shapes and rules, as
  measured.
- **Writing the schema in `generate`.** A run needs the config that the schema
  helps to write.
- **`skmtc.config.ts` with generated types.** It puts a TypeScript toolchain
  in the consumer's repository, and the hub writes JSON.

## Open questions

- The config parser uses `v.object`, which ignores unknown keys, so a
  `$schema` key does not stop a read. Does the key stay when the CLI or the
  hub writes the file again (`skmtc push`, `skmtc pull`)?
- Is a subject that the document does not have an error in the schema? An
  error finds a wrong path at once. But a schema that is out of date then
  marks a new, correct path as wrong until it is made again.
- `settings.include` and `settings.skip` use the same generator ids and
  subjects as keys. The same schema can describe them. Is that in the first
  version?
- Is the schema file committed, or ignored by git as the maps are?
