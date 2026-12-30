# skmtc create

> Scaffold a new **local** generator from scratch — distinct from
> `clone` (which forks an existing JSR generator) and `install`
> (which pulls a JSR package without source). `create` produces a
> fresh generator source tree that you author from a blank slate.

The `create` command is the **author-from-scratch** path. It writes
a minimal generator project under `.skmtc/<project>/<generator>/`
and wires it into the project's `deno.json#imports`. After scaffolding,
you edit `src/` to define your generator's behavior, then run
`skmtc generate`, which rebuilds the bundle from your source first.

## Synopsis

```
skmtc create <project> <generator> <type>
```

All three arguments are required positionals. The command takes
no flags — it always runs interactively in the sense that there's
nothing to prompt for once the positionals are supplied.

## Arguments

### `<project>`

The target project name. Must already exist (use `skmtc init` to
create it). Required in strict mode.

### `<generator>`

The new generator's name. Conventionally matches the JSR-package
naming pattern: kebab-case, descriptive of what it produces. Examples:
`my-zod-schema`, `internal-fetch-wrapper`, `pdf-form-renderer`.

The name becomes the directory name (`.skmtc/<project>/<generator>/`)
and the import key in `deno.json`. The generator's published
identity (its JSR scope, if you later publish) is set in its own
`deno.json#name` field; the CLI doesn't constrain that.

### `<type>` (`operation` | `model`)

The Projection kind the generator produces:

- **`operation`** — registers one Projection per OAS operation. Use for
  generators that produce per-endpoint code (hooks, fetch wrappers,
  forms, mock handlers).
- **`model`** — registers one Projection per OAS schema component. Use
  for generators that produce per-type code (Zod schemas, TypeScript
  type aliases, Valibot schemas).

This determines which projection-base factory is wired into the
scaffold:

| `<type>` | Factory used | Constructor args |
|---|---|---|
| `operation` | `toTsOasOperationProjectionBase` | `{ context, operation, settings }` |
| `model` | `toTsModelProjectionBase` | `{ context, ref, settings }` |

For models the constructor receives the model's `ref`
(`{ refName, refPath }`), not a schema. The Projection constructor
resolves the schema with `context.resolveSchemaRefOnce(ref)`.
(The pipeline also passes `destinationPath` to every model
projection's constructor; only these three go up to `super()`.)

The `type` choice is permanent — you'd manually rewrite the scaffold
to change it. Pick based on what your generator produces per input.

## Behavior

### Files scaffolded

The CLI writes a minimal generator package:

For `<type> = model` (example: generator name `my-zod-schema` →
`MainModule = MyZodSchema`):

```
.skmtc/<project>/<generator>/
├── deno.json                       # generator's package metadata
├── mod.ts                          # top-level entry stub
└── src/
    ├── mod.ts                      # the Entry function (toModelEntry)
    ├── base.ts                     # toTsModelProjectionBase({...}) — the Projection base
    └── <MainModule>Projection.ts   # the Projection class extending the base
```

For `<type> = operation` (example: `internal-fetch` →
`MainModule = InternalFetch`):

```
.skmtc/<project>/<generator>/
├── deno.json
├── mod.ts
└── src/
    ├── mod.ts                      # the Entry function (toOasOperationEntry)
    ├── base.ts                     # toTsOasOperationProjectionBase({...})
    └── <MainModule>.ts             # the Projection class
```

The exact filenames and class names are derived from the generator
name PascalCased (`my-zod-schema` → `MyZodSchema`). **Note the
asymmetry**: model scaffolds write `<MainModule>Projection.ts`
(with a `Projection` suffix); operation scaffolds write
`<MainModule>.ts` (no suffix). Neither scaffold creates
`enrichments.ts` — add it manually if your generator needs
enrichments.

### `deno.json` imports updated

The project's `.skmtc/<project>/deno.json#imports` gets a new entry
pointing at the local source. The import-key **scope** is derived
from the CLI's auth state, not hard-coded:

```jsonc
// Example: run by an authenticated user `dgrabov`
{
  "imports": {
    "@dgrabov/my-zod-schema": "./my-zod-schema/mod.ts"
  }
}
```

The scope falls back through `Project.addGenerator` in
`cli/lib/project.ts`:

1. **Explicit scope from the input.** If you ran
   `skmtc create my-api @myorg/my-zod-schema model`, the scope is
   `@myorg` (parsed by `parseModuleName`).
2. **`jsr-user` fallback.** No explicit scope → the literal
   `jsr-user/<name>` (no `@` prefix). (Earlier CLIs substituted the
   Supabase-auth username here when logged in; that auth system is
   removed, so the fallback is now deterministic — the hub PAT plays
   no part in `create`.)

`@local/` is never used by the implementation. For a meaningful
scope in shared scripts or CI, pass it explicitly when running
`create`.

### The `@skmtc/core` version

The scaffold is for the minor version of `@skmtc/core` that the CLI
uses. Before `create` writes a file, it looks for one core version
that the scaffold and each generator in the project can use:

- If there is one, `create` sets the project to it when the current
  version does not fit.
- If there is none, `create` stops with a core conflict and writes no
  file.

When the project gets core from JSR, the new generator's `deno.json`
has a caret range for that minor version:
`"@skmtc/core": "jsr:@skmtc/core@^0.<minor>.0"`. `install` and `clone`
read the range, so they cannot move the project to a core that the
scaffold cannot use. When the project uses a local
core, `create` does not check the version and does not write the
range. The range would add a second core to the bundle.

### Post-create rebundle

After scaffolding, the CLI builds the project's `bundle.js` to check
that the new generator compiles. The
generator's scaffold produces a valid (but mostly-empty) Projection
from the start, so the bundle compiles cleanly.

### Config schema

When the config names a `source`, the CLI then makes the JSON Schema of the
config again. The new generator thus has its key in the schema. See
[`config-schema`](config-schema.md#when-the-schema-is-made-again). If the CLI
cannot make the schema, the command still succeeds.

## Examples

### Create a model generator

```bash
skmtc create my-api my-zod-schema model
```

Produces `.skmtc/my-api/my-zod-schema/` with a model-projection
scaffold.

### Create an operation generator

```bash
skmtc create my-api internal-fetch operation
```

Produces an operation-projection scaffold under
`.skmtc/my-api/internal-fetch/`.

### Create then immediately edit

```bash
skmtc create my-api my-renderer operation
# Edit src/MyRenderer.ts to define toString()
skmtc generate my-api
```

`generate` rebuilds the bundle from your edited source first. Run
`skmtc bundle my-api` instead to check that the generator compiles
without generating.

## `create` vs `clone` vs `install`

| Action | Source | When to use |
|--------|--------|------------|
| `create` | Scaffold from template | New generator, no existing JSR analog |
| `clone` | Fork existing JSR generator | Customize an existing generator's behavior |
| `install` | Add JSR-published generator | Use a published generator unchanged |

If you're modifying an existing generator's behavior, `clone` is
usually the better starting point — you inherit the published
generator's already-debugged logic and customize from there. `create`
is for the rarer case where you're writing something new entirely.

See [clone-vs-install concept](../../concepts/clone-vs-install.md)
for the full mental model.

## Exit codes

| Code | Meaning |
|------|---------|
| `0` | Success — generator scaffolded and project rebundled |
| `1` | Operational failure (filesystem, name collision) |

## Common failure modes

### Generator name collides

```
Error: generator 'my-zod-schema' already exists in project 'my-api'
```

The directory `.skmtc/<project>/<generator>/` already exists.
Choose a different name or `skmtc remove` the existing one first.

### Project doesn't exist

```
Error: project 'my-api' not found
```

Run `skmtc init my-api` first.

### Bundle compile failure

If the scaffold somehow fails to compile (rare; usually a CLI bug),
the create step succeeds but the post-create rebundle fails. The
scaffold remains on disk; fix the compile error and run
`skmtc generate` (or `skmtc bundle`) again.

## See also

- [`skmtc clone`](clone.md) — for customizing existing JSR generators
- [`skmtc install`](install.md) — for adding JSR generators unchanged
- [`skmtc bundle`](bundle.md) — build the bundle without generating
- [`skmtc list`](list.md) — verify the generator was added
- [Projection bases reference](../api/projection-bases.md) — what
  the scaffolded base extends
- [Anatomy of a generator](../../authoring/anatomy-of-a-generator.md) —
  the parts you just scaffolded
- [Clone vs install concept](../../concepts/clone-vs-install.md) —
  decision tree for which command to use
