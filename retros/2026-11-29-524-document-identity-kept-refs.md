# Retro: #524 kept refs free of document identity (run 2026-11-29-aj08yh)

## 1. Summary

#524 asked that core give the same files whether each read of a document entry gives the same object or a new copy. On main, `parse.intersections: 'cycles'` found kept refs by object identity, so a document read on demand lost every kept ref. PR #528 (squash 2307a34a, core 0.59.1 through the cascade) keeps a ref by the pointer where it is written: places are found once, marked once in the input, and marked again in each entry the parse reads, through a pass-through view (`toTakingDocument.ts`). Four public documents, 35,959 files each, came out byte-identical to main for parsed, frozen and copy-on-read input. The run took 1h 31m: 24k input, 56.2M cached and 291k output tokens, about $23.73. `implement` cost the most ($11.32, 35 min). It was worth it: one implement pass and one review round delivered a core parse-rule change, and the follow-on check found the release correct.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The new walk in `toCyclicRefs.ts` now ran at the first entry read, outside the per-schema error handling. A YAML document with a recursive anchor (an object that holds itself) overflowed the stack and failed the whole run. No fixture had an object cycle; only the reviewer found it. | 1 review round (address 11 min, $2.23) | check | Add a YAML fixture with a recursive anchor to `core/_schemas/` and run it in the corpus tests, so every walk of raw input meets an object cycle | triage |
| The stock generators on JSR (gen-typescript, gen-zod, gen-tanstack-query-fetch-zod) pin `@skmtc/core` 0.58.1 exactly. Users do not get this fix, and the ticket's repro (core 0.58.6 + gen-typescript 0.2.32 in one import map) loads two cores and fails every model. | follow_on: about 3 reruns | information | skmtc-generators: move the stock generators to `^0.59` and add a CI check that their core pin matches the latest core minor | triage |
| The ticket named `cf-cycle.json` for the form and order tests, but it gives the same files under `cycles` and `merge`, so those tests exercise no kept ref. I found this only by a scratch run. | about 5 min | ticket | orbital-ticket-prep: before naming a fixture as evidence for a parse setting, run it under the setting and its alternative and keep it only when the output differs | triage |
| The self-review's first pass marked entries only through the view. Refs in a cycle under other top-level keys (`x-models`) were then never marked, unlike on main; the reviewer sub-agent caught it before the PR. | about 6 min | review-rule | `.claude` review instructions for core: when a change replaces an identity-based mark with a scoped one, list every root the old mark covered and check each is still covered | triage |
| `deno task check` stopped at `check-work` (moved call counts) before the test suite ran, so the broken grid-count import (`.scripts/openapi-grid-count.ts`) surfaced only on the next full run. | about 5 min, 1 extra full check | check | `deno/deno.json` `check` task: run `deno test` even when `check-work` fails, and report both results | triage |
| `oxfmt --check` fails on files on main too, so the formatter gives no signal on a diff, and I kept the house style by hand. | 2 calls | check | Wire `oxfmt --check` into CI on changed files, after one repo-wide format commit | https://github.com/skmtc/skmtc/issues/218 |
| The worktree root is itself named `deno` and holds the `deno/` workspace. My first reads and `cat` calls ran one level too high, and so did the follow-on agent's first git command. | 2–3 calls | navigation | `deno/CLAUDE.md` (or the workflow prompt): say that in an Orbital worktree the workspace is `<worktree>/deno/` | triage |

## 3. Keep

- Spike `compare-on-artifact --base-input/--input` (main reading copies against the branch reading parsed JSON) reproduced the ticket's 175-file evidence before the fix and proved the bar after it. It is now in the script header.
- Remove-the-line mutation checks on each guard, including "seen-set instead of ancestors". These showed the shared-object test was weak until it put one object at three pointers. Already in the implement prompt.
- Measure before adding mechanism: timing `toCyclicRefPlaces` (27–167 ms) replaced a WeakRef pending list with a plain eager build.

## 4. Deferred

- `deno/core/parse/toTakingDocument.ts`: a host that gives new copies below the entry level (a Proxy at every depth) still loses kept refs. The follow-on step saw sourceField and fieldType differ on published 0.59.1. It affects on-demand hosts that copy per property. The change would be a recursive view. Proposed, not built (implementation summary, PR #528).
- There is no fixture with a cycle under `webhooks` (3.1/3.2), so the webhook wrap is covered only by shared code (implementation summary).
- `deno/core/run/toArtifacts.documentIdentity.test.ts`: the `cf-cycle.json` and `_schemas` cases do not exercise kept refs (see Findings); the repro and `x-models` documents do.
- skmtc-generators: the JSR stock generators pin core 0.58.1 exactly, so CLI 0.15.1 projects may load two cores ("File at ... is not a code file: a model Definition cannot go there"). The follow-on step saw this; it was not tested through the CLI.
- `core/_schemas/cloudflare.json` and some Kotlin/arktype pairs end in RUN_FAILED with "Registered definition mismatch" on case-differing names (`stream_liveInput` and `streamLiveInput`), on main and on the merge alike. Seen in the follow-on's 150-pair compare.
- The parser logs a stack-depth-dependent number of INVALID_SCHEMA issues inside a self-holding schema (`A` in the recursive-anchor test), on main as well. Seen while addressing the review.
- JSR returned 500 for the provenance attestation of lang-typescript 0.16.1, which was published without a provenance badge (Publish log).
