<!--
  Keep this page true:
  - `deno task verify-docs` reads it without the network. It checks the form of
    each status, and that each language section links the README of each
    package on JSR when it is released and on GitHub when it is not.
  - `deno task check-languages` compares each status with the latest version
    of the package on JSR and with the pull request that it links. Run it after a Publish
    run releases a `lang-*` or `gen-*` package for the first time, after a
    language pull request merges, and in each pull request that edits this
    page.
-->

# Languages and generators

> The output languages of the open source Skmtc packages, and the
> generators of each language. For each generator, the page gives its
> library and the release status.

A language package (`@skmtc/lang-<language>`) holds the rules of one
output language. A generator imports its language package, and writes
code for one library. To use a released generator, install it with
`skmtc install`. Then do the setup steps in the README of the generator.
For example, `@skmtc/gen-pydantic` needs `settings.generatedSuffix` set
to `""`. For how a language package works, see
[Languages](../concepts/languages.md).

The status of a package is one of four values:

| Status | Meaning |
|---|---|
| released | The package is on JSR. The link goes to its latest version. For a generator, `skmtc install` and `skmtc clone` can read it. |
| in review | The package is in an open pull request. It is not on JSR. |
| not released | The source is on the main branch of GitHub, and the package is not on JSR. |
| private | The `deno.json` of the package has `"private": true`. The package is never on JSR. |

## Language packages

| Language | Language package | Status |
|---|---|---|
| TypeScript | `@skmtc/lang-typescript` | [released](https://jsr.io/@skmtc/lang-typescript) |
| Python | `@skmtc/lang-python` | [released](https://jsr.io/@skmtc/lang-python) |
| Go | `@skmtc/lang-go` | [released](https://jsr.io/@skmtc/lang-go) |
| Java | `@skmtc/lang-java` | [released](https://jsr.io/@skmtc/lang-java) |
| Kotlin | `@skmtc/lang-kotlin` | [released](https://jsr.io/@skmtc/lang-kotlin) |
| Rust | `@skmtc/lang-rust` | [released](https://jsr.io/@skmtc/lang-rust) |
| C# | `@skmtc/lang-csharp` | [released](https://jsr.io/@skmtc/lang-csharp) |
| PHP | `@skmtc/lang-php` | [released](https://jsr.io/@skmtc/lang-php) |
| Swift | `@skmtc/lang-swift` | [released](https://jsr.io/@skmtc/lang-swift) |
| Scala | `@skmtc/lang-scala` | [released](https://jsr.io/@skmtc/lang-scala) |
| Erlang | `@skmtc/lang-erlang` | [released](https://jsr.io/@skmtc/lang-erlang) |
| Ruby | `@skmtc/lang-ruby` | [released](https://jsr.io/@skmtc/lang-ruby) |

## Generators

A model generator writes one definition for each schema. An operation
generator writes one definition for each operation that it supports.

| Language | Language package | Generator | Writes | Library and version | Status |
|---|---|---|---|---|---|
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-typescript` | a type for each schema | no library | [released](https://jsr.io/@skmtc/gen-typescript) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-zod` | a model for each schema | Zod 4 | [released](https://jsr.io/@skmtc/gen-zod) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-valibot` | a model for each schema | Valibot | [released](https://jsr.io/@skmtc/gen-valibot) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-arktype` | a model for each schema | ArkType | [released](https://jsr.io/@skmtc/gen-arktype) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-effect-schema` | a model for each schema | Effect 4 | [released](https://jsr.io/@skmtc/gen-effect-schema) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-effect-http` | a client function for each operation | Effect 4.1 | [released](https://jsr.io/@skmtc/gen-effect-http) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-tanstack-query-fetch-zod` | a query or mutation hook for each operation | TanStack Query, Zod | [released](https://jsr.io/@skmtc/gen-tanstack-query-fetch-zod) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-tanstack-query-supabase-zod` | a query or mutation hook for each operation | TanStack Query, Supabase, Zod | [released](https://jsr.io/@skmtc/gen-tanstack-query-supabase-zod) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-msw` | a mock handler for each operation | MSW | [released](https://jsr.io/@skmtc/gen-msw) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-express` | a route handler for each operation | Express, Valibot | [released](https://jsr.io/@skmtc/gen-express) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-hono` | a route for each operation | Hono, Zod 4 | [released](https://jsr.io/@skmtc/gen-hono) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-supabase-hono` | a route for each operation | Hono, Zod, Supabase Edge Functions | [released](https://jsr.io/@skmtc/gen-supabase-hono) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-shadcn-form` | a form for each POST, PUT or PATCH operation | React, shadcn/ui | [released](https://jsr.io/@skmtc/gen-shadcn-form) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-shadcn-select` | a select field for each GET operation | React, shadcn/ui | [released](https://jsr.io/@skmtc/gen-shadcn-select) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-shadcn-table` | a data table for each GET operation | React, shadcn/ui | [released](https://jsr.io/@skmtc/gen-shadcn-table) |
| Python | `@skmtc/lang-python` | `@skmtc/gen-pydantic` | a model for each schema | pydantic 2; Python 3.12 | [released](https://jsr.io/@skmtc/gen-pydantic) |
| Python | `@skmtc/lang-python` | `@skmtc/gen-typeddict` | a `TypedDict` for each schema | no library; Python 3.12 | [released](https://jsr.io/@skmtc/gen-typeddict) |
| Python | `@skmtc/lang-python` | `@skmtc/gen-httpx-pydantic` | a client method for each operation | httpx, pydantic 2; Python 3.12 | [released](https://jsr.io/@skmtc/gen-httpx-pydantic) |
| Go | `@skmtc/lang-go` | `@skmtc/gen-go-json` | a model for each schema | `encoding/json`; Go 1.24 | [released](https://jsr.io/@skmtc/gen-go-json) |
| Go | `@skmtc/lang-go` | `@skmtc/gen-go-http` | a client method for each operation | `net/http`; Go 1.24 | [released](https://jsr.io/@skmtc/gen-go-http) |
| Java | `@skmtc/lang-java` | `@skmtc/gen-java-jackson` | a record for each schema | jackson-databind 2.18; Java 17 | [released](https://jsr.io/@skmtc/gen-java-jackson) |
| Java | `@skmtc/lang-java` | `@skmtc/gen-java-http` | a client method for each operation | `java.net.http.HttpClient`, jackson-databind 2.18; Java 17 | not released |
| Kotlin | `@skmtc/lang-kotlin` | `@skmtc/gen-kotlin-jackson` | a model for each schema | Jackson | private |
| Kotlin | `@skmtc/lang-kotlin` | `@skmtc/gen-kotlin-spring` | a controller method for each operation | Spring Boot | private |
| Rust | `@skmtc/lang-rust` | `@skmtc/gen-rust-serde` | a model for each schema | serde, serde_json; Rust 2021 edition | in review [skmtc-generators#227](https://github.com/skmtc/skmtc-generators/pull/227) |
| Rust | `@skmtc/lang-rust` | `@skmtc/gen-rust-reqwest` | a client method for each operation | reqwest 0.12, serde 1; Rust 2021 edition | in review [skmtc-generators#227](https://github.com/skmtc/skmtc-generators/pull/227) |
| C# | `@skmtc/lang-csharp` | `@skmtc/gen-csharp-stj` | a model for each schema | `System.Text.Json`; C# 12, .NET 9 | in review [skmtc-generators#223](https://github.com/skmtc/skmtc-generators/pull/223) |
| C# | `@skmtc/lang-csharp` | `@skmtc/gen-csharp-http` | a client method for each operation | `System.Net.Http.HttpClient`; .NET 9 | in review [skmtc-generators#223](https://github.com/skmtc/skmtc-generators/pull/223) |
| PHP | `@skmtc/lang-php` | `@skmtc/gen-php-dto` | a class for each object schema | no library; PHP 8.2 | in review [skmtc-generators#229](https://github.com/skmtc/skmtc-generators/pull/229) |
| PHP | `@skmtc/lang-php` | `@skmtc/gen-php-guzzle` | a client method for each operation | Guzzle 7; PHP 8.2 | in review [skmtc-generators#229](https://github.com/skmtc/skmtc-generators/pull/229) |
| Swift | `@skmtc/lang-swift` | `@skmtc/gen-swift-codable` | a model for each schema | `Codable`, Foundation; Swift 5.9 | in review [skmtc-generators#230](https://github.com/skmtc/skmtc-generators/pull/230) |
| Swift | `@skmtc/lang-swift` | `@skmtc/gen-swift-urlsession` | a client method for each operation | `URLSession`, Foundation; Swift 5.9 | in review [skmtc-generators#230](https://github.com/skmtc/skmtc-generators/pull/230) |
| Scala | `@skmtc/lang-scala` | `@skmtc/gen-scala-circe` | a model for each schema | circe-core 0.14.17; Scala 3.3 | in review [skmtc-generators#231](https://github.com/skmtc/skmtc-generators/pull/231) |
| Scala | `@skmtc/lang-scala` | `@skmtc/gen-scala-sttp` | a client method for each operation | sttp client 4.0.27, circe 0.14.17; Scala 3.3 | in review [skmtc-generators#231](https://github.com/skmtc/skmtc-generators/pull/231) |
| Erlang | `@skmtc/lang-erlang` | `@skmtc/gen-erlang-json` | a module for each schema | `json` of OTP; Erlang/OTP 27 | in review [skmtc-generators#225](https://github.com/skmtc/skmtc-generators/pull/225) |
| Erlang | `@skmtc/lang-erlang` | `@skmtc/gen-erlang-httpc` | a client function for each operation | `httpc` of OTP; Erlang/OTP 27 | in review [skmtc-generators#225](https://github.com/skmtc/skmtc-generators/pull/225) |
| Ruby | `@skmtc/lang-ruby` | `@skmtc/gen-ruby-data` | a `Data` class for each object schema | no library; Ruby 3.2 | in review [skmtc-generators#226](https://github.com/skmtc/skmtc-generators/pull/226) |
| Ruby | `@skmtc/lang-ruby` | `@skmtc/gen-ruby-faraday` | a client method for each operation | Faraday 2; Ruby 3.2 | in review [skmtc-generators#226](https://github.com/skmtc/skmtc-generators/pull/226) |

A version after a library is the version that the README of the
generator gives for that library. A library without a version has no
version in that README. A version after a semicolon is the minimum
version of the language or its runtime.

## Packages of each language

Each section links the README of each package: on JSR for a released
package, and on GitHub for the other packages. A section also
links the agent skill of the language when the skill is on the main branch.

### TypeScript

- [`@skmtc/lang-typescript`](https://jsr.io/@skmtc/lang-typescript)
- [`@skmtc/gen-typescript`](https://jsr.io/@skmtc/gen-typescript),
  [`@skmtc/gen-zod`](https://jsr.io/@skmtc/gen-zod),
  [`@skmtc/gen-valibot`](https://jsr.io/@skmtc/gen-valibot),
  [`@skmtc/gen-arktype`](https://jsr.io/@skmtc/gen-arktype),
  [`@skmtc/gen-effect-schema`](https://jsr.io/@skmtc/gen-effect-schema),
  [`@skmtc/gen-effect-http`](https://jsr.io/@skmtc/gen-effect-http)
- [`@skmtc/gen-tanstack-query-fetch-zod`](https://jsr.io/@skmtc/gen-tanstack-query-fetch-zod),
  [`@skmtc/gen-tanstack-query-supabase-zod`](https://jsr.io/@skmtc/gen-tanstack-query-supabase-zod),
  [`@skmtc/gen-msw`](https://jsr.io/@skmtc/gen-msw)
- [`@skmtc/gen-express`](https://jsr.io/@skmtc/gen-express),
  [`@skmtc/gen-hono`](https://jsr.io/@skmtc/gen-hono),
  [`@skmtc/gen-supabase-hono`](https://jsr.io/@skmtc/gen-supabase-hono)
- [`@skmtc/gen-shadcn-form`](https://jsr.io/@skmtc/gen-shadcn-form),
  [`@skmtc/gen-shadcn-select`](https://jsr.io/@skmtc/gen-shadcn-select),
  [`@skmtc/gen-shadcn-table`](https://jsr.io/@skmtc/gen-shadcn-table)

The per-generator pages are in
[Stock generators](stock-generators/README.md).

### Python

- [`@skmtc/lang-python`](https://jsr.io/@skmtc/lang-python)
- [`@skmtc/gen-pydantic`](https://jsr.io/@skmtc/gen-pydantic),
  [`@skmtc/gen-typeddict`](https://jsr.io/@skmtc/gen-typeddict),
  [`@skmtc/gen-httpx-pydantic`](https://jsr.io/@skmtc/gen-httpx-pydantic)
- Skill: [`skmtc-lang-python`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-python/SKILL.md)

### Go

- [`@skmtc/lang-go`](https://jsr.io/@skmtc/lang-go)
- [`@skmtc/gen-go-json`](https://jsr.io/@skmtc/gen-go-json),
  [`@skmtc/gen-go-http`](https://jsr.io/@skmtc/gen-go-http)
- Skill: [`skmtc-lang-go`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-go/SKILL.md)

### Java

- [`@skmtc/lang-java`](https://jsr.io/@skmtc/lang-java)
- [`@skmtc/gen-java-jackson`](https://jsr.io/@skmtc/gen-java-jackson),
  [`@skmtc/gen-java-http`](https://github.com/skmtc/skmtc-generators/blob/main/gen-java-http/README.md)
- How-to: [a Java SDK](../using/how-to/generate-a-java-sdk.md)
- Skill: [`skmtc-lang-java`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-java/SKILL.md)

### Kotlin

- [`@skmtc/lang-kotlin`](https://jsr.io/@skmtc/lang-kotlin)
- [`@skmtc/gen-kotlin-jackson`](https://github.com/skmtc/skmtc-generators/blob/main/gen-kotlin-jackson/README.md),
  [`@skmtc/gen-kotlin-spring`](https://github.com/skmtc/skmtc-generators/blob/main/gen-kotlin-spring/README.md)
- Skill: [`skmtc-lang-kotlin`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-kotlin/SKILL.md)

### Rust

- [`@skmtc/lang-rust`](https://jsr.io/@skmtc/lang-rust)
- [`@skmtc/gen-rust-serde`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-rust/gen-rust-serde/README.md),
  [`@skmtc/gen-rust-reqwest`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-rust/gen-rust-reqwest/README.md)
- Skill: [`skmtc-lang-rust`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-rust/SKILL.md)
- How-to: [a Rust SDK](../using/how-to/generate-a-rust-sdk.md)

### C#

- [`@skmtc/lang-csharp`](https://jsr.io/@skmtc/lang-csharp)
- [`@skmtc/gen-csharp-stj`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-csharp/gen-csharp-stj/README.md),
  [`@skmtc/gen-csharp-http`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-csharp/gen-csharp-http/README.md)
- Skill: [`skmtc-lang-csharp`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-csharp/SKILL.md)
- How-to: [a C# SDK](../using/how-to/generate-a-csharp-sdk.md)

### PHP

- [`@skmtc/lang-php`](https://jsr.io/@skmtc/lang-php)
- [`@skmtc/gen-php-dto`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-php/gen-php-dto/README.md),
  [`@skmtc/gen-php-guzzle`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-php/gen-php-guzzle/README.md)
- Skill: [`skmtc-lang-php`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-php/SKILL.md)
- How-to: [a PHP SDK](../using/how-to/generate-a-php-sdk.md)

### Swift

- [`@skmtc/lang-swift`](https://jsr.io/@skmtc/lang-swift)
- [`@skmtc/gen-swift-codable`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-swift/gen-swift-codable/README.md),
  [`@skmtc/gen-swift-urlsession`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-swift/gen-swift-urlsession/README.md)
- Skill: [`skmtc-lang-swift`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-swift/SKILL.md)
- How-to: [a Swift SDK](../using/how-to/generate-a-swift-sdk.md)

### Scala

- [`@skmtc/lang-scala`](https://jsr.io/@skmtc/lang-scala)
- [`@skmtc/gen-scala-circe`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-scala/gen-scala-circe/README.md),
  [`@skmtc/gen-scala-sttp`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-scala/gen-scala-sttp/README.md)
- Skill: [`skmtc-lang-scala`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-scala/SKILL.md)
- How-to: [a Scala SDK](../using/how-to/generate-a-scala-sdk.md)

### Erlang

- [`@skmtc/lang-erlang`](https://jsr.io/@skmtc/lang-erlang)
- [`@skmtc/gen-erlang-json`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-erlang/gen-erlang-json/README.md),
  [`@skmtc/gen-erlang-httpc`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-erlang/gen-erlang-httpc/README.md)
- Skill: [`skmtc-lang-erlang`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-erlang/SKILL.md)
- How-to: [an Erlang SDK](../using/how-to/generate-an-erlang-sdk.md)

### Ruby

- [`@skmtc/lang-ruby`](https://jsr.io/@skmtc/lang-ruby)
- [`@skmtc/gen-ruby-data`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-ruby/gen-ruby-data/README.md),
  [`@skmtc/gen-ruby-faraday`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-ruby/gen-ruby-faraday/README.md)
- Skill: [`skmtc-lang-ruby`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-ruby/SKILL.md)
- How-to: [a Ruby SDK](../using/how-to/generate-a-ruby-sdk.md)

## Packages not in the tables

These `@skmtc/gen-*` packages write no code for an application:

- `@skmtc/gen-md-docs` writes Markdown documentation for each operation.
  It is on JSR.
- `@skmtc/gen-md-types` writes the Markdown of each schema for the pages
  of `@skmtc/gen-md-docs`. It is on JSR.
- `@skmtc/gen-fetch-example` is the example generator of the docs about
  how to write a generator. It is on JSR.
- `@skmtc/gen-ts-webhook` writes a handler type for each webhook. It is
  the worked example of [Webhook generators](api/webhook-generators.md).
  Its source is in `deno/gen-ts-webhook` of the skmtc repository, and it
  is not on JSR.
- `@skmtc/gen-tanstack-query-zod` is an earlier package on JSR. It is
  not in the skmtc-generators repository.
