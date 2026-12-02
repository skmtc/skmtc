# How to generate a Ruby SDK from an OpenAPI document

> Make a Ruby module with a `Data` class for each object schema and a
> service with a method for each operation.

`@skmtc/gen-ruby-data` writes the models, and `@skmtc/gen-ruby-faraday`
writes the services on Faraday 2. At the end, Ruby loads each class and
one method calls your API. The steps use the Petstore 3 document as
`openapi.json`. The steps that are the same for each language are on
[the SDK page of all languages](generate-an-sdk.md).

## What you need

- Ruby 3.2 or later, and Bundler.
- The Skmtc CLI. See [Install the CLI](generate-an-sdk.md#install-the-cli).
- Your OpenAPI document. See
  [Get the OpenAPI document](generate-an-sdk.md#get-the-openapi-document).

## Create the Ruby project

Write a `Gemfile`:

```ruby
source "https://rubygems.org"

gem "faraday", ">= 2.0"
```

Then install the gems, and make the folder of the module:

```bash
bundle install
mkdir -p lib/pet_store
```

`bundle install` ends with `Bundle complete!`.

## Create the Skmtc project and install the generators

The name of the module comes from the name of the folder:
`./lib/pet_store` gives `module PetStore`.

```bash
skmtc init petstore ./lib/pet_store --json
skmtc install @skmtc/gen-ruby-data @skmtc/gen-ruby-faraday petstore --json
```

The `installed` list of the second command has the two generators. For
what the two commands do, see
[Create the Skmtc project](generate-an-sdk.md#create-the-skmtc-project).

## Set the settings

The settings that `skmtc init` writes are enough:

```json
{
  "settings": {
    "basePath": "./lib/pet_store"
  }
}
```

- `basePath` is the folder of the module.
- Keep the default `generatedSuffix`. `client.rb` loads the files
  `services.generated.rb` and `models.generated.rb` by these names. If
  you change the suffix, change the two names in `client.rb`.
- Optional: set `formatter` to `"rubocop -A"`. The generators do not wrap
  long lines.

## Add the client files

`client.rb` holds the client, the base class of each service, and the
errors. `omit.rb` holds `OMIT`, which the models read. Download the two
files into the folder of the module:

```bash
for file in client omit; do
  curl -fsSL "https://jsr.io/@skmtc/gen-ruby-faraday/0.1.0/base-files/$file.rb" \
    -o "lib/pet_store/$file.rb"
done
```

Replace `0.1.0` with the version in `.skmtc/petstore/deno.json`. In the
two files, change the line `module Api` to `module PetStore`.

## Generate

```bash
skmtc generate petstore ./openapi.json --save --json
```

`errors` is `[]`. The run writes these files into `lib/pet_store`:

- `models/pet.generated.rb`, and a model for each other object schema;
- `pet_service.generated.rb`, and a service for each other tag;
- `models.generated.rb` and `services.generated.rb`, which tell Ruby
  where each class is.

## Check the files

```bash
ruby -wc lib/pet_store/pet_service.generated.rb
```

The output is `Syntax OK`. Do the same check on each other file.

## Make one call

`client.rb` is the one file that a program loads. Ruby loads each other
file when the code first reads its class. Write `get_pet.rb`:

```ruby
require_relative "lib/pet_store/client"

client = PetStore::Client.new(base_url: "https://api.example.com/api/v3")

pet = client.pet.get_api_pet_pet_id(pet_id: 7)
p pet
```

Replace `https://api.example.com/api/v3` with the URL of your API. For
Petstore 3, the URL ends with `/api/v3`, the path of the `servers` URL of
the document. Each tag is a service (`client.pet`). The name of a method
comes from its HTTP method and its path: `GET /pet/{petId}` gives
`get_api_pet_pet_id`.

```bash
bundle exec ruby get_pet.rb
```

The output is the pet, such as:

```text
#<data PetStore::Models::Pet id=7, name="doggie", category=#<data PetStore::Models::Category id=1, name="Dogs">, photo_urls=["https://example.com/dog.png"], tags=[], status="available">
```

Each error of a response or of the connection is a `PetStore::Error`.
See the [errors of gen-ruby-faraday](https://jsr.io/@skmtc/gen-ruby-faraday#errors).

## If two models have one name

The second model gets a number, such as `PetTag2`. `parseIssues` has a
`DUPLICATE_NAME` warning. To choose the names, see
[Fix a name clash](generate-an-sdk.md#fix-a-name-clash). In a clone of
`@skmtc/gen-ruby-data`, `src/base.ts` has the names.

## Limits

- [Limits of the SDK generator](https://jsr.io/@skmtc/gen-ruby-faraday#limits),
  such as the operations that get no method
- [Limits of the model generator](https://jsr.io/@skmtc/gen-ruby-data#limits)
- [The client](https://jsr.io/@skmtc/gen-ruby-faraday#the-client): a
  token, the headers, and the middleware of Faraday
