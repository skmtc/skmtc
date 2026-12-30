# skmtc api

> Manage hub APIs: `publish <file>` adds an OpenAPI document to an API
> as a revision, and `publish <url>` makes a URL the live source of the
> API. `link` makes a link request, so that a GitHub workflow can
> publish to the API. `source` shows the live source of the API.

Each command names the API as `@account/slug` after `api`, before the
command:

```
skmtc api <@account/slug> <command> [arguments] [options]
```

For example, `skmtc api @acme/pets publish openapi.yaml`.

### Older forms

The command also accepts the API as the `--api <ref>` option, as in
`skmtc api publish openapi.yaml --api @acme/pets`. The
`skmtc/publish-action` GitHub Action and many CI workflows use this
form. `skmtc api @acme/pets source <url>` and
`skmtc api source set <url> --api @acme/pets` are older forms of
`skmtc api @acme/pets publish <url>`. They accept only an `http:` or
`https:` URL, and exit `2` for a file. The help does not show these
forms.

When you give the API after `api` and also with `--api`, the two values
must be the same. Different values exit `2` with a message that names
both.

## `publish <file|url>`

Publishes an OpenAPI document to skmtc-hub for the API
`@account/slug`. It needs no Skmtc workspace: no `.skmtc` folder, no
`skmtc.config.json` and no `deno.json`. It runs in any CI.

```
skmtc api <@account/slug> publish <file|url> [--no-refetch] [--public|--private] [--origin-url <url>] [--env <env>] [--token <pat>] [--json] [--no-input]
```

The input sets what the hub does:

| Command                          | The hub                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `publish openapi.yaml`           | Adds the file as a revision. It never fetches an upload again.               |
| `publish https://…`              | Follows the URL: it fetches it now, and then checks it again for changes. See [Set the live source](#set-the-live-source). |
| `publish https://… --no-refetch` | Adds what the URL holds now as a revision, as for a file. It records the URL on the API, and does not refetch it. |

An argument that starts with `http:` or `https:` is a URL. Any other
argument is a file.

The hub stores revisions by content. When the API already has these
bytes, the command adds no revision and reports `deduped`. A publish
does not make a version.

An uploaded revision does not change until the next publish. To make
the hub fetch the API from a URL and refresh it, give the URL without
`--no-refetch`.

### Create or add

For a file, or a URL with `--no-refetch`, the command sends the document
to the hub through an upload URL, in three requests:

1. `POST /v1/apis/publish/uploads` makes an upload: an ID and a URL.
2. The command sends the document to that URL.
3. `POST /v1/apis/publish/from-upload` publishes the upload.

The command sends the document one time. When it publishes two times, as
in the first case below, the second publish uses the same upload.

A linked repository token cannot use an upload URL. In GitHub Actions the
command sends the document in the publish request: to
`POST /v1/apis/{account}/{api}/revisions`, or with a flag to
`POST /v1/apis/publish`.

- **Without a flag**, the command publishes the upload in `revision`
  mode. The visibility of the API does not change. When the hub answers
  `404`, the command publishes the upload in `publish` mode, which makes
  the API private. The hub also answers `404` when you cannot see the
  API.
- **With `--public` or `--private`**, the command first reads the API
  with `GET /v1/apis/{account}/{api}`:
  - When the API does not exist, the command makes it in `publish` mode
    with that visibility.
  - When the API has a different visibility, the command changes it
    with `PATCH /v1/apis/{account}/{api}`, then adds the revision. The
    hub lets only the owner of the API change it. When the hub refuses
    the change, the command stops before the publish and prints the
    status. When the hub's answer gives no visibility, the command
    sends the `PATCH`.
  - When the API has the same visibility, the command adds the revision.

The output names an API that the command made, and its visibility, so
a typo in the slug shows:

```
Published @acme/pets revision 1a2b3c4d5e6f
  created API @acme/pets (private)
```

A change of visibility prints `made private (was public)`. The JSON
output has it in `visibility`: `{ "type": "created", "to": "private" }`
or `{ "type": "changed", "from": "public", "to": "private" }`.

`--visibility public|private` is a hidden older form of `--public` and
`--private`, for `skmtc/publish-action` and older scripts. Two flags
that name different visibilities exit `2`.

For a URL without `--no-refetch`, see
[Set the live source](#set-the-live-source).

### Arguments

|                    |                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------- |
| `<@account/slug>`  | The hub API. Required.                                                                   |
| `<file\|url>`      | The OpenAPI document, JSON or YAML: a file relative to the current folder, or an `http:` or `https:` URL. |

### Options

| Option                  | Meaning                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `--no-refetch`          | With a URL: the command downloads the URL and uploads the bytes, as for a file, with the URL as `--origin-url` and `originRefetch=false`. The hub records the URL on the API, and does not refetch it. When the API already follows this URL, the hub stops refetching it. With a file, the command exits `2`: the hub never fetches an upload again. |
| `--public`              | Makes a missing API public, or changes the API to public before the publish.                                                                                                         |
| `--private`             | Makes a missing API private, or changes the API to private before the publish. Without a flag, a missing API is private too.                                                         |
| `--origin-url <url>`    | For a file: the URL where these bytes are available. The command sends it with the publish, in both modes. In `revision` mode the hub records it as the revision source. In `publish` mode the hub records it once the hub accepts it. It needs `--token`, `$SKMTC_HUB_TOKEN` or `skmtc login`, not a linked repository token. With a URL, the command exits `2`: the URL is the origin. |
| `--token <pat>`         | A personal access token. Without it, the command uses `$SKMTC_HUB_TOKEN`, then the token from `skmtc login`, then, in GitHub Actions, a linked repository token. See [Sign in from GitHub Actions](#sign-in-from-github-actions). |
| `--env <env>`           | As for [`pull`](pull.md).                                                                                                                                                            |

### The target hub

A stored login from `skmtc login` sets the environment of the publish,
unless you set `--env` or `$SKMTC_ENV`. Thus a stored `local` or
`staging` login sends a publish without `--env` to that environment,
not to production. Run [`skmtc whoami`](whoami.md) before the publish
to see the environment and the origin.

The command names the API origin and the environment on each result.
The text output has the line `hub: <origin> (<env>)`, and the JSON
output has `origin` and `env`, also for a failure.

The command exits `2` when you give no `<file|url>`, no API, or an API
that is not `@account/slug`. It also exits `2` for `--no-refetch` with
a file, and for `--origin-url` with a URL. Then it reads `<file>`, or downloads the
URL with `--no-refetch`. An unreadable file fails with
`file-unreadable`, and a URL that does not download fails with
`url-unreadable`, before any sign-in request. Only then does it look
for a token, and it exits `2` when there is none. In GitHub Actions,
"no token" also means a job without `id-token: write`.

### Sign in from GitHub Actions

In GitHub Actions, the command needs no stored token. When `--token`,
`$SKMTC_HUB_TOKEN` and `skmtc login` give no token, the command:

1. Gets an OIDC token for the job from GitHub. Its audience is the hub
   API URL, for example `https://api.skmtc.dev`.
2. Sends the OIDC token to the hub. The hub gives a linked repository
   token for this API only. The token expires after 15 minutes.
3. Publishes with the linked repository token.

The command does these steps only when `GITHUB_ACTIONS` is `true`. A
token that you give always wins, and then the command does not get an
OIDC token.

Before the first run:

- An admin of the API links the repository on skmtc.dev. The link names
  the workflow file, and an environment if you set one. The first run of
  the workflow confirms the link. A repository that you rename before
  that run does not match.
- The API must exist. A linked repository token never makes an API, so
  the first publish needs `skmtc login` or a PAT. A linked repository
  token cannot read or change the visibility. With `--public` or
  `--private`, the command sends the document to `POST /v1/apis/publish`.
  A flag that matches the API publishes. A flag that differs fails with
  `conflict`, from the hub's `409`.
- A linked repository token cannot add a source. With `--origin-url`,
  or a URL with `--no-refetch`, the command fails with `bad-request`
  before it gets an OIDC token. A URL without `--no-refetch` needs
  `skmtc login` or a PAT, and the command does not get an OIDC token
  for it.
- The job needs the `id-token: write` permission:

```yaml
permissions:
  contents: read
  id-token: write
```

GitHub gives no OIDC token to a job without this permission, or to a
pull request from a fork. Then the command exits `2` and names the
permission. For more about the OIDC token, see
[OpenID Connect](https://docs.github.com/en/actions/reference/security/oidc)
in the GitHub docs.

The command never prints the OIDC token or the linked repository token.

### JSON output

```jsonc
{
  "type": "published",
  "api": { "account": "acme", "slug": "pets" },
  "revision": "1a2b3c4d5e6f",
  "url": "https://skmtc.dev/…",
  "deduped": false,
  "created": true,
  "origin": "https://api.skmtc.dev",
  "env": "production"
}
```

`created` is `true` when this publish made the API. A failure exits `1`:

```jsonc
{
  "type": "failed",
  "code": "not-found",
  "status": 404,
  "message": "API @acme/pets not found, or you cannot see it. …",
  "requestId": "…",
  "details": [{ "field": "…", "message": "…" }],
  "origin": "https://api.skmtc.dev",
  "env": "production"
}
```

| `code`             | Cause                                                                     |
| ------------------ | ------------------------------------------------------------------------- |
| `file-unreadable`  | The command cannot read `<file>`.                                         |
| `url-unreadable`   | With `--no-refetch`: the URL did not download. `status` is the status of the answer, when there was one. The message names the URL. |
| `bad-request`      | 400: an empty or too-large document, or a slug that is not canonical. Also `--origin-url` with a linked repository token, with no `status`: the command refuses it before any request. |
| `unauthorized`     | 401: the hub refused the token. Run `skmtc login` again.                 |
| `forbidden`        | 403: the token has no `publish:schemas` scope or no write access. With `--public` or `--private`, also a change of visibility by a token that is not the owner's. |
| `unprocessable`    | 422 to the `PATCH`: the hub refused the change of visibility. A translation has the visibility of its API. |
| `not-found`        | 404: the API does not exist, or you cannot see it.                       |
| `conflict`         | 409 to the upload: another API has these bytes, or another request made the API with a different visibility after the command found it missing. Also, with no `status`: the URL of a missing API already belongs to another API. The message names that API, and says when the hub added a revision to it. |
| `invalid-document` | 422: the document is not a valid OpenAPI document.                       |
| `network`          | The command cannot reach the hub.                                         |
| `hub-error`        | Another answer from the hub.                                              |
| `oidc-token`       | GitHub gave no OIDC token: an error, an answer with no token, no connection, or no answer in time. |
| `oidc-exchange`    | The hub gave no linked repository token for the OIDC token. A `403` means that no linked repository matches this workflow run, or that the API does not exist. |

A request with no answer in time ends as `network`, or as `oidc-token`
for the request to GitHub. GitHub and the exchange have 20 seconds each.
The two requests that send the document have 120 seconds together, and
each publish has 120 seconds.

`status` is there when the hub answered. It is not there for
`oidc-token`, because the hub did not answer. `requestId` and `details`
are there when the hub's answer carried them. `origin` and `env` are
always there.

## `link`

Makes a link request on skmtc-hub for the API `@account/slug`, then
opens the request page in the browser. On the page, an admin of the API
checks the values and selects **Link repository**. Then the workflow can
publish with a linked repository token. See
[Sign in from GitHub Actions](#sign-in-from-github-actions).

```
skmtc api <@account/slug> link [--repo <owner>/<repo>] [--workflow <path>] [--environment <name>] [--no-open] [--env <env>] [--token <pat>] [--json] [--no-input]
```

Run the command in the folder of the repository. It finds the values
for the request:

- **The repository** comes from `git remote get-url origin`. The
  command accepts only a GitHub URL: `https://github.com/<owner>/<repo>`,
  `git@github.com:<owner>/<repo>` or `ssh://git@github.com/<owner>/<repo>`,
  with or without `.git`. `--repo` sets a different repository.
- **The workflow** is the one file in `.github/workflows/` that uses
  `skmtc/publish-action` or runs `skmtc api <@account/slug> publish`
  (or `skmtc api publish` with `--api`). `--workflow` sets a different
  file.
- **The environment** is the value of `--environment`. Without it, the
  link accepts a job in any environment.

The request expires after 15 minutes. An API can have 10 open requests.

### Options

| Option                 | Meaning                                                                                                        |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| `--repo <owner/repo>`  | The GitHub repository. Without it, the command uses the `origin` remote.                                       |
| `--workflow <path>`    | The workflow file, for example `.github/workflows/publish.yml`. It must be a `.yml` or `.yaml` file in `.github/workflows/`. |
| `--environment <name>` | The GitHub environment of the workflow job. The hub trims it and makes it lowercase.                           |
| `--no-open`            | Do not open the browser. The command prints the page.                                                          |
| `--token <pat>`        | A personal access token. Without it, the command uses `$SKMTC_HUB_TOKEN`, then the token from `skmtc login`.   |
| `--env <env>`          | As for [`pull`](pull.md).                                                                                      |

The command exits `2` when:

- you give no API, or an API that is not `@account/slug`;
- there is no `origin` remote, or the remote is not on GitHub;
- no workflow publishes, or two or more workflows publish;
- `--repo` or `--workflow` is not a value that the hub accepts;
- there is no token.

The message names the option that solves the problem. The command
reads git and the workflows before it looks for a token, so it sends
no request in these cases. A linked repository token cannot make a
link request, so the command does not get an OIDC token in GitHub
Actions.

The command opens the browser through `sh`, with `open` on macOS and
`xdg-open` on Linux. It does not open the browser on Windows, with
`--no-open`, or when `GITHUB_ACTIONS` or `CI` is `true`. It opens only
a page on the site of the hub environment. An agent gives `--no-open`.

### JSON output

```jsonc
{
  "type": "requested",
  "api": { "account": "acme", "slug": "pets" },
  "repository": "acme/pets",
  "workflow": ".github/workflows/publish.yml",
  "environment": null,
  "id": "…",
  "url": "https://skmtc.dev/acme/apis/pets/settings?linkRequest=…",
  "expiresAt": "2026-10-30T12:15:00.000Z",
  "origin": "https://api.skmtc.dev",
  "opened": false
}
```

`environment` is `null` when you give no `--environment`. `opened` is
`true` when the command opened the browser. A failure exits `1`, with
the same shape as for `api publish`, but with no `origin` or `env`:

| `code`         | Cause                                                                           |
| -------------- | ------------------------------------------------------------------------------- |
| `bad-request`  | 400: the hub refused a value. `details` names it.                               |
| `unauthorized` | 401: the hub refused the token. Run `skmtc login` again.                        |
| `forbidden`    | 403: you are not an admin of the API.                                           |
| `not-found`    | 404: the API does not exist, or you cannot see it.                              |
| `rate-limited` | 429: the API has 10 open requests. Wait 15 minutes, or decline one on the settings page. |
| `network`      | The command cannot reach the hub, or the hub did not answer in 20 seconds.      |
| `hub-error`    | Another answer from the hub.                                                    |

## `source`

Shows the live source of the API `@account/slug`. To set the live
source, use [`publish <url>`](#set-the-live-source).

```
skmtc api <@account/slug> source [--env <env>] [--token <pat>] [--json] [--no-input]
```

### Arguments

|                   |                         |
| ----------------- | ----------------------- |
| `<@account/slug>` | The hub API. Required.  |

### Options

| Option          | Meaning                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| `--token <pat>` | A personal access token. Without it, the command uses `$SKMTC_HUB_TOKEN`, then the token from `skmtc login`. Without these, the command uses no token. |
| `--env <env>`   | As for [`pull`](pull.md).                                                                                    |

### Show the live source

`skmtc api @acme/pets source` shows the URL that the hub fetches, when
the hub last checked it, and the result. The command changes nothing.

The live source is the source of the API that is primary, has refetch
on and has a URL. An API has one live source or none. An API that has
only uploads from `api publish` has none. Then the command prints the
command that sets one, and exits `0`:

```
@acme/pets has no live source. Set one with:
  skmtc api @acme/pets publish <url>
```

The command reads `GET /v1/apis/{account}/{api}`. It sends a token
when it finds one (`--token`, `$SKMTC_HUB_TOKEN` or `skmtc login`). Each
API needs a token with the `read:catalog` scope, a public API too: the
hub answers a read with no token with `401`. A private API also needs
reader access to the account.

The command exits `2` when you give no API, or an API that is not
`@account/slug`.

#### JSON output

```jsonc
{
  "type": "source",
  "api": { "account": "acme", "slug": "pets" },
  "source": {
    "url": "https://petstore.example.com/openapi.json",
    "lastCheckedAt": "2026-12-07T10:00:00.000Z",
    "lastStatus": "unchanged",
    "lastError": null
  },
  "origin": "https://api.skmtc.dev"
}
```

`source` is `null` when the API has no live source. `lastStatus` is
`updated`, `unchanged` or `error`, and `lastError` is the error of the
last fetch. `lastCheckedAt`, `lastStatus` and `lastError` are `null`
when the hub has no value. A failure exits `1`, with the codes of a
failure to [set the live source](#set-the-live-source), but with no
`origin` or `env`.

## Set the live source

`skmtc api @acme/pets publish <url>` makes `<url>` the live source of
the API. The hub fetches the URL before it answers, and then checks it
again for changes. The options are the options of
[`publish`](#publish-fileurl). With `--no-refetch`, the command uploads
the URL as a revision and does not set the live source. The hub records
the URL on the API, and does not refetch it.

The command calls `POST /v1/apis/{account}/{api}/sources` with the
body `{ "url": "<url>", "refetchEnabled": true }`. The hub makes the
URL the only live source of the API, so the command replaces an earlier
live source. The revisions of the earlier source stay. There is no command
to remove a source: an API follows one URL.

- **Without a flag**, the command sets the source, and the visibility of
  the API does not change. When the hub answers `404`, the command makes
  the API private from the URL.
- **With `--public` or `--private`**, the command first reads the API
  with `GET /v1/apis/{account}/{api}`:
  - When the API does not exist, the command makes the API from the URL
    with that visibility.
  - When the API has a different visibility, the command changes it
    with `PATCH /v1/apis/{account}/{api}`, then sets the source. When
    the hub refuses the change, the command sets no source.
  - When the API has the same visibility, the command sets the source.

To make the API, the command calls `POST /v1/apis/import` with the body
`{ "url": "<url>", "owner": "<account>", "slug": "<slug>", "visibility": "<v>" }`.
The output is then the output of a [publish](#json-output):
`"type": "published"` and `"created": true`. The hidden forms
`source <url>` and `source set <url>` obey the same rules without a
flag.

When the URL already belongs to another API, the hub does not make the
API that you named. It answers for the other API, and can add a revision
to it. The command then exits `1` with `conflict` and names that API.

The command prints the live source from the hub's answer. The hub can
store a normalized URL, which is different from `<url>`. When the
first fetch fails, the hub keeps the source all the same: the command
prints the error and exits `0`. When the source in the answer is not
the live source, the command exits `1` with `not-live`.

```
@acme/pets now follows https://petstore.example.com/openapi.json
  first fetch: 2026-12-07T10:00:00.000Z (updated)
```

The token needs the `write:catalog` scope and writer access to the
account. A linked repository token cannot set a source or make an API
from a URL. Thus the command does not get an OIDC token for a URL.

The command exits `2` when you give no API, an API that is not
`@account/slug`, or when there is no token. It then sends no request.

### JSON output of a live source

```jsonc
{
  "type": "set",
  "api": { "account": "acme", "slug": "pets" },
  "source": {
    "url": "https://petstore.example.com/openapi.json",
    "lastCheckedAt": "2026-12-07T10:00:00.000Z",
    "lastStatus": "error",
    "lastError": "…"
  },
  "origin": "https://api.skmtc.dev",
  "env": "production"
}
```

`source` has the fields of the output when you
[show the live source](#show-the-live-source). A failure exits `1`:

```jsonc
{
  "type": "failed",
  "code": "forbidden",
  "status": 403,
  "message": "Forbidden. The token needs the write:catalog scope and writer access to @acme.",
  "requestId": "…",
  "details": [{ "field": "authz", "message": "scope:write:catalog" }],
  "origin": "https://api.skmtc.dev",
  "env": "production"
}
```

The text output prints each detail on a line of its own. For a `403`,
the `authz` detail names what the token does not have:
`scope:write:catalog` or `relation:writer`.

| `code`          | Cause                                                                             |
| --------------- | --------------------------------------------------------------------------------- |
| `bad-request`   | 400: the hub refused a value. `details` names it.                                 |
| `unauthorized`  | 401: the hub refused the token. Run `skmtc login` again.                          |
| `forbidden`     | 403: the token has no `write:catalog` scope or no writer access (`read:catalog` and reader to show the source). |
| `not-found`     | 404: the API does not exist, or you cannot see it.                                |
| `unprocessable` | 422: the hub refused the URL. `message` gives the reason.                         |
| `not-live`      | 200: the hub added the source, but the source in its answer is not the live source. A hub that does not replace an earlier live source gives this answer. Run `skmtc api @account/slug source` to see the live source. |
| `network`       | The command cannot reach the hub, or the hub did not answer in time: 120 seconds to set a source, 20 seconds to show it. |
| `hub-error`     | Another answer from the hub.                                                      |

## See also

- [`project`](project.md): make a hub project from the local setup
- [`login`](login.md): sign in, so that the command has a token
- [`whoami`](whoami.md): the account, environment and origin of the token
- [overview](overview.md): shared flags and exit codes
