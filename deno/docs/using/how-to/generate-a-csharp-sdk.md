# How to generate a C# SDK from an OpenAPI document

> Make a C# project with a record for each schema and a service class
> with an async method for each operation.

`@skmtc/gen-csharp-stj` writes the records for `System.Text.Json`, and
`@skmtc/gen-csharp-http` writes the services on `HttpClient`. The output
needs no package outside .NET. At the end, the project builds and one
method calls your API. The steps use the Petstore 3 document as
`openapi.json`. The steps that are the same for each language are on
[the SDK page of all languages](generate-an-sdk.md).

## What you need

- The .NET 9 SDK or later. The records use `JsonStringEnumMemberName`,
  which .NET 8 does not have.
- The Skmtc CLI. See [Install the CLI](generate-an-sdk.md#install-the-cli).
- Your OpenAPI document. See
  [Get the OpenAPI document](generate-an-sdk.md#get-the-openapi-document).

## Create the C# project

```bash
dotnet new console -o PetStore -f net9.0
```

The folder `PetStore` has `PetStore.csproj` and `Program.cs`.

## Create the Skmtc project and install the generators

The namespace of the generated files is the name of their folder:
`./PetStore` gives `namespace PetStore;`.

```bash
skmtc init petstore ./PetStore --json
skmtc install @skmtc/gen-csharp-stj @skmtc/gen-csharp-http petstore --json
```

The `installed` list of the second command has the two generators. For
what the two commands do, see
[Create the Skmtc project](generate-an-sdk.md#create-the-skmtc-project).

## Set the settings

The settings that `skmtc init` writes are enough:

```json
{
  "settings": {
    "basePath": "./PetStore"
  }
}
```

- `basePath` is the folder of the C# project.
- Keep the default `generatedSuffix`. C# does not use the name of a file,
  so `Pet.generated.cs` compiles.

## Add the client files

Three files hold the client: `ApiClient`, `ApiRequest` and
`ApiException`. Download them into the folder of the project:

```bash
for file in ApiClient ApiException ApiRequest; do
  curl -fsSL "https://jsr.io/@skmtc/gen-csharp-http/0.1.0/base-files/$file.cs" \
    -o "PetStore/$file.cs"
done
```

Replace `0.1.0` with the version in `.skmtc/petstore/deno.json`. In each
of the three files, change the line `namespace Api;` to
`namespace PetStore;`.

## Generate

```bash
skmtc generate petstore ./openapi.json --save --json
```

`errors` is `[]`. The run writes these files into `PetStore`:

- a record for each schema, such as `Pet.generated.cs`;
- a service for each tag, such as `PetService.generated.cs`;
- `ApiClientServices.generated.cs`, which gives each service as a
  property of `ApiClient`.

## Build the project

```bash
dotnet build PetStore
```

The output is `Build succeeded.`

## Make one call

Replace the content of `PetStore/Program.cs`:

```csharp
using PetStore;

var http = new HttpClient { BaseAddress = new Uri("https://api.example.com/api/v3/") };
var client = new ApiClient(http);

var pet = await client.Pet.GetApiPetPetIdAsync(7);
Console.WriteLine(pet);
```

Replace `https://api.example.com/api/v3/` with the URL of your API. Keep
the slash at its end: without it, .NET drops the last part of the
address. For Petstore 3, the URL ends with `/api/v3/`, the path of the
`servers` URL of the document. Each tag is a property of the client
(`client.Pet`). The name of a method comes from its HTTP method and its
path: `GET /pet/{petId}` gives `GetApiPetPetIdAsync`.

```bash
dotnet run --project PetStore
```

The output is the pet, such as:

```text
Pet { Id = 7, Name = doggie, Category = Category { Id = 1, Name = Dogs }, PhotoUrls = System.Collections.Generic.List`1[System.String], Tags = System.Collections.Generic.List`1[PetStore.Tag], Status = available }
```

A status outside 200 to 299 throws an `ApiException`. See the
[errors of gen-csharp-http](https://jsr.io/@skmtc/gen-csharp-http#errors).

## If two models have one name

The second model gets a number, such as `PetTag2`. `parseIssues` has a
`DUPLICATE_NAME` warning. To choose the names, see
[Fix a name clash](generate-an-sdk.md#fix-a-name-clash). In a clone of
`@skmtc/gen-csharp-stj`, `src/base.ts` has the names.

## Limits

- [Limits of the SDK generator](https://jsr.io/@skmtc/gen-csharp-http#limits),
  such as the operations that get no method
- [Limits of the model generator](https://jsr.io/@skmtc/gen-csharp-stj#limits)
- [The client](https://jsr.io/@skmtc/gen-csharp-http#the-client): the
  base address, the authentication and the timeout of the `HttpClient`
