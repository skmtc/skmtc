# 2026-12-29 — Trigger.dev server routes from TypeSpec

A new operation generator, `gen-api-routes`, written in a clone of
`triggerdotdev/trigger.dev`. TypeSpec emits an OpenAPI document, and the
generator writes the routes of their Remix webapp with their own route
builders. Two areas (queues and schedules, 12 operations) typecheck in
their webapp. The twin was `@skmtc/gen-hono`, with `@skmtc/gen-zod` as the
model peer.

## Knowledge acquired

An operation generator for a server that is not Hono or Express, in a
monorepo that Skmtc did not create.

| # | What I learned | Doc implication |
|---|----------------|-----------------|
| K1 | `toEndpointNameOf({ method, path, infix })` gives the endpoint name from a method and a path, with no `OasOperation`. `toEndpointName` adds the infix `Api`, so a path that starts with `/api` gives `GetApiApiV1Queues`. `infix: ''` gives `GetApiV1Queues`. | `operation.md` section 2 names only `toEndpointName`. Add `toEndpointNameOf` and the `/api` case. |
| K2 | `Maybe` and `nothing` are in `@skmtc/core/Nothing`. `@skmtc/core/Maybe` is not a subpath. | `producers.md` rule 8 uses `Maybe` and `nothing` and names no import. Add the import line. |
| K3 | A projection base already has a field `options` (the caller options). A projection that declares its own `options` field fails with TS2416 and TS4114. | `engine.md`, "Enrichments and options": say that the instance already has `options`. |
| K4 | `operation.extensionFields['x-…']` holds the extensions of an operation as `unknown`. A TypeSpec `@extension("x-…", #{ … })` reaches it unchanged. | `operation.md` section 2 lists no way to read an extension. Add one line. |
| K5 | A definition that a constructor adds with `defineAndRegister` is in the file before the projection's own definition, because the engine adds the projection's when its constructor returns. An accumulator in the same file as the definitions it refers to would read a `const` before it exists. | `engine.md`, "Shapes of generator": say where to create an accumulator that refers to the projection (in `transform`, after `insertOperation`), or put it in another file. |
| K6 | `insertOperation` returns a handle with `toName()` and `definition`, and no export path. To import the definition into another file, call `Projection.toExportPath({ operation, enrichments, variant })` with `entry.toEnrichments(…)`. `gen-express` shows this. | `engine.md`, "Another generator's output": add the export path of your own definition. |
| K7 | `settings.generatedSuffix: ""` removes the suffix that the engine adds. A stock generator that writes `.generated` in its own export path (`gen-zod`) keeps it. | `config-shape` guide: one sentence. |
| K8 | `skmtc clean` deletes each file in the manifest, also a file that was in git before the generator wrote over it. `git checkout` brings it back. | `clean` guide: one sentence for a project that generates over tracked files. |
| K9 | When a subpath of `@skmtc/core` does not exist, `deno check` lists each subpath that does. That list is the fastest index of core's subpaths. | None. |

## Index

| # | Entry | Severity | Status |
|---|-------|----------|--------|
| 1 | Generated imports always end in `.ts`, and no setting changes it | friction | open |
| 2 | `gen-zod` does not render a schema `default`, so a server default moves into the handler | friction | open |
| 3 | `skmtc init` made the project in an ancestor's `.skmtc`, not in the folder I ran it in | friction | open |
| 4 | A target with one file for each path (Remix) does not fit one definition for each operation | friction | open |
| 5 | A response union of `ApiResponse<Status, Body>` keeps the handler on `Response` | win | open |

---

### 1. Generated imports always end in `.ts`, and no setting changes it [friction]

Every generated file, in a webapp with `moduleResolution: "Bundler"` and in
a package that builds to ESM and CommonJS.

**What happened:** Each import between generated files, and each import of
a hand-written file, renders with its extension:
`import { queue } from "@/types/queue.generated.ts"`. Their webapp has no
`allowImportingTsExtensions`, so each import is TS5097 until a tsconfig
sets it. Their `packages/core` writes `.js` in each import and builds with
tshy. A generated file there would typecheck and would not build. I
searched `deno/lang-typescript/src` and the settings reference for a
setting and found none.

**My assumption:** A setting gives the extension of an import specifier
(`.ts`, `.js` or none), or the engine follows the package.

**Why it matters:** The output must land in a codebase that exists. The
extension of an import is a rule of that codebase, the same as its alias.
`settings.packages` already lets the alias differ for each package. The
extension has no such place.

Thus the consumer must change a compiler setting to accept the output. A
package that emits `.js` cannot take the output at all. This stopped a
second generator (an SDK client in `packages/core`) before I wrote it.

**Possible fixes:** unresolved — needs reflection. It could be a key of
`settings`, a key of each `packages[]` entry, or a rule read from the
project's tsconfig.

**Version anchor:** `@skmtc/core@0.82.0`, `@skmtc/lang-typescript@0.20.19`,
CLI 0.23.33

**Status:** open

### 2. `gen-zod` does not render a schema `default`, so a server default moves into the handler [friction]

The schema of a query parameter and of a body property, both with a
default.

**What happened:** The document has
`{ "$ref": "#/components/schemas/RetrieveQueueType", "default": "id" }` for
a query parameter, and the same default on a body property. `gen-zod`
writes `type: retrieveQueueType.optional()`. Their hand-written schema was
`RetrieveQueueType.default("id")`. The handler now reads
`type = "id"` itself.

**My assumption:** `gen-zod` writes `.default("id")`, or the skill says
that `gen-zod` leaves defaults out.

**Why it matters:** A client schema can ignore a default. A server schema
cannot: the default is what the server does when the caller sends nothing.
When the generated schema drops the default, a person writes the rule a
second time by hand. The generator is there to remove that kind of copy. I
did not check if `gen-zod` drops the default for each schema or only
beside a `$ref`.

**Possible fixes:** unresolved — needs reflection. A `default` option on
`toZodValue`, like `coerce`, is one form.

**Version anchor:** `@skmtc/core@0.82.0`, `@skmtc/gen-zod@0.6.23`

**Status:** open

### 3. `skmtc init` made the project in an ancestor's `.skmtc`, not in the folder I ran it in [friction]

Setup, in a repository cloned into a folder whose parent is a Skmtc root.

**What happened:** `cd skmtc-root/trigger.dev && skmtc init api apps/webapp/app --json`
created `skmtc-root/.skmtc/api`. The JSON result gives `projectName` and
`basePath`, and no path of the root it chose. The `install` that followed
printed `bundlePath`, and that is where I saw the wrong root. I moved the
folder and made `trigger.dev/.skmtc` by hand.

**My assumption:** The folder I run `init` in is the Skmtc root. The
`setup` guide says `cd path/to/your-app  # this becomes the Skmtc root`.
That is true only when no ancestor has `.skmtc`.

**Why it matters:** The command wrote into a workspace that the task did
not concern, and its result did not say where. An agent that does not read
a later result leaves a project in the wrong repository.

**Possible fixes:** unresolved — needs reflection. The result of `init`
could name the root. The guide could give the case of an ancestor root.
`init` could take the root as a flag.

**Version anchor:** CLI 0.23.33

**Status:** open

### 4. A target with one file for each path (Remix) does not fit one definition for each operation [friction]

The Remix route file, which exports one `loader` and one `action` for a
path.

**What happened:** Remix reads a route from one file for each path. `GET`
is its `loader`. Every other method shares its one `action`. An operation
projection is one definition for one operation. Thus two operations on a
path (`PUT` and `DELETE`) both want the name `action` in one file. The
engine would give the second a counter (`action2`), which Remix does not
read.

What I built has two parts. Each operation is a projection in a file of
its own. The Remix file holds two accumulators (`loader`, `action`) that
import the routes. `transform` creates them after `insertOperation`. A
hand-written `byMethod` picks the action by the request's method.

This is the shape of `gen-hono` (a route for each operation, and an app
that mounts them), so it works. It gives two files for an operation where
their code has one.

**My assumption:** The engine has a shape for a named export that two or
more operations share, by method. Or the skill says that the mount shape
is the answer for such a target.

**Why it matters:** Routers that read routes from files are common (Remix,
Next.js route handlers, SvelteKit, Nitro). Each of them groups operations
by path and gives each method, or each kind of method, a fixed export
name. The Index shape is the nearest, and its members are properties and
methods of one declaration, not named exports of a file.

**Possible fixes:** unresolved — needs reflection.

**Version anchor:** `@skmtc/core@0.82.0`, `@skmtc/lang-typescript@0.20.19`

**Status:** open

### 5. A response union of `ApiResponse<Status, Body>` keeps the handler on `Response` [win]

The type of a hand-written handler.

**What happened:** `gen-hono` types a handler's result as plain data,
`{ status: 200; body: … } | { status: 404; body: … }`, and the generated
route makes the response. I copied that first. The owner said that a
generator is a first version that a project changes, and that the handler
must still return a `Response`. The second form:

```ts
// hand-written, once
type ApiResponse<Status extends number, Body> = Omit<Response, 'status' | 'json'> & {
  readonly status: Status
  json(): Promise<Body>
}

function reply<const Status extends number, const Body>(
  status: Status, body: Body, init?: Omit<ResponseInit, 'status'>
): ApiResponse<Status, Body>

// generated, for each operation
type GetQueueResponse =
  | ApiResponse<200, z.input<typeof queue>>
  | ApiResponse<404, z.input<typeof errorBody>>
```

The handler writes `return reply(404, { error })`. Each of these faults
fails to compile:

- a status the operation does not name
- a wrong body
- a body that lacks a field
- the body of another status

Headers go in `init`.
The generated route passes the handler to the builder with no wrapper.

The type needs `Omit`. With `Response & { json(): Promise<Body> }` the two
`json` signatures are overloads. The one that returns `Promise<any>`
matches any body, so TypeScript does not check the body.

**Why it matters:** An agent that clones `gen-hono` for a server that
exists will take the data form. It will then report "handlers must change
shape" as a cost of the generator. That cost is a choice. A server whose
handlers return a `Response` (Remix, Next.js, a Worker's `fetch`) can keep
them, and still get a union that the status tells apart.

**Possible fixes:** unresolved — needs reflection.

**Version anchor:** `@skmtc/core@0.82.0`, `@skmtc/gen-hono@0.1.10` (the twin)

**Status:** open

---

## Priority for docs/skills

| Rank | Entry | Why it matters | Action path |
|------|-------|----------------|-------------|
| 1 | #1 — Generated imports always end in `.ts` | It decides if generated code can land in a package that exists, and it stopped a second generator. | Skmtc code (a setting), then the settings reference |
| 2 | #5 — A response union of `ApiResponse<Status, Body>` | Without it, a server generator for a codebase that exists asks for a handler shape that the codebase does not use. | Skill update: `operation.md`, as a second form beside `gen-hono`'s |
| 3 | K1 to K6 — six signatures I found by reading a twin or by a failed check | Each cost one cycle, and each is one line in a reference. | Skill update: `operation.md`, `producers.md`, `engine.md` |
