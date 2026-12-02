# How to generate a Java SDK from an OpenAPI document

> Make a Java package with a record for each schema and a service class
> with a method for each operation.

`@skmtc/gen-java-jackson` writes the records for Jackson, and
`@skmtc/gen-java-http` writes the services on `java.net.http.HttpClient`.
At the end, the package compiles and one method calls your API. The
steps use the Petstore 3 document as `openapi.json`. The steps that are
the same for each language are on
[the SDK page of all languages](generate-an-sdk.md).

## What you need

- Java 17 or later, with `javac`.
- The Skmtc CLI and your OpenAPI document. See
  [Install the CLI](generate-an-sdk.md#install-the-cli).

## Get the Jackson libraries

The output needs these libraries, version 2.18 or later:

- `com.fasterxml.jackson.core:jackson-databind`, with its dependencies
  `jackson-core` and `jackson-annotations`;
- `com.fasterxml.jackson.datatype:jackson-datatype-jsr310`, of the same
  version, when the document has a `date-time` or a `date`. Petstore 3
  has a `date-time`.

The client finds each Jackson module on the class path. The steps on
this page use `javac` and put the jar files into `lib`. Download them
from Maven Central:

```bash
mkdir -p lib
maven=https://repo1.maven.org/maven2/com/fasterxml/jackson
for jar in core/jackson-databind core/jackson-core core/jackson-annotations datatype/jackson-datatype-jsr310; do
  name=${jar#*/}
  curl -fsSL "$maven/$jar/2.18.6/$name-2.18.6.jar" -o "lib/$name-2.18.6.jar"
done
```

With Gradle or Maven, add `jackson-databind` and
`jackson-datatype-jsr310` to the dependencies of your build in place of
the jar files.

## Create the Skmtc project and install the generators

The folder of the generated files is a Java package. Its name is the
folders below `java`: `./src/main/java/com/acme/petstore` gives the
package `com.acme.petstore`.

```bash
mkdir -p src/main/java/com/acme/petstore
skmtc init petstore ./src/main/java/com/acme/petstore --json
skmtc install @skmtc/gen-java-jackson @skmtc/gen-java-http petstore --json
```

The `installed` list of the last command has the two generators. For
what the commands do, see
[Create the Skmtc project](generate-an-sdk.md#create-the-skmtc-project)
and [Install the two generators](generate-an-sdk.md#install-the-two-generators).

## Set the settings

Edit `.skmtc/petstore/.settings/skmtc.config.json`:

```json
{
  "settings": {
    "basePath": "./src/main/java/com/acme/petstore",
    "generatedSuffix": ""
  }
}
```

- `basePath` is the folder of the package.
- `generatedSuffix` is `""` because the file of a public Java type has
  the name of the type. With the default suffix the file is
  `Pet.generated.java`, and `javac` refuses it.
- Optional: set `formatter` to your formatter, such as
  `google-java-format`. The generators do not wrap long lines.

## Add the client files

Three files hold the client: `ApiClient` with its builder, `ApiRequest`
and `ApiException`. Download them into the folder of the package:

```bash
for file in ApiClient ApiException ApiRequest; do
  curl -fsSL "https://jsr.io/@skmtc/gen-java-http/0.1.0/base-files/$file.java" \
    -o "src/main/java/com/acme/petstore/$file.java"
done
```

Replace `0.1.0` with the version in `.skmtc/petstore/deno.json`. In each
of the three files, change the line `package api;` to
`package com.acme.petstore;`.

## Generate

```bash
skmtc generate petstore ./openapi.json --save --json
```

`errors` is `[]`. The run writes these files into the folder of the
package:

- a record for each schema, such as `Pet.java`;
- a service for each tag, such as `PetService.java`;
- `Api.java`, which gives each service.

## Make one call

Make the folder of another package:

```bash
mkdir -p src/main/java/com/acme/app
```

Write the class `src/main/java/com/acme/app/Main.java`:

```java
package com.acme.app;

import com.acme.petstore.Api;
import com.acme.petstore.ApiClient;
import com.acme.petstore.Pet;

public class Main {
  public static void main(String[] args) throws Exception {
    ApiClient client = ApiClient.builder()
        .baseUrl("https://api.example.com/api/v3")
        .build();
    Api api = new Api(client);

    Pet pet = api.pet().getApiPetPetId(7L);
    System.out.println(pet);
  }
}
```

Replace `https://api.example.com/api/v3` with the URL of your API. For
Petstore 3, the URL ends with `/api/v3`, the path of the `servers` URL of
the document. Each tag is a service (`api.pet()`). The name of a method
comes from its HTTP method and its path: `GET /pet/{petId}` gives
`getApiPetPetId`.

Compile the package and the class into `build`:

```bash
javac --release 17 -cp "lib/*" -d build $(find src/main/java -name "*.java")
```

The command shows no error. Then run the class:

```bash
java -cp "build:lib/*" com.acme.app.Main
```

The output is the pet, such as:

```text
Pet[id=7, name=doggie, category=Category[id=1, name=Dogs], photoUrls=[https://example.com/dog.png], tags=[], status=AVAILABLE]
```

A status outside 200 to 299 throws an `ApiException`. See the
[errors of gen-java-http](https://jsr.io/@skmtc/gen-java-http#errors).

## If two models have one name

See [Fix a name clash](generate-an-sdk.md#fix-a-name-clash). In a clone
of `@skmtc/gen-java-jackson`, `src/base.ts` has the names.

## Limits

- [Limits of the SDK generator](https://jsr.io/@skmtc/gen-java-http#limits),
  such as the operations that get no method
- [Limits of the model generator](https://jsr.io/@skmtc/gen-java-jackson#limits)
- [The client](https://jsr.io/@skmtc/gen-java-http#the-client): a
  timeout, a token and the headers of each request
- [Set up a project](https://jsr.io/@skmtc/gen-java-jackson#set-up-a-project)
  for the settings of your own `ObjectMapper`
