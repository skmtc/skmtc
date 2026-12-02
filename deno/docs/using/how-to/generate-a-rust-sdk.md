# How to generate a Rust SDK from an OpenAPI document

> Make a Rust crate with a serde type for each schema and an async
> method of one `Client` for each operation.

`@skmtc/gen-rust-serde` writes the types, and `@skmtc/gen-rust-reqwest`
writes the methods on reqwest. At the end, the crate compiles and one
method calls your API. The steps use the Petstore 3 document as
`openapi.json`. The steps that are the same for each language are on
[the SDK page of all languages](generate-an-sdk.md).

## What you need

- Rust with Cargo. The output targets the 2021 edition of Rust or later.
- The Skmtc CLI. See [Install the CLI](generate-an-sdk.md#install-the-cli).
- Your OpenAPI document. See
  [Get the OpenAPI document](generate-an-sdk.md#get-the-openapi-document).

## Create the crate

A library crate holds the SDK. The generated files go into its module
`api`.

```bash
cargo new --lib petstore
cd petstore
cargo add reqwest@0.12 serde --features serde/derive
cargo add serde_json
mkdir src/api
```

Replace the content of `src/lib.rs` with one line:

```rust
pub mod api;
```

`Cargo.toml` now lists `reqwest`, `serde` and `serde_json`.

## Create the Skmtc project and install the generators

```bash
skmtc init petstore ./src/api --json
skmtc install @skmtc/gen-rust-serde @skmtc/gen-rust-reqwest petstore --json
```

The `installed` list of the second command has the two generators. For
what the two commands do, see
[Create the Skmtc project](generate-an-sdk.md#create-the-skmtc-project).

## Set the settings

Edit `.skmtc/petstore/.settings/skmtc.config.json`:

```json
{
  "settings": {
    "basePath": "./src/api",
    "generatedSuffix": "",
    "formatter": "rustfmt --edition 2021"
  }
}
```

- `basePath` is the folder of the module `api`, which `lib.rs` declares.
- `generatedSuffix` is `""` because Rust looks for the module `order` in
  `order.rs`. With the default suffix the crate compiles too, and each
  `mod.rs` line has a `#[path]` attribute.
- `formatter` runs `rustfmt`, because the generators do not wrap long
  lines.

## Add the client file

`client.rs` holds `Client`, `Error`, `Result` and the request that each
method builds. Put it into `src/api` first. If the file is
not there, `rustfmt` cannot find the module `client`, and the CLI writes
the files without a format.

```bash
curl -fsSL https://jsr.io/@skmtc/gen-rust-reqwest/0.1.0/base-files/client.rs -o src/api/client.rs
```

Replace `0.1.0` with the version in `.skmtc/petstore/deno.json`. The
first line of the file is `//! The client of the API: the part of the
SDK that is the same for every`.

## Generate

```bash
skmtc generate petstore ./openapi.json --save --json
```

`errors` is `[]`. The run writes these files into `src/api`:

- `mod.rs`, which declares `client`, `operations` and `types`;
- `operations.rs`, with the methods of `Client`;
- `types/mod.rs`, and one file for each model, such as `types/pet.rs`.

## Compile the crate

```bash
cargo build
```

The build ends with `Finished`.

## Make one call

The methods are async. Add a runtime for the example:

```bash
cargo add --dev tokio --features macros,rt-multi-thread
```

Write `examples/get_pet.rs`:

```rust
use petstore::api::Client;

#[tokio::main]
async fn main() -> Result<(), petstore::api::Error> {
    let client = Client::new("https://api.example.com/api/v3");

    let pet = client.get_api_pet_pet_id(7).await?;
    println!("{pet:?}");

    Ok(())
}
```

Replace `https://api.example.com/api/v3` with the URL of your API. For
Petstore 3, the URL ends with `/api/v3`, the path of the `servers` URL of
the document. The name of a method comes from its HTTP method and its
path: `GET /pet/{petId}` gives `get_api_pet_pet_id`.

```bash
cargo run --example get_pet
```

The output is the pet, such as:

```text
Pet { id: Some(7), name: "doggie", category: Some(Category { id: Some(1), name: Some("Dogs") }), photo_urls: ["https://example.com/dog.png"], tags: Some([]), status: Some(Available) }
```

A status outside 200 to 299 gives `Error::ErrorResponse`. For each
variant of `Error`, see the
[errors of gen-rust-reqwest](https://jsr.io/@skmtc/gen-rust-reqwest#errors).

## If two models have one name

The second model gets a number, such as `PetTag2`, in the file of the
first model. `parseIssues` has a `DUPLICATE_NAME` warning. To choose the
names, see [Fix a name clash](generate-an-sdk.md#fix-a-name-clash). In a
clone of `@skmtc/gen-rust-serde`, `src/base.ts` has the names of the
types, the fields and the variants.

## Limits

- [Limits of the SDK generator](https://jsr.io/@skmtc/gen-rust-reqwest#limits),
  such as the operations that get no method
- [Limits of the model generator](https://jsr.io/@skmtc/gen-rust-serde#limits),
  such as unions and string formats
- [The client](https://jsr.io/@skmtc/gen-rust-reqwest#the-client): a
  timeout, a proxy and the `Authorization` header
- [What the model generator writes](https://jsr.io/@skmtc/gen-rust-serde#what-it-writes)
  for each kind of schema
