# skmtc deploy

> Store a new immutable **version** of a project's stack on skmtc-hub,
> then deploy it as a stack server.

`deploy` uploads a local Skmtc project to the hub as a new stack version,
then deploys that version and reports the server status. A stored version
that is not deployed has no use, so one command does both steps. Versions
are addressed by semver and cannot change after the hub stores them.

`deploy` does not move the stack's `production` alias.
[`skmtc promote`](promote.md) moves it. To go back, promote the earlier
version.

A stack's identity on the hub is its **package name**: the project root
`deno.json#name`, in `@account/slug` form. The `@account` scope can be a
**user or an org**. The token authenticates you, and the hub authorizes you
as a `writer` on that account and stack (org membership included). The name
is **required**: `deploy` fails with a recipe when `deno.json#name` is
missing or is not a scoped `@account/slug`.

The version comes from the project root `deno.json#version`, or from
`--version`. When the hub already has the `deno.json` version, `deploy`
stores and deploys the next patch after the stack's newest stored version.
For example, when the hub has `0.1.5` and `0.2.0`, `deploy` deploys
`0.2.1`. It compares the versions by semver, and a prerelease does not
count as the newest version.

`deploy` prints `Version 0.1.5 is stored: deploying 0.2.1.` on stderr. It
does not write that version into `deno.json`, because the hub holds the
stack's versions. The next deploy picks the next patch again. `deploy`
never replaces a version that you give with `--version`: when the hub
already has it, `deploy` fails with exit 2.

New to the hub? [What is skmtc-hub](../../explanation/what-is-skmtc-hub.md)
introduces the nouns this page assumes (account, stack, project, PAT).

## Synopsis

```
skmtc deploy <project> --token <pat> [--version <semver>] [--existing] [--env <env>] [--json] [--no-input]
```

## Arguments

### `<project>`

The local project name under `.skmtc/<project>/`. Required. The stack
destination does **not** come from this name. It comes from the project's
`deno.json#name` (`@account/slug`).

## Options

### `--token <pat>`

Personal access token. Resolution order:

1. `--token` flag
2. `$SKMTC_HUB_TOKEN`
3. The token stored by [`skmtc login`](login.md) (`~/.skmtc/auth.json`)

The token needs the `write:releases` scope. Storing the version and
deploying it both use that scope.

### `--version <semver>`

The version to store and deploy, exactly as you give it. When the hub
already stores it, `deploy` fails at stage `exists` with exit 2. Defaults
to the project root `deno.json#version`, which `deploy` replaces with the
next patch when the hub already has it. If neither is present, `deploy` fails before
any network call with a recipe-style error.

### `--existing`

Deploy the version that is already stored on the hub. The CLI does not
check for the version, collect the source or upload it; it only calls the
deploy route. Use it after a deploy that was not confirmed, or after a fix
on the hub. The deploy route is idempotent: a second call deploys the same
version. If an earlier deploy of the version has not finished, the hub
answers `409`; wait a minute, then run it again.

If the hub does not have the version (`404`), the message tells you to run
`skmtc deploy <project>` without `--existing`. A `422` means that the hub
has the version but cannot build it: fix the problem and bump the version.

The commands that failure messages suggest keep this run's `--version` and
`--env`.

### `--env <env>`

The hub environment: `production`, `staging` or `local`. Defaults to
`$SKMTC_ENV`. Then, when the token comes from the stored `skmtc login`
file, the environment in that file. Then `production`. The CLI sends a
stored token only to its own environment. [`login`](login.md#--env-env)
lists the hosts of each environment.

### `--no-input` / `--json`

See the [overview](overview.md#shared-flags).

## What deploy does

```
1. Resolve the version + stack identity (both before any network call)
     `--version` wins; otherwise the project root deno.json#version.
     Missing → fail at stage `version`. The stack `@account/slug` comes
     from deno.json#name; missing or unscoped → fail at stage `identity`.

2. GET /v1/stacks/{account}/{slug}/versions/{version}   (20 s timeout)
     200 for a `--version` version → fail at stage `exists`, exit 2,
     nothing uploaded.
     200 for the deno.json version → read every page of
     GET /v1/stacks/{account}/{slug}/versions (20 s timeout each) and
     pick the next patch after the newest stored release. If the list
     cannot be read, or no stored version is a release, fail at stage
     `version`, exit 1, nothing uploaded.
     Any other answer goes on to step 3 with the version as it is.

3. Collect the source tree and check it
     deno.lock missing → fail at stage `source`. Then choose the
     @skmtc/server pin: the newest published server whose @skmtc/core
     range accepts the project's core. The pin is no newer than the
     CLI's own pin, and no older than 0.2.39, the first server that
     serves every route the hub sends to it. When the registry's
     version list can be read, a yanked version is not chosen.
     The project's core is its exact @skmtc/core pin. For a range, it
     is the version that deno.lock resolves the project's own pin to.
     If deno.lock does not resolve that pin, fail at stage `source`.
     With a local core, the pin is the CLI's version.
     No server accepts the core → fail at stage `source`, before the
     upload. The message says to update the CLI only when a newer CLI
     can help: the core is newer than the CLI's server takes, or the
     CLI's server takes it but is yanked.
     If the CLI's own server cannot be read from the registry
     (an error, or no such version), the pin is the CLI's version, with
     a warning. If that version does not fit and the registry then
     fails, fail at stage `source`.
     If the pin changes, write it to deno.json and print it. Then run
     `deno install` to refresh deno.lock, and collect the tree again.
     A local override (a path, not a jsr: pin) is not changed. A failed
     result carries `serverPin` when the pin changed before the
     failure.

4. POST /v1/stacks/{account}/{slug}/versions   (multipart, atomic)
     One `version` part + one `files` part per source file. The hub
     stores the source and returns the StackVersion. A 409 for a
     `--version` version is the same `exists` failure as step 2. A 409
     for any other version means another deploy stored it first: `deploy`
     picks the next patch again, as in step 2, and uploads once more. A
     second 409 fails at stage `upload`, exit 1.

5. POST /v1/stacks/{account}/{slug}/servers   { "version": "<v>" }
     (120 s timeout) The hub deploys the stored version and returns the
     StackServer. The body never carries `promote`.
```

With `--existing`, steps 2 to 4 do not run.

The CLI uploads source, not a compiled bundle. To deploy a version, the
hub writes its own `server.ts`, which imports `@skmtc/server` through the
uploaded `deno.json`. A version without that import cannot deploy, so
`deploy` adds it. When `deploy` changes `deno.json`, it prints a line on
stderr: commit `deno.json` and `deno.lock`. `deploy` does not change a
local path for `@skmtc/server` (a checkout of the package).

The hub creates the stack on the first deploy, under the `@account` from
`deno.json#name`.

## A version that is stored but not deployed

After step 4 the version is stored, and it cannot change. When the deploy
in step 5 fails, the output says that the version is stored:

| What happened | Output | Exit |
|---|---|---|
| The server status is `error` | `deploy: error` and the `statusReason`. Fix the problem, bump `version`, deploy again. | 1 |
| `400`, `404` or `422` from the deploy | The hub's reason, for example `Stack version '3.0.1' failed to deploy: <reason>`. Fix the problem, bump `version`, deploy again. | 1 |
| `409` from the deploy | An earlier deploy of the version is still running. Wait a minute, then run `skmtc deploy <project> --existing`. | 1 |
| `401` or `403` from the deploy | The hub refused the deploy; the token needs the `write:releases` scope. | 1 |
| Another status from the deploy, for example `503` | The hub's reason. Run `skmtc deploy <project> --existing`. | 1 |
| No answer in 120 s | `deploy not confirmed`. Run `skmtc deploy <project> --existing`. | 1 |
| A `2xx` from the upload that the CLI cannot read | Stage `upload`, `stored: true`. Run `skmtc deploy <project> --existing`. | 1 |

The statuses `deploying`, `idle` and `paused` print as the hub returns
them and exit 0. Only `error` exits 1.

## Strict mode

When `--no-input` or `--json` is set:

- Missing `<project>`, or no token from any source (`--token`,
  `$SKMTC_HUB_TOKEN`, stored `skmtc login`) → exit code 2 with a recipe
  error on stderr.
- The Ink TUI is skipped. `deploy` prints the text summary, or one JSON
  object on stdout.

## JSON output

### Deployed

```jsonc
{
  "type": "deployed",
  "projectName": "my-api",
  "stack": { "account": "ada", "slug": "my-api" },
  // The version that was stored and deployed.
  "version": "3.0.1",
  // true when the deno.json version was stored, so the CLI picked `version`.
  "versionPicked": false,
  // null with --existing: this run uploaded nothing.
  "upload": {
    "sourceHash": "e3b0c44298fc1c14...",
    "versionUrl": "https://skmtc.dev/ada/stacks/my-api/versions/3.0.1",
    "sourceFileCount": 28,
    "sourceTotalBytes": 96512
  },
  // The @skmtc/server pin this run changed in deno.json, or null.
  "serverPin": {
    "package": "@skmtc/server",
    "from": "jsr:@skmtc/server@0.3.34",
    "to": "jsr:@skmtc/server@0.3.33"
  },
  "deploy": {
    "status": "active",
    "statusReason": null,
    // Always empty: a stack server has no direct URL.
    "endpointUrl": "",
    "url": "https://api.skmtc.dev/v1/stacks/ada/my-api/servers/3.0.1"
  }
}
```

A `deploy.status` of `error` carries the reason in `deploy.statusReason`
and exits 1. To call the deployed stack, see
[Call a deployed stack](#call-a-deployed-stack).

### Failure

```jsonc
{
  "type": "failed",
  "projectName": "my-api",
  "reason": "Version 3.0.1 already exists. Pass another `--version`, run `skmtc deploy my-api` to deploy the deno.json version (or the next patch when it is stored), or run `skmtc deploy my-api --version 3.0.1 --existing` to deploy the stored version.",
  "stage": "exists",
  // true: the version is stored on the hub and cannot change.
  "stored": true
}
```

This is the failure of `skmtc deploy my-api --version 3.0.1` when the hub
already stores `3.0.1`.

Possible `stage` values:

| Stage | Where the failure happened |
|---|---|
| `version` | No version: no `deno.json#version` and no `--version`, before any network call. Or the `deno.json` version is stored and the next patch cannot be picked: the versions list cannot be read, or no stored version is a release. |
| `identity` | No stack name: `deno.json#name` is missing or not a scoped `@account/slug`. Before any network call. |
| `exists` | The `--version` version is already on the hub (the check's `200`, or the upload's `409`). Exit 2. |
| `source` | Reading the source tree failed, `deno.lock` is missing, no published `@skmtc/server` accepts the project's `@skmtc/core`, or `deno install` failed after `deploy` changed the `@skmtc/server` pin. |
| `upload` | `POST /v1/stacks/.../versions` failed with another status, or answered `409` again for the version picked after a `409`. |
| `deploy` | `POST /v1/stacks/.../servers` failed, was refused, or was not confirmed. |

## Text-mode output

### Deployed

```
Stored ada/my-api@3.0.1
  source: 28 files, 96512 bytes
  sourceHash: e3b0c44298fc1c14...
  version: https://skmtc.dev/ada/stacks/my-api/versions/3.0.1
deploy: active
  url: https://api.skmtc.dev/v1/stacks/ada/my-api/servers/3.0.1
```

With `--existing`, the first line is `Already stored ada/my-api@3.0.1`.
When the CLI picked the version, a line
`  picked: the deno.json version is stored, so the CLI deployed the next patch`
follows the summary.

### Failure

```
Deploy failed for "my-api" at exists:
  Version 3.0.1 already exists. Pass another `--version`, run `skmtc deploy my-api` to deploy the deno.json version (or the next patch when it is stored), or run `skmtc deploy my-api --version 3.0.1 --existing` to deploy the stored version.
```

## Call a deployed stack

A deployed stack has its own address, on the subdomain of its account:

```
https://{account}.skmtc.app/{stack}
```

This address calls the version that the `production` alias selects. The
`url` in the output is the API address of the version. It also works, and
you use it to call an exact version:

```
https://api.skmtc.dev/v1/stacks/{account}/{stack}/servers/{version}
```

On the API address, use `production` as the version for the `production`
alias. For a generation, send a `POST` request to the address plus
`/artifacts`. A private stack needs a hub token in the
`Authorization: Bearer <token>` header.

To let `skmtc generate` make this request, set
[`serverUrl`](../settings/client-json-schema.md#serverurl-top-level-optional)
in `skmtc.config.json` to the address without `/artifacts`. The CLI sends
your hub token only to the API of the token's environment and to one account
subdomain of `skmtc.app`.

## Generate with or without attribution

This section applies only to a request that you send directly to a stack
server (`@skmtc/server`). The `/artifacts` route of the hub does not pass
your `attribution` field to the stack server. The hub sets the field
itself, and a request to the hub URL runs with attribution. No error tells
you that the hub dropped your field.

The request body of the `/artifacts` route of a stack server can have
`attribution`, a boolean. The default depends on the server:

| `@skmtc/server` | No `attribution` field | `attribution: true` | `attribution: false` |
| --- | --- | --- | --- |
| Before 0.2.11 | No attribution: the server has none | The field is ignored | The field is ignored |
| 0.2.11 to 0.4.x | With attribution | The field is ignored | The field is ignored |
| 0.5.x | With attribution | With attribution | Without attribution |
| From 0.6.0 | Without attribution | With attribution | Without attribution |

0.6.0 is not compatible with a client that sends no field and reads the
map. That client gets files and no `sidecars` or `generationMap`, with no
error. To keep the behavior of 0.5.x, send `attribution: true`. From
server 0.2.11, a run that succeeds then gives both. A run that fails gives
neither, on each version.

`skmtc generate` with a `serverUrl` sends `attribution: true`. It writes
the sidecars only when anchors are on. With a hub URL as the `serverUrl`,
the hub's own setting applies, as above.

With attribution, the response also has the attribution `sidecars` and the
`generationMap`. Without attribution:

- The response has no `sidecars` and no `generationMap`.
- The server runs core with
  [`onArtifact`](../api/to-artifacts.md#onartifact). When a file is
  complete, the run lets go of what it built for that file. Thus, the run
  uses less memory. The JSON response comes when the run ends. To get each
  file before that, see [Get each file as a stream](#get-each-file-as-a-stream).
- The response has the same file paths. If only one generator inserts into
  a file, the file has the same bytes. If more than one generator inserts
  into a file, its definitions can be in a different order. The
  [`onArtifact`](../api/to-artifacts.md#onartifact) reference also says
  what a generator can keep from an earlier subject.
- A stack that works with attribution can fail without it. The run
  fails when a generator writes to or reads from a file that the run already
  gave. This occurs if the generator inserts a projection that its entry does
  not list in `projections`. See [`onArtifact`](../api/to-artifacts.md#onartifact)
  for the other causes. The response then has a `RUN_FAILED` issue in
  `manifest.parseIssues`, and `artifacts` is `{}`. Send `attribution: true`
  to such a stack until its generators list their projections.

## Get each file as a stream

From `@skmtc/server` 0.8.0, the `/artifacts` route of a stack server can send
each file while the run makes the next ones. Send the header
`Accept: application/x-ndjson`. The response has the same content type, and
each line is one JSON object:

| `type` | Other fields | When |
| --- | --- | --- |
| `file` | `path`, `content` | One line for each file. |
| `result` | The fields of the JSON response, without `artifacts` | The last line of a run that ended. |
| `error` | `error`, `message` | The last line of a run that stopped with an error. |

- **Look for the `result` line.** The status is `200` before the run ends. If
  the stream has no `result` line, the run is not complete. Drop the files.
- **Drop the files of a run that fails.** The `result` line then has a
  `RUN_FAILED` issue in `manifest.parseIssues`.
- With `attribution: true`, or on a server with a formatter, all files come
  at the end of the run.
- If the request is not correct, the response has an error status and JSON,
  as without the header.
- An older server ignores the header and sends JSON. Read the content type of
  the response before you read its body.

## Run a stack in your own process

From 0.7.0, `@skmtc/server` exports `runArtifacts`. It does the run of
`POST /artifacts` without HTTP. Use it when your program loads the stack in
its own process. The program gives the OpenAPI document as an object, and it
can get each file when the file is complete.

```ts fragment
import { runArtifacts } from '@skmtc/server'

const files = new Map<string, string>()

const { manifest } = await runArtifacts({
  toGeneratorConfigMap,
  document,
  clientSettings: { basePath: './src' },
  onArtifact: (path, content) => {
    files.set(path, content)
  }
})

if (manifest.parseIssues.some(({ type }) => type === 'RUN_FAILED')) {
  files.clear()
}
```

| Argument | Purpose |
| --- | --- |
| `toGeneratorConfigMap` | Returns the generators by id, as for `createServer`. |
| `document` | An OpenAPI 3.0, 3.1 or 3.2 document as an object. `paths` and each kind of `components` can be objects that build an entry when it is read. |
| `clientSettings` | Optional. The settings, as in the request body. |
| `schemaSrc` | Optional. The name of the document in each sidecar. The default is `oas`. |
| `attribution` | Optional. The default is `false`, as for the route. |
| `logsPath` | Optional. The folder for the log file of the run, as for `createServer`. If the folder does not exist, the call rejects with the file error. |
| `onArtifact` | Optional. The run calls it one time with the path and the text of each file. |

The result has the `artifacts`, `manifest` and `logs` of the response. With
`attribution: true`, it also has `sidecars` and `generationMap`.

- **Drop the files of a run that fails.** A run can fail after it gave files
  to `onArtifact`. The result then has a `RUN_FAILED` issue in
  `manifest.parseIssues`, and `artifacts` is `{}`. Those files are not a
  complete result, so your program must delete them.
- With `onArtifact`, `artifacts` is `{}`. `manifest.files` has the path of
  each file.
- The run is synchronous. It does not wait for a promise, so the type of
  `onArtifact` does not accept an `async` function. If `onArtifact` throws an
  error, the run fails.
- To write files from `onArtifact`, start each write and keep its promise in
  a list. Immediately after the call, await `Promise.allSettled` with the
  list, and handle each write that failed.
- Do not give `onArtifact` with `attribution: true`. The call then rejects
  with a `TypeError`.
- If `clientSettings` has the wrong shape, the call rejects with a
  `ValiError`. It has the same issues as the `400` response of the route.
- Text and Swagger 2.0 documents fail the run. Send those to
  `POST /artifacts`, which reads and converts them.

## What gets uploaded

Walks `<project>/` and uploads every file except:

- Dotfiles (with the single exception of `.settings/`, which holds
  `skmtc.config.json`).
- Root-level derived artifacts: `server.ts`, `server.js`, `bundle.js`,
  `worker.ts`.
- Binary asset extensions: `mp4`, `png`, `jpg`, `pdf`, archives, etc.
- Paths in the project's `.skmtcignore`.

The hub treats `deno.json` as the source of truth for the stack's
generator composition and reconciles it per version: imports starting
`gen-` that resolve to a `jsr:` specifier become `imported`; the same
prefix resolving to a local path becomes `cloned`. Mixed states for the
same generator name are rejected (`422 — composition inconsistency`). The
root `deno.json` must be part of the upload.

## Network isolation

A deployed stack server accepts a `source` URL on `/artifacts`,
`/to-v3-json`, `/subjects`, `/config-schema` and `/enrichment-defaults`,
and fetches it server-side. The server rejects URLs whose
hostname is a loopback, private, link-local or `.internal`/`.local` name,
and checks every redirect hop again — but it inspects the **hostname
only**. A public name with a private DNS record still resolves and is
fetched, and the fetched body comes back to the caller as the schema.

The control that actually holds is the runtime's network isolation. On the
hub, each call to a stack server runs in a new Cloudflare Container, which
has no internet access. **Running a stack server anywhere else requires an egress
policy in front of it** — the hostname check is defense in depth, not a
substitute.

## Environment variables

| Variable | Purpose | Equivalent flag |
|---|---|---|
| `SKMTC_HUB_TOKEN` | Default PAT | `--token` |
| `SKMTC_ENV` | Default hub environment | `--env` |

CLI flags always win over env vars; env vars win over the stored
`skmtc login` credential (so CI can override a developer login).

## Exit codes

| Code | Meaning |
|---|---|
| `0` | The version is stored and deployed, with a status other than `error` |
| `1` | A failure at any stage, a deploy status of `error`, a refused deploy, or a deploy that was not confirmed |
| `2` | Missing required argument, or the `--version` version already exists (recipe error on stderr). A stored `deno.json` version is not exit 2: `deploy` picks the next patch. |

## Examples

### One-shot deploy

```bash
SKMTC_HUB_TOKEN=$PAT skmtc deploy my-api
```

### Agent / CI invocation

```bash
SKMTC_HUB_TOKEN=$PAT skmtc deploy my-api --json --no-input
```

### Deploy again after a deploy that was not confirmed

```bash
skmtc deploy my-api --existing
```

### Read the deploy status in a script

```bash
STATUS=$(SKMTC_HUB_TOKEN=$PAT skmtc deploy my-api --json | jq -r '.deploy.status')
echo "deploy: $STATUS"
```

## See also

- [promote](promote.md) — point the `production` alias at a deployed version
- [project](project.md) — create a hub project that pins a stack version
- [overview](overview.md) — shared flags and strict-mode semantics
