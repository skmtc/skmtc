# skmtc promote

> Point a stack's `production` alias at the stack server of one deployed
> version.

[`skmtc deploy`](deploy.md) stores a version and deploys it, but it never
moves the `production` alias. `skmtc promote` moves it. Each call to the
stack's `production` server then goes to the version that you promoted.

To go back, promote the earlier version. The output does not name that
version, so write it down before you promote.

The stack comes from the project root `deno.json#name` (`@account/slug`),
as in `deploy`.

## Synopsis

```
skmtc promote <project> --version <semver> [--token <pat>] [--env <env>] [--json] [--no-input]
```

## Arguments

### `<project>`

The local project name under `.skmtc/<project>/`. Required.

## Options

### `--version <semver>`

The version to promote. Required. There is no default: `promote` does not
use `deno.json#version`, because `deploy` can deploy a different version.
Without `--version`, the command prints the usage line and exits 2 before
any network call. A value that is not a semver version, such as
`production`, fails at stage `version`.

### `--token <pat>`

Personal access token. Resolution order:

1. `--token` flag
2. `$SKMTC_HUB_TOKEN`
3. The token stored by [`skmtc login`](login.md) (`~/.skmtc/auth.json`)

`promote` uses two scopes and two roles:

| Step | Scope | Role on the stack |
|---|---|---|
| Read the stack server | `read:catalog` (`write:catalog` includes it) | `reader` |
| Promote it | `write:releases` | `writer` |

`write:releases` does not include `read:catalog`. Thus, a token that can
deploy cannot always promote. A browser sign-in with `skmtc login` asks for
`write:catalog` and `write:releases`.

### `--env <env>`

The hub environment: `production`, `staging` or `local`. This is not the
`production` alias. The default is the same as for
[`deploy`](deploy.md#--env-env). The commands that the messages suggest
keep this run's `--env`.

### `--no-input` / `--json`

See the [overview](overview.md#shared-flags).

## What promote does

1. It checks `--version` and reads the stack from `deno.json#name`. These
   checks come before any request to the stack's routes.
2. It reads the stack server:
   `GET /v1/stacks/{account}/{stack}/servers/{version}` (20 s timeout).
   Only a server with the status `active` goes on to step 3. For
   `deploying`, `idle`, `paused` or `error`, the command gives the status
   and its reason, and promotes nothing.
3. It promotes the stack server:
   `POST /v1/stacks/{account}/{stack}/servers/{version}/promote`, with no
   body (20 s timeout). The hub answers with the stack server. The command
   sends this request one time, also when the hub answers with a redirect.

The hub does not check the status when it promotes, and the status can
change between steps 2 and 3. So the command also checks the status in the
reply of step 3. If it is not `active`, the promotion happened, but the
result is `promoted-not-active` and the exit code is 1.

The command does not ask for confirmation, also in interactive mode.

In interactive mode, Ctrl-C cancels the command, and the result goes to
stderr. Before the command sends the promotion, a cancel promotes
nothing. After that, the hub can still complete the promotion. If its
answer did not arrive before the cancel, the result is
`promotion not confirmed`.

## When a promotion does not succeed

| What happened | Result | Promoted? |
|---|---|---|
| The read answers `401` or `403` | Stage `server`. The message names `read:catalog` and the `reader` role. | No |
| The read answers `404` | Stage `server`. The version has no stack server. The message gives `skmtc deploy <project> --version <semver> --existing`. | No |
| The read fails in another way, or gets no answer in 20 s | Stage `server`. | No |
| The server is not `active` before the promotion | Stage `server`, with the status and its reason. | No |
| The promotion answers `401` or `403` | Stage `promote`. The message names `write:releases` and the `writer` role. | No |
| The promotion answers `404` or `409` | Stage `promote`, with the hub's reason. | No |
| Ctrl-C in interactive mode, before the promotion is sent | Stage `server` | No |
| The promotion gets no answer in 20 s, gets Ctrl-C before its answer, has a network error, or gets a reply that is not a refusal above and not a stack server | Stage `promote`, `promotion not confirmed`. | Maybe |
| The reply says that the server is not `active` | `promoted-not-active`, with the status. | Yes |

For an error reply, the message has the hub's own message and the request
id, when the hub gives them.

"No" is about this run. It does not say which version is `production`.

### A promotion that is not confirmed

The hub may have moved the alias. It is safe to run the same command again,
because it promotes the same version. But if somebody promoted another
version in the meantime, the new run also undoes that promotion.

## JSON output

### Promoted

```jsonc
{
  // "promoted-not-active": the version is `production`, but the hub
  // answered that its stack server is not active (exit 1).
  "type": "promoted",
  "projectName": "my-api",
  "stack": { "account": "ada", "slug": "my-api" },
  "version": "3.0.1",
  // The stack server in the reply to the promotion.
  "server": {
    "status": "active",
    "statusReason": null,
    // Always empty: a stack server has no direct URL.
    "endpointUrl": "",
    "url": "https://api.skmtc.dev/v1/stacks/ada/my-api/servers/3.0.1"
  }
}
```

`promoted-not-active` has the same fields. Its `server.status` is
`deploying`, `idle`, `paused` or `error`.

### Failure

```jsonc
{
  "type": "failed",
  "projectName": "my-api",
  "stage": "server",
  "reason": "The stack server of version 3.0.1 is `paused`, not `active`. Reason: the hub gave no reason. This run promoted nothing."
}
```

| Stage | Where the failure happened |
|---|---|
| `version` | `--version` is not a semver version. Nothing was promoted. |
| `identity` | `deno.json#name` is missing or not a scoped `@account/slug`. Nothing was promoted. |
| `server` | The stack server cannot be read, does not exist, or is not `active`, or Ctrl-C canceled the command before it sent the promotion (interactive mode only, so not in JSON). Nothing was promoted. |
| `promote` | The hub refused the promotion, or the promotion is not confirmed. Read `reason`: after a promotion that is not confirmed, the alias may have moved. |

If there is no `--version` or no token, the command prints a recipe error
on stderr and no JSON, and exits 2.

## Text-mode output

```
Promoted ada/my-api@3.0.1: it is now `production`
  status: active
  url: https://api.skmtc.dev/v1/stacks/ada/my-api/servers/3.0.1
To go back, promote the earlier version: `skmtc promote my-api --version <earlier version>`
```

A failure goes to stderr:

```
Promote failed for "my-api" at server:
  The stack server of version 3.0.1 is `paused`, not `active`. Reason: the hub gave no reason. This run promoted nothing.
```

## Exit codes

| Code | Meaning |
|---|---|
| `0` | The version is `production`, and its stack server is `active` |
| `1` | A failure at any stage, or `promoted-not-active` |
| `2` | No `<project>`, no `--version` or no token |

## Examples

### Deploy a version, then promote it

```bash
skmtc deploy my-api --version 3.0.1
skmtc promote my-api --version 3.0.1
```

### Go back to the earlier version

```bash
skmtc promote my-api --version 3.0.0
```

## See also

- [deploy](deploy.md) — store a stack version and deploy it
- [login](login.md) — sign in, and how the CLI finds the token
- [overview](overview.md) — shared flags and strict-mode semantics
