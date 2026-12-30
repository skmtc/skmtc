# The reference SDK of the Swift generators

Read this page when you change the style of the output of
`@skmtc/gen-swift-codable` or `@skmtc/gen-swift-urlsession`, or when you
must decide how a new part of the output looks.

The style reference for generated Swift is an SDK that people wrote:
[MacPaw/OpenAI](https://github.com/MacPaw/OpenAI) at commit
`80e60109ac16f35fa7277fd1352bfc60cfa9a84a` (2026-11-24, MIT). No Swift
SDK for an HTTP JSON API has more stars. Its public shape is `Codable`,
`Sendable` structs and `async throws` methods on `URLSession`. The
second reference is the Petstore output of
apple/swift-openapi-generator. Use it for model edge cases: recursion,
`allOf`, and where to write `any`. Compare the output of a generator
with these conventions before you change what it writes.

## Conventions

1. One SwiftPM package, one library target, sources under
   `Sources/<Module>/` (`Package.swift:6-28`).
2. One file for each top-level model, with the name of the type
   (`Public/Models/EmbeddingsQuery.swift:10`).
3. A model is a `public struct` that conforms to `Codable` and
   `Sendable`, with `Hashable` added. Its fields are in lowerCamelCase
   (`Public/Models/EmbeddingsResult.swift:10`).
4. A `CodingKeys` enum maps the wire names, not a key strategy. It
   lists every field. It gives a raw value only when the wire name
   differs: `enum CodingKeys: String, CodingKey`
   (`Public/Schemas/Edited/OpenAIFile.swift:108-118`).
5. Each model has an explicit `public init` with one parameter on each
   line. A required field has no default, and an optional field has the
   default `nil` (`Public/Models/EmbeddingsQuery.swift:27-39`). Swift's
   own memberwise initializer is internal.
6. Optional and nullable both become `T?`: not required, nullable, and
   required and nullable (`Public/Models/ModerationsResult.swift:40-41`).
7. An inline object or enum of a field is a type inside its parent. It
   has the name of the field in UpperCamelCase
   (`Public/Models/EmbeddingsQuery.swift:13`, `:41`, `:78`).
8. A string enum is `enum X: String, Codable, Sendable` with
   lowerCamelCase cases. A case has a raw value only when the wire
   value is not the case name
   (`Public/Models/EmbeddingsQuery.swift:78-81`).
9. A union (`oneOf`) is an enum with one associated value for each
   member and a single-value container. It has both `init(from:)` and
   `encode(to:)` (`Public/Models/ChatQuery.swift:499-522`). A union with
   a discriminator decodes the tag first
   (`Public/Models/AssistantsTool.swift:37-52`).
10. Arrays are `[T]` and maps are `[String: T]`, with no wrapper types.
11. Doc comments are `///`, directly above the field or the method, with
    the description as plain text. A method's parameters use
    `- Parameter name:` (`Public/Protocols/FilesEndpointAsync.swift:16-18`).
    A deprecated member gets `@available(*, deprecated, message:)`
    (`Public/Models/ChatQuery.swift:47`).
12. The client holds a `Configuration` and takes a `URLSession`
    (`OpenAI.swift:13-61`). The SDK marks it `@unchecked Sendable`. A
    generator writes `Sendable` with no `@unchecked`, as
    `FilesEndpoint.swift:8` does.
13. A sub-client has the methods of one resource: `openAI.files` is a
    `FilesEndpoint` (`OpenAI.swift:70`, `FilesEndpoint.swift:8`).
14. A method is `public func name(...) async throws -> Result`. Its body
    is one expression: it builds a request value and gives it to the
    shared function that sends. The result is the decoded model, not a
    response wrapper (`FilesEndpoint+Async.swift:13-15`).
15. Each path parameter is an argument with a label
    (`Public/Protocols/OpenAIAsync.swift:28-32`).
16. The request body is the `Codable` struct, encoded with a
    `JSONEncoder` (`Private/JSONRequest.swift:13-24`).
17. One shared function sends and decodes: `session.data(for:)`, a check
    of the status, then `JSONDecoder().decode`
    (`Private/Client/AsyncClient.swift:34-42`).
18. A status of 400 or above throws. The SDK first reads the body as a
    typed `APIErrorResponse`. If that read fails, it throws an enum case
    with the status code and the `HTTPURLResponse`. The case does not
    hold the body (`Private/URLResponseHandler.swift:64-73`,
    `APIError.swift:14-23`).
19. People write the runtime, and it is the same for every API. It is
    the request value, the URL builder, the send function, the
    configuration and the error. Models, paths and methods are for each
    API.

## Where the generators differ from it, on purpose

- **Async only.** The SDK also has callback and Combine forms. The
  generated code has the `async throws` form only, and needs iOS 15 or
  macOS 12.
- **Each header and query parameter is an argument with a label.** The SDK has
  one `query:` struct and no header parameter for a method. An optional
  one has the default `nil`.
- **Path values are percent-encoded**, also `/`. The SDK does not
  encode them.
- **`format: date-time` is a `Date`.** The runtime reads and writes it
  as RFC 3339. `format: date` stays a `String`. `format: byte` is
  `Data`.
- **Free-form JSON is a small `JSONValue` enum** in the runtime, with a
  `null` case. The SDK uses a type of Apple's OpenAPI runtime.
- **A struct that holds itself** stores the value through a box of the
  runtime (`Indirect`). An array or a dictionary of itself needs none.
- **One error type** in the runtime, with the status, the body and the
  response.
- **The client is a struct** with `var` properties and an
  `authorized(with:)` copy, not a `final class`.
- **A response that is not an `HTTPURLResponse` throws**, and so does
  any status outside 200 to 299. The SDK lets the first through, and
  checks only for 400 or above.
- **A method with no response schema returns nothing** and reads no
  body.
- **A base URL** in place of scheme, host, port and base path.
- **`var` fields**, as Apple's generator writes. The SDK uses `let`.
- **Swift 6.** Models are `Sendable` structs and enums, with no
  `@unchecked`. An existential type has `any`: `any Encodable`.
- **Linux.** Each file that uses `URLSession` has
  `#if canImport(FoundationNetworking)`.
- **Names that Swift does not allow.** A keyword takes backticks, and a
  nested type never has the name `Type` or `Protocol`.
- **A required property that is nullable has no default.** Its
  parameter of the initializer is `needed: String?`. The reference
  gives every optional field the default `nil` (convention 5). A caller
  thus always gives a value for a property that the document requires.
  A struct with such a property has its own `encode(to:)`, which
  writes `null` for a `nil` value of that property. The encoder that
  Swift writes leaves out the key.
- **An inline object or enum is a type in a file of its own**, and not
  inside its parent (convention 7). The parser makes each inline object,
  and each inline enum of two values or more, a component. An inline
  enum of one value stays a type inside its parent.
- **A union.** `gen-swift-codable` writes an enum only for a union that
  its discriminator decides (`isDiscriminable` of the parser). It writes
  `JSONValue` for each other `oneOf` and `anyOf`. The enum tries each
  member in order, and does not decode the tag first (convention 9).
- **A deprecated property** gets a line in its comment, and no
  attribute. With the attribute, the initializer that sets the property
  gives a warning. A deprecated operation gets the attribute
  (convention 11).

## Not for a default generator

- Callback and Combine forms, streams and middleware.
- Multipart upload, and relaxed reads for other vendors.
- Open enums that accept unknown values.
- Convenience overloads and pagers.
- SSL pins and JSON Schema builders.
- Retries, rate limits and telemetry.

A closed `String` enum is the default. Know its cost: the decode of a whole response fails when the
server adds a value. The open form is a `RawRepresentable` struct with
static constants, and belongs in a clone.
