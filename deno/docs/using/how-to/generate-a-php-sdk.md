# How to generate a PHP SDK from an OpenAPI document

> Make a Composer package with a class for each object schema and a
> service class with a method for each operation.

`@skmtc/gen-php-dto` writes the classes, and `@skmtc/gen-php-guzzle`
writes the services on Guzzle 7. At the end, Composer loads each class
and one method calls your API. The steps use the Petstore 3 document as
`openapi.json`. The steps that are the same for each language are on
[the SDK page of all languages](generate-an-sdk.md).

## What you need

- PHP 8.2 or later, and Composer.
- The Skmtc CLI. See [Install the CLI](generate-an-sdk.md#install-the-cli).
- Your OpenAPI document. See
  [Get the OpenAPI document](generate-an-sdk.md#get-the-openapi-document).

## Create the Composer package

Write `composer.json`. PSR-4 gives the folder `src` to the namespace
prefix `Acme\Shop`:

```json
{
    "name": "acme/shop",
    "require": {
        "php": ">=8.2"
    },
    "autoload": {
        "psr-4": { "Acme\\Shop\\": "src/" }
    }
}
```

Then add Guzzle:

```bash
composer require guzzlehttp/guzzle:^7.0
mkdir -p src/Api
```

The folder `vendor` now has `autoload.php` and `guzzlehttp`.

## Create the Skmtc project and install the generators

```bash
skmtc init petstore ./src --json
skmtc install @skmtc/gen-php-dto @skmtc/gen-php-guzzle petstore --json
```

The `installed` list of the second command has the two generators. For
what the two commands do, see
[Create the Skmtc project](generate-an-sdk.md#create-the-skmtc-project).

## Set the settings

The classes go into `src/Model`, and the services into `src/Api`. Give
each folder its namespace in
`.skmtc/petstore/.settings/skmtc.config.json`:

```json
{
  "settings": {
    "basePath": "./src",
    "generatedSuffix": "",
    "packages": [
      { "rootPath": "Api", "moduleName": "Acme\\Shop\\Api" },
      { "rootPath": "Model", "moduleName": "Acme\\Shop\\Model" }
    ]
  }
}
```

- `basePath` is the folder that PSR-4 gives to `Acme\Shop`.
- `packages` gives the namespace of each folder. With no `packages`, the
  namespaces are `Api` and `Model`.
- `generatedSuffix` is `""` because PSR-4 finds the class `Pet` in
  `Pet.php`. A Composer class map loads any file name, and works with
  the default suffix.
- Optional: set `formatter` to your formatter, such as
  `"php-cs-fixer fix"`. The generators write PSR-12 layout, and do not
  wrap long lines.

## Add the client files

`ApiTransport` sends each request, and `ApiException` is the error of a
response. Download the two files into `src/Api`:

```bash
for file in ApiTransport ApiException; do
  curl -fsSL "https://jsr.io/@skmtc/gen-php-guzzle/0.1.0/base-files/$file.php" \
    -o "src/Api/$file.php"
done
```

Replace `0.1.0` with the version in `.skmtc/petstore/deno.json`. In the
two files, change the line `namespace Api;` to
`namespace Acme\Shop\Api;`.

## Generate

```bash
skmtc generate petstore ./openapi.json --save --json
```

`errors` is `[]`. The run writes these files:

- `src/Model/Pet.php`, and a class for each other object schema;
- `src/Api/PetService.php`, and a service for each other tag;
- `src/Api/Client.php`, which gives each service.

## Check the classes

```bash
php -l src/Api/Client.php
```

The output is `No syntax errors detected in src/Api/Client.php`. Do the
same check on each other file.

## Make one call

Write `get-pet.php`:

```php
<?php

require __DIR__ . '/vendor/autoload.php';

use Acme\Shop\Api\ApiTransport;
use Acme\Shop\Api\Client;

$client = new Client(new ApiTransport(new \GuzzleHttp\Client([
    'base_uri' => 'https://api.example.com/api/v3/',
])));

$pet = $client->pet()->getApiPetPetId(7);
var_dump($pet);
```

Replace `https://api.example.com/api/v3/` with the URL of your API. Keep
the slash at its end: Guzzle then keeps the path of the URL. For Petstore
3, the URL ends with `/api/v3/`, the path of the `servers` URL of the
document. Each tag is a service (`$client->pet()`). The name of a method
comes from its HTTP method and its path: `GET /pet/{petId}` gives
`getApiPetPetId`.

```bash
php get-pet.php
```

The output starts with `object(Acme\Shop\Model\Pet)`, and has the
properties of the pet.

A status outside 200 to 299 throws an `ApiException`. See the
[errors of gen-php-guzzle](https://jsr.io/@skmtc/gen-php-guzzle#errors).

## If two models have one name

The second model gets a number, such as `PetTag2`. `parseIssues` has a
`DUPLICATE_NAME` warning. To choose the names, see
[Fix a name clash](generate-an-sdk.md#fix-a-name-clash). In a clone of
`@skmtc/gen-php-dto`, `src/base.ts` has the names.

## Limits

- [Limits of the SDK generator](https://jsr.io/@skmtc/gen-php-guzzle#limits),
  such as the operations that get no method
- [Limits of the model generator](https://jsr.io/@skmtc/gen-php-dto#limits)
- [The client](https://jsr.io/@skmtc/gen-php-guzzle#the-client): the
  base URI, the headers and the timeout of the Guzzle client
