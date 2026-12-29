# 2026-11-13 — A Skmtc-generated equivalent of `@sentry/api`

This session made an equivalent of Sentry's `@sentry/api@1.83.0` SDK from
Sentry's OpenAPI document. That SDK is Hey API output with changes from
Sentry's build scripts. The work ran in the local `cli-sandbox/sentry-sdk`
project, on local clones of gen-typescript, gen-valibot and gen-fetch-example
and a local copy of core. At the end, Sentry's CLI type check passed on the
new SDK. Its unit tests failed only the 78 tests that also fail on the real
package.

## Knowledge acquired

Operation and model generators in one in-process workspace
(`.skmtc/sdk/`, run through `toArtifacts` from a script), core 0.37.0 and
lang-typescript 0.12.40 as local copies.

| # | What I learned | Doc implication |
|---|----------------|-----------------|
| K1 | **Core has a container API for "many operations, one declaration".** `toOasOperationContainerBase(TsSnippet, { id, toGroupName, toIdentifierName, toIdentifierType, toExportPath, toEnrichmentSchema })` builds the container. A member projection declares `toContainer: () => Container` on its base factory config. The engine creates the container on the first member, and the members land in `container.definitions`. The container's `toString` renders them, here by reading `definition.value` with an `instanceof` check against its own member class. The entry stays `context.insertOperation({ projection: Member, operation })` for every operation, with no probe and no `add`. | The generator skills teach only the older `findDefinition ?? defineAndRegister` accumulator idiom and send readers to gen-msw and gen-express. See entry #2 |
| K2 | **There is no lang-typescript veneer for the container base.** Call core's factory with `TsSnippet` as the base. The class then has no `register` method, so imports go through the free `register(context, { imports, destinationPath: args.settings.exportPath })`. | skmtc-lang-typescript §1 lists the projection-base factories; add the container base and say how it registers |
| K3 | **One generator can hold several projection bases with the same `id`**, one per output file (`sdk.gen.ts`, `pagination.gen.ts`, `operations.gen.ts`, `query-enums.gen.ts`). They share the generator's enrichments, so one `names` setting names the functions and every helper that is named after them. There is no `Registered definition mismatch`: the generator key (`id\|path\|method\|variant`) is compared only on a cache hit for the same name and export path. | skmtc-generator §4: "one generator, several outputs" is a sanctioned shape, and it is the answer when helpers must share a peer's naming setting, which the "two doors" rule otherwise blocks |
| K4 | **`toIdentifierType` may return `typeName`** (`{ type: 'variable', typeName: 'readonly ApiOperation[]' }`). That renders `export const operations: readonly ApiOperation[] = …` without setting `settings.identifier.typeName` after construction. | skmtc-lang-typescript §3 shows `typeName` only as a post-construction fix for recursion |
| K5 | **A projection keeps its caller options on `this.options`.** A projection field named `options` (here the helpers' `options` parameter type) takes that slot. I renamed it to `pageOptions` before anything broke. `settings`, `operation` and `context` are taken the same way. | skmtc-generator: list the field names a projection base reserves |
| K6 | **`generatedSuffix` is added to a projection's export path, never to an explicit `destinationPath` or an `imports` key** (core's `applyGeneratedSuffix`). A generator returns `@/pagination.ts` from `toExportPath` and the engine writes `@/pagination.gen.ts`. A file it names directly, such as a normalized model's `destinationPath: '@/valibot.gen.ts'` or a type import from `@/types.gen.ts`, must carry the suffix itself. | skmtc-generator §4 or the lang skill's register section: one sentence on where the suffix applies |
| K7 | **`schema.toJsonSchema({ resolve: true })` returns a schema's document form.** That is the way to make a decision the way a tool that reads raw JSON makes it: an enum, an array's item enum, an integer type, an array body. Reading `type` and `enum` there reproduced Sentry's 289-entry operation table field for field and its 72 query enum types exactly. | skmtc-operation §2: name `toJsonSchema` as the escape hatch for decisions about *what* to generate, as opposed to how to render |
| K8 | **Core's `Modifiers` type already has `description`.** gen-valibot ignores it. Putting the schema's description into the modifiers at the router and rendering it once in `applyModifiers` gives `v.optional(v.pipe(X, v.description('…')))`, inside the modifiers as Hey API writes it. The projection's top-level value needs a variant without the description (`toTopLevelValibotValue`, used by the constructor and by `schemaToValueFn`), or an object loses `.entries`. | skmtc-model §2 SLOT(modifiers): mention the description field, and that `schemaToValueFn` is the top level of a normalized model |
| K9 | **Skmtc's parse folds a union member written as `{ type: object, nullable: true, enum: [null] }` into `nullable` on the union**, and the member is dropped. Hey API keeps it as a `v.unknown()` member. | None: Skmtc's reading is the closer one. Worth an API reference note on `OasUnion.nullable` |
| K10 | **How a model generator renders affects whoever type-checks its declarations, not only whether it compiles.** In valibot, `v.pipe(X, v.description(…))` writes each described value's output type out in the `.d.ts`. The consumer then reads that type instead of inferring it through nested `ObjectSchema` levels. Without descriptions, Sentry's CLI hit TS2589 on the detector schemas. With descriptions, an array of a many-member union is written out again at every described level above it, and two issue schemas passed what `tsc` serializes (TS7056). | skmtc-model §4 (verify): add "emit declarations and type-check a consumer" for validator generators. See entry #3 |

## Index

| # | Entry | Severity | Status |
|---|-------|----------|--------|
| 1 | gen-typescript renders properties plus `additionalProperties` as a union, so a property reads as `unknown` | friction | open |
| 2 | The operation container API is in core but in no skill; the skills point accumulators at the older idiom | friction | open |
| 3 | Consumer-side TS2589 from generated valibot schemas took five wrong guesses before a bisection found it | friction | open |
| 4 | `skmtc/single-dispatch` fires on decisions about *what* to generate, not only on how a schema renders | polish | open |
| 5 | gen-valibot renders properties plus a record as `v.intersect([v.object, v.record])` | polish | open |
| 6 | Bisect a consumer's TS2589 on a copy of the declared type, in a repro that checks in under a second | win | open |

---

### 1. gen-typescript renders properties plus `additionalProperties` as a union, so a property reads as `unknown` [friction]

Sentry's CLI reads `body['images']` from the snapshot upload body. On our SDK,
that read gave three errors (TS2537, TS18046).

**What happened:** `TsObject.toString()` renders an object with both
`properties` and `additionalProperties` as
`` `${objectProperties} | ${recordProperties}` ``. The result is
`{ app_id: string, images: … } | Record<string, unknown>`. An index into a
union reads through both members, and `Record<string, unknown>['images']` is
`unknown`. Thus every property of such an object reads as `unknown`. The
published `@skmtc/gen-typescript@0.2.14` has the same line. Sentry's document
has 124 such objects, all with `additionalProperties: true`.

**What I expected:** an intersection, `{ … } & Record<string, unknown>`. The
skmtc-model SLOT(object-intersection) names an intersection, and gen-valibot
renders one. Hey API writes an index signature in the object
(`{ app_id: string; …; [key: string]: unknown }`), which reads the same.

**Why it matters:** the union compiles and looks correct in the output. The
failure shows only in the consumer, far from its cause. Also, it makes every
open object unreadable, and `additionalProperties: true` is the usual case.

**Possible fixes:** use `&`. The local clone does this now. An index
signature in the object gives Hey API's output. If the record has a type
(`Record<string, string>`), an intersection makes a property of a different
type `never`, so that case needs a wider record value. This document does
not have that case.

**Version anchor:** `@skmtc/gen-typescript@0.2.12` (local clone), bug confirmed in `@skmtc/gen-typescript@0.2.14` on JSR; `@skmtc/core@0.37.0`

**Status:** open

### 2. The operation container API is in core but in no skill; the skills point accumulators at the older idiom [friction]

Sentry's operation table is one `export const operations = [ … ]` with an
entry for each of the 289 operations.

**What happened:** skmtc-generator §2 and §4 describe an accumulator as a
probe and a change to the container value. Their idiom is
`context.findDefinition(…) ?? defineAndRegister(context, …)`, and they send
the reader to gen-msw or gen-express. skmtc-operation §1 says the same. I
found `toOasOperationContainerBase`, `toContainer` and
`container.definitions` only in `OasOperationDriver.ts` and its container
test. I read those files for a different question: whether a second
`insertOperation` for one operation collides.

The container API is the better shape. The entry makes the same call for
every operation. The engine creates the container on the first member. Each
member keeps its identity, cache probe and integrity check.

**What I expected:** a skill that names the engine's own mechanism for this
shape. Or a skill that tells why the older idiom is still correct.

**Why it matters:** an agent that follows the skills writes the probe and the
change by hand, which the container API replaces. That agent also needs the
"sanctioned exception" for methods other than the constructor and
`toString`. A clone of gen-msw spreads the old idiom further.

**Possible fixes:** unresolved. The skills can describe the container API
next to the older idiom, or in its place. A small stock example, or a
skeleton slot, can show the member and container pair. It can also show the
render with an `instanceof` filter, and the veneer that lang-typescript does
not have (K2).

**Version anchor:** `@skmtc/core@0.37.0` (`dsl/operation/oas/toOasOperationContainerBase.ts`), `@skmtc/lang-typescript@0.12.40`

**Status:** open

### 3. Consumer-side TS2589 from generated valibot schemas took five wrong guesses before a bisection found it [friction]

The last four errors in Sentry's CLI included three TS2589 ("Type
instantiation is excessively deep"). In each, `output-schemas/alert.ts` gives
`vGetOrganizationDetectorResponse.entries` to a generic function,
`ruleIdentity<T extends { id: GenericSchema; name: GenericSchema }>`.

**What happened:** I changed the generator five times, each time on a guess.
Each try needed a new SDK build (about 30 seconds) and a new CLI `tsc` run
(about 40 seconds). These were the guesses:

- arrays of unions as `v.unknown()`;
- `v.objectWithRest` in place of `v.intersect`;
- empty objects as records;
- literals as picklists;
- `v.nullish(…)` in place of `v.optional(v.nullable(…))`.

No guess changed the error. A measurement also gave a wrong signal. Our
declaration was shallower than Sentry's (bracket depth 30, against 47) and
it had less text. But only ours failed.

The method that found the cause is entry #6. A small repro against the built
`.d.ts` checks in 0.6 seconds. In a copy of the declared type, I put
`v.UnknownSchema` in place of one part at a time. This found
`dataSources[].queryObj` and, in it, the uptime `assertion`. No single member
of that union caused the error. Thus the cause was the full inference chain,
not one part of the schema.

A comparison of the two declarations then showed the difference. Sentry's
declarations have many `DescriptionAction<{ …object type… }>` entries.
Sentry's build makes a `v.description` pipe from each schema description.
When I added descriptions, the TS2589 errors stopped. But two other schemas
then went past the size limit for declarations (TS7056). The rule for arrays
of unions fixed those.

**What I expected:** that a generator is complete when its output compiles.
Also, that "too deep" follows the visible depth of the nested levels.

**Why it matters:** for a validator generator, the consumer's type check is
part of the correctness of the output. That check depends on render choices
that an author can think are cosmetic (descriptions), or more exact (full
unions). The check step of the model skeleton (skmtc-model §4) does not emit
declarations and does not type-check a consumer. So these errors appear
first in the consumer project.

**Possible fixes:** unresolved. The check step of the skeleton can emit
`.d.ts` files for a large fixture and type-check a generic consumer against
them. Or the model skill can say that, for valibot and zod, the declarations
are part of each slot decision.

**Version anchor:** `@skmtc/gen-valibot@0.2.14` (local clone), `@skmtc/core@0.37.0`, valibot 1.4.2, TypeScript 5.9.3

**Status:** open

### 4. `skmtc/single-dispatch` fires on decisions about *what* to generate, not only on how a schema renders [polish]

The page helpers need two facts. The first is whether the `200` body is an
array, because `paginateAll_` and `paginateUpTo_` exist only then. The second
is whether a page-size parameter in the settings is an integer. Neither fact
decides how a schema renders.

**What happened:** the lint flagged `toResolved(schema).type === 'array'` and
`… .type === 'integer'` with `mapping is decided in exactly one place`. It
also flagged `no-redundant-ref-guard` on the `isRef() ? resolve() :` helper.

I moved each such check into one module, `schemaFacts.ts`. That module reads
the document form through `toJsonSchema` (K7) and gives
`hasSchemaType(schema, 'array')`. After that change, the lint is clean. But
the decision is still a type comparison. The rule only does not find it in
the text.

**What I expected:** that the rule covers the choice of a snippet for a
schema node, as its hint says. I did not expect it to cover a filter on which
artifacts exist.

**Why it matters:** the workaround moves the comparison to a place that the
rule does not see. Here that is safe. But the same move can hide a real
render decision outside the router. Related:
`2026-09-13-effect-schema-vendor-generators.md` #3, where the rule fires on a
pattern in the stock gen-zod.

**Possible fixes:** unresolved. The rule can permit comparisons in an entry's
`transform` or `isSupported`, or in a projection's identity statics. Or the
skill can name a "facts module" as the sanctioned place for decisions about
which artifacts exist.

**Version anchor:** `jsr:@skmtc/lint-plugin` as pinned in the local gen-fetch-example clone (0.1.9), `@skmtc/core@0.37.0`

**Status:** open

### 5. gen-valibot renders properties plus a record as `v.intersect([v.object, v.record])` [polish]

**What happened:** valibot has `v.objectWithRest(entries, rest)` for this
shape, and Hey API uses it. `v.intersect` validates the value two times. Its
output type is a recursive conditional, which is heavier for a consumer to
infer. Sentry's schema has 118 such objects. Hey API's output for that schema
has only 4 `v.intersect` calls.

The change to `v.objectWithRest` did not stop the TS2589 errors of entry #3
alone. Thus the cost is in validation and in inference, not in an error that
I saw.

**Why it matters:** `v.objectWithRest` is the library's own schema function
for this shape. Also, the result stays an object schema with `.entries`, and
the result of `v.intersect` does not.

**Possible fixes:** render `v.objectWithRest` when both parts exist. The
local clone does this now, with the record's value as the rest. The
skeleton's SLOT(object-intersection) can say that a target library can have
a special function for this shape.

**Version anchor:** `@skmtc/gen-valibot@0.2.14` (local clone)

**Status:** open

### 6. Bisect a consumer's TS2589 on a copy of the declared type, in a repro that checks in under a second [win]

**What happened:** see entry #3. This is the method:

1. Make a project of three files outside the consumer. The `tsconfig.json`
   uses `paths` to point `valibot` and the SDK entry at their declaration
   files.
2. Put the consumer's generic call into `repro.ts`.
3. Put `export declare const det: <declared type>` into `det.d.ts`. Copy the
   declared type from the built `.d.ts`.
4. Make sure that the repro fails on our declaration. Make sure that it
   passes on the declaration of the reference package.
5. Write a script that puts `v.UnknownSchema` in place of one part at a
   time. A part is an object entry or a `UnionSchema<[…]>` member.
6. Run `tsc` after each change and report whether the error stays.
7. Go into the part that matters, one level at a time. Here the path was
   `dataSources`, then `queryObj`, then member 2, then `assertion`.
8. If no single member causes the error, the cause is in the full chain.
   Then compare the reference declaration at that part, not its source.

**Why it matters:** each guess against the real consumer took about 70
seconds. A guess gave only yes or no, with no location. The bisection gave a
location in a few minutes. Its "no single member" result also pointed to the
real cause: inference through levels without descriptions. Without this
method, an agent guesses at constructs, as I did five times.

**Possible fixes:** a section in skmtc-debug about consumer type errors from
generated code, with the bisection script as a reference.

**Version anchor:** TypeScript 5.9.3, valibot 1.4.2

**Status:** open

---

## Priority for docs/skills

| Rank | Entry | Why it matters | Action path |
|------|-------|----------------|-------------|
| 1 | #2 — The operation container API is in no skill | The skills steer every accumulator to the hand-rolled idiom that the engine's own container API replaces | skill update (skmtc-generator §4, skmtc-operation §9, skmtc-lang-typescript §1 for the missing veneer) |
| 2 | #1 — gen-typescript properties plus record as a union | A published stock generator turns every open object's fields into `unknown`, and it shows only in consumers | Skmtc code (gen-typescript `TsObject`), plus an issue on skmtc/skmtc-generators |
| 3 | #3 / #6 — consumer type checks of generated validators | Render choices decide whether a consumer's `tsc` passes, and no verify step catches it | skill update (skmtc-model §4 verify; skmtc-debug section with the bisection method) |
