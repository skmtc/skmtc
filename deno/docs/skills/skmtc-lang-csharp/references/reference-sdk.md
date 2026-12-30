# The reference SDK of the C# generators

Read this page when you change the style of the output of
`@skmtc/gen-csharp-stj` or `@skmtc/gen-csharp-http`, or when you must
decide how a new part of the output looks.

The output of both generators follows the Square .NET SDK, which the
Fern C# generator writes.

- Repo: https://github.com/square/square-dotnet-sdk
- Commit: `1359a162f8d46faec24e4bf00227867429271df5` (2026-11-17)
- License: MIT
- Language level: C# 12, nullable enabled.

It is the reference because its models are plain C# `record` types with
`System.Text.Json` attributes, sent through a plain `HttpClient`. Paths
are relative to `src/Square/` in the repo.

## Conventions

1. **One public type in each file, and the file has the name of the
   type.** A file-scoped namespace, and `using` lines at the top
   (`Types/Customer.cs`).
2. **Layout.** Models are in one flat folder in the root namespace. Each
   resource has a client class. The SDK has one copy of the shared
   runtime.
3. **A model is a `public record` with one property for each field.**
   Properties are in Pascal case. Each property has
   `[JsonPropertyName("wire_name")]` with the exact wire name, so the
   SDK needs no naming policy.
4. **A required field has the `required` modifier and a type with no
   mark** (`Types/Folder.cs`).
5. **An optional field and a nullable field are both `T?`, with no
   `required`.** Value types become `long?` and `bool?`. The SDK does
   not write a `null`. The SDK does not tell "absent" from "null". On
   read, `System.Text.Json` throws when the JSON has no value for a
   `required` property.
6. **A string enum.** With the default settings Fern writes a C# `enum`.
   Square sets an option that writes a `readonly record struct` around
   the string. That struct keeps a value that the SDK does not know.
7. **A union with a discriminator** is one record with `Type` and
   `Value`. It has a nested converter (a non-default setting of Fern).
8. **A union without a discriminator** is `OneOf<A, B, C>` from a
   third-party package.
9. **Arrays are `IEnumerable<T>`, and maps are `Dictionary<string, T>`.**
10. **Dates.** A `date-time` field is `DateTime`, and a `date` field is
    `DateOnly`.
11. **Doc comments are XML `/// <summary>` blocks from the description
    of the schema.** The SDK keeps the text as the document has it, with
    the signs of XML as entities. A schema with no description gets no
    comment.
12. **A read-only field keeps its place and gets a mark.**
13. **One root client, with one property for each resource client.** The
    root client makes each resource client with the shared runtime
    (`SquareClient.cs`).
14. **Each operation is one
    `public async Task<TResponse> <Verb>Async(…, CancellationToken cancellationToken = default)`
    method.** The name ends in `Async`.
15. **Path, query and body are in one request record for each
    operation** (a non-default setting of Fern).
16. **A path parameter is formatted into the path, and a query parameter
    is added only when it is set.**
17. **The request body is sent as JSON with
    `ContentType = "application/json"`.**
18. **Each method decodes the response with the same block**, with one
    shared set of serializer options.
19. **Two exception types.** One is the base of each exception of the
    SDK. The SDK throws the other for each status that is not a success.
    It has `StatusCode` and `Body`.
20. **The SDK has one copy of the runtime, and the code for each API is
    thin.**
    The request, the send, the JSON options and the exceptions are
    hand-written files.
21. **Scalars.** `integer` is `int`, `int64` is `long`, `number` is
    `double`, `boolean` is `bool`, and a schema with no type is
    `object`.

## Where the generators differ

Square's SDK also builds for .NET Framework and .NET Standard, and that
shapes some of its code. The generators target .NET 9 or later, and
`System.Text.Json` and `HttpClient` only.

- **Immutable records.** `public sealed record Customer` with
  `{ get; init; }`, not `{ get; set; }`.
- **Dates.** `DateTimeOffset` for `date-time` and `DateOnly` for `date`.
  `System.Text.Json` reads and writes both as ISO 8601 with no converter.
- **Collections.** `IReadOnlyList<T>` and
  `IReadOnlyDictionary<string, T>`, not `IEnumerable<T>` and
  `Dictionary`. A required array is `required IReadOnlyList<T>`. A
  record compares a collection property by reference.
- **Optional and nullable.** A property with no `required` has
  `[JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]`. A
  nullable property with `required` is `required T?` with
  `[JsonIgnore(Condition = JsonIgnoreCondition.Never)]`, and the
  serializer writes its `null`. The two attributes come before the
  options of the caller. Thus the record writes the same JSON with any
  serializer options.
- **Enums.** A component that is an enum is a C# `enum` with
  `JsonStringEnumConverter` and `[JsonStringEnumMemberName("wire")]`
  (.NET 9 or later). A value that the enum does not have throws on
  read.
- **Unions.** A `oneOf` and an `anyOf` are `JsonElement`, with a
  `discriminator` too. The generators write no union type yet. The
  `[JsonPolymorphic]` form of .NET writes no discriminator for a member
  that is written as its own type, and .NET 9 reads the discriminator
  only as the first key unless the options set
  `AllowOutOfOrderMetadataProperties`.
- **Integers.** An `integer` with no format is `long`, because the
  document sets no limit. `int32` is `int`.
- **A schema with no type** is `JsonElement`, not `object`.
- **Unknown fields.** `System.Text.Json` ignores a key that the record
  has no property for, so a record has no `[JsonExtensionData]` member.
  The one exception is an object with `additionalProperties` beside its
  properties. Its record has
  `[JsonExtensionData] public IDictionary<string, JsonElement>? AdditionalProperties { get; init; }`,
  which keeps those keys on read and writes them back.
- **`partial` types.** `ApiClient` and each service are
  `sealed partial` classes. The hand-written `ApiClient` and the
  generated `ApiClientServices` must be two parts of one class. So a
  file of the project can add members to the client and to a service.
- **The client makes a service once.** The client keeps each service in a field,
  and gives the same object at each read. The constructor of a service
  is public: a class with a primary constructor cannot make it
  `internal`.
- **A method comment.** The `summary` of an operation is the
  `<summary>`, with the route below it. With a `description` too, that
  is the `<remarks>`.
- **The request body has a length.** The hand-written request writes
  the JSON before it sends. Thus the request has a `Content-Length`,
  and `HttpClient` does not send it in chunks.
- **Parameters.** A method takes each path parameter, the body, each
  query parameter and each header as its own parameter. There is no
  request record.
- **Send and decode.** The hand-written client calls `HttpClient`
  directly, tests `response.IsSuccessStatusCode` (200 to 299), and
  decodes with `ReadFromJsonAsync<T>` with the cancellation token.
- **Client construction.** The client takes the `HttpClient` in its
  constructor, so it works with `IHttpClientFactory`. It reads no token
  from the environment.
- **Path parameters.** Each value is percent-encoded with
  `Uri.EscapeDataString`. Square does not do this.
- **One options object.** The client passes one
  `JsonSerializerOptions` to each write and each read.
- **One exception type.** `ApiException` has the status, the body and
  the headers of a response that is not a success.

## Not for a default generator

Retries, pagination helpers, per-request options, telemetry headers, an
interface for each client, `partial` methods as hooks for hand-written
code, `<example>` blocks in comments, the
`Match`/`Visit` helpers on unions, typed error bodies, webhook helpers,
multipart requests, and builds for old .NET targets.
