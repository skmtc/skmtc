# @skmtc/lang-java

The Java target-language layer for Skmtc generators. A generator that
imports its snippet base and its projection base from this package
writes Java.

Renders: `'.java'`. Generated code targets Java 17 or later.

**Status:** new in 0.1.0. Two generators in `skmtc-generators` use it:
`@skmtc/gen-java-jackson` and `@skmtc/gen-java-http`.

## What is in it

| Group | Exports |
|---|---|
| The language seam | `java`, `JavaSnippet`, `JavaFile`, `JavaImport`, `JavaIdentifier`, `JavaDefinition`, `register`, `defineAndRegister`, `toNestedTypes`, `claimNestedName` |
| Projection bases | `toJavaModelProjectionBase`, `toJavaOasOperationProjectionBase`, `toJavaOasOperationIndexBase` |
| Identifier kinds | `createType`, `createNestedType`, `createMethod` |
| Declarations | `JavaRecord`, `JavaEnum`, `JavaClass`, `JavaSealedInterface`, `JavaMethod`, `JavaConstructor`, `JavaCompactConstructor`, `JavaField` |
| Parts of a declaration | `JavaComponent`, `JavaComponents`, `JavaEnumConstant`, `JavaParameter`, `JavaClause`, `JavaAnnotation`, `JavaAnnotations`, `JavaElementValue`, `JavaElementArray`, `JavaDoc`, `JavaDocParam`, `JavaDocParagraph`, `JavaDocReturn`, `JavaDocParts`, `JavaDocLines`, `JavaDocText`, `JavaAssignment`, `JavaReturn`, `JavaNew`, `JavaChain` |
| Types and values | `JavaTypeName`, `JavaNestedType`, `JavaMember`, `JavaStringLiteral`, `JavaPathTemplate` |
| Layout | `JavaBlock`, `JavaIndented`, `JavaList` |
| Names | `JavaName`, `JavaNameScope`, `JavaPackage` |

Each module has an export path of its own. Import a module by that
path, and not from the package root:

```ts
import { JavaName } from '@skmtc/lang-java/JavaName'
import { JavaComponent, JavaRecord } from '@skmtc/lang-java/JavaRecord'
```

## What Java changes

- **A public type is in a file of its name.** `Order` is in
  `Order.java`. A generator names the file after the type in
  `toExportPath`. A project sets `settings.generatedSuffix` to `""`: with
  the default suffix the engine names the file `Order.generated.java`,
  which `javac` refuses.
- **A folder is a package.** The `package` line comes from the folders of
  the file. With a folder named `java` among them
  (`./src/main/java/com/acme/orders`), the package is the folders below
  it: `com.acme.orders`. With none, it is the last folder.
- **Java imports a type by its full name.** `register` takes a list of
  full names: `imports: ['java.util.List']`. `JavaTypeName` renders the
  simple name and registers the import, so the producer that writes a
  type imports it. A file reads a type of its own package and a type of
  `java.lang` with no import.
- **A name is one type in a package.** `toNameScope` gives the folder of
  a file. The engine gives the second model of one name in a folder a
  counter.
- **A file holds one public type.** The `Lang` sets
  `oneDeclarationPerFile`. Two types whose files differ only in case
  (`SEGMENT` and `Segment`) are not merged into one file: the second
  gets a counter. Build the path from the `name` argument of
  `toExportPath`, and the counted type is in the file of its name
  (`Segment2.java`). The rule is for each definition outside an Index:
  two operation projections with no Index that give one file also get a
  counter on the second.
- **Java has no alias.** A second name of a type is a type of its own. A
  generator decides how to declare a model that is not an object or an
  enum.
- **A declaration renders itself.** Java writes a doc comment, the
  annotations and the return type of a method before the name. So a
  `JavaRecord`, a `JavaEnum`, a `JavaClass` and a `JavaMethod` take the
  name and render all of the declaration. The identifier says only where
  the declaration goes, and the definition renders its value.
- **A type with no file of its own is a nested type.** An inline object
  is a record with a name, and an inline enum is an enum with a name.
  `JavaNestedType` declares one inside the type of the file and renders
  its name. The type of the file gets the list with `toNestedTypes`.
- **Each nested type of a file has a name of its own.**
  `claimNestedName` gives the second one that asks for a name a number.
  It also keeps a nested type from the name of a type that it would
  hide. `JavaFile` throws for two nested types of one name.
- **A union is a sealed interface.** `JavaSealedInterface` names each
  type that implements it. A `JavaRecord` names its interface in
  `interfaces`.
- **A method is inside its class.** `toJavaOasOperationIndexBase` makes
  an Index that is a class. Its `JavaClass` takes the `definitions` of
  the Index, which are the methods, as one of its `members`.
- **Text of the document can break a file.** A description can end its
  comment with `*/`. Java also reads a backslash and `u` as an escape in
  a comment. `JavaDocText` changes both. `JavaStringLiteral` writes a
  string that Java reads back as the same string.
- **No formatter runs.** A producer writes two spaces for each level. A
  project sets `settings.formatter` to its own formatter, such as
  `google-java-format`.

## Names

`new JavaName(text)` writes a name of the document in the three forms
that Java code has. Each form is a valid Java name for any text.

| Form | For | `pet_id` |
|---|---|---|
| `toTypeName()` | A record, an enum, a class | `PetId` |
| `toMemberName()` | A component, a parameter, a method | `petId` |
| `toConstantName()` | A constant of an enum | `PET_ID` |

A member that is a reserved word gets an underscore at its end:
`class_`. So does a method of `Object` that Java refuses as a record
component: `hashCode_`. A word that starts with a digit keeps the
lower-case letters after the digit: `2nd line` is `_2ndLine`.
`JavaNameScope` gives the second claim of one name in a list a number.
A name of two texts has the words of each:
`new JavaName('ShipTo', 'address').toTypeName()` is `ShipToAddress`, the
name of an inline schema.

## Limits

- An Index is a class, and holds methods only. A record or an enum that
  a method needs is a nested type of the class.
- There is no base for a webhook generator. The one producer for an
  interface is `JavaSealedInterface`.
- Every declaration is `public`. `Lang.toDefinition` does not read
  `noExport` or `description`. No code reads the `exported` of an
  identifier.
- Java has no alias for an import. A generator gives a model another
  name when its name is one that the generated code itself imports
  (`List`, `Map`).
- A nested type hides a model of the same name in its file. Give
  `claimNestedName` the names of the models in `hidden`.

The skill `skmtc-lang-java` in `docs/skills/` has the rules for a
generator author.
