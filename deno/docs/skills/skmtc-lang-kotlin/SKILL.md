---
name: skmtc-lang-kotlin
version: 0.13.1
description: >
  The Kotlin target-language layer for Skmtc generators
  (@skmtc/lang-kotlin): base factories, KtSnippet, the eight entity
  kinds, packages-from-paths imports, the head+value render model,
  KtAnnotation and the composition classes, sanitization and
  @SerialName placement, plus a worked example that a test holds
  against the engine. Use ALONGSIDE skmtc-generator whenever a generator writes
  Kotlin.
metadata:
  internal: true
---

# The Kotlin layer (@skmtc/lang-kotlin)

Read `skmtc-generator` first.

Take call shapes from the example of this skill (§8).
`lang-kotlin/src/skill-example.test.ts` holds it byte-for-byte against
the engine.

## 1. Declaring the language

Same pattern as TypeScript — the import graph declares it. Snippets
extend `KtSnippet`. There are four factories:

- `toKtModelProjectionBase`, for a model.
- `toKtOasOperationProjectionBase`, for an operation.
- `toKtParamsProjectionBase`, for a definition that is for no model and no
  operation. Its params say which definition it is.
- `toKtIndexBase`, for a class or interface body that holds other
  definitions, such as a `fun` for each operation (§3).

```ts
export const KtModelBase = toKtModelProjectionBase<EnrichmentSchema>({
  id: denoJson.name,
  toIdentifierName({ ref, enrichments }) {
    // `subject` and `name` are each a `setting(…)`, so each is a `Maybe`:
    return enrichments.subject
      .map(({ name }) => name)
      .valueOrElse(() => capitalize(camelCase(ref.refName)))
  },
  // Kotlin's identifier KIND depends on schema shape → may read context
  // (runs only on cache-miss; the NAME stays pure):
  toIdentifierType(ref, context) {
    return { type: toShape(context, peekSchema(context, ref)) }
  },
  toExportPath({ ref, enrichments, variant, toWorkspacePath }) {
    const name = this.toIdentifierName({ ref, enrichments, variant })
    return toWorkspacePath(`@/${enrichments.generator.basePackage.replaceAll('.', '/')}/${name}.kt`)
  }
})
```

The engine keeps the names of a folder apart: the second model,
operation or Index with one name in the folder gets a counter (`Pet2`)
and a `DUPLICATE_NAME` warning.

The export path's directory segments ARE the Kotlin package (§4). Make
`basePackage` a **required generator-scope enrichment** with no default;
validate segments with `isKtIdentifierName` + `ktHardKeywords`. Put the
shape dispatch (object+props → `data-class`; string+enums →
`enum-class`; qualifying discriminated union → `sealed-interface`; else
`typealias`) in ONE deterministic function read by both
`toIdentifierType` and the constructor, so kind and value can't disagree.

## 2. Register shapes — Kotlin differences

| Caller | Call | File |
|---|---|---|
| Projection | `this.register(args)` | Its own export file |
| Projection | `this.registerInto(path, args)` | The file you name |
| Snippet | `this.register({ ...args, destinationPath })` | The file you name |

`args` is `{ imports?, definitions?, custom? }`.

- An import is the names that a file reads from one package:
  `imports: { 'java.time': ['OffsetDateTime'] }`. There is **no `type`
  tag on imports**, because Kotlin has no type-only import.
- There is **no `reExports` field**: Kotlin has none.
- `custom` renders above the `package` directive. A file has no notice
  of generated code of its own: register the notice as `custom`.
- A definition that many callers share is a projection with params
  (`toKtParamsProjectionBase`): `context.insert` builds it one time.
- `noExport: true` on an insert renders the declaration `private`.
  `defineAndRegister` takes no `noExport`: pass `exported: false` to the
  identifier factory.

## 3. Identifier kinds

Kotlin output has eight entity kinds (`KtEntityType`): `class`,
`data-class`, `enum-class`, `interface`, `sealed-interface`,
`typealias`, `val`, and the member kind `fun` (its `override-fun` type
renders `override fun`) —
factories `createClass`, `createDataClass`, `createEnumClass`,
`createInterface`, `createSealedInterface`, `createTypeAlias`,
`createValue`, `createFunction(name, { override? })` (only `createValue` takes `typeName`; `exported: false`
renders `private `). A `fun` is a member of a class or interface Index
(`toKtIndexBase`). Its projection states no `toExportPath`, so the engine
writes it only in the Index. The entry inserts the Index, and then the
member into it:

```ts
context
  .insert({ projection: SpringServiceInterface, params: { tag, basePackage } })
  .toValue()
  .insert({ projection: SpringServiceMethod, operation, variant })
```

Pass `variant` to the insert of the member, and put it in the name of
the member with `withVariant`
(`withVariant(toEndpointName(operation), variant)`), before you make the
name a Kotlin name. Without the two steps, each variant of an operation
gives the `main` definition (`engine.md`, "Variants").
`gen-kotlin-spring` takes no `variant`: it gives one function for each
operation.

The Index renders its `definitions` array in `toString()`: the members
arrive after its constructor. The member projection is the definition's
value; its `toString()` renders a `KtFunctionValue`.
Deferred kinds (`object`, `var`) make
`toKtEntityType` throw — deliberately loud. Kind does NOT affect import
form. The engine's `type` is an opaque string: `isKtEntityType` narrows
it to the vocabulary above, and `isKtIdentifier` narrows a neutral
`IdentifierBase` back to `KtIdentifier`.

## 4. Emitted-import rules

- **Packages from paths**: `@/com/example/api/User.generated.kt` →
  `package com.example.api`. Segments are validated, never sanitized —
  a keyword or invalid segment **throws** (fix the path policy).
- One `import pkg.Name` per symbol (no brace grouping), `as` aliases,
  rendered **sorted** (determinism, not style).
- **Same-package suppression is central**: register imports
  unconditionally; `KtFile` drops same-package ones at render.
- Importing from the default package throws (root-level artifact
  referenced from a packaged one = path-policy bug).
- **More than one Gradle module**: with `settings.packages`, an export
  path starts with the `rootPath` of its package
  (`my-sdk-core/src/main/kotlin/com/example/User.kt`). `KtFile`,
  `KtImport` and `toPackageName(path, packages)` take that `rootPath`
  off before they read the package. The longest `rootPath` that matches
  is the one. Give each package the source root of its module as its
  `rootPath`, or the source folders become parts of the package name.

## 5. Render model: head + value

Assignment kinds (`typealias`, `val`): `<head> = <value>`. Declaration
kinds: `<head><value>` — the value renders everything after the name:
parameter list (parens included), inline ` : Parent` clauses, ` { … }`
bodies; an empty value yields the bodyless idiom
(`sealed interface Animal`).

Two things ride on value-carried protocols (the neutral Lang signature
has no slot for them): `KtAnnotated` (`annotations: KtAnnotation[]`,
strict — string look-alikes are silently dropped) and `Documented` of
`@skmtc/core/Documented` (`description?: Maybe<Stringable>`, rendered as
KDoc above the annotations). The `description` is a `Maybe` of a string or
a producer. A plain string does not compile at `context.insert`. With no
type check, the run throws `The 'description' of 'Cake' is not a Maybe`.
**The mirroring gotcha**: the Driver wraps the
PROJECTION as the definition's value, so mirror both onto the projection
— canon is **reference assignment in the constructor**
(`this.annotations = this.value.annotations` — one array, two names;
never copy) — or class-level annotations and KDoc silently vanish.

## 6. Composition classes (current API)

An argument for a part that can be absent is a required `Maybe`.
These are `returnType`, `body`, `defaultValue`, `visibility`, `description`,
`target`, `packageName`, and the `modifiers` of a primary constructor. Pass
the `Maybe` that you have as it is. Pass `nothing` for no part, and
`new Present('null')` for a plain value.

- `KtParameterList(parameters)` — parens included; each
  `{ name, type: Stringable, nullable?, defaultValue, annotations?,
  visibility }` renders as an indented `val`, annotations one per line.
- `KtPrimaryConstructor({ parameters, modifiers })` — modifiers force
  the explicit `constructor` keyword.
- `KtFunctionSignature({ name, modifiers?, parameters, returnType,
  annotations?, description, body })` — with `nothing` for the `body` it is
  abstract. A body is an expression only. Its `modifiers` are a list.
- `KtFunctionValue({ parameters, returnType, body })` — the value of a
  `fun`. Each parameter here and in a signature is
  `{ name, type, nullable?, defaultValue, annotations? }`.
- `KtAnnotation({ context, name, args?, target, packageName,
  destinationPath })` — a **registering leaf**: with a `packageName` it
  registers its own import (register unconditionally; suppression
  handles same-package). `args` are pre-quoted (`['"user_id"']`,
  `['Foo::class']`). `target` is the use-site target
  (`KtAnnotationTarget`: `field`/`get`/`set`/…) rendered as
  `@field:JsonAnySetter` — the imported symbol stays the bare `name`.
  Needed on a constructor `val`, which is parameter/property/field/
  getter at once: Jackson's catch-all pair is `@field:JsonAnySetter` +
  `@get:JsonAnyGetter`, and without targets both annotations land on
  the parameter, where Jackson never looks.
- `withDescription(value, { description })` — KDoc. The `description` is
  a `Maybe<string>`.

## 7. Sanitization and @SerialName

`sanitize(name, { type: 'identifier', onFail })` makes a name valid for a
class, a function, a property or a parameter. The result has two values:

- `name`: the name without backticks. Compare it with the wire key. If they
  are different, the property needs `@SerialName`. `` `object` `` needs none,
  and `user_id` → `userId` does.
- `toString()`: the code, in **backticks** when the name is a hard keyword
  or one of the soft keywords below, has only underscores, or is not a plain
  ASCII identifier.

Backticks cannot keep an empty name, a control character, or any of
`` . ; : \ / [ ] < > ` ``. For these, `onFail: 'clean'` (the default) changes
the name, and `'throw'` throws. Most soft keywords (`value`, `data`,
`sealed`) need no backticks. `by`, `constructor`, `context`, `dynamic`,
`init` and `suspend` get them, because some code that uses these names does
not compile without them. `sanitize` does not choose the case, so call it as
`sanitize(camelCase(key), { type: 'identifier' })`.

`toIdentifierName` returns the code (`.toString()`), because references use
that name as it is. A file name uses `.name`.

`sanitizePropertyName` is the older helper. It returns only the code, and it
throws for those characters, except the other control characters. It does not
correct an empty name or one that has only underscores, and does not add
backticks to those six soft keywords.

## 8. Worked example — kotlinx data class (current API, engine-pinned)

Per-property loop inside the data-class value snippet:

```ts
const propertyName = sanitize(camelCase(key), { type: 'identifier' })
const annotations: KtAnnotation[] = []
if (propertyName.name !== key) {
  annotations.push(new KtAnnotation({
    context,
    destinationPath,
    name: 'SerialName',
    target: nothing,
    packageName: new Present('kotlinx.serialization'),
    args: [`"${key}"`]
  }))
}
parameters.push({
  name: propertyName.toString(),
  type: value,                     // the SNIPPET — never `${value}`
  defaultValue: required ? nothing : new Present('null'),
  visibility: nothing,
  annotations
})
// this.parameterList = new KtParameterList(parameters)
// class-level: this.annotations = [new KtAnnotation({ context, destinationPath,
//   name: 'Serializable', target: nothing,
//   packageName: new Present('kotlinx.serialization') })]
// projection mirrors by REFERENCE: this.annotations = this.value.annotations
//   and this.description = this.value.description, a Maybe<string>
```

Renders (verified byte-for-byte through the engine):

```kotlin
package com.example.api

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class User(
    @SerialName("user_id")
    val userId: String,
    val name: String,
    val email: String? = null
)
```

The type expression is the **single owner** of `?`; the parameter layer
only adds `= null`. Passing `` `${value}` `` instead of the snippet
strands its registered imports — the file
breaks far from the cause. Serialization flavor is confined to the value
files (data class / enum entries / sealed interface): a Jackson/Moshi
sibling generator swaps annotation construction there only.

## 8b. A type position has a name

A type position never has an object, a union, or an enum of two values
or more: it has a `$ref` to a model (`engine.md`, "A model is a `ref`").
Render the name of that model.

- A generator does not declare a sibling for an inline schema. It does
  not derive a name from the `stackTrail`, and it keeps no registry of
  such names.
- A position can still hold a scalar or an array, and a string or a
  number with an `enum` of one value. Each of them renders as a type
  expression. A map is a model too.
- A ref with the `origin` `'root'` has no model (`engine.md`, "A model
  is a `ref`"). An operation generator gives the schema under it to
  `toKotlinValue`.
- A Kotlin value renders differently as a type (`Map<String, Any?>`) and
  as a declaration (a parameter list). Core's `insert` with a `schema`
  joins the identifier head to the type form.
- For an object, the result is invalid Kotlin:
  `data class XMap<String, Any?>`. An object that has no position in the
  document, such as the object of `toParametersObject()`, still has
  this gap.
- Do not make a ref, and do not call the identity statics of another
  generator to get a declaration. That is the two-doors rule
  (skmtc-generator `references/engine.md`, "Another generator's output").

## 8c. Discriminated unions — sealed interfaces

Kotlin has no union type; a QUALIFYING discriminated union becomes a
`sealed interface` (gen-kotlin-jackson is the worked example). Predicate (`shape.ts isSealedUnion`, part of the shape
dispatch): discriminated, ≥2 members, every member a `$ref` to an
object-with-properties, and every member keeps ≥1 parameter AFTER
discriminator omission. Everything else renders the honest wire type
(`JsonNode` for Jackson), never `Any`.

- **The inversion scan.** OpenAPI points parent → member; Kotlin
  declares member → parent (`data class Dog(...) : Pet`). Memoization
  makes build order arbitrary, so membership must be known BEFORE any
  construction: one document-wide scan over `components.schemas`,
  memoized per document via `WeakMap`, mapping member refName → claims.
  Claims store the parent's real `ref`; the consumer derives the
  display name via `context.toModelContentSettings({ ref, … })` — never
  a copy of the naming policy, never a fabricated ref.
- **Parent side**: an empty-body value (`toString()` returns `''` →
  the bodyless idiom) carrying `@JsonTypeInfo(use = NAME, include =
  PROPERTY, property = "<discriminator>")` + `@JsonSubTypes(Type(value
  = Dog::class, name = "dog"), …)` via the `KtAnnotated` protocol —
  mirror `annotations` AND `description` on the projection by
  reference. Each subtype entry holds the walked member ref SNIPPET,
  so member models build and imports stitch through the normal chain.
  Tags: `discriminator.mapping` key pointing at the member, else the
  member's refName (the OpenAPI default).
- **Member side**: inline ` : Pet` supertype clause rendered by the
  parameter-list value (after the parens), and the discriminator
  property OMITTED — filtered BEFORE the property walk, or the walk
  inserts the model of its enum. Same package by the
  export-path policy satisfies Kotlin's sealed same-package rule.
- **Jackson vs kotlinx flavor**: tags are parent-side
  (`@JsonSubTypes`), so members carry no tag annotation and one member
  may hold different tags under different parents (the kotlinx
  one-`@SerialName`-per-class conflict rule does not apply).
- **Runtime gotcha (probed)**: a raw `writeValueAsString(list)` erases
  the element type and silently DROPS the tags; concrete roots,
  `writerFor(type)`, and full-generic types all write them — Spring
  MVC uses the typed path, so real consumers are fine. Test round-trips
  with a typed writer.
- `allOf`-composed members (the spec's canonical idiom: shared fields
  on a base, members compose via `allOf`) qualify WITHOUT special
  handling — core resolves `allOf` at parse time (`mergeIntersection`),
  so the member peeks as a flat object and the base's fields flatten
  into each data class. A base `$ref` that closes a cycle (a union base
  that lists the member) is kept: the member is an `OasIntersection`
  (`parse.intersections`).
  Flattening is the right Kotlin target: the sealed interface is the
  polymorphism seam, not class inheritance.
- **A union at a property, body, response, header or parameter**: the
  parser makes it a component, so the scan over
  `components.schemas` finds it. The position has a `$ref` to the sealed
  parent. One member can implement several sealed parents, because the
  tags are on the parent.
- No sealed interface: a union with no discriminator, and the inverted
  pattern (a discriminator on the base, no `oneOf`, and members that
  refer back with `allOf`). The inverted pattern has no union in the
  document.

## 9. Kotlin pitfalls

| Symptom | Fix |
|---|---|
| `@Serializable`/KDoc missing | Assign `annotations` and `description` of the value to the projection, by reference, in its constructor (§5) |
| Annotation silently dropped | Real `KtAnnotation` instances, not strings |
| `segment 'x' is not a valid package name part` | Fix the export-path policy — packages validate, never sanitize |
| Import mid-file / duplicated | `register` / annotation `packageName`, never templates |
| `String??` | Type expression owns the single `?` |
| `Unknown Kotlin entity type` | Use the eight Kotlin factories, not TS kinds |
| Empty `data class` throws | Shape dispatch must route empty objects to `typealias` |
| TDZ crash at module load | Break base↔router↔projection cycles with a leaf module (`peekSchema` pattern) |
| Nondeterministic output | No module state; config via enrichments; memoize document scans in `WeakMap` |
| `data class X` glued to `Map<String, Any?>` | `insert` with a `schema` got an object that has no position in the document (§8b) |
| Union renders `Any`/`JsonNode` where a sealed type was expected | Qualifying predicate failed — check discriminator presence, all-ref members, per-member surviving parameters (§8c) |
| Member missing ` : Parent` / an unused model for the discriminator enum | Membership scan not consulted before construction, or omission applied after the property walk (§8c) |
| Sealed round-trip loses the wire tag at runtime | Jackson root-list type erasure — serialize via a typed writer; generated code is correct (§8c) |

<!-- api-appendix:begin — GENERATED, do not edit by hand -->

## Appendix — generated API reference

The full `deno doc` surface for the packages this skill covers lives
in [`appendix.md`](appendix.md), in this skill's directory —
generated from framework source — signatures and field docs only.
It is **authoritative**: when the prose above does
not carry the exact constructor or field shape you need, Read (or
grep) `appendix.md` instead of diving into package source. Do not
guess signatures. For a symbol not listed there,
`deno doc <file> <Symbol>` against the framework source beats
grepping it.

<!-- api-appendix:end -->
