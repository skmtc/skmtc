# @skmtc/lang-swift

The Swift target-language layer for Skmtc generators. A generator that
imports its snippet base and its projection base from this package
writes Swift.

Renders: `'.swift'`. Generated code targets Swift 5.9 or later.

**Status:** new in 0.1.0. Two generators in `skmtc-generators` use it:
`@skmtc/gen-swift-codable` and `@skmtc/gen-swift-urlsession`.

## What is in it

| Group | Exports |
|---|---|
| The language seam | `swift`, `SwiftSnippet`, `SwiftFile`, `SwiftImport`, `SwiftIdentifier`, `SwiftDefinition`, `register`, `defineAndRegister` |
| Projection bases | `toSwiftModelProjectionBase`, `toSwiftOasOperationProjectionBase`, `toSwiftOasOperationIndexBase` |
| Identifier kinds | `createStruct`, `createEnum`, `createClass`, `createProtocol`, `createTypealias`, `createFunction` |
| Producers | `SwiftTypeBody`, `SwiftInheritance`, `SwiftProperty`, `SwiftInitializer`, `SwiftParameter`, `SwiftEnumCase`, `SwiftStringCase`, `SwiftFunctionValue`, `SwiftCall`, `SwiftArgument`, `SwiftChain`, `SwiftMemberSet`, `SwiftOptional`, `SwiftAccess`, `SwiftBlock`, `SwiftIndented`, `SwiftList`, `SwiftComment` |
| Names and literals | `SwiftName`, `SwiftNameScope`, `toInlineTypeName`, `findInlineType`, `toStringLiteral`, `swiftKeywords`, `swiftReservedMembers`, `swiftReservedTypes`, `swiftStandardTypes` |

Each module has a path of its own, and a generator imports from those
paths:

```ts
import { SwiftName } from '@skmtc/lang-swift/SwiftName'
import { toSwiftModelProjectionBase } from '@skmtc/lang-swift/toSwiftModelProjectionBase'
```

## What Swift changes

- **The files of a project are one module.** A file reads a name of its
  own module with no import, from any folder. So the import that the
  engine registers for a definition in another file renders nothing, and
  each name is one definition in the whole project (`toNameScope`).
- **Swift imports a module, never a name.** `register` takes a list of
  module names: `imports: ['Foundation']`. The producer that writes a
  name of a module registers its import.
- **A declaration has an access level.** A generated SDK is a module of
  its own, so each declaration and each member is `public`. A `public`
  struct needs an initializer that is written out: `SwiftInitializer`.
- **A name has two forms.** `SwiftName` writes a name of the document as
  a type (`OrderItem`) or as a member (`unitPrice`). A keyword is in
  backticks (`` `class` ``).
- **A struct and an enum have a name.** Swift has no struct that a
  property can write in place of its type. `toInlineTypeName` names an
  inline schema from its place in the document, and `findInlineType`
  finds the declaration of an earlier walk.
- **A comment is above its declaration.** A definition reads the
  `description` field of its value and writes it as a documentation
  comment (`///`).
- **No formatter runs.** A producer writes four spaces for each level. A
  project can set `settings.formatter` to `swift-format`.

The skill `skmtc-lang-swift` in `docs/skills/` has the rules for a
generator author.
