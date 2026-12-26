# Retro: `runArtifacts` runs `/artifacts` without HTTP (#523)

## 1. Summary

#523 asked `@skmtc/server` to export a function that does the run of `POST /artifacts` in the host's own process, with the document as an object and each file given when it is complete.
It was delivered in https://github.com/skmtc/skmtc/pull/746 and released as server 0.7.0. `follow_on` called the published package once. It did not check that cli 0.23.22 is on JSR.
The run took 53m 21s, of which 32m 10s was agent time and 15m 33s was waiting on the operator. It used 23,513 input, 16,756,856 cached and 105,162 output tokens.
The recorded cost is $4.08. That is too low: it holds nothing for the three steps on claude-opus-5-6, which used 9.8 million of the cached tokens.
`implement` took the most time (14m 18s) and almost certainly cost the most. It was worth it: the review found no blocking or should-fix defect. The review cost $2.38 and found the one flaw in the new public type.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The goal said "do NOT merge", but the workflow has no state for that. `merge` ran three times and stopped at `pr_blocked` with `needs_you`. Each resume ran `check` again on a head that was the same or already checked. The last `merge` found that the delivery lead had merged by hand. | `check` 4 visits and `merge` 3, 6m 58s and $1.38 together; one visit of each was needed for each head | workflow | `implement-ticket-dg.toml`: a "hold merge" input that sends `ready` to a gate named "Owner approves the release". Its resume goes to `merge`, with the approval in the context. | triage |
| The reviewer saw that `onArtifact` accepted an `async` callback whose rejection ends the host's process, and rated it a `follow-up`. The type was in a new public export, so a later fix would break callers. The delivery lead sent it back before the release. | `address` 3m 43s, one more `check`, and one more CI run | review-rule | `prompts/implement-ticket-dg/review.md`, the `should-fix` line: add "a flaw in the type of a new public export, when the fix after release is a breaking change". | triage |
| The ticket gave the signature `(path, content) => void`, and its own Context said that the callback cannot wait for a write. It did not join the two, and the author copied the signature and only documented the limit. | The same round as the row above | ticket | orbital-ticket-prep: for each callback in a proposed signature, state what happens when it is `async` and rejects. In TypeScript, `void` accepts it. | triage |
| Orbital recorded $0.00 for `implement` and `address`, and "unpriced" for `open_pr`. All three ran on claude-opus-5-6. The $0.00 rows look like a real price. | No time; the cost of this run and of each run on that model is unknown | information | Orbital's price table: add claude-opus-5-6. Until then, show "unpriced" for a step when any of its models has no price. | triage |
| In `implement`, a full `deno task check` ran while the break-the-line edits were in the same worktree, and it failed 5 tests. A shell command that chained those edits hung with no output, and the cause is not known. | One wasted full check of several minutes; not timed | steering | `prompts/implement-ticket-dg/implement.md`, line 34: add "make and restore each edit in its own command, with no gate running in this worktree". | triage |
| The ticket's trap said that `verify-docs` fails until `record-api-surface` runs. That record covers only core and lang-typescript (`deno/.scripts/api-surface.ts`), and this change was in the server. | One check of a false lead; not timed | ticket | orbital-ticket-prep: name that trap only when the ticket changes core or lang-typescript. | triage |

I found no open issue for these problems in either repository. #121 in orbital-workflows is near the first row, but it covers scope added to the ticket, not a merge that waits for approval.
This run opened no issue. The wait for the owner's approval was intended, and the repeated steps cost less than 15 minutes.

## 3. Keep

- The type test with `@ts-expect-error` shows that the compiler refuses a wrong use, and it fails when the type is widened. Write it in `deno/CLAUDE.md` as the way to test a public type.
- The ticket named the branch in `dispatchArtifacts` where the host's callback goes, and the tests to extend. This is already in orbital-ticket-prep.
- `follow_on` called the published package. It needs `--minimum-dependency-age=0` on the day of a release. Write the flag in `prompts/implement-ticket-dg/follow-on.md`.

## 4. Deferred

The one entry in the reviewer's [Deferred findings comment](https://github.com/skmtc/skmtc/pull/746#issuecomment-8090891142) was fixed in this run (06feca0d7). These remain:

- `deno/core/context/CoreContext.ts:167` and `deno/core/run/toArtifacts.ts:89`: core's own `onArtifact` still returns `void`, so it accepts an `async` callback, and nothing handles its rejection. Met by a host that calls `toArtifacts` directly and writes files from the callback. To narrow it is a breaking change for core. Found while writing this retro, by reading the types; not reproduced. #745 changes the same area.
- `deno/server/src/createServer.ts`, `runArtifacts`: there is no check at run time, so a JavaScript host can still pass an `async` callback. Met when its first write fails. [Comment](https://github.com/skmtc/skmtc/pull/746#issuecomment-8091031507).
- `deno/core/context/CoreContext.ts`, `#setupLogger`: a `logsPath` folder that does not exist makes the run throw a file error, not return a `RUN_FAILED` issue. Met by a host or a server that sets `logsPath` before it makes the folder. It is documented and tested as it is. Proposed: return `RUN_FAILED`, or create the folder.
- `deno/server/src/createServer.ts`, the routes `/subjects` and `/enrichment-defaults`: each still repeats the trace and span id setup. Met by whoever changes how a run is identified. The ticket excluded these routes.
