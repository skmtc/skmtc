# Retro: a checkout under a dot-directory is linted like any other (#474)

## 1. Summary

#474 asked that `@skmtc/lint-plugin` judge a file by its path below the lint root, because its rules were silent in each Orbital worktree.
It was delivered in https://github.com/skmtc/skmtc/pull/758 and released as lint-plugin 0.1.5, which is on JSR.
The run took 48m 00s: 21m 12s of agent time and 23m 05s of waiting on the operator.
It used 19,985 input, 8,032,644 cached and 76,437 output tokens.
The recorded cost is $2.91. That is too low, because the steps on claude-opus-5-6 are recorded as $0.00 or unpriced.
`review_standard` has the highest recorded cost, $1.84. It posted one finding, which the author had already reported, so its value was the decision to fix it.
`implement` took the most agent time (8m 29s). It was worth it: the ticket's Context section named the file, the signature and the traps, and no step had to change the design.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The run's goal said "Never push", but the prompts of `open_pr`, `address` and `retro` say to push, and the workflow has no push gate. `open_pr` returned `blocked`, and `check` stopped at `pr_blocked` because the fix was not on GitHub. | Two stops for the operator, 23m 05s of waiting in total | workflow | `implement-ticket-dg`: add an input that says who pushes, with a push gate for the operator, or keep push limits out of its goals. | https://github.com/dmitrigrabov/orbital-workflows/issues/136 |
| The ticket got 11 evidence comments from runs in skmtc-generators, from 28 November to 10 December, before a run took it on 27 December. The fix then took one `implement` turn of 8m 29s. | About 1 to 7 minutes in each of those runs, by their comments | workflow | orbital-triage: queue a `check` ticket at once when a third retro reports it. | triage |
| My self-review found that `Deno.cwd()` throws when the working folder was deleted, a regression of this diff. The `implement` prompt says to list a finding that needs a fallback and not to build it, so the reviewer had to ask for it. | One review round: `address` 0m 58s, and part of `check` (5m 34s over two visits) | steering | `implement` prompt, the paragraph on "Proposed, not built": except a failure that the diff itself adds, which is fixed in the self-review. | triage |
| The reviewer's suggested test passed `undefined` as the root. That takes the default argument, so the test would pass without the fix. The author saw it in `address`. | No time; a test that proves nothing, if it had been copied | review-rule | Review prompt: a suggested test must say which line makes it fail when removed. | triage |
| The worktree had no root `node_modules`, so the format check ran with an unpinned `npx -y oxfmt`, not the repository's version. | Under 1 minute | check | Add `.orbital/bootstrap.sh` that runs `pnpm install --frozen-lockfile`. | Comment added to https://github.com/skmtc/skmtc/issues/218 |
| Orbital recorded $0.00 for `implement`, and "unpriced" for `open_pr` and `address`. The retros of #523 and #745 reported the same. | No time; the cost of this run is unknown | information | Orbital's price table: add claude-opus-5-6. | triage |

## 3. Keep

- The author tested the unreleased plugin on a real consumer: a clone of skmtc-generators under a dot-directory, with its `lint.plugins` entries pointed at the branch's `mod.ts`. One ignore was removed to see a rule report. Write this in `deno/lint-plugin/README.md`, "Development".
- Each rule was broken in a scratch copy of the package, so the worktree never held a broken line. Write this in the `implement` prompt, next to "remove the line, run the test".

## 4. Deferred

The reviewer posted no "Deferred findings" comment. These remain:

- skmtc-generators, `lint.plugins` in each `deno.json`: the pins are at 0.1.4, so `deno lint` still fails there in an Orbital worktree until they move to 0.1.5. Met by the next run in that repository. The last proof of #474 is a clean lint there with the published 0.1.5. [Pull request](https://github.com/skmtc/skmtc/pull/758).
- `deno/lint-plugin/README.md`, "Development": it says that the Kotlin scaffolder trips four rules, but `src/test/scaffold.test.ts` says that all three are clean. Met by a reader who changes a scaffolder. It is older than this change.
- `deno/lint-plugin/src/shared/target.ts`, `toJudgedSegments`: the comparison with the root is case-sensitive. On Windows, a drive letter in another case would make a file count as outside the root. The reviewer dropped this, because nobody could check it without a Windows host. Met, if it is real, by an editor on Windows. [Pull request](https://github.com/skmtc/skmtc/pull/758).
- `deno/lint-plugin/src/shared/target.ts`: `deno lint` started inside `demo/` or `.scripts/` now lints that folder. It follows from the ticket's decision and is in the README. Met by someone who runs lint from such a folder.
- `deno/lint-plugin/src/shared/target.ts`, `toLintRoot`: the case of a deleted folder was tested with a stub and in a real process, but not again through `deno lsp`. Met by an editor that outlives its worktree. [Thread](https://github.com/skmtc/skmtc/pull/758#discussion_r5065637955).
