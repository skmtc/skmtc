# 2026-12-29 — Projection paths experiment

A design experiment on a local copy of `@skmtc/core` and the language packages in a worktree of
`skmtc-generators` (branch `experiment/projection-paths`, not pushed). The principle under test:
only projections write to files, and a snippet goes only into the file of its parent. The work
had five parts: branded export paths, the Index, and one `insert` for each kind of subject. The
other two were the parser rule that makes each body and each response a component, and
`extracted` on a ref.

## Knowledge acquired

The session worked in core (`ParseContext`, `GenerateContext`, the extraction step) and in about
40 generators.

| # | What I learned | Doc implication |
|---|----------------|-----------------|
| K1 | A model generator gets a plain ref (`RefParts`: `refName`, `refPath`) in `isSupported`, `transform` and the naming statics. An operation generator gets an `OasRef` object at a place in the document. The two look alike and have different abilities. | Generator skill, `references/model.md`: say which ref each function gets, and what it can answer |
| K2 | "Extracted" was a method of `OasRef` only (`isExtracted()`), so a model generator could not ask it. On the branch it is a field, `extracted`, of the plain ref and of `OasRef`. | API reference for `RefParts`, and the skill's table "What Skmtc already does" |
| K3 | `isExtracted()` was false for each component of a document that `extractInlineSchemas` wrote, because the rewritten document has those schemas as ordinary components. The branch marks them with `x-skmtc-extracted`, and the parser reads the marker. | Concept doc for the extraction step |
| K4 | The parser extracts by kind: an object, a union, an intersection, and an enum of two values or more. An array and a scalar stay in place. The branch adds one rule by position: the schema of a body or a response is always a component. | Skill row for `insertNormalizedModel`, which says "an inline object, enum, union or intersection" |
| K5 | A language with no free alias (Java, C#) has no declaration for a component that is an array or a scalar. Its model generator writes a wrapper record, or no file. A rule that makes more components changes its output most. | `add-a-language.md`: a section on components with no declaration |
| K6 | `typecheck.test.ts` of a generator asserts a file count before it compiles. When the count changes, the test fails before the compiler runs, so the result says nothing about the output. | Test guide in the generators' `CLAUDE.md` |
| K7 | A property getter on `OasRef` is read by `assertEquals` when it compares two objects. A getter that needs the document fails on a ref that a test builds with no document. | None; a note in the code is enough |
| K8 | An arrow function made inside `toFilePlan` and stored on a projection keeps every subject of the run alive. The fix was to make it outside that scope. | None |
| K9 | `transform` that calls `toOperationContentSettings` for each operation, for a definition that many operations share, gives a `DUPLICATE_NAME` warning for each one. The shared definition is a projection with params, inserted once. | Generator skill, `references/engine.md`, accumulators |

## Index

| # | Entry | Severity | Status |
|---|-------|----------|--------|
| 1 | A model generator and an operation generator hold two kinds of ref, and the skill does not say so | friction | open |
| 2 | A parser rule by position changed the output of 27 generators, and no check showed which changes were wanted | friction | open |
| 3 | The compile checks fail on a file count before they compile | friction | open |
| 4 | The same class was copied into eight model generators | friction | open |
| 5 | A script that stops at the first mismatch leaves later files as they were | polish | open |
| 6 | Proposals put a language rule into core, and widened a rule past the place it was for | friction | open |

---

### 1. A model generator and an operation generator hold two kinds of ref, and the skill does not say so [friction]

Observed while making the Java model generator skip a component that the parser made.

**What happened:** The operation generator asked `schema.isExtracted()` at a response. The model
generator could not: `isSupported({ context, ref })` gets a plain value with two fields. I first
reported this to the owner as "it gets the name, not a ref", which read as a bug. Three designs
followed: a function on the context, a full `OasRef` built by the engine, and a small class. The
owner chose a fourth: a field `extracted` on the plain ref.

**My assumption:** That `ref` in a model generator is the same object as a ref in a schema.

**Why it matters:** The two share a name and two fields, so code that takes one accepts the
other. The difference shows only when one of them does not have a method. A fact about a ref has to be on
the form that both kinds of generator hold, or one of them cannot ask. A full `OasRef` for a
subject would claim a position in the document that it does not have: its `stackTrail` goes into
attribution.

**Possible fixes:** Unresolved in the docs. The skill could state the two forms beside each
entry function. Core could give the two forms different names in types and in prose.

**Version anchor:** local copy of `@skmtc/core@0.82.0`, branch `experiment/projection-paths` at
`c43922f2`

**Status:** open

### 2. A parser rule by position changed the output of 27 generators, and no check showed which changes were wanted [friction]

Observed after the rule "the schema of a body or a response is always a component".

**What happened:** The tests of 27 generators failed. For a schema-library generator the change
was the goal: a hook imports `getApiCategoriesResponse` from the model generator's file. For a
typed SDK it lost information: `Result<Vec<Category>>` became
`Result<GetApiCategoriesResponse>`, and Java got a wrapper record. The tests could not tell the
two apart. I regenerated the Cake Shop output of 26 generators before the decision, and had to
restore it for 16 of them.

**My assumption:** That a change to the parse reaches a generator only where the generator
asks for it.

**Why it matters:** A parser rule is global, and what a generator wants from it depends on its
target. The agreed split was: a schema-library generator uses the component, and a typed SDK
writes the type in place for an array or a scalar. That split is a decision of each generator,
at the place where it reads the body and the response, with `ref.extracted`. It needed an enum
rule too. An enum of two values or more keeps its name, because the parser made it a component
before the new rule.

**Possible fixes:** Unresolved. Regenerate the Cake Shop output only after the decision for that
generator. A doc could state the two groups of generator and what each does with an extracted
ref at the top level.

**Version anchor:** local copy of `@skmtc/core@0.82.0`, all `gen-*` at `c43922f2`

**Status:** open

### 3. The compile checks fail on a file count before they compile [friction]

Observed when I ran `test/typecheck.test.ts` after the parser rule.

**What happened:** Most compile checks failed with a count such as 32 files where the test
expects 30. The compiler did not run, so I could not say whether the new output compiles.

**My assumption:** A compile result for the new output, with the count as a second result.

**Why it matters:** The count guards against a run that writes nothing. Placed first, it hides
the compile result when the number of files changes for a good reason.

**Possible fixes:** Unresolved. The test could assert the count after the compile, or use it as a lower
bound.

**Version anchor:** `gen-*` test files at `c43922f2`

**Status:** open

### 4. The same class was copied into eight model generators [friction]

Observed during the undo work for Java, Go, Rust, Swift, Scala, Kotlin, Erlang and Python.

**What happened:** Each model generator got a `TopLevelSchema.ts` with two classes that differ
only in a comment. The owner's direction was that core stays agnostic, so the class is not in
core. The repository rule says to copy no helper file between packages, and this is such a copy.
When the enum rule changed, the change went to eight files.

**My assumption:** One place for a decision that eight packages make in the same way.

**Why it matters:** The decision is "which components have a name of their own". It is close to the
parser's own rule for extraction by kind, read backward. Eight copies of it will drift. The
class also inspects a schema and answers yes or no, which the skill lists as a sign that the code is off
the path.

**Possible fixes:** Unresolved — needs reflection. The ref could say why the parser made it (by
kind, or by position), which removes the class. Or the language packages could hold it.

**Version anchor:** `gen-*/src/TopLevelSchema.ts` at `c43922f2`

**Status:** open

### 5. A script that stops at the first mismatch leaves later files as they were [polish]

Observed twice during repetitive edits across packages.

**What happened:** An edit script exited on a pattern that did not match in one file. The files
after it stayed as they were, and the next command ran on a half-edited tree.

**My assumption:** All files changed or none.

**Why it matters:** The rule that a script must fail on a missed pattern is right. The script
must also check every pattern before it writes any file.

**Possible fixes:** Check all patterns first, then write. Read the last line of the script's
output before the next step.

**Version anchor:** not specific to a version

**Status:** open

### 6. Proposals put a language rule into core, and widened a rule past the place it was for [friction]

Observed in the design discussion of the Java wrapper record.

**What happened:** I proposed a core helper for "an extracted alias", and then put the undo in
the class that renders every ref. The owner corrected both: core is agnostic, and the rule is
for the top-level schema of a body or a response only. I also read "all schemas become refs" as
all positions, when the owner meant top-level schemas.

**My assumption:** The narrowest place that the decision belongs to.

**Why it matters:** The skill says where a name or a part goes. It does not say where a decision
goes that depends on the target language and on one position of the document. The answer here
was: in the operation generator, where it reads the body and the response.

**Possible fixes:** Unresolved. The skill's table "Four jobs are yours" could get a row for a
decision by position.

**Version anchor:** local copy of `@skmtc/core@0.82.0`

**Status:** open

---

## Priority for docs/skills

| Rank | Entry | Why it matters | Action path |
|------|-------|----------------|-------------|
| 1 | #4 — The same class was copied into eight model generators | Eight copies of one decision will drift, and the class breaks two written rules | Skmtc code: decide where the decision lives before the branch goes further |
| 2 | #1 — Two kinds of ref | An author cannot tell which questions a ref can answer | Skill update, `references/model.md`, and the API reference for `RefParts` |
| 3 | #3 — The compile checks fail on a file count | A change to the number of files hides whether the output compiles | Skmtc code: the test files of the generators |
