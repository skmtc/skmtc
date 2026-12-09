<!--
  The setup prompt and the skill install lines are written down in this file
  and nowhere else. Other pages link to the headings "Set up with an agent"
  and "Install the agent skills", so keep both. `deno task verify-docs` fails
  on a copy of the install lines in another file.
-->

<div align="center">
  <a href="https://skmtc.dev">
    <img alt="Skmtc logo" src="assets/skmtc-mark.svg" height="96">
  </a>
  <h1>Skmtc</h1>

<a href="https://jsr.io/@skmtc/cli"><img alt="Version on JSR" src="https://img.shields.io/jsr/v/@skmtc/cli?style=for-the-badge&labelColor=000000"></a>
<a href="LICENSE.md"><img alt="License" src="https://img.shields.io/github/license/skmtc/skmtc?style=for-the-badge&labelColor=000000"></a>
<a href="https://coveralls.io/github/skmtc/skmtc?branch=main"><img alt="Test coverage" src="https://img.shields.io/coverallsCoverage/github/skmtc/skmtc?branch=main&style=for-the-badge&labelColor=000000"></a>
<a href="https://discord.com/invite/Mg88C8Xu5Y"><img alt="Join the community on Discord" src="https://img.shields.io/badge/Discord-Join%20chat-5865F2?style=for-the-badge&logo=discord&logoColor=white&labelColor=000000"></a>

</div>

Skmtc generates source code from an OpenAPI document. You install generators
the way you install packages. Each generator writes one kind of code, such as
types, validators, query hooks, mock handlers, forms or server routes.

- **Generators build on each other.** A query hook imports the validator that
  another generator wrote, so the generated files agree. Change the OpenAPI
  document, generate again, and each file follows.
- **You can edit a generator.** A generator is TypeScript source. `skmtc clone`
  copies it into your project, and you change the code it writes: names, file
  paths, or the output itself.
- **Many languages.** Released generators write TypeScript, Python, Go, Java
  and Rust. See [Languages and generators](deno/docs/reference/languages.md).
- **Made for coding agents.** The CLI carries its own guide (`skmtc guide`),
  and two agent skills teach an agent to run the CLI and to write generators.

## Getting started

### Set up with an agent

Copy this prompt into your coding agent:

```text
Set up Skmtc in this project. Skmtc generates TypeScript code from an OpenAPI document.

1. Install the CLI: curl -fsSL https://skmtc.dev/install | sh
   On Windows, in PowerShell: irm https://skmtc.dev/install.ps1 | iex
   Then run skmtc --version. It must print a version.
2. If you support skills, run: npx skills add skmtc/skmtc --skill skmtc-cli skmtc-generator --yes
3. Find the OpenAPI document of this project. If you cannot find one, ask me for its path or URL. Ask me which generators I want. https://jsr.io/@skmtc lists them.
4. From the project root, run:
   skmtc init <project> <basePath>
   skmtc install <generators> <project>
   skmtc generate <project> <schema> --save
   <project> is a short name in kebab case. <basePath> is the folder that the "@/" import alias of this project points to, such as src. Generated files import each other through that alias. You can leave <basePath> out when a tsconfig or deno.json states the alias: init then uses its folder. If init or skmtc doctor warns that basePath and the alias differ, or the project has no such alias, ask me before you change either. --save stores the schema in the project config, so later runs are skmtc generate <project>.
5. Add a note to AGENTS.md, and create the file if needed: before Skmtc work, run skmtc agent-context --json, then read the guide topic for the job with skmtc guide <topic>. To write or change a generator, follow the skmtc-generator skill. Do not edit a generated file. Change the settings or the generator, then run skmtc generate again.

If a command fails, run skmtc doctor and show me its report. Do not edit .skmtc/<project>/deno.json, delete a lockfile or change Deno's minimum dependency age to get past an error.
```

The prompt installs the CLI and the skills, generates code from your OpenAPI
document, and adds a note to `AGENTS.md` that sends each later session to
`skmtc agent-context` and to the guide that the CLI carries (`skmtc guide`).

### Set up yourself

Install the CLI on macOS or Linux:

```bash
curl -fsSL https://skmtc.dev/install | sh
```

On Windows, in PowerShell:

```powershell
irm https://skmtc.dev/install.ps1 | iex
```

The installer adds the latest `skmtc` CLI. It also installs
[Deno](https://deno.com), the runtime of the CLI, when Deno is not there yet.

<details>
<summary>Pin a version, and notes for Windows</summary>

<br>

To pin a version on macOS and Linux, set `SKMTC_VERSION` for `sh`:

```bash
curl -fsSL https://skmtc.dev/install | SKMTC_VERSION=0.23.7 sh
```

On Windows, set it in PowerShell:

```powershell
$env:SKMTC_VERSION = '0.23.7'; irm https://skmtc.dev/install.ps1 | iex
Remove-Item Env:SKMTC_VERSION   # otherwise the pin stays set in this window
```

On Windows, a project formatter and linked-repository detection still run
through `sh`, which [Git for Windows](https://git-scm.com/download/win)
provides. Run `skmtc` from Git Bash, or add Git's `usr\bin` folder to `PATH`.
`--typecheck` does not work on Windows yet, and can report a pass without
checking anything ([#353](https://github.com/skmtc/skmtc/issues/353)). Run `tsc`
yourself instead.

</details>

Then create a project and generate:

```bash
# Create a project: its name, and the folder for generated code
skmtc init petstore src/generated

# Add generators from JSR
skmtc install @skmtc/gen-zod @skmtc/gen-tanstack-query-fetch-zod petstore

# Generate from an OpenAPI document: a URL or a local path.
# --save stores it, so the next run is `skmtc generate petstore`.
skmtc generate petstore https://petstore3.swagger.io/api/v3/openapi.json --save
```

The generated files are in `src/generated/`. They import each other through
the `@/` alias, so in an app the folder you give to `init` is the one that
alias points to. When a tsconfig or a `deno.json` states the alias, `init`
reads it: leave the folder out and it uses the right one, and
`skmtc doctor` reports a mismatch.
[Your first generation](deno/docs/using/tutorials/01-your-first-generation.md)
explains each step.

`skmtc` with no arguments opens a terminal UI that does the same steps:

<div align="center">
  <img alt="The Skmtc terminal UI creates a project and installs generators" src="assets/demo.gif" width="720">
</div>

### What the generators write

The commands above write 27 files for the Petstore document. Two of them,
shown here after Prettier:

`src/generated/types/pet.generated.ts`, from `@skmtc/gen-zod`:

```ts
import { z } from 'zod'
import { category, type Category } from '@/types/category.generated.ts'
import { tag, type Tag } from '@/types/tag.generated.ts'
import {
  petPropertiesStatus,
  type PetPropertiesStatus
} from '@/types/petPropertiesStatus.generated.ts'

export const pet = z.object({
  id: z.number().int().optional(),
  name: z.string(),
  category: category.optional(),
  photoUrls: z.array(z.string()),
  tags: z.array(tag).optional(),
  status: petPropertiesStatus.optional()
})

export type Pet = {
  id?: number | undefined
  name: string
  category?: Category | undefined
  photoUrls: Array<string>
  tags?: Array<Tag> | undefined
  status?: PetPropertiesStatus | undefined
}
```

`src/generated/services/useGetApiPetPetId.generated.ts`, from
`@skmtc/gen-tanstack-query-fetch-zod`:

```ts
import { pet } from '@/types/pet.generated.ts'
import { useQuery } from '@tanstack/react-query'

export type UseGetApiPetPetIdArgs = { petId: number }

export const useGetApiPetPetId = ({ petId }: UseGetApiPetPetIdArgs) => {
  const result = useQuery({
    queryKey: ['pet', petId],
    queryFn: async () => {
      const res = await fetch(`/pet/${petId}`, {
        method: 'GET'
      })

      if (!res.ok) {
        const error = await res.text()
        throw new Error(error)
      }

      const data = await res.json()

      return pet.parse(data)
    }
  })

  return result
}
```

The hook parses the response with the `pet` schema of the first file. The
query generator did not write a schema of its own: it asked for the one that
`@skmtc/gen-zod` writes.

### Change the generated code

Do not edit a generated file: the next `skmtc generate` writes it again. To
change what a generator writes, clone the generator into the project and edit
its source:

```bash
# Copy the source of the generator into .skmtc/petstore/gen-zod/
skmtc clone petstore -g @skmtc/gen-zod

# Edit a file in .skmtc/petstore/gen-zod/src/, then generate again
skmtc generate petstore
```

`generate` then runs your copy and not the published generator.
[Clone a generator to change the code it writes](https://docs.skmtc.dev/docs/clone-a-generator)
has each step, and
[Clone vs install](deno/docs/concepts/clone-vs-install.md) says when to clone.

### Install the agent skills

Two skills teach a coding agent to work with Skmtc, and ship from the same
commit as the code they describe. `skmtc-generator` is for writing and editing
generators: one entry that routes to references for model generators,
operation generators, the engine and the TypeScript layer, with a skeleton to
copy. `skmtc-cli` says when to use the CLI and sends the agent to the guide
that the CLI carries (`skmtc guide`). In Claude Code, `skmtc-cli` is a plugin
of its own, and installing `skmtc` installs it too.

```bash
# Claude Code
/plugin marketplace add skmtc/skmtc
/plugin install skmtc@skmtc

# any skills-capable agent
npx skills add skmtc/skmtc --skill skmtc-cli skmtc-generator
```

The setup prompt above runs the second form. The sources are in
[`deno/docs/skills/`](deno/docs/skills/), and each skill is also a page at
[skmtc.dev/skills](https://skmtc.dev/skills).

## Generators

Each generator is a package on [JSR](https://jsr.io/@skmtc). Its source is in
[skmtc/skmtc-generators](https://github.com/skmtc/skmtc-generators).

| Output | Generators |
| --- | --- |
| Types and validators | [`gen-typescript`](https://jsr.io/@skmtc/gen-typescript), [`gen-zod`](https://jsr.io/@skmtc/gen-zod), [`gen-valibot`](https://jsr.io/@skmtc/gen-valibot), [`gen-arktype`](https://jsr.io/@skmtc/gen-arktype), [`gen-effect-schema`](https://jsr.io/@skmtc/gen-effect-schema) |
| Clients and query hooks | [`gen-tanstack-query-fetch-zod`](https://jsr.io/@skmtc/gen-tanstack-query-fetch-zod), [`gen-tanstack-query-supabase-zod`](https://jsr.io/@skmtc/gen-tanstack-query-supabase-zod), [`gen-effect-http`](https://jsr.io/@skmtc/gen-effect-http) |
| Server routes | [`gen-hono`](https://jsr.io/@skmtc/gen-hono), [`gen-express`](https://jsr.io/@skmtc/gen-express), [`gen-supabase-hono`](https://jsr.io/@skmtc/gen-supabase-hono) |
| Mock handlers | [`gen-msw`](https://jsr.io/@skmtc/gen-msw) |
| React components | [`gen-shadcn-form`](https://jsr.io/@skmtc/gen-shadcn-form), [`gen-shadcn-select`](https://jsr.io/@skmtc/gen-shadcn-select), [`gen-shadcn-table`](https://jsr.io/@skmtc/gen-shadcn-table) |
| Python | [`gen-pydantic`](https://jsr.io/@skmtc/gen-pydantic), [`gen-typeddict`](https://jsr.io/@skmtc/gen-typeddict), [`gen-httpx-pydantic`](https://jsr.io/@skmtc/gen-httpx-pydantic) |
| Go | [`gen-go-json`](https://jsr.io/@skmtc/gen-go-json), [`gen-go-http`](https://jsr.io/@skmtc/gen-go-http) |
| Java | [`gen-java-jackson`](https://jsr.io/@skmtc/gen-java-jackson) |
| Rust | [`gen-rust-serde`](https://jsr.io/@skmtc/gen-rust-serde), [`gen-rust-reqwest`](https://jsr.io/@skmtc/gen-rust-reqwest) |

Each name is in the `@skmtc` scope: install `gen-zod` as `@skmtc/gen-zod`.
[Languages and generators](deno/docs/reference/languages.md) gives the library
and the release status of each generator, and the generators of the other
languages that are not released yet.

## Documentation

The documentation is in [`deno/docs/`](deno/docs/README.md).

- [Use generators](deno/docs/using/README.md): install, configure, generate, and run Skmtc in CI.
- [Write generators](deno/docs/authoring/README.md): clone a generator, change it, or write a new one.
- [Concepts](deno/docs/concepts/README.md): how a generation run works.
- [CLI reference](deno/docs/reference/cli/overview.md): each command and its flags.
- [Comparison to other tools](deno/docs/explanation/comparison-to-other-tools.md): when Skmtc fits and when another tool is the better choice.
- [Benchmarks](https://github.com/skmtc/openapi-codegen-benchmarks): generation times of Skmtc and other OpenAPI to Zod tools on the GitHub REST API document.

## Community

- [Discord](https://discord.com/invite/Mg88C8Xu5Y): get help and share what you build.
- [GitHub Issues](https://github.com/skmtc/skmtc/issues): report a bug or ask for a feature.

## Contributing

Contributions are welcome. See the [contributing guide](CONTRIBUTING.md) to get
started.

## License

[Apache 2.0](LICENSE.md)
