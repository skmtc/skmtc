<!-- topic setup: Create a project, install generators and generate -->
## Setting up Skmtc in a project

```bash
cd path/to/your-app                           # rootPath, the Skmtc root: the nearest folder from here up that has a .skmtc/, or this one if none has
skmtc init my-api ./src --json                # creates .skmtc/my-api/
skmtc install @skmtc/gen-zod @skmtc/gen-typescript my-api --json
skmtc generate my-api ./openapi.json --save --json   # the schema: a path or a URL
```

The final `--json` run returns `{ files, stats, errors, parseIssues, ... }`.
Inspect `errors` and `parseIssues` for any non-success outcomes.

- **The Skmtc root** is `rootPath` in the result of `init`. With
  `rootFrom: "ancestor"`, it is a folder above, and the generated files
  go below that folder. For a root in the current folder, run
  `mkdir .skmtc` before `init`.
- **The folder for `init`** is the one that the app's `@/` import alias
  points to, because generated files import each other through `@/`.
  When a tsconfig or a `deno.json` of the app states the alias, you can
  leave the folder out (`skmtc init my-api --json`) and `init` uses it.
  With another folder, the result has `alias.matches: false`.
- **`--save`** stores the schema as `source` in the project config, so
  later runs are `skmtc generate my-api --json`. Without it, `generate`
  does not keep the schema you passed.

<!-- topic add-generator: Add a generator to a project that exists -->
## Adding a generator to an existing project

```bash
skmtc install @skmtc/gen-<name> <project> --json
```

If `installed` is non-empty and `bundle.type === "bundled"` → ready
to `generate`; the install built the bundle to check the new
generator (remote-only and hybrid projects alike).

`added` names the generators that `install` added because another
generator needs them. Each one is in `settings.skip`, so it writes
only what another generator inserts from it. To generate its output
for every subject, remove it from `skip`. A generator that you name is
not put in `skip`. `install` never removes an entry: `stillSkipped`
names the generators that you named and that `skip` still names.

<!-- topic enrichments: Give a generator the settings it declares, for one operation or model -->
## Configuring enrichments

1. Learn the accepted *per-variant inner* shape. Read
   `.skmtc/<project>/.settings/config.schema.json`: it has the settings
   of each generator of the stack as JSON Schema, and the operations
   and models that each generator supports. `skmtc generate`, `install` and `clone` keep it
   up to date, and `skmtc config-schema <project>` writes it between
   runs. An editor reads it through the config's `$schema` key. The
   settings of one generator are in `$defs`, for example
   `@skmtc/gen-shadcn-form.subject`. The source is the generator's
   `gen-x/src/enrichments.ts` (in `skmtc-generators/` or via
   `deno info`). The variant axis is core-owned;
   generator schemas describe what goes inside a single variant.
2. Edit `.skmtc/<project>/.settings/skmtc.config.json` →
   `settings.enrichments[generatorId][...routingKeys][variant]`.
   Routing keys depend on the generator's factory:
   `[path][method][variant]` for OAS ops, `[refName][variant]` for
   models, `[name][method][variant]` for webhooks. The method is in
   lower case. The
   variant level defaults to `'main'`; declare extra variants to
   get N artifacts per item from a variants-aware generator.
   A model that the parser made from an inline schema has a component
   name, such as `Pet_properties_tag`, and that name is its key. A
   model that a `$ref` points at inside a component has the whole
   pointer as its key: `#/components/schemas/Pet/properties/tag`.
   `config.schema.json` lists the operations, webhooks and named
   models that each generator takes. It does not list the pointer
   keys: it accepts each key that starts with `#/`.
3. Single-variant case (most common):
   ```jsonc
   { "@skmtc/gen-shadcn-form": { "/contacts": { "post":
     { "main": { "title": "Create Contact" } }
   } } }
   ```
4. Multi-variant case (variants-aware generators only):
   ```jsonc
   { "@skmtc/gen-shadcn-form": { "/quotes/{id}": { "patch":
     {
       "main":     { "title": "Edit Quote" },
       "customer": { "title": "Customer section" }
     }
   } } }
   ```
5. `skmtc generate <project>` — no rebundle needed; enrichments are
   runtime config.

If you see `must include a 'main' variant` at engine start, you wrote
non-`'main'` variant keys without `'main'`. Add it (often `"main": {}`
is enough) or remove the other variants. When `Found variants:` lists
the names of settings, such as `title`, the value has no variant
level: put it below `"main"`.

If you see `have a variant name that is not valid`, rename the key. A
variant name has lower-case letters and digits, in words with one `-`
between them: `line-items`, not `lineItems`.

A value for the whole generator goes in `[generatorId]._generator`,
and a value for every generator of the run in `_stack`. A generator
takes each only when it declares that scope
(`skmtc guide config-shape`).

A value at a wrong key gives no error and has no effect. Read
`manifest.enrichmentWarnings`, which `generate` prints: it names each
key that matches no generator or subject of the run, and each setting
that the schema does not have. A value for an operation or a model
that the generator does not support gives no warning: look for
`notSupported` in the `results` of the manifest. A value of the wrong
type, and a value for a generator that declares no settings, fail the
run.

<!-- topic pin-source: Store the schema source, so generate needs no schema argument -->
## Pinning the schema source

```bash
skmtc generate <project> <schema> --save --json
```

`--save` writes the schema you pass as `"source"` at the top level of
`.skmtc/<project>/.settings/skmtc.config.json`, and changes no other
key. The file keeps its indent. A relative path is read from the folder
that holds `.skmtc/`, when you pass it and in later runs, so the stored
path works from any folder. After this, `skmtc generate <project>`
works without the schema positional arg. The result has
`savedSource: { source, configPath, changed, stored }`.

The source is stored after a run with no error. A run with an `error`
level issue stores nothing (`stored: false`), and the source that was
there stays.

To change the source later, run the same command with the new schema,
or edit `"source"` in the file.

<!-- topic clean: Delete every generated file of a project -->
## Cleaning a project's generated output

Use when stale output has accumulated and you want a guaranteed fresh
tree, or before deleting a project. `clean` reads the manifest,
deletes every file it recorded, prunes the directories those
deletions emptied, and removes the manifest.

```bash
skmtc clean <project> --dry-run --verbose   # preview: lists files + dirs, touches nothing
skmtc clean <project> --json                # apply; returns { deleted, removedDirs, manifestRemoved, ... }
```

Then, for a clean-slate regeneration:

```bash
skmtc clean <project> --json && skmtc generate <project> --json
```

Key facts:

- **`clean` is the full delete; `generate`'s internal prune is
  incremental.** `generate` only deletes the files the *next* run
  won't rewrite (stale artifacts from a removed generator). `clean`
  deletes the *entire* manifest-recorded set. Both now also prune the
  directories they empty.
- **Directory pruning is self-limiting and anchored.** It removes only
  dirs it emptied, stops at the first non-empty ancestor, and never
  removes `basePath` or a `packages[].rootPath`. If `basePath` is
  unset in `skmtc.config.json`, dir pruning is skipped entirely.
- **`clean` touches only generated output.** It never rebuilds
  `bundle.js` or edits `skmtc.config.json` / `deno.json`; when it renders
  fresh content for its report, it builds in a temporary directory. To uninstall a
  *generator*, use `remove`, not `clean`.
- **No confirmation prompt** (no Ink variant). `--dry-run` is the
  safety valve; deletion is irreversible.
- A project with no manifest (never generated, or already cleaned) →
  no-op, exit 0, `noManifest: true`.

<!-- topic filter-operations: Run a generator for the operations you list and no others -->
## Filtering operations (opt-in form generator pattern)

```jsonc
// In skmtc.config.json#settings:
{
  "include": [
    {
      "@skmtc/gen-shadcn-form": {
        "/customers": { "post": [] },
        "/locations": { "post": [] }
      }
    }
  ]
}
```

This produces forms only for the listed (path, method) pairs. The
empty variant array (`[]`) means "every variant of this method" —
i.e. the standard "all" allow. To narrow to specific variants of a
multi-variant operation, list them by name:

```jsonc
"include": [{ "@skmtc/gen-shadcn-form":
  { "/quotes/{id}": { "patch": ["customer", "location"] } }
}]
```

Other operations route through other generators normally. Other
generators not mentioned in `include` are unaffected — they continue
producing their normal output.

<!-- topic customize: Clone a published generator into the project and edit it -->
## Customizing a published generator

```bash
skmtc clone <project> -g @skmtc/gen-<name> --json
# Inspect: ls .skmtc/<project>/<gen-name>/src/
# Edit src/base.ts (paths, identifiers) or src/<Main>.ts (output shape)
skmtc generate <project> --watch              # rebundle + regenerate on save
```

Clone when the output of a generator must change and no enrichment
changes it. The clone is yours: `generate` runs your copy, and a new
published version does not reach it.

- **The files.** The source is in `.skmtc/<project>/<gen-name>/`. The
  project's `deno.json` points the generator at that folder, and has
  each package that the clone imports.
- **A new published version.** `skmtc clone <project> -g <id> --force`
  deletes the folder and your edits, and clones again. Keep your edits
  in git first.
- **Exit 2.** The generator is already cloned (add `--force`), or no
  one version of `@skmtc/core` or of a package fits every generator in
  the project. The message names each generator and the version it
  needs. No file changes.

For the editing work, follow the `skmtc-generator` skill.

<!-- topic local-generator: Register generator source that is already on disk -->
## Registering an agent-authored local generator (programmatic / sandbox use)

Use this when generator **source already exists on disk** (authored
programmatically, not scaffolded) and you want the CLI to run it —
e.g. a sandbox handed "a folder of generator source + a schema".

**`skmtc create` is agent-usable for Kotlin.** In a non-TTY session
it runs headlessly from its command-line args, and
`skmtc create <project> <name> model --lang kotlin` writes a WORKING
baseline generator: a plain-signature `toKtValue` router with one
module per scaffolded case (string/integer/number/boolean/array/ref/
object), `protocol.ts` carrying the value-field contracts, decision
cases throwing loudly (union, unknown, map-shaped object),
`enrichments.ts`, and a real root `mod.ts` default export, plus the
project `deno.json` registration — scaffold-then-customise is the
preferred flow. The **TypeScript** templates (`--lang typescript`,
the default) still scaffold stubs and leave the package root `mod.ts`
empty — for TS, the direct-registration flow below remains the
practical path.

**The CLI discovers a local generator ONLY via the project
`deno.json#imports`.** `toGeneratorIds()` = the import *keys* whose
package name starts with `gen-`; `worker.ts` is generated by importing
exactly those ids. A folder on disk not referenced from
`deno.json#imports` is invisible.

**`worker.ts` and `bundle.js` are the only derived artifacts** — never
hand-write them. `generate` (and `bundle`) regenerates `worker.ts`
from `deno.json#imports` on every run, then runs `deno bundle -o
bundle.js worker.ts` (`generate` only when an input of the build
changed; `bundle` always).
`deno.json` and `.settings/skmtc.config.json` are *config*, not derived —
hand-writing those is correct and expected.

```bash
skmtc init lab <basePath> --json   # writes .skmtc/lab/deno.json ({}) + .settings/skmtc.config.json
```

Then, **by hand**, write under `.skmtc/lab/`:

1. The generator folder `.skmtc/lab/<gen-dir>/`:
   ```
   <gen-dir>/
     deno.json     # { "name": "@<scope>/gen-<name>", "version": "0.0.1",
                   #   "exports": "./mod.ts", "imports": { ...cross-generator deps... } }
     mod.ts        # re-export the entry as DEFAULT:
                   #   export { xEntry as default } from './src/mod.ts'
     src/
       mod.ts      # toOasOperationEntry({ id, transform, ... }) /
                   #   toModelEntry({ id, transform }) — pure pipeline
                   #   config, NO `lang` field (core 0.8.0+)
       base.ts     # imports its projection-base veneer from the lang
                   #   package (e.g. toTsOasOperationProjectionBase from
                   #   @skmtc/lang-typescript; toKt*/toCs* for the Kotlin
                   #   / C# lang packages) — the import graph declares the
                   #   language
       *.ts
   ```
   - Package name **must** be `@<scope>/gen-<name>` — the `gen-`
     prefix is the discovery filter.
   - Root `mod.ts` **must have a default export that is the entry
     object** — the worker does `import g from '@scope/gen-x'` and
     reads `g.id`.
   - `src/mod.ts`'s entry `id` **must equal the package name** — it's
     the key `worker.ts` (`g.id`) and `skmtc.config.json`
     enrichments/skip/include route on.

2. Patch `.skmtc/lab/deno.json`:
   ```jsonc
   {
     "imports": {
       "@<scope>/gen-<name>": "./<gen-dir>/mod.ts",  // local generator
       "@skmtc/core":   "jsr:@skmtc/core@<pin>",      // peer deps the
       "@skmtc/worker": "jsr:@skmtc/worker@<pin>",    // generator src
       "@skmtc/lang-typescript": "jsr:@skmtc/lang-typescript@<pin>", // the lang package the base file imports
       "@std/path":     "jsr:@std/path@^1",           // imports by bare
       "tiny-invariant":"npm:tiny-invariant@^1.3.3"   // specifier
       // ...valibot, etc. as the source needs
     },
     "workspace": ["./<gen-dir>"]
   }
   ```
   `init` writes an empty `{}`. `skmtc generate` (and any command that
   builds the bundle — `bundle`, `clone`) adds the `@skmtc/core` and
   `@skmtc/worker` pins automatically, at the CLI's own versions, when
   it generates `worker.ts` — so you no longer hand-pin those two. You
   **do** still pin every *other* bare specifier the generator source
   imports (`@std/path`, `valibot`, `tiny-invariant`, …) — `bundle`
   only knows about the worker peer deps. Remote-only projects need
   no hand-pinning beyond the `jsr:` generator entries — published
   packages carry their own dependencies.

3. Set the schema in `.skmtc/lab/.settings/skmtc.config.json#source` (or
   pass it as the `generate` positional). `basePath` is set by `init`.

```bash
skmtc bundle lab --json   # optional build check → { type: "bundled", bundlePath }
skmtc generate lab <schema> --json --typecheck   # writes worker.ts, builds bundle.js if an input changed, then generates
```

`bundle` returns `type: "bundled"` for every project. To confirm the
step-2 wiring took, check the generated `worker.ts` imports the
local `@<scope>/gen-<name>` id — a missing entry means the import
key isn't a `gen-*` entry in `deno.json#imports`.

<!-- topic ci: Install a pinned CLI and generate in CI -->
## Using Skmtc in CI

```bash
# Setup (once per CI run) — the installer bootstraps Deno if needed;
# SKMTC_VERSION pins the CLI so runs are reproducible:
curl -fsSL https://skmtc.dev/install | SKMTC_VERSION=<version> sh
# On a Windows runner, in PowerShell (GitHub Actions: a pwsh step). With CI set,
# the installer does not change PATH:
#   $env:SKMTC_VERSION = '<version>'; irm https://skmtc.dev/install.ps1 | iex
#   $env:Path = "$HOME\.deno\bin;$env:Path"   # this step
#   "$HOME\.deno\bin" >> $env:GITHUB_PATH     # later steps
# On Windows, leave out --typecheck and run tsc yourself: it can report a pass
# when it checked nothing (skmtc/skmtc#353).
# Optional: fail when the committed config.schema.json is missing or out
# of date. It writes nothing. Run it before `generate`, which writes the
# file again:
skmtc config-schema <project> --check
# Run (builds the project's bundle.js first):
skmtc generate <project> --json --no-input --typecheck
# Exit 0 on success, 1 on fatal parseIssue or typecheck failure. An error in
# an operation that the project leaves out (leftOut: true) is not fatal.

# Archive for forensics:
cp <basePath>/../.skmtc/<project>/.settings/manifest.json ci-artifacts/
```

`--unstable-worker-options` is required: `@skmtc/worker` constructs
each per-project Worker with `new Worker(..., { deno: { permissions:
{...} } })`. That uses Deno's `Worker.deno.permissions` API, which is
gated behind this flag on current Deno releases. Without it the
first `skmtc generate` exits at runtime with `Unstable API
'Worker.deno.permissions'. The --unstable-worker-options flag must
be provided.` The flag has to be passed at install time — `deno
install` bakes the runtime flags into the installed CLI binary at
`~/.deno/bin/skmtc`. If a previously-installed binary is missing the
flag, reinstall with `-f` to overwrite it; adding the flag to
invocations of the existing binary does not work.

The install uses **scoped permissions, not `-A`**:
`--allow-read --allow-write --allow-net --allow-env
--allow-run=deno,sh --allow-sys=homedir`. skmtc reads/writes project
files, fetches schemas + packages over the network (the schema
`source` can be any URL, so `--allow-net` stays unscoped), reads a few
env vars, spawns only `deno` (bundle) and `sh` (typecheck), and needs
`homedir` to locate the workspace root. It uses no FFI and no remote
imports, so those grants are dropped. Empirically validated against
`doctor` / `generate` / `bundle`.

<!-- topic lint: Check an OpenAPI document with Spectral's rules, in place of spectral lint -->
## Checking an OpenAPI document

```bash
skmtc lint openapi.yaml --json          # one document
skmtc lint --project <project> --json   # the schema source that the project stores
skmtc lint 'specs/**/*.yaml' -f github-actions   # in CI: annotations on the pull request
```

`lint` checks OpenAPI 2.0 to 3.2 documents, in JSON or YAML, with the
rules of Spectral's `spectral:oas` ruleset. It needs no project and no
network. A document is a path, a glob, a URL, or `-` for stdin.

`lint` takes the arguments, the flags and the short flag names of
`spectral lint`, and `--format` writes Spectral's output. A CI step
that runs `spectral lint` runs with `skmtc lint` in its place.

Key facts:

- **Exit codes are Spectral's.** `0`: no result has the severity of
  `--fail-severity` (default `error`) or a higher one. `1`: a result
  has. `2`: the lint did not run. For `lint`, exit `1` never means a
  failure of the tool.
- **The ruleset** is `--ruleset <path>`, then `.spectral.yaml`,
  `.spectral.yml` or `.spectral.json` in the current folder, then the
  recommended rules of `spectral:oas`.
- **`skmtc:edge-cases` finds what Skmtc reads with a loss.** A ruleset
  with `extends: [[spectral:oas, off], skmtc:edge-cases]` runs 22 rules
  for OpenAPI 3 documents. Each result says what Skmtc does at that
  place: it removes a schema (`error`), leaves a keyword out (`warn`),
  or reads what the author means and not what the rules say (`info`).
  Run it before `generate` when the output is not what you expect.
- **A ruleset can change the rules of `spectral:oas` and of
  `skmtc:edge-cases`, and cannot add rules.** `lint` exits `2` for a ruleset with a rule of its own, with
  JavaScript, or with `extends` from a package or a URL. It names each
  one with its file and line.
- **`--json` is short, `-f json` is complete.** `--json` shows the
  first 5 problems of each rule, with the count of all of them. `-f
  json` writes every result as Spectral does, with positions from 0.
- **Formats:** `stylish` (default), `json`, `text`, `github-actions`.
  One format in a run.

<!-- topic overlays: Change the schema with OpenAPI Overlays before generation -->
## Applying overlays to the schema

```bash
skmtc overlay openapi.yaml --overlay fixes.yaml --strict   # check an overlay
skmtc overlay --project <project> --json                   # the schema that generate reads
skmtc generate <project> --overlay fixes.yaml --json       # other overlays for one run
```

An OpenAPI Overlay (1.0, 1.1 or 1.2) is a JSON or YAML file with
`overlay`, `info` and a list of actions. Each action has a JSONPath
`target`. It also has an `update` to merge into each value that the
target finds, a `copy` (1.1) to merge a value of the document into it,
or `remove: true`. Use one when the OpenAPI document is wrong and you
cannot change it.

To apply overlays on each run, list them in the project config, next
to `source`:

```jsonc
{
  "source": "https://api.example.com/openapi.json",
  "overlays": ["./.skmtc/<project>/overlays/fixes.yaml"]
}
```

Key facts:

- **Paths are as for `source`.** An entry is an http(s) URL or a path.
  A relative path starts at the folder that holds `.skmtc/`. For
  `skmtc overlay`, a path of `--overlay` starts at the current folder.
- **Order matters.** The overlays apply in the order of the list, each
  to the result of the one before it.
- **`--overlay` on `generate` takes the place of the list** for that
  run.
- **Targets are for the document as its author wrote it.** For a
  Swagger 2 document, write Swagger 2 paths.
- **`generate` stops when an action fails**, with exit `1`: it never
  generates from a schema with a part of its overlays. A file that is
  not an Overlay of its version also stops it: the message says why.
- **`update` and `copy` merge by kind** in an Overlay 1.1 or 1.2. An
  object takes an object, an array takes any value at its end, and a
  string, a number, a boolean or `null` takes one of these four. In a
  merge of two objects, a string cannot take an array: remove the
  member first. An Overlay 1.0 cannot update a string or a number.
- **A target that finds nothing is a warning** on stderr. The usual
  cause is that the vendor renamed the value.
- **`skmtc overlay` exits `0`** when it wrote the document, `1` with
  `--strict` when an action failed, and `2` for every other failure.
  `--json` gives `{ failed, overlays: [{ source, error, actions:
  [{ target, matches, error, warning }] }], document }`. `document` is
  `null` when `failed` is `true`.
- **A change to a local overlay file starts a new run** in
  `skmtc generate --watch`.
- **`generate --json` prints `{ type: "failed", projectName, stage:
  "schema", reason }`** and exits `1` when it cannot read the schema or
  apply an overlay. `clean` prints a warning for an overlay that fails,
  and goes on.
- **skmtc-hub does not apply overlays yet.** `push` and
  `project create` do not send `overlays`, and print a warning.
- **JSONPath is RFC 9535, and nothing more:** `$.a.b`, `['a/b']`,
  `.*`, `..name`, `[0]`, `[-1]`, `[1:3]`, `['a','b']`, and filters such
  as `[?@.deprecated == true]` and `[?match(@.name, 'get.*')]`. A
  target starts with `$`. A name with a `-` goes in brackets:
  `$.info['x-status']`. `[?@.deprecated]` is true when the member is
  there, for `false` too.

<!-- topic convert: Convert an OpenAPI document to another version of OpenAPI -->
## Converting an OpenAPI document to another version

```bash
skmtc convert swagger.yaml --to 3.1                  # Swagger 2.0 up to OpenAPI 3.1
skmtc convert openapi.yaml --to 3.0 -o openapi.3.0.yaml   # down, to a file
skmtc convert --project <project> --to 3.2 --json    # the schema source of a project
```

`convert` reads an OpenAPI 2.0, 3.0, 3.1 or 3.2 document, in JSON or
YAML, and prints it in the version of `--to`. It converts up and down.
It needs no project. A document is a path or a URL.

Key facts:

- **`--to` is necessary.** Give `2.0`, `3.0`, `3.1` or `3.2`. `2`, `3`
  and a full version such as `3.0.3` also work.
- **The output has the format of the document.** `--format yaml` or
  `--format json` sets it. `--output <path>` writes a file.
- **Notes go to stderr**, one line for each: `Note: <pointer>:
  <message>` or `Warning: <pointer>: <message>`. A warning says that
  the target version cannot say something. `convert` removed it, or
  kept it only as an `x-` extension.
- **A conversion down loses more than a conversion up.** Read the
  warnings before you use the document.
- **`--strict` stops for a warning.** It exits `1` and writes no
  document.
- **Exit codes:** `0` when it wrote the document, `1` with `--strict`
  when a note is a warning, and `2` for every other failure. A document
  that says no version is exit `2`.
- **`--json` gives `{ from, to, notes: [{ level, pointer, message }],
  document }`.** `document` is `null` with `--strict` when a note is a
  warning. `--json` does not go with `--format` or `--output`.
- **A document that has the version already** comes back with no
  change, with exit `0`: the same text, with its comments, when the
  output has the format of the document.
- **`--project` reads the schema source that the project stores.** It
  does not apply the `overlays` of the config, and it does not change
  the project.

<!-- topic migrate-config: Move a project off client.json and settings.system -->
## Migrating a project off the deprecated config names

Use when a run warns about `client.json` or `settings.system`, when
`doctor` reports `config-names/<project>` as `warning`, or when a
`--json` result has a `deprecations` array.

```bash
skmtc migrate config my-api --dry-run --json   # report the changes, write nothing
skmtc migrate config my-api --json             # rename client.json, move settings.system → settings.parse
skmtc migrate config --json                    # every project under .skmtc/
```

- The command is idempotent. A migrated project reports
  `alreadyMigrated: true` ("No changes needed") and exits 0.
- When `settings.parse` already exists, the command keeps it and drops
  `system`. It lists each key whose value was different in
  `conflicts`. Check those keys by hand.
- When the project has both `client.json` and `skmtc.config.json`, the
  command refuses it (`refused`, exit 1). Delete the file you do not
  want, then run the command again.
- In strict mode (`--no-input`, no TTY, or `--json`) the command does
  not prompt. Other commands never offer the migration in that mode.

<!-- topic deploy: Store a stack version on skmtc-hub and deploy it -->
## Deploying a stack version to skmtc-hub

Use when the project should run on the hub as a stack. `skmtc deploy`
stores an immutable semver version of the stack, then deploys it as a
stack server and reports its status. A hub *project* pins a version.
Deploying never moves the stack's `production` alias. `skmtc promote`
moves it, and to go back, you promote the earlier version (see
`skmtc guide promote`).

```bash
# 1. Set the version — `version` in .skmtc/<project>/deno.json,
#    or pass --version. When the hub already stores the deno.json version,
#    the CLI deploys the next patch after the newest stored one (it does
#    not write it to deno.json). A stored --version is refused (exit 2).
# 2a. One-off: log in once (approve the printed code in the browser),
#     then deploy with no token flags:
skmtc login            # or store a PAT: echo $PAT | skmtc login --with-token
skmtc deploy <project> --json
# 2b. CI: pass the token explicitly (flag or env beats the stored login):
skmtc deploy <project> --token $SKMTC_HUB_TOKEN --json
# 3. A deploy that was not confirmed (timeout): deploy the stored version again.
skmtc deploy <project> --existing --json
```

Key facts:

- **Token resolution is `--token` → `$SKMTC_HUB_TOKEN` → the
  `skmtc login` store** (`~/.skmtc/auth.json`). When the token comes
  from the store, the store's `env` is also the default hub
  environment, and the CLI never sends a stored token to another
  environment. Explicit `--env` / `$SKMTC_ENV` always win.
- **The stack identity is the project `deno.json#name`** (`@account/slug`,
  the JSR-style package name) — the `@account` scope may be a user OR an
  **org**, so org-owned stacks are reachable: the PAT authenticates, the hub
  authorizes you as a `writer` on that account/stack. `name` is required —
  recipe error (stage `identity`) if missing or not a scoped `@account/slug`.
- **The hub auto-creates the stack on the first deploy** ("git push
  creates the repo").
- **Versions are immutable.** A `--version` already on the hub stops
  before any upload: `stage: "exists"`, exit 2, with the recipe "pass
  another `--version`, run `skmtc deploy <project>`, or run
  `skmtc deploy <project> --version <v> --existing`". A stored
  `deno.json` version does not stop: `deploy` deploys the next patch
  and sets `versionPicked: true` (see the Version rule under `deploy` in
  `skmtc guide output`).
- **Missing version fails fast** (`stage: "version"`, exit 1, before
  any network call) with the recipe: set `deno.json#version` or pass
  `--version`.
- **Only `deploy.status: "error"` exits 1** among deployed results
  (`statusReason` says why). A failed, refused (`write:releases`
  scope) or unconfirmed deploy is `stage: "deploy"`, exit 1, with
  `stored: true`: the version stays on the hub, so fix the problem
  and bump the version — or, after a timeout, re-run with
  `--existing`.
- The upload is atomic: `version` + the source tree (filtered by
  built-in defaults + `.skmtcignore`) in one multipart request. The
  root `deno.json` must be in the upload — the hub reconciles the
  version's generator composition from it.

Full reference: [`reference/cli/deploy.md`](https://github.com/skmtc/skmtc/blob/main/deno/docs/reference/cli/deploy.md).

<!-- topic promote: Point a stack's production alias at a deployed version -->
## Promoting a deployed stack version

Use when a version that `skmtc deploy` deployed must become the
stack's `production` server. Each call to the `production` server then
goes to that version.

```bash
skmtc promote <project> --version 3.0.1 --json
# The way back: promote the earlier version.
skmtc promote <project> --version 3.0.0 --json
```

Key facts:

- **`--version` is required.** There is no default, because `deploy`
  can deploy a version that is not in `deno.json`. Use the `version`
  from the output of `deploy`. Without `--version`: usage line, exit 2,
  no network call.
- **The output does not name the earlier version.** Write it down
  before you promote.
- **Two scopes.** The token needs `read:catalog` (`write:catalog`
  includes it) to read the stack server, and `write:releases` to
  promote it. So a token that can deploy cannot always promote. A
  browser sign-in with `skmtc login` asks for `write:catalog` and
  `write:releases`. A `403` can also mean that the account does not
  have the role on the stack: `reader` to read, `writer` to promote.
- **Only an `active` server is promoted.** For `deploying`, `idle`,
  `paused` or `error`, and when the read fails, the result is
  `stage: "server"`, exit 1, and nothing is promoted. For a version
  with no stack server, the reason gives the
  `skmtc deploy <project> --version <semver> --existing` command.
- **The status can change before the promotion.** If the reply says
  that the server is not `active`, the promotion happened:
  `type: "promoted-not-active"`, exit 1. Read `server.status`.
- **"promotion not confirmed" is not "nothing happened".** After a
  timeout or a network error, the hub may have moved the alias. The
  command does not send the request again. It is safe to run it again,
  because it promotes the same version. But it also undoes a promotion
  of another version that somebody made in the meantime.
- The stack and the token come from the same places as for `deploy`.

Full reference: [`reference/cli/promote.md`](https://github.com/skmtc/skmtc/blob/main/deno/docs/reference/cli/promote.md).

<!-- topic push: Send a project's config to its hub project -->
## Pushing a project's config to skmtc-hub

Use when local `skmtc.config.json` edits (config + enrichments) should land
on the project's hub project — the project-level counterpart to
`deploy`. `push` overwrites the hub project's config; it never creates
a project (create it in the web app first).

```bash
# Destination is the `project: "@account/slug"` field in skmtc.config.json.
skmtc login                                   # once; browser sign-in, stores the token + env
skmtc push <project> --json
# First push to an org project — records the destination for next time:
skmtc push <project> --project @acme-org/petstore-client --json
```

Key facts:

- **`<project>` is the LOCAL project** (`.skmtc/<project>/`) — the
  source. The **hub destination** is `skmtc.config.json#project` (or
  `--project @account/slug`), decoupled from your identity like a git
  remote. The account may be an org; the hub slug can differ from the
  local dir name.
- **Destination resolution:** `--project` → `skmtc.config.json#project` →
  recipe error (no silent fallback to your handle). An explicit
  `--project` is written back into skmtc.config.json (the `git push -u`
  ergonomic).
- **Overwrites** the hub project's config. In a TTY it confirms first
  when config already exists (`--force` skips); in strict/`--json` it
  overwrites and reports `overwroteExistingConfig`.
- **Never creates a project** — a `404` means "create it in the web
  app first". Authorization is checked against the destination account
  (org writers pass).
- **`--base-files`** also pushes the app tree (package.json, components,
  css…) to `/preview/base-files`. Collected from the **app root**
  (`dirname(basePath)`) via the same `.skmtcignore` methodology as deploy,
  minus `.skmtc/` and the manifest's generated files. Default push is
  config-only (config changes often, base files rarely).
- Token + environment resolve exactly like `deploy` (`--token` /
  `$SKMTC_HUB_TOKEN` / store; `--env` / `$SKMTC_ENV` / store env).

Full reference: [`reference/cli/push.md`](https://github.com/skmtc/skmtc/blob/main/deno/docs/reference/cli/push.md).

<!-- topic handoff: When the job is no longer a CLI job -->
## When to hand off

The guide ends at the CLI surface. Hand off when:

- The next step edits a `.ts`/`.tsx` file under
  `<root>/.skmtc/<project>/<gen-name>/` → the `skmtc-generator` skill
- The cause is in Skmtc itself, or the user wants a feature → with the
  user's agreement, send it with `skmtc feedback --kind problem|feature_request`
  (no tokens or personal data: it becomes a public GitHub issue)
- "Why is my generation failing / wrong / empty" → verify before
  proposing a fix: manifest first, then parse issues, then a
  reproduction —
  [debug-failing-generation](https://github.com/skmtc/skmtc/blob/main/deno/docs/using/how-to/debug-failing-generation.md)
