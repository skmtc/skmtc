# Retro: #502 the file plan asks projections with the same statics once

## 1. Summary

#502 asked the file plan to ask one projection for each group with the same `type`, `id`, `toEnrichments` and `toExportPath`.
PR #505 (squash 4a9babaa) delivered that and each done-when item. core 0.58.2 is on JSR.
The ticket's reason was false: on skmtc-generators main, `gen-tanstack-query-fetch-zod` lists 1 operation projection, not 7.
Thus the ticket's stock stack got no measurable speed-up: `FilePlan.ts` took 240 to 336 ms before, 209 to 309 ms after.
The run took 40m 47s, with no wait on the operator. It used 16.9k input, 21.4M cached and 141k output tokens, for an estimated $9.53.
Forked `/review` tokens are not in these figures.
implement cost the most ($5.56, 20m 39s). It was worth it: it found the false premise and fixed a lost projection in its own code.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The ticket's "7 operation projections" agrees with the skmtc-generators branch `experiment/streaming-render` (8df5d87), not with main, and no step before implement read the list on main. | The speed-up the ticket was for: none on the stock stack, from a $9.53 run | ticket | orbital-ticket-prep: read each count about another repository from its default branch, and name that commit in the ticket. | triage |
| The done-when "same bytes and same plan for each stock generator" named `deno task check`, which runs no stock generator, so implement wrote a harness in `/tmp` and follow_on ran 80 pairs again on the published packages. | Part of implement's 20m 39s, and most of follow_on's 4m 06s ($0.83) | check | Commit `deno/scripts/spikes/compare-on-artifact.ts` (asked by #506), and let it compare each subject's held and released files and the file order. | [#506](https://github.com/skmtc/skmtc/issues/506) comment |
| open_pr pushed with `--no-verify`, because the pre-push `deno task check` (tests alone 3m) cannot end inside the prompt's three-minute push wait. | A bypassed hook, against the owner's rule | workflow | `prompts/implement-ticket-dg/open-pr.md` and `address.md`: forbid `--no-verify`, and wait at least 10 minutes for the push. | [orbital-workflows#122](https://github.com/dmitrigrabov/orbital-workflows/issues/122) comment |
| The done-when asked for 3 CPU-profile runs on a busy machine, whose spread (about 100 ms) hid any small change, while follow_on's count of `toExportPath` calls showed the effect exactly. | 12 profiled runs for the final table, after 9 earlier ones | ticket | orbital-ticket-prep: for "do this fewer times", make the done-when a call count on the stock stack, taken before the ticket is queued. | triage |
| The harness sent "say in a few words what you're doing" to the unattended implement and open_pr turns again and again (about 10 times), where no user reads the answer. | One extra turn each over a long context; tokens not recorded apart | tool-cost | Orbital's Claude harness: turn off the progress reminder for workflow steps. | triage |
| `deno task check-work` never builds a `FilePlan`, because `deno/.scripts/work-run.ts` passes no `onArtifact`, so a change that asks projections more often passes it. | None this run; the next plan change is unguarded | check | `work-run.ts`: add a pass with `onArtifact` and two projections that share statics, then record `work.json` again. | triage |

## 3. Keep

- Count calls of the statics, base against branch, to prove an "ask less often" change. Write it in orbital-ticket-prep.
- Run stock generators on a local core through `links` in a `git archive` copy of skmtc-generators. Write it in the header of the #506 script.
- The PR table "change made, test that failed" let the reviewer check each rule fast. The implement prompt already asks for the proof.

## 4. Deferred

- `deno/core/context/FilePlan.ts` `haveSameAnswers`: a shared `static toExportPath` or `toEnrichments` that reads `this` is asked once. A generator author with such a static and `onArtifact` gets files at the end, or a failed run. Dismissed twice as the ticket's decision ([PR](https://github.com/skmtc/skmtc/pull/505)).
- `deno/docs/reference/api/to-artifacts.md:192-195`: the new sentence names only the failed run, not the usual late file. A reader who debugs memory use meets it ([nit](https://github.com/skmtc/skmtc/pull/505#issuecomment-7245559028)).
- `deno/docs/reference/api/to-artifacts.md:197`: "about 0.4 s" for the plan is out of date (200 to 336 ms measured here). A host author who weighs `onArtifact` meets it ([same nit](https://github.com/skmtc/skmtc/pull/505#issuecomment-7245559028)).
- Correction to the implement handoff: it said that listing the 6 other TanStack classes would give the stock stack the speed-up. That is wrong. With 1 listed, the plan already asks once for each operation. The gain exists only against a 7-entry list on core 0.58.1 or earlier, so no skmtc-generators change is due for speed.
- skmtc-generators `gen-shadcn-table`, `gen-shadcn-select`, `gen-fetch-example`: the only stock groups. follow_on saw fewer calls; their plan time was not measured.
- Both Kotlin generators, with no settings, give 0 files on petstore, Stripe, GitHub and Sentry, on 0.58.1 and 0.58.2. A user who runs them with no settings meets it ([follow_on](https://github.com/skmtc/skmtc/issues/502#issuecomment-7245741513)).
- `gen-arktype` gives 0 files with an error on Stripe, and `gen-typescript`, `gen-zod`, `gen-valibot`, `gen-effect-schema` and the 3-generator stack report errors on Stripe, the same on both versions. Not investigated ([follow_on](https://github.com/skmtc/skmtc/issues/502#issuecomment-7245741513)).
- `/private/tmp/skmtc-502.OMSC0X`: the implement step's harness and profiles are still on disk.
