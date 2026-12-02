# How to generate a Scala SDK from an OpenAPI document

> Make a Scala 3 package with a case class and its circe codecs for each
> schema, and a service with a method for each operation.

`@skmtc/gen-scala-circe` writes the models, and `@skmtc/gen-scala-sttp`
writes the services on sttp client 4. A method gives an sttp request and
sends nothing, so the SDK works with each sttp backend. At the end, the
package compiles and one method calls your API. The steps use the
Petstore 3 document as `openapi.json`. The steps that are the same for
each language are on [the SDK page of all languages](generate-an-sdk.md).

## What you need

- Scala 3.3 or later, with Scala CLI or sbt. The steps use Scala CLI.
- The Skmtc CLI. See [Install the CLI](generate-an-sdk.md#install-the-cli).
- Your OpenAPI document. See
  [Get the OpenAPI document](generate-an-sdk.md#get-the-openapi-document).

## Create the Scala project

```bash
mkdir -p src/main/scala/com/acme/petstore src/main/scala/com/acme/app
```

Write `project.scala` in the root folder:

```scala
//> using scala 3.3
//> using dep com.softwaremill.sttp.client4::core:4.0.27
//> using dep io.circe::circe-core:0.14.17
//> using dep io.circe::circe-parser:0.14.17
```

sttp client 4.0.27 is the newest release that Scala 3.3 can read. With
sbt, add the same three libraries to `libraryDependencies`.

## Create the Skmtc project and install the generators

The folder of the generated files is a Scala package. Its name is the
folders below `scala`: `./src/main/scala/com/acme/petstore` gives
`package com.acme.petstore`.

```bash
skmtc init petstore ./src/main/scala/com/acme/petstore --json
skmtc install @skmtc/gen-scala-circe @skmtc/gen-scala-sttp petstore --json
```

The `installed` list of the second command has the two generators. For
what the two commands do, see
[Create the Skmtc project](generate-an-sdk.md#create-the-skmtc-project).

## Set the settings

The settings that `skmtc init` writes are enough:

```json
{
  "settings": {
    "basePath": "./src/main/scala/com/acme/petstore"
  }
}
```

- `basePath` is the folder of the package.
- Keep the default `generatedSuffix`. Scala does not use the name of a
  file, so `Pet.generated.scala` compiles.
- Optional: set `formatter` to `"scalafmt"`. The generators do not wrap
  long lines.

## Add the client file

`Client.scala` holds `Client`, `ApiRequest` and `ApiError`. Download it
into the folder of the package:

```bash
curl -fsSL https://jsr.io/@skmtc/gen-scala-sttp/0.1.0/base-files/Client.scala \
  -o src/main/scala/com/acme/petstore/Client.scala
```

Replace `0.1.0` with the version in `.skmtc/petstore/deno.json`. In the
file, change the line `package api` to `package com.acme.petstore`.

## Generate

```bash
skmtc generate petstore ./openapi.json --save --json
```

`errors` is `[]`. The run writes these files into the folder of the
package:

- a model for each schema, such as `Pet.generated.scala`;
- a service for each tag, such as `PetService.generated.scala`;
- `Services.generated.scala`, which gives each service as a member of
  `Client`.

## Compile the package

```bash
scala-cli compile .
```

The command ends with no error.

## Make one call

Write `src/main/scala/com/acme/app/GetPet.scala`:

```scala
package com.acme.app

import com.acme.petstore.Client
import sttp.client4.*

@main def getPet(): Unit =
  val client = Client(uri"https://api.example.com/api/v3", Nil)
  val backend = DefaultSyncBackend()

  val pet = client.pet.getApiPetPetId(7).send(backend).body
  println(pet)
```

Replace `https://api.example.com/api/v3` with the URL of your API. For
Petstore 3, the URL ends with `/api/v3`, the path of the `servers` URL of
the document. The second argument of `Client` is the list of headers of
each request, such as a token. Each tag is a service (`client.pet`). The
name of a method comes from its HTTP method and its path:
`GET /pet/{petId}` gives `getApiPetPetId`.

```bash
scala-cli run .
```

The output is the pet in a `Right`, such as:

```text
Right(Pet(doggie,List(https://example.com/dog.png),Some(7),Some(Category(Some(1),Some(Dogs))),Some(List()),Some(Available)))
```

A status outside 200 to 299 gives a `Left` with an `ApiError`. See the
[errors of gen-scala-sttp](https://jsr.io/@skmtc/gen-scala-sttp#errors).

## If two models have one name

The second model gets a number, such as `PetTag2`. `parseIssues` has a
`DUPLICATE_NAME` warning. To choose the names, see
[Fix a name clash](generate-an-sdk.md#fix-a-name-clash). In a clone of
`@skmtc/gen-scala-circe`, `src/base.ts` has the names.

## Limits

- [Limits of the SDK generator](https://jsr.io/@skmtc/gen-scala-sttp#limits),
  such as the operations that get no method
- [Limits of the model generator](https://jsr.io/@skmtc/gen-scala-circe#limits)
- [The client](https://jsr.io/@skmtc/gen-scala-sttp#the-client): headers,
  and a timeout for one call
