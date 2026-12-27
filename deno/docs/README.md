# Skmtc

Skmtc writes idiomatic source code from an OpenAPI document. For TypeScript, it writes types, validators, query hooks, mocks, forms, and server routes — all from one schema, in one run, all consistent with each other. For the other languages, [Languages and generators](reference/languages.md) gives what each released generator writes.

```bash
curl -fsSL https://skmtc.dev/install | sh
skmtc init my-api ./
skmtc install @skmtc/gen-typescript @skmtc/gen-zod @skmtc/gen-tanstack-query-fetch-zod my-api
skmtc generate my-api ./openapi.json
```

On Windows, install in PowerShell with `irm https://skmtc.dev/install.ps1 | iex`.

## Where to start

- **[Consuming generators](using/)** — install generators, configure them, generate. **Start here.** Consuming generators never requires writing one: you install generators the way you install packages, and configure them with JSON. Most teams stop there.
- **[Authoring generators](authoring/)** — clone, customize, or write generators. A deeper topic, and entirely optional — reach for it when stock defaults don't match your conventions. The [Authoring generators](#authoring-generators) section below shows what makes it tractable when you do.

If you're not sure which applies, keep reading this page for the overview, then pick a tree.

---

## What you get

Given an OpenAPI operation:

```yaml
paths:
  /users:
    post:
      operationId: createUser
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [name, email]
              properties:
                name: { type: string }
                email: { type: string, format: email }
                role: { type: string, enum: [admin, user] }
```

…Skmtc produces (with the right generators installed) five coherent artifacts:

| File | Generator | Purpose |
|---|---|---|
| `CreateUserBody.ts` | gen-typescript | Request body type |
| `createUserBody.ts` | gen-zod | Runtime validator |
| `services/useCreateUser.generated.ts` | gen-tanstack-query-fetch-zod | Mutation hook |
| `forms/CreateUserForm.generated.tsx` | gen-shadcn-form | Wired React form |
| `mocks/createUser.ts` | gen-msw | Test handler |

One schema, five files. Add a field, regenerate, all five update consistently. Full example: [`using/recipes/full-stack-typescript-app.md`](using/recipes/full-stack-typescript-app.md).

---

## When to use Skmtc

**Strong fit:**
- You have an OpenAPI document as your contract.
- You need *multiple* artifact types from that schema.
- You want generated code committed to your repo (readable, grep-able).

**Probably overkill:**
- You only need types → [`openapi-typescript`](https://github.com/openapi-ts/openapi-typescript).
- You only need a typed fetch client → [`@hey-api/openapi-ts`](https://heyapi.dev/).
- Your schemas are dynamic at runtime → a runtime renderer.

**Wrong tool:**
- You can't install Deno (the CLI runs on Deno; output runs anywhere).
- No released generator writes your language or your library. [Languages and generators](reference/languages.md) lists the generators of each language.

See [`explanation/comparison-to-other-tools.md`](explanation/comparison-to-other-tools.md).

---

## Quick start

1. Install the CLI: `curl -fsSL https://skmtc.dev/install | sh` (on Windows, in PowerShell: `irm https://skmtc.dev/install.ps1 | iex`)
2. Create a project: `skmtc init petstore src/generated`
3. Install a generator: `skmtc install @skmtc/gen-zod petstore`
4. Generate: `skmtc generate petstore https://petstore3.swagger.io/api/v3/openapi.json --save` (`--save` stores the schema, so the next run is `skmtc generate petstore`)

With a coding agent, paste the [setup prompt](https://github.com/skmtc/skmtc#set-up-with-an-agent) from the repo README. It runs the same commands in your project.

Full walkthrough: [`using/tutorials/01-your-first-generation.md`](using/tutorials/01-your-first-generation.md).

---

## How it works

```
CLI: Bootstrap → Pre-parse OAS ──┐
                                 │
Worker:        Parse → Generate → Render
                                 │
CLI:    ◀──────── Persist files ◀┘
```

- **Parse:** schema → typed object model; per-item failures isolated.
- **Generate:** walk generators; memoized Drivers coordinate cross-generator dependencies.
- **Render:** serialize to `{ path: content }` strings. (No formatter — the format is a separate step after the run.)

This is not the codegen you know: a file is a keyed map of definitions, not a text buffer, and every generator either creates or reuses its dependencies — which is why generation order can't affect output. See [`concepts/definitions-and-files.md`](concepts/definitions-and-files.md) for the mechanism in one page.

Generators are TypeScript classes you `install` from JSR or `clone` into your project for editing. See [`concepts/the-three-phases.md`](concepts/the-three-phases.md).

---

## The customization model

| | **Install** | **Clone** |
|---|---|---|
| Command | `skmtc install @skmtc/gen-zod` | `skmtc clone <project> -g @skmtc/gen-zod` |
| Source | JSR (remote) | local to your project |
| Customization | Enrichments only | Edit any code |
| When | Stock defaults are fine | You need different paths, naming, or peer deps |

Same philosophy as shadcn/ui: not a configurable dependency, but vendored source you own. See [`concepts/clone-vs-install.md`](concepts/clone-vs-install.md).

---

## Authoring generators

You don't need this section to use Skmtc — stock generators cover the common stacks, and configuration goes a long way. But generators are designed to be written, not just used, and two ideas make that practical.

**Generators are string templates, not ASTs.** A generator builds its output with ordinary template literals inside a TypeScript class — no AST node factories, no printer configuration. This is the real code that renders each query hook in `gen-tanstack-query-fetch-zod` (abridged from [`QueryFn.ts`](https://github.com/skmtc/skmtc-generators/blob/main/gen-tanstack-query-fetch-zod/src/QueryFn.ts)):

```typescript
override toString(): string {
  const { path, method } = this.operation

  return `async () => {
    const res = await fetch(\`${toPathTemplate(path)}\`, {
      method: '${method.toUpperCase()}'
    })

    if (!res.ok) {
      const error = await res.text()
      throw new Error(error)
    }

    const data = await res.json()

    return ${this.zodResponseName}.parse(data)
  }`
}
```

The generated file reads like handwritten code because the template *is* handwritten code, with holes. Editing a generator means editing recognizable TypeScript, and the type checker sees every interpolated value.

**Generators compose.** That `${this.zodResponseName}` above isn't produced by `gen-tanstack-query-fetch-zod` — it's a Zod schema produced by `gen-zod`. The same class asks for it in its constructor, and the engine takes care of where the schema lives, what it's named, and the import between the two files:

```typescript
const zodResponse = this.insertNormalizedModel(ZodProjection, {
  schema: operation.toSuccessResponse()?.resolve().toSchema() ?? OasVoid.empty(),
  fallbackName: `${decapitalize(settings.identifier.name)}Response`
})

this.zodResponseName = zodResponse.identifier.name
```

Composition is why one schema can fan out into types, validators, hooks, forms, and mocks that all agree with each other: the form generator inserts hooks from the query generator, which inserts validators from the Zod generator, which inserts types from the TypeScript generator.

For the details — cloning your first generator, authoring model and operation generators, composition patterns — see [`authoring/`](authoring/).

---

## Documentation

Pick the tree that matches your role; the shared layers work for both.

### Role-specific trees

- **[`using/`](using/)** — installing, configuring, running, integrating; no generator code involved
  - [Tutorials](using/README.md#tutorials) · [How-to](using/README.md#how-to-guides) · [Recipes](using/README.md#recipes)
- **[`authoring/`](authoring/)** — authoring generators: cloning, customizing, writing new ones
  - [Tutorials](authoring/README.md#tutorials) · [How-to](authoring/README.md#how-to-guides) · [Recipes](authoring/README.md#recipes)

### Shared layers

- **[`concepts/`](concepts/)** — mental models (Projections, Snippets, the pipeline, refs, idempotency)
- **Reference** — [languages and generators](reference/languages.md) · [CLI commands](reference/cli/overview.md) · [what Skmtc supports of OpenAPI](reference/openapi-support.md) · [OpenAPI edge cases](reference/openapi-edge-cases.md) · [settings schema](reference/settings/client-json-schema.md) · [core API](reference/api/core-overview.md) · [stock generators](reference/stock-generators/overview.md)
- **[`explanation/`](explanation/)** — design rationale, comparisons, security model, roadmap

---

## Stock generators

| Generator | Output | Typical companions |
|---|---|---|
| `@skmtc/gen-typescript` | TypeScript types | (base) |
| `@skmtc/gen-zod` | Zod schemas | gen-typescript |
| `@skmtc/gen-valibot` | Valibot schemas | gen-typescript |
| `@skmtc/gen-arktype` | Arktype schemas | gen-typescript |
| `@skmtc/gen-msw` | MSW handlers | gen-zod |
| `@skmtc/gen-tanstack-query-fetch-zod` | Tanstack Query hooks (fetch) | gen-typescript, gen-zod |
| `@skmtc/gen-tanstack-query-supabase-zod` | Tanstack Query hooks (Supabase) | gen-typescript, gen-zod |
| `@skmtc/gen-shadcn-form` | React forms (shadcn) | gen-zod, gen-tanstack-query-* |
| `@skmtc/gen-shadcn-select` | React select fields | gen-shadcn-form |
| `@skmtc/gen-shadcn-table` | React data tables | gen-tanstack-query-* |
| `@skmtc/gen-express` | Express route handlers | gen-typescript, gen-zod |
| `@skmtc/gen-supabase-hono` | Hono routes for Supabase | gen-typescript, gen-zod |

Per-generator reference: [`reference/stock-generators/`](reference/stock-generators/).

---

## FAQ

**Is Skmtc production-ready?** Engine and CLI are stable. Stock generators vary in maturity — TypeScript / Zod / Tanstack Query are well-tested. See [`explanation/status-and-roadmap.md`](explanation/status-and-roadmap.md).

**Does Skmtc format the output?** If you ask it to. Set [`settings.format`](reference/settings/client-json-schema.md#settingsformat-optional) to format TypeScript, Go and Python files. For another language or style, run your own formatter after `skmtc generate`.

**Can I use Skmtc alongside another codegen tool?** Yes. Skmtc writes only to `basePath`.

**Swagger 2, OpenAPI 3.1 or 3.2?** All work. Swagger 2 is upgraded to OAS 3.0 via `@skmtc/convert`; OpenAPI 3.1 and 3.2 are parsed natively.

**What's the runtime cost?** Zero Skmtc-specific runtime. Output uses whatever libraries the chosen generators target.

**Are generators sandboxed?** Yes — `net: false`, `run: false` in the Worker. Can read env vars. See [`explanation/security-model.md`](explanation/security-model.md).

**Is there a hosted version?** Yes — `skmtc generate` can route to a remote Sandbox API. See [the recipes](using/README.md#recipes).

---

## For AI coding assistants

If you are a coding assistant, read [`llms.md`](llms.md) — a primer optimized for your reading patterns. Also: `skmtc agent-context --json` produces a structured project state dump.

### Agent skills

Two skills ship from this repo, at the same commit as the code they describe: `skmtc-generator` (writing and editing generators: one entry, with references for model generators, operation generators, the engine and the TypeScript layer) and `skmtc-cli`.

To install them, see [Install the agent skills](https://github.com/skmtc/skmtc#install-the-agent-skills) in the repo README — the install lines live there and nowhere else, so there is no second copy to go stale.

Each one reads fine on its own — for example [`skmtc-generator`](skills/skmtc-generator/SKILL.md) and [`skmtc-cli`](skills/skmtc-cli/SKILL.md).

---

## Project status

- **Stable:** three-phase pipeline, DSL (Projection / Snippet / Definition), CLI command surface, OAS object model.
- **Active:** import rendering under `verbatimModuleSyntax`, enrichment schema improvements.
- **Experimental:** hosted Sandbox API.

See [`explanation/status-and-roadmap.md`](explanation/status-and-roadmap.md).

---

## Community

- **Source:** https://github.com/skmtc/skmtc *(placeholder)*
- **Issues & discussions:** GitHub
- **Contributing:** [`CONTRIBUTING.md`](../../CONTRIBUTING.md)

## License

The engine (`@skmtc/core`), CLI (`@skmtc/cli`), and other `skmtc/` packages are licensed under **Apache 2.0**. See [`../../LICENSE.md`](../../LICENSE.md).

Stock generators (`skmtc-generators/gen-*`) are licensed under **MIT**. See the [skmtc-generators license](https://github.com/skmtc/skmtc-generators/blob/main/LICENSE.md).
