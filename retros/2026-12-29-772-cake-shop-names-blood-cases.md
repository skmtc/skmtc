# Retro: Cake Shop Names has the cases that the Blood review found (#772)

## 1. Summary

#772 asked for four new patterns in Cake Shop Names, the models `Show` and `Eq`, three entries in `patternsNotValid`, and a step on a test of names in the language guide.
All of it was delivered in https://github.com/skmtc/skmtc/pull/774, and `@skmtc/cake-shop` 0.4.1 is on JSR. The review was clean, with two optional nits.
The run took 20m 15s, with 16m 08s of agent time and no wait on the operator.
It used 14,923 input, 8,947,708 cached and 70,736 output tokens.
The recorded cost is $3.09. That is too low: `implement` is recorded as $0.00 and `open_pr` as unpriced.
`review_standard` has the highest recorded cost: $2.55 and 5m 09s. It found two nits in the docs and no defect, which is little for a change that is mostly generated data.

## 2. Findings

| What happened | Cost | Kind | The change that prevents it | Issue |
| --- | --- | --- | --- | --- |
| `review_standard` ran `/code-review high` on a diff of 639 added lines, of which 519 are generated documents. The author had run the same review. The reviewer and `follow_on` each ran the names tests and `build-names` again. | $2.55 and 5m 09s, for two nits | tool-cost | `implement-ticket-dg`, review routing: for a diff that is test data, generated files and docs, leave the generated files out of the review and use a lower level. | triage |
| The worktree root is a folder named `deno` that holds the repository, whose packages are in its own `deno/`. The first commands of `implement` and of `follow_on` ran in the wrong directory and failed. | About 1 minute in `follow_on`, one failed batch of reads in `implement` | navigation | `implement-ticket-dg`, `create_worktree`: name the worktree folder after the ticket, not after the project folder. | triage |
| The worktree had no root `node_modules`, so `npx oxfmt` ran 0.85.0 and not the pinned 0.79.0. It reformatted a test block that the change did not touch. The author's own read of the diff found it after the first commit. | About 1 minute and part of one extra commit | check | Add `.orbital/bootstrap.sh` that runs `pnpm install --frozen-lockfile`. | [Comment on #218](https://github.com/skmtc/skmtc/issues/218#issuecomment-8200128498) |
| `names.test.ts` on `main` does not pass the pinned oxfmt 0.79.0, so an author who formats a changed file also changes other lines. | Part of the same commit | check | Format the repository once, then run `pnpm format:check` in CI. | [Comment on #69](https://github.com/skmtc/skmtc/issues/69#issuecomment-8200128904) |
| No test compares the counts in `names/README.md` with the list. The ticket had to give the three numbers, and the author, the reviewer and `follow_on` each checked them by hand. | Under 1 minute in each step | check | `deno/cake-shop/names/names.test.ts`: read the counts from the README and compare them with `patterns`. Or remove the counts. | triage |
| The author added a rule to `names.test.ts` and did not add it to the table "The tests that define it". The reviewer saw it, as an optional nit, and it merged as it was. | One nit, still open | steering | `deno/cake-shop/names/README.md`, "Add a pattern": add a step that says to update the table when a test gets a new rule. | triage |
| Orbital recorded $0.00 for `implement` and "unpriced" for `open_pr`. The retro of #474 reported the same. | No time; the cost of the run is unknown | information | Orbital's price table: add claude-opus-5-6. | triage |

## 3. Keep

- The ticket's Context section gave the line to copy for each pattern, the outside facts with sources, and the traps. The author needed no other research. The `orbital-ticket-prep` skill already asks for this section.
- A probe that ran core on the three paths that are not valid, before a comment said that core reports no issue for them. Write this in the `implement` prompt, next to "does every comment match the code".

## 4. Deferred

The reviewer posted no "Deferred findings" comment. These remain:

- `deno/docs/contributing/add-a-language.md`, section 2, step 12: "Add a test of names" names no file, and step 11 lists `names.test.ts`, so a reader can take the two as one. Met by the author of the next language. [Nit 1](https://github.com/skmtc/skmtc/pull/774#issuecomment-8199967383).
- `deno/cake-shop/names/README.md`, "The tests that define it": the row of `names.test.ts` leaves out the rule for the signs in a path. Met by a reader who adds a path pattern. [Nit 2](https://github.com/skmtc/skmtc/pull/774#issuecomment-8199967383).
- `deno/cake-shop/names/patterns.ts`: no test fails when an entry of `patternsNotValid` is removed, or when a pattern is removed and the documents are built again. Met by someone who edits the lists. [Pull request](https://github.com/skmtc/skmtc/pull/774).
- `deno/cake-shop/names/README.md`: `ste check` reports four findings in lines that are older than this change. Met by the next author who edits the file.
- `deno/docs/friction-log/2026-12-29-blood-language-and-sdk.md`, entry 2: its status is still `open`. The cases are now in Names, but nobody has read what the other generators write for them. Met by the work on https://github.com/skmtc/skmtc-generators/issues/297.
