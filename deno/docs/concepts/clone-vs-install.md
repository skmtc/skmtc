# Clone vs install

> Skmtc's customization model: a graduated set of levers from "accept
> stock defaults" through "edit per-operation overrides" to "edit the
> generator source itself." Install for stock; configure for narrow
> tweaks; clone for source-level changes.

The choice between cloning and installing is the first customization
decision a Skmtc user makes after picking a generator. It determines
how much control they have over output and how much maintenance they
take on.

## The customization gradient

Skmtc offers a graduated set of customization levers, in order of
escalating effort:

```
1. Use stock          → install + accept defaults
2. Configure          → enrichments in skmtc.config.json (per-operation overrides)
3. Customize behavior → clone + edit source              ← clone-vs-install boundary
4. Author new         → write a generator from scratch
```

The first two leave the source in JSR; the latter two bring source
into your project. The gradient is intentional: low-effort options
first, escalating to full control only when needed.

## Install (JSR-only)

The mechanism:

```bash
skmtc install @skmtc/gen-zod my-project
```

This adds JSR imports to `.skmtc/my-project/deno.json`:

```json
{
  "imports": {
    "@skmtc/gen-zod": "jsr:@skmtc/gen-zod@0.6.10",
    "@skmtc/gen-typescript": "jsr:@skmtc/gen-typescript@0.2.37"
  }
}
```

The entry of `gen-zod` declares a projection of `gen-typescript`, so
the project must have both. Both `install` and `clone` add each
generator that the project needs and does not have. They add it as an
installed package and put it in `settings.skip`. It then writes only what another generator
inserts from it. See
[the install reference](../reference/cli/install.md#generators-that-other-generators-need).

No local source — `skmtc generate` compiles the JSR-resolved
generator code into the project-local `bundle.js` before it runs,
same as for cloned source.

### Customization surface when installed

Only what the generator's enrichments expose. Read
`gen-zod/src/enrichments.ts` (via `deno info jsr:@skmtc/gen-zod` or
in the JSR source view) to see what's accepted. Enrichments are
typically per-operation overrides: titles, labels, field-level
options. They do *not* let you change identifier naming, export
paths, or the output template's structure.

If you need to change those, install isn't enough — you need to
clone.

### Bundle behavior when installed

Identical to cloned: `skmtc generate` regenerates `worker.ts` from
`deno.json#imports` and compiles `bundle.js` when an input of the
build changed. It resolves the `jsr:` specifiers through the
project's import map. A
project with only installed generators still builds its `bundle.js`
— it is the only artifact `generate` loads.

### Bundle behavior when cloned

Every `skmtc generate` (and `skmtc bundle`) writes
`worker.ts` from `deno.json#imports`. `generate` runs
`deno bundle worker.ts -o bundle.js` when an input of the build
changed, and every file of a clone is an input. Cloned source enters
the bundle by relative path instead of a `jsr:` specifier, so edits
apply on the next `generate`.

## Customization seams in stock generators

Stock generators have **deliberately hardcoded values** that mark
the customization seams. These are not bugs to "fix" with config
flags — they're the places you edit when you clone.

| Seam | Location | What you change |
|---|---|---|
| Export path | `gen-x/src/base.ts` → `toExportPath` | Where generated files land on disk (must match your bundler's `@` alias) |
| Identifier naming | `gen-x/src/base.ts` → `toIdentifierName` | What generated symbols are called |
| Peer dependency | `gen-x/src/<Main>.ts` top-level imports | Which other generators are pulled in (e.g., HTTP layer for forms) |
| Consumer-side component path | `gen-x/src/fields/<X>.ts` `register` call | What the generated output imports against |
| Capability gate | `gen-x/src/mod.ts` → `isSupported` | Which operations this generator handles |
| Enrichment shape | `gen-x/src/enrichments.ts` | What user options the generator accepts |
| Field-type routing (form generators) | `gen-x/src/schemaToField.ts` | What schema shapes route to which field renderers |

The clone-to-customize philosophy bets that source editing is
preferable to configuration:

- **No config-flag surface to maintain**: stock generators stay simple
- **Full TypeScript safety on your edits**: changes live in TS, get
  checked by `tsc`
- **No "almost-customizable" trap**: instead of waiting for the
  maintainer to add a flag, edit the source

## When each is right

### Install when:

- The stock defaults match your project's conventions
- You only need per-operation overrides (titles, labels, field
  references) — these go through enrichments
- You don't want to maintain a fork
- You want automatic version updates by bumping the JSR pin

### Clone when:

- You need different output paths, identifier names, or peer deps
- You want to add a field type, change a routing pattern, or swap
  an architectural choice
- You're willing to merge upstream changes manually
- You want your codebase to fully own the generator's behavior

### Author new when:

- No existing generator does what you need
- You'd be cloning + heavily rewriting anyway
- The output shape is novel enough that no stock generator is a
  good starting point

## What clone costs

Cloning has real costs:

- **Manual upgrade merges**: when stock evolves, your clone
  diverges. You merge upstream changes by hand or live with the
  divergence.
- **Maintenance burden**: your team owns the cloned generator's bugs.
- **Disk footprint**: source files live in your repo.
- **Build time**: local bundling adds ~300ms per `bundle` (vs zero
  for install).
- **Documentation**: stock-generator docs are written against the
  unmodified version. Your clone may diverge from the docs in subtle
  ways.

The benefit: full control. For "this is a temporary tweak" needs,
install with creative enrichments may be enough. For "this generator
is core to our codebase and needs to fit our style exactly" needs,
clone is right.

## The license partition rationale

The Apache 2.0 / MIT split reflects the customization model:

- **Engine and CLI: Apache 2.0**. Patent grant, contributor license
  requirements. Appropriate for foundational platform code expected
  to have many contributors and downstream patent-sensitive users.
- **Stock generators: MIT**. Permissive, fork-friendly. Appropriate
  for templated code actively encouraged to be cloned and modified.

This is the same logic as shadcn/ui under MIT — components are
meant to be vendored, not configured. Your cloned generators
inherit the MIT terms, which keeps the fork-friendly model intact.

See [licence rationale](../explanation/design-philosophy.md#license-rationale)
in the design philosophy.

## Common questions

### Can I clone and then continue receiving updates?

No. A clone is a one-time copy that you own, so that you can make
edits that upstream does not have. There is no upgrade command. To take
a newer published version, clone again with `--force`, which deletes
the folder and your edits, then redo the edits you still want. This is
the same workflow as shadcn/ui-style vendored components.

### Can a project have both installed and cloned generators?

Yes. They coexist in `deno.json#imports` — install entries use JSR
specifiers, cloned entries use local paths. The bundle process
handles both: `generate` builds one `bundle.js` holding the local
generators and the remote ones alongside.

### Do enrichments work the same for cloned generators?

Yes. Enrichments are runtime config; they apply regardless of
whether the generator source is local or JSR-installed. If you
clone, you can also add new enrichment keys by editing the Valibot
schema in `gen-x/src/enrichments.ts`.

### Is `--force` clone destructive?

Yes. For each named generator that the project already has a clone
of, `skmtc clone --force` deletes its folder, with your edits, and
clones the published version again. Without `--force`, `clone` refuses
such a generator.

### Can two projects share a cloned generator?

Not directly. Each project's clone is its own copy under
`.skmtc/<project>/gen-name/`. If you want to share:

1. Publish your clone to your own JSR scope (e.g.,
   `@myorg/gen-myform`)
2. `skmtc install @myorg/gen-myform` in both projects

The clone-to-customize model assumes the clone is project-local. The
"share across projects" path is publishing your customized version.

### Why is there a core check on clone?

`@skmtc/core` is the engine's public API, and each generator names
the core range that it uses. One bundle holds one core. Sometimes no
single core version satisfies the cloned generator and the project's
generators. Then the bundle loads two copies of core, and generation
writes empty files.

`skmtc clone` reads the core range of each version it downloads and
the ranges of the generators that stay. Then it pins one core
version that satisfies all of them. The clones it replaces do not
count. To move two or more clones to a new core, name them all in one
`clone --force` command.

If no version fits, it stops with exit code 2 before it writes a
file. It names each generator, the core it needs, and which ones are
local generators. `--force` does not change this: it replaces clones,
and it never skips the check.

### Where do the packages of a clone go?

Into the project's `deno.json`. A generator imports packages such as
`@skmtc/lang-typescript` and `valibot`. A clone keeps no pins of them
in its own `deno.json`. Thus one project has one version of each
package, and you change a version in one file.

The clone's own `deno.json` has a record of the pins that it needs,
in `skmtc.imports`. Deno does not read the record. A later
`skmtc clone` reads it, so that command cannot move a package to a
version that a clone in the project does not accept.

`skmtc clone` plans each package that the cloned generators import.
The root gets the highest version that every generator accepts. If no
one version fits, it stops with exit code 2 before it writes a file,
as the core check does. The rules are in the
[clone reference](../reference/cli/clone.md#the-projects-denojson-holds-every-package).

### Where does the source of a clone come from?

`skmtc clone` finds the version on JSR, as `install` does. For an
`@skmtc` generator it then reads the source of that version from the
generator registry, which has one file for each published version.
When the registry does not have the version, or gives no answer, it
reads the source from JSR. Both have the same source for a version:
the release that publishes a version to JSR also writes its registry
file. See
[Where the source comes from](../reference/cli/clone.md#where-the-source-comes-from).

### What does "customization seam" actually mean in source?

A seam is a place where the generator's behavior is parameterised
by a value that the author *could* have made configurable but
chose to hardcode. The hardcode is the seam: editing the hardcoded
value (in your clone) is the customization.

Example: in `gen-shadcn-form/src/base.ts`:

```ts
toExportPath({ operation, enrichments, variant, toWorkspacePath }): WorkspacePath {
  const name = this.toIdentifierName({ operation, enrichments, variant })
  return toWorkspacePath(`@/forms/${name}.generated.tsx`)
}
```

The `'forms'` and `'.generated.tsx'` parts are seams. To put forms
in `'features/'` and use `.tsx` (without `.generated`), edit those
literals in your clone. There's no `config.formsDirectory` flag —
the literal *is* the configurability surface.

## Further reading

- [Generators as packages](generators-as-packages.md) — the JSR distribution layer
- [Why clone-to-customize](../explanation/why-clone-to-customize.md) — design rationale
- [Anatomy of a generator](../authoring/anatomy-of-a-generator.md) — the seams (`base.ts`) and the parts you edit after cloning
- [`skmtc clone` reference](../reference/cli/clone.md)
- [`skmtc install` reference](../reference/cli/install.md)
