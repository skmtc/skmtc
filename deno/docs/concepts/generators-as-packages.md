# Generators as packages

> Skmtc generators are JSR packages with a canonical internal layout.
> Understanding the package structure is the foundation for both
> using generators (install from JSR) and authoring or cloning them
> (where the source lives).

A generator is not a config block in a YAML file or a plugin loaded
through a registry. It's a self-contained TypeScript package
published to JSR. Skmtc's CLI knows how to install, clone, and run
these packages, but the packages themselves are ordinary Deno code.

## Summary

A Skmtc generator is a JSR package (or a local directory mirroring
the same layout). Its `deno.json` gives its identity and its peer
dependencies. Its `mod.ts` exports the Entry again as the default.

The generator code is in `src/`. The Entry, which represents the
generator to core, is in `src/mod.ts`. The projection bases are in
`src/base.ts`, and the enrichment schema is in `src/enrichments.ts`.
The Projection and Snippet classes have their own files. The CLI's `install` adds the
JSR specifier; `clone` copies the source locally; both write to the
project's `deno.json#imports` and the project's `worker.ts` bundles
all listed generators into a single `bundle.js`.

## Per-generator package layout

The canonical layout for `gen-x`:

```
@skmtc/gen-x/                 ← package root (JSR or local)
├── deno.json                 ← package manifest
├── mod.ts                    ← top-level re-export
└── src/
    ├── mod.ts                ← the Entry (toOasOperationEntry, etc.)
    ├── base.ts               ← projection bases: names and files (the customization seams)
    ├── enrichments.ts        ← Valibot schema for user options
    ├── <MainProjection>.ts   ← the Projection class
    └── <Snippet>.ts          ← supporting Snippet classes (optional, multiple)
```

Each file's role:

### `deno.json`

The package's identity and dependencies:

```json
{
  "name": "@skmtc/gen-x",
  "version": "0.0.55",
  "exports": "./mod.ts",
  "imports": {
    "@skmtc/core": "jsr:@skmtc/core@^0.3.7",
    "@skmtc/lang-typescript": "jsr:@skmtc/lang-typescript@^0.4.0",
    "@skmtc/worker": "jsr:@skmtc/worker@^0.2.0",
    "valibot": "jsr:valibot@^0.40.0"
  }
}
```

The `name` matches the JSR scope/package. The `version` follows
semver (informally — many generators are pre-1.0 and use 0.0.x
patches). The `imports` list declares peer dependencies that the
consuming project must also pin compatibly.

### `mod.ts` (top-level)

A thin re-export of the actual entry:

```ts
// gen-x/mod.ts
export { default } from './src/mod.ts'
export * from './src/mod.ts'
```

The package's default export is the generator's Entry. The
re-export shape is so that consumers can `import gen from
'@skmtc/gen-x'` and get the Entry directly.

### `src/mod.ts` (the Entry)

The Entry is an object that represents the generator to core. It holds
what core must know about the generator as a whole: its `id`, the
subjects it takes, its enrichment schema, and `transform`. A generator
has one Entry. Use the factory for the subjects the generator takes:

- `toOasOperationEntry` — each OAS operation
- `toModelEntry` — each schema component (refName)

The two share a config skeleton; differences are documented in
[entry-factories reference](../reference/api/entry-factories.md).

**OAS operation entry:**

```ts
// gen-x/src/mod.ts
import { toOasOperationEntry } from '@skmtc/core'
import { MyProjection } from './MyProjection.ts'
import { toEnrichmentSchema, type EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

const MyGenEntry = toOasOperationEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,

  isSupported({ operation }) {
    return /* boolean: handle this operation? */
  },

  transform({ context, operation }) {
    context.insert({ projection: MyProjection, operation })
  }
})

export default MyGenEntry
```

`isSupported` is the capability gate; `transform` is the per-item
hook. Output happens through side effects on `context` —
`register` and `insert`. `transform` returns `void`; any return value
is ignored. See
[how-generators-produce-output](how-generators-produce-output.md).

**Model entry** — same skeleton, but it takes the model's `ref`
(`{ refName, refPath, origin }`) instead of `operation`:

```ts
const ZodEntry = toModelEntry<EnrichmentSchema>({
  id: denoJson.name,
  toEnrichmentSchema,
  transform({ context, ref }) {
    context.insert({ projection: ZodProjection, ref })
  }
})
```

Model entries are called once for every schema component in the
document. An optional `isSupported({ context, ref, variant })` gates
which models the engine dispatches; see
[entry factories](../reference/api/entry-factories.md).

A side-by-side comparison of the factories — config fields and
enrichment routing paths — is in the
[entry-factories reference](../reference/api/entry-factories.md#the-two-factories-at-a-glance).

### `src/base.ts` (projection base)

A projection base is the foundation of Projections in the generator. A
generator can have many bases. Each one sets the names, kinds and files
of the definitions that its Projections make. These are the
customization seams when the generator is cloned:

```ts
// gen-x/src/base.ts
import { capitalize, camelCase } from '@skmtc/core/strings'
import type { WorkspacePath } from '@skmtc/core/WorkspacePath'
import { toTsOasOperationProjectionBase } from '@skmtc/lang-typescript'
import type { EnrichmentSchema } from './enrichments.ts'
import denoJson from '../deno.json' with { type: 'json' }

// The entry states the enrichment schema. The base takes its type only.
export const MyGenBase = toTsOasOperationProjectionBase<EnrichmentSchema>({
  id: denoJson.name,

  toIdentifierName({ operation }): string {
    // The generator's identifier-naming convention.
    // Hardcoded here on purpose — this is the seam users edit
    // (in a clone) to change names.
    return `${capitalize(operation.method)}${camelCase(operation.path, { upperFirst: true })}`
  },

  toIdentifierType: () => ({ type: 'variable' }),

  toExportPath({ operation, enrichments, variant, toWorkspacePath }): WorkspacePath {
    // Where output files land. Must align with consumer's @ alias.
    const name = this.toIdentifierName({ operation, enrichments, variant })
    return toWorkspacePath(`@/my-gen/${name}.generated.ts`)
  }
})
```

The hardcoded values in `toIdentifierName` and `toExportPath` are
deliberately literal. They're the *primary* clone seams.

### `src/enrichments.ts`

The Valibot schema for user-supplied options. See
[enrichments](enrichments.md).

### `src/<MainProjection>.ts`

The Projection class — the actual code that renders output. Extends
the base from `src/base.ts`. See
[projections and snippets](projections-and-snippets.md).

### `src/<Snippet>.ts` files

Optional. Anonymous Snippet classes used by the Projection. One file
per Snippet is the convention; some generators (like
`gen-shadcn-form`) have a `src/fields/` subdirectory with one
Snippet per field type.

## Peer dependencies

A generator depends on `@skmtc/core` (the engine), `@skmtc/worker`
(the runtime wrapper), and any external runtime libraries it
references in its output (`valibot`, `react`, etc.).

The peer dependencies must be **version-compatible** with the
consuming project's pins. If `gen-x` is built against
`@skmtc/core@^0.3.0` but the project pins `@skmtc/core@^0.2.0`,
bundling will fail with cryptic `No matching export …` errors deep
in `deno bundle` output.

### The generators decide the core

A project runs one `@skmtc/core`, and its generators decide which
one. The CLI's own core version does not matter.

`skmtc install` and `skmtc clone` read the core range of each
generator they add and of each generator that stays. Then they pin
one exact core version that satisfies all of those ranges. If no
version satisfies all of them, the command stops with exit code 2.
It does not change `deno.json`, and it names each generator and the
core that the generator needs. See
[clone vs install](clone-vs-install.md#why-is-there-a-core-check-on-clone).

`skmtc doctor`'s `project-core-pin/<project>` check reports a
project whose core predates `@skmtc/core/worker` and differs from
the CLI's core.

### Updating peer pins

When generators move to a new core minor, install all of them in one
command, for example
`skmtc install @skmtc/gen-zod @skmtc/gen-typescript my-api`. The
command checks the new versions together, so the project core moves
in one step. If you install the generators one at a time, each
install conflicts with the generators that are still on the old
core.

## JSR publishing

Generators are published to JSR. The publish flow is standard Deno:

```bash
cd gen-x/
deno publish
```

JSR resolves the package's exports, runs basic validation, and
makes the package available at `jsr:@skmtc/gen-x@<version>`.

After publish, anyone can install:

```bash
skmtc install @skmtc/gen-x my-project
```

The CLI fetches the latest matching version from JSR and adds it to
the project's `deno.json#imports`.

### Versioning

Generators follow informal semver. Pre-1.0 generators use 0.0.x for
patches, 0.x.0 for minor releases. Once a generator stabilizes, it
typically jumps to 1.0.0 to signal API stability.

Breaking changes in the generator's output shape are not
distinguishable from breaking changes in its peer pins via semver
alone. Both bump the version; the user reads the changelog to know
what changed.

## Local cloning

`skmtc clone <project> -g @skmtc/gen-x`:

1. Finds the version on JSR, as `install` does. Reads its source from
   the generator registry, or from JSR when the registry does not have
   that version
2. Writes the source to `.skmtc/<project>/gen-x/`
3. Changes `deno.json#imports` from a JSR specifier to a local path,
   and adds each package that the clone imports:
   ```json
   { "@skmtc/gen-x": "./gen-x/mod.ts" }
   ```
4. Builds the bundle, to check the cloned generator bundles

After cloning, the source is the user's code. `generate` builds the
local `bundle.js` from it and the Worker loads that bundle.

Edits to the cloned source take effect at the next `skmtc generate`
run: each run rebuilds the bundle first. With `--watch`, the command
regenerates on each file change.

## Common questions

### Can a generator depend on another generator?

Yes — many stock generators do. `gen-shadcn-form` depends on
`gen-tanstack-query-supabase-zod` for the mutation hook. The
dependency is declared in `gen-shadcn-form/deno.json#imports` and
imported in `gen-shadcn-form/src/ShadcnForm.ts`.

The project must have each generator whose projections another
generator's entry declares. `skmtc install` and `skmtc clone` add each
one that the project does not have, and put it in `settings.skip`. They
do not add a package that a generator only imports.

### How does the package version get embedded in the bundle?

`deno.json` is imported at runtime via `import denoJson from
'../deno.json' with { type: 'json' }`. The version is accessible
through `denoJson.version`. Generators use this to stamp output with
their version, or for `id` (which is typically the package name).

### Can I publish a fork of a stock generator?

Yes — just give it a different `name` in `deno.json`. Publish it to
your own JSR scope (`@yourorg/gen-x-customized`). Then other
projects can `skmtc install @yourorg/gen-x-customized`.

This is the path to sharing a customized generator across multiple
projects — see [clone vs install](clone-vs-install.md#can-two-projects-share-a-cloned-generator).

### What's the difference between a generator's `mod.ts` and `src/mod.ts`?

- `mod.ts` (at package root) is the public API — it's what JSR
  treats as `exports`, and what consumers import via `import x from
  '@skmtc/gen-x'`.
- `src/mod.ts` (inside `src/`) is the actual implementation. It makes
  the Entry (`toOasOperationEntry({ ... })`).

The split keeps the public API thin (it's just a re-export) and the
implementation focused.

### Why JSR and not npm?

JSR is Deno-native, supports TypeScript directly (no compilation
step), and has a simpler version model. Skmtc runs on Deno (the CLI
and Worker are both Deno), so JSR is the natural distribution
channel. There's no inherent reason a generator couldn't be
published to npm with the right tooling, but stock generators don't
do this.

### Are generators sandboxed at the package level?

No. Sandboxing happens at the Worker level (Deno permissions). All
generators in a project's bundle run with the same permissions
inside the same Worker. Per-generator isolation isn't a feature.

If you need to constrain a specific generator's capabilities,
clone-and-audit is the answer.

### Can a generator import third-party npm packages?

Yes, via Deno's npm compatibility layer. The generator's `deno.json`
adds an `npm:` specifier:

```json
{ "imports": { "lodash": "npm:lodash@^4" } }
```

The generator can then `import { ... } from 'lodash'`. The npm
package becomes part of the bundle.

This works but adds bundle size. Generators tend to prefer JSR
dependencies or no dependencies where possible.

## Further reading

- [Clone vs install](clone-vs-install.md) — the customization gradient
- [Projects and workspaces](projects-and-workspaces.md) — where installed and cloned generators live
- [The Worker runtime](the-worker-runtime.md) — how generators get loaded
- [Enrichments](enrichments.md) — how per-generator user options work
- [Projections and Snippets](projections-and-snippets.md) — the DSL the generator implements
- [`skmtc install` reference](../reference/cli/install.md)
- [`skmtc clone` reference](../reference/cli/clone.md)
- [Anatomy of a generator](../authoring/anatomy-of-a-generator.md) — the authoring orientation
