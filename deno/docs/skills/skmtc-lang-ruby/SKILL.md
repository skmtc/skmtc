---
name: skmtc-lang-ruby
version: 0.4.1
description: >
  The Ruby target-language layer for Skmtc generators (@skmtc/lang-ruby).
  It covers the projection base factories, RubySnippet, the register
  shape with requires and autoloads, the four identifier kinds, one
  folder as one module, the head and value render model, methods as
  members of a class, values that can be nil, and the producers for
  bodies, methods, calls, blocks, hashes, paths, constants, YARD tags and
  names. Use ALONGSIDE skmtc-generator whenever a generator writes Ruby.
metadata:
  internal: true
---

# The Ruby layer (@skmtc/lang-ruby)

Read `skmtc-generator` first. There are two worked examples:

- `@skmtc/gen-ruby-data` is a model generator.
- `@skmtc/gen-ruby-faraday` is an SDK. It has an Index for each service,
  and one Index for the module of the services.

Generated code targets Ruby 3.2 or later. The style of both follows
`workos/workos-ruby` (see "The reference SDK").

## 1. Declare the language

The import graph declares the language. `src/base.ts` imports a factory,
and each snippet extends `RubySnippet`. Import each module by its own
path, and not from the package root.

```ts fragment
import { RubyName } from '@skmtc/lang-ruby/RubyName'
import { toRubyModelProjectionBase } from '@skmtc/lang-ruby/toRubyModelProjectionBase'

export const RubyDataBase = toRubyModelProjectionBase<EnrichmentSchema>({
  id: denoJson.name,
  toIdentifierName({ ref }) {
    return new RubyName(toModelName(ref)).toConstant()
  },
  toIdentifierType(ref, context) { … },
  toExportPath({ ref, enrichments, variant, toWorkspacePath }) {
    const name = this.toIdentifierName({ ref, enrichments, variant })

    return toWorkspacePath(`@/models/${new RubyName(name).toFileName()}.rb`)
  },
})
```

The factories are `toRubyModelProjectionBase`,
`toRubyOasOperationProjectionBase` and `toRubyIndexBase`. The package
has no factory for a projection with params. Use core's:
`toParamsProjectionBase(RubySnippet, config)`, from
`@skmtc/core/toParamsProjectionBase`. Its class has no
`this.register`: see `engine.md`, "Shapes of generator".

The two worked examples take no enrichments: their schema is
`emptyEnrichmentSchema`, and `EnrichmentSchema` is `EmptyEnrichments`. To
add a setting, see `engine.md`, "Enrichments and options".

## 2. A folder is a module

Every file is in the root module of the project. Each folder below the
project's `basePath` is one more module, inside the module of the folder
above it.

- **The root module comes from `basePath`.** `'@/'` is the project's
  `basePath`: `./lib/pet_store` gives `module PetStore`. A folder with no
  letter and no digit in its name gives `module Api`
  (`RubyRootNamespace`).
- **A folder gives a module.** `@/models/pet.rb` declares
  `PetStore::Models::Pet` (`RubyNamespace`). `RubyFile` writes one
  `module` line for each.
- **A file reads a constant of its own folder by the name alone, and a
  constant of another folder through the modules of that folder.**
  `new RubyConstantRef({ name, path, from })` writes the right form:
  `Pet` in a file of `models`, and `Models::Pet` in a file at the top.
  Never write the name of a model into a template by itself.
- **Use folders to keep names apart.** Models are in `models`, so a
  component `Error` is `Models::Error`. It is not the hand-written
  `Error` of the root module.
- **Read a constant of Ruby itself from the top.** Generated code is
  inside the modules of the project, where a model can have the name
  `Data`, `Time` or `File`. `new RubyTopConstant('Time')` writes
  `::Time`.
- **Each name is in its whole module.** `toNameScope` gives the folder,
  so the engine gives the second model, operation or Index of one name
  in it a counter (`Pet2`) and a `DUPLICATE_NAME` warning. Read each
  name from the result of the insert.
- **The engine does not see a name that a generator registers itself,
  or a hand-written file.** Ruby then keeps the last assignment of the
  constant, and gives a warning.

## 3. Register

| Caller | Call | File |
|---|---|---|
| Projection | `this.register(args)` | Its own export file |
| Projection | `this.registerInto(path, args)` | The file you name |
| Snippet | `this.register({ ...args, destinationPath })` | The file you name |

`args` is `{ imports?, definitions?, custom? }`. There is no `reExports`.

- A library is its name: `imports: ['time']`. The file renders
  `require "time"` at its top, sorted.
- A constant of another file of the project is
  `{ path: '@/models/address.rb', name: 'Address' }`. The file renders
  `autoload :Address, ::File.expand_path("address.rb", __dir__)`, in the
  module of the constant. For a constant of another folder, the file
  opens the module of that folder first:

  ```ruby
  module PetStore
    module Models
      autoload :Pet, ::File.expand_path("models/pet.rb", __dir__)
    end

    class PetsService < Service
  ```

  The engine registers this form for an inserted model. A generator
  writes it only for a definition that it registers itself, and for a
  constant of a hand-written file
  (`{ path: '@/client.rb', name: 'Service' }`).
- A file with imports and no definition is a file of `autoload` lines.
  `gen-ruby-data` registers each model into `models.generated.rb` in
  this way, so a program loads one file and reads any model. The base of
  `RubyDataIndex` gives the path, and takes no params: the run has one
  such file. The model projection reads the path with
  `toParamsContentSettings`, which builds nothing:

  ```ts fragment
  // base.ts
  export const RubyDataIndexBase = toRubyIndexBase<RubyDataProjection>({
    id: denoJson.name,
    toIdentifierName: () => MODELS_FOLDER,
    toIdentifierType: () => ({ type: 'module' }),
    toExportPath: ({ toWorkspacePath }) => toWorkspacePath(`@/${MODELS_FOLDER}.rb`),
  })

  // In the constructor of the model projection:
  this.registerInto(context.toParamsContentSettings({ projection: RubyDataIndex }).exportPath, {
    imports: [{ path: settings.exportPath, name: settings.identifier.name }],
  })
  ```

- The producer that writes a name of a library registers its import, in
  its constructor.
- With no `custom`, a file has the line
  `# Code generated by Skmtc. DO NOT EDIT.` below
  `# frozen_string_literal: true`.

### Why `autoload`

Two models can refer to each other. Two files that `require` each other
give a warning, and the second one runs before the first is complete. An
`autoload` loads its file the first time that code reads the constant.
Generated code reads a model inside a method, after both files are
complete. So a cycle needs no code of its own: no lazy reference, and no
order of files.

## 4. Identifier kinds

| Kind | Factory | Renders |
|---|---|---|
| `constant` | `createConstant(name)` | `Pet = ` + value |
| `class` | `createClass(name, { superclass? })` | `class NotFound < Error` + value |
| `module` | `createModule(name)` | `module PetStatus` + value |
| `method` | `createMethod(name)` | `def list_pets` + value |

- A class that a call makes (`::Data.define(…)`, `::Struct.new(…)`) is
  the value of a `constant`.
- The superclass of a `class` is the `typeName` of its identifier.
- Ruby has no keyword that exports a name, so `exported` and `noExport`
  render nothing.

## 5. Head and value

The identifier renders the head of a declaration, and the value renders
all that follows. The value of a `module` or a `class` is a `RubyBody`,
which renders its statements one level deeper and the `end`.

The value of a `method` is a `RubyMethodValue`, which renders the
parameters, the statements and the `end`.

**A comment is above its declaration**, where the value cannot write it.
A definition reads the `description` field of its value:

```ts fragment
export class RubyDataProjection extends RubyDataBase {
  value: RubyDataClass | RubyDataEnum
  description: Maybe<Stringable>
  …
}
```

The description is a `Maybe` of a string, or of a producer that renders the
comment. A definition does not read a plain string. Use
a producer for a comment with YARD tags. The definition renders it with
the file, so a type in a tag is a producer too (`MethodDocumentation` in
`gen-ruby-faraday`, `RubyDataClassDocumentation` in `gen-ruby-data`).

**Only `toString()` writes target code.** A constructor stores
producers and facts: a name, a path, a flag. For a piece of Ruby syntax,
use a producer of section 9. `'nil'` is `new RubyNil()`, and
`hash["id"]` is `new RubyHashRead({ receiver, key })`.

## 6. A method is a member of a class

Ruby declares a method inside its class. An Index is the class, and its
members are the methods:

```ts fragment
// base.ts
export const ServiceBase = toRubyIndexBase<ServiceMethod, ServiceParams>({
  id: denoJson.name,
  toIdentifierName: ({ params }) => params.className,
  toIdentifierType: () => ({ type: 'class', typeName: 'Service' }),
  toExportPath: ({ name, toWorkspacePath }) =>
    toWorkspacePath(`@/${new RubyName(name).toFileName()}.rb`),
})

export const ServiceMethodBase = toRubyOasOperationProjectionBase<EnrichmentSchema>({
  id: denoJson.name,
  // `withVariant` first, so that the rules of `RubyName` apply to the whole name.
  toIdentifierName: ({ operation, variant }) =>
    new RubyName(withVariant(toEndpointName(operation), variant)).toSnake(),
  toIdentifierType: () => ({ type: 'method' }),
})

// In the constructor of the Index:
this.body = new RubyBody(this.definitions)
```

The params of the Index say which service it is. Give `RubyBody` the
`definitions` array of the Index itself: the methods arrive after the
constructor, and the body reads the array when it renders. A member
projection has the kind `method` and states no `toExportPath`, so the
engine writes it only in the Index.

The entry inserts the Index, and then the member into it. An Index can
hold another Index:

```ts fragment
transform({ context, operation, variant }) {
  const { accessor, className } = new OperationService(toTag(operation))
  const services = context.insert({ projection: Services })

  const service = services.toValue().insert({ projection: Service, params: { className } })

  services.toValue().addAccessor({ name: accessor, className: service.toName() })

  service.toValue().insert({ projection: ServiceMethod, operation, variant })
}
```

**The client gets a method for each service.** `Services` is a module
that the hand-written client includes. Its method `addAccessor` adds the
method `pets`, which gives the `PetsService`. Without that call, the
client has no method that gives the service.

- Give `addAccessor` the name from the insert (`service.toName()`): a
  service has a counter when another definition has its name.
- The entry calls `addAccessor` for each operation. Add the method only
  for a service that the module does not have. Two tags can give one
  class, and two tags can give one method name: claim each method name
  in a `RubyNameScope`.

The file of a member is the file of its Index. A member that inserts a
model gets the `autoload` of the model in that file.

## 7. A value that can be nil

Ruby reads an absent key and `null` as `nil`. Decide `nilable` in one
class (`RubyDataPresence` in `gen-ruby-data`), and give it to the
producer that writes the form:

- `RubySend({ subject, nilable, method })` and `RubyBlockCall` write
  `items.` or `items&.` before the method (`RubyReceiver`).
- `RubyGuarded({ subject, value, nilable })` writes
  `hash["at"] && ::Time.iso8601(hash["at"])`, or the value alone for a
  subject that cannot be `nil`.
- `RubyYardNilable({ type, nilable })` writes `Time, nil` or `Time`.
- `RubyFallback({ subject, fallback })` writes `(hash["tags"] || [])`.
  Use it for an array or a map that the document requires: a server can
  send `null` for it.

Do not give a boolean a default with `||`. A real `false` would become
the default.

## 8. Indentation

Ruby code uses two spaces for each level. A producer renders its own
lines from column 0. `RubyBody`, `RubyArguments`, `RubyHash`,
`RubyArray` and `RubyIndented` are the only code that writes the spaces,
so bodies nest to any depth. Do not write an indent in a template.

A producer does not wrap a long line. A project runs a formatter such
as `rubocop -A` after `skmtc generate`.

## 9. Producers

| Producer | Renders |
|---|---|
| `RubyBody(statements, { separator? })` | The statements one level deeper, then `end`. It follows a head |
| `RubyDoBlock(statements)` | `do`, the statements, `end` |
| `RubyMethod({ name, singleton?, parameters?, statements, documentation })` | `def as_json` … `end`, or `def self.from_hash`, with its comment above. No parentheses for no parameter |
| `RubyMethodValue({ parameters?, statements, separator? })` | What follows the name of a method: `(id:, limit: nil)`, the statements and `end`. The value of a `method` definition |
| `RubyKeywordParameter({ name, defaultValue })` | `id:`, or `notes: nil` |
| `RubyPositionalParameter({ name, defaultValue })` | `id`, or `body = nil` |
| `RubySplat(name?)`, `RubySuper()`, `RubyNil()` | `*args` or `*`, `super`, `nil` |
| `RubyPathTemplate({ path, values? })` | `"pets/#{escape(pet_id)}"` for `/pets/{petId}`, with no leading slash, and `.placeholders` (`['petId']`). `values` has the Ruby expression of each name |
| `RubyArguments(values)`, `RubyInlineArguments(values)` | `(` one argument on each line `)`, and `(a, b)` on one line |
| `RubyCall({ name, arguments })` | A call with no receiver: `new(…)`, `escape(id)` |
| `RubySend({ subject, nilable?, method, arguments })` | A call on a receiver: `Pet.from_hash(item)`, `at&.iso8601`, `@client.request(…)` |
| `RubyBlockCall({ subject, nilable?, method, parameter, body })` | `items.map { \|item\| item.as_json }` |
| `RubyGuarded({ subject, value, nilable })` | `subject && value`, or the value alone |
| `RubyFallback({ subject, fallback })` | `(hash["tags"] \|\| [])` |
| `RubyTernary({ condition, whenTrue, whenFalse })` | `(pet.respond_to?(:as_json) ? pet.as_json : pet)` |
| `RubyCase({ subject, branches, fallback })`, `RubyWhen({ value, result })` | `(case pet["kind"] when "cat" then Cat.from_hash(pet) else pet end)`, on one line |
| `RubyString(text)` | `"shipTo"`: a string of the document as a Ruby string |
| `RubyKeywordArgument({ name, value })` | `id: hash["id"]` |
| `RubyHash(pairs)`, `RubyPair({ key, value })` | `{ "id" => id }` with one pair on each line. The key is written as a string literal |
| `RubyHashRead({ receiver, key })` | `hash["shipTo"]` |
| `RubyArray(items)` | `[` one item on each line `]` |
| `RubyLocal(name)`, `RubyInstanceVariable(name)` | `item`, `@client` |
| `RubyAssignment({ target, value })`, `RubyMemoized({ name, value })` | `response = …`, `@pets \|\|= …` |
| `RubyTopConstant(name)` | `::Time` |
| `RubyConstantRef({ name, path, from })` | `Pet`, or `Models::Pet` from another folder |
| `RubyNestedConstant({ owner, name })` | `Order::Gift` |
| `RubySymbol(name)` | `:name` |
| `RubyYardParam({ name, type, description })`, `RubyYardReturn({ type, description })`, `RubyYardAttribute({ name, type, description })` | `@param id [String] The id.`, `@return [Pet]`, `@!attribute [r] id` with its `@return` below |
| `RubyYardArray(items)`, `RubyYardHash(values)`, `RubyYardNilable({ type, nilable })` | `Array<Pet>`, `Hash{String => Pet}`, `Pet, nil` |
| `RubyYardUnion(types)` | `Cat, Dog`. It writes a type that two members give once |
| `RubyComment(text)` | `# text` on each line, or nothing |

A list is the `List` of `@skmtc/core/List`. `new List(items)` renders
`a, b`, and `new List(items, '\n')` puts one item on each line. `',\n'`
adds a comma between the lines, and `'\n\n'` puts a blank line between
items.

An item of each producer above is a value or a `Maybe` of one.
`RubyBody` and `List` read their array when they render.

An argument for a part that can be absent is a required `Maybe`
(`skmtc-generator`, "Rules that the output needs"). A method has
`documentation`, a parameter has `defaultValue`, and a `RubySend` has
`arguments`. A YARD tag has `description`, and a `RubyComment` has its
text. For a value that you have, pass `new Present(new RubyNil())`.

## 10. Names and literals

- `new RubyName(text).toConstant()` for a class and a module:
  `order-item` gives `OrderItem`, and an acronym stays in capitals
  (`HTTPClient`). `.toScreaming()` for a constant that holds a value:
  `IN_STOCK`. `.toSnake()` for a method, a parameter and a variable:
  `shipping_address`. `.toFileName()` for a file: `order_item`. Each
  form is a valid Ruby name for any text.
- `toSnake()` adds an underscore to the end of a keyword (`class_`,
  `end_`). A name that would start with a digit starts with `x_`. Ruby
  keeps `_1` to `_9` for the parameters of a block.
- Digits keep the small letters that come after them: `2nd line` gives
  `x_2nd_line`, and `3d_model` gives `x_3d_model`.
- `.toMember()` is for a member of a value. It is `toSnake()`, with one
  more rule. A name that every Ruby object or `Data` value has as a
  method gets an underscore at its end (`rubyObjectMethods`). A member
  `class` would replace `order.class`.
- `new RubyNameScope(reserved).claim(name)` makes the names of one list
  unique. A list is the members of a class, the constants of a module,
  or the parameters of a method. Put the names that the list has itself
  in `reserved`.
- `toStringLiteral(value)` writes a string of the document as a Ruby
  string in double quotes. It escapes each `#`, so `#{…}` in a text of
  the document does not run as code. Use it for each key and each enum
  value.

## 11. A declaration and a type position differ

Ruby code has no place for a type. A schema gives three things at the
place of a value, and `toString()` can render one of them:

- the YARD type, for a comment (`Array<Pet>`);
- the expression that reads the JSON value (`Pet.from_hash(item)`);
- the expression that writes it (`item.as_json`).

`gen-ruby-data` solves this as follows.

- Its router takes the two expressions that hold the value
  (`subject.json` and `subject.ruby`), as producers.
- Each producer of the router renders the YARD type in `toString()`. It
  holds the two expressions as the fields `decode` and `encode`. Its
  `converts` flag is `false` for a value that is the same in both forms.
- A producer that holds another reads those fields. So the router
  returns a type of the generator, and not core's `SchemaToValueFn`
  output.
- Ruby has no declaration for an array, a map or a number.
  `isSupported` leaves such a model out, and a reference to it renders
  the schema of the model. One class has the rule for which models have
  a declaration (`RubyDataDeclaration`). The parser also makes a model of
  an array or a scalar that is the root schema of a body or a response,
  and the same rule leaves that model out.
- A component can be an array or a map of itself. Its type has no end, so
  the `$ref` back to it is `Object`. The YARD type is `Array<Object>`, and
  the values inside stay as `JSON.parse` read them (`RubyDataRef`).
- A type position never has an object, a union, or an enum of two
  values or more: it has a `$ref` to a model (`engine.md`, "A model is
  a `ref`"). Render the name of that model.
- A generator can write values of its own: the parameters, the body and
  the response of a method. It calls the exported `toRubyDataValue`.

## 12. Pitfalls

| Symptom | Fix |
|---|---|
| `uninitialized constant Orders::Models::Address` | The producer that writes the name did not insert the model or register `{ path, name }` |
| `uninitialized constant PetStore::PetsService::Pet` | A file reads a constant of another folder by its name alone. Write the name with `RubyConstantRef` |
| `undefined method 'iso8601' for class Time` | The producer that writes `::Time.iso8601` did not register `'time'` |
| `undefined method 'define' for class Orders::Models::Data` | A model has the name of a class of Ruby. Write the class with `RubyTopConstant` |
| `already initialized constant PetStore::Error` | A model is in the module of a hand-written class of the same name. Put the models in a folder of their own in `toExportPath` |
| `_1 is reserved for numbered parameter` | A name was not made with `RubyName.toSnake()` |
| `order.class` gives a string | A member has the name of a method of the value. Make the name with `RubyName.toMember()` |
| `has no file of its own. Insert it into an Index` | The entry inserted a method with `context.insert`. Insert it with the `insert` of its Index (section 6) |
| A class renders with no methods | `RubyBody` got a copy of `definitions`. Give it the array itself |
| `uninitialized constant …::Service` at a `class X < Service` line | The superclass is in a hand-written file. Register `{ path, name }` for it in the constructor of the Index |
| `missing keyword` on `new` | The member has no default. A member that can be absent gets `defaultValue: new Present(new RubyNil())` |
| A string of the document runs as code | The string was written into a template in quotes. Use `toStringLiteral` |
| `JSON.generate` writes `"#<data Pet …>"` | A `Data` value has no `to_json` of its own. Give the class `as_json` and `to_json` |
| `uninitialized constant …::OMIT` | The project does not have the hand-written `omit.rb`. Copy it from `base-files` of the generator |

## The reference SDK

The style of the output follows a hand-written SDK,
`workos/workos-ruby`. Read
[references/reference-sdk.md](references/reference-sdk.md) before you
change the style of the output: it lists the conventions that the
generators copy, and where they differ on purpose.
