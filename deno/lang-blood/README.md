# @skmtc/lang-blood

The [Blood](https://github.com/anomalyco/blood) target-language layer for
Skmtc generators. A generator that imports its snippet base and its
projection bases from this package writes Blood.

Renders: `'.blood'`. Generated code targets Blood 0.0.26 or later.

Two generators use it:
[`@skmtc/gen-blood-json`](https://jsr.io/@skmtc/gen-blood-json) and
[`@skmtc/gen-blood-http`](https://jsr.io/@skmtc/gen-blood-http).

## What is in it

| Group | Exports |
|---|---|
| The language seam | `blood`, `BloodSnippet`, `BloodFile`, `BloodImport`, `BloodIdentifier`, `BloodDefinition`, `register`, `defineAndRegister` |
| Projection bases | `toBloodModelProjectionBase`, `toBloodOasOperationProjectionBase`, `toBloodParamsProjectionBase`, `toBloodIndexBase` |
| Identifier kinds | `createStruct`, `createEnum`, `createService`, `createFunction`, `createImpl` |
| Producers | `BloodField`, `BloodVariant`, `BloodAttribute`, `BloodNamedArgument`, `BloodTraitImpl`, `BloodBlock`, `BloodIndented`, `BloodVec`, `BloodMap`, `BloodOption`, `BloodDocComment` |
| Names and literals | `BloodName`, `BloodNameScope`, `BloodStringLiteral`, `toNamespace` |

## What Blood changes

- **A folder is a namespace, and there are no imports.** A file reads each
  name of its own namespace, and a name of a package by its path
  (`std.json.Value`). So a generator puts its files in one folder, and
  `register` has no `imports`. A reference to a file in another folder stops
  the run.
- **A type has no alias.** A second name of a type is a struct with one
  field.
- **Attributes and traits are around a declaration.** A definition reads
  `description`, `attributes` and `implementations` from its value. It
  writes the first two above the declaration and the third after it.
- **A service holds its functions.** An Index is a service, and its members
  are functions in its braces.
- **A type can hold itself.** The compiler puts it on the heap, so a
  reference inside a cycle is only its name.
- **A name is ASCII.** `BloodName` leaves out an accent, and writes each
  other letter by its code point.

The skill `skmtc-lang-blood` in `docs/skills/` has the rules for a
generator author.
