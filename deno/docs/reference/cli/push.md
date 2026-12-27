# skmtc push

> Push a local project's `skmtc.config.json` (config + enrichments) to its
> skmtc-hub **project**.

`push` uploads a local Skmtc project's `skmtc.config.json` to an **existing**
hub project. There it becomes that project's editable config, the same
flat config the web CMS edits. It is the project-level counterpart to
[`deploy`](deploy.md): `deploy` ships and deploys an immutable *stack* version;
`push` updates a *project's* config.

The destination is recorded in `skmtc.config.json` as the `project` field —
`"@<account>/<slug>"`, the git-remote analog. The account may be a user
**or an org**, and the hub slug can differ from the local
`.skmtc/<dir>` name. Identity (your PAT) is separate from destination
(the `project` field) is separate from authorization (the hub checks
you're a writer on that project) — exactly like git.

`push` never creates a project. Hub projects bind a stack + an API and
are created in the web app; a `404` from `push` means "create the
project first".

New to the hub? [What is skmtc-hub](../../explanation/what-is-skmtc-hub.md)
introduces the nouns this page assumes (account, stack, project, PAT).

## Synopsis

```
skmtc push <project> [--project <@account/slug>] [--env <env>] [--token <pat>] [--base-files | --base-files-only] [--force] [--json] [--no-input]
```

## Arguments

### `<project>`

The **local** project name under `.skmtc/<project>/` — the source to
push *from*. (Distinct from the `--project` flag, which is the hub
destination to push *to*.)

## Options

### `--project <@account/slug>`

The hub destination. Overrides the `project` field in `skmtc.config.json`.
On an explicit `--project`, the value is written back into
`skmtc.config.json` (the `git push -u` ergonomic) so later pushes are a bare
`skmtc push`. Resolution order:

1. `--project` flag
2. `skmtc.config.json#project`
3. Otherwise a recipe error — `push` never guesses the account from
   your identity.

### `--token <pat>`

Personal access token. Resolution: `--token` → `$SKMTC_HUB_TOKEN` →
the token stored by [`skmtc login`](login.md). The PAT authenticates
you; the hub authorizes the write against the **destination** account
(an org member with write access passes).

### `--env <env>`

The hub environment: `production`, `staging` or `local`. Defaults to
`$SKMTC_ENV`. Then, when the token comes from the stored `skmtc login`
file, the environment in that file. Then `production`.

### `--base-files`

Also push the project's **base files** — the hand-authored app tree the
generated code imports (package.json, components, css…) — to
`/preview/base-files`, replacing the project's stored set. Without this flag
`push` sends only the config (skmtc.config.json). Base files are collected from the
**app root** (`dirname(basePath)`, scoped to this app) via the same
gitignore-style methodology as `deploy` (built-in defaults + the app root's
`.skmtcignore`), always excluding `.skmtc/` (the stack, deployed separately)
and the **manifest-recorded generated files** (regenerated in the preview).
Curate what's included with `.skmtcignore`.

### `--base-files-only`

Push **only** the base files; leave the hub project's `skmtc.config.json` config
untouched. Mutually exclusive with overwriting config. Same collection rules
as `--base-files`.

### `--force`

Skip the overwrite confirmation in a TTY. (In strict/`--json` mode
there is no prompt regardless — see below.)

### `--no-input` / `--json`

See the [overview](overview.md#shared-flags).

## What push does

```
1. Resolve the destination
     --project wins; otherwise skmtc.config.json#project. Missing → fail at
     stage `destination` before any network call.

2. GET /v1/projects/{account}/{slug}/config
     The overwrite pre-check. A 404 is decisive: the project doesn't
     exist — create it in the web app first (fail at stage `push`).
     When it already holds config and you're in a TTY without --force,
     push prompts to confirm the overwrite.

3. PUT /v1/projects/{account}/{slug}/client-config
     Sends { source?, settings } from the local skmtc.config.json. The
     parse settings go as `parse`: `settings.parse`, or `settings.system`
     in a project not yet migrated. `system` is never sent. The hub
     folds the nested settings into its flat ProjectConfig and
     overwrites it, returning the result.

4. Write-back (only on an explicit --project)
     Records the destination in skmtc.config.json#project.
```

`source` in the upload is accepted but ignored — a hub project's
source is its bound API.

## Overwrite behavior

`push` **overwrites** the hub project's config. The destination holds
config when it has at least one enrichment, `include` or `skip` entry,
non-empty `parse` settings, or a `format` list. When the destination already holds
config:

- **Interactive (TTY, no `--force`):** a confirmation prompt — the
  warning. Decline to abort with no change.
- **Strict / `--json` / `--force`:** overwrites without prompting;
  the result carries `"overwroteExistingConfig": true`.

A local file with no `settings.format` clears the hub's list. The hub
refuses a `format` that is not valid with a 422 that names each wrong
key, and stores nothing.

## JSON output

### Success

```jsonc
{
  "type": "pushed",
  "projectName": "my-api",
  "project": { "account": "acme-org", "slug": "petstore-client" },
  "origin": "https://api.skmtc.dev",
  "enrichmentCount": 12,
  "overwroteExistingConfig": true,
  "remoteWritten": false,
  "baseFilesPushed": 24
}
```

### Aborted (overwrite declined)

```jsonc
{ "type": "aborted", "projectName": "my-api", "project": { "account": "acme-org", "slug": "petstore-client" } }
```

### Failure

```jsonc
{ "type": "failed", "projectName": "my-api", "reason": "...", "stage": "push" }
```

Possible `stage` values:

| Stage | Where the failure happened |
|---|---|
| `read` | No `skmtc.config.json` for the local project |
| `destination` | No `--project` and no `skmtc.config.json#project`, or a malformed `@account/slug`. Fails before any network call. |
| `push` | The destination project doesn't exist (`404`), the token isn't authorized (`403`), or the `PUT` otherwise failed |

## Text-mode output

```
Pushed "my-api" → acme-org/petstore-client
  origin: https://api.skmtc.dev
  enrichments: 12
  note: replaced existing config
  note: recorded destination in skmtc.config.json#project
```

## Errors

| Status | Meaning |
|---|---|
| `401` | No or invalid token |
| `403` | Not a writer on the destination project |
| `404` | The destination project doesn't exist — create it in the web app first |

## Environment variables

| Variable | Purpose | Equivalent flag |
|---|---|---|
| `SKMTC_HUB_TOKEN` | Default PAT | `--token` |
| `SKMTC_ENV` | Default hub environment | `--env` |

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Pushed, or aborted on a declined overwrite |
| `1` | Operational failure at any stage |
| `2` | Missing required argument (recipe error on stderr) |

## Examples

```bash
# Destination recorded in skmtc.config.json#project
skmtc push my-api

# First push to an org project (records the destination for next time)
skmtc push my-api --project @acme-org/petstore-client

# Agent / CI invocation
SKMTC_HUB_TOKEN=$PAT skmtc push my-api --json --no-input
```

## See also

- [`deploy`](deploy.md) — store and deploy an immutable stack version (vs. push a project's config)
- [`login`](login.md) — sign in and store the token + environment
- [overview](overview.md) — shared flags and strict-mode semantics
