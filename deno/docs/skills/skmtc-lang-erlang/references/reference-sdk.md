# The reference SDK of the Erlang generators

Read this page when you change the style of the output of
`@skmtc/gen-erlang-json` or `@skmtc/gen-erlang-httpc`, or when you must
decide how a new part of the output looks.

The style of the output follows `erlef/oidcc`
(https://github.com/erlef/oidcc), read at commit
`720f82666ee4470344eb79e85f20c82510ad8fc7`. It is hand-written, the Erlang
Ecosystem Foundation maintains it, and it uses the same libraries: the
`json` module and `httpc` of OTP 27.

## What the generators take from it

1. **Layout.** All modules are flat in `src/`, and a prefix or a suffix
   of the name is the namespace.
2. **One module for each resource.** A module holds the types of one
   thing and the functions that work on it.
3. **Module order.** `-module`, `-moduledoc`, `-export`, `-export_type`,
   types, then functions.
4. **Names.** Modules, functions and types are `snake_case` atoms.
   Variables are `CamelCase`. The main type of a module is `t()`.
5. **Types field by field.** Each field of a model has a name and a
   type. A known shape is never `map()` or `any()`.
6. **Required and optional.** `:=` is a key that the map must have, and
   `=>` is one that it can have.
7. **Enums are atoms, read by clauses.** Each known binary gives its
   atom. No code calls `binary_to_atom/1` on data from a response.
8. **Strings, lists and maps.** A JSON string is `binary()`, an array is
   `[T]`, and a free-form object is a map with binary keys.
9. **Dates stay the value on the wire.** A `date-time` is `binary()`.
10. **Documentation.** `-moduledoc` and `-doc` attributes of OTP 27,
    above the type or the `-spec`.
11. **No client process.** No process holds the state of a client, and
    a call takes what it needs as arguments.
12. **The spec of a function** names each argument as the clause does,
    and gives the types in its `when` part.
13. **Results.** A function returns `{ok, Value}` or `{error, Reason}`,
    and does not raise for an answer of the server. An answer with a
    status of an error is `{http_error, Status, Body}`. `Body` is the
    decoded JSON when it is JSON, and the bytes when it is not.
14. **The client decodes JSON inside `try … catch`**, so a bad body is
    an error value and not a crash. Erlang deprecates a bare `catch`.
15. **Runtime apart from the code of one API.** The request function,
    the status check and the JSON decode are hand-written
    (`base-files/api_client.erl`). The generated code is the types and
    one function for each operation.

## Where the generators differ from it, and why

- **Typed maps, not records.** A model is a map type in its own module,
  with no `.hrl` file.
- **Nullable is `T | null`.** oidcc has no nullable field. The map does
  not have an absent key, and the key is not `undefined`.
- **An enum keeps a value that it does not have, as a binary**
  (`active | inactive | binary()`). oidcc refuses it. An API can add a
  value, and a client from an earlier run still reads the
  response.
- **Keys are the names of the document** (`petId`, and not `pet_id`).
  Thus `json:encode/1` writes a value of the type as it is.
- **A client value.** oidcc has no client: it has no base URL and no
  API key to keep. The client of the generators is a plain map, and it
  is the first argument of each function.
- **The transport error has a tag**: `{transport_error, Reason}`. In
  oidcc it is a term with no tag (`httpc_error() :: term()`). That term
  takes the place of every other member of the error type.
- **The arguments of an operation.** oidcc has no path parameter. A
  function takes one argument for each path parameter, and then the
  body. The last argument is one map with the query parameters and the
  headers. When each key
  of that map is optional, a second function with one argument less
  passes `#{}`. The pair of arities is the form of `aws-beam/aws-erlang`.
- **The schema of an error reads its body**, when the operation
  documents one. oidcc has one shape for the body of each error.
- **The client calls `httpc` directly**, with no adapter behavior, no telemetry,
  no retry and no cache.
