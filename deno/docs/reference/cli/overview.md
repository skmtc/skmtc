# CLI overview

> The `skmtc` CLI's command surface, conventions, and shared flags. Quick
> navigation to every command, plus the conventions every command obeys.

The CLI is the orchestration layer around the [engine](../api/to-artifacts.md).
It bootstraps projects, manages generator installation, runs the worker, and
reports diagnostics. Every command writes structured JSON output behind `--json`
so agents can consume it programmatically.

## Synopsis

```
skmtc <command> [args...] [--json] [--no-input]
skmtc -v | --version
```

Install the CLI with `curl -fsSL https://skmtc.dev/install | sh` (bootstraps Deno
if needed), or on Windows with `irm https://skmtc.dev/install.ps1 | iex` in
PowerShell. Then invoke it as `skmtc` from any shell. The entry point is
`skmtc/deno/cli/mod.ts`. The top-level `-v` / `--version` flag prints the CLI
version and exits.

## Command list

### Project lifecycle

| Command   | Purpose                                         | Reference             |
| --------- | ----------------------------------------------- | --------------------- |
| `init`    | Initialize a new Skmtc workspace                | [init](init.md)       |
| `create`  | Scaffold a new local generator from scratch     | [create](create.md)   |
| `clone`   | Fork an existing JSR generator into the project | [clone](clone.md)     |
| `install` | Add a JSR-hosted generator to the project       | [install](install.md) |
| `list`    | Show installed generators in a project          | [list](list.md)       |
| `remove`  | Remove a generator from a project               | [remove](remove.md)   |

### Generation

| Command    | Purpose                                                             | Reference               |
| ---------- | ------------------------------------------------------------------- | ----------------------- |
| `generate` | Run the engine end-to-end on a project's spec                       | [generate](generate.md) |
| `bundle`   | Rebuild the project's `bundle.js` (worker payload)                  | [bundle](bundle.md)     |
| `clean`    | Delete a project's generated files + manifest, pruning emptied dirs | [clean](clean.md)       |
| `dev`      | Watch mode for iterative generator development                      | [dev](dev.md)           |
| `describe` | Report a project's preview metadata (supported subjects, enrichment descriptors) by running its bundle read-only | [describe](describe.md) |

### OpenAPI documents

| Command | Purpose                                                                                              | Reference       |
| ------- | ---------------------------------------------------------------------------------------------------- | --------------- |
| `lint`  | Check OpenAPI documents with Spectral's `spectral:oas` rules; a drop-in for `spectral lint` (read-only) | [lint](lint.md) |
| `overlay` | Apply OpenAPI Overlay documents to an OpenAPI document and print the result (read-only) | [overlay](overlay.md) |
| `convert` | Convert an OpenAPI document to another version of OpenAPI: 2.0, 3.0, 3.1 or 3.2 (read-only) | [convert](convert.md) |

### Ejected files

| Command  | Purpose                                                                                        | Reference           |
| -------- | ---------------------------------------------------------------------------------------------- | ------------------- |
| `status` | Classify generated files against the lock: clean / manually edited / missing / orphaned (read-only) | [status](status.md) |
| `eject`  | Take ownership of a generated file — renamed off the generated suffix, never overwritten again | [eject](eject.md)   |
| `adopt`  | Return an ejected file to generation                                                           | [adopt](adopt.md)   |

### Maintenance

| Command            | Purpose                                                                     | Reference             |
| ------------------ | --------------------------------------------------------------------------- | --------------------- |
| `migrate config`   | Rename `client.json` to `skmtc.config.json` and move `settings.system` to `settings.parse` (idempotent) | [migrate](migrate.md) |
| `migrate variants` | One-shot migration of `skmtc.config.json` to the variant-aware shape (idempotent) | [migrate](migrate.md) |

### Hub

| Command   | Purpose                                                                                           | Reference             |
| --------- | ------------------------------------------------------------------------------------------------- | --------------------- |
| `deploy`  | Store a new immutable stack version on skmtc-hub and deploy it; reports the server status         | [deploy](deploy.md)   |
| `promote` | Point a stack's `production` alias at a deployed version; `--version` is required                 | [promote](promote.md) |
| `publish` | The old name of `deploy`, kept for one release; prints a notice on stderr, then runs `deploy`     | [publish](publish.md) |
| `push`    | Push a project's `skmtc.config.json` (config + enrichments) to its hub project                          | [push](push.md)       |
| `pull`    | Pull a project's config (enrichments, filters and parse settings) from its hub project into the local `skmtc.config.json` | [pull](pull.md)       |
| `project` | Manage a hub project built from the local setup: `create` a new project, `rm` it                  | [project](project.md) |
| `api`     | `api publish`: add an OpenAPI document to a hub API as a revision (no workspace needed); `api link`: make a link request for a GitHub repository | [api](api.md)         |
| `login`   | Validate + store a hub PAT (paste-a-PAT; becomes deploy's default credential)                     | [login](login.md)     |
| `logout`  | Delete the stored hub credential (idempotent)                                                     | [logout](logout.md)   |
| `whoami`  | Show the hub account, environment and origin that hub commands use, and the token's source        | [whoami](whoami.md)   |
| `feedback` | Send a problem or a feature request to the Skmtc team; prints the feedback id and GitHub issue URL | [feedback](feedback.md) |

### Diagnostics

| Command         | Purpose                                             | Reference                         |
| --------------- | --------------------------------------------------- | --------------------------------- |
| `doctor`        | Diagnose project setup issues                       | [doctor](doctor.md)               |
| `agent-context` | Print the projects, the commands and the guide topics for an agent | [agent-context](agent-context.md) |
| `guide`         | Print a topic of the guide that the CLI carries     | [guide](guide.md)                 |

## Shared flags

### `--no-input`

Disables interactive prompts. Commands that prompt for missing arguments (e.g.,
"which project?", "which generator?") will exit with code 2 instead.

Use in scripts, CI, and agent workflows where TTY-style interaction isn't
possible or desirable.

### `--json`

Writes structured JSON to stdout instead of human-readable text.

**Implies `--no-input`** — JSON output is incompatible with interactive
prompting (a prompt would corrupt the JSON stream).

The exact JSON shape is documented per-command. Common fields across commands:

```jsonc
{
  "command": "install",
  "projectName": "my-api",
  // ... command-specific fields
  "verifyWith": "cat .skmtc/my-api/deno.json"
}
```

Many commands include a `verifyWith` field — a follow-up shell command an agent
can run to confirm the operation landed. This is a key affordance for agentic
workflows where the CLI is one tool among many.

When a project uses a deprecated config name, the deprecation warning
stays off stdout. The JSON result then has a `deprecations` array.
Each entry has `kind` (`configFile` or `settingsKey`), `old`, `new`,
and `fix`. A project that has both files also gets an entry of kind
`ignoredConfigFile`: skmtc reads `skmtc.config.json` and ignores
`client.json`. Its `fix` is the command that deletes `client.json`:

```jsonc
"deprecations": [
  { "kind": "settingsKey", "old": "settings.system", "new": "settings.parse", "fix": "skmtc migrate config my-api" }
]
```

## Strict mode

When `--no-input` (or `--json`) is set, the CLI runs in **strict mode**:

- Required arguments not provided on the command line cause exit code 2 (rather
  than prompting)
- No interactive disambiguation (e.g., "we found multiple matches, pick one")
- Errors are reported as structured JSON when `--json` is set

This makes the CLI's behavior fully deterministic and scriptable.

In interactive mode, a command that reads a project with a deprecated
config name offers the migration before it does its work. It asks one
question in each run that names all the projects on old names, for example
`my-api uses client.json, which is deprecated. Migrate to skmtc.config.json now? (Y/n)`.
Yes runs `skmtc migrate config <project>` for each of them, and the command continues
on the migrated config. No continues with the old names. Strict mode
never asks. See [migrate](migrate.md#skmtc-migrate-config).

## Exit codes

The CLI uses a consistent exit-code convention across commands:

| Code | Meaning                                               |
| ---- | ----------------------------------------------------- |
| `0`  | Success                                               |
| `1`  | Operational failure (network, filesystem, validation) |
| `2`  | Invalid invocation (missing args, unknown flags)      |

`doctor` collapses "internal failure" and "a check ran at error severity" onto
exit `1` — it does not use a distinct exit code for diagnostics failures.

Per-command pages document which codes apply.

## Project layout assumed by the CLI

```
workspace-root/
├── deno.json                          # workspace deno.json
├── .skmtc/
│   └── <project>/
│       ├── deno.json                  # per-project generator imports
│       ├── .settings/
│       │   ├── skmtc.config.json            # per-project settings (source, basePath, enrichments)
│       │   └── manifest.json          # last-run manifest (written by generate)
│       ├── bundle.js                  # generated worker payload
│       └── <generator>/               # cloned or created generator source
│           ├── deno.json
│           ├── mod.ts
│           └── src/
└── (your application code)
```

The `.skmtc/` directory is the CLI's working area. Each subdirectory is a
separate "project" — a logical bundle of generators applied to one spec. Most
workspaces have one project; multi-project workspaces exist when one repo
produces multiple sets of artifacts.

## Configuration files

The CLI reads (and sometimes writes) these files:

| File                                       | Purpose                                                         |
| ------------------------------------------ | --------------------------------------------------------------- |
| `deno.json` (workspace root)               | Workspace-level configuration                                   |
| `.skmtc/<project>/deno.json`               | Per-project generator imports                                   |
| `.skmtc/<project>/.settings/skmtc.config.json`   | Per-project generation settings (source, basePath, enrichments) |
| `.skmtc/<project>/.settings/manifest.json` | Last-run manifest                                               |
| `<generator>/deno.json`                    | Per-generator package metadata                                  |

See
[reference/settings/client-json-schema.md](../settings/client-json-schema.md)
for the `skmtc.config.json` schema.

`client.json` is the old, deprecated name of `skmtc.config.json`, and
`settings.system` is the old name of `settings.parse`. The CLI still
reads the old names. Each run that reads an old name prints one
deprecation warning on stderr. The warning names the old name, the
new name, and the fix: `skmtc migrate config <project>`.

## Command conventions

### Project argument

Most commands take `[project]` as an optional positional argument. Resolution
order:

1. Explicit `[project]` argument
2. Single-project workspace: the project name is inferred
3. Interactive prompt (only if not in strict mode)
4. Strict mode without arg → exit code 2

### Generator argument

Generator specifiers can be:

- Bare package names: `@skmtc/gen-zod`
- With semver: `@skmtc/gen-zod@^0.0.55`
- Full JSR specifiers: `jsr:@skmtc/gen-zod@^0.0.55`

The CLI normalizes all three forms.

## Output style

### Human mode (no `--json`)

- Colored output to stdout/stderr
- Progress indicators for long-running operations
- Tables for tabular data (e.g., `skmtc list`)

### JSON mode (`--json`)

- Single JSON object to stdout
- Errors go to stderr (also as JSON when `--json` is set)
- No progress indicators

## See also

  covering the common workflows
- [Reference: skmtc.config.json schema](../settings/client-json-schema.md) — the
  per-project settings file
- [The three phases concept](../../concepts/the-three-phases.md) — what
  `generate` orchestrates
- [Clone vs install concept](../../concepts/clone-vs-install.md) — when to use
  `clone` vs `install` vs `create`
