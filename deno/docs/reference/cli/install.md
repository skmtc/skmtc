# skmtc install

> Add JSR-hosted generators to a Skmtc project.

Adds JSR import entries to the project's `deno.json#imports`.

A generator can insert the output of another generator, for example a
form generator that inserts a hook. That other generator must be in
the project too. `install` adds it for you and puts it in
[`settings.skip`](../../using/how-to/skip-or-include-operations.md).
See [Generators that other generators need](#generators-that-other-generators-need).

## Synopsis

```
skmtc install [generators...] [project] [--json] [--no-input]
```

## Arguments

Every argument that is a JSR generator specifier (`@scope/name`,
optionally prefixed with `jsr:`) is a generator. The one argument
that is not is the project, conventionally last. With no project
argument, strict mode fails with a recipe error and interactive mode
asks for the project. With more than one non-specifier argument, the
CLI exits 2 and names them.

### `[generators...]`

One or more JSR generator specifiers, separated by spaces. A
comma-separated list (`@skmtc/gen-zod,@skmtc/gen-typescript`) also
works. Required in strict mode.

Generator specifiers can be:

- Bare package names (latest version):
  `@skmtc/gen-zod`
- With explicit semver:
  `@skmtc/gen-zod@^0.0.55`
- Full JSR specifiers:
  `jsr:@skmtc/gen-zod@^0.0.55`

The CLI normalizes all three forms.

### `[project]`

The target project name. Required in strict mode, where a name that
does not match a directory under `.skmtc/` exits 2. In interactive
mode an unknown name opens the project picker.

## Options

### `--no-input`

Disable interactive prompts.

### `--json`

Write JSON output to stdout. Implies `--no-input`.

## Behavior

### `deno.json#imports` updated

For each generator argument, the CLI:

1. Resolves the latest version satisfying the user's semver
   constraint (or JSR-latest if no constraint given)
2. Adds the import entry to `<project>/deno.json#imports`:
   ```json
   "@skmtc/gen-zod": "jsr:@skmtc/gen-zod@^0.0.55"
   ```
3. Updates the Deno lockfile to pin the exact resolved version

### Generators that other generators need

A generator's entry declares the projections that it can insert, in
[`projections`](../api/entry-factories.md). A projection can belong to
another generator. `install` reads the `projections` of every entry in
the project, and it finds each generator that is not in the project.
It adds these generators, and then reads the entries again. It stops
when the project has each generator that its entries declare.

- **The source is `projections`.** `install` does not add a package
  that a generator imports but does not declare. It also reads the
  entries of the generators that `settings.skip` names.
- **The version** is the one that the generator that needs it
  resolves. If two generators resolve different versions, `install`
  adds the highest version and names each version. The bundle can then
  have more than one version of that generator.
- **The core check** includes the generators that `install` adds. See
  [clone vs install](../../concepts/clone-vs-install.md#why-is-there-a-core-check-on-clone).

### What changes in `skmtc.config.json`

`install` changes `settings.skip`, and it can add `$schema` (see
[Config schema](#config-schema)). It adds each generator from the section
above to `settings.skip`. The run then writes only what another
generator inserts from it.

- `install` does not add a generator that you name to `skip`. It does
  not add one that was in the project before.
- `install` keeps every entry that `skip` has, and it never removes
  one. If you name a generator that `skip` names whole, the result
  says that `skip` still applies to it. To get its output for every
  subject, remove it from `skip`.

`install` does not write enrichments. Read the generator's
`src/enrichments.ts` schema, then add the keys to
`skmtc.config.json#settings.enrichments`. See
[How to configure enrichments](../../using/how-to/configure-enrichments.md).

### A failed install

`install` finds all the generators before it writes to a project file.
If it cannot add one of them, the command fails, and it names that
generator and the generator that needs it. If a write or the build
fails later, `install` puts each file back. If it cannot put a file
back, the error names that file and the folder that has the copies.
The build logs in `.settings/` stay, so that you can read the error.

To read the entries, `install` builds them and runs them. The graph
read and the build can download packages, and each has a limit of 5
minutes. The run has a limit of 10 seconds. At a limit, the command
fails and gives the cause. An example is an entry with a top-level
`await` that never settles.

In rare cases, the versions of the added generators decide each other
in a circle. The command then fails and gives those versions. To
continue, name one of the generators in the command, with its version.
`install` does not put a generator that you name in `settings.skip`. If
you want only what other generators insert from it, add it to `skip`.

### Post-install rebundle

The CLI builds the bundle after the install — remote-only and
hybrid projects alike — to check that the new generator bundles and
that the project still resolves one copy of `@skmtc/core`.
`generate` builds the bundle again when `deno.json` changed, so it
always includes the new generator.

### Config schema

In strict mode, the CLI then makes the JSON Schema of the config again. An
editor thus shows the settings of the new generator. The config must name a
`source` and have no `serverUrl`. See
[`config-schema`](config-schema.md#when-the-schema-is-made-again). If the CLI
cannot make the schema, the install still succeeds. The first time the CLI
writes the schema file, it also adds `$schema` to `skmtc.config.json`.

### Verification

If the CLI cannot write `deno.json` or `skmtc.config.json`, the
command fails. To see the imports after an install, use the
`verifyWith` command from the result.

## JSON output

```jsonc
{
  "projectName": "my-api",
  "installed": ["@skmtc/gen-zod"],
  "added": [
    {
      "moduleName": "@skmtc/gen-typescript",
      "version": "0.2.37",
      "neededBy": [{ "moduleName": "@skmtc/gen-zod", "resolved": ["0.2.37"] }],
      "skipped": true
    }
  ],
  "stillSkipped": [],
  "bundle": {
    "type": "bundled",
    "projectName": "my-api",
    "bundlePath": ".skmtc/my-api/bundle.js"
  },
  "verifyWith": "cat .skmtc/my-api/deno.json"
}
```

### Field reference

- **`projectName`**: echoed from the argument.
- **`installed`**: the generators that you named, as you wrote them.
- **`added`**: the generators that `install` added because another
  generator needs them. `neededBy` names each generator that needs it.
  `resolved` gives the versions that this generator resolves. `skipped`
  is always `true`: the generator is in `settings.skip`.
- **`stillSkipped`**: the generators that you named and that
  `settings.skip` still names whole.
- **`bundle.type`**: always `"bundled"` — the post-install rebundle
  runs for every project. (The former `"noop"` remote-only outcome
  was removed along with the remote-only special case.)
- **`configSchema`**: what the command did to the JSON Schema of the
  config. Its `type` is `created`, `updated`, `current` or
  `unavailable`, with a `path` or a `reason`. The key is absent when
  the config names no `source`, or has a `serverUrl`.
- **`verifyWith`**: a follow-up command the agent can run to confirm
  the install landed.

## Examples

### Basic install

```bash
skmtc install @skmtc/gen-zod my-api
```

### Multiple at once

```bash
skmtc install @skmtc/gen-zod @skmtc/gen-typescript @skmtc/gen-msw my-api --json
```

### With version constraint

```bash
skmtc install @skmtc/gen-zod@^0.0.55 my-api --json
```

## Peer dependencies

Generators have peer dependencies (`@skmtc/core`, `@skmtc/worker`,
`@std/path`, sometimes `valibot`, `tiny-invariant`, etc.). These
should already be in the project's `deno.json` from `init` (or from
earlier `install` runs).

These packages are not generators, and `install` does not add them to
`deno.json`. The exceptions are `@skmtc/core` and `@skmtc/worker`,
which the build pins. `install` does add the generators that other
generators need. See
[Generators that other generators need](#generators-that-other-generators-need).
If a generator that is already in the project needs one,
`skmtc doctor` reports it as `project-required-generators/<project>`.

The `skmtc doctor` `project-core-pin/<project>` check verifies the
project's `@skmtc/core` pin matches the CLI's. Run after `install`
if you suspect peer-dep drift.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success — at least one generator installed |
| `1` | Registry unreachable, version not found, a generator that another one needs cannot be added, or bundle failure |
| `2` | Required argument missing, unknown project, more than one non-specifier argument, or a `@skmtc/core` conflict |

## Common failure modes

### Generator not found on JSR

```
Error: jsr:@skmtc/gen-xyz not found in registry
```

The package name is wrong or the registry is unreachable. Check the
spelling; verify the JSR_URL if using a private registry.

### Version not found

```
Error: jsr:@skmtc/gen-zod@^99.0.0 not found
```

The semver constraint doesn't match any published version. Remove
the constraint to get JSR-latest, or specify a version that exists.

### Write failure

If the CLI cannot write a project file, the command fails with the
error from the file system, and it puts the other files back. The
usual cause is a file permission.

## See also

- [`skmtc init`](init.md) — typically preceded by init
- [`skmtc clone`](clone.md) — for source-level customization
- [`skmtc remove`](remove.md) — removes one generator
- [`skmtc doctor`](doctor.md) — verifies peer-dep alignment
- [clone-vs-install concept](../../concepts/clone-vs-install.md) — when to install vs clone
