# How to install a generator

> Add a stock JSR-hosted generator to an existing Skmtc project.

## When to use this

You want a stock generator's output as-is. If you'll need to
modify the generator's behavior, see [tutorial: cloning a
generator](../../authoring/tutorials/01-cloning-a-generator.md)
instead.

## Prerequisites

- The `skmtc` CLI. On macOS and Linux:
  ```bash
  curl -fsSL https://skmtc.dev/install | sh
  ```
  On Windows, in PowerShell:
  ```powershell
  irm https://skmtc.dev/install.ps1 | iex
  ```
  The installer bootstraps Deno if needed and bakes in the
  `--unstable-worker-options` flag. The flag is required so the per-project Worker can use Deno's
  `Worker.deno.permissions` API. Without it, `skmtc generate` fails at
  runtime with `Unstable API 'Worker.deno.permissions'`. If you
  already installed without the flag, rerun the install with `-f`.
- A Skmtc project (run `skmtc init <project>` first if needed).
- The generator's package name (e.g., `@skmtc/gen-zod`). See the
  [stock generators catalog](../../reference/stock-generators/overview.md).

## Steps

### Find the generator on JSR

Stock generators live at `@skmtc/gen-*`. Browse the catalog or
search JSR directly. Each generator's reference doc lists what it
produces and what it composes with.

### Run `skmtc install`

```bash
skmtc install @skmtc/gen-zod my-project
```

Optional: pin a version explicitly.

```bash
skmtc install @skmtc/gen-zod@^0.0.55 my-project
```

The CLI adds the import to `.skmtc/<project>/deno.json#imports`
and updates the Deno lockfile.

The CLI also adds each generator that the new one needs, and puts it
in `settings.skip`. For example, `gen-zod` needs `gen-typescript`. A
skipped generator writes only what another generator inserts from it.
To get its output for every schema or operation, remove it from
`settings.skip` in `.skmtc/<project>/.settings/skmtc.config.json`.

See the [install reference](../../reference/cli/install.md) for the
full command.

### Verify the install

```bash
skmtc list my-project --json
```

The new generator should appear with `source: "jsr"` and a
resolved version. Re-running `skmtc generate` will pick it up.

## Verification

After install, generate once and inspect a representative output
file. If the generator produces per-schema files (`gen-zod`,
`gen-typescript`), look for `src/generated/<Schema>.generated.ts`.
If it produces per-operation files (`gen-msw`, `gen-tanstack-*`),
look for `src/generated/<Tag>/<operation>.generated.ts`.

## Troubleshooting

- **"Generator not found on JSR"** — Check the package name; the
  CLI normalizes `@skmtc/gen-zod`, `jsr:@skmtc/gen-zod`, and
  `@skmtc/gen-zod@^0.0.55` to the same install. Typos surface as
  this error.
- **No output for the new generator** — Run `skmtc generate
  my-project --json | jq '.manifest.parseIssues'`. The generator may have
  `isSupported` filters that skip your operations (e.g.,
  `gen-shadcn-form` only handles POST/PUT/PATCH with object
  bodies).
- **Two copies of `@skmtc/core`** — If `generate` exits 1 naming
  more than one `@skmtc/core`, the new generator pins a different
  core from the rest of the project. Align the pins in the project's
  `deno.json` and run `skmtc generate` again.

## Related

- [`skmtc install` reference](../../reference/cli/install.md)
- [Stock generators catalog](../../reference/stock-generators/overview.md)
- [Clone vs install concept](../../concepts/clone-vs-install.md)
- [How to skip or include operations](skip-or-include-operations.md)
