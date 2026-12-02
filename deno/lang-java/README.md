# @skmtc/lang-java

The Java target-language layer for Skmtc generators. A generator that
imports its snippet base and its projection base from this package
writes Java.

Renders: `'.java'`. Generated code targets Java 17 or later.

**Status:** new in 0.1.0, and not on JSR yet. Two generators in
`skmtc-generators` use it: `@skmtc/gen-java-jackson` and
`@skmtc/gen-java-http`.

## What is in it

| Group | Exports |
|---|---|
| The language seam | `java`, `JavaSnippet`, `JavaFile`, `JavaImport`, `JavaIdentifier`, `JavaDefinition`, `register`, `defineAndRegister` |
| Projection bases | `toJavaModelProjectionBase`, `toJavaOasOperationProjectionBase`, `toJavaOasOperationIndexBase` |
| Identifier kinds | `createRecord`, `createEnum`, `createClass`, `createInterface`, `createMethod` |
| Producers | `JavaRecord`, `JavaComponent`, `JavaComponents`, `JavaEnum`, `JavaEnumConstant`, `JavaEnumConstants`, `JavaMethod`, `JavaParameter`, `JavaClassBody`, `JavaChain`, `JavaPathTemplate`, `JavaAnnotation`, `JavaAnnotations`, `JavaTypeName`, `JavaDoc`, `JavaDocParam`, `JavaDocText`, `JavaBlock`, `JavaIndented`, `JavaList` |
| Names and literals | `JavaName`, `JavaNameScope`, `toInlineTypeName`, `findInlineType`, `toStringLiteral`, `toPackageName` |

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
  type imports it. A file reads a type of its own package with no
  import, so the import that the engine registers for a definition in
  another file renders only when that file is in another package.
- **A name is one type in a package.** `toNameScope` gives the folder of
  a file, and the engine gives the second model of one name in a folder a
  counter.
- **Java has no alias.** A second name of a type is a type of its own. A
  generator decides what a model that is not an object or an enum is
  declared as.
- **A doc comment and the annotations are above the head.** A definition
  reads the `javadoc` field and the `annotations` field of its value,
  and writes them above the declaration. A record describes its
  components in its own doc comment, with `JavaDocParam`.
- **The return type of a method is before its name.** A definition
  reads the `returnType` field of its value too, and writes it in the
  head. A `JavaMethod` holds it, and is `void` with none.
- **A method is inside its class.** `toJavaOasOperationIndexBase` makes
  an Index that is a class. Its value is a `JavaClassBody` over the
  `definitions` of the Index, which are the methods.
- **Text of the document can break a file.** `JavaDocText` keeps a
  description from ending its comment, and from a backslash and `u`,
  which Java reads as an escape in a comment too. `toStringLiteral`
  writes a string that Java reads back as the same string.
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

A member that is a reserved word, or a method of `Object` that Java
refuses as a record component, gets a trailing underscore: `class_`,
`hashCode_`. `JavaNameScope` gives the second claim of one name in a
list a number.

## Limits

- An Index is a class, and holds methods only. A record or an enum that
  a method needs is a declaration in a file of its own.
- There is no base for a webhook generator.
- `Lang.toDefinition` does not read `noExport`. A type that is not
  `public` comes from an identifier with `exported: false`.
- Java has no alias for an import. A generator gives a model another
  name when its name is one that the generated code itself imports
  (`List`, `Map`).
