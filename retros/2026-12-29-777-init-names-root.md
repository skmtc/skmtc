# Retro: init names the Skmtc root it wrote to (#777)

## 1. Summary

#777 asked that the output of `skmtc init` names the Skmtc root, and warns when the root is a folder above the current one.
All of it was delivered in https://github.com/skmtc/skmtc/pull/779, as `@skmtc/cli` 0.23.34. The review had one round, with one should-fix and one deferred finding.
The run took 37m 02s, with 32m 48s of agent time and no wait on the operator.
It used 18,391 input, 10,126,159 cached and 92,413 output tokens.
The recorded cost is $3.18. That is too low: `implement` is recorded as $0.00, and `open_pr` and `address` are unpriced.
`review_standard` has the highest recorded cost: $2.38 and 5m 09s. It was worth it, because it found the one gap that the author had seen and left.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| The self-review found that `existed` in a root above had no warning. The author filed it under "Proposed, not built". The reviewer raised it as should-fix, because "What to change" in the ticket has the rule with no exception. | One review round: 7m 24s in `address` and `check` | steering | `implement` prompt: before "Proposed, not built", compare the finding with each rule in "What to change", not only with "Done when". | [Comment on #80](https://github.com/dmitrigrabov/orbital-workflows/issues/80) |
| The ticket's two lists differ. "What to change" asks for the warning on "the result". "Done when" asks for `rootFrom` only "for `created`". The author followed the narrower one. | The same round | ticket | `orbital-ticket-prep` skill: for each rule in "What to change", check that "Done when" covers each result type, or states the exception. | triage |
| The pre-push hook ran the full gate in `open_pr` on the commit that had passed `deno task check` in `implement`. No file had changed between the two runs. | Most of the 3m 07s of `open_pr` | tool-cost | `.githooks/pre-push`: record the tree hash that passed `deno task check`, and accept the same clean tree without a second run. | triage |
| The worktree root is a folder named `deno` that holds the repository's own `deno/`. The author read `cli/...` from the wrong folder in two batches of commands, and all of them failed. | 6 failed calls, under 1 minute | navigation | Orbital `create_worktree`: name the worktree folder after the ticket or the run. At least six earlier retros report the same. | triage |
| The author changed test fixtures with a Python script. The step forbids this, but the user's `CLAUDE.md` permits a script for a repetitive change in code. The author reverted the file and used Edit. | 1 extra batch of edits, under 1 minute | steering | `implement` prompt: use the exception in the user's `CLAUDE.md`, or say that it does not apply. | [Comment on #137](https://github.com/dmitrigrabov/orbital-workflows/issues/137) |
| Orbital recorded no cost for the three steps that ran on claude-opus-5-6. | No time; the cost of the run is unknown | information | Orbital's price table: add claude-opus-5-6. | [Comment on #138](https://github.com/dmitrigrabov/orbital-workflows/issues/138) |

## 3. Keep

- The ticket's Context section named each file, the pattern to copy (`toAliasLine`) and the trap of the home folder. The author did no other research to find the place of the change. The `orbital-ticket-prep` skill already asks for this section.
- `withRootFolders` in `deno/cli/tests/mocks/root-folders.mock.ts` runs a test in real folders, with or without a root above. Name it in `deno/cli/CLAUDE.md`, for tests that need a real walk up.

## 4. Deferred

- `deno/cli/lib/to-root-path.ts`, `toAncestorRootText`: the warning does not say to delete the project that `init` just created in the root above. Someone who follows the warning leaves that project there, and later users of that root see it in `skmtc list`. [Deferred findings](https://github.com/skmtc/skmtc/pull/779#issuecomment-8200870032).
- `deno/cli/lib/cli-schema.ts`, the `init` entry: the description says "Initialize a new project in current directory". This is not true when the root is a folder above. Met by a reader of `skmtc init --help` or of the CLI reference. [Pull request](https://github.com/skmtc/skmtc/pull/779).
- `deno/cli/lib/init-headless.ts`, `validateBasePath`: `follow_on` reports that a flag `init` does not know, such as `--strict`, can become the `basePath` with no error. Met by someone who mistypes a flag. Only `follow_on` saw this, and nobody has looked for the cause.
- `deno/docs/friction-log/2026-11-07-commander-cli-generator.md` entry 2 and `2026-12-29-trigger-dev-remix-routes.md` entry 3: the status is still `open`, although #777 delivers the fix. Met by the next review of the friction log. [Ticket](https://github.com/skmtc/skmtc/issues/777).
- `deno/cli/tasks/CreateProjectTask.tsx`: nobody ran the interactive `init` by hand at a terminal. A test renders the task with `Project.create` stubbed. Met by a user whose terminal wraps the long path or the warning badly. [Pull request](https://github.com/skmtc/skmtc/pull/779).
