<!--
  Keep this page true:
  - `deno task verify-docs` reads it without the network. It checks the form of
    each status, and that each language section links the README of each
    package on JSR when it is released and on GitHub when it is not.
  - `deno task check-languages` compares each status with the JSR scope
    listing. Run it after a Publish run releases a `lang-*` or `gen-*`
    package, and in each pull request that edits this page.
-->

# Languages and generators

> The output languages of the open source Skmtc packages, and the
> generators of each language. For each generator, the page gives its
> library and the release status.

A language package (`@skmtc/lang-<language>`) holds the rules of one
output language. A generator imports its language package, and writes
code for one library. You install a released generator with
`skmtc install`. For how a language package works, see
[Languages](../concepts/languages.md).

The status of a package is one of three values:

| Status | Meaning |
|---|---|
| released | The version is on JSR. `skmtc install` and `skmtc clone` can read it. |
| in review | The package is in an open pull request. It is not on JSR. |
| not released | The source is on GitHub, and the package is not on JSR. |

## Language packages

| Language | Language package | Status |
|---|---|---|
| TypeScript | `@skmtc/lang-typescript` | released [0.19.8](https://jsr.io/@skmtc/lang-typescript@0.19.8) |
| Python | `@skmtc/lang-python` | released [0.1.8](https://jsr.io/@skmtc/lang-python@0.1.8) |
| Go | `@skmtc/lang-go` | released [0.2.7](https://jsr.io/@skmtc/lang-go@0.2.7) |
| Java | `@skmtc/lang-java` | released [0.1.0](https://jsr.io/@skmtc/lang-java@0.1.0) |
| Kotlin | `@skmtc/lang-kotlin` | released [0.13.7](https://jsr.io/@skmtc/lang-kotlin@0.13.7) |
| Rust | `@skmtc/lang-rust` | in review [skmtc#594](https://github.com/skmtc/skmtc/pull/594) |
| C# | `@skmtc/lang-csharp` | in review [skmtc#592](https://github.com/skmtc/skmtc/pull/592) |
| PHP | `@skmtc/lang-php` | in review [skmtc#598](https://github.com/skmtc/skmtc/pull/598) |
| Swift | `@skmtc/lang-swift` | in review [skmtc#599](https://github.com/skmtc/skmtc/pull/599) |
| Scala | `@skmtc/lang-scala` | in review [skmtc#600](https://github.com/skmtc/skmtc/pull/600) |
| Erlang | `@skmtc/lang-erlang` | in review [skmtc#593](https://github.com/skmtc/skmtc/pull/593) |
| Ruby | `@skmtc/lang-ruby` | in review [skmtc#596](https://github.com/skmtc/skmtc/pull/596) |

## Generators

A model generator writes one definition for each schema. An operation
generator writes one definition for each operation that it supports.

| Language | Language package | Generator | Writes | Library and minimum version | Status |
|---|---|---|---|---|---|
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-typescript` | a type for each schema | no library | released [0.2.43](https://jsr.io/@skmtc/gen-typescript@0.2.43) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-zod` | a model for each schema | Zod 4 | released [0.6.16](https://jsr.io/@skmtc/gen-zod@0.6.16) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-valibot` | a model for each schema | Valibot | released [0.3.16](https://jsr.io/@skmtc/gen-valibot@0.3.16) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-arktype` | a model for each schema | ArkType | released [0.3.13](https://jsr.io/@skmtc/gen-arktype@0.3.13) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-effect-schema` | a model for each schema | Effect 4 | released [0.2.16](https://jsr.io/@skmtc/gen-effect-schema@0.2.16) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-effect-http` | a client function for each operation | Effect 4.1 | released [0.1.36](https://jsr.io/@skmtc/gen-effect-http@0.1.36) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-tanstack-query-fetch-zod` | a query hook for each operation | TanStack Query, Zod | released [0.2.49](https://jsr.io/@skmtc/gen-tanstack-query-fetch-zod@0.2.49) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-tanstack-query-supabase-zod` | a query hook for each operation | TanStack Query, Supabase, Zod | released [0.2.49](https://jsr.io/@skmtc/gen-tanstack-query-supabase-zod@0.2.49) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-msw` | a mock handler for each operation | MSW | released [0.2.43](https://jsr.io/@skmtc/gen-msw@0.2.43) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-express` | a route handler for each operation | Express, Valibot | released [0.2.45](https://jsr.io/@skmtc/gen-express@0.2.45) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-hono` | a route for each operation | Hono, Zod | released [0.1.3](https://jsr.io/@skmtc/gen-hono@0.1.3) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-supabase-hono` | a route for each operation | Hono, Zod, Supabase Edge Functions | released [0.2.48](https://jsr.io/@skmtc/gen-supabase-hono@0.2.48) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-shadcn-form` | a form for each POST, PUT or PATCH operation | React, shadcn/ui | released [0.3.47](https://jsr.io/@skmtc/gen-shadcn-form@0.3.47) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-shadcn-select` | a select field for each GET operation | React, shadcn/ui | released [0.3.47](https://jsr.io/@skmtc/gen-shadcn-select@0.3.47) |
| TypeScript | `@skmtc/lang-typescript` | `@skmtc/gen-shadcn-table` | a data table for each GET operation | React, shadcn/ui | released [0.3.47](https://jsr.io/@skmtc/gen-shadcn-table@0.3.47) |
| Python | `@skmtc/lang-python` | `@skmtc/gen-pydantic` | a model for each schema | pydantic 2; Python 3.12 | released [0.4.3](https://jsr.io/@skmtc/gen-pydantic@0.4.3) |
| Python | `@skmtc/lang-python` | `@skmtc/gen-typeddict` | a `TypedDict` for each schema | no library; Python 3.12 | released [0.2.3](https://jsr.io/@skmtc/gen-typeddict@0.2.3) |
| Python | `@skmtc/lang-python` | `@skmtc/gen-httpx-pydantic` | a client method for each operation | httpx, pydantic 2; Python 3.12 | released [0.5.3](https://jsr.io/@skmtc/gen-httpx-pydantic@0.5.3) |
| Go | `@skmtc/lang-go` | `@skmtc/gen-go-json` | a model for each schema | `encoding/json`; Go 1.24 | released [0.1.3](https://jsr.io/@skmtc/gen-go-json@0.1.3) |
| Go | `@skmtc/lang-go` | `@skmtc/gen-go-http` | a client method for each operation | `net/http`; Go 1.24 | released [0.1.3](https://jsr.io/@skmtc/gen-go-http@0.1.3) |
| Java | `@skmtc/lang-java` | `@skmtc/gen-java-jackson` | a record for each schema | jackson-databind 2.18; Java 17 | released [0.1.0](https://jsr.io/@skmtc/gen-java-jackson@0.1.0) |
| Java | `@skmtc/lang-java` | `@skmtc/gen-java-http` | a client method for each operation | `java.net.http.HttpClient`, jackson-databind 2.18; Java 17 | not released |
| Kotlin | `@skmtc/lang-kotlin` | `@skmtc/gen-kotlin-jackson` | a model for each schema | Jackson | not released |
| Kotlin | `@skmtc/lang-kotlin` | `@skmtc/gen-kotlin-spring` | a controller method for each operation | Spring Boot | not released |
| Rust | `@skmtc/lang-rust` | `@skmtc/gen-rust-serde` | a model for each schema | serde, serde_json; Rust 2021 edition | in review [skmtc-generators#227](https://github.com/skmtc/skmtc-generators/pull/227) |
| Rust | `@skmtc/lang-rust` | `@skmtc/gen-rust-reqwest` | a client method for each operation | reqwest, serde; Rust 2021 edition | in review [skmtc-generators#227](https://github.com/skmtc/skmtc-generators/pull/227) |
| C# | `@skmtc/lang-csharp` | `@skmtc/gen-csharp-stj` | a model for each schema | `System.Text.Json`; C# 12, .NET 9 | in review [skmtc-generators#223](https://github.com/skmtc/skmtc-generators/pull/223) |
| C# | `@skmtc/lang-csharp` | `@skmtc/gen-csharp-http` | a client method for each operation | `System.Net.Http.HttpClient`; .NET 9 | in review [skmtc-generators#223](https://github.com/skmtc/skmtc-generators/pull/223) |
| PHP | `@skmtc/lang-php` | `@skmtc/gen-php-dto` | a class for each object schema | no library; PHP 8.2 | in review [skmtc-generators#229](https://github.com/skmtc/skmtc-generators/pull/229) |
| PHP | `@skmtc/lang-php` | `@skmtc/gen-php-guzzle` | a client method for each operation | Guzzle 7; PHP 8.2 | in review [skmtc-generators#229](https://github.com/skmtc/skmtc-generators/pull/229) |
| Swift | `@skmtc/lang-swift` | `@skmtc/gen-swift-codable` | a model for each schema | `Codable`, Foundation; Swift 5.9 | in review [skmtc-generators#230](https://github.com/skmtc/skmtc-generators/pull/230) |
| Swift | `@skmtc/lang-swift` | `@skmtc/gen-swift-urlsession` | a client method for each operation | `URLSession`, Foundation; Swift 5.9 | in review [skmtc-generators#230](https://github.com/skmtc/skmtc-generators/pull/230) |
| Scala | `@skmtc/lang-scala` | `@skmtc/gen-scala-circe` | a model for each schema | circe-core; Scala 3.3 | in review [skmtc-generators#231](https://github.com/skmtc/skmtc-generators/pull/231) |
| Scala | `@skmtc/lang-scala` | `@skmtc/gen-scala-sttp` | a client method for each operation | sttp client 4, circe; Scala 3.3 | in review [skmtc-generators#231](https://github.com/skmtc/skmtc-generators/pull/231) |
| Erlang | `@skmtc/lang-erlang` | `@skmtc/gen-erlang-json` | a module for each schema | `json` of OTP; Erlang/OTP 27 | in review [skmtc-generators#225](https://github.com/skmtc/skmtc-generators/pull/225) |
| Erlang | `@skmtc/lang-erlang` | `@skmtc/gen-erlang-httpc` | a client function for each operation | `httpc` of OTP; Erlang/OTP 27 | in review [skmtc-generators#225](https://github.com/skmtc/skmtc-generators/pull/225) |
| Ruby | `@skmtc/lang-ruby` | `@skmtc/gen-ruby-data` | a `Data` class for each object schema | no library; Ruby 3.2 | in review [skmtc-generators#226](https://github.com/skmtc/skmtc-generators/pull/226) |
| Ruby | `@skmtc/lang-ruby` | `@skmtc/gen-ruby-faraday` | a client method for each operation | Faraday 2; Ruby 3.2 | in review [skmtc-generators#226](https://github.com/skmtc/skmtc-generators/pull/226) |

A library without a version has no minimum version in the README of its
generator. A version after a semicolon is the minimum version of the
language or its runtime.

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
- Skill: [`skmtc-lang-java`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-java/SKILL.md)

### Kotlin

- [`@skmtc/lang-kotlin`](https://jsr.io/@skmtc/lang-kotlin)
- [`@skmtc/gen-kotlin-jackson`](https://github.com/skmtc/skmtc-generators/blob/main/gen-kotlin-jackson/README.md),
  [`@skmtc/gen-kotlin-spring`](https://github.com/skmtc/skmtc-generators/blob/main/gen-kotlin-spring/README.md)
- Skill: [`skmtc-lang-kotlin`](https://github.com/skmtc/skmtc/blob/main/deno/docs/skills/skmtc-lang-kotlin/SKILL.md)

### Rust

- [`@skmtc/lang-rust`](https://github.com/skmtc/skmtc/blob/feat/lang8-rust/deno/lang-rust/README.md)
- [`@skmtc/gen-rust-serde`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-rust/gen-rust-serde/README.md),
  [`@skmtc/gen-rust-reqwest`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-rust/gen-rust-reqwest/README.md)

### C#

- [`@skmtc/lang-csharp`](https://github.com/skmtc/skmtc/blob/feat/lang8-csharp/deno/lang-csharp/README.md)
- [`@skmtc/gen-csharp-stj`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-csharp/gen-csharp-stj/README.md),
  [`@skmtc/gen-csharp-http`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-csharp/gen-csharp-http/README.md)

### PHP

- [`@skmtc/lang-php`](https://github.com/skmtc/skmtc/blob/feat/lang8-php/deno/lang-php/README.md)
- [`@skmtc/gen-php-dto`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-php/gen-php-dto/README.md),
  [`@skmtc/gen-php-guzzle`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-php/gen-php-guzzle/README.md)

### Swift

- [`@skmtc/lang-swift`](https://github.com/skmtc/skmtc/blob/feat/lang8-swift/deno/lang-swift/README.md)
- [`@skmtc/gen-swift-codable`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-swift/gen-swift-codable/README.md),
  [`@skmtc/gen-swift-urlsession`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-swift/gen-swift-urlsession/README.md)

### Scala

- [`@skmtc/lang-scala`](https://github.com/skmtc/skmtc/blob/feat/lang8-scala/deno/lang-scala/README.md)
- [`@skmtc/gen-scala-circe`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-scala/gen-scala-circe/README.md),
  [`@skmtc/gen-scala-sttp`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-scala/gen-scala-sttp/README.md)

### Erlang

- [`@skmtc/lang-erlang`](https://github.com/skmtc/skmtc/blob/feat/lang8-erlang/deno/lang-erlang/README.md)
- [`@skmtc/gen-erlang-json`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-erlang/gen-erlang-json/README.md),
  [`@skmtc/gen-erlang-httpc`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-erlang/gen-erlang-httpc/README.md)

### Ruby

- [`@skmtc/lang-ruby`](https://github.com/skmtc/skmtc/blob/feat/lang8-ruby/deno/lang-ruby/README.md)
- [`@skmtc/gen-ruby-data`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-ruby/gen-ruby-data/README.md),
  [`@skmtc/gen-ruby-faraday`](https://github.com/skmtc/skmtc-generators/blob/feat/lang8-ruby/gen-ruby-faraday/README.md)

## Packages not in the tables

These `@skmtc/gen-*` packages are on JSR, and they write no code for an
application:

- `@skmtc/gen-md-docs` writes Markdown documentation for each operation.
- `@skmtc/gen-md-types` writes the Markdown of each schema for the pages
  of `@skmtc/gen-md-docs`.
- `@skmtc/gen-fetch-example` is the example generator of the docs about how to write a generator.
- `@skmtc/gen-tanstack-query-zod` is an earlier package. It is not in the
  skmtc-generators repository.
