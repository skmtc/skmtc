# How to change export paths

> Modify where a cloned generator writes its output files.

## When to use this

Stock generator paths don't match your project's conventions.
Common cases: you want `schemas/` not `models/`, you want
per-tag subdirectories, or you want to flatten everything into
one directory.

## Prerequisites

- The generator cloned into your project ([tutorial: cloning a
  generator](../tutorials/01-cloning-a-generator.md)).

## Steps

### Open `gen-x/src/base.ts`

`toExportPath` lives there for stock generators. For
model generators it takes `{ ref, enrichments, variant, toWorkspacePath }`,
where `ref` is the model's `{ refName, refPath, origin }`;
for operation generators it takes `{ operation, enrichments,
variant, toWorkspacePath }`.

### Edit `toExportPath`

Return `toWorkspacePath(path)`. A plain string does not have the correct
type. Spell the path as `@/` plus a forward-slash path relative to
the project's configured `basePath`. Write it as a template literal,
not with a path-library `join`: the join would use the host's separator,
and on Windows that puts backslashes inside generated import text. A
`..` segment, or a Windows drive or UNC path, is rejected at generation
time, so every file lands below `basePath`. A leading `/` is another
spelling of the anchor, not a filesystem root: `/api/x.ts` lands at
`<basePath>/api/x.ts`.

```ts
// Stock gen-zod / gen-typescript default (decapitalized name under @/types)
toExportPath: ({ ref, toWorkspacePath }) => {
  const name = decapitalize(camelCase(ref.refName))
  return toWorkspacePath(`@/types/${name}.generated.ts`)
}

// Per-tag subdirectory
toExportPath: ({ operation, toWorkspacePath }) => {
  const tag = operation.tags[0] ?? 'misc'
  return toWorkspacePath(`@/api/${tag}/${toEndpointName(operation)}.ts`)
}

// Flat
toExportPath: ({ ref, toWorkspacePath }) => toWorkspacePath(`@/${ref.refName}.ts`)
```

`toWorkspacePath` adds the suffix of generated files before the extension
(`settings.generatedSuffix`, `.generated` by default). For a file with a
fixed name, call it with `{ suffix: false }`:

```ts
toExportPath: ({ toWorkspacePath }) =>
  toWorkspacePath('@/demo.tsx', { suffix: false })
```

**The function must be pure** — same input → same path. If it
isn't, [cross-generator coordination](../../concepts/cross-generator-coordination.md)
breaks because the cache key includes `exportPath`.

### Branch on enrichments for per-operation overrides (optional)

For per-operation path control, add an enrichment field:

```ts
// In enrichments.ts — the per-operation override lives under `subject`.
// `setting` is from '@skmtc/core/setting'. It gives a `Maybe`.
export const pathsSubject = setting(
  v.object({
    paths: setting(v.object({ override: setting(v.string()) }))
  })
)
export const enrichmentSchema = v.object({
  subject: pathsSubject,
  generator: v.undefined(),
  stack: v.undefined()
})
export const toEnrichmentSchema = () => enrichmentSchema

// In base.ts — toExportPath receives the parsed umbrella; read `subject`.
toExportPath: ({ operation, enrichments, toWorkspacePath }) => {
  const path = enrichments.subject
    .map(({ paths }) => paths)
    .map(({ override }) => override)
    .valueOrElse(() => `@/api/${toEndpointName(operation)}.ts`)

  return toWorkspacePath(path)
}
```

Users now set per-operation path overrides in `skmtc.config.json`.

### Regenerate

```bash
skmtc generate my-project
```

`generate` rebuilds the bundle from your edited source first.

Output appears at the new paths. Old files at the old paths
persist — `skmtc generate` doesn't delete (see [how to update a
schema](../../using/how-to/update-a-schema.md#clean-up-files-no-longer-produced)).

## Verification

```bash
ls <basePath>/<your-new-path-prefix>/
```

Files appear at the new location. Other generators that
reference these files follow automatically, such as a hook generator that
uses a Zod schema. They get the path from `insert`. They do not hardcode
it.

## Troubleshooting

- **Other generators register imports to the OLD path.** They
  hardcode the path. Clone them and use `insert`, which adds the import.
  If you need the path, call `.toExportPath()` on what it returns.
- **Same path produced for multiple schemas.** Your
  `toExportPath` lost uniqueness. Driver-path inserts (the usual
  case via `insert`) detect the mismatch
  and throw `Registered definition mismatch`; bare `register()`
  collisions discard silently. Re-check that the path is unique
  per input. For two models or two operations, the default is a
  counter on the second name and a `DUPLICATE_NAME` warning
  (`settings.generate.deduplicate`). `toExportPath` gets that name as
  its argument `name`. Build the path from `name` where the file must
  have the name of its declaration.
- **Two paths differ only in case.** By default both definitions go
  into the file of the path that the run saw first. Each import has
  that path. With `settings.generate.fileCase` set to `strict`,
  the second file fails.
- **TypeScript errors about missing imports.** A consumer file
  imports from the old location. The consumer-side code needs
  updating; the engine doesn't know about it.

## Related

- [Tutorial: Cloning a generator](../tutorials/01-cloning-a-generator.md)
- [API: ContentSettings](../../reference/api/content-settings.md) —
  what `exportPath` flows into
- [How to change identifier conventions](change-identifier-conventions.md) —
  the sibling task (changing the *name*)
