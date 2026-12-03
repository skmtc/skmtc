# How to generate an Erlang SDK from an OpenAPI document

> Make an Erlang application with a module for each schema and a module
> for each tag, with a typed function for each operation.

`@skmtc/gen-erlang-json` writes the model modules on the `json` module of
OTP, and `@skmtc/gen-erlang-httpc` writes the service modules on `httpc`.
The output needs no package outside OTP. At the end, the application
compiles and one function calls your API. The steps use the Petstore 3
document as `openapi.json`. The steps that are the same for each
language are on [the SDK page of all languages](generate-an-sdk.md).

## What you need

- Erlang/OTP 27 or later, and rebar3.
- The Skmtc CLI and your OpenAPI document. See
  [Install the CLI](generate-an-sdk.md#install-the-cli).

## Create the Erlang application

```bash
rebar3 new app name=petstore
cd petstore
```

`httpc` needs the applications `inets`, and `ssl` for an `https` URL. In
`src/petstore.app.src`, add them to `applications`:

```erlang
    {applications, [
        kernel,
        stdlib,
        inets,
        ssl
    ]},
```

## Create the Skmtc project and install the generators

```bash
skmtc init petstore ./src --json
skmtc install @skmtc/gen-erlang-json @skmtc/gen-erlang-httpc petstore --json
```

The `installed` list of the second command has the two generators. For
what the two commands do, see
[Create the Skmtc project](generate-an-sdk.md#create-the-skmtc-project)
and [Install the two generators](generate-an-sdk.md#install-the-two-generators).

## Set the settings

Edit `.skmtc/petstore/.settings/skmtc.config.json`:

```json
{
  "settings": {
    "basePath": "./src",
    "generatedSuffix": ""
  }
}
```

- `basePath` is the `src` folder of the application.
- `generatedSuffix` is `""`, and you must set it. The name of an Erlang
  file is the name of its module, and `pet_model.generated` is not a
  module name. With the default suffix the run fails, and the message
  names the setting.
- Optional: run `erlfmt` on the output. The generators do not wrap long
  lines.

## Add the client file

`api_client.erl` holds the client: `new/1`, `new/2`, `request/4` and the
error type. Download it into `src`:

```bash
curl -fsSL https://jsr.io/@skmtc/gen-erlang-httpc/0.1.0/base-files/api_client.erl \
  -o src/api_client.erl
```

Replace `0.1.0` with the version in `.skmtc/petstore/deno.json`. The file
needs no change.

## Generate

```bash
skmtc generate petstore ./openapi.json --save --json
```

`errors` is `[]`. The run writes these files into `src`:

- a module for each schema, such as `pet_model.erl`;
- a module for each tag, such as `pet_api.erl`.

Erlang has no packages, so each module name must be the only one in the
application.

## Compile the application

```bash
rebar3 compile
```

The output ends with `Compiling petstore`, and shows no warning.

## Make one call

```bash
erl -noshell -pa _build/default/lib/petstore/ebin -eval '
{ok, _} = application:ensure_all_started(petstore),
Client = api_client:new(<<"https://api.example.com/api/v3">>),
io:format("~p~n", [pet_api:get_api_pet_pet_id(Client, 7)]),
halt().'
```

Replace `https://api.example.com/api/v3` with the URL of your API. Each
tag is a module (`pet_api`). `GET /pet/{petId}` gives the function
`get_api_pet_pet_id`. For the URL and the parts of a function name, see
[The URL of the API and the method names](generate-an-sdk.md#the-url-of-the-api-and-the-method-names).

The output is `{ok, Pet}`, with the pet as a map, such as:

```erlang
{ok,#{id => 7,name => <<"doggie">>,status => available,
      category => #{id => 1,name => <<"Dogs">>},
      tags => [],
      photoUrls => [<<"https://example.com/dog.png">>]}}
```

A status outside 200 to 299 gives `{error, Reason}`. See the
[errors of gen-erlang-httpc](https://jsr.io/@skmtc/gen-erlang-httpc#errors).

## If two models have one name

In Erlang, a name clash stops the run. For example, `pet_tag` and
`PetTag` both give the module `pet_tag_model`. The run gives the second
model a number (`pet_tag_model2`), but the file `pet_tag_model.erl`
cannot hold that module. `errors` is then not empty, and `parseIssues`
has two entries:

- a `DUPLICATE_NAME` warning, which names the two schemas;
- a `RUN_FAILED` entry, with the text
  `The module 'pet_tag_model2' cannot be in '@/pet_tag_model.erl'`.

Give one of the two schemas another name. See
[Fix a name clash](generate-an-sdk.md#fix-a-name-clash). In a clone of
`@skmtc/gen-erlang-json`, `src/base.ts` has the names.

## Limits

- [Limits of the SDK generator](https://jsr.io/@skmtc/gen-erlang-httpc#limits),
  such as the operations that get no function
- [Limits of the model generator](https://jsr.io/@skmtc/gen-erlang-json#limits)
- [The client](https://jsr.io/@skmtc/gen-erlang-httpc#the-client): the
  headers of each request and the options of `httpc`
