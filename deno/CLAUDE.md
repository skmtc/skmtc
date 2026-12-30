# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

SKMTC is a Deno-based monorepo that generates code artifacts from OpenAPI v3 documents. It consists of a core library for schema processing and a CLI tool for interactive code generation.

Add an output language: read docs/contributing/add-a-language.md

## Key Commands

### Root Workspace
```bash
# Release: cascade version bumps + publish in dependency order (see "Releasing")
deno task release

# Run tests across workspace
deno test

# Format code across workspace  
deno fmt

# Lint code across workspace
deno lint

# Type check
deno check mod.ts
```

## Releasing

**Always release through `deno task release` (the `.scripts/release.ts`
cascade). Never publish a workspace package by hand with `deno publish` /
`deno task publish`** — manual publishing skips the cascade and silently
leaves downstream `@skmtc/*` consumers pinned to the old version.

The canonical flow:

1. Bump the `version` of **only** the package(s) whose source you directly
   changed, with `deno task bump <package>` (cascades pins + dependent
   versions). Leave downstream consumers alone.
2. Commit and merge to main — the `Publish` workflow runs `deno task release`
   automatically on every merge (no-op when nothing is pending), except a
   merge that touches only paths in its `paths-ignore` list (retros, notes,
   assets, root docs). After a Publish that failed past the version check,
   re-run it with `workflow_dispatch`; a later retro-only merge will not retry
   it. A failed version check needs a new PR instead (see "Version check"). Running
   `deno task release` locally from `skmtc/deno/` does the same against the
   ambient `JSR_URL` registry.

The script then, against the JSR registry as the source of truth:
- treats any package whose `deno.json` version is **not yet published** as a
  direct release;
- **cascades** — every workspace package that depends (directly or
  transitively) on a releasing package gets its `@skmtc/*` import ranges
  rewritten to `^<new version>` and its own version bumped (see "Cascade
  level");
- publishes in dependency order so a dependency is live before its dependents
  resolve against it.

**Cascade level:** a breaking bump of a dependency gives each dependent a
breaking bump too, through the whole tree. A breaking bump is a minor before
1.0, and a major from 1.0. So core `0.84.0` → `0.85.0` takes each `0.x`
dependent to its next minor. A patch of a dependency stays a patch in each
dependent. A package with more than one reason to bump gets the largest bump.
Our minors contain breaking changes, and `^0.20.19` accepts each later `0.20.x`.
Thus a patch of `lang-typescript` that needs a new core minor would break old
generators. `bump` and `release` share this rule: `toCascadeStep` in
`.scripts/release.ts`.

Published packages declare `@skmtc/*` dependencies as caret ranges
(`jsr:@skmtc/core@^0.29.0`), never exact versions: two packages released a
patch apart must resolve one copy of core, or generation writes empty files
(#153, #165). The project `deno.json` the CLI writes keeps exact pins — the
readers in `cli/lib/doctor-headless.ts` return the lower bound of the CLI's
own ranges.

Flags: `--reinstall-cli=none|local-compile|jsr-install` controls whether the
local `skmtc` binary is rebuilt when `@skmtc/cli` is part of the release
(default `none`, which just prints the install command).

**Private packages:** a workspace member with `"private": true` in its
`deno.json` (npm semantics) still participates in the cascade — its
`@skmtc/*` pins are rewritten and its version bumped like any other
dependent, and `deno task bump` works on it — but `release` never
registry-checks or publishes it. Used for packages that don't exist on
public jsr.io (such as `mcp`);
publish those manually to the local/private JSR mirror when needed. The
release fails fast if a publishable package pins a private one. To start
publishing a private package on jsr.io: create it
(`https://jsr.io/new?scope=skmtc`), link this GitHub repo in its package
settings (OIDC), then drop the flag.

**Bump without publishing (`deno task bump`):** when CI does the publish (the
`Publish` workflow runs the cascade), do step 1 with `deno task bump <package>
[--minor|--major] [--dry-run]` instead of hand-editing `deno.json`. It performs
the **same cascade as release** — bumps the named package(s) and rewrites every
downstream `@skmtc/*` range + bumps each dependent across `deno/` — but only
edits the `deno.json` files; it never queries the registry or publishes. Commit
and merge the result; CI then sees the bumped versions as unpublished and ships
them. A package may be named by its directory (`core`) or full name
(`@skmtc/core`).

**Version check (`deno task version-check --base origin/main`):** CI runs it on
every pull request. It fails when a publishable package has changed files (not
counting its `deno.json` and its test files) and its version equals the base's,
is lower than the base's, or is already on JSR. Two branches bumped from the
same base pick the same version and merge without a conflict, so rerun
`deno task bump <package>` after you merge main. The `Publish` workflow also
runs it after each merge, against the commit main was at before the push, and
fails before anything publishes. The fix is then a new PR that runs
`deno task bump <package>`; its merge publishes everything still unpublished.
The check also fails when a package's `@skmtc/*` range moved to a new breaking
line (`^0.84.0` → `^0.85.0`) but its own version did not. This includes private
packages. The message gives the `deno task bump` command that fixes it.
Re-runs and `workflow_dispatch` skip the check. It needs the network and git
history, so it is not part of `deno task check`.

**Cascade trigger caveat:** the cascade fires only for dependents of packages
that are *pending* on the registry. If you publish a dependency manually, that
trigger is spent — re-running `release` will report "nothing to publish" while
downstream pins stay drifted. To recover, bump the directly-affected
consumer's `version` by hand and run `release` again; the cascade picks up the
rest.

### Core Library (`/core/`)
```bash
# Build and publish to both JSR and NPM
deno task publish

# Build for NPM (in ../../packages/core)
deno task build

# Publish to JSR only
deno task publish:deno

# Publish to NPM only
deno task publish:npm

# Run tests
deno test

# Run specific test
deno test path/to/test.ts
```

**A new npm dependency of core needs the root `pnpm-lock.yaml` too.** The npm
build installs with a frozen lockfile in CI. After you add an `npm:` import to
`core/deno.json`, run `deno task build` in `core/` and commit the change to
`pnpm-lock.yaml` in the same PR. Do not commit the change that the build makes
to `deno/deno.lock`. Without the lockfile, JSR gets the release and the npm
publish fails (core 0.85.1, `@valibot/to-json-schema`).

### CLI (`/cli/`)
```bash
# Publish to JSR
deno task publish

# Run CLI interactively
deno run mod.ts

# Run specific command
deno run mod.ts <command>
```

## Architecture

### Monorepo Structure
- `/core/` - Core SKMTC library for OpenAPI schema processing
- `/cli/` - Command-line interface for interactive code generation
- `/mcp/` - MCP (Model Context Protocol) server implementation
- `/server/` - Server components

### Core Library Architecture

The core follows a three-phase pipeline:

1. **Parse Phase** (`ParseContext`): OpenAPI v3 JSON → internal OAS objects
2. **Generate Phase** (`GenerateContext`): OAS objects → generator artifacts 
3. **Render Phase** (`RenderContext`): Artifacts → `{ path: content }` map (no formatter runs in-pipeline; host writes to disk after worker returns)

Key components:
- **Context System** (`context/`) - Pipeline orchestration with logging/tracing
- **DSL Layer** (`dsl/`) - Code generation domain-specific language
- **OAS Processing** (`oas/`) - OpenAPI schema handling with `allOf` merging
- **Generator System** - Pluggable architecture for different output targets

### CLI Architecture

The CLI uses Cliffy framework with these patterns:
- **Manager** (`lib/manager.ts`) - Central management with Deno KV storage
- **Command Pattern** - `to<Command>Command()` and `to<Command>Prompt()` functions
- **Generator System** - Multiple code generators (Shadcn, MSW, Tanstack Query, etc.)
- **Authentication** - Supabase integration with local KV storage

## Development Standards

### Import Rules (from Cursor rules)
- MUST import `@std` dependencies from JSR (not npm)
- MUST use latest versions when adding imports
- MUST use `type` keyword when importing types

### Code Organization

`cli/` subdirectories:
- `commands/` - One file per CLI subcommand (`init`, `clone`, `install`, `generate`, etc.)
- `lib/` - Shared CLI utilities (`manager.ts`, `generator.ts`, `bundle-headless.ts`, `doctor-headless.ts`)
- `auth/` - Supabase authentication
- `components/` - Ink/React terminal-UI components
- `prompt/` - Interactive prompt system
- `services/` - Generated API service clients (used by the CLI itself)
- `workspaces/` - Workspace operations (generate, serve, runtime-logs)
- `deploy/` - Deploy commands
- `tasks/` - Deno-task helpers
- `tests/` - Test fixtures
- `types/` - CLI-specific type definitions

`core/` subdirectories (separate package):
- `context/` - `ParseContext`, `GenerateContext`, `RenderContext`, `CoreContext`
- `dsl/` - `Identifier`, `SnippetBase`, the neutral bases (`DefinitionBase`/`CodeFileBase`/`ImportBase`/`ReExportBase`), projection-base factories (concrete `TsFile`/`TsImport`/`TsDefinition` live in `lang-typescript/`)
- `oas/` - OpenAPI v3 schema types and parsing
- `run/` - `toArtifacts`, `toV3JsonDocument` entry points
- `helpers/` - Naming and string utilities
- `types/` - Manifest, Settings, branded types

### Key Dependencies
- `@cliffy/command` & `@cliffy/prompt` - CLI framework
- `@skmtc/core` - Core functionality
- `@std/*` - Deno standard library (from JSR)
- `valibot` - Schema validation

## Entry Points

- Root: `deno.json` with workspace configuration
- Core: `core/mod.ts`, `core/run/toArtifacts.ts`
- CLI: `cli/mod.ts`
- MCP: `mcp/mod.ts`
- Server: `server/mod.ts`

## Instructions

- Always run a type check using `deno check ./**/*.ts ./**/*.tsx` at the end of session to verify results
- `deno task check` runs the full CI suite locally (doc-sync + the function call counts of `deno task check-work` + workspace type-check & tests). The tests run through `deno task test:all`: every folder but `cli/` with `--parallel` (`deno task test:rest`), then `cli/` through `deno task test:cli` (`.scripts/test-cli.ts`), which runs the `cli` test files in several `deno test` processes at a time: the largest files with a process each, the rest in batches. Many `cli` tests call `Deno.chdir` or set environment variables, which change the whole process, so they fail as threads of one process under `--parallel` and pass in separate processes. Some read a CLI subprocess's output on a timer: if one fails only under load, run with `--jobs=1` to check. A new top-level `exclude` in `deno.json` must also go into the `--ignore` list of `test:rest` and `test:coverage`: `--ignore` replaces it. One under `cli/` must also be left out by `findTestFiles` in `.scripts/test-cli.ts`, which finds the `cli` test files itself. A version-controlled `pre-push` hook (`<repo>/.githooks/pre-push`) runs it before every push so failures surface locally, not in GitHub Actions. Enable it per-clone with `git config core.hooksPath .githooks`. It takes several minutes. Let it finish, and never skip it.
- Use absolute import paths prefixed with `@/`, not of relative path imports
- **Update the docs in the same PR as the code.** A change to behaviour that `docs/` describes (the reference and concept pages, and the skills under `docs/skills/`) updates those pages in the PR that makes the change. Before you open the PR, grep `docs/` for each identifier, setting, issue type and message you added, changed or removed, and edit each passage that no longer holds. A reviewer treats a stale passage as a finding, the same as a bug.

## Deno 2.9 dependency age gate (three faces, one cause)

Deno ≥ 2.9 refuses to resolve a dependency version published in the last
24 hours by default (`--minimum-dependency-age`, unstable). Because
`@skmtc/*` publishes on every code merge to main, a just-released version
ALWAYS trips it on jsr.io. It shows up three different ways:

| resolution | symptom |
| --- | --- |
| exact pin (project `deno.json`, `deno bundle`) | hard error naming the policy on ≥ 2.9.3; on 2.9.0–2.9.2 the misleading `Do not know how to load path: deno:jsr:@skmtc/…` |
| unpinned (`deno install jsr:@skmtc/cli`) | **silent** — resolves the previous version and reports success |
| existing lockfile | keeps the older resolution; clearing the lock without the flag lands on it again |

The silent one is the dangerous one: the install succeeds, `skmtc
--version` reports the older version truthfully, and a fresh release
looks like it never published.

`deno/cli/lib/dependency-age.ts` is the single source, and the invariant
is "goes through this module", not "through one function in it": every
`deno` subprocess the CLI spawns splices `toDependencyAgeArgs()`, and
every `deno install` the CLI or the docs PRINT is built here —
`toCliInstallCommand()` for the global CLI, `toProjectInstallCommand()`
for a project directory, `toJsrReinstallCommand()` (in
`.scripts/release.ts`) for the just-published pin. A printed command
without the flag hands the reader a recovery step that reproduces the
failure. `skmtc doctor`'s
`cli-version-current` check compares the running CLI against the
registry and names the gate when the newest release is inside the
window.

One printed `deno` command is deliberately outside the invariant:
`cli/workspaces/serve.node.tsx` prints `deno run jsr:@skmtc/cli serve …`
from the **Node.js** build, where `Deno.version` does not exist — every
helper in `dependency-age.ts` defaults to it, so routing this one
through the module would throw a `ReferenceError` in the environment
that prints it. The exposure is the mild face of the gate (an unpinned
`deno run` resolves the previous release and runs it) rather than the
hard error, and the message is a "you are on the wrong runtime" pointer,
not a recovery step. Leave it hard-coded; do not "fix" it by importing
the module.

Other escape hatches: deno ≤ 2.8, or `"minimumDependencyAge": "0"` in
the relevant `deno.json` (this workspace sets it; generated project
configs deliberately do NOT — that is the user's file). Verified
2026-07-12, extended 2026-08-07 — write-up in
`deno/docs/friction-log/2026-07-12-docs-journey-program.md` entry 6.

Use US English spelling in code, prose and documentation

<claude-mem-context>
# Recent Activity

<!-- This section is auto-generated by claude-mem. Edit content outside the tags. -->

*No recent activity*
</claude-mem-context>