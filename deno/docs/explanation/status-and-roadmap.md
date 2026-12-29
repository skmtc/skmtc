# Status and roadmap

> What's stable, what's active, what's experimental — and what's
> known to be broken or incomplete.

## The question

When picking up Skmtc, two things matter: which components can
you depend on, and which are still settling? This doc maps the
component landscape and names the known limitations explicitly
so users aren't surprised.

## The short answer

The engine (`@skmtc/core`) and CLI are **stable**. Stock
generators range from **stable** (gen-typescript, gen-zod,
gen-msw, gen-shadcn-form) through **active** (the
tanstack-query-* family, gen-shadcn-select/table) to
**experimental** (gen-arktype, gen-supabase-hono, gen-express).

The project is **locally developed** — there's no
external-contribution flow yet. Breaking changes are managed by
the project owner; semver applies but pre-1.0 expectations apply.

## Component status

### Engine (`@skmtc/core`)

**Stable.** The engine API (context classes, DSL primitives,
projection-base factories) is well-shaped and unlikely to change
in non-additive ways. Cloned generators depend on this API
directly, so its stability is load-bearing.

**Versioning:** semver. Major-version bumps are reserved for API
breaks. Minor and patch follow the usual conventions.

**What's still evolving:** internal implementation details (parse
phase optimizations, render output ordering) may change between
patch versions without API impact.

### CLI (`@skmtc/cli`)

**Stable.** Command surface (`init`, `clone`, `install`,
`generate`, `bundle`, `doctor`, `agent-context`, etc.) is well-
shaped.

**What's still evolving:** the JSON output schemas may extend
(adding fields is safe; removing or renaming is a breaking
change and follows semver).

### Stock generators

Stock generators are at varying maturity levels. The categories
below reflect observed activity and stability, not formal
maintenance commitments.

#### Stable

Battle-tested across multiple consumer projects. API and output
shape unlikely to change significantly.

- **`@skmtc/gen-typescript`** — TS type aliases. Mature scalar
  mapping, well-shaped output.
- **`@skmtc/gen-zod`** — Zod schemas. Mature per-variant
  dispatch, well-shaped modifier composition.
- **`@skmtc/gen-msw`** — MSW handlers + shared route list.
  Demonstrates the shared-aggregate pattern at production
  quality.
- **`@skmtc/gen-shadcn-form`** — React forms. The most
  architecturally complex stock generator; cross-generator
  composition is well-exercised here.

#### Active

In use, but the output shape and enrichment surface are still
evolving. Cloning is reasonable; expect to merge upstream
changes occasionally.

- **`@skmtc/gen-tanstack-query-fetch-zod`** — fetch-based hooks.
  Stable shape; transport details (error handling, retries) may
  evolve.
- **`@skmtc/gen-tanstack-query-supabase-zod`** — Supabase
  transport variant.
- **`@skmtc/gen-shadcn-select`** — searchable select component.
- **`@skmtc/gen-shadcn-table`** — data table component.

#### Experimental

Recent additions or less-exercised generators. Clone for
specific projects but expect more frequent shape changes.

- **`@skmtc/gen-arktype`** — ArkType validation. Smaller user
  base than gen-zod; some edge cases may be undercovered.
- **`@skmtc/gen-valibot`** — Valibot validation. Similar maturity
  to gen-arktype.
- **`@skmtc/gen-express`** — Express route stubs. Demonstrates
  the shared-singleton pattern; specific output style still
  evolving.
- **`@skmtc/gen-supabase-hono`** — Hono routes for Supabase Edge.
  Similar to gen-express in maturity.
- **The generators of the other output languages** — younger than
  the TypeScript generators, with less use. For each language
  package and generator, and its release status, see
  [Languages and generators](../reference/languages.md).

### GraphQL input removed

Skmtc reads only OpenAPI documents.
The project owner removed GraphQL input from the engine on 2026-11-29.
No stock generator used that input. But the engine loaded its parser
package on every run, also for OpenAPI input. That package was about
341 KiB of the 1.3 MB core bundle and added about 40 ms to module load.
Git history keeps the removed GraphQL code if it is necessary again.

## Known limitations

These are observed gaps and edges that users should be aware of.

### Known gap — integrity of `insert` with a `schema`

A generator can build a schema itself, such as an object of the
parameters of an operation. It inserts the schema with
`insert({ projection, schema, name })`. The cache key then uses the
`name` that the caller gives.

The integrity gap: the engine compares only that name. Two calls with
different names for one schema produce two definitions. Two calls with
one name for two schemas in one file get one definition. Refs converge
cleanly, and the schema of each body and response is a ref.

**Mitigation:** generator authors insert with `ref` when a ref exists.
For a schema that they build, they make `name` from the name of
their own projection.

See [how idempotency works](how-idempotency-works.md#schemas-that-a-generator-builds)
for the deeper discussion.

### Cascade pruning removes whole operations

When a component has a parse error, `removeErroredItems` removes
the component and all items that reach it, at all depths. It also
removes an operation that reaches it only through a response, when
the generators do not use that response.

**Mitigation:** each removed item has an `INVALID_DEPENDENCY_REF`
issue that names the root error. Correct that error and the
removed items come back.

### Render does not format output

No formatter (Prettier, Biome, `deno fmt`, or otherwise) runs
inside `@skmtc/core`. The Render phase is pure serialization —
it stringifies the file map and returns the result unmodified.

The host formats after the run, if you ask it to. The CLI has
[`settings.format`](../reference/settings/client-json-schema.md#settingsformat-optional),
and `createServer` has a `formatter` argument. Both use
[`@skmtc/format`](../../format/README.md), which formats TypeScript,
Go and Python. The default is no formatting.

**Mitigation:** for another language, or for a style of your own, run
your formatter after `skmtc generate`.

### Same-name collisions

If two generators independently produce a definition with the
same `(name, exportPath)` key, behavior depends on the insertion path:

- **Driver path** (the usual flow, `insert` with `ref`, `operation` or
  `webhook`): the second writer throws
  `Registered definition mismatch: '<name>' in file '<exportPath>'.
  Cached key '<key>' does not match new key '<key>'`. The collision
  is loud, not silent — see `affirmDefinition` in the three Drivers.
  Two models or two operations with one name are the exception. By
  default the second gets a counter and a `DUPLICATE_NAME` warning
  (`settings.generate.deduplicate`).
- **Bare `register({ definitions })` path** (less common — direct
  use of the low-level API): silent **first-write-wins** via
  `Map.has`. The second is dropped with no diagnostic.

In practice the Driver path catches most collisions. The bare-register
sharp edge is what to watch for if you call `context.register` directly.

**Mitigation:** prefer `insert` with a `ref` or an `operation`, so
collisions throw.
During development, watch for the "Registered definition mismatch"
error (Driver path) or missing artifacts "that should be there"
(bare-register path).

### No incremental builds

Every `skmtc generate` is from cold. The engine doesn't compare
against previous output or skip unchanged operations.

For typical schemas (dozens to low hundreds of operations) this
is fine — generation takes seconds. For very large schemas
(thousands of operations) it'd be a problem.

**Mitigation:** none in the engine. If you have very large
schemas, consider partitioning into multiple Skmtc projects.

### Worker payload size

The Worker bundle includes all peer dependencies the generators
reference. For projects with many generators (especially heavy
validation), the bundle can grow into multiple megabytes,
slowing Worker spawn.

**Mitigation:** measure the bundle on disk —
`wc -c "$(skmtc bundle <project> --json | jq -r .bundlePath)"`.
`bundle --json` itself returns only `{ type, projectName, bundlePath }`;
the size has to come from `stat`/`wc -c` against the path. If the bundle is
unreasonably large, remove unused generators.

## On the roadmap

These are speculative; treat them as direction-of-travel, not
commitments.

- **Improved cascade pruning** — multi-hop dependent removal so
  partial-state surprises don't surface.
- **More languages in `@skmtc/format`** — it formats TypeScript, Go
  and Python today.
- **Bundle size improvements** — tree-shaking generator code more
  aggressively.
- **Better diagnostics for same-name collisions** — log a
  warning when two generators converge on the same
  `(name, exportPath)` key.

The roadmap reflects user-facing improvements. Internal
refactorings (engine API tidying, performance) happen
opportunistically and don't appear here.

## Breaking-change policy

- **Engine and CLI:** follow semver strictly. Breaking changes
  bump the major version. Deprecation warnings precede major
  bumps where possible.
- **Stock generators:** may break independently of the engine.
  Pin via JSR lockfile if you depend on a specific output shape.
  Cloned generators are insulated from upstream breaking changes
  by virtue of being copied.
- **`skmtc.config.json` schema:** additive changes are safe.
  Field-removal or semantic changes follow the engine's semver.
  Migration notes accompany breaking changes when they happen.

The clone-to-customize model means stock-generator breaking
changes have a smaller blast radius than they'd have in a
configuration-driven tool. Users who've cloned are insulated;
users on stock get the upgrade when they explicitly bump.

## See also

- [Design philosophy](design-philosophy.md) — the principles that
  shape what's prioritized
- [How idempotency works](how-idempotency-works.md) — context for
  the gap of the schema form and the same-name collision limitation
- [Comparison to other tools](comparison-to-other-tools.md) —
  how Skmtc's maturity compares to other codegen tools
- [API: toArtifacts](../reference/api/to-artifacts.md) — the
  engine entry point whose API is part of the stable contract
