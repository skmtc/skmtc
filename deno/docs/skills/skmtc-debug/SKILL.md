---
name: skmtc-debug
version: 0.2.3
description: |
  Diagnose failures in Skmtc sessions — no output, wrong output, error
  messages, failed bundle builds, parseIssues, "Registered definition
  mismatch", ref cycles, "Module not found" in generated code, or any
  other broken behavior. Applies across both CLI usage and generator
  authoring contexts.

  Use this skill when the user asks "why isn't my generator working",
  "no output for X", "wrong output", "what does this error mean",
  "manifest says X", "bundle failed", "INVALID_SCHEMA",
  "INVALID_DEPENDENCY_REF", "Registered definition mismatch", "Module
  not found" (in generated code), "ConfigValidationError", or reports
  any other Skmtc failure.

  This skill encodes a **verify-first epistemic stance** — read the
  manifest, check parseIssues, reproduce the failure before proposing
  fixes. Distinct from `skmtc-cli` and `skmtc-generator` which guide
  *doing*; this skill guides *diagnosing*.
allowed-tools:
  - Bash
  - Read
  - Glob
  - Grep
  - Write
  - Edit
metadata:
  internal: true
---

# Skmtc debugging

This skill guides diagnosis of Skmtc failures. The defining feature is
its **epistemic stance**: gather evidence before proposing fixes.

## 1. The verification-first stance

When debugging Skmtc, **verify before stating**.

- The **manifest** is the record of the last run that did not fail.
  A run with a `RUN_FAILED` issue writes no files and no manifest, so
  the manifest on disk is then from an earlier run (§4). Read the
  output of `generate` first, and then the manifest.
- The **code** is the canonical record of what runs. Read it before
  trusting docstrings.
- **Docstrings, comments, and training-data priors are not evidence.**
  Drift is real (see §2).
- **Reproduce** the failure before proposing a fix. "Try X" without
  reproduction is guess-and-check, not debugging.

This stance is the load-bearing reason this skill exists separately
from `skmtc-cli` and `skmtc-generator`. Those skills encourage
proposing solutions from operational principles; this one requires
gathering observable evidence first.

## 2. The facts that override default LLM intuitions

The first four are the facts of [`llms.md`](../../llms.md). The last
two are the ones that a diagnosis needs most:

1. **No plugin registry, no dependency graph, no topological sort.**
2. **Render does not run Prettier or Biome.** Output is unformatted.
3. **Generator source code is the customization surface.**
4. **`OasSchema` is a union type, not a class hierarchy.**
5. **The variant axis fans out at the engine, not the generator.** The
   consumer declares variants as keys in `settings.enrichments`, and the
   engine calls `transform` once for each. `'main'` is always present. A
   generator that does not pass `variant` to `insert` gives no error:
   the other variants have no output (Scenario I).
6. **`insert` is in three places.** `context.insert` takes an explicit
   `destinationPath`. `this.insert` on a model, operation or webhook
   projection always writes for the file of that projection. `insert` on
   an Index puts a member into the Index. A projection with params has no
   `insert`.

**Drift between docstrings and code is real.** When a docstring or a
comment disagrees with the function body, the code is canonical.

## 3. Diagnostic paths by symptom

**Step 0: did this run fail?** Look for `RUN_FAILED` in the output of
`skmtc generate` (`parseIssues` with `--json`). If it is there, the
manifest and the files on disk are from an earlier run. Read the
`ERROR` lines in `.settings/logs.ndjson`, and do not read
`manifest.results` or `.enrichmentWarnings` for this run.

Then find the symptom in the table, and do the steps in order.

| Symptom | First step | If clean, next step |
|---|---|---|
| No output for operation X | Step 0. Then check `manifest.results` for X's per-operation status | Check `isSupported` predicate; check `skmtc.config.json` `skip`/`include` |
| A variant in `skmtc.config.json` has no output, and each variant reports `success` | The entry's `transform` does not pass `variant` to `insert`, so each call gives the `main` definition (Scenario I) | In a clone, pass `variant` to the insert of the generator's own projection |
| The second variant of an operation or a model has a counter (`Form2`), with a `DUPLICATE_NAME` warning. A webhook with variants fails with `Registered definition mismatch` | The `insert` gets `variant`, and `toIdentifierName` does not use it | Use `withVariant` in `toIdentifierName`. Or remove a variant key that is there by mistake |
| `have a variant name that is not valid: lineItems` | A key of the variant level is not lower-case words with one `-` between them | Rename the key in `skmtc.config.json`: `line-items`. When the name comes from a seed, the generator's `toVariants` gives it: change it in a clone |
| `must include a 'main' variant. Found variants: title` (the names are settings, not variants) | A subject value is written with no variant level | Put the value under `"main": { … }` (Scenario F) |
| `The projection has no file of its own. Insert it into an Index.` or `A projection of '<id>' has no file of its own. Insert it into an Index.` | `context.insert` got a projection whose base has no `toExportPath` | Call `insert` on the Index: `index.toValue().insert({ … })`. Or give the base a `toExportPath` |
| `The params {…} and {…} give one definition, 'X' in file 'Y'. Build its name or its path from the params.` | Two inserts of a projection with params have different params and one name and path | Build the name or the path from the params in the base |
| `Cannot register into 'X' in 'Y'` with `no declaration of that name exists` or `that declaration is not an Index` | A `register` with `into` names an Index that is not in the file | Insert the Index before its members, or correct the path in `into` |
| `File 'X' was complete and given to the host before this subject used it` or `… before the first insert of 'Y'` | Only a host that takes each file as it is made (`onArtifact`, `toArtifactsSteps`, and so `@skmtc/server`). The CLI does not | The message gives the causes. The usual ones: an entry does not list a projection that it inserts in `projections`, or an Index has the file of a listed projection. List the projection, or give the Index its own file |
| `No entry in the stack has the id 'X'`, or `… generator(s) that are not in the stack` | A generator inserts a projection of a generator that the stack does not have | Add that generator to the stack (`reference/error-codes.md`) |
| `A projection of 'X' has the type 'T', and the entry of 'X' has the type 'U'` | A generator has a projection of another kind of subject than its entry | One generator, one kind of subject. Move the projection to a generator of its kind |
| Wrong output (compiles) | Read the generator's `toString()` template | Compare against the stock generator's pattern; check what each `insert` returns |
| Wrong output (doesn't compile) | Run `skmtc generate --typecheck`; read TS errors | Trace TS errors back to the generator source producing the offending line |
| `parseIssue` at `level: 'error'` | Read the issue's `location` | Walk to that path in the OpenAPI doc; check schema validity |
| `INVALID_DEPENDENCY_REF` | Find the upstream `INVALID_SCHEMA` | Fix the upstream schema; dependent issues should heal |
| `Registered definition mismatch: 'X' in 'Y'` | Read the two `generatorKey` values from the error | Clone one generator and disambiguate `toIdentifierName` |
| A model, an operation or an inline definition has a name with a counter (`AuditLog2`, `createApiOrders2`), or a `DUPLICATE_NAME` warning in `manifest.parseIssues` | Read the warning: it names the two definitions with one name. For a model or an operation, its `location` is the generator key of the one with the counter. For an inline definition, `location` is the key of the definition that keeps the name | Give one of the two another name: the generator's name enrichment, or `toIdentifierName` in a clone. `settings.generate.deduplicate: none` makes the second fail |
| `File 'X' differs from 'Y' only in case` | `settings.generate.fileCase` is `strict`, or a generator gave one of the paths as written (`registerInto`, `registerJson`, `registerMarkdown`, a `destinationPath`) | For two export paths: give one another path in `toExportPath`, or set `fileCase` to `merge` (the default). For a path given as written: write it in the same case as the other |
| `generate` exits 1 with `Failed to create bundle` | Read the `deno bundle` error it prints (also in `.settings/error-logs.txt`) | Fix the import or pin it names in the project's `deno.json`, then re-run `generate` |
| `DANGLING_REF` whose message says `leads into a loop of $refs (…)` | A chain of `$ref`s comes back to one it has passed (`A` → `B` → `A`), so it names no component | Point one `$ref` of the loop at a real component. To keep it, list its kind in `parse.danglingRefs`; `resolve()` then throws `DanglingRefError` for it |
| Module not found in generated code | Read the unresolved import path in the generated file | Either implement the consumer-side path, or clone the generator and change the import target |
| Orphaned/stale generated files on disk (output from a since-removed generator, a renamed export) | Compare on-disk tree to `manifest.files`; a normal `generate` only prunes files the *next* run replaces | `skmtc clean <project> --dry-run` to preview, then `skmtc clean <project>` for a full reset, then re-`generate` |
| `generate` exits 1 with `resolves more than one copy of @skmtc/core` (or a host without the CLI writes empty files and reports `success`) | Two copies of `@skmtc/core` (or a `lang-*`) break the engine's `instanceof` checks — the message, and `skmtc doctor`'s `project-package-copies/<project>`, name each version and the packages that import it | Change the project's `deno.json` pins so those packages agree; re-run `generate` |
| `No matching export … for import "X"` (bundle time) | Peer-dep version skew | Run `skmtc doctor --json`; check `project-core-pin/<project>` |
| `skmtc.config.json at …: validation failed` | A setting has a wrong value, or an item of `settings.format` has an option that its formatter does not have | Correct the setting that the message names |
| `ConfigValidationError` for the manifest | Stale manifest schema | Upgrade CLI; the manifest auto-rewrites on next generate |
| Per-generator enrichments arrive as `{}` in the worker | The installed CLI is pinned to old `@skmtc/cli` / `@skmtc/core` | Run `skmtc doctor`. Its `install-lockfile` check prints the command that corrects the install |
| An enrichment has no effect, and the run did not fail | `jq '.enrichmentWarnings' .settings/manifest.json`, or `skmtc doctor` (`project-enrichments/<project>`). The value is at a wrong key (Scenario J) | Correct the key that the warning names. `.settings/config.schema.json` lists the valid keys |
| The run fails with `Enrichments for '<id>' do not match its enrichment schema. Fix them in skmtc.config.json (settings.enrichments):` | Each line below it names the place of one wrong value: `- '<id> → /a → get → main → title': Invalid type…` | Correct the value. For `'<id>' reads no enrichments here. Remove the value.`, the generator does not declare that scope (Scenario J) |
| `Warning: <project> uses .settings/client.json, which is deprecated` (or `uses settings.system`) | The project still uses an old config name: `client.json` is now `skmtc.config.json`, and `settings.system` is now `settings.parse`. The old names still work. `skmtc doctor` reports them as the `config-names/<project>` check | Run `skmtc migrate config <project>`. If doctor says both files exist, the command does not choose: delete the file you do not want to keep |
| "Raw mode is not supported on the current process.stdin" | Ink command run in non-TTY | Add `--json` flag; ported commands auto-degrade |

For a symptom that is not in the table: do step 0, read
`manifest.json`, then read the relevant source file. Ask the user for
the exact text of the error. A paraphrase loses the words that lead to
a row of this table.

The fault is not always in the generator. Before you change generator
source, also check:

- `skmtc.config.json`: a wrong path, a wrong enrichment key, a wrong
  `include` or `skip`
- the OpenAPI document: a malformed schema, a `$ref` that names nothing
- a pin in the project's `deno.json` that does not build, or that
  differs from the generator's range of `@skmtc/core`
- the consumer's code that the generated output imports
- the setup: the Deno version, `JSR_URL`, an old lockfile

## 4. Reading the manifest

The manifest at `<root>/.skmtc/<project>/.settings/manifest.json` is
the record of every decision the engine made in the last run that did
not fail. A run with a `RUN_FAILED` issue keeps the files and the
manifest of the run before it. Read the manifest **immediately after
the run you want to diagnose**: the next `generate` run that does not
fail overwrites it.

### Top-level shape

```ts
{
  deploymentId: string         // identifies the run
  traceId, spanId: string      // log correlation
  region?: string
  startAt, endAt: number       // unix-ms; (endAt - startAt) = wall time
  files: Record<string, {      // every file actually written
    lines: number
    characters: number
    destinationPath: string    // resolved output path
  }>
  previews: Record<…, Preview> // UI-facing preview entries per Projection
  results: ResultsItem         // per-(generator × item × variant) outcome
  parseIssues: ParseIssue[]    // always present; empty array = no issues
  enrichmentWarnings?: EnrichmentWarning[] // values at a key that no generator read (Scenario J)
}
```

### `results` — what worked and what didn't

`results` is a **deeply nested record** keyed by trace → span →
`"generate"` → generator package id → item → `"variant"` → variant.
Each key is a stack trail frame as it is, with no `%3A` escapes:

```jsonc
{
  "trace-1778185255674": {
    "span-1778185255674": {
      "generate": {
        "@skmtc/gen-shadcn-form": {
          "/applicants": {
            "get":  { "variant": { "main": "notSupported" } },
            "post": { "variant": { "main": "error" } }
          },
          "/applicants/{id}": {
            "get":  { "variant": { "main": "success" } }
          }
        },
        "@skmtc/gen-zod": {
          "ApplicantModel": { "variant": { "main": "success" } }
        }
      }
    }
  }
}
```

The item levels: `[path][method]` for an OAS operation,
`["webhook"][name][method]` for a webhook and `[refName]` for a model.
Beside `"generate"` there is `"render"`, with one `success` for each
file.

Each leaf is a `ResultType`:

| Value | Meaning |
|---|---|
| `success` | Generator ran and produced output for this item |
| `warning` | Output produced, with a recoverable issue logged |
| `error` | Generator threw or returned failure; output may be missing or partial |
| `skipped` | Item was matched but deliberately skipped (e.g., by `skmtc.config.json` filters) |
| `notSupported` | Generator's `isSupported` returned false — *expected* for items outside the generator's scope |

### Diagnostic workflow against the manifest

1. **"It generated nothing"** — open `results`. If every leaf below
   `generate` is `notSupported`, no generator's `isSupported` matched any
   operation/model. Check the schema actually has the operations
   expected and that the right generators are installed.

2. **"It generated less than expected"** — grep the `results` subtree
   for the generator in question. Find which items came back
   `notSupported`/`skipped` vs `success`. The item levels are listed
   above.

3. **"A specific output is missing"** — first check the output of
   `skmtc generate` for `RUN_FAILED` (`parseIssues` with `--json`). Any
   item that fails in generate fails the run: the CLI writes no file
   and keeps the last good run's files and manifest, so the manifest on
   disk does not show the failure. `.settings/logs.ndjson` has an
   `ERROR` line for each failed item. Otherwise check `files`. If the
   `destinationPath` isn't there, find the corresponding identifier in
   `results`. `error` means the generator failed; `notSupported`
   means the engine never reached it.

4. **"Cost / size accounting"** — `files` has `lines` and `characters`
   per output. `(endAt - startAt)` is wall-clock duration.

### jq queries for slicing

```bash
M=<root>/.skmtc/<project>/.settings/manifest.json

# Count by status across all generators in the most recent run:
jq '[.results[][].generate | .. | strings] | group_by(.) | map({status: .[0], n: length})' "$M"

# Path and status of every non-success item under a specific generator:
jq '.results[][].generate["@skmtc/gen-shadcn-form"]
    | [paths(type == "string") as $p | {path: $p, status: getpath($p)}]
    | map(select(.status != "success"))' "$M"

# Files written by output folder:
jq '.files | to_entries
    | group_by(.value.destinationPath | split("/")[:-1] | join("/"))
    | map({dir: (.[0].value.destinationPath | split("/")[:-1] | join("/")), n: length})' "$M"

# parseIssues that fail the run. An error with `leftOut: true` is in an
# operation that no generator of the stack takes, and does not fail it:
jq '.parseIssues // [] | map(select(.level == "error" and .leftOut != true))' "$M"
```

Full manifest schema reference: [`reference/manifest-format.md`](../../reference/manifest-format.md).

## 5. Understanding parseIssues

The two-tier error model in Parse:

### Tier 1: per-item isolation

Every per-item parse runs inside `tryParseAt`
(`core/context/tryParseAt.ts`). A throw becomes a `ParseIssue` at
`level: 'error'`, and the item is dropped from the output map.
Siblings continue.

### Tier 2: cascade pruning

`ParseContext` maintains `#refConsumers` (who pointed at this ref)
and `#refErrors` (which refs failed). At end-of-parse,
`removeErroredItems` deletes every consumer of every failed ref,
generating `INVALID_DEPENDENCY_REF` issues for the pruned consumers.

**Implication:** a single root-cause `INVALID_SCHEMA` can produce
many `INVALID_DEPENDENCY_REF` issues elsewhere. The diagnostic move
is to find the *upstream* `INVALID_SCHEMA` and fix it; the
`INVALID_DEPENDENCY_REF` downstream issues typically resolve on
their own.

Cascade pruning is **transitive**: an error in one property removes
the whole component, and every item that reaches it is pruned at any
depth. Each `INVALID_DEPENDENCY_REF` message names the root error
(`Depends on '<ref>', removed because of the error at '<location>':
<message>`), so read the location from the message to find it.

### Issue types you'll see

- `INVALID_SCHEMA` — top-level schema parse failure
- `INVALID_DEPENDENCY_REF` — cascade-pruned consumer of a failed ref
- `MISSING_OBJECT_TYPE` — schema has `properties` but no `type:
  'object'`; Skmtc inferred object. Its level is `debug`, so a filter
  for warnings does not show it, and only the 3.0 parser gives it
- `MISSING_ARRAY_TYPE` — has `items` but no `type: 'array'` (warning)
- `MISSING_STRING_TYPE` / `MISSING_BOOLEAN_TYPE` — similar fallback
  inferences (warning)
- `UNEXPECTED_PROPERTY` — extra key in a schema position (warning)

Full reference: [`reference/error-codes.md`](../../reference/error-codes.md).

### Look up the standard answer before you investigate

An issue, or output that is not what the document says, is often a
known edge case. Skmtc has a decided behavior for each one. Look there
first:

- [`reference/openapi-edge-cases.md`](../../reference/openapi-edge-cases.md)
  has one entry for each edge case: what Skmtc does, the reason, and
  the change to the document that removes it. An entry with a parse
  issue names the issue type, so search the page for it. Some edge
  cases give no issue: search for the keyword too.
- [`skmtc lint`](../../reference/cli/lint.md#the-skmtcedge-cases-ruleset)
  with the ruleset `skmtc:edge-cases` finds the edge cases of a
  document before a run. Each rule has the name of its entry on the
  page.
- [`reference/openapi-support.md`](../../reference/openapi-support.md)
  lists the parts of OpenAPI that Skmtc reads with no loss. A part on
  that page that is lost in a run is a bug of core or of the
  generator, and not of the document.

## 6. Common failure scenarios with diagnostic paths

### Scenario A: No output for an operation

**Symptom:** `skmtc generate` reports success but a specific
operation produced no files.

1. Do step 0 of §3. If the run failed, the manifest is from an earlier
   run: go to the `'error'` branch below. If not, open `manifest.json`
   and find the result of the operation in
   `manifest.results[traceId][spanId].generate[generatorId][path][method].variant[variant]`.
2. Branches:
   - **`'notSupported'`**: The generator's `isSupported` predicate
     rejected this operation. Check the predicate in
     `gen-<name>/src/mod.ts`.
   - **`'skipped'`**: A filter in `skmtc.config.json` (`skip` or `include`)
     is excluding it. Check `skmtc.config.json#settings.skip` and `.include`.
   - **`'success'` but no file**: The generator's `transform`
     returned content (which is discarded) instead of calling
     `register` or `insert`. Read the generator source.
   - **`'success'` for each variant, and files for `main` only**: the
     generator does not pass `variant` to `insert` (Scenario I).
   - **`'error'`**: an `error` fails the run, so it is not in the
     manifest on disk. Read the `ERROR` line for the item in
     `.skmtc/<project>/.settings/logs.ndjson`: its `trail` is the
     item's key in `results`, and it holds the message and stack.
     The generator's constructor or `toString` threw, or an enrichment
     value does not match the generator's schema (the message names
     its place in `settings.enrichments`). Fix every one before you
     look for missing files.
3. If the result is missing entirely (the operation is not in
   `manifest.results`), there are two causes:
   - The operation was pruned at parse time. Look for `INVALID_SCHEMA`
     or `INVALID_DEPENDENCY_REF` in `parseIssues` at the operation's
     path.
   - `settings.skip` names the whole generator. The engine then
     records no results for it, not `skipped`.

### Scenario B: Wrong output (compiles)

**Symptom:** Generated TS compiles but has incorrect semantics.

1. Identify the offending file and the offending fragment.
2. Read the generator's `toString()` template. Is the right
   Projection being instantiated? Is the right schema being read?
   (`operation.toRequestBodySchema`, `operation.toSuccessSchema`,
   `schema.resolve()`)
   Does the code test a `Maybe` with `if`, `Boolean`, `!== undefined` or
   `??`? Such a test compiles, but `nothing` is an object, so the test
   takes the branch for a present value each time. An optional setting
   that the generator declares with `setting(…)` is a `Maybe` too. Use
   `map`, `valueOr` or `isNothing()`.
3. Is the right peer Projection being referenced? Check
   `insert({ projection: Other, operation }).toName()` calls — the
   returned name is what the template should embed.
4. Did the constructor's side effects (`register`,
   `insert`) run? Look for them in the constructor —
   if they're in `toString()`, that's wrong (mutation in `toString`
   is an anti-pattern).
5. If the generator is stock and the output is consistently wrong:
   clone it and inspect the source. If a cloned generator: edit it.

### Scenario C: Wrong output (doesn't compile)

**Symptom:** Generated TS has type errors.

1. Run `skmtc generate <project> --typecheck`. The CLI returns
   diagnostics scoped to this run's files.
2. Map each TS error back to the generator source that produced the
   offending line. Common patterns:
   - **"Module not found"**: The generator produced a path the
     consumer hasn't implemented. Check the generator's `register({
     imports: ... })` calls — the consumer must provide the named
     module at the generated path, or the generator should be cloned
     and the import target changed. For a package name
     (`@acme/sdk/models`), the `moduleName` in `settings.packages` is
     not declared in that package's `package.json` (`name`, or an
     `exports` entry for a subpath). A render-time throw that names
     `settings.packages` (`has no moduleName`, `under no package
     root`) is a config fault, not a generator fault:
     `docs/using/how-to/generate-into-multiple-packages.md`.
   - **Type mismatch between schema and validator**: The schema → DSL
     conversion produced a Zod (or other) schema with different
     shape than the TS type. Usually the form / hook generator and
     the type / validator generator disagree on the input. Check
     that both `insert` the same `ref`. A generator that resolves the
     `ref` and inserts the result with `schema` makes a second definition.
   - **Missing properties on a type**: The schema is `optional` /
     `nullable` in a way the generator didn't account for. Read the
     OAS schema for the affected property.

### Scenario D: The bundle build fails

**Symptom:** `generate` exits 1 before any generation runs, with
`Error: Failed to create bundle — \`deno bundle\` failed in …`.

`generate` builds `bundle.js` from the project's `deno.json` and
generator source when one of them changed, so a build failure is
about the project as it is now — never an older bundle.

1. Read the `deno bundle` error in the message (the full output is
   in `.settings/error-logs.txt`). It names the import or pin that
   failed.
2. An unresolved bare specifier: a cloned generator imports a
   package that no `deno.json` pins. Add the pin.
3. `No matching export … for import "X"`: peer-dep version skew.
   Run `skmtc doctor --json` and read `project-core-pin/<project>`.
4. Fix `deno.json` or the generator source, then run `generate`
   again. There is no separate rebuild step.

### Scenario E: Registered definition mismatch

**Symptom:** `Error: Registered definition mismatch: 'X' in file
'Y'. Cached key 'A' does not match new key 'B'`.

A second form names options instead of keys: `Cached options {...}
do not match new options {...}. Fold options into toIdentifierName.`
The same `(name, exportPath)` was reached twice with different caller
options, and the peer's `toIdentifierName` ignores them. Fix the peer
(fold the options its output depends on into the name), not the
caller.

1. Two generators (or two callers within one generator) are
   producing the same identifier at the same `exportPath`.
2. Read the two `generatorKey` values from the error. They identify
   the colliding generators. The 4-segment OAS format is
   `generatorId|path|method|variant`. **If the only segment that
   differs is `variant`**, the generator does not put the variant in
   its name. For an operation or a model, this is an error only with
   `settings.generate.deduplicate: none`. With the default,
   `increment`, the second variant gets a counter (`Form2`) and a
   `DUPLICATE_NAME` warning. For a webhook it is an error with each
   value. Use `withVariant` in `toIdentifierName`, or remove a variant
   key that is there by mistake.
3. Branches:
   - **Both are stock generators**: Clone one and change its
     `toIdentifierName` to disambiguate.
   - **One is yours**: Your `toIdentifierName` is computing the same
     name as a peer. Make it more specific (verb prefix, kind suffix,
     etc.).
   - **Two models or two operations of one generator**: the project
     has `settings.generate.deduplicate: none`. The keys have 3
     segments (`generatorId|refName|variant`), or 4 segments with two
     paths. With the default, `increment`, the second one gets a
     counter (`AuditLog2`, `createApiOrders2`), and the run goes on.
     `manifest.parseIssues` has a `DUPLICATE_NAME` warning. The order
     of the document decides which one gets the counter. Read the
     warning to see which definition has which name.
   - **Two webhooks of one generator**: two webhooks with one name
     fail for each value of `deduplicate`. The engine gives a webhook
     no counter.
   - **One key has one segment** (the generator id only): a generator
     registered an inline definition itself. The definition has the
     name of a model. The generator must ask
     `context.claimInlineName` for the name.
4. The error is raised by `OasOperationDriver.affirmDefinition` —
   the cache key uniqueness invariant is enforced strictly for
   Driver-path insertions. (`insert({ projection, schema, name })` does
   *not* enforce it. Two schemas that ask for one `name` in one file
   share the first definition.)
5. An Index has a rule of its own: `Index rule: 'X' in 'Y' — already
   added with key 'A', not 'B'`. What two members with one name give
   depends on where the members are written:

   | Two members of one Index with one name | Result |
   |---|---|
   | Operations with no file of their own, default setting | The second gets a counter (`same2`) and a `DUPLICATE_NAME` warning |
   | Operations with no file of their own, `deduplicate: none` | `Registered definition mismatch` |
   | Operations in two files that are two scopes of names (TypeScript: each file) | `Index rule:`, for each value of `deduplicate` |
   | Operations in two files of one scope (Go: one folder) | By default, the second gets a counter. With `deduplicate: none`, `Index rule:` |

   The language package decides the scope of names (`toNameScope`):
   the file for TypeScript and Python, the folder for Go, Java, Kotlin
   and most others, the whole output for Swift and Erlang. Two members
   in two scopes do not clash until both go into the Index. To correct
   `Index rule:`, give one member another name in `toIdentifierName`.

### Scenario F: Engine throws "must include a 'main' variant"

**Symptom:** `Error: [<generator-id>] Enrichments for '<METHOD> <path>'
must include a 'main' variant. Found variants: customer, location.`

The label in the message says which kind of subject it is: `'PATCH
/quotes/{id}'` for an operation, the model key for a model, and
`webhook 'x' (POST)` for a webhook.

1. Read the names after `Found variants:`.
   - **They are names of settings** (`title`, `fields`): the consumer
     wrote the value with no variant level. The keys below a subject
     are always variants. Put the value under `"main": { … }`.
   - **They are names of variants** (`customer`, `location`): the
     record has no `main`. Go to step 3.
2. The failure stops the whole run, and not one item. The engine reads
   the variants of a subject before it runs the subject, outside the
   step that records a failure for one item. The run has `RUN_FAILED`.
   The subjects that ran before it have `results`, and the later
   subjects and generators have none. The message names only the first
   such record. Correct it, run again, and expect the next one.
3. Fix: open `skmtc.config.json` and either:
   - Add `"main": {}` (or `"main": { ... }`) to the variants record, OR
   - Remove the other variants and put their content under `main`, OR
   - If the consumer wants no `main` output, declare it
     anyway and add `(path, method, "main")` to `skip`.
4. Where it's thrown: `core/helpers/toVariantList.ts`, invoked from
   `GenerateContext.#runSubjects`, for every kind of subject. Pinning test:
   `core/context/GenerateContext.variants.test.ts` → "declared
   variants without `main` throws at engine dispatch".

### Scenario G: Driver throws "Cannot insert variant 'X'"

**Symptom:** `Error: [<peer-gen-id>] Cannot insert variant '<name>'
for '<METHOD> <path>' — peer has no enrichments configured. Only
'main' is permitted.` or `Available variants: main, customer.` or
`peer enrichment is not a variant record.`

The same check runs for an operation, a model and a webhook. The label
is `'<METHOD> <path>'`, the model key, or `webhook 'x' (POST)`.

1. A generator calls
   `context.insert({ projection: Peer, operation, variant:
   'X' })` where `'X'` is not in the PEER's enrichment
   block. The Driver's `assertPeerVariantExists` check runs before
   the Projection is constructed.
2. The usual cause: the caller passes its own variant to a peer (see
   `skmtc-generator` skill, `references/engine.md`, "Variants"). Its
   source has
   `this.insert({ projection: Peer, operation, variant: this.settings.variant })`,
   and the consumer declares that variant under the caller's id only.
3. Fix in the caller's source:
   - If the peer is variants-unaware (most peers are):
     `this.insert({ projection: Peer, operation })` — drop `variant`. The
     Driver defaults to `'main'`; both variants of the caller share
     the peer's single Definition.
   - If the peer is variants-aware AND the caller genuinely wants a
     per-variant peer Definition: the peer's `skmtc.config.json`
     enrichment must declare that variant before the call will
     succeed. Either add the declaration or remove the threading.
4. Where it's thrown: `assertPeerVariantExists` in
   `core/dsl/operation/oas/OasOperationDriver.ts`, and the same check
   in `core/dsl/model/ModelDriver.ts` and
   `core/dsl/webhook/WebhookDriver.ts`. Pinning tests:
   `core/dsl/model/ModelDriver.variants.test.ts`.

### Scenario H: `TypeError: this.context.X is not a function` (two copies of core)

**Symptom:** `TypeError: this.context.insertModel is not a function`
(or another context method) during a run. The generator calls a method
that its copy of core has and the core that runs does not.

`generate` and `bundle` refuse a project with two copies of
`@skmtc/core` before they run (the row for `resolves more than one copy`
in §3), so this error comes only from a host without that check.
`skmtc doctor`'s `project-package-copies/<project>` names each copy and
the packages that import it.

One cause does not show in the message. A local workspace member
declares a version outside a generator's range, so Deno fetches a second
copy from JSR. To see it, run `deno info` on the worker of the project:

```bash
cd .skmtc/<project> && deno info worker.ts 2>&1 | grep -i "Workspace member"
```

The line is `Warning Workspace member '@skmtc/core@X' was not used
because it did not match '@skmtc/core@Y'`. Give the workspace member a
version that the range accepts, then run `skmtc generate <project>`.

### Scenario I: A variant has no output, and the run reports no fault

**Symptom:** `skmtc.config.json` declares `main` and `customer` for a
subject. Each variant has `success` in `results`. The output has one
definition, with the `main` settings. There is no error, no
`DUPLICATE_NAME` warning and no enrichment warning.

1. Read the entry's `transform` in `gen-<name>/src/mod.ts`. It takes
   `{ context, operation }` with no `variant`, or it does not pass
   `variant` to `insert`.
2. The engine calls `transform` once for each variant. Each call then
   inserts the `main` definition, and each call after the first finds
   it in the cache.
3. The skeleton and most stock generators have this form, because they
   have no settings for a subject. A clone that adds such settings must
   add two steps: pass `variant` to the insert of its own projection,
   and use `withVariant` in `toIdentifierName` (`skmtc-generator`
   skill, `references/engine.md`, "Variants").
4. With the first step only, the second variant of an operation or a
   model gets a counter (`Form2`) and a `DUPLICATE_NAME` warning. With
   `settings.generate.deduplicate: none`, and for a webhook always, the
   run fails with `Registered definition mismatch` (Scenario E).

### Scenario J: An enrichment has no effect, or fails the run

A value at a wrong key gives no error. The engine reports it in
`manifest.enrichmentWarnings`. `skmtc generate` prints the entries of
level `warning`. The `info` entries are only in the manifest and in the
output of `--json`:

| Type | Level | Meaning |
|---|---|---|
| `UNCONSUMED_ENRICHMENT` | warning | No read used this routing path: a wrong path, method or model name |
| `UNKNOWN_GENERATOR_ID` | warning | A top-level key that is no generator of the run |
| `UNKNOWN_ENRICHMENT_KEY` | warning | A key that the generator's schema does not declare. The message gives the nearest key |
| `SKIPPED_SUBJECT_ENRICHMENT` | info | The key is correct, and `skip` or `include` leaves the subject out |
| `SKIPPED_GENERATOR_ENRICHMENT` | info | `skip` names the whole generator, and the run read none of its values |

The keys that the engine reads:

| Value for | Key path in `settings.enrichments` |
|---|---|
| An operation | `[id][path][method][variant]`: the path as the document has it, and the method in lower case. Never `operationId` |
| A model | `[id][modelKey][variant]`. The model key is the name of a component. For another model it is the whole pointer, such as `#/components/schemas/Pet/properties/tag` |
| A webhook | `[id][name][method][variant]` |
| The generator | `[id]._generator` |
| All generators of the stack | `_stack` |

1. **Check the key first.** `.settings/config.schema.json` lists the
   ids, paths, methods and model names that are valid for this stack
   and this document. `skmtc config-schema <project> --check` exits 1
   when the file is out of date. A status of `unavailable` has its
   reasons in [`reference/cli/config-schema.md`](../../reference/cli/config-schema.md).
2. **`_stack` gets no check for unknown keys.** A wrong key in `_stack`
   gives no warning. Compare it with the `stack` schema of each
   generator.
3. **A value of the wrong type fails the run.** The message is
   `Enrichments for '<id>' do not match its enrichment schema. Fix them
   in skmtc.config.json (settings.enrichments):`, with one line for
   each value: `- '<id> → /a → get → main → title': Invalid type…`.
   The run catches this for each item, so the message of the run lists
   every such failure.
4. **`'<id>' reads no enrichments here. Remove the value.`** The
   generator does not declare that scope. Each generator of the run
   reads `_stack`, so one `_stack` value fails every subject of every
   generator that does not declare `stack`. Remove the value, or
   declare the scope in a clone of each such generator.

## 7. After the diagnosis

- A fault in a stock generator: clone it, and continue with the
  `skmtc-generator` skill. A fault in the config or a command:
  `skmtc-cli`.
- A fault in `@skmtc/core` or `@skmtc/cli`: propose the change there,
  and not a way around it in a generator.
- A message that misled you, or a fact that this skill did not have:
  record it with `skmtc-retro`.

## 8. Cross-references

- Verification protocol (canonical): [`llms.md`](../../llms.md#verification-protocol)
- Manifest format reference: [`reference/manifest-format.md`](../../reference/manifest-format.md)
- Parse-issue type reference: [`reference/error-codes.md`](../../reference/error-codes.md)
- Error-handling philosophy: [`explanation/error-handling-philosophy.md`](../../explanation/error-handling-philosophy.md)
- Enrichment keys and warnings: [`concepts/enrichments.md`](../../concepts/enrichments.md)
- Variants: [`concepts/variants.md`](../../concepts/variants.md)
- Ref resolution mechanics: [`concepts/refs-and-resolution.md`](../../concepts/refs-and-resolution.md)
- How-to: [`using/how-to/debug-failing-generation.md`](../../using/how-to/debug-failing-generation.md)
- Friction log (where new diagnostic patterns should be recorded): [`friction-log/`](../../friction-log/)
