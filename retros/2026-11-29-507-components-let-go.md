# Retro: #507, pass 1 lets each parsed component schema go

## 1. Summary

#507 asked that a run with `onArtifact` let each parsed component schema go as soon as pass 1 parses it, with a shared mark in its place, and that the mark never reach a generator. PR #517 delivered this as core 0.58.6 (squash 4d71b49e). CI on main is green, and the follow-on step checked the published package. The byte check gave 250 of 250 pairs the same on base 36097b6e. On the merged base, 226 pairs plus the reviewer's 25 Microsoft Graph pairs were the same. The end-of-pass-1 heap on Microsoft Graph went from 270.5 to 260.0 MiB. Run `2026-11-28-7x4j8s`: 1h 06m, 22,341 input, 38.4M cached and 151,555 output tokens, about $15.96. `implement` cost the most ($8.54, 25 min), mostly the 40-minute byte check run twice. The review ($3.31) was worth it: it found the one blocking defect.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The ticket said the on-read record "replaces every entry before generation starts". On main, `toFilePlan` runs before `BuiltOnRead.start`, and the plan hands projection statics the pass 1 operation, so a static that resolved a schema ref cached the mark. The author wrote "the statics get no schema" without checking; the reviewer reproduced the leak. | 1 review round, about 14 min address and 5 min check, about $2.60 | ticket | In `orbital-ticket-prep`, check each "before X" ordering claim in Context against the call order in the code. For core run-order tickets, list `GenerateContext.#runBySubject`'s steps (plan, then on-read start, then steps). | triage |
| #512 merged as core 0.58.5 while #517 also bumped to 0.58.5 from the same base. Git saw no conflict, and only the reviewer (and an operator message) caught it, so main had to be merged and the bump rerun. | 1 should-fix round, an operator message | workflow | In `implement-ticket-dg`, have `check` or `merge` run `deno task version-check --base origin/main` on the head merged with main before merging. | [orbital-workflows#105](https://github.com/dmitrigrabov/orbital-workflows/issues/105) |
| The first `compare-on-artifact.ts compare` run was invalid. The branch side links the live checkout, so committing `deno task bump core` partway through made later pairs load two cores ("is not a code file"). | about 15 min of a 40-min run, stopped and rerun | tool-cost | `deno/scripts/spikes/compare-on-artifact.ts`: give the branch side a `git archive` of HEAD (or of a stash of the tree) at start, as the base side gets, so edits made during the run do not reach it. | triage |
| The address step's rerun of the byte check against the new main stopped at 226 of 250 pairs when the turn ended. The check step had to rerun the Microsoft Graph pairs. | 24 pairs run again in check (part of its 5.5 min) | workflow | The workflow needs a sanctioned way for a step to wait on a background job of 40+ minutes, or `compare` needs a `--resume` that skips pairs whose outputs already exist. | [orbital-workflows#92](https://github.com/dmitrigrabov/orbital-workflows/issues/92) |
| `compare-on-artifact.ts heap` measures the smallest old space, not the live heap at the end of pass 1 that the done-when asks for. I wrote a scratch probe, and its first run failed because `/tmp` is a symlink to `/private/tmp`, so the core import map did not match. | about 8 min | tool-cost | Add a `pass1` mode to `compare-on-artifact.ts` that parses with `markPlannedParse`, then GCs and prints `heapUsed`, with paths resolved by `realPath`. | triage |
| A ticket comment at 23:42, after the run started, added scope (replace the stack that gives no files, flag NO-FILES). Only the pre-handoff reread of the ticket found it. | about 6 min, caught in time | ticket | Ticket-prep puts late scope into the body's Done-when, not only a comment, as orbital-workflows#121 asks for the review stage. | triage |
| The worktree root is `.../xf_-ws9yRW/deno` with the Deno workspace at `deno/deno`. The first `git` command at the parent failed, and `deno task check` once ran from the repository root ("Task not found"). | a few minutes, met by two steps | navigation | Name the worktree directory after the run id without the repository's `deno` suffix, or say in the step prompt that the Deno workspace is `<worktree>/deno`. | triage |

## 3. Keep

- Breaking each guard in turn and seeing its test fail found nothing broken here, but it proved that the leak test catches the plan-order bug once a static reads a schema. It is already in the workflow's prompt.
- Checking each written value by identity against the mark in a shared `seen` list catches a leak that a byte comparison misses (stock generators read no schema in statics). Record this in `deno/core/context/CLAUDE.md` as the pattern for leak tests on built-on-read state.

## 4. Deferred

- `deno/core/parse/toComponentSchemas.ts` `parsedSchemaMark`: one module-level `OasUnknown` that is not frozen. A write to a marked entry before `BuiltOnRead.start` would show in every entry and in later runs in the same worker. Nothing writes to it today. From the self-review, proposed and not built.
- `deno/core/parse/toComponentSchemas.ts` and each `toSchemasV3` loop: a component schema named `__proto__` sets the record's prototype and disappears without a report. Pre-existing, met by any document with that name. From the self-review.
- `deno/docs/reference/api/to-artifacts.md`: the timing "about 3.0 s, not 2.5 s" was not measured again after #507 or #512. Met by readers who size runs from it.
- The memory figure (270.5 to 260.0 MiB) was measured before the merge of #512 and the plan-order fix, on local Deno only, not the Cloudflare Worker experiment the ticket cites. Not measured again by any step.
- Byte check on the merged base: of the 250 pairs, 226 ran in address and the reviewer ran 25 (Microsoft Graph). The rest of the merged-base run did not finish in one pass. See PR #517 comment 7248079450.
