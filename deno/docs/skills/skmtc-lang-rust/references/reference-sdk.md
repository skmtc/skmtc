# The reference SDK of the Rust generators

Read this page when you change the style of the output of
`@skmtc/gen-rust-serde` or `@skmtc/gen-rust-reqwest`, or when you must
decide how a new part of the output looks.

The style of the Rust output follows Progenitor, the OpenAPI client
generator of Oxide Computer. It uses the same libraries: `serde` for the
models and an async `reqwest` client.

- Repository: `https://github.com/oxidecomputer/progenitor`
- Commit: `182025b0d1855af5238dd0983d445ffa652580a7` (2026-11-29)
- The code that the authors read: its committed output
  (`progenitor-impl/tests/output/src/*_positional.rs`), and its runtime
  crate `progenitor-client`.

## Conventions that the generators follow

1. One module for the API, with the models in a `types` submodule. One
   `Client` struct gets a method for each operation.
2. A small hand-written runtime (the client, the error, the request).
   The generators write all other code from the document.
3. A type name is in upper camel case. A field and a method are in
   snake case.
4. `#[serde(rename = "…")]` only where the Rust name is not the name on
   the wire. A keyword gets an underscore at its end and a rename.
5. Each model derives `Debug`, `Clone`, `PartialEq`, `Serialize` and
   `Deserialize`, and each field is `pub`. An enum of strings adds
   `Copy`, `Eq` and `Hash`.
6. An optional field is `Option<T>` with
   `skip_serializing_if = "Option::is_none"`. A required field is the
   bare type.
7. An array is `Vec<T>`, a map is `HashMap<String, V>`, and JSON with no
   schema is `serde_json::Value`.
8. An enum of strings is a Rust enum with a `rename` on each variant.
   The enum has no other variant: a value that the document does not
   list fails to decode.
9. A `oneOf` is a Rust enum. With no discriminator it is
   `#[serde(untagged)]`. With a discriminator, the value of that
   property names the variant.
10. A doc comment comes from the document. The comment of a method has
    the summary, the description, the line
    ``Sends a `GET` request to `/path`.`` and a list of the arguments
    that the document describes.
11. The client holds a base URL and a `reqwest::Client`. `Client::new`
    takes the base URL, and `Client::new_with_client` takes a
    `reqwest::Client` too. The caller sets authentication as default
    headers of that `reqwest::Client`.
12. One `pub async fn` for each operation, with the arguments in this
    order: path, query, header, body. An optional parameter is an
    `Option`.
13. A request sends a JSON body with its media type, and asks for
    `application/json`.
14. One error enum in the runtime, with a variant for each way that a
    call fails.
15. A type that refers to itself is in a `Box` at the point of the
    cycle. An item of a `Vec` needs no `Box`.
16. The output has paths as a person writes them. A `use` is at the top
    of the file, and the code then has `String`, `Vec<T>` and
    `Option<T>`. A doc comment
    has a space after `///`. A method has no lifetime parameter.

## Where the generators differ, and why

| Progenitor | The generators | Reason |
|---|---|---|
| One file | `client.rs`, `operations.rs`, and a file for each model in `types/` | A file for each definition is the Skmtc model |
| The method name is the `operationId` | The name is from the method and the path | `operationId` is the document author's, and changes without notice |
| Strings and models are borrowed (`&str`, `&types::X`) | Each argument is owned, and the method gives it to the request | One form for every type. A borrow needs a rule for each kind of schema |
| `Result<ResponseValue<T>, Error<E>>` | `client::Result<T>` | The error body is text in `Error::ErrorResponse`. A typed error body needs a comparison of the error responses |
| `chrono` and `uuid` types for `format` | `String` for every format | The crate then needs only `serde`, `serde_json` and `reqwest` |
| A named schema of one primitive is a newtype | It is an alias (`pub type Tags = Vec<String>;`) | An alias needs no conversion where the value is used |
| A field with a `default` is the bare type with `#[serde(default)]` | It is an `Option` | The default stays the server's |
| The tagging of a `oneOf` is read from the shape of its members | It is read from `discriminator` | The parser gives the discriminator. A generator does not compare schemas |
| `Error<E>`, generic over the error body, with six variants | `client::Error` with four: `InvalidRequest`, `Communication`, `ErrorResponse { status, body }` and `InvalidResponsePayload` | The error body is text, so there is no `E`. A status outside 2xx is `ErrorResponse`, so there is no `UnexpectedResponse` |
| `nullable` is the same `Option<T>` with `skip_serializing_if`, also for a required field | A field that is required and nullable is `Option<T>` with no `skip_serializing_if` | The document says that the key is always there, so `None` is sent as `null` |
| No form for a field that is optional and nullable | One `Option<T>` with `skip_serializing_if`: `None` is left out, and `null` cannot be sent | `Option<Option<T>>` needs the `serde_with` crate |
| An optional array is `Vec<T>` with `#[serde(default, skip_serializing_if = "Vec::is_empty")]` | It is `Option<Vec<T>>` | One rule for each field that is not required. An empty array and no array stay different |
| A response that is not JSON is a byte stream | The operation gets no method | The request of the client reads JSON only. The manifest lists the operation as `notSupported` |
| `Client::new` returns `Result<Self, reqwest::Error>`, with a timeout of 15 seconds | `Client::new` returns `Self`, with no timeout | `client.rs` is a hand-written file of the project, which can change it. `Client::new_with_client` takes a `reqwest::Client` with any setting |
| An enum of strings adds `Ord`, `PartialOrd`, `Display` and `FromStr` | It adds `Copy`, `Eq` and `Hash` only, and each model adds `PartialEq` | The request writes an enum through serde, so it needs no `Display`. `PartialEq` lets a test compare two values |

## Not for a default generator

- Pagination streams, hooks and telemetry, and retries.
- The builder interface, and validation in types.
- Extra conversions on each type (`From`, `Deref`, `TryFrom`).
- A default timeout.
- The other outputs of the tool (a CLI, mock helpers, `schemars`
  derives).
