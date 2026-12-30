# The reference of the Blood generators

Read this page when you change the style of the output of
`@skmtc/gen-blood-json` or `@skmtc/gen-blood-http`, or when you must
decide how a new part of the output looks.

The reference is `@derive(http.Api)` of the package `http` in the Blood
repository: the README of `pkg/http`, and `examples/llm-gateway`.

## Conventions that the generators follow

| Convention | In the generators |
|---|---|
| An API is a `service`, and the compiler derives its client | One service for each tag. No generated code sends a request |
| Authorization, retries and redirects are layers | The README of `gen-blood-http` names them. The generator writes none |
| JSON is `@derive(std.Json)` | Each struct and each enum of strings derives it |

## Where the generators differ, and why

| Difference | Reason |
|---|---|
| A function has the name `get_api_cakes_cake_id`, not `get` | The name comes from the method and the path, which do not change without notice |
| A union has a hand-written `std.Json` | The derive refuses a tag that a member declares, as OpenAPI has it |
| A function has no `fails` | The client gives each status outside 200 to 299 as `http.ClientError`. A function that returns `http.Response` gives every status to its caller |
