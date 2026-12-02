# Languages

> The engine is language-blind: `@skmtc/core` constructs no language
> object and ships no rendering for any target language. A generator
> declares its target language purely by which lang package it imports
> from — there is no `skmtc.config.json#language` selector, no renderer
> registry, and no `lang` config field anywhere.

Every language-specific concern — what a file, an import, or a
declaration looks like; which identifiers are legal; how names
sanitize — lives in a per-language package. `@skmtc/lang-typescript`
is the production language layer; other language layers are pre-alpha
and not published for general use.
For each language package and generator, and its release status, see
[Languages and generators](../reference/languages.md).

## Where the language enters

The language enters the DSL class hierarchy at the lang package's
**snippet base** (`TsSnippet`), which carries a static `lang`.
Projection bases are built by the lang package's veneers
(`toTsModelProjectionBase`, `toTsOasOperationProjectionBase`, …), so
every projection inherits that static. The engine's Drivers read it
ephemerally when they create files and build Definitions — nothing in
core persists a language reference. Rendering lives on each DSL
object's own `toString()` in its language subclass; there is no
central renderer or visitor.

## What a lang package owns

For TypeScript, the package supplies:

- **The `Lang` object** — the four neutral factories Drivers call
  (`createFile` / `toDefinition` / `toImport` / `toIdentifier`).
  The optional `toNameScope` says where a name is one definition. The
  optional `oneDeclarationPerFile` says that a file holds one
  declaration (see [Names](#names)).
- **The snippet base** — `TsSnippet`, where the language enters the
  hierarchy.
- **Projection-base veneers** — `toTs*ProjectionBase`, pre-binding the
  snippet base onto core's neutral factories.
- **The register family** — `register` / `defineAndRegister` and the
  concise `TsRegisterArgs` vocabulary (`imports` / `reExports` /
  `definitions`).
- **Concrete file, import, and definition classes** — `TsFile`,
  `TsImport`, `TsReExport`, `TsDefinition`.
- **Identifier factories and the kind vocabulary** — `createVariable` /
  `createType`.
- **Name sanitization and syntax helpers** — `sanitize`, `List`,
  `FunctionParameter`, `toPathTemplate`, …

Generators never construct the file/import/definition classes
directly — the register functions and the engine's Drivers build them.
A generator newing up a `TsImport` almost certainly wanted
`register({ imports })`.

## Languages differ honestly

The design rule: don't surface one language's concepts in another, and
don't neutralize concepts until they lose meaning. Core carries only
opaque discriminants (`kind`, `exported`); each language package gives
them syntactic meaning and admits exactly what the language has. A
language without re-exports has no `reExports` field in its register
vocabulary — registering one is a compile error, not a silent no-op —
and each language's keyword mapping throws on a foreign kind rather
than guessing.

## Grammar vs policy

A lang package renders **grammar**; a generator decides **policy**.
`TsImport` knows how to render a type-only import; *deciding* that a
symbol is type-only is the generator's (or Driver's) call. Choices
like which validation library an output uses never belong in a lang
package — swapping that flavor means a sibling generator, not a lang
change.

## Names

A document can have a name that the target language cannot use, such as
`class` or `1st`. TypeScript, Kotlin and C# use the same three steps:

1. **Choose.** The generator selects the words and their case.
2. **Sanitize.** The `sanitize(name, { type, onFail })` of the language
   package makes the name valid. It keeps the name if it can, with quotes
   or an escape if necessary. If it cannot, `onFail` applies: `clean` (the
   default) changes the name, and `throw` throws.
3. **Link.** If `name` in the result is different from the document name,
   the generated code connects them. For example, it can use an annotation.

The result has the `name` without quotes or an escape. In a template, the
result is the code for the name.

Each package has its own `sanitize` and its own types. A package adds a
type only for a position that has different rules:

| Language | Types | `class` |
|---|---|---|
| TypeScript | `property`, `variable`, `type` | `class` as a property, `classValue` as a variable or a type |
| Kotlin | `identifier` | `` `class` `` |
| C# | `identifier`, `type` | `@class` |

`sanitize` reads one name, so it does not find two names that become the
same. For definitions, the engine does. The second model or operation
that claims a name gets a counter (`AuditLog2`) and a `DUPLICATE_NAME`
warning. Two webhooks with one name fail with
`Registered definition mismatch`.

The language says where a name is one definition, with the optional
`toNameScope({ path })` of its `Lang`. TypeScript and Python return the
path of the file. Go, Java, Kotlin and C# return the folder, because a name
is one definition in a package or a namespace. A language with no
`toNameScope` takes the file.

A language can also state that a file holds one declaration, which has
the name of the file: `oneDeclarationPerFile: true` in its `Lang`. A
public class in Java and a module in Erlang are such declarations. The
engine then gives a definition a counter when another definition has
its file, and the name with the counter goes to `toExportPath`. So two
declarations whose files differ only in case get two files
(`SEGMENT.java` and `Segment2.java`), and `fileCase: merge` does not
put them into one. No language package of this repository states it
yet. See
[`settings.generate`](../reference/settings/client-json-schema.md#settingsgenerate-optional).

## See also

- [projections-and-snippets.md](projections-and-snippets.md) — the
  DSL the lang packages plug into
- [how-generators-produce-output.md](how-generators-produce-output.md)
  — the register path end to end
- [stringable-composition.md](stringable-composition.md) — why
  rendering lives on `toString()`
