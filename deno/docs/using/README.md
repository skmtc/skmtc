# Consuming generators

> Install generators, configure them, and run Skmtc to generate code
> from your schemas.

Skmtc generates code from an OpenAPI document, in TypeScript and in
each language that has a released generator on
[Languages and generators](../reference/languages.md). For TypeScript,
it writes types, validators, query hooks, forms, mocks, and server
routes, all from one schema in one run, all consistent with each other.
For the other languages, that page gives what each generator writes. Add a field to the
schema, regenerate, and every artifact updates together. The output is
ordinary source code you commit; nothing Skmtc-specific runs in your
app. Deciding whether Skmtc fits your project at all? Start with the
[project README](../README.md) — its "When to use Skmtc" section is the
honest fit test.

## Who this is for

You have an OpenAPI document and want code generated from it. Everything in this tree works with installed generators and JSON configuration — using Skmtc never requires writing or reading generator source code.

If you find yourself wanting to change a hardcoded value in a generator, that's the one thing configuration can't do: see [`authoring/`](../authoring/) (authoring generators) when you get there.

## The flow

```
init → install → generate
```

After the first run, you change `skmtc.config.json` (the schema source,
enrichments, what to skip) and run `generate` again.

## Quick start

See [`tutorials/01-your-first-generation.md`](tutorials/01-your-first-generation.md) for the five-minute path. With a coding agent, paste the [setup prompt](https://github.com/skmtc/skmtc#set-up-with-an-agent) from the repo README.

## Tutorials

Linear walkthroughs to learn by doing.

- [01 — Your first generation](tutorials/01-your-first-generation.md)
- [02 — Multiple generators](tutorials/02-multiple-generators.md)
- [03 — Customize with enrichments](tutorials/03-customize-with-enrichments.md)

## How-to guides

Recipes for specific problems.

- [Install a generator](how-to/install-a-generator.md)
- [Configure enrichments](how-to/configure-enrichments.md)
- [Pin the schema source](how-to/pin-schema-source.md)
- [Apply overlays before generation](how-to/apply-overlays.md)
- [Skip or include operations](how-to/skip-or-include-operations.md)
- [Generate into multiple packages](how-to/generate-into-multiple-packages.md)
- [Format generated files](how-to/format-generated-files.md)
- [Use Skmtc in CI/CD](how-to/use-in-ci-cd.md)
- [Update a schema and regenerate](how-to/update-a-schema.md)
- [Debug a failing generation](how-to/debug-failing-generation.md)
- [Make an SDK in another language](how-to/generate-an-sdk.md)

## Recipes

Complete worked examples.

- [Full-stack TypeScript app](recipes/full-stack-typescript-app.md)
- [API mocks for frontend development](recipes/api-mocks-for-frontend.md)
- [Multi-project monorepo](recipes/multi-project-monorepo.md)

## Shared resources

- [Concepts](../concepts/) — mental models that apply to both using and authoring
- [CLI reference](../reference/cli/overview.md) — every command, every flag
- [Settings reference](../reference/settings/) — `skmtc.config.json` schema and enrichment shape
- [Stock generators reference](../reference/stock-generators/) — per-generator capabilities and enrichments
