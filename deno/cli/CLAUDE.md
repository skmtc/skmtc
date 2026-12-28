# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is the SKMTC CLI - a Deno-based command-line tool for generating code from OpenAPI schemas. It's built using TypeScript and uses the Cliffy CLI framework for command handling and prompts.

## Key Commands

### Development & Testing
- `deno task test` - Run all tests with coverage
- `deno task test:watch` - Run tests in watch mode
- `deno task test:coverage` - Run tests with coverage report
- `deno test path/to/specific-test.ts` - Run a specific test file

### Building & Publishing
- `deno task build` - Build Node.js distribution in ../../packages/cli
- `deno task publish` - Full publish (build + publish to JSR + NPM)
- `deno task publish:deno` - Publish to JSR only
- `deno task publish:npm` - Publish to NPM only (from ../../packages/cli)

### CLI Usage
- `deno run mod.ts` - Run the CLI in interactive mode
- `deno run mod.ts <command>` - Run specific CLI commands

## Architecture

### Core Components

- **mod.ts** - Main entry point that sets up the CLI with all available commands and interactive prompts
- **Manager** (`lib/manager.ts`) - Central management class that handles cleanup actions
- **SkmtcRoot** (`lib/skmtc-root.ts`) - Root workspace manager that handles project creation and discovery
- **Project** (`lib/project.ts`) - Individual project management

### Command Structure

Commands are organized into categories:
- `commands/*` - One module per CLI command (init, create, clone, install, list, remove, generate, bundle, clean, doctor, agent-context, guide, deploy, promote)
- `guide/*.md` - The text that `skmtc guide` prints. A topic starts at a `<!-- topic <id>: <summary> -->` line. After you edit a file, run `deno task build-guide` (from `deno/`) to write `guide/topics.json`, which the CLI imports. Never edit the JSON. Text about how to use the CLI goes here, not in the `skmtc-cli` skill: the guide ships with the binary, so it matches the installed version.
- `cli-reference.json` - The CLI reference that docs.skmtc.dev renders: each entry of `COMMAND_DESCRIPTORS`, its section of the `output` guide topic, and the guide topics that name it. After you change a descriptor or the guide, run `deno task build-cli-reference` (from `deno/`). `deno task bump` writes it again when it changes the CLI version. Never edit the JSON. The CLI does not import it.
- `lint/*` - The linter that `skmtc lint` runs: `skmtc_lint.wasm`, a build of the crate in `skmtc-lint/` at the root of the repository. `lint/README.md` says which build it is and how to put a new one there. Only `lib/lint-wasm.ts` imports it, and only `commands/lint.ts` reaches that module.
- `overlays/*` - The code that applies OpenAPI Overlays: `skmtc_overlays.wasm`, a build of the crate in `skmtc-overlays/` at the root of the repository. `overlays/README.md` says which build it is and how to put a new one there. Only `lib/overlay-wasm.ts` imports it. Only `lib/overlay-headless.ts` and `lib/read-document.ts` reach that module, each through an `import()`: a run with a JSON document and no overlays does not load it. The module also has the YAML reader of the CLI (`skmtc-overlays/src/yaml.rs`), which reads YAML 1.2. `generate` reads a YAML schema with it before generation starts (`withOverlays` in `lib/to-schema-contents.ts`), and sends JSON to the worker or to a deployed stack. `overlay` and `convert` give the YAML text to their modules, which have the same reader. So the three commands give one document the same values. `lint` has its own reader, which reads YAML as Spectral does.
- `convert/*` - The code that converts an OpenAPI document between versions: `skmtc_convert.wasm`, a build of the crate in `skmtc-convert/` at the root of the repository. `convert/README.md` says which build it is and how to put a new one there. Only `lib/convert-wasm.ts` imports it, and only `lib/convert-headless.ts` reaches that module, through an `import()`: only `skmtc convert` loads it. A change to `skmtc-overlays/` changes this build too, because the crate has its JSON value and its readers from that crate.
- `workspaces/*` - Workspace management (serve)
- `lib/*` - Core business logic and utilities

### Interactive UI Architecture

The CLI features a React/Ink-based interactive interface:
- **Main UI** (`components/App.tsx`) - React component using Ink for terminal UI
- **Prompt System** (`prompt/run-prompt.tsx`) - Interactive command selection with React rendering
- **Command Pattern** - Each command has both programmatic and interactive variants

**IMPORTANT**: This project uses Ink CLI to create terminal user interface components. Ink uses special React components designed for terminal rendering (like `<Box>`, `<Text>`, `<Input>`, etc.) instead of HTML elements. When working with React components in this project, NEVER use HTML React components like `<div>`, `<span>`, `<button>`, etc. Always use Ink-specific components from the `ink` and `@inkjs/ui` packages.

### Authentication

The hub commands (`deploy`, `promote`, `push`, `pull`, `project`, `api`) take a
skmtc-hub token: an OAuth token from `skmtc login`, or a personal access token
(PAT). Resolution order: `--token`, then `$SKMTC_HUB_TOKEN`, then the
store written by `skmtc login` (`~/.skmtc/auth.json`, mode 0600).
`api publish` only then tries GitHub Actions OIDC (`lib/github-oidc.ts`):
when `GITHUB_ACTIONS` is `true`, it exchanges the job's OIDC token at the
hub for a linked repository token scoped to the API. `resolveHubAuth`
itself never does this.

`skmtc login` signs in with the OAuth device grant (`lib/device-login.ts`):
it prints a link and a code, the user approves the code at `/login/device`,
and the CLI stores the access token, the refresh token and the expiry.
`resolveHubAuth` refreshes an expired stored token before use. `--with-token`
stores a PAT from stdin instead. `--operator` asks for `admin:control` alone
(a platform admin's control access); identity issues no refresh token for it,
so the token ends after one hour. It is stored in the `operator` entry of
`auth.json`, next to the everyday login at the top level, which stays as it
is. No command sends the operator token: skmtc-hub's operator scripts read it
from the file. `skmtc logout` revokes a browser sign-in's refresh token at
identity (`/oauth2/revoke`), then deletes the store, the operator entry
included.

`--env production|staging|local` (then `$SKMTC_ENV`, then the stored env,
then production) picks the hub. `lib/hub-env.ts` holds each environment's
API and site hosts; the client id, resource and scopes are constants in
`lib/device-login.ts`, registered in skmtc-hub's identity Worker. A stored
token is never sent to another environment.

The `local` and `staging` hubs sit behind Cloudflare Access, each with a service
token of its own. With `CF_ACCESS_CLIENT_ID` and
`CF_ACCESS_CLIENT_SECRET` set, `mod.ts` wraps the global `fetch` once
(`lib/access-token.ts`): each request to an `https` host of `skmtc.co.uk`,
`skmtc.xyz` or `skmtc.net` gets the two `CF-Access-Client-*` headers, and that wrapper follows
the redirects itself so another host never gets them. Access adds its
`CF_Authorization` cookie to the requests it lets through, and identity then
asks for an `Origin`, so `lib/device-login.ts` sends one on its requests.

### Generator System

The CLI supports multiple code generators:
- **Remote Generators** - Fetched from the JSR registry (`JSR_URL`, defaults to `https://jsr.io/`)
- **Local Projects** - Created and managed locally within the SKMTC root directory

Key generator operations:
- `create` - Scaffold a new local generator in a project
- `clone` - Pull generator source into the project for editing
- `install` - Add JSR generators to a project
- `deploy` - Store an immutable stack version on skmtc-hub and deploy it
- `promote` - Point a stack's `production` alias at a deployed version; `deploy` never moves it

## Development Patterns

### Command Pattern
Each command follows a consistent pattern:
- `to<Command>Command()` - Returns Cliffy Command instance
- `to<Command>Prompt()` - Interactive prompt version
- Command logic is separated from CLI setup

### State Management
- File system for persistent storage
- Manager class handles cleanup actions

### Error Handling
- Manager has `success()` and `fail()` methods for cleanup
- Sentry integration for error tracking
- Graceful exit with proper cleanup


## Key Dependencies

### CLI Framework
- `@cliffy/command` - CLI framework for command handling

### UI & Rendering
- `ink` - React for terminal interfaces
- `@inkjs/ui` - UI components for Ink
- `ink-select-input` - Selection input component
- `react` - React for component-based UI

### Core Functionality
- `@skmtc/core` - Core SKMTC functionality for OpenAPI processing
- `@std/*` - Deno standard library modules
- `tiny-invariant` - Runtime assertions

## Project Structure

### Key Directories
- `/lib/` - Core business logic (Manager, SkmtcRoot, Project)
- `/commands/` - CLI command modules
- `/workspaces/` - Workspace operations (serve)
- `/components/` - React/Ink UI components
- `/prompt/` - Interactive prompt system
- `/services/` - API service clients (JSR registry)

## Installing the CLI from local source

Use `deno compile`, **not** `deno install`:

```bash
deno compile --no-check \
  --allow-read --allow-write --allow-net --allow-env --allow-run=deno,sh --allow-sys=homedir --allow-ffi \
  --unstable-worker-options \
  --config /path/to/skmtc/deno/cli/deno.json \
  --include /path/to/skmtc/deno/cli \
  -o ~/.deno/bin/skmtc \
  /path/to/skmtc/deno/cli/mod.ts
```

The scoped permissions (instead of `-A`) match the published install: skmtc
needs read/write/net/env, spawns only `deno` + `sh`, `homedir` to find the
workspace root, and `ffi` for `oxc-parser`'s native binding — no remote
imports. `--allow-ffi` is only exercised when a project has
`settings.anchors.enabled` (or `--anchors`): `generate-local.ts` dynamically
imports `@skmtc/core/Anchors/oxc` on that path only, so most runs never touch
it, but the permission still has to be granted up front for compiled/installed
binaries (unlike `deno run`, they can't prompt at runtime). Without it, a
project that enables anchors fails with `NotCapable: Requires ffi access to
".../@oxc-parser/binding-*/parser.*.node"`. `--unstable-worker-options`
**must** be passed here: `cli/deno.json` carries no `unstable` field, so
without it the compiled binary fails the first `generate` on
`Worker.deno.permissions`. (For a throwaway dev run, `deno run --allow-all`
below is fine — it's ephemeral, not a distributed binary.)

`mod.ts` lazy-loads commands via `await import('@/commands/<name>.tsx')`. The `@/` alias is resolved by `deno publish` at publish time — the JSR-published artifact contains relative paths, which is why `deno install jsr:@skmtc/cli` works. Against local source there is no resolution step, so `deno install` produces a launcher whose runtime cwd cannot resolve `@/` and dynamic imports fail with `Module not found ".../.deno/bin/.skmtc/commands/<name>.tsx"`.

`deno compile --include <cli-dir>` bundles the entire CLI tree at build time, so dynamic alias-imports just work. Cost: the binary is ~175 MB (Deno runtime is bundled in) and you must recompile after editing `mod.ts` or any statically-imported file. For iterative work on a specific command, `deno run --allow-all --config <cli/deno.json> <cli/mod.ts> <args>` picks up edits without recompilation.

## TypeScript

- Do not use `any` types
- Avoid casting with `as` unless absoloutely necessary. Use `as const` is fine
- Import nothing from a barrel of core, types included: not `@skmtc/core` itself, and not a smaller one such as `@skmtc/core/Anchors`. Import each name from the entry point of its own file, such as `@skmtc/core/ParseIssue` or `@skmtc/core/Anchors/sidecar`. If the file has none, add it to `exports` in `core/deno.json`, and point it at the file. Add it to `core/.scripts/build-node.ts` too, but not for a file in `core/anchors`: the npm package has no `Anchors` entry points. `lib/startup-imports.test.ts` checks this in every module that `mod.ts` reaches. Generator source that the CLI writes as text still imports from `@skmtc/core`.

<claude-mem-context>
# Recent Activity

<!-- This section is auto-generated by claude-mem. Edit content outside the tags. -->

### May 6, 2026

| ID | Time | T | Title | Read |
|----|------|---|-------|------|
| #18751 | 11:07 AM | ✅ | Configured all monorepo packages to publish to local JSR instance | ~480 |

### May 9, 2026

| ID | Time | T | Title | Read |
|----|------|---|-------|------|
| #19895 | 9:22 AM | 🔵 | SKMTC CLI architecture and command structure reviewed | ~461 |

### May 12, 2026

| ID | Time | T | Title | Read |
|----|------|---|-------|------|
| #20644 | 8:34 AM | 🔵 | SKMTC architecture - three-phase pipeline and CLI commands | ~812 |
</claude-mem-context>