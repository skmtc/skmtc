# Report: gen-cli without the classes

On 2026-11-10 a refactor of gen-cli lowered its complexity with no `Maybe`
classes. gen-cli is the operation generator that makes a commander CLI from an
OpenAPI document. It has accumulators (groups and the program), and it uses a
peer (gen-zod). Thus it is the third generator family that
[`retrospective.md`](retrospective.md) asks for, item 4. This page records the
measurements, what lowered the scores, what the classes can still remove, and
the findings for the design.

The work is in the local git repo `skmtc-root/cli-sandbox`, commits `c0723c3`
to `d9d5e2d`. Nobody has pushed it. The generator is at `.skmtc/cli/gen-cli/`.

## Setup

- The output is the same after `deno fmt`. The check generates the CLI for
  Cloudflare's OpenAPI document (3,636 operations, 6,609 files). Then it
  formats the output and the baseline, and compares the two trees. The one change is on purpose:
  14 commands with no schemas now give `run` the argument `{}`.
- 2,709 of 2,811 commands have the same flags, conflicts and implies as
  Cloudflare's `cf` CLI, before and after.
- Tests: 92 engine tests and 58 end-to-end tests. Lint and `deno check` are
  clean.

## How the scores are measured

`cli-sandbox/scripts/complexity.ts` gives a score to each function: 1 plus its
decision points. The decision points are those of
[`complexity/measure.ts`](complexity/) and also each `?.`. Each function counts
on its own, also each arrow function and each constructor of a class with no
`toString` (a value class).

The two tools do not give the same numbers. `measure.ts` scores only classes
that render and module functions. On gen-cli after the refactor it gives a
total of 120, with 62 branches, over 58 classes and module functions. Most of
gen-cli's decisions are in value classes, which `measure.ts` does not see.

## Results

|                            | Before | After   |
| -------------------------- | ------ | ------- |
| Functions                  | 453    | 487     |
| Total                      | 936    | **884** |
| Decision points            | 483    | **397** |
| Highest score              | 32     | **12**  |
| Functions that score > 10  | 12     | **1**   |

The functions that scored more than 10 before:

| Function                        | Before | After | How                                                                                                   |
| ------------------------------- | ------ | ----- | ----------------------------------------------------------------------------------------------------- |
| `CliParameterField.constructor` | 32     | 9     | `ParameterDocument` (7) and `SchemaDocument` (5) read the document; `CliFieldName` (4); a default for the override |
| `ProgramSettings.constructor`   | 31     | 9     | `ProgramDocument` (3), `OpenApiDocument`; a default for the enrichment                                 |
| `CliCommand.constructor`        | 30     | 4     | one field for each part of the chain, and six new producers                                           |
| `CommandSettings.constructor`   | 23     | 10    | one subclass for each source of settings, and a class that selects one                                |
| `CliPropertyField.constructor`  | 23     | 9     | `CliFieldName`, `SchemaDocument`; a default for the override                                           |
| `CommandPath.constructor`       | 22     | 4     | `PathNaming` (10), with a table of method names                                                       |
| `CliRequestBody.constructor`    | 20     | 7     | `BodyMediaTypes`; a class that selects the content of the default media type                          |
| `CliPropertyFields.constructor` | 16     | 7     | a router over one class for each kind of property                                                     |
| `CliValueChoice.constructor`    | 15     | 12    | two tables in place of five router arms                                                               |
| `CliOption.constructor`         | 12     | 1     | one field for each call; each call holds its own condition                                            |
| `CliRawForm.constructor`        | 12     | 8     | `RawForm` finds the form and its payload part                                                         |
| `CliApi.constructor`            | 11     | 4     | `OpenApiDocument`, `ServerUrl`                                                                         |

The one function above 10 is `CliValueChoice`, the router of value kinds.

## What lowered the scores

1. **A field for each part of the output.** `CliCommand` had one `chain` List
   with each condition inline. Now it has one field for each part, and
   `toString()` puts the fields in order in a template literal.
2. **The condition in the part.** Each call that can be absent holds its
   condition in its own constructor and gives `''`. The owner always builds
   it.
3. **One class that reads the document.** `ParameterDocument`,
   `SchemaDocument` and `ProgramDocument` hold what the document says. The
   producer then sets each setting with one statement:
   `override.required ?? document.required`.
4. **A default for an optional input.** `override = {}` in place of
   `override?.x` at each setting. One constructor had 11 of these.
5. **One class that selects a subclass.** `CommandSettingsChoice`,
   `BodyContentChoice`, and the router in `CliPropertyFields`. Each subclass
   holds only its own fields.
6. **A table in place of router arms.** `METHOD_NAMES`, `FROM_FILE`,
   `NUMBERS`.
7. **A precondition, said one time.** `OpenApiDocument` says that the document
   is OpenAPI. Three classes had checked it at each use.

## What the classes can still remove

`cli-sandbox/scripts/classify-branches.ts` groups the 397 decision points by
what they test:

| Kind                                                        | Count | With `Maybe`, `Nothing` and the other classes                 |
| ----------------------------------------------------------- | ----- | -------------------------------------------------------------- |
| `??` with a value from another source (`override.x ?? document.x`) | 49    | moves into the class                                           |
| `??` with an empty collection (`?? {}`, `?? []`)            | 44    | moves into the class, or a default at the source removes it    |
| `??` with an empty value (`?? ''`, `false`, `true`, `0`)    | 29    | the same                                                       |
| `??` with another literal                                   | 3     | moves into the class                                           |
| `?.`                                                        | 46    | moves into the class                                           |
| Absence tests (`x === undefined ? [] : [y]`, `length === 0`) | 65    | removes about 55                                               |
| `toString()` that gives `''` when absent                    | 13    | removes all: `Nothing` gives `''`                              |
| `? :` between variants                                      | 30    | removes about 8 (`deprecated ? '(deprecated)' : undefined`)    |
| Router arms (`.with`, `.when`)                              | 64    | no change                                                      |
| `&&`, `\|\|`                                                | 44    | no change                                                      |
| `if`, loops, `case`, `catch`                                | 10    | no change                                                      |

There are two counts:

- **Decisions that go away.** About 75. The decision points go from 397 to
  about 320 (−19%), and the total from 884 to about 810 (−8%).
- **As [`trial.md`](trial.md) counts.** No `Maybe` form counts, so the 171
  `??` and `?.` count as removed too. The total goes to about 640 (−28%).
  These decisions move into the classes; the rules stay.

The highest score does not change: it is the router.

## Findings for the design

The owner has not decided these yet.

| Finding                                                                                                                                                                                                                                   | What to do                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| A split by concept lowered the highest score from 32 to 12, but the total by only 6%. A split moves decisions into smaller functions. The classes lower the total; a split lowers the highest score                                     | Give both numbers in each trial                                                                |
| The largest source of decisions in the large constructors was one optional input, tested again at each setting (`override?.x ?? …`). A default parameter removes it with no new type. `measure.ts` does not count `?.`, so it does not see this source | Count `?.` in `measure.ts`, or report it apart                                                  |
| 73 of the 125 `??` give an empty default to an optional collection or value (`object.properties ?? {}`, `enrichment.parameters ?? {}`)                                                                                                    | A default at the source (core types, valibot defaults in enrichment schemas) removes them, with no class |
| 49 `??` state a precedence: the override wins over the document. A `Maybe` form takes them out of the count, but the rule stays the same                                                                                                  | Report them apart from the decisions that go away                                              |
| The separator finding of `trial.md` has a second answer. The part gives `''`, the owner's template literal leaves an empty line, a formatter removes it, and the tests compare the output after `deno fmt`. The owner accepted this on 2026-11-10, as a rule until the classes are complete | It keeps the condition in the part, near `Group`. It does not agree with "The parent decides whether a child exists" in [`design.md`](design.md). Decide one rule |
| `skmtc/tostring-purity` reports `new List(…)` in `toString()`, but not `List.toFilteredRecord(…)`. A `List` over fields that exist is pure: it registers nothing and does not read `context`                                              | Decide if a `List` over fields can be built in `toString()`, and make the rule agree           |
| `measure.ts` scores only classes that render. In gen-cli, `CliRequestBody.ts` had 11 classes and none rendered                                                                                                                           | Score value classes too                                                                        |

## Tools

In `cli-sandbox/scripts/` (commit `3303681`):

| Script                 | Does                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `complexity.ts`        | Scores each function; `--top N`, `--json out.json`                                       |
| `classify-branches.ts` | Groups the decision points by what they test, over every class, with examples            |
| `split-fallbacks.ts`   | Splits `??` by its right side: an empty default, another literal, or another source      |

```sh
deno run -A scripts/complexity.ts .skmtc/cli/gen-cli/src --top 10
```
