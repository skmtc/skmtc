# Retro: #529, let go of the ref checks, the results map and finished subjects

## 1. Summary

#529 asked that a run with `onArtifact` let go of four things once nothing reads them: the ref checks after the reach, the second copy of the results tree, each step and Subject after its `finish`, and the folded copy of each path that the case check keeps. Item 5, non-schema components built on read, was optional.

PR #532 delivered items 1–4 as core 0.59.2 (squash 2e2c7a47). CI and Publish on main are green. Item 5 was left out, and the PR says why.

The byte check gave 250/250 pairs the same both ways on the code before the review fixes, and 80/80 both ways on the final head. On Microsoft Graph, the heap mid-run went from 272.3 to 205.7 MB, and at the end of generate from 233.5 to 170.7 MB.

Run `2026-11-29-l2vxpv`: 1h 56m; 11,309 input, 63.4M cached and 246,771 output tokens; about $23.64. `implement` cost the most ($14.23, 44 min), mostly the byte check and the GC tests. The review ($5.70) was worth it: it found the one unguarded line.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| `compare-on-artifact.ts` compares only runs with `onArtifact`, and its `heap` mode finds the smallest old space. For the plain half and the three-point heap table, implement wrote an untracked runner copy and a probe of its own. | About 10 min to build; two 40-minute byte-check passes, run in the background | tool-cost | `deno/scripts/spikes/compare-on-artifact.ts`: add `--without-artifact` and a `heap-points` mode | [#535](https://github.com/skmtc/skmtc/issues/535) |
| The review found that no test failed when `this.#refConsumers = new Map()` was removed. The author's mutation check had disabled the whole `#releaseRefChecks()` call, not each reset line. The GC test watched only the `OasRef`, which `#oasRefs` also holds. | 1 review round, address $1.51 | workflow | implement prompt (orbital-workflows): for a method that resets several fields, remove each field's line in turn, not the call | triage |
| A public `@internal` method on `ParseContext` failed `deno task check` (api surface: "1 re-shaped, needs a minor"). The release moved into `toReach()` behind a private method. | About 5 min, one extra commit | check | `.scripts/api-surface.ts`: say in the failure message that `@internal` members count, or skip them | triage |
| A test that used `@std/testing` `stub` on `registerOasRef` kept each call's arguments, so the refs it watched never went and the GC test failed falsely. | About 3 min | navigation | `deno/core/context/CLAUDE.md`: for leak tests, patch the prototype by hand, because `stub` keeps arguments | triage |
| `docs/reference/api/parse-context.md` said every run with `onArtifact` empties the maps. Runs with `inspect` or `attribution.postPass` do not. The review caught it. | Part of 1 review round | review-rule | none: the reviewer's stale-docs rule caught it | none: rule already works |
| `deno task check` failed in `check-work` on two new ResultsLog helpers that were not in `.scripts/work.json`. | About 2 min | steering | `deno/CLAUDE.md` "Instructions": name `deno task record-work` next to `deno task check` | triage |
| The data volume was 97–98% full (12–14 GiB free) during the byte check. | None this run; risk of ENOSPC | information | orbital-workflows: the disk gate of the #506 retro (orbital-workflows#73) | none: already filed (#73) |

## 3. Keep

- Forced-GC tests in `deno test` without a flag: `node:v8` `setFlagsFromString('--expose-gc')` plus `vm.runInNewContext('gc')` (`core/test/forceGc.ts`). Use a `FinalizationRegistry` for objects made in the same job, because a `WeakRef` keeps its target until the job ends. Record this in `deno/core/context/CLAUDE.md`.
- To prove a refactor of a data structure keeps its output, replay seeded random inputs against the old implementation written inline in the test, as the `ResultsLog` replay test does.
- Run the byte check from a detached `git worktree` at HEAD, so later edits in the checkout do not change the side being compared.

## 4. Deferred

- `ParseContext.toReach()` (`deno/core/context/ParseContext.ts`): a second call in a planned parse returns an empty `Reach` and gives no error. A later change that calls it twice would get a wrong file plan. This was proposed in the self-review; the review judged it not worth building.
- Non-schema components (`deno/core/parse/v3-*/components/toComponentsV3.ts`), item 5 of #529: about 2 MB on Graph. They are still parsed in full and kept through the run.
- `ResultsLog.capture` ignores the empty trail `[]`. Before, `[]` and `['']` shared one entry. Nobody meets this while every trail starts with `traceId`.
- Runs with `onArtifact` plus `inspect` or `attribution.postPass` release nothing: they never call `toReach`. A host that inspects a large document keeps the ref checks to the end of the run.
- `deno lint` on `deno/core/context/CoreContext.ts`: an unused `JsonFile` import (line 24) and an unused `msg` (line 1003), present before this PR.
- The reviewer's nit on `toFnv1aHash` (`deno/core/helpers/FoldedPaths.ts`): it builds an array once per `addFile`. It was kept for the const-only style. https://github.com/skmtc/skmtc/pull/532#issuecomment-7256349925
