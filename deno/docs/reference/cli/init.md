# skmtc init

> Create a new Skmtc project workspace.

Creates `.skmtc/<projectName>/` with `deno.json` and
`.settings/skmtc.config.json`. Idempotent — re-running on an existing
project is a no-op (returns `type: "existed"` in JSON mode).

## Synopsis

```
skmtc init [projectName] [basePath] [--json] [--no-input]
```

## Arguments

### `[projectName]`

The project name — becomes the subdirectory under
`<root>/.skmtc/`. Required in strict mode.

Convention: lowercase kebab-case (`my-api`, `mobile-app`,
`billing-api`). The CLI accepts other casings but kebab-case is
established practice.

### `[basePath]`

The `basePath` for generated output. Two-role value:

- The on-disk root for generated files (relative to the Skmtc root)
- The `@` alias root in the consuming app's bundler resolver

**Must be relative, with no `..` segment.** An absolute path, or a path
with a `..` segment (`../shared/src`), is rejected with exit 2 and a
recipe error, as the settings schema rejects it. `init` does not create the directory at `basePath` —
it just records the value; the directory is created lazily by the
first `generate` run.

In strict mode you can leave `basePath` out when a file of the app
states the `@/` alias. `init` then uses the folder that the alias
points to. See [The `@/` alias](#the--alias). With no such file, you
must give `basePath`.

## Options

### `--no-input`

Disable interactive prompts. Required in non-TTY environments.

### `--json`

Write JSON output to stdout. Implies `--no-input`.

## Behavior

### The Skmtc root

`init` creates the project in the
[Skmtc root](../../concepts/projects-and-workspaces.md#the-skmtc-root).
The root is the nearest folder that has a `.skmtc/`, from the current
folder up. `init` looks only at folders below your home folder. When no
folder has a `.skmtc/`, the root is the current folder.

The result names the root. When the root is a folder above, the text
output has a `Warning:` line, also for a project that already exists.
`basePath` is then relative to that root, not to the current folder. For
a root in the current folder, make `.skmtc/` first:

```bash
mkdir .skmtc
skmtc init my-api ./src
```

### Files created

```
.skmtc/<projectName>/
├── deno.json
└── .settings/
    └── skmtc.config.json
```

The created files:

**`deno.json`** — empty manifest:

```json
{}
```

`init` writes `{}` verbatim — `RootDenoJson.create(projectName)` in
`cli/lib/root-deno-json.ts` constructs the file with `contents: {}`.
Peer dependencies (`@skmtc/core`, `@skmtc/worker`, individual
`@skmtc/gen-*` packages) accrete lazily as subsequent `install` and
`clone` operations discover what they need. The first `install` or
`clone` adds the appropriate `imports` entries and Deno pins them
in the lockfile.

A consequence worth knowing: running `skmtc doctor` immediately
after `init` will report `project-core-pin/<project>` as missing
(there's nothing to compare yet). Run `install` or `clone` once and
the pin appears.

**`.settings/skmtc.config.json`** — minimal config with the basePath:

```json
{
  "settings": {
    "basePath": "<basePath>"
  }
}
```

`source` is intentionally absent — `skmtc generate <project> <schema> --save` writes it, or set it after `init` to pin a
schema, or pass the schema positionally to `generate`.

`client.json` is the old, deprecated name of this file. It still
works. To rename it, run `skmtc migrate config <project>`.

### Idempotency

Re-running `init` with an existing project name is a no-op:

```jsonc
{
  "type": "existed",
  "projectName": "my-api",
  "rootPath": "/home/ana/my-app",
  "rootFrom": "currentFolder",
  "nextStep": null
}
```

No files are overwritten; the existing config is preserved.

### basePath validation

The CLI rejects absolute paths and paths with a `..` segment:

```
$ skmtc init my-api /tmp/foo --json
Error: basePath must be relative, got "/tmp/foo"

Usage:   skmtc init <projectName> <basePath>
Example: skmtc init my-api ./src
```

Exit code 2. A `..` segment fails the same way: `basePath` is the
folder below the Skmtc root that every generated file sits below.

The reason: `basePath` must align with the bundler's `@` alias root
in the consuming app. Absolute paths can't be portable across
machines or CI environments.

## JSON output

### On creation

```jsonc
{
  "type": "created",
  "projectName": "my-api",
  "basePath": "./src",
  // The absolute path of the folder that holds `.skmtc/`.
  "rootPath": "/home/ana/my-app",
  // "currentFolder", or "ancestor" when the root is a folder above.
  "rootFrom": "currentFolder",
  // "argument", or "alias" when you gave no basePath.
  "basePathFrom": "argument",
  // Only when a file of the app states the `@/` alias.
  "alias": { "path": "src", "from": "tsconfig.json", "matches": true },
  "nextStep": "skmtc install <generators...> my-api"
}
```

`alias.matches` is `false` when `basePath` is not the folder that `@/`
points to. The text output then has a `Warning:` line with the two
folders and how to make them one.

With `rootFrom: "ancestor"`, the text output has a `Warning:` line that
names the root. In JSON, `rootPath` and `rootFrom` carry it. See
[The Skmtc root](#the-skmtc-root).

### On existing

```jsonc
{
  "type": "existed",
  "projectName": "my-api",
  "rootPath": "/home/ana/my-app",
  "rootFrom": "currentFolder",
  "nextStep": null
}
```

## Examples

### Basic interactive

```bash
cd ~/projects/my-app/        # the Skmtc root, when no folder above has a .skmtc/
skmtc init my-api ./src      # creates .skmtc/my-api/
```

### Agent / CI invocation

```bash
skmtc init my-api ./src --json --no-input
```

### Multiple projects in one root

```bash
skmtc init api-v1 src/generated/v1 --json
skmtc init api-v2 src/generated/v2 --json
skmtc init mocks  src/mocks --json
```

Each gets its own `.skmtc/<projectName>/` directory and its own
output location.

## basePath ↔ bundler alignment

The `basePath` value must match the `@` alias in the consuming
app's bundler config. Common configurations:

**Vite** (`vite.config.ts`):
```ts
resolve: { alias: { '@': '/src' } }
```
→ `basePath: "src"` (relative to the Skmtc root)

**Next.js** (`tsconfig.json`):
```json
{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }
```
→ `basePath: "src"`

**Custom subdirectory**:
```ts
resolve: { alias: { '@': '/mobile-app/src' } }
```
→ `basePath: "mobile-app/src"`

Generators produce paths like `@/forms/CreateUserForm.generated.tsx`.
At runtime the bundler resolves `@/...` to the alias root. On disk,
Skmtc writes to `<basePath>/forms/CreateUserForm.generated.tsx`. For
these to match, the two paths must point at the same directory.

## The `@/` alias

`init` and `skmtc doctor` read the alias from the first of these files
that states one, in the folder that holds `.skmtc/`:

| File | Where the alias is |
|---|---|
| `tsconfig.json`, `tsconfig.app.json`, `jsconfig.json` | `compilerOptions.paths["@/*"]`, read from `baseUrl` |
| `deno.json`, `deno.jsonc` | `imports["@/"]` |

- With no `basePath` argument, the folder of the alias is the
  `basePath`. At a terminal, `init` asks for the folder, and the folder
  of the alias is the default.
- With a `basePath` that is another folder, `init` creates the project
  and warns. `skmtc doctor` reports the same as
  `project-alias/<project>`.
- With no alias in those files, `init` has nothing to compare and says
  nothing.
- With an alias to a folder outside the Skmtc root (`"@/*":
  ["../shared/src/*"]`, or `baseUrl: ".."`), no `basePath` can be that
  folder, because `basePath` has no `..` segment. `init` does not use
  it: with no `basePath` argument it exits 2 and names the alias
  target, and at a terminal the default is `src`.

The CLI reads `baseUrl` and `paths` as TypeScript does: an absolute
`baseUrl` or target is that folder, and `${configDir}` is the folder of
the app's tsconfig. It reads `baseUrl` through `extends`: a path from
the config, or a package in the `node_modules/` of the config's folder
or of a folder above it (a monorepo that hoists its packages). For a
package, it reads the `exports` or `tsconfig` field of its
`package.json`. When an extended config is not on disk, it may set a
`baseUrl`, so the CLI reads no alias from that tsconfig, and says which
extended config it could not read.

The CLI does not read a bundler config (`vite.config.ts`,
`webpack.config.js`), or `paths` that only an extended tsconfig holds.
For an alias that only those state, the match is yours to check.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success — project created OR already existed |
| `2` | Required argument missing (`basePath` with no usable `@/` alias to read) OR `basePath` was absolute or had a `..` segment |

## See also

- [`skmtc install`](install.md) — typical next step after init
- [skmtc.config.json schema](../settings/client-json-schema.md) — the full `skmtc.config.json` shape
- [projects-and-workspaces concept](../../concepts/projects-and-workspaces.md) — the directory layout
- [skmtc.config.json schema](../settings/client-json-schema.md) — full field reference
