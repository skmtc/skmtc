---
name: skmtc-lang-csharp
version: 0.1.1
description: >
  The C# target-language layer for Skmtc generators (@skmtc/lang-csharp).
  It covers the projection base factories, CsSnippet, the register shape
  with namespace imports, the five identifier kinds, one folder as one
  namespace, the head and value render model with the CsDeclared fields,
  methods as members of a class, nullable types, and the producers for
  records, enums, methods, blocks and names. Use ALONGSIDE
  skmtc-generator whenever a generator writes C#.
metadata:
  internal: true
---

# The C# layer (@skmtc/lang-csharp)

Read `skmtc-generator` first. There are two worked examples.
`@skmtc/gen-csharp-stj` is a model generator for `System.Text.Json`.
`@skmtc/gen-csharp-http` is an SDK on `HttpClient`, with an Index for
each service and an Index for the client. Generated code targets
C# 12 or later, on .NET 9 or later. The style of both follows the
Square .NET SDK: see `references/reference-sdk.md`.

## 1. Declare the language

The import graph declares the language. `src/base.ts` imports a factory,
and each snippet extends `CsSnippet`. Import each module by its own
path, never from the root of the package.

```ts fragment
import { CsName } from '@skmtc/lang-csharp/CsName'
import { toCsModelProjectionBase } from '@skmtc/lang-csharp/toCsModelProjectionBase'

export const CsStjBase = toCsModelProjectionBase<EnrichmentSchema>({
  id: denoJson.name,
  toIdentifierName({ ref }) {
    return new CsName(toModelName(ref)).toPascal()
  },
  toIdentifierType(ref, context) {
    // The function of `base.ts` that says which declaration a schema has.
    const kind = toIdentifierType(context.resolveSchemaRefOnce(ref))

    return { type: kind ?? 'record' }
  },
  // `name` is the name that the run gave the model, with its counter.
  toExportPath: ({ name, toWorkspacePath }) => toWorkspacePath(`@/${name}.cs`),
})
```

Build the path from the `name` argument, and not from
`toIdentifierName`. The second model of one name is `Pet2`, and its file
is then `Pet2.cs`.

The factories are `toCsModelProjectionBase`,
`toCsOasOperationProjectionBase` and `toCsIndexBase`. The package has no
factory for a projection with params. Use core's:
`toParamsProjectionBase(CsSnippet, config)`, from
`@skmtc/core/toParamsProjectionBase`. Its class has no
`this.register`: see `engine.md`, "Shapes of generator".

The two worked examples take no enrichments: their schema is
`emptyEnrichmentSchema`, and `EnrichmentSchema` is `EmptyEnrichments`. To
add a setting, see `engine.md`, "Enrichments and options". The layer does
not read `noExport` on an insert: the head of a declaration has its
visibility.

## 2. A folder is a namespace

Every file of one folder is in one namespace. A file reads a name of its
own namespace with no `using`.

- **The `namespace` line comes from the folder.** `'@/'` is the
  project's `basePath`. A file at the top is in the namespace that the
  last folder of `basePath` names: `./src/pet-store` gives
  `namespace PetStore;`. A file in `@/Models/` is in `PetStore.Models`.
  With no folder name that C# can use, the namespace is `Api`.
- **One public type in each file.** Name the file after the type:
  `@/Pet.cs`.
- **The engine registers an import for a definition in another file.**
  `CsFile` renders it as the `using` of that file's namespace. It
  renders nothing when the two files are in one namespace.
- **Each name is in the whole namespace.** Two files cannot each
  declare `Pet`. The scope of a name (`toNameScope`) is the folder. Thus
  core gives the second model, operation or Index of one name a counter
  (`Pet2`), and a `DUPLICATE_NAME` warning.
- **A model can hide a type of .NET.** In the namespace of the models, a
  model named `Task` is the `Task` that a method returns. Real documents
  have a component `Task`, so `gen-csharp-stj` gives a model another name
  when it is a type of .NET in the signatures of the SDK
  (`RESERVED_NAMES` in `gen-csharp-stj/src/base.ts`): `TaskModel`. For
  any other type of .NET, and for a hand-written class of the SDK
  (`ApiClient`), the compiler reports the clash: see section 12.
- **A hand-written file states its own namespace.** The files in
  `gen-csharp-http/base-files` say `namespace Api;`. A project with
  another folder name changes that line in each copy.

## 3. Register

| Caller | Call | File |
|---|---|---|
| Projection | `this.register(args)` | Its own export file |
| Projection | `this.registerInto(path, args)` | The file you name |
| Snippet | `this.register({ ...args, destinationPath })` | The file you name |

`args` is `{ imports?, definitions?, custom? }`. There is no `reExports`.

- C# imports a namespace, never a name:
  `imports: ['System', 'System.Text.Json.Serialization']`. An entry that
  is `undefined` is no import, so a keyword such as `string` needs no
  test.
- The producer that writes a name of a namespace registers the import,
  in its constructor. The compiler reports a name with no `using`
  (`CS0246`). An unused `using` is not an error.
- The file renders its `using` lines sorted, with `System` and its
  namespaces first.
- With no `custom`, a file starts with `// <auto-generated/>` and
  `#nullable enable`. C# tools read the first line as the mark of
  generated code. For such a file the compiler turns nullable reference
  types off, and the second line turns them on again.

## 4. Identifier kinds

| Kind | Factory | Renders |
|---|---|---|
| `record` | `createRecord(name)` | `public sealed record Pet` + value |
| `enum` | `createEnum(name)` | `public enum PetStatus` + value |
| `class` | `createClass(name)` | `public sealed partial class PetsService` + value |
| `interface` | `createInterface(name)` | `public partial interface IPetsClient` + value |
| `method` | `createMethod(name, returnType?)` | `public Task<Pet> GetPetAsync` + value |

- The head has the visibility. An identifier with `exported: false` is
  `internal`.
- A class and an interface are `partial`. A hand-written file and a
  generated file can each declare a part of the type. A record has one
  declaration.
- **C# has no kind for a second name of a type.** `using PetId = string;`
  is a name in one file or in one project, and the compiled assembly
  does not have it. A component that is a string, a number, an array or
  a map gets no declaration. Each use writes the type: `string`,
  `IReadOnlyList<Pet>`.
- The kind does not change an import: C# imports a namespace.

## 5. Head and value

The identifier renders the head of a declaration, and the value renders
all that follows. Each kind has its value:

- a `record` has a `CsRecord`;
- an `enum` has a `CsEnum`;
- a `class` that is an Index has a `CsClassValue`;
- a `method` has a `CsMethodValue`.

A projection holds one and renders it.

**C# writes four parts of a declaration where the value cannot render
them.** A definition reads them from fields of its value. The type
`CsDeclared` names the fields, and a projection that has one implements
it:

| Field | Type | Renders |
|---|---|---|
| `description` | `Maybe<Stringable>` | The `/// <summary>` comment above the declaration |
| `remarks` | `Maybe<Stringable>` | The `/// <remarks>` comment below the summary |
| `attributes` | `CsAttributes` | Each attribute on a line above the head |
| `returnType` | `Maybe<Stringable>` | The type before the name of a method |

```ts fragment
export class ServiceMethod extends ServiceMethodBase implements CsDeclared {
  description: Maybe<MethodSummary>
  remarks: Maybe<string>
  returnType: Maybe<Stringable>
  value: CsMethodValue
  …
}
```

- Give each field a producer or a fact, in a `Maybe`:
  `this.returnType = new Present(response.returnType)`. The definition
  renders it when the file renders. Do not render a comment in a
  constructor.
- A method whose value has no `returnType`, or `nothing`, gets the `typeName` of its
  identifier, or `void`.
- The comment is XML. `CsDocComment` writes `&`, `<` and `>` as
  entities.

## 6. A method is a member of a class

C# declares a method inside its class. An Index is the class, and its
members are the methods:

```ts fragment
this.value = new CsClassValue({
  parameters: [new CsParameter({ name: 'client', type: 'ApiClient', defaultValue: nothing })],
  members: this.definitions,
})
```

`CsClassValue` renders the parameters of the primary constructor and the
members in a block. Give it the `definitions` array of the Index itself:
the methods arrive after the constructor, and the class reads the array
when it renders.

Put both bases in `base.ts`. The params of the Index say which service it
is. The member states the kind `method` and no `toExportPath`, so the
engine writes it only in the Index:

```ts fragment
// base.ts
export const ServiceBase = toCsIndexBase<ServiceMethod, ServiceParams>({
  id: denoJson.name,
  toIdentifierName: ({ params }) => params.serviceName,
  toIdentifierType: () => ({ type: 'class' }),
  toExportPath: ({ name, toWorkspacePath }) => toWorkspacePath(`@/${name}.cs`),
})

export const ServiceMethodBase = toCsOasOperationProjectionBase<EnrichmentSchema>({
  id: denoJson.name,
  // `withVariant` first, so that the rules of `CsName` apply to the whole name.
  toIdentifierName: ({ operation, variant }) =>
    `${new CsName(withVariant(toEndpointName(operation), variant)).toPascal()}Async`,
  toIdentifierType: () => ({ type: 'method' }),
})
```

The entry inserts the Index, and then the member into it. An Index can
hold another Index:

```ts fragment
transform({ context, operation, variant }) {
  const client = context.insert({ projection: ClientServices })
  const service = client.toValue().insert({ projection: Service, params: toServiceParams(operation) })

  service.toValue().insert({ projection: ServiceMethod, operation, variant })
}
```

**The client gets a property for each service.** `ClientServices`
overrides `addDefinition`: it calls `super.addDefinition(definition)`,
and then adds the property `Pets`, which the service holds as its
`accessor`. The engine calls `addDefinition` again for each operation of
a service. So add the property only when `this.definitions.length` is
larger after the call to `super`.

## 7. Nullable types

C# has one absent value, `null`. A property that the JSON leaves out and
a property that the JSON sets to `null` are both `T?`.
`CsNullable({ type, nullable })` writes the mark.

- Every type takes the mark. On a class it is a note for the compiler.
  On a struct (`long`, `DateTimeOffset`) it makes `Nullable<T>`.
- A required property has the `required` modifier and no mark. A
  required property that can be `null` is `required T?`.
- `System.Text.Json` writes or leaves out a `null` as the serializer
  options of the caller say. An attribute on the property comes before
  those options. `gen-csharp-stj` decides it in one class
  (`CsStjJsonIgnore`). A property that can be absent gets
  `WhenWritingNull`. A required property that can be `null` gets
  `Never`. A required property that cannot be `null` gets none.
- Decide the mark in one class (`CsStjOptional` in `gen-csharp-stj`).
- A record is a reference type, so a model can hold itself.
- A generic method cannot tell `Pet` from `Pet?` when it runs. The
  hand-written `ApiClient.SendAsync<T>` never returns `null`.

## 8. Indentation

`dotnet format` writes four spaces for each level. A producer renders
its own lines from column 0. `CsBlock` and `CsIndented` are the only
code that writes the spaces, so blocks nest to any depth. Do not write
an indent in a template.

No formatter runs in the engine. A project can run a command such as
`dotnet format` after `skmtc generate`.

## 9. Producers

| Producer | Renders |
|---|---|
| `CsBlock(members, { separator? })` | `{`, the members one level deeper, `}` |
| `CsRecord(members)` | The body of a record or a class, below the head |
| `CsProperty({ name, type, required, attributes?, description })` | `public required string Name { get; init; }`, with its comment and its attributes above |
| `CsEnum(members)`, `CsEnumMember({ name, attributes? })` | The body of an enum, and one member |
| `CsAttribute({ name, arguments? })`, `CsAttributes(list)` | `[JsonPropertyName("id")]`, and each attribute on a line |
| `CsGeneric({ name, arguments })` | `IReadOnlyDictionary<string, Pet>` |
| `CsNullable({ type, nullable })` | `string?`, or `string` |
| `CsParameter({ name, type, defaultValue })` | `long petId` |
| `CsMethodValue({ parameters, statements })` | `(long petId) { … }` |
| `CsClassValue({ parameters, members })` | `(ApiClient client) { … }` |
| `CsCallChain({ target, calls })` | A value and the calls on it, each on a line |
| `CsDocComment({ summary, remarks })` | `/// <summary>` and the text, then `/// <remarks>` and its text. A text that is absent or empty renders nothing |
| `CsStringLiteral(value)` | `"pet_id"`, a string of the document as a C# string |

A list is the `List` of `@skmtc/core/List`. `new List(items)` renders
`a, b`, and `new List(items, '\n')` puts one item on each line. `'\n\n'`
puts a blank line between items, and `',\n\n'` a comma and a blank line.

An item of each producer above is a value or a `Maybe` of one.
`CsBlock`, `CsRecord` and `CsClassValue` read their array when they
render.

An argument for a part that can be absent is a required `Maybe`
(`skmtc-generator`, "Rules that the output needs"). A property has
`description`, and a parameter has `defaultValue`. A `CsDocComment` has
`summary` and `remarks`.

The package names no attribute and no type of a library. The generator
that knows the library gives the name and registers its namespace.

## 10. Names and literals

- `new CsName(text).toPascal()` for a type, a property, a member of an
  enum and a method: `pet_id` gives `PetId`. `.toCamel()` for a
  parameter and a variable: `petId`. `.toField()` for a private field:
  `_petId`. Each form is a valid C# name for any text. C# writes an
  abbreviation as a word: `HTTPServer` gives `HttpServer`.
- No keyword has a capital, so the Pascal form is never a keyword. In
  the camel form a keyword gets `@`: `@class`. No keyword starts with an
  underscore, so the field form is never one.
- A name that starts with a digit gets an underscore. The digits and the
  lower case letters after them are one word: `2nd line` gives
  `_2ndLine`.
- `new CsNameScope(reserved).claim(name)` makes the names of one list
  unique. A list is the properties of a record, the members of an enum
  or the parameters of a method. Two keys can give one C# name
  (`user-id` and `user_id`), and the second gets a number. Put in
  `reserved` the names that the list has already. These are the name of
  the record, the members of every record (`csRecordMembers`) and the
  names that a method declares.
- `new CsStringLiteral(value)` writes a string of the document as a C#
  string. Use it for each key, path and enum value. It escapes the
  characters that end a line in C#.
## 11. A declaration and a type position differ

An object with properties is the body of a record in its declaration,
and only a name in a type position. The router contract has no
argument for the position. `gen-csharp-stj` solves this as follows:

- `toCsStjValue({ declares: typeName })` returns the router for the
  declaration of a type. `toCsStjType` is the router for a type
  position.
- **One function says which schemas have a declaration**:
  `toIdentifierType` in `base.ts`. An object with properties is a
  record, and a string with an `enum` is an enum. Any other schema has
  none. `isSupported` of the entry, the base and the router all read it.
  The lint rule `skmtc/single-dispatch` allows a test of `schema.type`
  in a function with this name.
- For a `$ref`, the router reads the function to know if the component
  is a model. It writes the name of a model. For any other component it
  renders the schema of the component in place.
- The parser also makes a component of an array or a scalar that is the
  root schema of a body or a response. C# has no declaration for it, so
  `isSupported` leaves it out, and the router renders it in place.
- The router does not import the entry, and no module of `src/` imports
  `mod.ts`. A generator can import the router by its own path
  (`@skmtc/gen-csharp-stj/CsStj`), and then it loads the router first.
  A cycle of imports through the entry then fails with
  `Cannot access … before initialization`.
- A type position never has an object, a union, or an enum of two
  values or more: it has a `$ref` to a model (`engine.md`, "A model is
  a `ref`"). Render the name of that model.
- A generator that writes types of its own (the parameters of a method)
  calls `toCsStjType`. It imports that router by its own path:
  `@skmtc/gen-csharp-stj/CsStj`.

## 12. Pitfalls

The generators leave to the compiler each fault that the compiler
reports. A row with a compiler code is such a fault.

| Symptom | Fix |
|---|---|
| `CS0246: The type or namespace name 'JsonElement' could not be found` | The producer that writes the name did not register its namespace. Register it in that producer |
| `CS0117: 'String' does not contain a definition for …`, or `CS1983: The return type of an async method must be … Task` | A model has the name of a .NET type (`String`, `Uri`, `Task`), and hides it in the namespace of the models. Give the component another name with an overlay, or add the name to `RESERVED_NAMES` in a clone of the generator |
| `CS0102: The type 'ApiClient' already contains a definition for 'Pets'` | Two tags give one property of the client, or two services give one member. Give one tag another name with an overlay |
| `CS0108: 'ApiClient.ToString' hides inherited member` | A tag has the name of a member of every object (`ToString`, `Equals`). Give the tag another name with an overlay |
| `CS0101: The namespace 'Api' already contains a definition for 'Pet'` | Two files of the namespace declare one name. Change the name in `base.ts`. For a model named as a hand-written class (`ApiClient`), give the class another name in your copy of the file |
| `CS8618: Non-nullable property must contain a non-null value` | A property with no `required` has no mark. Decide the mark in one class (section 7) |
| A name has a counter (`PetsService2`, `GetApiPetsAsync2`) | A component and a service have one name, or two operations give one method name. The run gives the second a counter and a `DUPLICATE_NAME` warning. Change the name in the document with an overlay, or in a clone of the generator |
| `Cannot register a re-export` | C# has none. Register the definition in the file that needs it |
| A class renders with no methods | `CsClassValue` got a copy of `definitions`. Give it the array itself |
| A comment is missing above a declaration | The projection has no `description` field. State it as `CsDeclared` says (section 5) |
| A `null` is written for a property that was not set | The property has no `[JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]`. `gen-csharp-stj` writes it on each property that is not required |
| The key of a required property is not in the JSON | The serializer options leave out each `null`, and the property has no `[JsonIgnore(Condition = JsonIgnoreCondition.Never)]`. `gen-csharp-stj` writes it on each required property that can be `null` |
| `NotSupportedException: The JSON payload for polymorphic interface or abstract type … must specify a type discriminator` | A hand-written `[JsonPolymorphic]` type read JSON whose discriminator is not the first key. Set `AllowOutOfOrderMetadataProperties` in the serializer options |
| `JsonException` for an enum value | The API sent a value that the enum does not have. A C# enum is a closed set. Change the component to a string with an overlay |

## The reference SDK

The output follows the Square .NET SDK. Read
[references/reference-sdk.md](references/reference-sdk.md) before you
change the style of the output: it lists the conventions that the
generators copy, and where they differ on purpose.
