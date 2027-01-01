# RESUME: the edge case linter (2027-01-01)

Pickup notes for the next session. The previous RESUME (#387, the `ref`
model API, 2026-11-24) is in git history: `git show 1c9957c4a:RESUME.md`.

## State

- **Released:** `@skmtc/cli` 0.28.7 and `@skmtc/cake-shop` 0.5.6 are on
  JSR. No PR of this work is open in skmtc.
- **Ruleset:** `skmtc:edge-cases` in `skmtc-lint/src/rules/edge_cases.rs`.
  Each message starts with the case in the document, then says what Skmtc
  does and what to change (#827).
- **Worktree:** `skmtc-root/skmtc-worktrees/edge-case-merge-rules`. Start
  a new branch from `origin/main`.
- **Hub:** production runs the linter of 0.28.5 and the docs page of
  cake-shop 0.5.6.
- **Scope set by the owner:** linter work only. No change to core. A
  rule finds a form of the document and names its case. It does not work
  out what the parser does with one document.

## Next

1. **skmtc/skmtc#835.** Six more places that the parser does not read,
   where a rule still says that Skmtc removes a schema. The ticket has the
   steps. Check each place in 3.0, 3.1 and 3.2.
2. **Update the linter in skmtc-hub** (`packages/openapi-linter`) to the
   newest build. Wait until the branch `feat/lint-rules-page` of the
   `linter-view` session merges: it splits the edge case page into one page
   for each rule, and a hub PR that changes that page conflicts with it. Run
   `pnpm --filter docs edge-cases-page` in the same PR, because a docs test
   fails when the wasm has a rule with no page. A production deploy needs
   the owner's yes.
3. **skmtc/skmtc#817.** Older review findings on four rules.
4. **The `undecided` entries** of `deno/cake-shop/edge-cases.json`. Each
   needs the owner's decision on what Skmtc does. Do not ask about them
   one by one: bring them together.

## Parked by the owner

Core changes: skmtc/skmtc#815, #821 and #822.

## Not verified

- The hub with the linter of 0.28.7. Production has 0.28.5.
- The lines of the `skmtc-not` message in the hub's problems panel: the
  owner saw them and said that they work. No test in the hub holds them.

## Suggested skills

- `skmtc-debug`: to read what the parser builds for a document.
- `docs-writing` and `ste100`: the edge case page and the CLI reference
  (the STE hook checks `docs/`).
