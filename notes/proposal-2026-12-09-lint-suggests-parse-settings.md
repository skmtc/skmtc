# Proposal: the linter finds what the parser will drop, and suggests parse settings

Status: proposal only, nothing built. Measured on core 0.71.0 (npm) and
`skmtc lint` in CLI 0.22.6, on 2026-12-09.

## The problem

Core leaves out a part it cannot read faithfully: a response, an operation or
a schema. Each one gets an issue, and `settings.parse` (`ParseSettings`)
decides what core does instead. Today nothing tells a user which setting
would keep a part. They find out after a run, from the issue messages.

`skmtc lint` runs Spectral's `spectral:oas` rules. Those rules check a
document against the OpenAPI specification. Core's drops come from a
different question: can the document be read as one model, for example
can the members of an `allOf` be merged? A document can pass every lint
rule and still lose parts at parse.

## Measured on Cloudflare

The input is Cloudflare's API document (28 MB, 3,704 operations), read
through the skmtc-docs engine, which passes `ParseSettings` to core.

**Core with the default (strict) settings:** 462 errors. `allOf:
'latestWins'` alone removes 409 of them.

| Count | Issue | Message (shortened) |
| --- | --- | --- |
| 291 | `INVALID_RESPONSE` | Cannot merge schemas: enum values have no intersection |
| 70 | `INVALID_RESPONSE` (68), `INVALID_SCHEMA` (2) | Cannot merge schemas: conflicting types, conflicting array item types |
| 54 | `INVALID_DEPENDENCY_REF` | Depends on …, removed because of the error at … |
| 23 | `INVALID_SCHEMA`, `INVALID_OPERATION`, `INVALID_RESPONSE` | … array is empty, Empty oneOf, Empty anyOf |
| 15 | `INVALID_SCHEMA` | Merging schemas with … keyword is not supported; unsupported keyword |
| 9 | `INVALID_OPERATION` | Requires security scheme …, which is not defined |

**One setting at a time:**

| `settings.parse` | Errors left | Strict errors gone |
| --- | --- | --- |
| none (strict) | 462 | - |
| `allOf: 'latestWins'` | 53 | 409 |
| `not: 'unknown'` | 418 | 44 |
| `anyOf: 'unknown'` | 439 | 27 |
| `responseContradictions: 'unknown'` | 462 | 0 |
| all four together | 9 | 453 |

**`skmtc lint` on the same document:** 2,225 errors and 3,829 warnings.

- None of the lint errors is at or under a core error's pointer.
- The 9 errors left at the end are operations that name an undefined
  security scheme. Spectral reports these 9 as warnings
  (`oas3-operation-security-defined`). Core removes the operations.
- The largest lint group is useful in its own right: 2,202 schema
  `example` values do not fit their schema (`oas3-valid-schema-example`).
  A docs or mock generator that shows a schema's `example` must check it
  first.

## Open questions from the measurement

- `responseContradictions: 'unknown'` keeps nothing here, although 361 of
  the errors are `INVALID_RESPONSE` from a failed merge. Either the setting
  applies only to some of the response failures, or it does not reach the
  merge path. This needs a look in `parse/*/operation`.
- An issue says which setting would keep its part only in its message text.
  A suggestion built on message text breaks when a message changes.

## Options

The options differ in where the knowledge of "which setting keeps which
part" lives.

### A. Core issues carry the setting; lint shows them

Core adds a field to `ParseIssue`, for example
`setting?: { key: keyof ParseSettings; value: string }`: the setting that
would keep the part. `skmtc lint` also parses the document with core and
reports core's issues as lint results under a `skmtc:parse` ruleset, with
the suggested setting. It ends with one block:

```
Parse settings that keep what core leaves out:
  allOf: 'latestWins'   keeps 409 parts (291 enum, 70 type conflicts, …)
  not: 'unknown'        keeps 44 parts
```

- One source of truth: core decides, and the linter reports what core says.
- `skmtc lint` then needs core (TypeScript) next to the Rust/Wasm linter.
  The CLI has both. The hub's lint Worker (#4046) has only the Wasm.
- To count what a setting keeps, the CLI parses once per candidate
  setting. On Cloudflare one parse takes about 2 s.

### B. Lint rules in Rust that predict core's drops

A `skmtc:parse` ruleset in `skmtc-lint` with rules such as
`allof-enum-contradiction`, `allof-type-conflict`, `empty-union` and
`undefined-security-scheme`. Each one names the setting that would keep the
part.

- Fast, and runs wherever the Wasm runs, including the hub.
- Duplicates core's merge logic in a second language. The two drift unless a
  test runs both on a corpus and compares the pointers.

### C. A parse check command, with lint kept apart

Add `skmtc doctor parse` (or `skmtc generate --dry-run`) that parses with
the project's settings, groups the issues by the setting that would keep
them, and offers to write the settings. `skmtc lint` stays a Spectral port.

- Least change, and no duplicate logic.
- Two commands for "is my document OK?", and the hub gets nothing.

### Comparison

| | A | B | C |
| --- | --- | --- | --- |
| Source of truth | core | linter (copy of core) | core |
| Runs in the hub | only with core in a Worker | yes | no |
| Change to core | `ParseIssue.setting` | none | `ParseIssue.setting` (or message parsing) |
| Drift risk | none | high | none |

A and C both need the same core change: a structured `setting` on each
issue. That change is useful whichever option follows. It is the step I
would take first, as an experiment: add the field for `allOf` contradictions
only, and count the Cloudflare issues it labels.

## The flow a user would see

1. `skmtc lint openapi.yaml` (or importing a schema in the hub).
2. The result lists the specification problems, as now, and then the parts
   core will leave out, grouped by the setting that keeps them, with
   counts.
3. The user accepts a setting. It goes into `skmtc.config.json#settings.parse`,
   or into the docs plugin's `parse` option.

## Reproduce

The measurements used the skmtc-docs engine (`skmtc/skmtc-docs-plugins`,
branch `feat/core-0.71`), which passes `parse` to `ParseContext`:

```js
import { buildDocs } from '@skmtc-docs/engine'
const { issues } = await buildDocs('cloudflare.json', { cache: false, parse: { allOf: 'latestWins' } })
```

Lint: `skmtc lint --json cloudflare.json`.
