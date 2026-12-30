# skmtc clone

> Copy a published generator's source into a project for local
> editing.

The customization seam. After cloning, the generator's source is
the user's code — editable in any way TypeScript allows. The
project's `deno.json#imports` switches from a JSR specifier to a
local path; the next bundle picks up the local source.

## Synopsis

```
skmtc clone [project] [-g <generator-id>...] [--force] [--json] [--no-input]
```

## Arguments

### `[project]`

The target project name. Required in strict mode.

## Options

### `-g, --generator <id>`

A JSR generator specifier. Repeat the flag for multiple:

```bash
skmtc clone my-api -g @skmtc/gen-zod -g @skmtc/gen-typescript --json
```

Required in strict mode — at least one `-g` must be provided.

With `-g`, the command clones the generators that you name and opens
no picker, also at a terminal.

### `--force`

Replace each named generator that the project already has a clone of.
The CLI deletes its folder, with your edits, and clones the published
version again. Without `--force`, `clone` refuses a generator that the
project already has a clone of (see "One clone for each generator"
below).

`--force` does not skip the core check (see "Core check" below). A
conflict refuses with exit code 2, and the CLI deletes no folder. To test
across core versions, change the core pin in `deno.json` yourself.

### `--no-input`

Disable interactive prompts.

### `--json`

Write JSON output to stdout. Implies `--no-input`.

## Behavior

### The version comes from JSR

`clone` takes the version that satisfies your semver constraint on
JSR, or the newest one if you give no constraint. This is the registry
that `install` reads. The source of that version comes from the
generator registry or from JSR: see
[Where the source comes from](#where-the-source-comes-from).

### One clone for each generator

A clone is a one-time copy of a published generator, made so that you
can edit it. If a generator the command names already has a folder in
the project, `clone` refuses with exit code 2 and writes nothing:

```
Error: already cloned

Already cloned: @skmtc/gen-zod (./gen-zod).
Pass --force to replace it with the published version. This deletes the folder and its edits.
```

The folder is `./<package>`, with no scope. So `clone` counts a folder
as a clone only when its `deno.json` names the same generator. If the
folder holds another generator, or a `deno.json` with no name, `clone`
refuses with exit code 2, with or without `--force`, and deletes
nothing:

```
Error: folder in use

./gen-zod holds @acme/gen-zod, not @skmtc/gen-zod.
skmtc clone does not write @skmtc/gen-zod there, with or without --force. Move or remove that folder first.
```

### Core check

One bundle holds one `@skmtc/core`. The CLI downloads every
generator the command names and reads the core range of each one.
Then it plans one exact `@skmtc/core` pin that satisfies those ranges
and the ranges of the generators that stay, and writes it into
`<project>/deno.json`.

The clones that the command replaces do not count. So one command
moves two or more clones to a new core together:

```bash
skmtc clone my-api -g @skmtc/gen-zod@0.4.6 -g @skmtc/gen-typescript@0.2.21 --force
```

If no version satisfies every range, the CLI refuses with exit code
2 before it writes any file:

```
Error: @skmtc/core conflict

No one @skmtc/core version satisfies every generator in this project, and one project runs one core:
  @skmtc/gen-typescript needs @skmtc/core 0.28.0 (local generator in ./gen-typescript)
  @skmtc/gen-zod needs @skmtc/core 0.44.2
Install versions of these generators built on the same core minor, or remove one of them.

A local generator keeps the @skmtc/core its own deno.json names: @skmtc/gen-typescript.
Change that pin. Or, if it is a clone of a published generator, replace it with the published version (this deletes its folder and its edits):
  skmtc clone my-api -g @skmtc/gen-zod -g @skmtc/gen-typescript --force --no-input
```

If a generator that stays still conflicts, that command refuses too,
before it deletes any folder.

The suggested command passes `--no-input`, because the interactive
picker lists only published generators and cannot name a local
generator. `--force` works in the picker too:
`skmtc clone my-api --force`.

### Clone written

For each cloned generator, the CLI writes:

```
.skmtc/<project>/<gen-name>/
├── deno.json
├── mod.ts
└── src/
    └── ...
```

The directory mirrors the JSR package's source tree.

### Where the source comes from

`clone` reads an `@skmtc` generator from the generator registry: one
JSON file for each version, in the format of a
[shadcn registry item](https://ui.shadcn.com/schema/registry-item.json).
The file has the generator's source, the packages it imports and the
generators it imports. It has no test file. The `skmtc-generators`
repository builds the file of a version when it publishes that
version to JSR, from the same source.

`clone` first finds the version on JSR, then asks the registry for
that version. It reads the version from JSR when the registry does
not have it: a generator of another scope, or a version from before
the registry.

`clone` also reads from JSR when the registry gives no answer: no
network, a timeout, or an error status. It then prints a line that
names the URL and the reason. JSR has the same published source.

The default registry has the source of the packages on jsr.io. When
`JSR_URL` names another JSR registry, `clone` reads from that
registry and does not ask the default one.

The `SKMTC_REGISTRY_URL` environment variable names another registry.
`clone` then asks it with any `JSR_URL`.
Its value is a URL with `{name}` where the item name goes, such as
`https://example.com/r/{name}.json`. The item name is the package and
its version: `gen-zod@0.6.10`.

The CLI must have net permission for the host in
`SKMTC_REGISTRY_URL`. This matters when you run the CLI with a list
of hosts in `--allow-net`. If Deno refuses the permission, `clone`
stops with exit code 1 and names the `--allow-net` value to add. It
does not read from JSR in its place. For the default registry, a
refused permission is no answer, and `clone` reads from JSR.

`clone` checks an item before it writes a file, and stops with exit
code 1 when a check fails:

- Each file is inside the folder of the item's own generator.
- The item and its `deno.json` name the generator and the version that
  you asked for.
- Each generator that it imports has the form `@scope/name@version`.

A clone gets these fields of the item's `deno.json`: `name`,
`version`, `exports`, `license` and `lint`. It gets no field that
changes how the project builds, such as `workspace` or `scopes`.

`clone` does not compare an item's source with the source on JSR. The
registry branch of `skmtc-generators` is thus a second place from
which generator code comes.

### Imports rewritten to bare specifiers

Source from the registry has bare imports already. JSR serves published source with each bare import rewritten to a
versioned specifier (`from 'jsr:@skmtc/core@0.29.0'`,
`from 'npm:ts-pattern@^5.8.0'`). The CLI rewrites those imports back
to bare specifiers, so versions come from `deno.json#imports`:

```ts fragment
// As JSR serves it
import { capitalize } from 'jsr:@skmtc/core@0.29.0'

// As cloned
import { capitalize } from '@skmtc/core'
```

Only import positions change — strings, comments and non-source
files are written as served. A specifier whose version is a value
of the package's `deno.json#imports` becomes that entry's key. A
package the imports don't name becomes its bare name, pinned in the
project's `deno.json` with the version it replaced. An import whose
version disagrees with the pin, or with another import of the same
package, was written that way on purpose and stays versioned.

### The project's deno.json holds every package

A clone has no package pins in its own `imports`. `clone` writes each
package that the generator imports into the project's root
`deno.json`, so a project has one version of each package:

```jsonc
// .skmtc/my-api/deno.json
{
  "imports": {
    "@skmtc/core": "jsr:@skmtc/core@0.63.0",
    "@skmtc/gen-zod": "./gen-zod/mod.ts",
    "@skmtc/lang-typescript": "jsr:@skmtc/lang-typescript@0.18.4",
    "valibot": "npm:valibot@1.5.0"
  },
  "workspace": ["./gen-zod"]
}

// .skmtc/my-api/gen-zod/deno.json
{
  "name": "@skmtc/gen-zod",
  "version": "0.6.10",
  "exports": "./mod.ts",
  "imports": {},
  "skmtc": {
    "imports": {
      "@skmtc/core": "jsr:@skmtc/core@^0.63.0",
      "@skmtc/lang-typescript": "jsr:@skmtc/lang-typescript@0.18.4",
      "valibot": "npm:valibot@1.5.0"
    }
  }
}
```

The `skmtc.imports` of a clone is a record of the pins that the clone
needs: the pins of the published version. The record has
`@skmtc/core` as a caret range, which accepts that patch and each
later patch of the same minor. Deno does not read the record. A
later `clone` reads it for each clone that stays. Thus that command
cannot move a package, or `@skmtc/core`, to a version that the clone
does not accept. After you change the source of a clone to use
another version of a package, change its entry in the record too.

`clone` plans each package that a generator of the command imports.
It does not change the entry of any other package. For a package that
it plans, the root gets the highest version that every pin accepts.
An exact pin (`1.5.0`) accepts what `^1.5.0` accepts. These pins
count:

- the pins of each generator that the command clones;
- the record of each clone that stays;
- the `imports` in the `deno.json` of each local generator that
  stays. Such a generator is from `skmtc create`, or is a clone that
  an earlier CLI made. Deno reads these pins for that generator before
  the root's pins. Thus an exact pin there accepts only itself: with
  another version in the root, the project would run two.

The root's own pin does not count. It stays when it satisfies each
pin that counts. If not, `clone` replaces it: an earlier clone wrote
it, and you removed or replaced that clone.

When `clone` replaces a pin, it prints a line that names the old and
the new pin. A generator from `skmtc create` can import a package with
no pin of its own, and then it gets the new version.

A clone that `--force` replaces does not count through its old
record. Thus `clone --force` can move a clone to a version that needs
a newer package. As with `@skmtc/core`, name every clone that you
move in one command.

The root gets an exact version, unless every pin has the same text.
A range from one generator can resolve to a version that another
generator does not accept. A root entry that is a path or a URL stays
as it is. `@skmtc/core` has its own check: see
[the core check](../../concepts/clone-vs-install.md).

If no version fits, `clone` stops with exit code 2 before it writes a
file. It names the package, each pin of it, and the generator that has
the pin:

```
Error: package version conflict

No one version satisfies every generator in this project, and one project has one version of each package:
  valibot: @acme/gen-old has npm:valibot@1.5.0
  valibot: @acme/gen-acme has npm:valibot@2.0.0
```

The clone's `deno.json` keeps these imports, when the project does
not have that name:

- a generator that the clone imports;
- an entry that is not a pin of a whole package. Examples are a path
  such as `"@/": "./src/"`, a URL, and a pin with a subpath. A path is
  relative to the `deno.json` that has it;
- an entry whose name is not the name of its package, such as
  `"x": "npm:y@1.0.0"`. In the root it would change what `x` is for
  each other generator;
- `@skmtc/worker` and `@skmtc/server`, which the CLI chooses.

From JSR, the root gets a pin only for a package that a specifier in
the source names. A published `deno.json` also pins what only the
tests import, and JSR serves no test file. Such a pin stays in the
`imports` of the clone.

A peer
generator that the project already cloned, or that the same command
clones, resolves to its clone.

After you edit a pin in the project's `deno.json`, run `skmtc generate`
again. It builds the bundle again from the changed pins.

### deno.json#imports updated

The project's `deno.json` import entry switches from a JSR specifier
to a local path:

```jsonc
// Before
{ "@skmtc/gen-zod": "jsr:@skmtc/gen-zod@^0.0.55" }

// After
{ "@skmtc/gen-zod": "./gen-zod/mod.ts" }
```

Subsequent `generate` and `bundle` operations resolve to the local
source instead of JSR.

### Peer imports

The clone's packages resolve through the project's `deno.json`. A
generator that the clone imports resolves through the project's
`deno.json` when the project has it. When the project does not have
it, it resolves through the clone's own `deno.json`.

### Generators that other generators need

As `install` does, `clone` adds each generator that an entry declares
in `projections` and that is not in the project. It adds them as
installed packages, not as clones, and puts each one in
`settings.skip`. The clone then uses the version in the project's
`deno.json`. The rules are in
[the install reference](install.md#generators-that-other-generators-need).

To find these generators, `clone` reads the published version of each
generator that you name. It finds all of them before it writes a file.

### A failed clone

If `clone` cannot add a generator, it fails before it writes to a
project file. If a write or the build fails later, `clone` puts each
file back. It restores a folder that `--force` replaced, with your
edits, and it deletes a new clone folder. The build logs in
`.settings/` stay, so that you can read the error.

### Post-clone rebundle

The CLI builds the bundle after the clone, to check that the cloned
generator bundles and that the project still resolves one copy of
`@skmtc/core`. The result is reported in the JSON output:

```jsonc
{
  "bundle": {
    "type": "bundled",
    "projectName": "my-api",
    "bundlePath": ".skmtc/my-api/bundle.js"
  }
}
```

`generate` builds the bundle again when a file of the clone changed,
so your edits to the cloned source apply on the next
`skmtc generate`.

## JSON output

```jsonc
{
  "projectName": "my-api",
  "cloned": [
    { "moduleName": "@skmtc/gen-zod", "version": "0.6.10" }
  ],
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
  "verifyWith": "ls .skmtc/my-api/"
}
```

### Field reference

- **`projectName`**: echoed from the argument.
- **`cloned`**: array of cloned generators, each with `moduleName`
  (the JSR package ID) and `version` (the resolved version).
- **`added`** and **`stillSkipped`**: as in the
  [install reference](install.md#field-reference).
- **`bundle`**: the post-clone rebundle result.
- **`configSchema`**: what the command did to the JSON Schema of the
  config, as in the [install reference](install.md#field-reference).
  In strict mode, the CLI makes the schema again after a clone. See
  [`config-schema`](config-schema.md#when-the-schema-is-made-again).
- **`verifyWith`**: a follow-up command to confirm the clone landed.

## Examples

### Single clone

```bash
skmtc clone my-api -g @skmtc/gen-zod --json
```

### Multiple in one invocation

```bash
skmtc clone my-api \
  -g @skmtc/gen-typescript \
  -g @skmtc/gen-zod \
  -g @skmtc/gen-shadcn-form \
  --json
```

### Interactive (TTY)

```bash
skmtc clone my-api
```

The CLI launches an Ink MultiSelect picker showing available
installed generators. Use space to toggle, enter to confirm.

### Replace a clone

```bash
skmtc clone my-api -g @skmtc/gen-zod --force
```

Deletes `./gen-zod`, with your edits, and clones the newest published
gen-zod. Files that the new version dropped are gone too.

## When to clone vs install

See [clone-vs-install concept](../../concepts/clone-vs-install.md).
Short answer:

- **Install** if stock defaults work and you only need enrichments
- **Clone** if you need different paths, identifiers, peer deps, or
  output shape — anything beyond the per-operation overrides
  enrichments expose

## After cloning

The cloned source is now your code. Common next steps:

1. Edit `<project>/<gen-name>/src/base.ts` to change paths or
   identifiers
2. Edit `<project>/<gen-name>/src/<MainProjection>.ts` to change
   output shape
3. Run `skmtc generate <project>`. Add `--watch` to regenerate on
   every save

See [anatomy of a generator](../../authoring/anatomy-of-a-generator.md)
for what you are editing.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success — at least one generator cloned and bundled |
| `1` | Registry unreachable, version not found, a generator that another one needs cannot be added, or bundle failure |
| `2` | Required argument missing, a generator already cloned, or a `@skmtc/core` conflict (each without `--force`) |

## See also

- [`skmtc install`](install.md) — alternative for stock-defaults
- [`skmtc generate`](generate.md) — rebuilds the bundle and runs your edited source; with `--watch`, on every save
- [clone-vs-install concept](../../concepts/clone-vs-install.md)
- [Tutorial: cloning a generator](../../authoring/tutorials/01-cloning-a-generator.md) — the guided first edit
- [generators-as-packages concept](../../concepts/generators-as-packages.md)
