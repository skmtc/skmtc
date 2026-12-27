# How to generate an SDK from an OpenAPI document

> Make a client SDK in a language other than TypeScript with the Skmtc
> CLI. This page holds the steps that are the same for each language,
> and links the page of each language.

Each language has two generators. The model generator writes a type for
each schema of the document. The SDK generator writes a client method
for each operation, and inserts the types of the model generator. A
hand-written file of the SDK generator holds the client: the code that
sends a request and reads the response.

## Pick your language

| Language | How-to | Model generator | SDK generator |
|---|---|---|---|
| Rust | [Generate a Rust SDK](generate-a-rust-sdk.md) | `@skmtc/gen-rust-serde` | `@skmtc/gen-rust-reqwest` |
| Java | [Generate a Java SDK](generate-a-java-sdk.md) | `@skmtc/gen-java-jackson` | `@skmtc/gen-java-http` |
| C# | [Generate a C# SDK](generate-a-csharp-sdk.md) | `@skmtc/gen-csharp-stj` | `@skmtc/gen-csharp-http` |
| PHP | [Generate a PHP SDK](generate-a-php-sdk.md) | `@skmtc/gen-php-dto` | `@skmtc/gen-php-guzzle` |
| Swift | [Generate a Swift SDK](generate-a-swift-sdk.md) | `@skmtc/gen-swift-codable` | `@skmtc/gen-swift-urlsession` |
| Scala | [Generate a Scala SDK](generate-a-scala-sdk.md) | `@skmtc/gen-scala-circe` | `@skmtc/gen-scala-sttp` |
| Erlang | [Generate an Erlang SDK](generate-an-erlang-sdk.md) | `@skmtc/gen-erlang-json` | `@skmtc/gen-erlang-httpc` |
| Ruby | [Generate a Ruby SDK](generate-a-ruby-sdk.md) | `@skmtc/gen-ruby-data` | `@skmtc/gen-ruby-faraday` |

For the library and the minimum version of each generator, see
[Languages and generators](../../reference/languages.md). That page also
lists the languages that have generators but no page here.

## Install the CLI

On macOS and Linux:

```bash
curl -fsSL https://skmtc.dev/install | sh
```

On Windows, in PowerShell:

```powershell
irm https://skmtc.dev/install.ps1 | iex
```

Run the install again to get the newest version. Then run
`skmtc --version`: the command prints the version of the CLI.

## Get the OpenAPI document

Use your OpenAPI document, as a file or as a URL. The pages of each
language use the Petstore 3 document as `openapi.json`:

```bash
curl -fsSL https://petstore3.swagger.io/api/v3/openapi.json -o openapi.json
```

## Create the Skmtc project

Run `skmtc init` in the root folder of your project. The second argument
is `basePath`: the folder that gets the generated files. The page of
each language gives the folder, because a folder is a package, a
namespace or a module in most languages.

```bash
skmtc init petstore ./src/api --json
```

The command writes `.skmtc/petstore/.settings/skmtc.config.json`, with
`basePath` in it. For each setting of that file, see the
[settings reference](../../reference/settings/client-json-schema.md).

## Install the two generators

Name the model generator and the SDK generator of your language in one
`skmtc install` command. `skmtc install` reads a generator from JSR, so
it works only for a generator with the status "released" in
[Languages and generators](../../reference/languages.md). For example,
for Rust:

```bash
skmtc install @skmtc/gen-rust-serde @skmtc/gen-rust-reqwest petstore --json
```

The SDK generator needs its model generator. When you name only the SDK
generator, `install` adds the model generator to `settings.skip`. The
model generator then writes only the types that a method uses. When you
name the two generators, `skip` stays empty, and each schema gets a
type.

To check the install, run `skmtc list petstore --json`. The
`generators` list has the two generators. For more about the command,
see [How to install a generator](install-a-generator.md).

## Get a base file from JSR

A generator does not write the code that is the same for each document,
such as the client. That code is in the `base-files` folder of the
generator. Each SDK generator has base files. In Swift and Ruby, the
model generator has base files too. You copy each file into your
project once, and you change it as your project needs, for example to
add retries.

The URL of a base file has the version of the generator. Find the
version in `.skmtc/petstore/deno.json`, after the name of the generator
and `@`. For example, for Rust, find `jsr:@skmtc/gen-rust-reqwest@`.
Then download the file:

```bash
curl -fsSL https://jsr.io/@skmtc/gen-rust-reqwest/0.1.0/base-files/client.rs -o src/api/client.rs
```

The page of each language gives the files, their folder, and the line
to change in them: a package, a namespace or a module.

## Set `generatedSuffix` and format the files

One setting of `skmtc.config.json` depends on the language.
`settings.generatedSuffix` is `".generated"` when you do not set it.
The engine puts it in the name of each generated file:
`Order.generated.java`. In some languages, the name of a file must be
the name of its type or of its module. For those languages, set it
to `""`. The page of each language says if this is necessary.

The generators do not wrap long lines. For TypeScript, Go and Python, list
the formatter in
[`settings.format`](../../reference/settings/client-json-schema.md#settingsformat-optional),
and `skmtc generate` writes formatted files. See
[How to format generated files](format-generated-files.md).

For the other languages, run the formatter of your language after
`skmtc generate`. Each run writes a generated file again when it differs
from the render. Thus the next run replaces a formatted file with an
unformatted file. Run the formatter after each `skmtc generate`.

## Generate the SDK

```bash
skmtc generate petstore ./openapi.json --save --json
```

`--save` writes the document into `skmtc.config.json` as `source`. The
next run is then `skmtc generate petstore --json`. A run that fails does
not save the document.

Read the result:

- `errors` is `[]` when each generator wrote its files.
- `files` lists the files that the run wrote.
- `parseIssues` has warnings about the document. For Petstore 3, each
  `xml` property gives an `UNEXPECTED_PROPERTY` warning. The generators
  do not read `xml`, and the warning has no effect on the output.

## The URL of the API and the method names

The client gets the URL of your API when you make it. The generators do
not read `servers` from the document. Give the full URL, with its path.
For Petstore 3, the URL is `https://petstore3.swagger.io/api/v3`. In C#
and PHP, put a slash at the end of the URL.

The name of a method has three parts: the HTTP method, the word `api`,
and the path of the operation. The word `api` is always there, and it
does not come from the URL. `GET /pet/{petId}` gives
`get_api_pet_pet_id` in Rust and `getApiPetPetId` in Java. Each
language writes the name in its own case.

## Fix a name clash

Two schemas can give one name. For example, `pet_tag` and `PetTag` both
give `PetTag`. The second model gets a number (`PetTag2`), and
`parseIssues` has a warning of the type `DUPLICATE_NAME`. The run does
not fail, except in Erlang: see
[the Erlang page](generate-an-erlang-sdk.md#if-two-models-have-one-name).
The warning of a Rust run starts with this text:

```text
'@skmtc/gen-rust-serde|PetTag|main' and '@skmtc/gen-rust-serde|pet_tag|main' both have the name 'PetTag' in '@/types', so '@skmtc/gen-rust-serde|PetTag|main' has the name 'PetTag2'.
```

To choose the names, do one of these steps:

- Change the name of a schema in the document, or with an overlay. See
  [How to apply overlays](apply-overlays.md).
- Clone the model generator, for example
  `skmtc clone petstore -g @skmtc/gen-rust-serde`. Then change
  `toIdentifierName` in `src/base.ts` of the clone. See the `customize`
  topic of `skmtc guide`.

To make the run fail on a name clash, set
`settings.generate.deduplicate` to `"none"`.

Two operations can also give one method name, for example `/orders`
and `/orders/`. This fails the run with `Registered definition
mismatch`. The "Limits" section of each SDK generator README says which
paths give one name.

## Related

- [Languages and generators](../../reference/languages.md)
- [How to debug a generation that fails](debug-failing-generation.md)
- [How to update a schema and regenerate](update-a-schema.md)
