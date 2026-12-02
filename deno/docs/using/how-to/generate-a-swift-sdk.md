# How to generate a Swift SDK from an OpenAPI document

> Make a Swift package with a `Codable` type for each schema and a
> service with an `async throws` method for each operation.

`@skmtc/gen-swift-codable` writes the types, and
`@skmtc/gen-swift-urlsession` writes the services on `URLSession`. The
output needs Foundation only. At the end, the package builds and one
method calls your API. The steps use the Petstore 3 document as
`openapi.json`. The steps that are the same for each language are on
[the SDK page of all languages](generate-an-sdk.md).

## What you need

- Swift 5.9 or later. The client needs macOS 12, iOS 15, tvOS 15 or
  watchOS 8, or later.
- The Skmtc CLI. See [Install the CLI](generate-an-sdk.md#install-the-cli).
- Your OpenAPI document. See
  [Get the OpenAPI document](generate-an-sdk.md#get-the-openapi-document).

## Create the Swift package

The package has a library `PetStore` for the SDK, and an executable
`GetPet` for the call.

```bash
mkdir -p Sources/PetStore Sources/GetPet
```

Write `Package.swift`:

```swift
// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "PetStore",
    platforms: [.macOS(.v12), .iOS(.v15), .tvOS(.v15), .watchOS(.v8)],
    products: [
        .library(name: "PetStore", targets: ["PetStore"])
    ],
    targets: [
        .target(name: "PetStore"),
        .executableTarget(name: "GetPet", dependencies: ["PetStore"])
    ]
)
```

The `platforms` line is necessary: the client calls
`URLSession.data(for:)` and `Date.ISO8601FormatStyle`.

## Create the Skmtc project and install the generators

```bash
skmtc init petstore ./Sources/PetStore --json
skmtc install @skmtc/gen-swift-codable @skmtc/gen-swift-urlsession petstore --json
```

The `installed` list of the second command has the two generators. For
what the two commands do, see
[Create the Skmtc project](generate-an-sdk.md#create-the-skmtc-project).

## Set the settings

The settings that `skmtc init` writes are enough:

```json
{
  "settings": {
    "basePath": "./Sources/PetStore"
  }
}
```

- `basePath` is the folder of the module `PetStore`. A Swift module needs
  no namespace line.
- Keep the default `generatedSuffix`. Swift does not use the name of a
  file, so `Pet.generated.swift` compiles.
- Optional: set `formatter` to `"swift-format format --in-place"`. The
  generators do not wrap long lines.

## Add the client files

Four files do not change with the document, so the generators do not
write them. `APIClient.swift` holds `APIClient`, `APIRequest` and
`APIError`. `JSONValue.swift`, `JSONCoding.swift` and `Indirect.swift`
hold the JSON coders and the types that the models use. Download them
into the module:

```bash
curl -fsSL "https://jsr.io/@skmtc/gen-swift-urlsession/0.1.0/base-files/APIClient.swift" \
  -o Sources/PetStore/APIClient.swift
for file in JSONValue JSONCoding Indirect; do
  curl -fsSL "https://jsr.io/@skmtc/gen-swift-codable/0.1.0/base-files/$file.swift" \
    -o "Sources/PetStore/$file.swift"
done
```

Replace each `0.1.0` with the version of that generator in
`.skmtc/petstore/deno.json`. The files need no change.

## Generate

```bash
skmtc generate petstore ./openapi.json --save --json
```

`errors` is `[]`. The run writes these files into `Sources/PetStore`:

- a type for each schema, such as `Pet.generated.swift`;
- a service for each tag, such as `PetService.generated.swift`.

## Build the package

Write `Sources/GetPet/main.swift`:

```swift
import Foundation
import PetStore

let client = APIClient(baseURL: URL(string: "https://api.example.com/api/v3")!)

let pet = try await client.pet.getApiPetPetId(petId: 7)
print(pet)
```

Replace `https://api.example.com/api/v3` with the URL of your API. For
Petstore 3, the URL ends with `/api/v3`, the path of the `servers` URL of
the document. Each tag is a property of the client (`client.pet`). The
name of a method comes from its HTTP method and its path:
`GET /pet/{petId}` gives `getApiPetPetId`.

```bash
swift build
```

The output ends with `Build complete!`.

## Make one call

```bash
swift run GetPet
```

The output is the pet, such as:

```text
Pet(id: Optional(7), name: "doggie", category: Optional(PetStore.Category(id: Optional(1), name: Optional("Dogs"))), photoUrls: ["https://example.com/dog.png"], tags: Optional([]), status: Optional(PetStore.Pet.Status.available))
```

A status outside 200 to 299 throws an `APIError`. See the
[errors of gen-swift-urlsession](https://jsr.io/@skmtc/gen-swift-urlsession#errors).

## If two models have one name

The second model gets a number, such as `PetTag2`. `parseIssues` has a
`DUPLICATE_NAME` warning. To choose the names, see
[Fix a name clash](generate-an-sdk.md#fix-a-name-clash). In a clone of
`@skmtc/gen-swift-codable`, `src/base.ts` has the names.

## Limits

- [Limits of the SDK generator](https://jsr.io/@skmtc/gen-swift-urlsession#limits),
  such as the operations that get no method
- [Limits of the model generator](https://jsr.io/@skmtc/gen-swift-codable#limits)
- [The client](https://jsr.io/@skmtc/gen-swift-urlsession#the-client): the
  session, the headers and a token
- [Set up a project](https://jsr.io/@skmtc/gen-swift-codable#set-up-a-project)
  for the JSON coders of `JSONCoding`
