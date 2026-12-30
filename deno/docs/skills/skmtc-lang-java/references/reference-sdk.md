# The reference SDK of the Java generators

Read this page when you change the style of the output of
`@skmtc/gen-java-jackson` or `@skmtc/gen-java-http`, or when you must
decide how a new part of the output looks.

The style of the Java output is that of
[line-bot-sdk-java](https://github.com/line/line-bot-sdk-java), the
official SDK of LINE, read at commit
`871243ca4da4b3e89af042f53b8f3f3136c1876b` (Apache-2.0, Java 17, Jackson
2). It is the one well-known SDK whose models are records with Jackson
annotations. Its client is on Retrofit, so the models and the method
signatures come from it, and the method body is ours.

## Its conventions, and what the two generators do with each

| Convention of the reference | In our output |
|---|---|
| One top-level type for each file, named after the type, with a "do not edit" comment first | The same |
| A model is a `record`, with one component for each property, in schema order | The same |
| `PascalCase` types, `camelCase` components, and the wire name always in `@JsonProperty` | The same |
| Optional and nullable are both a `null` reference, with no `Optional<T>`. Numbers and booleans are boxed. The record has `@JsonInclude(Include.NON_NULL)` | The same. A record does not write the `null` of an optional property |
| Required properties do not show in the type | The same |
| A string enum is a Java `enum` with `@JsonProperty` on each constant and an `UNDEFINED` constant with `@JsonEnumDefaultValue` last | The same. The `ObjectMapper` turns on `READ_UNKNOWN_ENUM_VALUES_USING_DEFAULT_VALUE` |
| An inline enum is a nested enum in the record that uses it, named after the property | A type in a file of its own. The parser makes each inline enum and inline object a component |
| A union with a discriminator is an interface with `@JsonTypeInfo` and `@JsonSubTypes`. Each member `implements` it, has `@JsonTypeName`, and has no component for the discriminator. An `Unknown` type takes a value that the interface does not know | The same, for a union that is a component. The `Unknown` type is a nested record of the interface |
| Arrays are `List<T>` and maps are `Map<String, T>` | The same |
| `int64` is `Long`, `int32` is `Integer`, `number` is `Double`, `uuid` is `UUID`, `date-time` is `OffsetDateTime`, a URI is `URI` | The same. An integer with no format is `Long` |
| Javadoc from the description, on the type | The same. A record describes each component with `@param`, which the `javadoc` tool reads |
| Parameters are plain positional arguments, in the order of the document, and the body is last. An optional parameter is a nullable reference | The same |
| The body argument has the name of its type in `camelCase` | The same for a body that is a model. A body that is not a model is `body` |
| The method Javadoc is the summary, then one `@param` for each argument, marked `(required)` or `(optional)` | The same, with the method and the path as a second paragraph, and a `@return` line |
| The method returns the decoded model type, and nothing when there is no body | The same, from a blocking call |
| One shared `ObjectMapper`, configured once in the runtime. Generated code never configures Jackson | The same: the hand-written `ApiClient` has it |
| Every response outside 2xx becomes one exception type, with the status and the body. The exception extends `IOException` | The same: `ApiException`. Each method declares `throws IOException, InterruptedException`, as `HttpClient.send` does |
| The hand-written runtime is small and apart from the code for each API | The same: three files in `base-files/` |

## Where we differ, and why

| The reference | Ours | Why |
|---|---|---|
| Two packages: `model` and `client` | One package | The files of one folder read each other with no import, and a project has one `basePath` |
| One client type for each API, with methods named from `operationId` | A service class for each tag, and names from the method and the path | The rule of Skmtc for the name of an operation |
| A plain `interface` for a union | A `sealed` interface | A `switch` over a sealed interface is complete with a case for each record |
| No required property shows in the JSON rules | `@JsonInclude(ALWAYS)` on a property that is required and nullable | That property has no absent value, so the record must write its `null` |
| A nested `Builder` in each record | None | It makes each model three times as long |
| `@javax.annotation.Generated` | None | It needs a dependency. The first line of the file says it |
| A Retrofit interface, with `CompletableFuture<Result<T>>` | A class on `java.net.http.HttpClient` that returns `T` | The JDK has the client, and a blocking call is the simple default |
