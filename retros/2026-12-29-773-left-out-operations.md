# Retro: generate exits 0 when the only invalid operations are left out (#773)

## 1. Summary

#773 asked that `skmtc generate` exits 0 when the only invalid operations are ones that the project leaves out, with a mark on the issue and the rule in the docs. It also carried the test for #129.
All of it was delivered in https://github.com/skmtc/skmtc/pull/781 (core 0.83.0, cli 0.24.0). CI on `main` is green.
The run took 59m 30s, with 53m 01s of agent time and no wait on the operator.
It used 18,996 input, 47,764,490 cached and 221,718 output tokens. The recorded cost is $12.24. That is too low, because no author step has a price.
`review` has the highest recorded cost: $11.04 and 22m 21s. It found a rule with no test, two false sentences in the docs and one place without the rule. No behavior of core or the CLI changed after it. The findings were worth one review, but not clearly the highest level.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The review level `deep` was set in the ticket. `review` ran `/code-review xhigh`, whose one finding repeated the author's self-review and was not a defect by the ticket's decision. The four threads came from the reviewer's own checks. | $11.04 and 22m 21s, for four small fixes | tool-cost | `implement-ticket-dg`, `review`: at `deep`, give the reviewer the self-review findings, and let its own checks of each rule come before the skill. | triage |
| `implement` did not test that only an `error` issue gets the mark. The author assumed that the type check covers that line, and did not list it as untested. The pull request then said that each condition had a failing test. The reviewer removed the line, and 272 tests passed. | The one blocking thread of the round (`address` 3m 21s, `check` 4m 15s) | workflow | `implement` prompt, the "remove the line" question: ask for a list of every condition in the new code, with a test or the words "not tested" for each. | triage |
| The author gave a reason in `generate.md` ("The parser removed the operation") and a condition ("a run that did not fail") that the code does not have. The first came from the ticket's "Decided" list ("core dropped the operation"). | Two threads of the same round | ticket | `orbital-ticket-prep`: a reason in "Decided" is a claim about the code, so check it as an outside fact is checked. | triage |
| The author listed the server's `homePage.ts` under "Proposed, not built", though it is the ticket's rule at another place that tells callers how to read the issues. | One thread, a fix of about four lines | steering | `implement` prompt: "Proposed, not built" does not cover the ticket's own rule at another call site. | [Comment on orbital-workflows#80](https://github.com/dmitrigrabov/orbital-workflows/issues/80#issuecomment-8202379712) |
| After `deno task bump core cli --minor`, two skills still named the old versions and the API surface record was old. `server/openapi.json` was also not written again after the schema changed. The first `deno task check` failed at `verify-docs`, so no tests ran in it. | One failed gate and one more commit | check | `deno/.scripts/bump.ts`: after a minor bump, print the skills whose `describes` is behind, and the commands to run. | triage |
| The worktree had no root `node_modules` and no `oxfmt`, so the changed files were merged without a run of the formatter. | No time; the format is not known | check | Add `.orbital/bootstrap.sh` that runs `pnpm install --frozen-lockfile`. | [Comment on #218](https://github.com/skmtc/skmtc/issues/218#issuecomment-8202380638) |
| `implement` wrote a source file with a shell heredoc, which the step forbids. The session prompt of that step allowed heredocs. The author deleted the file and made it again. | About 1 minute | steering | Orbital's session prompt for author steps: remove the text that allows `sed`, heredocs and scripts for edits. | triage |
| Orbital recorded $0.00 for `implement`, and "unpriced" for `open_pr` and `address`. | The cost of the run is not known | information | Orbital's price table: add claude-opus-5-6. | [Comment on orbital-workflows#138](https://github.com/dmitrigrabov/orbital-workflows/issues/138#issuecomment-8202380170) |

## 3. Keep

- The ticket gave a table of exit codes and a list of test cases, one for each filter. The author wrote the tests from that list. `orbital-ticket-prep` can ask for such a list when a ticket changes a rule.
- The reviewer removed a condition in a scratch copy of core and ran the tests, and gave a fixture that works in the comment. Write this in the `review` prompt for a change that adds a rule.

## 4. Deferred

- `deno/core/context/GenerateContext.ts`, `markLeftOut`: a stack with only model generators loses the models from the inline schemas of an invalid operation, and the run now exits 0 with no warning. The ticket decided the exit code. Met by a user with only `gen-zod` or `gen-typescript` whose document has such an operation, on each run with core 0.83. [Deferred finding 1](https://github.com/skmtc/skmtc/pull/781#issuecomment-8201996263).
- `deno/docs/using/how-to/debug-failing-generation.md:73`, `deno/docs/using/how-to/install-a-generator.md:87` and `deno/docs/using/tutorials/02-multiple-generators.md:179`: the `jq` line reads `.manifest.parseIssues` from `generate --json`, where the key is `.parseIssues`, so it prints `null`. Met by a newcomer who follows one of these pages. [Deferred finding 2](https://github.com/skmtc/skmtc/pull/781#issuecomment-8201996263).
- `deno/docs/using/how-to/use-in-ci-cd.md`, the `jq` snippet: it fails on the `{ "type": "failed" }` object, which has no `parseIssues`. The guard `// []` would count 0 errors and hide the failure, so the snippet must read `type` first. Met by a CI job whose schema cannot be read. [Nit 2](https://github.com/skmtc/skmtc/pull/781#issuecomment-8201995658).
- `deno/server/src/homePage.ts`: no test checks that the prompt and `llms.txt` say how to read `leftOut`. Met by the next author who edits these texts. [Thread](https://github.com/skmtc/skmtc/pull/781#discussion_r5091883016).
- `deno/cli/commands/generate-switch.ts`: nobody ran `generate` with `serverUrl`, or with the real `gen-md-docs`, after the change. Met by a user of a deployed stack. [Pull request](https://github.com/skmtc/skmtc/pull/781).
- `deno/core/context/toIssuePlace.ts`: the reviewer did not check errors in a path item behind a `$ref`, or in `additionalOperations`. An error there may get no mark, and the run then exits 1 as before. Met by a user whose document has these forms.
