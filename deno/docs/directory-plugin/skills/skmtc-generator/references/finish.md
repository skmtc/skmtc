# Finish

The last step of every change to a generator. Its scope is your diff
(`git diff` against the base), unless you are given files. The output of
the generator does not change in this step, except where a pattern below
was a fault.

## 1. Measure

```
deno lint <generator>/src
```

The rule `skmtc/complexity` of `@skmtc/lint-plugin` 0.1.3 or newer
reports each function over the limit.

The script scores each function and method: 1, plus one for each `if`,
loop, `case`, `catch`, `?:`, `&&`, `||`, `??`, `&&=`, `||=` and `??=`.
It lists what is over the limit and exits 1 when anything is.

`deno lint` holds the same limit with the rule `skmtc/complexity`, and
shows it at the name of the function in your editor. The rule needs
`@skmtc/lint-plugin` 0.1.3 or newer in `lint.plugins` of the generator's
`deno.json`, and `skmtc/no-undefined-maybe` needs 0.1.4. A clone of an
old generator can pin an older plugin.
The script [`scripts/complexity.ts`](https://github.com/skmtc/skmtc/tree/main/deno/docs/skills/skmtc-generator/scripts/complexity.ts)
in this skill's source holds the same limit.

The two do not read the same files. The rule is silent in a test and
under a folder such as `examples/`, `fixtures/` or `scripts/`. The
script reads each `.ts` file under the folder you give it, tests left
out. A `mod.ts` beside `src/` is in the rule's count only.

- **The limit is 10.** A function is a router when more than half of its
  branches are the cases of a `switch`. The cases of a router do not
  count toward the limit. Its other branches do, so a router that also
  holds ten `if`s is over. The script lists a router that passes for
  this reason as `switch (exempt)`.
- A function over the limit tells you to look. A constructor over the
  limit often holds two things. Look for a thing that has no class yet
  and has several facts of its own (`producers.md`, rules 1 and 9). If
  you find none, keep the function, and give its name and the reason in
  your report. Do not move one calculation into a class to lower the
  score.
- The script lists each function outside a class. Read each one: it
  must not return target code, and it must not inspect or change a
  schema. The config of the entry and of the base, the router, a name
  in `base.ts`, a type guard on raw input and a calculation that
  describes no thing are functions.
- The script lists each class that renders nothing and holds one value
  or none. The stock generators have none. Each one is a prompt to ask
  what thing the value is a fact about (`producers.md`, rule 9).

Read the lists together. A change that takes a function off the first
list and adds a class to the last one moved code and did not make it
simpler.

For a change to a generator that exists, run the script on the base
too, and compare. A change that renders one new case adds about one
class, one router case, and no function outside a class.

`--max <n>` or `--max=<n>` sets another limit. Any other `--` argument
stops the script with exit code 2. The script needs `--allow-env` because
the TypeScript parser reads the environment when it loads.

## 2. Read the diff for these patterns

Each pattern, with what replaces it.

| In the diff | Write this |
|---|---|
| A function that takes a schema and returns a schema, or a yes or no about it | Nothing. The parser gives the schema as it is to be rendered. If the reading is wrong for your documents, a `settings.parse` key changes it |
| A function that returns target code and is not `toString()` | A producer, with the code in its `toString()` |
| Target code in a string that a field stores | A producer in that field |
| `items.map(…).join(…)` over producers, outside the `members` and `properties` of a model generator's classes | A `List`, built in the constructor |
| One field that holds every part (`chain`, `parts`, `lines`) | One field for each part, and a template over them |
| A `toString()` that builds parts and joins them | A class for each part |
| The same condition in two places | One class, or one choice in the producer that holds the part |
| A class that you can describe only by what it does for the code: it wraps, it selects, it merges | The part of the output or the fact that it stands for. If there is none, make the two things that it keeps apart the same (`references/producers.md`, rule 11) |
| A class whose `toString()` only adds brackets or a separator around one field | The brackets in the template of the producer that owns the field |
| A class that holds one value and renders nothing, read once as `new X({ … }).value` | A field of the class for the thing that the value describes. If the value describes no thing, the calculation where it is used, or a function when two places use it |
| A producer for text that is the same in each file and is always there | The text in the template of its parent |
| `schema.type` tested outside the router | A router case that passes the narrowed schema to its class |
| `x.isRef() ? x.resolve() : x` | `x.resolve()` |
| A name or a path built outside `base.ts` | A function in `base.ts` |
| A peer's name written by hand, or its statics called | An insert, and the name from its result |
| An import written in a template | `this.register({ imports })` |
| A walk over `$ref`s with a set of visited schemas | `toModelRef`, and its `suspended` and `inCycle` |
| A helper file copied from another generator | An export of that generator's package, or the engine. If neither has it, report the gap |
| A second function that corrects the output of the first | The place the first decision belongs ("When a case does not fit" in `SKILL.md`) |
| `x ? … : ''`, `x \|\| undefined`, `x ?? …`, `x === undefined` or `Array.isArray(x)` on a value from the document | `x.map(…)`, `x.or(…)` or `x.valueOr(…)` (`references/producers.md`, rule 8). `0`, `false`, `''` and `null` render. The lint rule `skmtc/no-undefined-maybe` reports the first four tests |
| `if (x)`, `Boolean(x)`, `x !== undefined` or `invariant(x, …)` on a `Maybe` | `x.map(…)`, `!x.isNothing()` for a yes or no, or `x.valueOrElse(() => { throw … })` for a value that must be there |
| `?? {}`, `?? []` or `?.` on `properties`, `required`, `content`, `headers` or `tags` | The field as it is: core always gives the collection |
| `=== true` or `?? false` on a flag of the document, such as `required`, `nullable` or `explode` | The flag as it is: core fills in the default |
| A test such as `=== true`, `=== false` or `isEmpty(…)` on `schema.additionalProperties` | `schema.additionalProperties.map(…)`, with the value sent through the router. `true` and `{}` arrive as an unknown schema, and `false` reads as `nothing` |
| `v.optional(schema)` with no default in `enrichments.ts`, and `?.` or `??` where the setting is read | `setting(schema)` from `@skmtc/core/setting`, read with `map` and `valueOr` |
| `context.findDefinition(…)`, and a definition made when it finds none | `insert` with a projection with params |
| A string of target code in a `Maybe`: `` x.map((value) => `: ${value}`) `` | A small producer in the `Maybe`, which writes the text around the value |
| `Nothing.is(x) ? nothing : new Part(x)`, or a static `from` that does the same | `x.map((value) => new Part({ context, value }))` |
| Code for a document that is broken | Nothing, or a router case that throws and names the schema and the setting |
| An `as` cast | The signature, from `deno doc` |
| A `TODO` in generated output | Code that works, or the subject left out with `isSupported` |

When one pattern is in three or more files, say so in your report. It
is a candidate for a rule in `@skmtc/lint-plugin`.

## 3. Check

Run each command and read its exit code, not its output.

1. `deno lint`, with `jsr:@skmtc/lint-plugin` in the generator's
   `deno.json`. The rules `skmtc/no-template-imports`,
   `skmtc/no-adhoc-tostring`, `skmtc/tostring-purity`,
   `skmtc/single-dispatch` and `skmtc/method-discipline` report the
   forms that a script can see. From plugin 0.1.3, `skmtc/complexity`
   reports each function over the limit of section 1. A clean lint does
   not show that the producers are the right ones: that is what
   sections 1 and 2 are for.
2. The generator's tests.
3. A run on a real document. Read the manifest, then one output file,
   import header first.
4. A type-check of the generated output in the target project. For
   TypeScript output, `skmtc generate <project> --typecheck`.

## 4. Break it on purpose

For each producer and each router case you added, break it (return
early, delete the case), run the tests, confirm that one fails, and
restore the file. A test that still passes tests nothing. Report how
many breaks the tests caught.

## 5. Compare the output of a refactor

Before a change that must not alter the output, keep a copy of the
output for a large real document. After the change, format both copies
the same way and compare the two trees with `diff -r`. Without the
format step, a change of layout looks like a change of output.

## 6. Report

- Each command you ran, with its exit code.
- The complexity summary before and after, with the count of classes
  and the count of classes that render nothing and hold one value or
  none.
- Each default of `SKILL.md` that you did not follow, with the place
  and the reason.
- Each function outside a class that you added, with its reason.
- Each function you wrote for a job that "What Skmtc already does"
  gives to Skmtc, and why the existing call did not serve.
- What you could not check.
- Each place where this skill or the docs were wrong or silent.
