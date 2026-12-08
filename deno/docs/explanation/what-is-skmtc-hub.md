# What is skmtc-hub

> The hosted service behind `login`, `deploy`, `promote`, `push`, and
> `pull`: accounts own deployed stacks and the projects that run them.
> The CLI talks to it with a personal access token; projects, runs and
> each stack's `production` alias live on the hub, not in the CLI.

Several CLI commands assume a service called **skmtc-hub** without
introducing it. This page is that introduction: the nouns the hub adds
on top of a local Skmtc workspace, and which command touches which.

None of it is required for local generation. `init`, `install`,
`generate`, `clone` — the whole local loop — work with no account and
no network beyond fetching schemas and packages.

## The nouns

### Account

The owner of everything else — a **user or an org**. Hub names are
scoped the way JSR package names are: `@account/slug`, where the
account may be an org you belong to. Your PAT authenticates *you*; the
hub then authorizes you per account (org membership included).

### Stack

An **immutable, deployed version of a Skmtc project** — the project's
generator set, uploaded as source and run as a stack server. A stack's
identity is the project root `deno.json#name` (`@account/slug`);
versions are semver, and a version that is already stored is refused.
[`deploy`](../reference/cli/deploy.md) stores a new version and deploys
it in one step. Each stack has a `production` alias, which selects one
deployed version. [`promote`](../reference/cli/promote.md) moves it.

### Project (hub project)

The **running side**: a hub project binds a stack version to a
registered API schema and owns execution: deployments and runs. You
control them in the web app. Its editable config is
the same `skmtc.config.json` shape the CLI uses locally:
[`push`](../reference/cli/push.md) uploads yours,
[`pull`](../reference/cli/pull.md) fetches the project's. The link
between a local workspace and its hub project is the `project` field
in `skmtc.config.json` (`"@account/slug"` — the git-remote analog).

### Personal access token (PAT)

The hub's only programmatic credential, minted in the hub UI under
`Settings → Access tokens`. [`login`](../reference/cli/login.md)
validates it and stores it in `~/.skmtc/auth.json`; `deploy`,
`promote`, `push`, and `pull` use it from there (or take `--token` / `$SKMTC_HUB_TOKEN`
directly).

## Which command touches what

| Command | Hub noun | Direction |
| --- | --- | --- |
| [`login`](../reference/cli/login.md) | PAT | store credential locally |
| [`deploy`](../reference/cli/deploy.md) | stack | local project → new immutable version, deployed as a stack server |
| [`promote`](../reference/cli/promote.md) | stack | `production` alias → one deployed version |
| [`push`](../reference/cli/push.md) | project config | local `skmtc.config.json` → hub project |
| [`pull`](../reference/cli/pull.md) | project config | hub project → local `skmtc.config.json` |
| [`project`](../reference/cli/project.md) | project | create / remove a hub project from the local setup |
| [`api <@account/slug> publish <file>`](../reference/cli/api.md#publish-fileurl) | API revision | OpenAPI document → new revision of a hub API |
| [`api <@account/slug> publish <url>`](../reference/cli/api.md#set-the-live-source) | API source | URL → the only live source of a hub API, which the hub fetches again for changes |
| [`api <@account/slug> link`](../reference/cli/api.md#link) | link request | GitHub repository + workflow → request page for an API admin |
| [`api <@account/slug> source`](../reference/cli/api.md#show-the-live-source) | API source | hub API → the URL it fetches, last check and result (read only) |

`api publish <file>` uploads a revision, and the hub never fetches an
upload again. An API that must stay current gets a live source with
`skmtc api @account/slug publish <url>`. With `--no-refetch`, the CLI
uploads the URL once, as it uploads a file. The hub records the URL on
the API, and does not refetch it.

## The division of labor

The CLI ships bytes; the hub runs them. `deploy` stores a version and
deploys it as a stack server, so a version that cannot build fails while
you watch, not at first use. It never moves the stack's `production`
alias. `promote` moves it, and to go back, you promote the earlier
version. Hub projects pin a version, and their runs happen in the web
app. That split keeps the CLI's surface small (no run
orchestration) and keeps everything executable addressable by an
immutable stack version.

## See also

- [`deploy`](../reference/cli/deploy.md) — stack identity, versioning, and the deploy status
- [`promote`](../reference/cli/promote.md) — the status check, the scopes, and the way back
- [`push`](../reference/cli/push.md) / [`pull`](../reference/cli/pull.md) — config
  ownership in both directions
- [`login`](../reference/cli/login.md) — browser sign-in, PAT storage and `--env`
