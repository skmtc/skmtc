---
name: skmtc-lang-java
version: 0.2.1
description: >
  The Java target-language layer for Skmtc generators (@skmtc/lang-java).
  It covers the projection base factories for a model, an operation and
  an Index, JavaSnippet, the register shape with full type names, the
  two identifier kinds, one folder as one package, a public type in the
  file of its name, declarations that render themselves, methods as
  members of a class, and the producers for
  records, enums, classes, methods, annotations, doc comments and names.
  It has the conventions of the reference Java SDK. Use ALONGSIDE
  skmtc-generator whenever a generator writes Java.
metadata:
  internal: true
---

# The Java layer (@skmtc/lang-java)

Read `skmtc-generator` first. There are two worked examples:

- `@skmtc/gen-java-jackson` is a model generator.
- `@skmtc/gen-java-http` is an SDK. It has an Index for each service, and
  one Index for the class that gives the services.

Generated code needs Java 17 or later.

## 1. Declare the language

The import graph declares the language. `src/base.ts` imports a factory,
and each snippet extends `JavaSnippet`. Import each module by its own
path, and not from the package root.

```ts fragment
import { JavaName } from '@skmtc/lang-java/JavaName'
import { toJavaModelProjectionBase } from '@skmtc/lang-java/toJavaModelProjectionBase'

export const JacksonBase = toJavaModelProjectionBase<EnrichmentSchema>({
  id: denoJson.name,
  toIdentifierName: ({ ref }) => new JavaName(toModelName(ref)).toTypeName(),
  toIdentifierType: () => ({ type: 'type' }),
  // `name` is the name that the run gave the model, with its counter.
  toExportPath: ({ name, toWorkspacePath }) => toWorkspacePath(`@/${name}.java`),
})
```

The factories are `toJavaModelProjectionBase`,
`toJavaOasOperationProjectionBase` and `toJavaIndexBase`. The package
has no factory for a projection with params. Use core's:
`toParamsProjectionBase(JavaSnippet, config)`, from
`@skmtc/core/toParamsProjectionBase`. Its class has no
`this.register`: see `engine.md`, "Shapes of generator".

For a file with a fixed name, use
`toWorkspacePath('@/Api.java', { suffix: false })`.

The two worked examples take no enrichments: their schema is
`emptyEnrichmentSchema`, and `EnrichmentSchema` is `EmptyEnrichments`. To
add a setting, see `engine.md`, "Enrichments and options". The layer does
not read `noExport` on an insert.

## 2. A folder is a package

- **A public type is in the file of its name.** `Order` is in
  `Order.java`. Build the path from the `name` argument of
  `toExportPath`, and not from `toIdentifierName`: `name` has the
  counter that the run gave the model or the Index.
- **The project sets `settings.generatedSuffix` to `""`.** With the
  default suffix the engine names the file `Order.generated.java`, and
  `javac` refuses it. Each test of a generator sets it too.
- **A folder is a package.** The `package` line comes from the folders
  of the file: those of `settings.basePath`, then those of the export
  path (`JavaPackage`). With a folder named `java` among them
  (`./src/main/java/com/acme/orders`), the package is the folders below
  the last one: `com.acme.orders`. With none, it is the last folder.
  With no folder that Java can name, it is `api`.
- **Each name is in the whole package.** `toNameScope` gives the folder
  of a file. The engine gives the second model of one name in a folder a
  counter (`Interval2`). The Java `Lang` sets `oneDeclarationPerFile`,
  so two types whose files differ only in case (`SEGMENT` and
  `Segment`) also get a counter and are not merged. A path that is
  built from `name` is then `Interval2.java`. A path that is built from
  `toIdentifierName` keeps the counted model in the file of the first,
  and `javac` refuses the file.
- **The rule is for each definition outside an Index, not only for a
  model.** An operation projection whose `toExportPath` gives one file
  for many operations gets a counter on each definition after the
  first. Insert such operations into an Index (section 6), and state no
  `toExportPath`: the methods of an Index share its file.

## 3. Register

| Caller | Call | File |
|---|---|---|
| Projection | `this.register(args)` | Its own export file |
| Projection | `this.registerInto(path, args)` | The file you name |
| Snippet | `this.register({ ...args, destinationPath })` | The file you name |

`args` is `{ imports?, definitions?, custom? }`. There is no `reExports`.

- Java imports a type by its full name: `imports: ['java.util.List']`.
- **`JavaTypeName` renders the simple name and registers the import.**
  The producer that writes a type of a library makes one in its
  constructor, and writes it in its template:

  ```ts fragment
  this.list = new JavaTypeName({ context, destinationPath, qualifiedName: 'java.util.List' })
  // toString(): `${this.list}<${this.items}>`
  ```

- A file renders no import for a type of its own package, and none for
  a type of `java.lang`. So `java.lang.String` is a `qualifiedName` like
  any other, and a producer needs no branch for it.
- The engine registers an import for a definition in another file. The
  file renders it with the package of that file.
- Java has no alias for an import. A file cannot import two types of one
  simple name. A model named as a type that the file reads (`List`)
  hides that type. Give such a model another name in `base.ts`
  (`reservedNames` in `gen-java-jackson/src/base.ts`).
- The file renders its imports sorted. With no `custom`, it starts with
  `// Code generated by Skmtc. DO NOT EDIT.`.

## 4. Identifier kinds

| Kind | Factory | Where the declaration goes |
|---|---|---|
| `type` | `createType(name)` | At the top of a file of its name |
| `method` | `createMethod(name)` | Inside the class that is its Index |

- A record, an enum, a class and an interface are all the kind `type`.
  Java has one namespace for the four. So `toIdentifierType` is
  `() => ({ type: 'type' })`, and reads no schema.
- A `method` is a member of a class, and never a declaration of a file.
  Its projection states no `toExportPath` (section 6).
- Java has no alias. A model that is an array, a map or a scalar is a
  type of its own. `gen-java-jackson` declares it as a record with the
  one component `value`.

## 5. Head and value

In Java the value renders the head too. A doc comment, the annotations
and the return type of a method are all before the name, and only the
value has them. So the identifier renders its name only, the definition
renders its value only, and one of these producers renders all of the
declaration:

| Producer | Renders |
|---|---|
| `JavaRecord({ name, javadoc, annotations?, components, interfaces?, members? })` | `public record Order(…) implements Pet {…}` |
| `JavaEnum({ name, javadoc, annotations?, constants })` | `public enum OrderStatus {…}` |
| `JavaClass({ name, javadoc, annotations?, members })` | `public final class PetsService {…}` |
| `JavaSealedInterface({ name, javadoc, annotations?, permits, members? })` | `public sealed interface Pet permits Cat, Dog {…}` |
| `JavaMethod({ name, javadoc, annotations?, returnType, parameters?, exceptions?, statements })` | `public Pet getPet(Long petId) throws IOException {…}` |

`javadoc` and `returnType` are each a required `Maybe`. Pass `nothing` for no
comment, and `new Present(new JavaDoc(…))` for one.

Give the producer the name of the identifier:
`settings.identifier.name`. A projection holds one producer and renders
it:

```ts fragment
export class Service extends ServiceBase {
  declaration: JavaClass

  constructor(args: IndexConstructorArgs<ServiceParams>) {
    super(args)

    this.declaration = new JavaClass({
      name: this.settings.identifier.name,
      javadoc: nothing,
      members: […],
    })
  }

  override toString(): string {
    return `${this.declaration}`
  }
}
```

A generator class for one kind of declaration extends the producer, and
has a constructor only:

```ts fragment
export class JacksonEnum extends JavaEnum {
  constructor({ context, destinationPath, name, values, description }: JacksonEnumArgs) {
    // `description` is the `Maybe` of the schema.
    super({
      name,
      javadoc: new Present(new JavaDoc({ text: description, returns: nothing })),
      constants: …,
    })
  }
}
```

A record has no comment on a component. Describe each component with a
`JavaDocParam` in the `JavaDoc` of the record. With `nothing` for the
`returnType`, a `JavaMethod` is `void`.

## 6. A method is a member of a type

An Index is a class, and its members are its methods. Put the
`definitions` array of the Index in a `List`. Give that list to its
`JavaClass` as one of the `members`:

```ts fragment
this.declaration = new JavaClass({
  name,
  javadoc: nothing,
  members: [
    new JavaField({ name: CLIENT_NAME, type: CLIENT_TYPE }),
    new JavaConstructor({ name, parameters: […], statements: […] }),
    new List(this.definitions, '\n\n'),
  ],
})
```

The methods arrive after the constructor, and the `List` reads the array
when it renders. Give the `List` the array itself, and not a copy. Do not
put the array in `members` without a `List`: the methods then render with
a comma between them, and `javac` refuses the file.

The worked example is `@skmtc/gen-java-http`. `Service.ts` is the Index,
and `ServiceMethod.ts` is the member. Both bases are in `base.ts`. The
params of the Index say which service it is. The member states no
`toExportPath`, so the engine writes it only in the Index:

```ts fragment
export const ServiceBase = toJavaIndexBase<ServiceMethod, ServiceParams>({
  id: denoJson.name,
  toIdentifierName: ({ params }) => params.serviceName,
  toIdentifierType: () => ({ type: 'type' }),
  // `name` has the counter that the run gave the Index: a model can have its name.
  toExportPath: ({ name, toWorkspacePath }) => toWorkspacePath(`@/${name}.java`),
})

export const ServiceMethodBase = toJavaOasOperationProjectionBase<EnrichmentSchema>({
  id: denoJson.name,
  toIdentifierName: ({ operation, variant }) => toMethodName(operation, variant),
  toIdentifierType: () => ({ type: 'method' }),
})
```

The name of the method has the variant. `toMethodName` applies
`withVariant` before `JavaName`, so that the rules of `JavaName` apply to
the whole name:

```ts fragment
export const toMethodName = (operation: OasOperation, variant: string): string =>
  new JavaName(withVariant(toEndpointName(operation), variant)).toMemberName()
```

The entry inserts the Index, and then the member into it. An Index can
hold another Index:

```ts fragment
transform({ context, operation, variant }) {
  const { serviceName, accessorName } = new ServiceTag(toTag(operation))
  const api = context.insert({ projection: Api })

  const service = api.toValue().insert({ projection: Service, params: { serviceName } })

  api.toValue().addAccessor({ accessorName, serviceName: service.toName() })

  service.toValue().insert({ projection: ServiceMethod, operation, variant })
}
```

**The client gets a method for each service.** `Api` has the method
`addAccessor`, which adds `public PetsService pets()`. Without that
call, the client has no method that gives the service.

- Give `addAccessor` the name from the insert (`service.toName()`): a
  service has a counter when a model has its name.
- The entry calls `addAccessor` for each operation. Add the method only
  for a service that the class does not have. Two tags can give one
  class.

## 7. Absent values

Every type of a component can be `null`, and `null` is the absent value.
Write the class of a number or a boolean (`Long`, `Boolean`), and not
the primitive (`long`). `0` is a value of its own, and a generic type
takes a class only. So a required value and an optional value have one
form, and a producer has no modifier to apply.

A record with `@JsonInclude(NON_NULL)` does not write a `null`. A
required property that is nullable has no absent value. So
`gen-java-jackson` gives its component `@JsonInclude(ALWAYS)`.

A record holds a reference, so a model refers to itself, and to a model
of its own cycle, by name. A cycle needs no other form.

## 8. Indentation

A producer renders its own lines from column 0. `JavaBlock`,
`JavaComponents`, `JavaChain` and `JavaIndented` are the only code that
indents, by two spaces for each level. A line that continues a statement
(`JavaChain`) is two levels deeper. Do not write an indent in a
template. A project runs its own formatter after `skmtc generate`.

## 9. Producers

Section 5 has the five declarations. These are the parts:

| Producer | Renders |
|---|---|
| `JavaComponent({ name, type, annotations? })` | `@JsonProperty("id") String id` |
| `JavaEnumConstant({ name, annotations? })` | `@JsonProperty("pending") PENDING` |
| `JavaField({ name, type })` | `private final ApiClient client;` |
| `JavaConstructor({ name, annotations?, parameters, statements })` | `public PetsService(ApiClient client) {…}` |
| `JavaCompactConstructor({ name, annotations? })` | `public Tags {}`, the constructor of a record that takes an annotation |
| `JavaParameter({ name, type })` | `Long petId` |
| `JavaAssignment({ field, value })` | `this.client = client;` |
| `JavaReturn(value)` | `return client;` |
| `JavaNew({ type, arguments? })` | `new PetsService(client)` |
| `JavaChain({ receiver, calls })` | A value, and each call on a line of its own below it |
| `JavaAnnotation({ name, arguments })` | `@JsonValue`, `@JsonProperty("id")` |
| `JavaElementValue({ name, value })` | `ignoreUnknown = true`, a named argument of an annotation |
| `JavaElementArray(values)` | `{"a", "b"}`, the values of one argument of an annotation |
| `JavaClause({ keyword, types })` | ` throws IOException`, ` implements Pet`, ` permits Cat, Dog`. Nothing for no type |
| `JavaAnnotations.toLines(items)`, `.toInline(items)` | Each annotation with a line break, or with a space, after it. Nothing for none |
| `JavaTypeName({ context, destinationPath, qualifiedName })` | The simple name, with its import in the file |
| `JavaMember({ owner, name })` | `JsonInclude.Include.NON_NULL` |
| `JavaStringLiteral(value)` | `"pending"`, with each escape |
| `JavaPathTemplate(path)` | `"/pets/{petId}"`, with each name in `placeholders` |
| `JavaDoc({ text, paragraphs?, params?, returns })`, `JavaDocParam({ name, text })` | A doc comment with a line break after it, or nothing |
| `JavaDocText(text)` | Text that a doc comment can hold |
| `JavaBlock(items)`, `JavaBlock.toLines(items)` | `{`, the items one level deeper, `}`. `{}` for none |

- A list is the `List` of `@skmtc/core/List`. `new List(items)` renders
  `a, b`, and `new List(items, '\n')` puts one item on each line. `',\n'`
  adds a comma between the lines, and `'\n\n'` puts a blank line between
  items.
- An item of each producer above is a value or a `Maybe` of one.
- An argument for a part that can be absent is a required `Maybe`
  (`skmtc-generator`, "Rules that the output needs"). Examples are
  `javadoc`, `returnType` and the `arguments` of a `JavaAnnotation`. A
  `JavaDoc` has `text` and `returns`, and a `JavaDocParam` has `text`.
- An item of a `JavaBlock`, and of the `members` of a record or a class,
  is one member or a `List` of members. It is never an array. For an array
  that grows later, pass `new List(array, '\n\n')`. The `List` reads the
  array when it renders, so the output is complete.
- **A constructor stores producers and facts. Only `toString()` holds
  Java code.** Do not write `` `this.${name} = ${name};` `` in a
  constructor: that is a `JavaAssignment`. Do not store the result of a
  template in a field.
- **An annotation of a library is a class on `JavaAnnotation`**, with a
  constructor only:

  ```ts fragment
  export class JacksonIgnoreUnknown extends JavaAnnotation {
    constructor({ context, destinationPath }: AnnotationArgs) {
      super({
        name: new JavaTypeName({ context, destinationPath, qualifiedName: JSON_IGNORE_PROPERTIES }),
        arguments: new Present(new JavaElementValue({ name: 'ignoreUnknown', value: true })),
      })
    }
  }
  ```

- The `text` of a `JavaDoc` is the first paragraph. Each item of
  `paragraphs` is a later paragraph, and starts with `<p>`. `returns` is
  the text of the `@return` line. A part with no text renders nothing.
- An annotation with more than one argument takes a
  `new Present(new List([…]))` of `JavaElementValue` items.
- Java has no string with values in it. `JavaPathTemplate` keeps each
  `{name}` of an OpenAPI path in the literal. The hand-written code that
  sends the request puts a value in its place.

## 10. Names and literals

- `new JavaName(text).toTypeName()` for a record, an enum and a class:
  `pet_id` gives `PetId`. `.toMemberName()` for a component, a parameter
  and a method: `petId`. `.toConstantName()` for a constant of an enum:
  `PET_ID`. Each form is a valid Java name for any text. A word keeps
  the capitals that the document gave it (`HTTPServer`). A text with no
  letter and no digit gives `X`, `x` and `X`.
- A word that starts with a digit keeps the lower-case letters after
  the digit: `2nd line` gives `_2ndLine`.
- A name can have two or more texts. `new JavaName('ShipTo', 'address')`
  gives `ShipToAddress`.
- `toMemberName()` adds an underscore to the end of a reserved word:
  `class_`. It does the same for a method of `Object` that Java refuses
  as a record component: `hashCode_`.
- `new JavaNameScope(reserved).claim(name)` gives each name of one list
  a different value. Use it for the components of a record, the
  constants of an enum and the parameters of a method. Two keys can give
  one Java name (`user-id` and `user_id`).
- `new JavaStringLiteral(value)` writes a string of the document as a
  Java string. Use it for each key and enum value.
- `JavaDoc` writes a description through `JavaDocText`. Do not write a
  description into a comment in a template. `*/` ends the comment. Java
  also reads a backslash and `u` as an escape in a comment.

## 11. A declaration and a type position differ

A model that is an object with properties is a record. A model that is
a string with an enum is a Java `enum`. In a type position, each is a
name.

- **A type position never has an object, a union, or an enum of two
  values or more.** It has a `$ref` to a model (`engine.md`, "A model is
  a `ref`"). Render the name of that model.
- A ref with the `origin` `'root'` has no model (`engine.md`, "A model
  is a `ref`"). An SDK gives the schema under it to the router.
- **One router, with the position as an argument.** The router takes an
  optional `model`: the names of the model. With `model`, the producer of
  an object, a string or a union renders the declaration. With none, it
  renders a type.
- **The producer chooses its form in its constructor.** No second
  router does this.

## 11a. A union is a sealed interface

A `oneOf` with a discriminator is a `JavaSealedInterface`, and the record
of each member implements it. Java declares the interface of a record in
the record. The engine can build a model before the union that names
it.

- Read the unions of the document one time, and keep the result for the
  run. `SealedUnions` in `gen-java-jackson` does this. `toSealedUnions`
  in its `base.ts` keeps one result for each document.
- Core says if the discriminator alone picks the member:
  `union.isDiscriminable()`. Do not write that test again.
- The record of a member gets `interfaces: [name]`, and `@JsonTypeName`
  with its value of the discriminator. It has no component for the
  discriminator.
- The interface names an `Unknown` record as its `defaultImpl`. A new
  member of the API then does not stop the read.
- A union that does not qualify is `JsonNode`.

## 12. Pitfalls

| Symptom | Fix |
|---|---|
| `class Order is public, should be declared in a file named Order.java` | Set `settings.generatedSuffix` to `""`. If the file is the one of another model (`PetStatus2` in `PetStatus.java`), two models give one name, and the run gave the second a counter: build the path from the `name` argument of `toExportPath` (section 2) |
| `cannot find symbol: class List` | The producer that writes `List` did not make a `JavaTypeName` for it |
| `unreported exception java.io.IOException` | A method calls code that throws. Give the `JavaMethod` its `exceptions` |
| `a type with the same simple name is already defined` | A model has the name of a type that its file imports. Give the model another name in `base.ts` |
| `incompatible types` at a `String` or a `List` | A model of that name hides the type of Java in the package. Give the model another name in `base.ts` |
| `illegal unicode escape` | A description was written into a comment as it is. Write it through `JavaDoc` |
| `illegal record component name hashCode` | The name of a component did not come from `JavaName.toMemberName()` |
| `record component x is already defined` | Two keys give one name. Claim each name in a `JavaNameScope` |
| A declaration has no `public record Order` before its components | The projection renders a part, and not a `JavaRecord`. The value renders all of the declaration (section 5) |
| A class renders with no methods | The `List` in `members` got a copy of `definitions`. Give it the array itself: `new List(this.definitions, '\n\n')` |
| A class has a comma between its methods | `members` has the `definitions` array as an item. Put the array in a `List` (section 6) |
| `has no file of its own. Insert it into an Index` | The entry inserted a method with `context.insert`. Insert it with the `insert` of its Index (section 6) |
| `skmtc/single-dispatch` reports a router | Name it `to<X>Value`, and keep one router in a generator |

## The reference SDK

The style of the output is that of `line-bot-sdk-java`. Read
[references/reference-sdk.md](references/reference-sdk.md) before you
change the style of the output: it lists the conventions that the
generators copy, and where they differ on purpose.
