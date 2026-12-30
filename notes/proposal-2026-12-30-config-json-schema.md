# Proposal: a JSON Schema for each project's `skmtc.config.json`

Status: the local part is built, in core 0.85.1 and CLI 0.25.2. The hosted
part is not built. The proposal was checked on core 0.82.0 and CLI 0.23.33, on
2026-12-30.

## What is built, and where it differs from the proposal

Built:

- Core makes the schema in the `DESCRIBE` pass (`toConfigJsonSchema`). It
  builds one Valibot schema from `skmtcClientConfig`, the enrichment schema of
  each generator and the supported subjects, and converts it once.
- `skmtc config-schema <project>` writes `.settings/config.schema.json`, and
  `--check` compares only. `skmtc generate` and watch mode do the same step
  after each run.
- The schema describes `settings.enrichments`, `settings.include` and
  `settings.skip`. A subject that the document does not have is an error.
- `skmtc describe --json` has the schema in `configSchema`.

Different from the text below:

- **The command is `skmtc config-schema`, not `skmtc sync`.** The name says
  what the command writes.
- **The file keeps no hash of its inputs.** The only fingerprint of a stack
  that the CLI has includes the versions of the CLI and of Deno. In a committed
  file it would change from one machine to the next. The step makes the schema
  each time and writes the file only when its text changed. On the trigger.dev
  `api` project (957 models, 266 operations) the whole command, with the build
  of the bundle, took 1.7 seconds.
- **`$schema` is a key of `skmtcClientConfig` in core**, as this proposal says.
  `ClientJson` thus reads it and writes it back with the other keys.
- **The line of a run does not name the cause:** it says that the schema was
  updated, and names the file. The Git diff shows what changed.
- **The subject keys stay the supported subjects of each generator** (decided
  on 2026-12-30, after the review of the pull request). The review found two
  cases where a run reads enrichments at a subject that `isSupported` does
  not accept: another generator inserts the subject, or `isSupported` itself
  reads the enrichments. Both are things that a generator must not do, so the
  schema can give an error there that a run does not give. Open: core could
  refuse an insert of a subject that the peer does not support.
- **A run on another document leaves the schema as it is:** a `[schema]`
  argument that is not the config's `source`, an `--overlay` flag, and the
  interactive view.
- **A model generator also takes a key that starts with `#/`.** `gen-zod`
  reads settings at a pointer to a schema that is not a component. The
  supported subjects do not list those, so the schema does not check them.

Not built yet:

- `skmtc install` and `skmtc clone` write the schema in strict mode only, when
  the config names a `source` and no `serverUrl`. Their interactive views
  build no bundle, so they do not. `skmtc init` and `skmtc create` do not
  either: a new project has no generator, and a new scaffold has no settings
  and does not build with a frozen lockfile. The next `generate` writes it.
- The hosted schema on skmtc.dev.
- A description of the keys inside `moduleSelect` (`schemaPath`, `module`,
  `exportName`, `exportPath`). Core declares them, so a generator cannot
  describe them. Each other setting of the stock generators has a
  `v.description(...)` (skmtc-generators #330).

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

The schema is an output of the `DESCRIBE` pass. It is not generated code: a
config must exist before a run, and the schema is needed while the config is
written. A run reads the config and never reads the schema.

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

The layers are how the schema is built. A user always gets one schema, for one
stack and one API document.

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

The schema is kept as a lockfile is kept. No one edits it, and no one has to
remember to update it. Four rules:

1. **One function.** The schema is made from the stack and the API document,
   and from nothing else.
2. **One command that does only this**, for example `skmtc sync <project>`.
   It is the answer to "my editor shows old settings".
3. **Each command that loads the stack and the API document calls the same
   step:** `skmtc create`, `skmtc init`, `skmtc install`, `skmtc clone`,
   `skmtc generate` and watch mode. The schema file keeps a hash of its
   inputs. The step writes the file only when the hash is different.
4. **An old schema stops nothing.** The schema helps the editor. The run
   decides what is valid.

Astro works the same way: `astro sync` writes its generated types, and
`astro dev` and `astro build` call it.

### `generate` keeps the schema up to date

Decided on 2026-12-30, as a trial. `skmtc generate` loads both inputs more
often than any other command. A user who only runs `generate` thus always has
a current schema for the next edit. In a run the order is: make the schema
again if the inputs changed, check the config, generate.

A run already writes `manifest.json` and the logs to `.settings`. The schema
changes less often than those files. Two conditions keep it from being a
surprise:

- The file is written only when the stack or the API document changed.
- The run says so in one line, with the cause, for example
  `Config schema updated: API changed (3 operations added, 1 removed)`.

There is no flag or setting to turn this off in the first version. No case
needs one yet. In CI, a committed schema that matches its inputs gives no
diff, and `skmtc sync --check` can fail a build when it does not match.

### What no command sees

The source of a cloned generator, or a local API file, can change while no
command runs. Watch mode sees the change while it runs. If not, the next
command makes the schema again.

## Local and hosted

**Local.** The schema is a file in the project's `.settings` directory, beside
`skmtc.config.json`, and the config's `$schema` key points at it. It works
with cloned generators, with a private API and without a network. A customer
who does not use skmtc.dev needs nothing more:

```json
{
  "$schema": "./config.schema.json",
  "source": "openapi.json",
  "settings": {}
}
```

The schema file is committed (decided on 2026-12-30, and open to change after
the trial). Completion then works right after `git clone`, for a person and
for an agent, and a change to the settings shows in review.

The `$schema` key needs a change in core. `ClientJson` in the CLI reads the
config through `skmtcClientConfig`, a `v.object` that drops unknown keys, and
writes the parsed value back. A `$schema` key is thus lost at the first write
by the CLI. Add `$schema` to `skmtcClientConfig` as an optional string.

**Hosted on skmtc.dev.** A schema is for one stack and one API document. On
the hub, the project joins the two, so there is one schema URL for each hub
project. The config already names its project, in the `project` field that
`skmtc push` uses:

```json
{
  "$schema": "https://skmtc.dev/@account/project/config.schema.json",
  "project": "@account/project",
  "settings": {}
}
```

The URL shape is a suggestion. The hub's routes were not checked.

The hub makes the schema again at two events: the project's stack is deployed,
and its API gets a new revision. The URL stays the same, so an editor gets the
new schema with no change to the config.

Three limits:

- **A private project.** An editor gets a `$schema` URL without a token, and
  an API document on the hub needs a token. For a private project the CLI
  downloads the schema with the user's sign-in and writes it beside the
  config. `$schema` then points at that file, as in the local case.
- **The API document must be on the hub.** A project whose `source` is a local
  file that was not pushed has no hosted schema.
- **A generator that was cloned and changed locally** is not known to the hub
  until the stack is deployed.

The hub's own editor of a project's config loads the same schema.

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
- **`generate` as the only command that writes the schema.** A run needs the
  config that the schema helps to write, so the schema must exist before the
  first run.
- **A schema for a stack alone, hosted at one URL for each stack version.** It
  does not know the API document, so it has no subject keys.
- **`skmtc.config.ts` with generated types.** It puts a TypeScript toolchain
  in the consumer's repository, and the hub writes JSON.

## Open questions

- Is a subject that the document does not have an error in the schema? An
  error finds a wrong path at once. But a schema that is out of date then
  marks a new, correct path as wrong until it is made again.
- `settings.include` and `settings.skip` use the same generator ids and
  subjects as keys. The same schema can describe them. Is that in the first
  version?
- One hosted URL for each project changes over time, so a config at an old
  commit gets the newest schema. Is a fixed URL, with the stack version and
  the API revision, needed as well?
