# Retro: `toArtifactsSteps` gives each file of a run in a step of its own (#745)

## 1. Summary

#745 asked `@skmtc/core` for a run that stops after each file, so that a host can write the file before the next one is made.
It was delivered in https://github.com/skmtc/skmtc/pull/750 and released as core 0.80.0, with cli 0.23.25. Both are on JSR.
The run took 3h 09m: 1h 58m of agent time, 7m 50s in the queue and 12m 19s of waiting on the operator.
It used 30,706 input, 39,907,211 cached and 254,453 output tokens.
The recorded cost is $11.26. That is too low, because the steps on claude-opus-5-6 are recorded as $0.00 or unpriced.
`review` has the highest recorded cost, $9.08. It found no code defect and two real errors in the docs of a new public API. That is a high price for them, but a deep review was the delivery lead's choice for this change to the run loop.
`implement` took the most time (49m 14s). It was worth it: no later step found a defect in its code.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The ticket's "Time" item needs a median within 3%, but runs share one machine. The load was 90 to 139 in `implement`, so its table was noise. The review could not measure either, and `check` stopped the run as `blocked`. | `pr_blocked` 17m 58s over two visits (the second was for the release approval), about 10 minutes of waiting in `address`, and four tables in total | ticket | orbital-ticket-prep: for a time limit, name the measure that decides when the load is high, such as instructions retired, and its limit. | triage |
| The pre-push hook refused two pushes of the same commit. `required-generators` tests in `cli/lib/doctor-headless.test.ts` passed the 20 s limit of `deno bundle` under load. Three of them had failed in `implement` too. | About 12 minutes for the two pushes; the time in `implement` was not measured | check | `withJsrRegistryServer`: fill the esbuild cache once for the file. `runDoctor`: let the test set a longer `timeoutMs`. | https://github.com/skmtc/skmtc/issues/755 |
| `open_pr` ran for 21m 04s and wrote 3,797 output tokens. Most of that was the pre-push gate on a loaded machine, after `implement` had run the same checks. | Up to 21 minutes | workflow | `implement-ticket-dg`: limit how many runs do a full gate at one time on one machine. | triage |
| Main took this branch's version twice, with core 0.79.0 and then 0.79.1, while the pull request waited. Each time needed a merge, a new bump, a full gate and a CI round. | About 6 minutes for the second; the first shared its visit | workflow | The step that merges: fetch main, run `version-check`, and bump again just before the merge. | Comment added to the open issue in the workflow's repository |
| I edited the signature on `to-artifacts.md` and kept a type parameter that the code does not have. The JSDoc still said "A promise resolving to". The reviewer found both. | One `address` round, about 15 minutes with its push | check | `deno/docs/verify-docs.ts`: compare the type parameters of each `export function` and `export type` in `reference/api/` with `deno doc --json`, and refuse `@returns A promise` on a function that returns no promise. | triage |
| `follow_on` wrote on the ticket that the time was not measured after the merge of 0.79.1. `check` had measured it (+0.3%) in a comment on the pull request. The third visit of `check` replaced the summary that said so. | No time; the ticket's last comment is wrong | workflow | `implement-ticket-dg`: keep the summary of each visit of `check`, or tell `follow_on` to read the pull request's comments before it calls an item unproven. | triage |
| Orbital recorded $0.00 for `implement` and `address`, and "unpriced" for `open_pr`. The retro of #523 reported the same. | No time; the cost of this run is unknown | information | Orbital's price table: add claude-opus-5-6. Until then, show "unpriced" for a step when any of its models has no price. | triage |

This run opened one issue, #755. #662 is the same gate under the same load, but in another file and with another cause.

## 3. Keep

- `compare-on-artifact.ts time` waited for a load under 8 in a small script, and took its 10 runs in 40 s. Write the load limit in the header of `deno/scripts/spikes/compare-on-artifact.ts`.
- Each guard line was removed in turn to see a test fail. The review then found no rule without a test. This is already in the workflow's prompts.
- The delivery lead's message gave the order of the commands for a second bump. Write that order in `deno/CLAUDE.md`, "Version check": merge, bump, `record-api-surface`, `bump-plugin`, `build-directory-plugin`.

## 4. Deferred

The reviewer posted no "Deferred findings" comment. These remain:

- `deno/core/run/toArtifactsSteps.ts`: a host that changes its document while a run is paused gets later files with the new content, and no issue. Met by a host that edits the document between steps. It is documented, not enforced. Proposed: a snapshot in the first step, which costs memory. [Pull request](https://github.com/skmtc/skmtc/pull/750).
- `deno/core/run/toArtifacts.ts:21` and `:118`: the JSDoc examples pass `documentObject` and an old form of `skip`. The code takes `document: { type: 'oas', value }`. Met by each reader who copies an example from JSR. It is older than this change.
- `deno/core/context/CoreContext.ts`, `toArtifactsSteps`: the constructor opens the log file, so a caller who makes the context and takes no step leaves it open. It is `@internal`, and the public export does not have the problem.
- `deno/core/run/toArtifacts.ts`, `onArtifact`: its type still accepts an `async` callback, and nothing handles its rejection. The docs now warn and send such a host to `toArtifactsSteps`. To narrow the type is a breaking change.
- `deno/server/src/createServer.ts`, `runArtifacts`: there is no check at run time for an `async` callback. Met by a JavaScript host when its first write fails. [Retro of #523](2026-12-26-523-run-artifacts.md).
- `deno/core/context/CoreContext.ts`, `#setupLogger`: a `logsPath` folder that does not exist makes the run throw, not return a `RUN_FAILED` issue. Met by a host that sets `logsPath` before it makes the folder. [Retro of #523](2026-12-26-523-run-artifacts.md).
- `deno/server/src/createServer.ts`, the routes `/subjects` and `/enrichment-defaults`: each repeats the trace and span id setup. Met by whoever changes how a run is identified. [Retro of #523](2026-12-26-523-run-artifacts.md).
