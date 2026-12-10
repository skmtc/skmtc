# Retro: singular example key `_default` (#703, with #704)

## 1. Summary

#703 asked for a singular `example` to sit under one exported key, `_default`, in the `examples` map of a media type, parameter or header, in 3.0, 3.1 and 3.2. #704, folded in, asked to keep `example` when no entry of the map has a value.
Both were delivered in https://github.com/skmtc/skmtc/pull/705 and released as core 0.77.0. `follow_on` checked the published package.
The run took 31m 06s, with 19,616 input, 13,874,737 cached and 89,825 output tokens, for an estimated $10.75 without forked reviews.
`implement` cost the most: 11m 35s and $5.09. The test-first work and the break-the-line checks were worth it. The same edits made by hand in three parser trees were not.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| `implement` made the same rename in three parser trees by hand: about 30 Read and 55 Edit calls, with the same 50-line function block sent three times. The step prompt forbids scripts and says the user's instructions require it, but the user's CLAUDE.md allows a script that fails loudly for repetitive code changes. The retros for #194 and #262 report the same conflict. | Not timed; a large share of `implement`'s 53,710 output tokens | steering | `implement` and `address` prompts in orbital-workflows: allow the user's exception for repetitive code changes, or stop citing the user's instructions as the reason. | triage |
| My new docs passage said the `examples` map has "one entry for each example", which is false when a document has both fields. The self-review passed it, and the reviewer caught it by parsing such a document. | One should-fix: `address` 2m 16s, and a `check` pass of 3m 35s that runs anyway | review-rule | Self-review list in the `implement` prompt: for each new docs sentence about output, name the input that would make it false, and run it. | triage |
| #704 lists the fields that make an entry usable and leaves out 3.2's `serializedValue`, with no reason. `OasExample` documents it as a place for the example. The author, the reviewer and `follow_on` each had to judge it, and the owner has not confirmed it. | Three steps spent text on it; one open question | ticket | orbital-ticket-prep: when a ticket lists fields of a type, compare the list with the type and give a reason for each one left out. | triage |
| After `deno task bump core --minor`, four more steps were needed: `record-api-surface`, the skill's `metadata.describes`, `bump-plugin` and `build-directory-plugin`. "Releasing" in `deno/CLAUDE.md` names none of them. I took three from the last release commit, and `verify-docs` failed on the fourth. The retro for #240 reports the same gap. | One failed `verify-docs` run | navigation | `deno/CLAUDE.md`, "Releasing", step 1: list the four steps in order for a minor bump of core. | triage |
| I changed the imported name on a relative import in three `toComponentsV3.ts` files and kept the relative path, against the `@/` rule in `deno/CLAUDE.md`. Only the forked review saw it. | One extra commit, c6fa87d1d | check | A lint rule for `deno/core` that reports `../` imports. The existing ones need a one-time change first. | triage |

No open issue covers any of these. None stopped a step, failed a gate the change did not cause, or cost 15 minutes, so this run opened no issue.

## 3. Keep

- The ticket's "Context" section named every caller, the unused `'TEMP'` key and the commands, so the work began with no search for where to change. It is already in orbital-ticket-prep.
- One table-driven test file over the three parser trees, as in `missingSchema.test.ts`, checks a shared rule once for each version. Write this in `deno/core/parse/README.md`.
- `follow_on` parsed a document with the published package from an empty directory, which no check in the repository does. Keep this for each ticket that changes a public export.

## 4. Deferred

- `toNamedExamplesV3` in `deno/core/parse/v3-0`, `v3-1` and `v3-2/example/toExamplesV3.ts`: a `null` entry in `components.examples` makes the whole parse throw with no issue logged. A `null` entry in a media type's map drops the whole response, when another entry is usable or there is no `example`. Met by anyone whose YAML has an example name with nothing under it. Proposed: log `INVALID_EXAMPLE` and skip the entry. https://github.com/skmtc/skmtc/pull/705#issuecomment-7587069627
- The same function reads an `examples` array on a media type, parameter or header as a map with the keys `0`, `1` and no values, with no warning. Met by authors who use the array form of a 3.1 schema there. Proposed: log `INVALID_EXAMPLE` and treat it as absent. Same comment.
- `deno/swagger2openapi/converter.ts`, lines 935 and 953: an unnamed Swagger 2.0 response example gets the invented key `response`. A reader that compares with `SINGULAR_EXAMPLE_KEY`, such as the skmtc-docs-plugins engine, shows it as a named example. Proposed: write the singular `example`, and check `x-ms-examples` (line 1194) in the same change. Same comment.
- `hasUsableExample` in `deno/core/parse/hasUsableExample.ts`: in 3.2, a map with only `serializedValue` entries loses to `example`; before #705 it won. Met by a 3.2 document that has both fields. It follows #704's list and needs the owner's yes or no.
- The same helper counts each `$ref` as usable, so a `$ref` to an example with no value still wins and `example` is lost. Met by a document with both fields and such a component. It follows #704.
- The 3.2 parser: an entry with both `serializedValue` and `externalValue` makes the map win over `example`, and then only `serializedValue` is kept. Met only by input that breaks the spec twice. Found by the reviewer, who dropped it.
- `deno/docs/reference/api/oas-document-model.md`, `OasExample`: the class listing leaves out `dataValue` and `serializedValue`. Met by a generator author who reads 3.2 examples.
