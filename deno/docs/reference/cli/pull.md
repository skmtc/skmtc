# skmtc pull

> Pull a project's config (enrichments, filters, parse and format settings) from its
> skmtc-hub **project** down into the local `skmtc.config.json`.

`pull` is the hub→local counterpart to [`push`](push.md). It fetches an
**existing** hub project's config — the same config the web CMS edits —
and folds it into the local Skmtc project's `skmtc.config.json`. The read half
of the round-trip: edit enrichments in the hub, `pull` them down,
regenerate locally, commit.

The destination is recorded in `skmtc.config.json` as the `project` field —
`"@<account>/<slug>"`, the git-remote analog — exactly as for `push`.
Identity (your PAT) is separate from destination (the `project` field) is
separate from authorization (the hub checks you can read the project).

`pull` never creates a project. A `404` means "create the project in the
web app first".

New to the hub? [What is skmtc-hub](../../explanation/what-is-skmtc-hub.md)
introduces the nouns this page assumes (account, stack, project, PAT).

## Synopsis

```
skmtc pull <project> [--project <@account/slug>] [--env <env>] [--token <pat>] [--force] [--json] [--no-input]
```

## Arguments

### `<project>`

The **local** project name under `.skmtc/<project>/` — the destination to
pull *into*. (Distinct from the `--project` flag, which is the hub source
to pull *from*.)

## Options

### `--project <@account/slug>`

The hub source. Overrides the `project` field in `skmtc.config.json`. On an
explicit `--project`, the value is written back into `skmtc.config.json` (the
`git push -u` ergonomic) so later pulls are a bare `skmtc pull`.
Resolution order:

1. `--project` flag
2. `skmtc.config.json#project`
3. Otherwise a recipe error — `pull` never guesses the account from your
   identity.

### `--token <pat>`

Personal access token. Resolution: `--token` → `$SKMTC_HUB_TOKEN` → the
token stored by [`skmtc login`](login.md). The PAT authenticates you; the
hub authorizes the read against the **source** project (`read:catalog`;
`write:catalog` implies it).

### `--env <env>`

The hub environment: `production`, `staging` or `local`. Defaults to
`$SKMTC_ENV`. Then, when the token comes from the stored `skmtc login`
file, the environment in that file. Then `production`.

### `--force`

Skip the overwrite confirmation in a TTY. (In strict/`--json` mode there
is no prompt regardless.)

### `--no-input` / `--json`

See the [overview](overview.md#shared-flags).

## What pull does

```
1. Resolve the source
     --project wins; otherwise skmtc.config.json#project. Missing → fail at
     stage `destination` before any network call.

2. GET /v1/projects/{account}/{slug}/client-config
     The hub unfolds its flat ProjectConfig into the nested skmtc.config.json
     `settings` shape. A 404 is decisive: the project doesn't exist —
     create it in the web app first (fail at stage `pull`).

3. Merge into the local skmtc.config.json (see the field-merge policy below).

4. Write only when the merged config differs from the local file. In a
     TTY (no --force) a change is confirmed first; an unchanged pull is a
     silent no-op (changed: false, nothing written).

5. Write-back (only on an explicit --project)
     Records the source in skmtc.config.json#project.
```

## Field-merge policy

`pull` is **not** a blind overwrite of the whole file. It replaces the
shared, hub-edited config and **preserves local wiring** that differs per
checkout:

| `skmtc.config.json` key | On pull |
|---|---|
| `settings.enrichments` | **replaced** from the hub |
| `settings.include` / `settings.skip` | **replaced** from the hub |
| `settings.parse` (or `settings.system`) | **replaced** from the hub's `parse`, under the key the file already uses; **preserved** when the hub sends no `parse` |
| `settings.format` | **replaced** from the hub, an empty list too; **preserved** when the hub sends no `format` |
| `settings.basePath` | **preserved** (where files land in this checkout) |
| `settings.packages` | **preserved** |
| `settings.inputDirs` | **preserved** (preview discovery dirs are local) |
| `source` | **preserved** (the schema pin — the hub has no `source`) |
| `project` | **preserved** (the remote) |

A project not yet migrated keeps its parse settings under
`settings.system`. `pull` writes the hub's `parse` there, and every other
project gets it under `settings.parse`. Only
[`skmtc migrate config`](migrate.md) renames `system` to `parse`.

An **empty** hub value for `enrichments` / `include` / `skip` / `parse`
clears the local key rather than writing an empty `[]` / `{}`. An empty
`parse` clears both `settings.parse` and `settings.system` from a file
that has both, so no old parse settings stay in effect.

The hub leaves `parse` out of its response when it stores no parse
settings, for example for a project last pushed by CLI 0.11.2 or earlier.
When the response has no `parse` key, `pull` keeps the local
`settings.parse` and `settings.system` as they are. Only a response
whose `parse` is explicitly empty (`{}`) clears them.

The merged result is
re-validated through `@skmtc/core`'s `skmtcClientConfig`, whose enrichment
schema is opaque — generator-owned enrichment payloads pass through
untouched.

This is a single-user, last-write-wins merge. Fast-forward + structured
3-way merge on a revision are a later layer (the enrichment-lifecycle
plan); for now, a `pull` overwrites local enrichments with the hub's.

## JSON output

### Success (changed)

```jsonc
{
  "type": "pulled",
  "projectName": "my-api",
  "project": { "account": "acme-org", "slug": "petstore-client" },
  "origin": "https://api.skmtc.dev",
  "changed": true,
  "wrote": "/abs/path/.skmtc/my-api/.settings/skmtc.config.json",
  "enrichmentGenerators": 3,
  "remoteWritten": false
}
```

### Success (no-op — already in sync)

```jsonc
{ "type": "pulled", "projectName": "my-api", "project": { "account": "acme-org", "slug": "petstore-client" },
  "origin": "https://api.skmtc.dev", "changed": false, "wrote": null, "enrichmentGenerators": 3, "remoteWritten": false }
```

`enrichmentGenerators` counts the generator slots carrying enrichments
(excluding the `_stack` scope).

### Aborted (overwrite declined)

```jsonc
{ "type": "aborted", "projectName": "my-api", "project": { "account": "acme-org", "slug": "petstore-client" } }
```

### Failure

```jsonc
{ "type": "failed", "projectName": "my-api", "reason": "...", "stage": "pull" }
```

Possible `stage` values:

| Stage | Where the failure happened |
|---|---|
| `read` | No `skmtc.config.json` for the local project |
| `destination` | No `--project` and no `skmtc.config.json#project`, or a malformed `@account/slug`. Fails before any network call. |
| `pull` | The source project doesn't exist (`404`), the token isn't authorized (`403`), the response was malformed, or the merged config failed validation |

## Text-mode output

```
Pulled acme-org/petstore-client → "my-api"
  origin: https://api.skmtc.dev
  enrichments: 3 generators
  wrote: /abs/path/.skmtc/my-api/.settings/skmtc.config.json
```

An in-sync pull prints `Already up to date — "my-api" matches acme-org/petstore-client.`

## Errors

| Status | Meaning |
|---|---|
| `401` | No or invalid token |
| `403` | Not authorized to read the source project |
| `404` | The source project doesn't exist — create it in the web app first |

## Environment variables

| Variable | Purpose | Equivalent flag |
|---|---|---|
| `SKMTC_HUB_TOKEN` | Default PAT | `--token` |
| `SKMTC_ENV` | Default hub environment | `--env` |

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Pulled (changed or no-op), or aborted on a declined overwrite |
| `1` | Operational failure at any stage |
| `2` | Missing required argument (recipe error on stderr) |

## Examples

```bash
# Source recorded in skmtc.config.json#project
skmtc pull my-api

# Pull, then regenerate locally and review the diff
skmtc pull my-api && skmtc generate my-api && git diff

# Agent / CI invocation
SKMTC_HUB_TOKEN=$PAT skmtc pull my-api --json --no-input
```

## See also

- [`push`](push.md) — push a project's config up to the hub (the write half)
- [`generate`](generate.md) — regenerate locally after a pull
- [`login`](login.md) — sign in and store the token + environment
- [overview](overview.md) — shared flags and strict-mode semantics
