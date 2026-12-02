---
name: skmtc-lang-erlang
version: 0.1.0
description: >
  The Erlang target-language layer for Skmtc generators
  (@skmtc/lang-erlang). It covers the projection base factories,
  ErlangSnippet, the register shape with no imports, the three identifier
  kinds, one file as one module, module names in one scope, the head and
  value render model, a module of functions as an Index, atoms and
  binaries for text of the document, and the producers for functions,
  clauses, case expressions, funs and map types. Use
  ALONGSIDE skmtc-generator whenever a generator writes Erlang.
metadata:
  internal: true
---

# The Erlang layer (@skmtc/lang-erlang)

Read `skmtc-generator` first. The two worked examples are
`@skmtc/gen-erlang-json` (a model generator) and
`@skmtc/gen-erlang-httpc` (an SDK: an Index for each service). Generated code targets
Erlang/OTP 27 or later: it uses the `json` module and the `-doc`
attribute.

## 1. Declare the language

The import graph declares the language. `src/base.ts` imports the
factory, and each snippet extends `ErlangSnippet`. Import each module by
its own path, and not from the package root.

```ts fragment
import { ErlangName } from '@skmtc/lang-erlang/ErlangName'
import { toErlangModelProjectionBase } from '@skmtc/lang-erlang/toErlangModelProjectionBase'

export const ErlangJsonBase = toErlangModelProjectionBase<EnrichmentSchema>({
  id: denoJson.name,
  toIdentifierName({ ref }) {
    return `${new ErlangName(toModelName(ref)).toAtom()}_model`
  },
  toIdentifierType: () => ({ type: 'module' }),
  toExportPath({ ref, enrichments, variant }) {
    return `@/${this.toIdentifierName({ ref, enrichments, variant })}.erl`
  },
})
```

The factories are `toErlangModelProjectionBase`,
`toErlangOasOperationProjectionBase` and `toErlangOasOperationIndexBase`.

## 2. A file is a module

The name of a file is the name of its module, and the Erlang compiler
refuses a module that its file does not name.

- **The file writes the `-module` line** from its own name. A generator
  never writes it.
- **The name of a file is a plain atom**: a lower-case letter, then
  letters, digits and `_`. `new ErlangName(text).toAtom()` gives one for
  any text. `ErlangFile` stops the run for any other name.
- **Set `settings.generatedSuffix` to `""`.** The default suffix gives
  `pet.generated.erl`, which is no module name. The run stops, and the
  message names the setting.
- **Make the path from the name.** A `module` definition whose name is
  not the name of its file stops the run.
- **Every module name is in one scope.** Erlang has no package. Two
  files named `pet.erl` in two folders are one module to the code
  loader, and so is a module of OTP with that name. `toNameScope` gives
  one scope for every path. The engine gives the second model of a name
  a counter and reports `DUPLICATE_NAME`. The name with the counter is
  not the name of the file, so the run then stops. Give each model a
  name of its own in `toIdentifierName`, and keep the names apart from
  OTP (`gen-erlang-json` adds `_model`).

## 3. Register

A module reads a type or a function of another module through the name
of that module: `order_model:t()`. So there are no imports.

- `register` takes `definitions` and `custom`. It has no `imports`.
- The import that the engine registers for a definition in another file
  renders nothing.
- `custom` replaces the first line of the file, which says that the file
  is generated.

A projection calls `this.register(args)` for its own file and
`this.registerInto(path, args)` for another file. A snippet calls
`this.register({ ...args, destinationPath })`. The class that a core
factory returns does not have the methods of `ErlangSnippet` in its
type, so a projection calls the function `defineAndRegister(context, …)`
of `@skmtc/lang-erlang/register`.

## 4. Identifier kinds

| Kind | Factory | What the definition is |
|---|---|---|
| `module` | `createModule(name)` | Every form of a module below the `-module` line |
| `type` | `createType(name)` | `-type name() :: … .` |
| `function` | `createFunction(name, { arity })` | The spec and the clauses of one function |

- A model generator has one `module` definition for each model. Its
  `toString()` writes the `-export` attributes, the type and the
  functions, as one template.
- The file lists each exported `type` and `function` definition in
  `-export_type` and `-export`. It does not read inside a `module`
  definition.
- Erlang knows a function by its name and its arity. The arity of a
  `function` is the `typeName` of its identifier, as text:
  `{ type: 'function', typeName: '1' }`.

## 5. Head and value

A definition renders its documentation, the head that the identifier
writes, and the value.

| Kind | Head | Value | End |
|---|---|---|---|
| `module` | nothing | each form, with its own period | nothing |
| `type` | `-type name() :: ` | the type | the definition writes `.` |
| `function` | nothing | the spec and the clauses, each with its own period | nothing |

A description is a `-doc` attribute above the declaration, and a
`-moduledoc` for a module. Inside a `module` definition, the generator
writes `${new ErlangDoc({ text })}` above its own type.

The spec and the clause of a function both write its name, so the value
of a `function` definition holds the name and the identifier renders
nothing. `ErlangFunction` is that value: give it
`this.settings.identifier.name`, the parameters, the type of the result
and the expressions of the body. The engine passes no description for a
projection, so `ErlangFunction` and `ErlangModule` take one and write the
`-doc` or `-moduledoc` attribute themselves.

## 5a. A function is a member of a module

An SDK has a module for each tag, with a function for each operation.
The module is an Index, and its members are the functions:

```ts fragment
const ServiceBase = toErlangOasOperationIndexBase<EnrichmentSchema>({
  id: denoJson.name,
  toIdentifierName: ({ operation }) => toServiceName(operation),
  toIdentifierType: () => ({ type: 'module' }),
  toExportPath: ({ operation }) => toServicePath(operation),
})

export class Service extends ServiceBase {
  value: ErlangModule

  constructor(args: OasOperationIndexConstructorArgs<EnrichmentSchema>) {
    super(args)

    this.value = new ErlangModule({ functions: this.definitions })
  }
}
```

- `ErlangModule` renders the `-export` attribute with each function, and
  then each function. Give it the `definitions` array of the Index
  itself: the functions arrive after the constructor, and the module
  reads the array when it renders.
- A member projection states `toIndex: () => Service` and no
  `toExportPath`. Its `toIdentifierType` gives the arity:
  `{ type: 'function', typeName: '2' }`. Compute the arity from the
  operation, in one class that the value of the function reads too
  (`OperationInputs` in `gen-erlang-httpc`).
- The Index holds functions only. A type that a function needs is a
  definition of the file: `insertNormalizedModel` puts it there, and the
  file lists it in `-export_type`. Erlang accepts a `-type` below the
  functions that read it.

## 6. Text of the document

| Text | Use | Gives |
|---|---|---|
| The key of a property, a value of an enum | `new ErlangAtom(text)` | `status`, `'shippingAddress'`, `'in-progress'`, `'end'` |
| A JSON key or string in a pattern | `toBinaryLiteral(text)` | `<<"status">>`, `<<"名前"/utf8>>` |
| A string | `toStringLiteral(text)` | `"An \"order\"."` |
| The name of a module, a function or a type | `new ErlangName(text).toAtom()` | `order_status` |
| The name of a variable | `new ErlangName(text).toVariable()` | `OrderStatus` |

- An `ErlangAtom` is the text itself, so `json:encode/1` writes it back
  as the same text.
- Never make an atom from text at run time (`binary_to_atom/1`): JSON
  from outside then fills the atom table. Write each atom out, in a
  clause.

## 7. Producers

| Producer | Renders |
|---|---|
| `ErlangList` | A list that joins at render: `toArguments` (`, `), `toUnion` (` \| `), `toSequence` (`,` and a line break), `toClauses` (`;` and a line break), `toLines`, `toParagraphs` |
| `ErlangIndented` | Content one level deeper, with four spaces |
| `ErlangClause` | `head ->` and the body one level deeper |
| `ErlangCase` | `case Subject of … end` |
| `ErlangFun` | `fun … end` with a clause for each case |
| `ErlangFunction` | A function with one clause: its `-doc`, its `-spec` and its body |
| `ErlangModule` | A module of functions: its `-moduledoc`, its `-export` attribute and each function |
| `ErlangMapType` | `#{ … }` with one association on each line |
| `ErlangDoc` | `-doc "…".` or `-moduledoc "…".` |
| `ErlangComment` | `%% …` above a field |

A producer renders its own lines from column 0. The producer that holds
it indents them.

## 8. Variables at each depth

Erlang warns about a variable of an inner `fun` or comprehension that
has the name of an outer one. Code that reads a nested value binds a
variable at each level, so give each level its own names: `Value`, then
`Value1`, then `Value2`. `toVariable` in `src/base.ts` of
`gen-erlang-json` is the example.

## 9. Pitfalls

| Symptom | Cause | Fix |
|---|---|---|
| `cannot be an Erlang module: … 'pet.generated' is not a plain atom` | The default suffix of generated files | Set `settings.generatedSuffix` to `""` |
| `The module 'pet_model2' cannot be in '@/pet_model.erl'` | Two models asked for one name | Give one another name in `toIdentifierName` |
| `The function 'decode' has no arity` | A `function` identifier with no `typeName` | Use `createFunction(name, { arity })` |
| erlc: `function f/1 undefined` in `-export` | The value of a `function` definition does not define that name with that arity | Use `ErlangFunction` with the name of the identifier, and give `toIdentifierType` the number of its parameters |
| `this Index does not hold that kind of declaration` | A member of a module Index is not a `function` | Register a type in the file, with `register` or `insertNormalizedModel` |
| A wrong byte in a key that is not ASCII | A binary with no `/utf8` | Use `toBinaryLiteral` |
| erlc: `variable 'Value' shadowed in 'fun'` | One name at two depths | Section 8 |
