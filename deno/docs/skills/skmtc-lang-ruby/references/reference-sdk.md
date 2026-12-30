# The reference SDK of the Ruby generators

Read this page when you change the style of the output of
`@skmtc/gen-ruby-data` or `@skmtc/gen-ruby-faraday`, or when you must
decide how a new part of the output looks.

The style of the generated Ruby follows one SDK that a vendor ships:

- **Repo:** `https://github.com/workos/workos-ruby` (gem `workos`,
  version 10.7.0, MIT license).
- **Commit read:** `9ce55ea1f27ab6e6e09e46d00d3fced8d8fa2ac7`
  (2026-11-30).

Its own generator writes the files for each API. A person wrote the
small runtime once. The code is plain Ruby with no DSL between the
reader and the code, so a generator can copy the shape.

## Conventions that the generators copy

1. One root module, and one file that a program loads. All other code is
   in files below it.
2. A component has a file of its own. The file name is the class name in
   snake case.
3. Every file starts with `# frozen_string_literal: true`. The next
   line says that a generator wrote the file.
4. A field has the snake case form of its name on the wire. The line
   that reads the field has the wire key, and so does the line that
   writes it (`hash["shipTo"]`).
5. A model reads itself from a hash, with one explicit line for each
   field. There is no reflection and no type DSL. The class of a nested
   object reads it, behind a check for `nil`.
6. An optional field and a nullable field of a response both become
   `nil`.
7. An enum is a holder of string constants in SCREAMING_SNAKE_CASE, with
   `ALL`. A field of an enum type holds the plain string. So a value
   that the server adds later does not fail. The YARD type names the
   holder of the constants.
8. An array changes each item with the class of the item. An array that
   the document requires falls back to `[]` for `null`, and a map to
   `{}`. The types are in YARD form: `Array<String>`,
   `Hash{String => String}`.
9. Doc comments are YARD. A method has the summary of the operation,
   and a `@param name [Type] description` for each parameter in the
   order of the signature. Then it has a `@return [Type]`. A type that
   can be `nil` is `[String, nil]`.
10. One client class has one reader for each API area, which makes its
    service on the first read (`@pets ||= …`). A service keeps the
    client in `@client`.
11. A method takes keyword arguments only. The parameters that the
    caller must give come first, and then those with the default `nil`.
12. The method escapes a path parameter and puts it into the path
    string. Query parameters are a hash with string keys, and the client
    does not send a value that is `nil`. An array in the query is one
    parameter for each item.
13. A method ends with the model of the response. A method with no
    response body returns `nil` and has `@return [void]`.
14. Errors are one base class, a class for each common status, and a
    connection error. A method never rescues. The body of an error stays
    a plain value.
15. A person writes the runtime once (`base-files/client.rb` of
    `gen-ruby-faraday`). The generator writes the files for each API.
16. A union with a discriminator is a `case` on the discriminator value,
    with a model class for each member. A value that the mapping does
    not have stays the hash. Ours needs a `mapping` in the document.
17. An object with `additionalProperties` beside its properties has one
    member for the other keys: `additional_properties`.
18. `OMIT` is the default of a value that is optional and nullable. So a
    caller can send an explicit `null`. The sentinel is in a
    hand-written file (`base-files/omit.rb`).

## Where the generators differ

Our choice is `Data.define` value classes and a Faraday client. WorkOS
has classes that can change and `Net::HTTP`.

- **A model is `Pet = ::Data.define(…)`**, with `self.from_hash` in
  place of `initialize(json)`, because `Data` owns `initialize`. A class
  with a member that can be absent gives `initialize` keyword defaults
  and calls `super`. So a caller gives only the members that it has.
- **No table of fields and no base class.** `Data` gives `to_h`, `==`,
  `inspect` and a match by pattern (`case … in`).
- **`as_json` and `to_json` write the JSON.** `Data#to_h` returns the
  members by symbol and does not go into nested values. `JSON.generate`
  writes a `Data` value as its `inspect` text with no error. So each
  class has `as_json`, with the wire names, and `to_json`. `Data#to_h`
  stays as Ruby has it.
- **`as_json` always writes a member that the document requires**, so
  it sends one that is `nil` as `null`. It leaves out any other member
  that is `nil`.
- **Models are in the module `Models`** (`PetStore::Models::Pet`), in
  the folder `models`. WorkOS has its models in the root module
  (`WorkOS::Organization`). Ours keeps a component `Error` or `Client`
  apart from the hand-written class of that name.
- **A map of models changes each value with `transform_values`.**
  WorkOS keeps a map as a plain `Hash`.
- **An array or a map that can be absent stays `nil`.** WorkOS reads
  each one as an empty value (`|| []`). Ours does that only for one
  that the document requires.
- **`OMIT` is the default of a member of a model.** In WorkOS it is the
  default of a parameter of a method. Ours has the body of a request as
  one model. A model that a caller makes holds `OMIT` in such a member
  until the caller gives a value.
- **A union with no discriminator, or with no `mapping`, is `Object`**:
  the value as `JSON.parse` read it. The guide lists the classes of the
  members in the YARD type. Ours does not render the members, because a
  member that Ruby has no form for then stops the run. This is a limit
  of this version: see "Limits" in the README of `gen-ruby-data`.
- **A member doc is `@!attribute [r] name` with `@return [Type]`**,
  above the class. WorkOS models have almost none.
- **A date is a `Time` or a `Date`.** `::Time.iso8601` reads a `Time`,
  and `iso8601(6)` writes it with six digits of a second. WorkOS keeps
  the string.
- **The body of a request is one keyword, `body:`**, with the model as
  its type. WorkOS makes each field of the body a keyword. One keyword
  serves a body that is an object, an array or a `$ref`. A field of the
  body then cannot clash with a parameter.
- **A header parameter is a keyword** like any other parameter.
- **An enum is a `module`**, which is the usual Ruby form for a holder
  of constants. WorkOS writes a `class`.
- **Files load with `autoload`**, so there is no Zeitwerk and no table
  of inflections.
- **Faraday is the HTTP layer.** `client.rb` does not use the
  `:raise_error` middleware, so no class of Faraday is in the public
  interface. It reads `response.success?` and raises its own classes. It
  raises a `Faraday::Error` as its `APIConnectionError`.
- **A 409 raises `ConflictError`, and a status from 500 to 599 raises
  `InternalServerError`.** WorkOS raises the general `APIError` for
  both. A caller of ours can rescue a conflict or a server fault by its
  class.

## Left out of a stock generator

A stock generator has none of these:

- retries and backoff, idempotency keys, and pagination helpers;
- connection pools, logging, and options for one request;
- deprecation warnings at run time, Sorbet files, and a generated test
  suite.

A project adds what it needs to `client.rb`, or clones the generator.
