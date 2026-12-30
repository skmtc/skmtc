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
| Projection bases | `toSwiftModelProjectionBase`, `toSwiftOasOperationProjectionBase`, `toSwiftIndexBase` |
| Identifier kinds | `createStruct`, `createEnum`, `createClass`, `createProtocol`, `createTypealias`, `createFunction` |
| Producers | `SwiftTypeBody`, `SwiftInheritance`, `SwiftProperty`, `SwiftComputedProperty`, `SwiftInitializer`, `SwiftParameter`, `SwiftAssignment`, `SwiftEnumCase`, `SwiftRawValue`, `SwiftPayload`, `SwiftStringCase`, `SwiftFunctionValue`, `SwiftEffects`, `SwiftResult`, `SwiftCall`, `SwiftArgument`, `SwiftArgumentLabel`, `SwiftChain`, `SwiftChainedCall`, `SwiftExtension`, `SwiftMemberSet`, `SwiftOptional`, `SwiftArrayType`, `SwiftDictionaryType`, `SwiftGenericType`, `SwiftAccess`, `SwiftBlock`, `SwiftIndented`, `SwiftStringLiteral`, `SwiftComment`, `SwiftCommentLine`, `SwiftAttributes`, `SwiftDeprecated`, `SwiftDeprecatedMessage` |
| Type scopes | `SwiftOwnType`, `SwiftNestedTypes`, `SwiftFileTypes` |
| Names | `SwiftName`, `SwiftNameScope`, `swiftKeywords`, `swiftReservedMembers`, `swiftReservedTypes`, `swiftStandardTypes` |

Each module has a path of its own, and a generator imports from those
paths:

```ts
import { SwiftName } from '@skmtc/lang-swift/SwiftName'
import { toSwiftModelProjectionBase } from '@skmtc/lang-swift/toSwiftModelProjectionBase'
```

## What Swift changes

- **The files of a project are one module.** A file reads a name of its
  own module with no import, from any folder. The engine registers an
  import for a definition in another file, and that import renders
  nothing. Each name is one definition in the whole project
  (`toNameScope`).
- **Swift imports a module, never a name.** `register` takes a list of
  module names: `imports: ['Foundation']`. The producer that writes a
  name of a module registers its import.
- **A declaration has an access level.** A generated SDK is a module of
  its own, so each declaration and each member is `public`. A `public`
  struct needs an initializer in the source: `SwiftInitializer`.
- **A name has two forms.** `SwiftName` writes a name of the document as
  a type (`OrderItem`) or as a member (`unitPrice`). A keyword is in
  backticks (`` `class` ``).
- **A struct and an enum have a name.** Swift has no struct that a
  property can write in place of its type. A type scope gives an inline
  schema a type:
  - `SwiftNestedTypes` declares it inside its parent (`Order.ShipTo`).
  - `SwiftFileTypes` declares it in the file of a function or a type
    alias.
  - `SwiftOwnType` makes it the declaration of a model.
- **A comment and an attribute are above their declaration.** A
  definition reads the `description` field of its value and writes it
  as a documentation comment (`///`). The field is a `Maybe`:
  `new Present('A pet.')`, or `nothing`. A value with an `attributes`
  field that holds a `SwiftAttributes` gives its attributes to its
  definition too (`@available(*, deprecated)`).
- **Only a `toString()` method writes Swift code.** Each piece of syntax
  is a producer. A generator stores producers and names, and writes no
  Swift text in a constructor.
- **No formatter runs.** A producer writes four spaces for each level. A
  project can run `swift-format` after `skmtc generate`.

The skill `skmtc-lang-swift` in `docs/skills/` has the rules for a
generator author.
